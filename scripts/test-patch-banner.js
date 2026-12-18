const { test } = require("node:test");
const assert = require("node:assert/strict");
const { GridWildGeofence } = require("../js/gw-geofence");
const { GridWildPatchLocation } = require("../js/gw-patch-location");

test("outside proximity never enters and noisy fixes cannot complete a dwell", () => {
  const tracker = GridWildGeofence.create();
  const fix = (now, distanceM, accuracy = 6) =>
    tracker.update([{ id: 1, inside: !distanceM, distanceM }], accuracy, now);
  assert.equal(fix(0, 1).nextCheckMs, Infinity);
  assert.equal(fix(2000, 0).nextCheckMs, 1200);
  assert.deepEqual(fix(2800, 0, 100).ids, []);
  assert.deepEqual(fix(3900, 0).ids, []);
  assert.deepEqual(fix(5100, 0).ids, [1]);
  assert.equal(fix(5500, 9, 20).nextCheckMs, Infinity);
  assert.equal(fix(6000, 21).nextCheckMs, 2400);
  assert.deepEqual(fix(8100, 1).ids, [1]);
  assert.deepEqual(fix(9000, 20).ids, [1]);
  assert.deepEqual(fix(11400, 20).ids, []);
});

test("retains previews after a pan, pins an explicit selection and releases it on exit", () => {
  const a = { id: "A", radius: 20 },
    b = { id: "B", radius: 100 },
    c = { id: "C", radius: 8 };
  let saved = [b],
    previewed = [a],
    local = [c],
    scans = 0;
  const api = {
    saved: () => saved,
    previewed: () => previewed,
    namedPatchesAt: () => {
      scans++;
      return local;
    },
    orderedPatchChoices: (rows) => rows.sort((x, y) => x.radius - y.radius),
    patchRings: (p) => p.radius,
    bboxForRings: (r) => ({ minLat: -r, maxLat: r, minLng: -r, maxLng: r }),
    pointInRings: ({ lat }, r) => lat <= r,
    distanceToRingsM: ({ lat }, r) => lat - r,
    distanceM: (p, q) => Math.abs(p.lat - q.lat)
  };
  const membership = GridWildPatchLocation.create(api, GridWildGeofence.create());
  const fix = (now, lat, refresh) => membership.update({ lat, lng: 0, accuracy: 4 }, now, refresh);
  fix(0, 0);
  assert.equal(fix(1200, 0).selected.id, "C");
  assert.equal(scans, 1);
  membership.select(a);
  previewed = [];
  local = [];
  assert.equal(fix(1300, 0, true).selected.id, "A");
  assert.equal(fix(1500, 40).choices.length, 3);
  assert.equal(fix(3900, 40).selected.id, "B");
  saved = [];
  assert.equal(fix(4100, 40).choices.length, 0);
});

test("simultaneous entry and exit replace the old patch even when the count stays the same", () => {
  const a = { id: "a", x: 0 },
    b = { id: "b", x: 80 };
  const membership = GridWildPatchLocation.create(
    {
      saved: () => [a, b],
      previewed: () => [],
      namedPatchesAt: () => [],
      orderedPatchChoices: (r) => r,
      distanceM: () => 0,
      patchRings: (p) => p.x,
      bboxForRings: (x) => ({ minLat: x, maxLat: x, minLng: 0, maxLng: 0 }),
      pointInRings: () => true,
      distanceToRingsM: () => 80
    },
    GridWildGeofence.create({ enterMs: 1000, exitMs: 1000 })
  );
  const fix = (lat, now) => membership.update({ lat, lng: 0 }, now);
  fix(0, 0);
  assert.equal(fix(0, 1000).selected, a);
  fix(80, 2000);
  assert.equal(fix(80, 3000).selected, b);
});

test("large patch estimates count distinct observed cell centers, including unsampled cells", () => {
  const geometry = {};
  const api = {
    patchEcologySample: () => ({
      estimatedCellCount: 10000,
      sampled: true,
      cells: [],
      bounds: { minIx: 0, maxIx: 90, minIy: 0, maxIy: 90 }
    }),
    patchRings: () => [],
    cellCenterPoint: (ix, iy) => ({ ix, iy }),
    pointInRings: ({ ix }) => ix !== 7
  };
  const grid = { latLngToCell: ([lat, lng]) => ({ ix: Math.floor(lat), iy: Math.floor(lng) }) };
  assert.deepEqual(
    GridWildPatchLocation.personalCoverage(api, grid, { geometry }, [
      { lat: 1.1, lng: 3 },
      { lat: 1.4, lng: 3 },
      { lat: 1, lng: 4 },
      { lat: 7, lng: 4 },
      { lat: 300, lng: 3 },
      { lat: null, lng: 1 }
    ]),
    { total: 10000, observed: 2, sampled: true, percent: 0.0002 }
  );
  api.patchEcologySample = () => assert.fail("unchanged geometry was sampled again");
  assert.equal(GridWildPatchLocation.personalCoverage(api, grid, { geometry }, []).observed, 0);
});
