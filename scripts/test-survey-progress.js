const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compute, indexHistory, walkCoverage } = require("../js/gw-survey-coverage");
const { read } = require("../js/gw-survey-atlas");
const grid = require("../js/gw-survey-grid");
const rules = require("../js/gw-survey-rules");
const vm = require("node:vm");
const fs = require("node:fs");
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

function fixture(findings) {
  const scope = {
    GridWildSurveyRules: rules,
    GridWildSurveyGrid: grid,
    GridWildGrid: {
      latLngToCell: ([lat, lng]) => {
        const [ix, iy] = grid.project({ lat, lng }).map(Math.floor);
        return { ix, iy };
      }
    }
  };
  for (const name of ["gw-pyrite-core", "gw-personal-atlas"])
    vm.runInNewContext(fs.readFileSync(require.resolve("../js/" + name), "utf8"), { window: scope });
  const atlas = scope.GridWildPersonalAtlas;
  const pages = [...atlas.groupChanges(findings, []).values()].map(rows => atlas.mergePage(null, rows));
  const meta = {
    player_id: "me", inat_id: 3, atlas_revision: 12,
    atlas_count: pages.reduce((n, page) => n + atlas.size(page), 0)
  };
  scope.GridWildObservationStore = {
    async visitAtlasPages(key, start, visit) {
      assert.deepEqual(key, ["me", 3]);
      start(meta);
      pages.forEach(visit);
    }
  };
  const owner = { player: "me", inat: 3, revision: 12, count: meta.atlas_count };
  return { scope, owner, meta, pages };
}

const saved = (id, x, changes = {}) => ({
  id: String(id), ...center(x, 0), acc: 20, d: survey.startDate,
  hp: true, icon: "Insecta", ord: "Lepidoptera", ...changes
});

test("archive and precise history use one survey rule set, without double counting feature overlaps", async () => {
  const { scope, owner } = fixture([
    saved(1, 0), saved(2, 1), saved(3, 1), saved(4, 3), saved(5, 4),
    saved(6, 1, { hp: false }), saved(7, 2), saved(8, 1, { d: survey.endDate }),
    saved(9, 4, { d: "2025-06-01" }), saved(10, 4, { d: null }),
    saved(11, 3, { hp: undefined }), saved(12, 3, { ord: null }),
    saved(13, 3, { ord: "other" }), saved(14, 3, { ord: "Diptera" }),
    saved(15, 3, { acc: 21 }), saved(16, 3, { geoprivacy: "private" }),
    saved(17, 3, { ord: null, tid: 47157 }), saved(18, 3, { ord: null, sci: "Lepidoptera" }),
    saved(4000000001, 1, { d: survey.startDate, t: "2025-02-28T22:50:00Z" })
  ]);
  const precise = new Set();
  const history = indexHistory([
    obs(1, 0), obs("2", 999), obs(3, 3, 0, { hasPhoto: false }),
    obs(4, 3, 0, { accuracy: 21 }), obs(5, 4, 0, { evidencePending: true })
  ], false, precise);
  const photos = indexHistory([obs("draft1", 1, 0, { source: "local_photo" }),
    obs("draft2", 5, 0, { source: "local_photo" })], true);
  const archive = await read(owner, precise, [], scope);
  const r = compute(survey, history, true, photos, archive);
  assert.deepEqual(compute(survey, history, false, photos, archive), {
    total: 7, observations: 6, sampled: 4, missing: 2, archived: 5, drafts: 2, possible: 1
  });
  assert.deepEqual(r.hits, [[0, 0], [1, 0], [3, 0], [4, 0]]);
  assert.deepEqual(r.groups.denseZones, [{ total: 2, sampled: 2, observations: 4 }]);
  assert.equal(r.groups.paths[0].observations, 3);
  assert.equal(r.groups.assets[1].observations, 3);
  assert.equal(r.raster.pixels[r.raster.pixels.length - 1], 3);
  assert.equal(compute({ ...survey, targetTaxon: "Diptera" }, history, false, null, archive).archived, 1);
  assert.equal(compute({ ...survey, targetTaxon: "Plantae" }, history, false, null, archive).sampled, 0);
});

test("a walk can include an archived find and can revisit a square sampled before Recent", async () => {
  const { scope, owner } = fixture([
    saved(1, 1), saved(2, 4, { t: "2025-03-01T15:30:00Z" }),
    saved(3, 4, { t: "2025-03-01T16:30:00Z" }), saved(4, 0, { hp: undefined })
  ]);
  const ids = ["2", "5", "6"];
  const archive = await read(owner, new Set(), ids, scope);
  const history = indexHistory([obs(5, 1), obs(6, 0)]);
  assert.deepEqual(walkCoverage([survey, survey], history, ids, Date.parse("2025-03-01T15:00Z"), archive),
    { sampled: 3, added: 1 });
});

test("the survey worker rejects mixed owners, stale revisions and truncated pages", async () => {
  const { scope, meta, owner, pages } = fixture([saved(1, 0)]);
  const load = () => read(owner, new Set(), [], scope);
  meta.inat_id = 4;
  await assert.rejects(load, /changed/);
  meta.inat_id = owner.inat;
  meta.atlas_revision++;
  await assert.rejects(load, /changed/);
  meta.atlas_revision--;
  pages.length = 0;
  await assert.rejects(load, /Incomplete/);
});
