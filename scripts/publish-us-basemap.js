#!/usr/bin/env node
// Stages immutable basemap files, verifies the public CDN, then conditionally
// promotes the live pointer. Promotion requires separate CDN/browser reports.
require("dotenv").config({ quiet: true });
const fs = require("node:fs/promises");
const { createReadStream } = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { structuredClone, AbortSignal } = globalThis;
const assert = require("node:assert/strict");
const {
  S3Client,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand
} = require("@aws-sdk/client-s3");
const { parseArgs } = require("./build-osm-basemap-shards");
const IMMUTABLE = "public, max-age=31536000, immutable";
const POINTER_CACHE = "public, max-age=300, must-revalidate";
const CURRENT_KEY = "osm/protomaps/shards/current.json";
const PUBLIC_BASE = "https://assets.gridwild.com";
const BUCKET = "gridwild-assets";
const DEPLOYMENT = path.resolve(".netlify/usa-deployment");
let writes = Promise.resolve();
function save(file, value) {
  writes = writes.then(async () => {
    const temp = `${file}.partial`;
    await fs.writeFile(temp, JSON.stringify(value, null, 2) + "\n");
    await fs.rename(temp, file);
  });
  return writes;
}
const sha = (data) => createHash("sha256").update(data).digest("hex");
const digest = (data) => createHash("md5").update(data).digest("base64");
async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" && fallback !== undefined) return fallback;
    throw error;
  }
}
function publicManifest(manifest) {
  const copy = structuredClone(manifest);
  delete copy.manifest.local_path;
  copy.source = { kind: "url", value: copy.provenance.source_url };
  return copy;
}
function assertPlan(manifest) {
  assert.equal(manifest.schema_version, "gridwild.osm-basemap-shards.v1");
  assert.equal(manifest.region.id, "usa");
  assert.equal(manifest.shard_count, manifest.shards.length);
  assert(manifest.shards.length > 200, "A partial release cannot be published");
  assert(/^gridwild_osm_protomaps_usa_[A-Za-z0-9_-]+$/.test(manifest.build_id));
  assert.equal(new Set(manifest.shards.map((shard) => shard.id)).size, manifest.shards.length);
  assert.equal(
    new Set(manifest.shards.map((shard) => shard.remote_key)).size,
    manifest.shards.length
  );
  const prefix = `osm/protomaps/shards/${manifest.build_id}/`;
  assert(manifest.manifest.remote_key.startsWith(prefix));
  assert(
    /^manifest(?:-[A-Za-z0-9]+)*\.json$/.test(manifest.manifest.remote_key.slice(prefix.length))
  );
  assert.equal(manifest.manifest.url, PUBLIC_BASE + "/" + manifest.manifest.remote_key);
  for (const shard of manifest.shards) {
    assert(shard.remote_key.startsWith(prefix + "shards/"));
    assert.equal(shard.url, PUBLIC_BASE + "/" + shard.remote_key);
    assert(shard.bytes > 0 && shard.bytes <= 250000000);
    assert.equal(shard.maxzoom, shard.pmtiles.header.maxzoom);
  }
}
function validatePromotion(manifest, manifestHash, verification, browser) {
  assert.equal(verification.build_id, manifest.build_id);
  assert.equal(verification.manifest_sha256, manifestHash);
  assert.equal(verification.files, manifest.shards.length);
  assert.equal(browser.remote, true);
  assert.equal(browser.build_id, manifest.build_id);
  assert.equal(browser.manifest_url, manifest.manifest.url);
  assert.equal(browser.manifest_sha256, manifestHash);
  assert.equal(browser.app_url, "https://www.gridwild.com/");
  assert(browser.counts.requests > 0 && browser.errors.length === 0);
  assert(browser.checks.length >= 52 && browser.checks.every((check) => check.passed));
}
async function fingerprints(file) {
  const md5 = createHash("md5"),
    sha256 = createHash("sha256");
  for await (const chunk of createReadStream(file)) {
    md5.update(chunk);
    sha256.update(chunk);
  }
  return { md5: md5.digest("base64"), sha256: sha256.digest("hex") };
}
function createClient() {
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
  assert(accessKeyId && secretAccessKey, "Missing R2 object credentials");
  return new S3Client({
    region: "auto",
    forcePathStyle: true,
    maxAttempts: 1,
    endpoint:
      process.env.R2_ENDPOINT ||
      process.env.CLOUDFLARE_R2_ENDPOINT ||
      `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED"
  });
}
async function head(client, key) {
  try {
    return await client.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }), {
      abortSignal: AbortSignal.timeout(30000)
    });
  } catch (error) {
    if (error.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}
async function putImmutable(client, key, body, bytes, hash, md5, contentType) {
  const prior = await head(client, key);
  if (prior) {
    assert.equal(prior.ContentLength, bytes, `Existing object size differs: ${key}`);
    assert.equal(prior.Metadata?.sha256, hash, `Existing immutable object hash differs: ${key}`);
    assert.equal(prior.ContentType, contentType);
    assert.equal(prior.CacheControl, IMMUTABLE);
    return { reused: true, etag: prior.ETag };
  }
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const stream = typeof body === "function" ? body() : body;
    try {
      const result = await client.send(
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: key,
          Body: stream,
          ContentLength: bytes,
          ContentMD5: md5,
          ContentType: contentType,
          CacheControl: IMMUTABLE,
          Metadata: { sha256: hash },
          IfNoneMatch: "*"
        }),
        { abortSignal: AbortSignal.timeout(15 * 60000) }
      );
      const check = await head(client, key);
      assert.equal(check.ContentLength, bytes);
      assert.equal(check.Metadata?.sha256, hash);
      return { reused: false, etag: result.ETag };
    } catch (error) {
      last = error;
      if (stream?.destroy) stream.destroy();
      const check = await head(client, key).catch(() => null);
      if (check?.ContentLength === bytes && check.Metadata?.sha256 === hash)
        return { reused: true, etag: check.ETag };
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
  throw last;
}
async function readSlice(file, start, count) {
  const input = await fs.open(file, "r");
  try {
    const data = Buffer.alloc(count);
    const result = await input.read(data, 0, count, start);
    assert.equal(result.bytesRead, count);
    return data;
  } finally {
    await input.close();
  }
}
async function verifyRangeOnce(shard, file, start, count, fresh, fetcher, reader) {
  const end = start + count - 1;
  const response = await fetcher(shard.url, {
    headers: {
      Range: `bytes=${start}-${end}`,
      Origin: "https://www.gridwild.com",
      "Accept-Encoding": "identity",
      ...(fresh ? { Connection: "close" } : {})
    },
    signal: AbortSignal.timeout(45000)
  });
  if (response.status !== 206 || Number(response.headers.get("content-length")) > count) {
    await response.body?.cancel();
    const error = new Error(`Unsafe public range response: ${shard.id}, HTTP ${response.status}`);
    error.transient = response.status >= 500 || response.status === 429;
    throw error;
  }
  assert.equal(response.headers.get("content-range"), `bytes ${start}-${end}/${shard.bytes}`);
  assert.equal(Number(response.headers.get("content-length")), count);
  assert(
    [null, "identity"].includes(response.headers.get("content-encoding")),
    "Archive byte positions must not be transformed by HTTP compression"
  );
  assert(
    ["*", "https://www.gridwild.com"].includes(response.headers.get("access-control-allow-origin")),
    "Production origin must pass CORS"
  );
  assert(
    response.headers.get("cache-control")?.includes("immutable"),
    "Versioned archives must be immutable-cacheable"
  );
  const actual = Buffer.from(await response.arrayBuffer());
  assert(
    actual.equals(await reader(file, start, count)),
    `Public bytes differ: ${shard.id} at ${start}`
  );
}
async function verifyRange(shard, file, start, count, options = {}) {
  const fetcher = options.fetch || fetch;
  const reader = options.read || readSlice;
  const wait = options.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await verifyRangeOnce(shard, file, start, count, attempt > 1, fetcher, reader);
    } catch (error) {
      const transient =
        error.transient ||
        ["TimeoutError", "AbortError"].includes(error.name) ||
        ["ECONNRESET", "ETIMEDOUT", "UND_ERR_SOCKET"].includes(error.cause?.code || error.code);
      if (!transient || attempt === 3)
        throw new Error(`CDN verification failed for ${shard.id} at ${start}: ${error.message}`, {
          cause: error
        });
      console.log(
        JSON.stringify({
          stage: "range-retry",
          file: shard.id,
          offset: start,
          attempt,
          error: error.name
        })
      );
      await wait(attempt * 2000);
    }
  }
}
async function baseline(client, create) {
  const file = path.join(DEPLOYMENT, "previous-current.json");
  const record = path.join(DEPLOYMENT, "probe.json");
  let backup = await readJson(record, null);
  if (!backup) {
    assert(create, "Prepare the release rollback copy first");
    const current = await client.send(new GetObjectCommand({ Bucket: BUCKET, Key: CURRENT_KEY }));
    const body = Buffer.from(await current.Body.transformToByteArray());
    try {
      await fs.writeFile(file, body, { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      assert(
        (await fs.readFile(file)).equals(body),
        "Existing rollback copy differs from the live pointer"
      );
    }
    backup = {
      bucket: BUCKET,
      key: CURRENT_KEY,
      etag: current.ETag,
      cacheControl: current.CacheControl,
      oldBuild: JSON.parse(body).build_id,
      captured_at: new Date().toISOString()
    };
    await save(record, backup);
  }
  const previous = await fs.readFile(file);
  assert.equal(JSON.parse(previous).build_id, backup.oldBuild);
  return { backup, previous };
}
async function main() {
  const args = parseArgs(process.argv);
  assert(
    ["prepare", "upload", "verify", "promote", "rollback"].includes(args.stage),
    "Use --stage prepare|upload|verify|promote|rollback [--pilot]"
  );
  const localManifestPath = path.resolve(
    args.manifest || "assets/osm_basemap/usa-20261208/release/manifest.json"
  );
  const directory = path.dirname(localManifestPath);
  const original = await readJson(localManifestPath);
  assertPlan(original);
  const manifest = publicManifest(original);
  const publicBody = Buffer.from(JSON.stringify(manifest, null, 2) + "\n");
  const manifestHash = sha(publicBody);
  await fs.mkdir(DEPLOYMENT, { recursive: true });
  const publicPath = path.join(directory, "public-manifest.json");
  await fs.writeFile(publicPath, publicBody);
  const client = createClient();
  const statusPath = path.join(DEPLOYMENT, "status.json");
  try {
    const { backup, previous } = await baseline(client, ["prepare", "upload"].includes(args.stage));
    if (args.stage === "prepare") {
      console.log(
        JSON.stringify({ stage: "prepared", previous_build: backup.oldBuild, live_changed: false })
      );
      return;
    }
    if (args.stage === "upload") {
      const rollbackKey = `osm/protomaps/shards/rollbacks/before-${manifest.build_id}/current.json`;
      await putImmutable(
        client,
        rollbackKey,
        previous,
        previous.length,
        sha(previous),
        digest(previous),
        "application/json"
      );
      const checksumsFile = path.join(DEPLOYMENT, "checksums.json");
      const checksums = await readJson(checksumsFile, {});
      const selected = args.pilot ? manifest.shards.slice(0, 1) : manifest.shards;
      let next = 0,
        completed = 0,
        committed = 0;
      const started = Date.now();
      const update = () => ({
        stage: "uploading",
        build_id: manifest.build_id,
        completed,
        files: selected.length,
        committed_bytes: committed,
        total_bytes: selected.reduce((n, s) => n + s.bytes, 0),
        elapsed_seconds: Math.round((Date.now() - started) / 1000),
        live_changed: false
      });
      const timer = setInterval(() => {
        console.log(JSON.stringify(update()));
        save(statusPath, update()).catch(() => {});
      }, 20000);
      try {
        async function worker() {
          while (next < selected.length) {
            const shard = selected[next++];
            const file = path.resolve(directory, shard.file);
            assert(file.startsWith(directory + path.sep));
            const stat = await fs.stat(file);
            assert.equal(stat.size, shard.bytes);
            let hash = checksums[shard.id];
            if (!hash || hash.bytes !== stat.size || hash.mtime_ms !== stat.mtimeMs) {
              hash = { ...(await fingerprints(file)), bytes: stat.size, mtime_ms: stat.mtimeMs };
              checksums[shard.id] = hash;
              await save(checksumsFile, checksums);
            }
            const result = await putImmutable(
              client,
              shard.remote_key,
              () => createReadStream(file),
              stat.size,
              hash.sha256,
              hash.md5,
              "application/vnd.pmtiles"
            );
            completed++;
            committed += stat.size;
            console.log(
              JSON.stringify({
                file: shard.id,
                bytes: stat.size,
                reused: result.reused,
                completed,
                files: selected.length
              })
            );
            await save(statusPath, update());
          }
        }
        const results = await Promise.allSettled(Array.from({ length: 3 }, worker));
        const failure = results.find((result) => result.status === "rejected");
        if (failure) throw failure.reason;
      } finally {
        clearInterval(timer);
      }
      if (args.pilot) {
        const shard = selected[0];
        await verifyRange(
          shard,
          path.resolve(directory, shard.file),
          0,
          Math.min(16384, shard.bytes)
        );
        console.log(JSON.stringify({ stage: "pilot-verified", live_changed: false }));
        await save(statusPath, { ...update(), stage: "pilot-verified" });
        return;
      }
      await putImmutable(
        client,
        manifest.manifest.remote_key,
        publicBody,
        publicBody.length,
        manifestHash,
        digest(publicBody),
        "application/json"
      );
      await save(statusPath, {
        ...update(),
        stage: "staged",
        manifest_url: manifest.manifest.url,
        manifest_sha256: manifestHash
      });
      console.log(
        JSON.stringify({
          stage: "staged",
          manifest_url: manifest.manifest.url,
          live_changed: false
        })
      );
    }
    if (args.stage === "verify") {
      const remote = await fetch(manifest.manifest.url, { signal: AbortSignal.timeout(30000) });
      assert.equal(remote.status, 200);
      const data = Buffer.from(await remote.arrayBuffer());
      assert.equal(sha(data), manifestHash, "CDN manifest must match the verified release");
      const progressFile = path.join(DEPLOYMENT, "cdn-file-checks.json");
      let progress = await readJson(progressFile, null);
      if (progress?.manifest_sha256 !== manifestHash)
        progress = { manifest_sha256: manifestHash, files: {} };
      let next = 0,
        completed = 0;
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, async () => {
          while (next < manifest.shards.length) {
            const shard = manifest.shards[next++],
              file = path.resolve(directory, shard.file);
            const stat = await fs.stat(file);
            const cached = progress.files[shard.id];
            if (
              cached?.bytes === shard.bytes &&
              cached.mtime_ms === stat.mtimeMs &&
              cached.ranges === 3
            ) {
              completed++;
              continue;
            }
            for (const [start, count] of [
              [0, Math.min(16384, shard.bytes)],
              [
                Math.floor(shard.bytes / 2),
                Math.min(512, shard.bytes - Math.floor(shard.bytes / 2))
              ],
              [Math.max(0, shard.bytes - 512), Math.min(512, shard.bytes)]
            ]) {
              await verifyRange(shard, file, start, count);
            }
            progress.files[shard.id] = {
              bytes: shard.bytes,
              mtime_ms: stat.mtimeMs,
              ranges: 3,
              verified_at: new Date().toISOString()
            };
            await save(progressFile, progress);
            completed++;
            if (completed % 25 === 0)
              console.log(
                JSON.stringify({ stage: "verifying-cdn", completed, files: manifest.shards.length })
              );
          }
        })
      );
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      await save(path.join(DEPLOYMENT, "cdn-verification.json"), {
        build_id: manifest.build_id,
        manifest_sha256: manifestHash,
        files: completed,
        ranges: completed * 3,
        verified_at: new Date().toISOString()
      });
      console.log(
        JSON.stringify({
          stage: "cdn-verified",
          files: completed,
          ranges: completed * 3,
          live_changed: false
        })
      );
    }
    if (args.stage === "promote") {
      const verification = await readJson(path.join(DEPLOYMENT, "cdn-verification.json"));
      const browser = await readJson(path.resolve(".netlify/usa-map-browser-cdn/report.json"));
      validatePromotion(manifest, manifestHash, verification, browser);
      const current = await client.send(new GetObjectCommand({ Bucket: BUCKET, Key: CURRENT_KEY }));
      const currentData = Buffer.from(await current.Body.transformToByteArray());
      assert.equal(
        current.ETag,
        backup.etag,
        "Live pointer changed during staging; stop for review"
      );
      assert(currentData.equals(previous));
      const result = await client.send(
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: CURRENT_KEY,
          Body: publicBody,
          ContentType: "application/json",
          CacheControl: POINTER_CACHE,
          ContentLength: publicBody.length,
          ContentMD5: digest(publicBody),
          IfMatch: current.ETag,
          Metadata: { sha256: manifestHash }
        })
      );
      await save(path.join(DEPLOYMENT, "promotion.json"), {
        build_id: manifest.build_id,
        previous_build: backup.oldBuild,
        etag: result.ETag,
        manifest_sha256: manifestHash,
        promoted_at: new Date().toISOString()
      });
      const live = await fetch(PUBLIC_BASE + "/" + CURRENT_KEY + "?gw_json_v=" + Date.now(), {
        signal: AbortSignal.timeout(30000)
      });
      assert.equal(
        sha(Buffer.from(await live.arrayBuffer())),
        manifestHash,
        "Fresh live pointer must match the candidate"
      );
      await save(statusPath, {
        stage: "promoted",
        build_id: manifest.build_id,
        previous_build: backup.oldBuild,
        live_changed: true,
        manifest_url: PUBLIC_BASE + "/" + CURRENT_KEY,
        promoted_at: new Date().toISOString()
      });
      console.log(
        JSON.stringify({
          stage: "promoted",
          build_id: manifest.build_id,
          previous_build: backup.oldBuild
        })
      );
    }
    if (args.stage === "rollback") {
      const promotion = await readJson(path.join(DEPLOYMENT, "promotion.json"));
      const current = await client.send(new GetObjectCommand({ Bucket: BUCKET, Key: CURRENT_KEY }));
      const data = Buffer.from(await current.Body.transformToByteArray());
      assert.equal(
        JSON.parse(data).build_id,
        promotion.build_id,
        "Another release is live; do not overwrite it"
      );
      await client.send(
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: CURRENT_KEY,
          Body: previous,
          ContentLength: previous.length,
          ContentMD5: digest(previous),
          ContentType: "application/json",
          CacheControl: POINTER_CACHE,
          IfMatch: current.ETag
        })
      );
      await save(statusPath, {
        stage: "rolled-back",
        build_id: backup.oldBuild,
        live_changed: false,
        restored_at: new Date().toISOString()
      });
      console.log(JSON.stringify({ stage: "rolled-back", build_id: backup.oldBuild }));
    }
  } finally {
    await writes;
    client.destroy();
  }
}
module.exports = {
  publicManifest,
  assertPlan,
  validatePromotion,
  verifyRange,
  sha,
  createClient,
  putImmutable,
  fingerprints
};
if (require.main === module)
  main().catch((error) => {
    console.error(
      JSON.stringify({
        error: error.name,
        message: error.message,
        status: error.$metadata?.httpStatusCode
      })
    );
    process.exitCode = 1;
  });
