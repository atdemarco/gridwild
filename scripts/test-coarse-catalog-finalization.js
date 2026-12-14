const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { correctCatalog } = require("./finalize-us-coarse-transport");
const base = "https://assets.gridwild.com/previews/test/";
const receipt = {
  status: "staged_verified",
  files: [{ file: "regions/a/coarse/a.pmtiles", bytes: 12345 }]
};
const catalog = {
  shards: [{ id: "a", file: base + "regions/a/coarse/a.pmtiles", pmtiles_bytes: 0 }]
};
test("zero advisory sizes are filled from verified receipts without changing URLs or input", () => {
  const before = JSON.stringify(catalog),
    r = correctCatalog(catalog, [receipt], base);
  assert.equal(r.shards[0].pmtiles_bytes, 12345);
  assert.equal(r.total_pmtiles_bytes, 12345);
  assert.equal(r.shards[0].file, catalog.shards[0].file);
  assert.equal(JSON.stringify(catalog), before);
  assert.deepEqual(correctCatalog(r, [receipt], base), r);
});
test("missing, duplicate, unverified and conflicting sizes prevent publication", () => {
  assert.throws(() => correctCatalog(catalog, [], base));
  assert.throws(() => correctCatalog(catalog, [receipt, receipt], base));
  assert.throws(() => correctCatalog(catalog, [{ ...receipt, status: "built" }], base));
  assert.throws(() =>
    correctCatalog(
      { ...catalog, shards: [{ ...catalog.shards[0], pmtiles_bytes: 999 }] },
      [receipt],
      base
    )
  );
  assert.throws(() =>
    correctCatalog(
      { ...catalog, shards: [{ ...catalog.shards[0], file: base + "wrong.pmtiles" }] },
      [receipt],
      base
    )
  );
});
