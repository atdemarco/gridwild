const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { createShardIndex, createBundleCache } = require("../js/gw-metadata-regions");
const { AbortController } = globalThis;
test("a failed asset catalog can retry instead of retaining an aborted startup request", async () => {
  const vm = require("node:vm"),
    fs = require("node:fs"),
    path = require("node:path");
  let calls = 0;
  const manifest = {
    build_id: "retry",
    legacy_payloads: false,
    pmtiles_shard_manifest_file: "fine.json",
    metadata_shard_manifest_file: "metadata.json"
  };
  const window = {
    location: {
      href: "https://www.gridwild.com/?gwAssetManifest=https://assets.gridwild.com/test/manifest.json",
      search: "?gwAssetManifest=https://assets.gridwild.com/test/manifest.json"
    },
    localStorage: { getItem: () => null },
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(fs.readFileSync(path.resolve("js/gw-grid-assets.js"), "utf8"), {
    window,
    URL,
    URLSearchParams,
    AbortController,
    console: { info() {}, warn() {} },
    fetch: async () => {
      calls++;
      if (calls === 1) throw Error("startup aborted");
      return { ok: true, json: async () => manifest };
    }
  });
  await assert.rejects(window.GridWildAssets.loadManifest(), /startup aborted/);
  assert.equal((await window.GridWildAssets.loadManifest()).build_id, "retry");
  assert.equal(await window.GridWildAssets.assetUrl("heat"), null);
  assert(calls >= 2);
});
function pack(sx, sy, span, file = "pack.gz", region) {
  return { sx, sy, span, file, base_span: 256, __region: region };
}
test("negative bundle coordinates resolve every base address and stop exactly at the boundary", () => {
  const index = createShardIndex(256);
  index.addMany([
    pack(-4, 0, 1024, "west.gz", { id: "west", rx: -1, ry: 0 }),
    pack(0, 0, 1024, "east.gz", { id: "east", rx: 0, ry: 0 })
  ]);
  const west = index.map.get("-4_0");
  assert.equal(index.map.size, 32);
  assert.equal(index.keys(west).length, 16);
  assert.equal(index.map.get("-1_3"), west);
  assert.equal(index.map.get("0_0").file, "east.gz");
  assert(!index.map.has("4_0"));
  const view = index.forRange(
    { minIx: -1024, maxIx: 1023, minIy: 0, maxIy: 1023 },
    { ix: 0, iy: 0 }
  );
  assert.equal(view.length, 2);
  assert.equal(new Set(view.map((s) => s.packKey)).size, 2);
  assert.equal(
    index.forRange({ minIx: -1e8, maxIx: 1e8, minIy: -1e8, maxIy: 1e8 }, { ix: 0, iy: 0 }).length,
    2
  );
});
test("invalid, overlapping, region-crossing and conflicting-file layouts are rejected atomically", () => {
  const index = createShardIndex(256);
  index.addMany([pack(0, 0, 512, "existing.gz")]);
  const before = index.map.size;
  assert.throws(
    () => index.addMany([pack(8, 0, 256, "new.gz"), pack(1, 1, 256, "overlap.gz")]),
    /Overlapping/
  );
  assert.equal(index.map.size, before);
  assert(!index.map.has("8_0"));
  assert.throws(() => index.addMany([pack(4, 0, 1024, "existing.gz")]), /conflicting/);
  assert.throws(() => index.addMany([pack(1, 0, 512)]), /Invalid/);
  assert.throws(
    () => index.addMany([pack(64, 0, 1024, "out.gz", { id: "r", rx: 0, ry: 0 })]),
    /crosses/
  );
  assert.throws(() => index.addMany([pack(4, 0, 2048)]), /Invalid/);
});
test("legacy fixed 1024-cell metadata remains a single address per file", () => {
  const index = createShardIndex(1024);
  index.addMany([{ sx: -2, sy: 1, span: 1024, file: "legacy.gz" }]);
  assert.equal(index.map.size, 1);
  assert.equal(index.map.get("-2_1").span, 1024);
});
test("concurrent cell lookups share one bundle request and reuse the completed object", async () => {
  const loader = createBundleCache();
  let calls = 0,
    resolve;
  const result = { squares: { a: 1, b: 2 } };
  const work = () => {
    calls++;
    return new Promise((r) => {
      resolve = r;
    });
  };
  const a = loader.load("region:pack.gz", work),
    b = loader.load("region:pack.gz", work);
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(loader.pending.size, 1);
  resolve(result);
  assert.equal(await a, result);
  assert.equal(await b, result);
  assert.equal(
    await loader.load("region:pack.gz", () => {
      throw Error("should be cached");
    }),
    result
  );
  assert.equal(loader.pending.size, 0);
});
test("failed bundle requests clear pending state and can retry independently", async () => {
  const loader = createBundleCache();
  await assert.rejects(
    loader.load("bad.gz", async () => {
      throw Error("network");
    }),
    /network/
  );
  assert.equal(loader.pending.size, 0);
  assert.equal(loader.cache.size, 0);
  const next = { squares: {} };
  assert.equal(await loader.load("bad.gz", async () => next), next);
});
test("reset during a request discards its result without clearing a newer request", async () => {
  const loader = createBundleCache();
  let oldResolve, newResolve;
  const old = loader.load(
    "same.gz",
    () =>
      new Promise((r) => {
        oldResolve = r;
      })
  );
  await Promise.resolve();
  loader.clear();
  const fresh = loader.load(
    "same.gz",
    () =>
      new Promise((r) => {
        newResolve = r;
      })
  );
  await Promise.resolve();
  oldResolve({ old: true });
  assert.equal(await old, null);
  assert.equal(loader.pending.size, 1);
  assert.equal(loader.cache.size, 0);
  const value = { fresh: true };
  newResolve(value);
  assert.equal(await fresh, value);
  assert.equal(loader.cache.get("same.gz"), value);
});
