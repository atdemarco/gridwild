/* global AbortSignal */
// No writes without --upload. A national run also requires --stage-us and
// cannot publish coverage.json. No staging of the national data on disk.
const { DatabaseSync } = require("node:sqlite");
const { mkdirSync } = require("node:fs");
const { parseArgs } = require("node:util");
const { setTimeout: sleep } = require("node:timers/promises");
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");
const { PutObjectCommand, HeadObjectCommand, ListObjectsV2Command } = require("@aws-sdk/client-s3");
const { createClient, sha } = require("./publish-us-basemap");
const {
  SOURCE,
  CDN,
  BUCKET,
  IMMUTABLE,
  inventory,
  tiles,
  pilotIndex,
  validatePNG,
  heights,
  encodeHeights,
  members,
  packGroup
} = require("./terrain-release");
const md5 = (body) => createHash("md5").update(body).digest("hex");
const status = (e) => e.$metadata?.httpStatusCode || e.status;
const etag = (e) => e?.replaceAll('"', "");
const media = (key) =>
  key.endsWith(".bin")
    ? "application/octet-stream"
    : key.endsWith(".png")
      ? "image/png"
      : "application/json";
const folder = (release) =>
  release.groups ? "groups/" : release.metres ? "height/" : "terrarium/";
const targetName = (release, key) => (release.metres ? key.replace(/\.png$/, ".bin") : key);

// Allow a long national run to survive a network outage. Integrity and
// permissions failures still stop immediately, preserving the journal.
const nationalRun =
  require.main === module &&
  process.argv.includes("--stage-us") &&
  process.argv.includes("--upload");
