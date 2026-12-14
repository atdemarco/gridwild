const { test } = require("node:test");
const assert = require("node:assert/strict");
const { create } = require("../js/gw-metadata-regions");
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib");
function fixture() {
  const calls = [],
    indexed = [],
    observers = {},
    regions = [
      { id: "west", rx: -2, ry: 1, manifest_file: "west", observer_dictionary_file: "ow" },
      { id: "east", rx: -1, ry: 1, manifest_file: "east", observer_dictionary_file: "oe" }
    ];
  let fail = null;
  const api = create({
    manifest: { region_span_cells: 16384, shard_size: 256, regions },
    fetchJson: async (name) => {
      calls.push(name);
      if (name === fail) {
        fail = null;
        throw Error("temporary failure");
      }
      if (name === "west" || name === "east")
        return {
          shard_size: 256,
          shards: [{ file: name + "leaf" }],
          dictionaries_file: name + "dict"
        };
      if (name === "ow") return { 100: { login: "west user" } };
      if (name === "oe") return { 200: { login: "east user" } };
      return { taxa: [{ id: 1, name: name }] };
    },
    indexShard: (s) => indexed.push(s),
    indexDictionaries: (d) => d.taxa,
    mergeObservers: (d) => Object.assign(observers, d)
  });
  return {
    api,
    calls,
    indexed,
    observers,
    regions,
    fail: (name) => {
      fail = name;
    }
  };
}
test("negative cells select the right region; concurrent loads deduplicate; local taxon IDs stay separate", async () => {
  const f = fixture();
  const [a, b] = await Promise.all([f.api.forCell(-20000, 17000), f.api.forCell(-20000, 17000)]);
  assert.equal(a, b);
  assert.deepEqual(f.calls, ["west"]);
  const e = await f.api.forCell(-100, 17000);
  const [wd, ed] = await Promise.all([f.api.dictionary(a), f.api.dictionary(e)]);
  assert.equal(wd[0].id, ed[0].id);
  assert.notEqual(wd[0].name, ed[0].name);
  assert.equal(Object.keys(f.observers).length, 2);
  assert.equal(await f.api.dictionary(a), wd);
  assert.equal(f.calls.filter((x) => x === "westdict").length, 1);
});
test("a failed region and dictionary can retry without damaging another region", async () => {
  const f = fixture();
  f.fail("west");
  await assert.rejects(f.api.forCell(-20000, 17000));
  const e = await f.api.forCell(-100, 17000);
  await f.api.dictionary(e);
  const w = await f.api.forCell(-20000, 17000);
  f.fail("westdict");
  await assert.rejects(f.api.dictionary(w));
  await f.api.dictionary(w);
  assert.equal(f.calls.filter((x) => x === "east").length, 1);
});
test("country-scale filtered rendering fetches at most four regional catalogs", async () => {
  let count = 0;
  const regions = Array.from({ length: 2103 }, (_, rx) => ({
    id: String(rx),
    rx,
    ry: 0,
    manifest_file: String(rx)
  }));
  const api = create({
    manifest: { region_span_cells: 16384, shard_size: 256, regions },
    fetchJson: async () => {
      count++;
      return { shard_size: 256, shards: [] };
    },
    indexShard: () => {},
    indexDictionaries: (x) => x,
    mergeObservers: () => {}
  });
  const range = { minIx: 0, maxIx: 2103 * 16384, minIy: 0, maxIy: 16384 };
  await api.loadRange(range);
  assert.equal(count, 4);
  assert.equal(api.loadRange(range), null);
});
test("packaged metadata preserves every selected observation, monthly totals and unknown dates", () => {
  const cfg = require("../config/us-biodiversity-pilot.json"),
    root = path.resolve(".netlify/usa-biodiversity/pilot", cfg.build_id),
    selection = JSON.parse(fs.readFileSync(path.join(root, "selection.json")));
  let total = 0,
    undated = 0,
    cells = 0;
  for (const r of selection.regions) {
    const dir = path.join(root, "release/regions", r.key),
      m = JSON.parse(fs.readFileSync(path.join(dir, "metadata/metadata_manifest.json")));
    let obs = 0;
    for (const s of m.shards) {
      const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, s.file))));
      for (const c of data.cells) {
        cells++;
        let n = 0;
        for (const t of c[9]) {
          assert.equal(t[5].reduce((a, b) => a + b, 0) + (t[6] || 0), t[1]);
          n += t[1];
          undated += t[6] || 0;
        }
        assert.equal(n, c[2]);
        obs += n;
      }
    }
    assert.equal(obs, r.selection.observations);
    total += obs;
  }
  assert.equal(total, 209467);
  assert.equal(
    undated,
    selection.regions.reduce((n, r) => n + r.selection.undated, 0)
  );
  assert(cells > 90000);
});
