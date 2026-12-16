const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const window = {};
const context = { window, setTimeout, clearTimeout };
const source = (file) => fs.readFileSync(path.join(__dirname, "../js", file), "utf8");
vm.runInNewContext(source("gw-patch-tiles.js"), context);
const { groups, expand } = window.GridWildPatchTiles;
const reserve = 35184495747001;
const current = () => true;
function rect(x, y, left, top, right, bottom, id = reserve) {
  const grid = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
    [left, top]
  ].map(([x, y]) => ({ x, y }));
  return {
    id: [x, y, left, top].join("/"),
    source: "basemap_pmtiles",
    basemap_id: id,
    tags: { kind: "nature_reserve", name: "Same name" },
    closed: true,
    clipped_to_tile: true,
    patch_tile: { x, y, z: 15, source: "test.pmtiles", layer: "landuse", extent: 4096, grid }
  };
}
const west = () => rect(9090, 13927, 300, 100, 4160, 3000);
const east = () => rect(9091, 13927, -64, 100, 900, 3000);
const tile = (...parks) => ({ parks, places: [] });
const xs = (ring) =>
  ring.map((p) => Math.round(((p.lng + 180) / 360) * 32768 * 4096) - 9090 * 4096);

test("only the two artificial edges disappear, allowing independent tile rounding", () => {
  const a = west(),
    b = east();
  b.patch_tile.grid[0].y = b.patch_tile.grid[4].y = 101;
  const result = groups([a, b]);
  assert.equal(result.length, 1);
  const [ring] = result[0].rings;
  const columns = xs(ring);
  assert.equal(Math.min(...columns), 300);
  assert.equal(Math.max(...columns), 4996);
  assert(!columns.includes(4160) && !columns.includes(4032));
  assert.deepEqual(ring[0], ring.at(-1));
  assert.equal(a.patch_tile.grid[1].x, 4160);
});

test("matching labels, near misses, unverified IDs and interior rings do not establish a seam", () => {
  const variants = [
    (f) => (f.basemap_id = 52776563815895),
    (f) => (f.basemap_id = undefined),
    (f) => (f.basemap_id = Number.MAX_SAFE_INTEGER + 1),
    (f) => (f.patch_tile.source = "other.pmtiles"),
    (f) => (f.patch_tile.layer = "landcover"),
    (f) => (f.tags.kind = "wetland"),
    (f) => (f.patch_tile.z = 14),
    (f) => f.patch_tile.grid.reverse(),
    (f) => (f.patch_tile.grid[0].y = f.patch_tile.grid[4].y = 108),
    (f) => f.patch_tile.x++,
    (f) => f.patch_tile.grid.forEach((p) => (p.y += 3000))
  ];
  for (const change of variants) {
    const b = east();
    change(b);
    const result = groups([west(), b]);
    assert.equal(result.length, 2, String(change));
    assert(result.every((g) => !g.rings));
  }
  assert.equal(groups([rect(2, 2, 300, 100, 4100, 900), rect(3, 2, -4, 100, 900, 900)]).length, 2);
});

test("one concave shape can continue into two fragments without bridging the gap", () => {
  const a = west();
  a.patch_tile.grid.splice(
    2,
    0,
    { x: 4160, y: 800 },
    { x: 2400, y: 800 },
    { x: 2400, y: 1500 },
    { x: 4160, y: 1500 }
  );
  const upper = rect(9091, 13927, -64, 100, 900, 800);
  const lower = rect(9091, 13927, -64, 1500, 650, 3000);
  const result = groups([a, upper, lower]);
  assert.equal(result.length, 1);
  assert.equal(result[0].rings.length, 1);
  const columns = xs(result[0].rings[0]);
  assert.equal(columns.filter((x) => x === 2400).length, 2);
  assert(!columns.includes(4160) && !columns.includes(4032));

  // Closing the gap from the other side would turn it into a hole. Until
  // patches support holes, preserve both original concave polygons.
  const b = east();
  b.patch_tile.grid.splice(
    4,
    0,
    { x: -64, y: 1500 },
    { x: 400, y: 1500 },
    { x: 400, y: 800 },
    { x: -64, y: 800 }
  );
  assert(groups([a, b]).every((group) => !group.rings));
});

test("buffer-only copies require matching vertices on the adjacent feature", () => {
  const sliver = rect(9090, 13927, 4117, 100, 4160, 3000);
  const real = rect(9091, 13927, 21, 100, 900, 3000);
  assert.equal(groups([sliver]).length, 1);
  assert.equal(groups([sliver, east()]).length, 2);
  const result = groups([sliver, real]);
  assert.equal(result.length, 1);
  assert.equal(result[0].features[0], real);
  assert.equal(result[0].parts[0].copies[0], sliver.id);
  real.basemap_id++;
  assert.equal(groups([sliver, real]).length, 2);
});

test("two disconnected islands with the same ID keep separate outlines", () => {
  const result = groups([
    west(),
    east(),
    rect(9090, 13927, 700, 3300, 4160, 3900),
    rect(9091, 13927, -64, 3300, 600, 3900)
  ]);
  assert.equal(result.length, 2);
  assert(result.every((g) => g.rings.length === 1 && g.features.length === 2));
});

test("recovery follows a missing corner from one starting tile and ignores another park", async () => {
  const seed = groups([rect(1, 1, 100, 100, 4160, 4160)])[0];
  const pages = {
    "2/1": tile(rect(2, 1, -64, 100, 900, 4160), rect(2, 1, -64, 100, 4160, 4160, 1)),
    "1/2": tile(rect(1, 2, 100, -64, 4160, 900)),
    "2/2": tile(rect(2, 2, -64, -64, 900, 900))
  };
  const calls = [];
  const result = await expand(
    seed,
    async ({ x, y }) => {
      const key = x + "/" + y;
      calls.push(key);
      return pages[key];
    },
    current
  );
  assert.deepEqual(calls.sort(), Object.keys(pages).sort());
  assert.equal(result.group.features.length, 4);
  assert.equal(result.group.rings.length, 1);
  assert.equal(result.group.rings[0].length, 9);
});

test("offline, unrelated or stale responses leave the current outline alone", async () => {
  const seed = groups([west()])[0];
  assert.equal(
    await expand(
      seed,
      async () => {
        throw Error("offline");
      },
      current
    ),
    null
  );
  const other = east();
  other.basemap_id++;
  assert.equal(await expand(seed, async () => tile(other), current), null);
  let active = true;
  const pending = expand(
    seed,
    async () => tile(east()),
    () => active
  );
  active = false;
  assert.equal(await pending, null);
});

test("an arbitrarily long feature respects the per-selection request budget", async () => {
  let reads = 0;
  const result = await expand(
    groups([west()])[0],
    async ({ x, y }) => {
      reads++;
      return tile(rect(x, y, -64, 100, 4160, 3000));
    },
    current
  );
  assert.equal(reads, 16);
  assert.equal(result.group.features.length, 17);
  assert.equal(result.group.rings.length, 1);
});