async function retry(fn, wait = sleep, longRun = nationalRun) {
  for (let n = 0; ; n++) {
    try {
      return await fn();
    } catch (e) {
      const code = status(e);
      const transient = code
        ? [408, 409, 425, 429, 500, 502, 503, 504].includes(code)
        : ["TimeoutError", "AbortError", "RequestTimeout", "SlowDown"].includes(e.name) ||
          /^(ECONN|EPIPE|EAI_|ENOTFOUND|ETIMEDOUT|ENET|EHOST|UND_ERR_)/.test(
            e.cause?.code || e.code
          );
      if (!transient || n >= (longRun ? 30 : 5)) throw e;
      if (n === 5)
        console.warn(
          new Date().toISOString(),
          "Transfer temporarily unavailable, retrying",
          code || e.cause?.code || e.name
        );
      await wait(Math.min(longRun ? 120000 : 15000, 500 * 2 ** n) + Math.random() * 300);
    }
  }
}
function journal(file, release) {
  const db = new DatabaseSync(file);
  db.exec(
    `PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS run(id INTEGER PRIMARY KEY, fingerprint TEXT); CREATE TABLE IF NOT EXISTS done(key TEXT PRIMARY KEY, bytes INTEGER, sha256 TEXT, md5 TEXT, saved INTEGER${release.groups ? ", tiles INTEGER" : ""}) WITHOUT ROWID;`
  );
  const id = sha(JSON.stringify([SOURCE, BUCKET, release.prefix, release.rows]));
  db.prepare("INSERT OR IGNORE INTO run VALUES(1,?)").run(id);
  assert.equal(
    db.prepare("SELECT fingerprint FROM run WHERE id=1").get().fingerprint,
    id,
    "Terrain inventory changed. Use a new version."
  );
  const find = db.prepare("SELECT * FROM done WHERE key=?");
  const insert = db.prepare(
    release.groups
      ? "INSERT OR IGNORE INTO done VALUES(?,?,?,?,?,?)"
      : "INSERT OR IGNORE INTO done VALUES(?,?,?,?,?)"
  );
  return {
    get: (key) => find.get(key),
    record: (key, info) => {
      insert.run(
        key,
        info.bytes,
        info.sha256,
        info.md5,
        Date.now(),
        ...(release.groups ? [info.tiles] : [])
      );
      assert.equal(find.get(key).sha256, info.sha256);
    },
    summary: () =>
      db
        .prepare(
          `SELECT count(*) AS completed, coalesce(sum(bytes),0) AS bytes${release.groups ? ", coalesce(sum(tiles),0) as tiles" : ""} FROM done`
        )
        .get(),
    close: () => db.close()
  };
}
function send(client, command) {
  return client.send(command, { abortSignal: AbortSignal.timeout(30000) });
}
async function store(client, key, body) {
  const info = { bytes: body.length, sha256: sha(body), md5: md5(body) };
  const target = { Bucket: BUCKET, Key: key };
  return retry(async () => {
    try {
      const result = await send(
        client,
        new PutObjectCommand({
          ...target,
          Body: body,
          ContentLength: body.length,
          ContentMD5: Buffer.from(info.md5, "hex").toString("base64"),
          IfNoneMatch: "*",
          Metadata: { sha256: info.sha256 },
          ContentType: media(key),
          CacheControl: IMMUTABLE
        })
      );
      assert.equal(etag(result.ETag), info.md5, "Uploaded ETag mismatch for " + key);
      return { ...info, created: true };
    } catch (e) {
      // A previous attempt can have completed remotely before a crash or timeout.
      if (status(e) !== 412) throw e;
      const head = await send(client, new HeadObjectCommand(target));
      assert(
        head.Metadata?.sha256 === info.sha256 &&
          head.ContentLength === info.bytes &&
          etag(head.ETag) === info.md5 &&
          head.ContentType === media(key) &&
          head.CacheControl === IMMUTABLE,
        "Refusing to replace existing object " + key
      );
      return { ...info, created: false };
    }
  });
}
async function download(url, headers = {}) {
  return retry(async () => {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(25000),
      redirect: "error"
    });
    if (res.status !== 200 || Number(res.headers.get("content-length")) > 262144) {
      await res.body?.cancel();
      throw Object.assign(Error("Unexpected response " + res.status + " for " + url), {
        status: res.status
      });
    }
    return { body: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  });
}
async function upload({
  client,
  release,
  db,
  jobs,
  limit = Infinity,
  stopping = () => false,
  read = download
}) {
  const start = Date.now(),
    iter = tiles(release.groups || release.rows);
  const stats = { created: 0, recovered: 0, skipped: 0, bytesSent: 0, tiles: 0 };
  let scheduled = 0,
    failure;
  async function worker() {
    while (!failure && !stopping() && scheduled < limit) {
      const { value: sourceKey, done } = iter.next();
      if (done) return;
      const key = targetName(release, sourceKey);
      if (db.get(key)) {
        if (++stats.skipped % 10000 === 0) await sleep(0);
        continue;
      }
      scheduled++;
      try {
        // Each worker has at most one transfer in flight, even for groups.
        const parts = [];
        for (const file of members(release, sourceKey)) {
          if (!file) {
            parts.push(null);
            continue;
          }
          const { body: png } = await read(SOURCE + file);
          if (!release.metres) validatePNG(png);
          parts.push(release.metres ? encodeHeights(heights(png)) : png);
        }
        const body = release.groups ? packGroup(parts) : parts[0];
        const info = await store(client, release.prefix + folder(release) + key, body);
        info.tiles = parts.filter(Boolean).length;
        db.record(key, info);
        stats.tiles += info.tiles;
        if (info.created) {
          stats.created++;
          stats.bytesSent += body.length;
        } else stats.recovered++;
        if ((stats.created + stats.recovered) % (release.groups ? 250 : 1000) === 0)
          console.log({ ...stats, seconds: (Date.now() - start) / 1000 });
      } catch (e) {
        failure ||= Object.assign(e, { tile: key });
      }
    }
  }
  await Promise.all(Array.from({ length: jobs }, worker));
  if (failure) throw failure;
  return { ...stats, seconds: (Date.now() - start) / 1000 };
}
// Listing is independent of upload and can be repeated after interruption.
async function reconcile(client, release, db) {
  const Prefix = release.prefix + folder(release);
  let token,
    verified = 0;
  do {
    const page = await retry(() =>
      send(client, new ListObjectsV2Command({ Bucket: BUCKET, Prefix, ContinuationToken: token }))
    );
    for (const object of page.Contents || []) {
      const info = db.get(object.Key.slice(Prefix.length));
      assert(
        info && info.bytes === object.Size && info.md5 === etag(object.ETag),
        "Unexpected or changed tile " + object.Key
      );
      verified++;
    }
    token = page.NextContinuationToken;
    assert(!page.IsTruncated || token, "Missing continuation token");
  } while (token);
  assert.equal(verified, release.total, "Incomplete remote terrain inventory");
  return verified;
}

