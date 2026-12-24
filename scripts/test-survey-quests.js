const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInThisContext } = require("node:vm");
const { createRequire } = require("node:module");
const { choose } = require("../netlify/functions/_survey-quest");
const rules = require("../js/gw-survey-rules");
const authority = require("../netlify/functions/_quest-authority");
const painted = (...gridCells) => [{ gridCells }];
const point = (x, y) => ({
  lat: (Math.atan(Math.sinh((y * 6.096) / 6378137)) * 180) / Math.PI,
  lng: (x * 6.096 * 180) / Math.PI / 6378137
});
const polygon = (a, b) => [point(a, a), point(b, a), point(b, b), point(a, b)];
const coords = (a, b) => [...polygon(a, b), point(a, a)].map(({ lat, lng }) => [lng, lat]);

test("hard boundary, union, GeoJSON holes, hand-drawn and painted exclusions", () => {
  const imported = {
    geojson: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "MultiPolygon", coordinates: [[coords(4, 7), coords(5, 6)]] }
        }
      ]
    }
  };
  const shape = {
    boundary: [...polygon(0, 3), imported],
    exclusions: [polygon(0, 2), painted([2, 2], [6, 6])],
    denseZones: [painted([5, 5], [2, 2], [9, 9])]
  };
  rules.validateGeometry(shape);
  const found = new Set();
  for (let i = 0; i < 500; i++) found.add(choose(shape).cellKey);
  assert.equal(found.size, 11);
  for (const key of ["5,5", "2,2", "0,0", "6,6", "9,9"]) assert.ok(!found.has(key));
  assert.throws(
    () => choose({ boundary: painted([1, 1]), exclusions: [painted([1, 1])] }),
    /excluded/
  );
  assert.throws(() => choose({ boundary: [] }), /boundary/);
});
test("weighted targets prefer dense squares, stations and paths. Exclusions win", () => {
  const g = {
    boundary: painted([0, 0], [10, 0], [20, 0], [30, 0], [40, 0]),
    denseZones: [painted([10, 0], [40, 0])],
    assets: [point(20.5, 0.5), point(40, 0.5)],
    paths: [[point(29, 0.5), point(31, 0.5)]],
    exclusions: [painted([40, 0])]
  };
  let seed = 1;
  const rng = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < 10000; i++) counts[choose(g, rng).ix / 10]++;
  // Allow four binomial standard deviations for each category.
  [1000, 4000, 3000, 2000].forEach((n, i) =>
    assert.ok(Math.abs(counts[i] - n) < 4 * Math.sqrt(n * (1 - n / 10000)), counts.join(","))
  );
  // For a two-square draw the second square wins exactly below weight/(1+weight).
  for (const [x, w] of [
    [10, 4],
    [20, 3],
    [30, 2]
  ]) {
    const pair = { ...g, boundary: painted([0, 0], [x, 0]) };
    assert.equal(choose(pair, () => w / (1 + w) - 0.00001).ix, x);
    assert.equal(choose(pair, () => w / (1 + w) + 0.00001).ix, 0);
  }
  assert.equal(counts[4], 0);
});
test("bad files and incomplete dates are rejected before replacing anything", () => {
  for (const boundary of [
    painted([1, null]),
    painted([1, 1.5]),
    [point(0, 0)],
    [{ geojson: { type: "Polygon", coordinates: [[[1, 2]]] } }]
  ]) {
    assert.throws(() => rules.validateGeometry({ boundary }));
  }
  assert.throws(() =>
    rules.snapshot({ timeRange: "custom", startDate: "2026-02-30", endDate: "2026-03-04" })
  );
  assert.throws(() => rules.snapshot({ timeRange: "weekend" }));
  assert.throws(() =>
    rules.snapshot({ timeRange: "custom", startDate: "2026-03-04", endDate: "2026-03-01" })
  );
  assert.deepEqual(rules.snapshot({ timeRange: "permanent", startDate: "2019-09-09" }), {
    taxon: "Any"
  });
});
function handler(db, fn = "create-quest", mocks = {}) {
  const file = require.resolve("../netlify/functions/" + fn);
  const local = createRequire(file),
    exports = {};
  runInThisContext("(function(exports,require,process){" + readFileSync(file, "utf8") + "\n})")(
    exports,
    (name) =>
      name === "@supabase/supabase-js"
        ? { createClient: () => db }
        : name === "./_gridwild-player-session"
          ? { ...local(name), authorizePlayerRequest: async () => {} }
          : mocks[name] || local(name),
    { env: {} }
  );
  return exports.handler;
}
test("real issuance handler overrides client target and rules. Claims honor frozen constraints and manual reward", async () => {
  const survey = {
    name: "Plot",
    timeRange: "custom",
    startDate: "2024-01-01",
    endDate: "2024-02-02",
    targetTaxon: "Lepidoptera",
    geometries: { boundary: painted([-1400000, 770000]) }
  };
  const db = {
    from(table) {
      assert.equal(table, "surveys");
      return this;
    },
    select() {
      return this;
    },
    eq(k, id) {
      assert.equal(id, "plot");
      return this;
    },
    maybeSingle() {
      return { data: { survey_json: survey, owner_player_id: "a", public_mode: "private" } };
    },
    rpc(name, args) {
      assert.equal(name, "gridwild_issue_quest");
      assert.equal(args.p_reward_wildpoints, 0);
      return { data: { quest: { recipe: args.p_recipe } } };
    }
  };
  const create = handler(db);
  const call = (player_id, source = "manual", quest_type = "explore") =>
    create({
      body: JSON.stringify({
        player_id,
        title: "Test",
        recipe: { surveyId: "plot", targetLocation: "anywhere", iconicTaxon: "Any", quantity: 5 },
        source,
        quest_type
      })
    });
  assert.equal((await call("b")).statusCode, 404);
  assert.equal((await call("a", "today")).statusCode, 422);
  assert.equal((await call("a", "manual", "identify")).statusCode, 422);
  const response = await call("a");
  assert.equal(response.statusCode, 200, response.body);
  const { quest } = JSON.parse(response.body);
  const { recipe: r } = quest;
  assert.equal(r.quantity, 1);
  assert.equal(r.targetLocation, "specific_square");
  assert.equal(r.target.cellKey, "-1400000,770000");
  survey.targetTaxon = "Aves";
  survey.startDate = "2025-04-03";
  survey.geometries.boundary = [];
  const obs = {
    time_observed_at: "2024-02-03T04:30:00Z",
    observed_on: "2024-02-02",
    taxon: { iconic_taxon_name: "Insecta", ancestors: [{ name: "Lepidoptera" }] },
    photos: [{}],
    positional_accuracy: 10,
    geojson: { coordinates: [r.target.lng, r.target.lat] }
  };
  const check = (patch) =>
    authority.assertObservationQualifiesForQuest({ ...obs, ...patch }, quest);
  check({});
  check({ observed_on: "2024-01-01" });
  assert.throws(() => check({ observed_on: "2024-02-03" }), /dates/);
  assert.throws(() => check({ observed_on: "2023-12-31" }), /dates/);
  assert.throws(
    () => check({ taxon: { iconic_taxon_name: "Insecta", ancestors: [{ name: "Diptera" }] } }),
    /taxon/
  );
  assert.throws(
    () => check({ geojson: { coordinates: [r.target.lng + 0.00007, r.target.lat] } }),
    /outside/
  );
  assert.throws(() => check({ photos: [] }), /photo/);
  assert.throws(() => check({ positional_accuracy: 21 }), /GPS/);
  check({ taxon: { iconic_taxon_name: "Insecta", ancestor_ids: [47157] } });
  assert.throws(
    () => authority.assertRewardQuestOwned({ ...quest, created_by: "a" }, "b"),
    /issued/
  );
  // Run the actual claim handler without publishing an observation or issuing points.
  const writes = [];
  const access = { requireStartedQuest: async () => ({ quest }) };
  const observation = { ...obs, id: 1234 };
  const claim = handler(
    {
      from(table) {
        assert.equal(table, "quest_evidence");
        return this;
      },
      upsert(row) {
        writes.push(row);
        return this;
      },
      select() {
        return this;
      },
      single() {
        return { data: writes.at(-1) };
      }
    },
    "claim-quest-evidence",
    {
      "./_quest-access": access,
      "./_inat-authority": {
        fetchINatObservation: async () => observation,
        fetchINatTaxonContext: async () => observation.taxon,
        requireLinkedINatUser: async () => ({ user: { id: 1 } }),
        assertOwnedObservation: () => {},
        observationCoordinates: require("../netlify/functions/_inat-authority")
          .observationCoordinates
      },
      "./_achievement-authority": { recordVerifiedObservation: async () => [] }
    }
  );
  const event = { body: JSON.stringify({ player_id: "a", quest_id: "q", obs_id: 1234 }) };
  observation.positional_accuracy = 21;
  assert.equal((await claim(event)).statusCode, 422);
  assert.equal(writes.length, 0);
  observation.positional_accuracy = 10;
  const result = await claim(event);
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(writes[0].payload.target_cell_key, r.target.cellKey);
  assert.equal(writes[0].status, "verified");
  const complete = handler(
    {
      rpc(name, params) {
        assert.equal(name, "gridwild_complete_quest");
        assert.equal(params.p_quest_id, "q");
        return { data: { reward: authority.questReward(r, "manual") } };
      }
    },
    "complete-quest",
    { "./_quest-access": access }
  );
  assert.equal(JSON.parse((await complete(event)).body).reward, 0);
});
