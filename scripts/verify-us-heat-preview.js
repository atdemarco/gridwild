// Read-only CDN checks for an explicitly staged preview. No upload or promotion.
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  zlib = require("node:zlib");
const { AbortSignal } = globalThis;
const { GetObjectCommand } = require("@aws-sdk/client-s3");
const { createClient, sha } = require("./publish-us-basemap");
const { releaseFiles } = require("./grid-release-files");
const { parseArgs } = require("./build-osm-basemap-shards");
async function main() {
  const args = parseArgs(process.argv);
  assert(args["release-root"], "Provide --release-root for an existing staged preview");
  const root = path.resolve(args["release-root"]),
    release = path.join(root, "release"),
    staging = JSON.parse(await fs.readFile(path.join(root, "staging-report.json"), "utf8"));
  const base = `https://assets.gridwild.com/previews/${staging.build_id}/`;
  assert.equal(staging.manifest_url, base + "manifest.json");
  assert(/^gridwild_us_inat_[A-Za-z0-9_-]+$/.test(staging.build_id));
  const files = releaseFiles(release),
    receipts = new Map(staging.receipts.map((r) => [r.file, r])),
    checks = [];
  assert.deepEqual([...receipts.keys()].sort(), [...files].sort());
  const origin = "https://www.gridwild.com";
  function headers(response, file) {
    assert(["*", origin].includes(response.headers.get("access-control-allow-origin")), file);
    assert(response.headers.get("etag"), file + " ETag");
    assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert(
      /(?:^|,)\s*etag\s*(?:,|$)/i.test(response.headers.get("access-control-expose-headers") || ""),
      file + " exposes ETag to browsers"
    );
  }
  for (const file of files) {
    const tile = file.endsWith(".pmtiles"),
      response = await fetch(base + file, {
        headers: { Origin: origin, ...(tile ? { Range: "bytes=0-126" } : {}) },
        signal: AbortSignal.timeout(30000)
      });
    assert.equal(response.status, tile ? 206 : 200, file);
    headers(response, file);
    const body = Buffer.from(await response.arrayBuffer());
    if (tile) {
      assert.equal(body.length, 127);
      assert.equal(body.subarray(0, 7).toString(), "PMTiles");
      assert.equal(body[7], 3);
      assert.equal(
        response.headers.get("content-range"),
        `bytes 0-126/${receipts.get(file).bytes}`
      );
      // The client uses status, Content-Length and ETag for its range guard.
      // Content-Range is checked at the server above; record its browser
      // exposure for diagnostics without requiring a bucket-wide CORS change.
    } else {
      assert.equal(body.length, receipts.get(file).bytes, file + " length");
      assert.equal(sha(body), receipts.get(file).sha256, file + " public SHA256");
      const gzip = file.endsWith(".gz");
      if (gzip) {
        assert.equal(
          response.headers.get("content-encoding"),
          null,
          "Gzip files must not be decoded twice"
        );
        assert.match(response.headers.get("content-type") || "", /^application\/gzip\b/);
      } else assert.match(response.headers.get("content-type") || "", /^application\/json\b/);
      JSON.parse((gzip ? zlib.gunzipSync(body) : body).toString("utf8"));
    }
    checks.push({
      file,
      status: response.status,
      bytes_read: body.length,
      hash_verified: !tile,
      exposed_headers: response.headers.get("access-control-expose-headers"),
      passed: true
    });
  }
  const tile = files.find((f) => f.endsWith(".pmtiles"));
  const preflight = await fetch(base + tile, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "range"
    },
    signal: AbortSignal.timeout(30000)
  });
  assert(preflight.ok, "Range preflight");
  assert(["*", origin].includes(preflight.headers.get("access-control-allow-origin")));
  assert(/get/i.test(preflight.headers.get("access-control-allow-methods") || ""));
  assert(/range|\*/i.test(preflight.headers.get("access-control-allow-headers") || ""));
  const client = createClient(),
    pointers = {};
  try {
    for (const key of Object.keys(staging.live_pointers_before)) {
      const object = await client.send(
        new GetObjectCommand({ Bucket: "gridwild-assets", Key: key }),
        {
          abortSignal: AbortSignal.timeout(30000)
        }
      );
      pointers[key] = { etag: object.ETag, sha256: sha(await object.Body.transformToByteArray()) };
    }
  } finally {
    client.destroy();
  }
  assert.deepEqual(
    pointers,
    staging.live_pointers_before,
    "Live pointers remain unchanged since staging"
  );
  const report = {
    build_id: staging.build_id,
    manifest_url: staging.manifest_url,
    checks,
    metadata_hash_checks: checks.filter((c) => c.hash_verified).length,
    range_checks: checks.filter((c) => !c.hash_verified).length,
    range_preflight_passed: true,
    live_pointers: pointers,
    live_pointers_unchanged: true
  };
  await fs.writeFile(
    path.join(root, "cdn-verification.json"),
    JSON.stringify(report, null, 2) + "\n"
  );
  console.log(
    JSON.stringify({
      stage: "cdn-verified",
      files: checks.length,
      metadata_hash_checks: report.metadata_hash_checks,
      range_checks: report.range_checks,
      live_pointers_unchanged: true
    })
  );
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.stack);
    process.exitCode = 1;
  });
