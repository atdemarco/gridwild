// Only immutable previews/<build>/ keys are writable. No deployment or promotion mode.
const fs = require("node:fs/promises");
const path = require("node:path");
const assert = require("node:assert/strict");
const { AbortSignal } = globalThis;
const { createReadStream } = require("node:fs");
const { GetObjectCommand } = require("@aws-sdk/client-s3");
const { createClient, putImmutable, fingerprints, sha } = require("./publish-us-basemap");
const { releaseFiles } = require("./grid-release-files");
const defaultConfig = require("../config/us-biodiversity-compact-pilot.json");
const { parseArgs } = require("./build-osm-basemap-shards");
const args = parseArgs(process.argv);
const config = { ...defaultConfig, build_id: args["build-id"] || defaultConfig.build_id };
assert(/^gridwild_us_inat_[A-Za-z0-9_-]+$/.test(config.build_id), "Invalid preview build ID");
const directory = path.resolve(
  args["release-root"]
    ? path.join(args["release-root"], "release")
    : path.join(".netlify/usa-biodiversity/pilot", config.build_id, "release")
);
const prefix = `previews/${config.build_id}/`,
  base = "https://assets.gridwild.com/";
const read = async (file) => JSON.parse(await fs.readFile(path.join(directory, file), "utf8"));
async function filesForRelease() {
  const m = await read("manifest.json");
  assert.equal(m.build_id, config.build_id);
  assert.equal(m.coverage.mode, "selected_areas_preview");
  assert.equal(
    m.legacy_payloads,
    false,
    "Repackage the preview with assemble-compact-grid-release.js before staging"
  );
  // Publish the entry point last so clients cannot discover a partial preview.
  return [...releaseFiles(directory).filter((file) => file !== "manifest.json"), "manifest.json"];
}
async function main() {
  const files = await filesForRelease(),
    client = createClient();
  const pointers = ["builds/current.json", "osm/protomaps/shards/current.json"];
  const snapshot = async () => {
    const out = {};
    for (const key of pointers) {
      const obj = await client.send(new GetObjectCommand({ Bucket: "gridwild-assets", Key: key }));
      out[key] = { etag: obj.ETag, sha256: sha(await obj.Body.transformToByteArray()) };
    }
    return out;
  };
  try {
    const before = await snapshot();
    let bytes = 0;
    const receipts = [];
    for (const file of files) {
      const local = path.join(directory, file),
        stat = await fs.stat(local),
        hash = await fingerprints(local);
      const key = prefix + file;
      assert(key.startsWith("previews/" + config.build_id + "/"));
      assert(!key.endsWith("current.json"));
      const type = file.endsWith(".gz")
        ? "application/gzip"
        : file.endsWith(".pmtiles")
          ? "application/vnd.pmtiles"
          : file.endsWith(".csv")
            ? "text/csv"
            : "application/json";
      const uploaded = await putImmutable(
        client,
        key,
        () => createReadStream(local),
        stat.size,
        hash.sha256,
        hash.md5,
        type
      );
      receipts.push({ file, bytes: stat.size, sha256: hash.sha256, ...uploaded });
      bytes += stat.size;
      if (receipts.length % 20 === 0)
        console.log(
          JSON.stringify({
            stage: "preview-staged",
            files: receipts.length,
            total: files.length,
            bytes
          })
        );
    }
    const checks = [];
    for (const file of files.filter((f) => f.endsWith(".pmtiles"))) {
      const r = await fetch(base + prefix + file, {
        headers: { Range: "bytes=0-126", Origin: "https://www.gridwild.com" },
        signal: AbortSignal.timeout(30000)
      });
      assert.equal(r.status, 206);
      const data = Buffer.from(await r.arrayBuffer());
      assert.equal(data.length, 127);
      assert.equal(data.subarray(0, 7).toString(), "PMTiles");
      assert.equal(data[7], 3);
      assert(/^bytes 0-126\//.test(r.headers.get("content-range")));
      assert(r.headers.get("etag"));
      assert(
        ["*", "https://www.gridwild.com"].includes(r.headers.get("access-control-allow-origin"))
      );
      checks.push({ file, status: r.status, range: r.headers.get("content-range") });
    }
    const after = await snapshot();
    assert.deepEqual(after, before, "Live pointers changed during preview staging");
    const report = {
      build_id: config.build_id,
      manifest_url: base + prefix + "manifest.json",
      files: files.length,
      bytes,
      receipts,
      range_checks: checks,
      live_pointers_before: before,
      live_pointers_after: after,
      live_pointers_unchanged: true
    };
    await fs.writeFile(
      path.join(directory, "../staging-report.json"),
      JSON.stringify(report, null, 2) + "\n"
    );
    console.log(
      JSON.stringify({
        stage: "preview-staged-and-verified",
        files: files.length,
        bytes,
        url: report.manifest_url,
        live_pointers_unchanged: true
      })
    );
  } finally {
    client.destroy();
  }
}
module.exports = { filesForRelease };
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
