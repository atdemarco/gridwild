// Correct advisory catalog sizes from verified receipts. Publishes two new JSON
// objects; existing immutable catalogs, tile archives and live pointers stay intact.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const config = require("../config/us-biodiversity-coarse-transport.json");
const { createClient, fingerprints, putImmutable } = require("./publish-us-basemap");
const { snapshot, checkCdn } = require("./build-us-heat-national");
const { recoverDelivery } = require("./heat-delivery-recovery");
const root = path.resolve(".netlify/usa-biodiversity/national", config.build_id);
const base = `https://assets.gridwild.com/previews/${config.build_id}/`;
const files = {
  catalog: "coarse_pmtiles/shards_manifest.sizes-v1.json",
  manifest: "manifest.sizes-v1.json"
};
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
function correctCatalog(catalog, receipts, assetBase) {
  const sizes = new Map();
  for (const r of receipts) {
    assert.equal(r.status, "staged_verified");
    for (const f of r.files) {
      if (!f.file.endsWith(".pmtiles")) continue;
      assert(f.bytes > 127);
      const url = new URL(f.file, assetBase).href;
      assert(!sizes.has(url), "Duplicate archive receipt");
      sizes.set(url, f.bytes);
    }
  }
  assert.equal(catalog.shards.length, sizes.size, "Every archive needs a verified receipt");
  const seen = new Set(),
    shards = catalog.shards.map((s) => {
      const url = new URL(s.file, assetBase).href,
        size = sizes.get(url);
      assert(size, "Missing archive receipt: " + s.id);
      assert(!seen.has(url));
      seen.add(url);
      assert(s.pmtiles_bytes === 0 || s.pmtiles_bytes === size, "Conflicting nonzero archive size");
      return { ...s, pmtiles_bytes: size };
    });
  return {
    ...catalog,
    catalog_revision: "verified-sizes-v1",
    total_pmtiles_bytes: shards.reduce((n, s) => n + s.pmtiles_bytes, 0),
    shards
  };
}
async function main() {
  assert(
    !fs.existsSync(path.join(root, "build.lock.json")),
    "Wait for the builder to release its lock"
  );
  const complete = read(path.join(root, "complete.json"));
  assert(complete.complete && complete.regions_staged === 2103);
  const receipts = fs
    .readdirSync(path.join(root, "receipts"))
    .filter((n) => n.endsWith(".json"))
    .map((n) => read(path.join(root, "receipts", n)));
  assert.equal(receipts.length, 2103);
  for (const r of receipts) {
    assert.equal(r.build_id, config.build_id);
    assert.equal(r.source_sha256, config.source_sha256);
  }
  const catalog = correctCatalog(
    read(path.join(root, "catalogs/coarse_pmtiles/shards_manifest.json")),
    receipts,
    base
  );
  const manifest = {
    ...read(path.join(root, "catalogs/manifest.json")),
    catalog_revision: "verified-sizes-v1",
    coarse_pmtiles_shard_manifest_file: base + files.catalog
  };
  for (const [file, value] of [
    [files.catalog, catalog],
    [files.manifest, manifest]
  ]) {
    const dest = path.join(root, "catalogs", file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, JSON.stringify(value, null, 2) + "\n");
  }
  const report = {
    build_id: config.build_id,
    archive_count: catalog.shards.length,
    archive_bytes: catalog.total_pmtiles_bytes,
    manifest_url: base + files.manifest,
    files,
    live_changed: false,
    published: false
  };
  if (process.argv.includes("--publish")) {
    const client = createClient();
    try {
      const before = await recoverDelivery(() => snapshot(client));
      assert.deepEqual(before, read(path.join(root, "live-pointers-after.json")));
      for (const file of [files.catalog, files.manifest]) {
        const local = path.join(root, "catalogs", file),
          hash = await fingerprints(local),
          bytes = fs.statSync(local).size;
        await recoverDelivery(async () => {
          await putImmutable(
            client,
            `previews/${config.build_id}/${file}`,
            () => fs.createReadStream(local),
            bytes,
            hash.sha256,
            hash.md5,
            "application/json"
          );
          await checkCdn(base + file, { file, bytes, sha256: hash.sha256 }, local);
        });
      }
      assert.deepEqual(await recoverDelivery(() => snapshot(client)), before);
      report.published = true;
    } finally {
      client.destroy();
    }
  }
  fs.mkdirSync(path.join(root, "validation"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "validation/catalog-revision.json"),
    JSON.stringify(report, null, 2) + "\n"
  );
  console.log(JSON.stringify(report));
}
module.exports = { correctCatalog };
if (require.main === module)
  main().catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
