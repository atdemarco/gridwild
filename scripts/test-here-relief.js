const assert = require("node:assert/strict");
const test = require("node:test");
const { plan, level, sampler, height, unpack, reserve, covered } = require("../js/gw-here-relief");
const { coverage, count, keyAt } = require("./plan-terrain-r2");
const size = 6.096;
const location = (lon, lat) => ({
  ix: (((lon * Math.PI) / 180) * 6378137) / size,
  iy: (Math.asinh(Math.tan((lat * Math.PI) / 180)) * 6378137) / size
});
test("national footprint, borders, dateline and row lookup agree with the client", () => {
  const rows = { 11: coverage(11), 13: coverage(13) };
  assert.equal(count(rows[11]), 170830);
  assert.equal(count(rows[13]), 2682296);
  for (const z of [11, 13]) {
    for (const i of [0, count(rows[z]) - 1])
      assert.ok(covered(rows, keyAt(z, rows[z], i).slice(0, -4)));
    for (const spans of Object.values(rows[z])) {
      assert.equal(spans.length % 2, 0);
      for (let i = 0; i < spans.length; i += 2) {
        assert.ok(spans[i] >= 0 && spans[i + 1] < 2 ** z && spans[i] <= spans[i + 1]);
        if (i) assert.ok(spans[i] > spans[i - 1] + 1);
      }
    }
  }
  for (const point of [
    [-77.04, 38.91],
    [-105.3, 40],
    [-157.86, 21.31],
    [-149.9, 61.2],
    [-80.4, 25.1],
    [-122.4, 37.8],
    [180, 52],
    [-180, 52]
  ]) {
    const keys = plan(location(...point), size);
    assert.ok(keys.length >= 2 && keys.length <= 8);
    for (const k of keys) assert.ok(covered(rows, k), point + " " + k);
  }
  assert.ok(plan(location(0, 51.5), size).every((k) => !covered(rows, k)));
  assert.deepEqual(plan(location(180, 52), size).sort(), plan(location(-180, 52), size).sort());
});
test("decode elevation including negative heights and interpolate across tile seams", () => {
  const values = unpack(Uint8Array.of(127, 255, 128, 255, 128, 100, 64, 255));
  assert.equal(values[0], -0.5);
  assert.equal(values[1], 100.25);
  const tiles = new Map();
  for (const key of plan({ ix: 0, iy: 0 }, size))
    tiles.set(
      key,
      new Float32Array(65536).fill(
        key.startsWith("11/") ? 100 : key.startsWith("13/4095/") ? 20 : 40
      )
    );
  assert.equal(level(tiles, size, 13)(0, 0), 30);
  const read = sampler(tiles, size, { ix: 0, iy: 0 });
  assert.equal(read(-2, 0), 20);
  assert.equal(read(158, 0), 70);
  assert.equal(read(200, 0), 100);
  assert.equal(sampler(new Map(), size, { ix: 0, iy: 0 }), null);
  assert.equal(height(0, 0, 0), 0);
  assert.ok(height(12, 2, 0) > 12 / 8);
  assert.ok(height(10000, 2, 0) < 6);
  assert.ok(height(-10000, 0, 0) > -4);
});
test("daily reservations persist, fail closed, and reset at UTC midnight", () => {
  let stored;
  const disk = { getItem: () => stored, setItem: (_, value) => (stored = value) };
  for (let i = 0; i < 12; i++) assert.ok(reserve(disk, 1));
  assert.equal(reserve(disk, 86399999), false);
  assert.ok(reserve(disk, 86400000));
  assert.equal(reserve(null, 86400000), false);
});