async function verifyPilot(release, db, jobs) {
  const index = pilotIndex(release);
  const files = [
    "coverage.json",
    ...Array.from(
      tiles(release.groups || release.rows),
      (k) => folder(release) + targetName(release, k)
    )
  ];
  const counts = {};
  async function check(file, origin) {
    const { body, headers } = await download(CDN + release.prefix + file, { Origin: origin });
    assert.equal(
      sha(body),
      file === "coverage.json" ? sha(index) : db.get(file.slice(folder(release).length)).sha256,
      "Public bytes differ for " + file
    );
    assert.equal(headers.get("content-type")?.split(";")[0], media(file));
    assert(
      ["*", origin].includes(headers.get("access-control-allow-origin")),
      "CORS missing for " + origin + " " + file
    );
    assert.match(headers.get("cache-control") || "", /max-age=31536000/);
    const cache = headers.get("cf-cache-status") || "none";
    counts[cache] = (counts[cache] || 0) + 1;
  }
  const iter = files.values();
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      for (const file of iter) await check(file, "https://gridwild.com");
    })
  );
  const first = { ...counts };
  const sample = files.filter((_, i) => i % 9 === 1);
  for (const file of sample) await check(file, "https://gridwild.com");
  const repeatHits = (counts.HIT || 0) - (first.HIT || 0);
  for (const file of sample) await check(file, "https://www.gridwild.com");
  console.log({
    cdnVerified: files.length,
    first,
    repeatHits,
    repeated: sample.length,
    wwwChecks: sample.length
  });
}
function parse(args) {
  const { values: v } = parseArgs({
    args,
    options: {
      upload: { type: "boolean" },
      verify: { type: "boolean" },
      metres: { type: "boolean" },
      groups: { type: "boolean" },
      "stage-us": { type: "boolean" },
      jobs: { type: "string", default: "4" },
      limit: { type: "string" }
    }
  });
  const jobs = Number(v.jobs),
    limit = v.limit === undefined ? Infinity : Number(v.limit);
  assert(Number.isInteger(jobs) && jobs > 0 && jobs <= 16, "Use 1–16 concurrent transfers");
  assert(limit === Infinity || (Number.isSafeInteger(limit) && limit > 0), "Invalid limit");
  assert(!v.limit || (v.upload && !v.verify), "Use limit with upload only");
  return {
    jobs,
    limit,
    metres: !!(v.metres || v.groups),
    grouped: !!v.groups,
    nation: !!v["stage-us"],
    upload: v.upload,
    verify: v.verify
  };
}
async function main() {
  const options = parse(process.argv.slice(2));
  const release = inventory(options.nation, options.metres, options.grouped);
  console.log({ bucket: BUCKET, prefix: release.prefix, planned: release.total });
  if (!options.upload && !options.verify) return;
  assert(process.env.GRIDWILD_R2_BUCKET === BUCKET, "Check GridWild R2 target");
  mkdirSync(".netlify/terrain", { recursive: true });
  const db = journal(".netlify/terrain/" + release.prefix.split("/")[1] + ".sqlite", release);
  const client = createClient();
  let stop = false;
  process.once("SIGINT", () => {
    stop = true;
    process.exitCode = 130;
  });
  try {
    if (options.upload)
      console.log(await upload({ ...options, release, db, client, stopping: () => stop }));
    const summary = db.summary();
    console.log(summary);
    if (summary.completed !== release.total || stop) {
      if (options.verify) throw Error("Finish the terrain copy before verifying");
      return;
    }
    if (release.groups) assert.equal(summary.tiles, release.tileCount, "Incomplete tile count");
    if (options.verify || (options.upload && !options.nation)) {
      console.log({ listed: await reconcile(client, release, db) });
      if (!options.nation) {
        if (options.upload)
          await store(client, release.prefix + "coverage.json", pilotIndex(release));
        if (options.verify) await verifyPilot(release, db, options.jobs);
      }
    }
  } finally {
    client.destroy();
    db.close();
  }
}
module.exports = { retry, journal, store, upload, reconcile, parse };
if (require.main === module)
  main().catch((e) => {
    console.error(e.tile || "", e.name, status(e) || "", e.message);
    process.exitCode = 1;
  });
