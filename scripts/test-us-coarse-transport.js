const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { assemble, publicCoarse } = require("./build-us-coarse-transport");
const config = require("../config/us-biodiversity-coarse-transport.json");
const { transportLayout } = require("./coarse-transport-layout");
function fixture() {
  const expected = {
    generated_at: "2026-12-13",
    regions: [{ key: "-1_2", cells: 2, observations: 3, coarse_cells: 6 }]
  };
  const report = {
    region: "-1_2",
    status: "staged_verified",
    build_id: config.build_id,
    source_sha256: config.source_sha256,
    cells: 2,
    observations: 3,
    coarse: {
      ...transportLayout([4, 8, 16, 32, 64, 128]),
      feature_count: 6,
      shards: [{ id: "one", file: "regions/-1_2/coarse/a.pmtiles", feature_count: 6 }]
    }
  };
  return {
    expected,
    report,
    catalogs: {
      manifest: {
        source_inputs: { canonical_sha256: config.source_sha256 },
        n_observations: 3,
        n_squares: 2
      }
    }
  };
}
test("coarse replacement reuses the complete original fine and nested metadata tree", () => {
  const { expected, report, catalogs } = fixture(),
    before = JSON.stringify({ report, catalogs }),
    result = assemble(expected, [report], catalogs),
    m = result["manifest.json"],
    prefix = `https://assets.gridwild.com/previews/${config.base_build_id}/`;
  assert.deepEqual(Object.keys(result), ["coarse_pmtiles/shards_manifest.json", "manifest.json"]);
  assert.equal(m.asset_base_url, prefix);
  assert.equal(m.pmtiles_shard_manifest_file, prefix + "pmtiles/shards_manifest.json");
  assert.equal(m.metadata_shard_manifest_file, prefix + "metadata/regions_manifest.json");
  assert(
    result["coarse_pmtiles/shards_manifest.json"].shards[0].file.startsWith(
      `https://assets.gridwild.com/previews/${config.build_id}/`
    )
  );
  assert.deepEqual(m.required_client_capabilities, ["coarse_transport_by_bin_v1"]);
  assert.equal(JSON.stringify({ report, catalogs }), before);
});
test("national entry cannot be published with missing, duplicate or changed region receipts", () => {
  const { expected, report, catalogs } = fixture();
  assert.throws(() => assemble(expected, [], catalogs));
  assert.throws(() => assemble(expected, [report, report], catalogs));
  assert.throws(() => assemble(expected, [{ ...report, observations: 4 }], catalogs));
  assert.throws(() => assemble(expected, [{ ...report, status: "built" }], catalogs));
});

test("regional catalogs cannot publish missing or stale zero archive sizes", () => {
  const c = { shards: [{ id: "one", file: "coarse/a.pmtiles", pmtiles_bytes: 0 }] };
  assert.throws(() => publicCoarse(c, "-1_2"), /size must be verified/);
  const result = publicCoarse({ ...c, shards: [{ ...c.shards[0], pmtiles_bytes: 12345 }] }, "-1_2");
  assert.equal(result.shards[0].pmtiles_bytes, 12345);
});
test("asset base applies to nested source metadata while new coarse URLs stay absolute", async () => {
  const code = fs.readFileSync(path.join(__dirname, "../js/gw-grid-assets.js"), "utf8"),
    state = { manifest: { asset_base_url: "https://assets.gridwild.com/previews/old/" } },
    c = {
      state,
      URL,
      getCatalog: async () => ({
        urls: { manifest: "https://assets.gridwild.com/previews/new/manifest.json" }
      })
    };
  vm.createContext(c);
  vm.runInContext(
    code.slice(
      code.indexOf("  async function assetRelativeUrl("),
      code.indexOf("  function rangeFriendlyUrl(")
    ),
    c
  );
  assert.equal(
    await c.assetRelativeUrl("regions/a/metadata/shard.gz"),
    "https://assets.gridwild.com/previews/old/regions/a/metadata/shard.gz"
  );
  assert.equal(
    await c.assetRelativeUrl("https://assets.gridwild.com/previews/new/coarse.pmtiles"),
    "https://assets.gridwild.com/previews/new/coarse.pmtiles"
  );
  state.manifest = {};
  assert.equal(
    await c.assetRelativeUrl("regions/a/old.pmtiles"),
    "https://assets.gridwild.com/previews/new/regions/a/old.pmtiles"
  );
});
