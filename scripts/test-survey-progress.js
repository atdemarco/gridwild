const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compute, indexHistory } = require("../js/gw-survey-coverage");
const { center } = require("../js/gw-survey-grid");
const area = (...gridCells) => [{ gridCells }];
const survey = {
  name: "Spring count",
  timeRange: "custom",
  startDate: "2025-03-01",
  endDate: "2025-05-31",
  targetTaxon: "Lepidoptera",
  geometries: {
    boundary: area([0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [0, 1], [0, 2]),
    exclusions: [area([2, 0])],
    paths: [
      [center(0, 0), center(1, 0)],
      [center(4, 0), center(5, 0)]
    ],
    denseZones: [area([1, 0], [2, 0], [3, 0])],
    assets: [center(0, 0), center(5, 0), center(12, 12)]
  }
};
const obs = (id, x, y = 0, overrides = {}) => ({
  id,
  ...center(x, y),
  accuracy: 20,
  observed_on: survey.startDate,
  iconic_taxon_name: "Insecta",
  ancestorIds: [47157],
  hasPhoto: true,
  ...overrides
});
test("past sightings count once per square, including the date endpoints, even without a quest", () => {
  const history = indexHistory([
    obs(1, 0),
    obs("1", 0),
    obs(2, 0),
    obs(3, 3, 0, { observed_on: survey.endDate }),
    obs(4, 2),
    obs(5, 6)
  ]);
  const r = compute(survey, history);
  assert.deepEqual(compute(survey, history, false), {
    total: 7,
    observations: 3,
    sampled: 2,
    missing: 0
  });
  assert.deepEqual(r.hits, [
    [0, 0],
    [3, 0]
  ]);
  assert.deepEqual(r.groups.denseZones, [{ sampled: 1, total: 2, observations: 1 }]);
  assert.deepEqual(r.groups.paths, [
    { sampled: 1, total: 3, observations: 2 },
    { sampled: 1, total: 3, observations: 1 }
  ]);
  assert.deepEqual(
    r.groups.assets.map((v) => v.sampled),
    [1, 1, 0]
  );
  assert.equal(r.groups.assets[2].total, 0);
  assert.deepEqual(
    Array.from(r.raster.pixels),
    [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 2, 1, 0, 2, 1, 1]
  );
});
test("station radius is two squares, path corridor one, excluding blocked squares", () => {
  const r = compute(survey, indexHistory([obs(1, 0, 2), obs(2, 2)]));
  assert.equal(r.groups.paths[0].sampled, 0);
  assert.equal(r.groups.assets[0].sampled, 1);
  assert.equal(r.groups.assets[1].sampled, 0);
});
test("require photos, precise real coordinates, taxon, dates and confirmed uploads", () => {
  const bad = [
    { accuracy: null },
    { accuracy: 0 },
    { accuracy: 20.01 },
    { accuracy: -2 },
    { lat: null },
    { obscuredLocation: true },
    { source: "draft" },
    { evidencePending: true },
    { observed_on: "2025-02-28" },
    { observed_on: "2025-06-01" },
    { hasPhoto: false, photo_url: "test" },
    { ancestorIds: [47822] }
  ];
  const history = indexHistory([
    ...bad.map((item, i) => obs(10 + i, 0, 0, item)),
    obs(1, 1, 0, { hasPhoto: undefined }),
    obs(2, 1, 0, { ancestorIds: undefined }),
    obs(3, 1, 0, { ancestorIds: undefined, surveyOrder: "Lepidoptera" }),
    obs(4, 1, 0, {
      ancestorIds: undefined,
      ancestors: [{ name: "Lepidoptera" }],
      hasPhoto: undefined,
      photo_square_url: "cached"
    })
  ]);
  assert.deepEqual(compute(survey, history, false), {
    total: 7,
    sampled: 1,
    observations: 2,
    missing: 2
  });
});
test("ongoing surveys include older observations, edits recompute, exclusion wins", () => {
  const history = indexHistory([
    obs(1, 1, 0, { observed_on: "2004-01-01", iconic_taxon_name: "Aves", ancestorIds: [] })
  ]);
  const c = { ...survey, timeRange: "permanent", targetTaxon: "Aves" };
  assert.equal(compute(c, history).sampled, 1);
  assert.equal(compute({ ...c, targetTaxon: "Plantae" }, history).sampled, 0);
  assert.throws(
    () =>
      compute(
        { ...c, geometries: { boundary: area([1, 0]), exclusions: [area([1, 0])] } },
        history
      ),
    /excluded/
  );
});
