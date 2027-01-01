const { test } = require("node:test");
const assert = require("node:assert/strict");
const { GridWildPathModel: model } = require("../js/gw-path-model");
const scale = 180 / (Math.PI * 6371008.8);
const p = (x, y = 0) => ({ lng: x * scale, lat: y * scale });
const line = (points, tags = {}, id = 1) => ({ points, tags: { highway: "path", ...tags }, id });
const near = (actual, expected) =>
  assert(Math.abs(actual - expected) < 0.01, actual + " vs " + expected);
const grid = {
  latLngToCell: ([lat, lng]) => ({
    ix: Math.floor(lng / scale / 5),
    iy: Math.floor(lat / scale / 5)
  }),
  cellKey: (i, j) => i + "," + j,
  cellBounds: (i, j) => ({ sw: p(i * 5, j * 5), ne: p(i * 5 + 5, j * 5 + 5) })
};
test("paths join through bends, respect real forks, and keep grades and names distinct", () => {
  const path = line([p(0), p(10), p(20, 15)]),
    next = line([p(20, 15), p(30, 40)]);
  const [merged] = model.build([path, next]);
  assert.equal(merged.points.length, 4);
  assert.equal(model.build([next, path])[0].id, merged.id);
  assert.equal(model.build([path, line(next.points, { name: "New" })]).length, 2);
  const branch = line([p(10), p(10, 20)]);
  const parts = model.build([path, next, branch]);
  assert.equal(parts.length, 3);
  assert(parts.every((s) => s.connectedSegmentIds.length === 2));
  for (const tags of [{ bridge: "yes" }, { tunnel: true }, { layer: 1 }]) {
    const separated = model.build([path, next, line(branch.points, tags)]);
    assert.equal(separated.length, 2);
    assert(separated.every((s) => !s.connectedSegmentIds.length));
  }
  assert.equal(model.build([path, line([p(5, -3), p(5, 3)])]).length, 2);
});
test("tile buffers clip and matching edges rejoin even if IDs repeat", () => {
  const box = (w, e) => ({
    getWest: () => w * scale,
    getEast: () => e * scale,
    getSouth: () => -90,
    getNorth: () => 90
  });
  const first = { ...line([p(0), p(60)]), lineBounds: box(-10, 50) };
  const last = { ...line([p(40), p(100)]), lineBounds: box(50, 120) };
  const parts = model.build([first, last, last]);
  assert.equal(parts.length, 1);
  near(parts[0].lengthMeters, 100);
  assert.equal(model.build([first])[0].partial, true);
  assert.equal(model.build([first, line([p(20, 5), p(45, 5)])]).length, 2);
});
test("loops, long sections, malformed features and eligibility", () => {
  const loop = model.build([line([p(0), p(30), p(30, 40), p(0)])]);
  assert.equal(loop.length, 1);
  near(loop[0].lengthMeters, 120);
  const segments = model.build([line([p(0), p(355)])]);
  assert.equal(segments.length, 4);
  near(
    segments.reduce((n, l) => n + l.lengthMeters, 0),
    355
  );
  const rows = [
    line([p(0), p(8)], { highway: "residential" }),
    line([p(1), p(5)], { access: "private" }),
    line([null, p(1)]),
    line([p(1), p(1)])
  ];
  assert.equal(model.build(rows).length, 0);
  assert.equal(model.build(rows, { streets: true }).length, 1);
  assert.equal(model.build([line([p(0), p(10)], { highway: "cycleway", foot: "yes" })]).length, 1);
});
test("switchbacks use one station per square, and personal points use the exact buffer", () => {
  const path = model.measure([p(0), p(50), p(50, 6), p(0, 6)]);
  const s = model.corridor(path, grid, 6, 10);
  assert.equal(s.cells.length, new Set(s.samples.flatMap((t) => t.cells.map((c) => c.key))).size);
  assert(model.project(p(4, 5), path).along > 100);
  const obs = [
    { id: 1, ...p(4, 5) },
    { id: "1", ...p(45) },
    { id: 2, ...p(4, -6.1) },
    { id: 3, ...p(4, -5.9) }
  ];
  assert.equal(model.personal(s, obs).length, 2);
  assert.equal(model.personal(s, null), null);
  assert.equal(model.personal(s, []).length, 0);
  near(
    model.measure([
      { lat: 60, lng: 0 },
      { lat: 60, lng: 100 * scale }
    ]).lengthMeters,
    50
  );
});
test("stored square centers use existing Path stations and count an interval only once", () => {
  const s = model.corridor(model.measure([p(0),p(25)]), grid, 5, 10);
  const visit = (bounds, fn) => {
    assert.ok(bounds.minIx <= 0 && bounds.maxIx >= 4);
    fn(0,0,1,12000,"Pinus"); // same interval as a precise observation
    fn(4,-1,2,12001,"Acer"); // last five meters
    fn(4,0,3,12002,"Acer");
    fn(5,1,4,12003,"Other"); // center outside the corridor
  };
  const mine = model.personal(s, [{id: "5", ...p(3)}], visit);
  near(model.personalLength(s,mine), 15);
  assert.equal(s.archive.count, 3);
  assert.deepEqual([...s.archive.genera], ["Pinus","Acer"]);
  assert.deepEqual(s.archive.page(1,1), [{id:2,day:12001,gen:"Acer"}]);
  model.personal(s, [], null);
  assert.equal(s.archive, null);
  assert.equal(model.personalLength(s, []), 0);
});

test("length weighting includes the final short interval and smoothing never changes totals", () => {
  const s = model.corridor(model.measure([p(0), p(25)]), grid, 5, 10);
  const records = new Map([[s.samples.at(-1).cells[0].key, { count: 2 }]]);
  const mine = model.personal(s, [{ id: 1, ...p(24) }]);
  const merge = (rows) => ({
    count: rows.reduce((n, r) => n + r.count, 0),
    nActiveSquares: rows.length
  });
  for (const w of [0, 30]) {
    const r = model.summarize(s, records, mine, merge, w);
    near(r.density, 8);
    near(r.coverage, 0.2);
    near(r.personalCoverage, 0.2);
    near(r.longest, 20);
    assert.equal(r.metrics.count, 2);
  }
  assert.equal(model.summarize(s, new Map(), null, merge).personalCoverage, null);
});
