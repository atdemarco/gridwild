const assert = require("node:assert/strict"),
  { test } = require("node:test"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const authority = require("../netlify/functions/_quest-authority");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const now = () => new Date().toISOString();
const point = { lat: 38.9, lng: -77 };
const center = authority.targetCellKeyForCoordinates(point).split(",").map(Number);
const quest = {
  id: "quest-1",
  dbId: "quest-1",
  source: "db",
  recipe: {
    iconicTaxon: "Any",
    evidence: "photo_gps20",
    timeframe: "today",
    quantity: 3,
    targetLocation: "specific_square",
    target: { ix: center[0], iy: center[1], radiusCells: 4 }
  }
};
const raw = (id = 101, extra = {}) => ({
  id,
  user: { id: 42 },
  geojson: { coordinates: [point.lng, point.lat] },
  positional_accuracy: 8,
  time_observed_at: now(),
  photos: [{ id: 1 }],
  taxon: { iconic_taxon_name: "Plantae", name: "Plantae" },
  quality_grade: "needs_id",
  ...extra
});
const draft = (id) => ({
  id: "draft-" + id,
  status: "uploaded",
  observedAt: now(),
  location: { ...point, accuracyMeters: 8 },
  handoff: { inatObservationId: id, inatUserId: 42, gridwildPlayerId: "player-a" }
});
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
function harness(options = {}) {
  let actor = { playerId: "player-a", session: "session-a", id: 42, login: "naturalist" };
  const listeners = new Map(),
    requests = [],
    messages = [];
  let completed = 0;
  const window = {
    __gwState: { quests: [], questEvidence: [] },
    addEventListener: (name, fn) => {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    dispatchEvent: (e) => {
      for (const fn of listeners.get(e.type) || []) fn(e);
    },
    showGridWildToast: (message) => messages.push(message),
    GridWildDraftObservations: { loadDrafts: () => options.drafts || [] },
    GridWildRecentINat: {
      getRecentObservations: () => options.recent || [],
      getCache: () => ({ username: options.cacheUser || "naturalist" })
    },
    getCellKeyForLatLng: (lat, lng) => authority.targetCellKeyForCoordinates({ lat, lng }),
    GridWildQuests: { getVisibleQuests: () => [quest] }
  };
  window.GridWildINatAuth = {
    getUser: () => ({ id: actor.id, login: actor.login }),
    refresh: async () => ({ user: { id: actor.id, login: actor.login } }),
    apiFetch: async (url) => {
      requests.push(url);
      return options.fetch
        ? options.fetch(new URL(url))
        : response({
            total_results: options.observations?.length || 0,
            results: options.observations || []
          });
    }
  };
  window.GridWildAPI = {
    getPlayerId: () => actor.playerId,
    getSessionToken: () => actor.session,
    claimQuestEvidence: async (q, id) =>
      options.claim
        ? options.claim(q, id)
        : {
            evidence: {
              quest_id: q,
              obs_id: id,
              player_id: actor.playerId,
              status: "verified",
              payload: { lat: point.lat, lng: point.lng }
            }
          },
    completeQuest: async () => {
      completed++;
      return { player: {}, reward: 1 };
    }
  };
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({}),
    head: { appendChild() {} }
  };
  const context = {
    window,
    document,
    localStorage: { getItem: () => null, setItem() {} },
    URL,
    console: { warn() {} },
    CustomEvent: class {
      constructor(type) {
        this.type = type;
      }
    },
    setTimeout,
    requestAnimationFrame: (fn) => fn()
  };
  vm.createContext(context);
  vm.runInContext(read("js/gw-quest-observations.js"), context);
  vm.runInContext(read("js/gw-quest-evidence.js"), context);
  return {
    window,
    api: window.GridWildQuestObservations,
    ui: window.GridWildQuestEvidence,
    requests,
    messages,
    completed: () => completed,
    changeAccount: () => {
      actor = { playerId: "player-b", session: "session-b", id: 99, login: "other" };
      window.dispatchEvent({ type: "gwAccountChanged" });
    }
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("synchronous auth notifications cannot recursively start evidence refreshes", async () => {
  const app = harness();
  let calls = 0;
  app.window.addEventListener("gwINatAuthChanged", () => app.api.refresh());
  app.window.GridWildINatAuth.refresh = () => {
    calls++;
    app.window.dispatchEvent({ type: "gwINatAuthChanged" });
    return Promise.resolve(null);
  };
  await app.api.refresh();
  assert.equal(calls, 1);
  assert.equal(app.api.getState().loading, false);
  assert.match(app.api.getState().error, /Connect iNaturalist/);
});

test("an older quest refresh cannot erase a more recent verified claim", async () => {
  const app = harness({ observations: [raw(101), raw(102)] });
  await app.api.refresh();
  const requests = [];
  app.window.GridWildAPI.getQuests = () => new Promise((resolve) => requests.push(resolve));
  for (const obs of app.api.getObservations())
    app.ui.claimObservationForQuest(obs, quest, { autoComplete: false });
  await settle();
  assert.equal(requests.length, 2);
  const current = app.window.__gwState.questEvidence.slice();
  requests[1]({ quests: [{ ...quest, quest_evidence: current }] });
  await settle();
  requests[0]({ quests: [{ ...quest, quest_evidence: current.slice(0, 1) }] });
  await settle();
  assert.equal(app.ui.getQuestProgress(quest).claimed, 2);
});

test("three successful uploads appear without a fog-cache refresh and receipt IDs recover search-index delay", async () => {
  const app = harness({
    drafts: [101, 102, 103].map(draft),
    fetch: (url) =>
      response(
        url.pathname === "/v1/observations"
          ? { total_results: 0, results: [] }
          : { results: [101, 102, 103].map((id) => raw(id)) }
      )
  });
  assert.equal(app.ui.getEvidenceRowsForQuest(quest).length, 3);
  assert(app.ui.getEvidenceRowsForQuest(quest).every((row) => !row.ok));
  await app.api.refresh();
  const rows = app.ui.getEvidenceRowsForQuest(quest);
  assert.equal(rows.length, 3);
  assert(rows.every((row) => row.ok));
  assert.equal(app.requests.length, 2);
  assert.equal(new URL(app.requests[0]).searchParams.get("user_id"), "42");
  assert.equal(new URL(app.requests[0]).searchParams.has("geoprivacy"), false);
});
test("imprecise GPS and missing photos stay visible with the actual failed quest checks", async () => {
  const app = harness({
    observations: [raw(101, { positional_accuracy: 65 }), raw(102, { photos: [] })]
  });
  await app.api.refresh();
  const rows = app.ui.getEvidenceRowsForQuest(quest);
  assert.equal(rows.length, 2);
  assert(rows.every((row) => !row.ok));
  assert.match(rows.find((r) => r.obs.id === "101").checks.gps.label, /65/);
  assert.match(rows.find((r) => r.obs.id === "102").checks.gps.label, /No photo/);
  const photoQuest = { ...quest, recipe: { ...quest.recipe, evidence: "photo" } };
  assert.equal(app.ui.getCandidatesForQuest(photoQuest).length, 1);
});
test("private observation coordinates match the backend's 9 by 9 target check", async () => {
  const observation = raw(101, {
    geojson: { coordinates: [0, 0] },
    private_geojson: { coordinates: [point.lng, point.lat] }
  });
  const app = harness({ observations: [observation] });
  await app.api.refresh();
  assert.equal(app.ui.getEvidenceRowsForQuest(quest)[0].checks.location.ok, true);
  assert.doesNotThrow(() => authority.assertObservationQualifiesForQuest(observation, quest));
});
test("API-owned observations outside the target are shown as misses, not hidden", async () => {
  const app = harness({ observations: [raw(101, { geojson: { coordinates: [-78, 39] } })] });
  await app.api.refresh();
  const row = app.ui.getEvidenceRowsForQuest(quest)[0];
  assert.equal(row.checks.location.ok, false);
  assert.equal(row.ok, false);
});
test("another account's cache, receipts, and returned API records cannot become evidence", async () => {
  const app = harness({
    cacheUser: "other",
    recent: [{ id: 999 }],
    drafts: [{ ...draft(998), handoff: { ...draft(998).handoff, inatUserId: 99 } }],
    observations: [raw(101, { user: { id: 99 } })]
  });
  await app.api.refresh();
  assert.equal(app.ui.getEvidenceRowsForQuest(quest).length, 0);
});
test("switching accounts while observations load cannot restore the old explorer's private records", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const app = harness({
    fetch: async () => {
      await gate;
      return response({ results: [raw()], total_results: 1 });
    }
  });
  const loading = app.api.refresh();
  await settle();
  app.changeAccount();
  release();
  await loading;
  assert.equal(app.api.getObservations().length, 0);
});
test("failed requests retain uploaded observation links without allowing unverified claims", async () => {
  const app = harness({ drafts: [draft(101)], fetch: () => response({ error: "Offline" }, 503) });
  await app.api.refresh();
  const row = app.ui.getEvidenceRowsForQuest(quest)[0];
  assert.equal(row.obs.id, "101");
  assert.equal(row.obs.evidencePending, true);
  assert.equal(row.ok, false);
  assert.match(app.api.getState().error, /Offline/);
});
test("claim progress waits for the server, deduplicates clicks, then keeps confirmed credit if quest refresh is unavailable", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let claims = 0;
  const app = harness({
    observations: [raw()],
    claim: async (q, id) => {
      claims++;
      await gate;
      return { evidence: { quest_id: q, obs_id: id, player_id: "player-a", status: "verified" } };
    }
  });
  await app.api.refresh();
  const obs = app.api.getObservations()[0];
  assert.equal(app.ui.claimObservationForQuest(obs, quest, { autoComplete: false }).pending, true);
  assert.equal(app.ui.claimObservationForQuest(obs, quest, { autoComplete: false }).ok, false);
  assert.equal(app.ui.getQuestProgress(quest).claimed, 0);
  await settle();
  assert.equal(claims, 1);
  release();
  await settle();
  assert.equal(app.ui.getQuestProgress(quest).claimed, 1);
});
test("rejected claims leave no progress and retain a retryable error", async () => {
  const app = harness({
    observations: [raw()],
    claim: async () => {
      throw new Error("GPS does not qualify");
    }
  });
  await app.api.refresh();
  app.ui.claimObservationForQuest(app.api.getObservations()[0], quest, { autoComplete: false });
  await settle();
  assert.equal(app.ui.getQuestProgress(quest).claimed, 0);
  assert.match(app.ui.getEvidenceRowsForQuest(quest)[0].error, /GPS/);
  assert.equal(app.completed(), 0);
});
test("verified quest credit survives eviction from the recent observation cache", () => {
  const app = harness();
  app.window.__gwState.questEvidence = [
    { quest_id: quest.id, obs_id: "101", player_id: "player-a", status: "verified" }
  ];
  assert.equal(app.ui.getQuestProgress(quest).claimed, 1);
});
test("the now timeframe matches the server's six-hour rule and rejects unknown dates", async () => {
  const app = harness({
    observations: [
      raw(101, { time_observed_at: new Date(Date.now() - 7 * 3600000).toISOString() }),
      raw(102, { time_observed_at: null, observed_on: null, created_at: now() })
    ]
  });
  await app.api.refresh();
  const rows = app.ui.getEvidenceRowsForQuest({
    ...quest,
    recipe: { ...quest.recipe, timeframe: "now" }
  });
  assert(rows.every((row) => !row.checks.time.ok));
});

test("an upload completion event triggers evidence discovery without opening the selector again", async () => {
  const app = harness({ observations: [raw()] });
  app.window.dispatchEvent({ type: "gwINatObservationUploaded" });
  await app.api.refresh();
  assert.equal(app.api.getObservations().length, 1);
  assert.equal(app.requests.length, 1);
});

test("grid-fill quests count distinct verified target cells, not pending claims or another explorer's receipts", () => {
  const app = harness(),
    first = `${center[0]},${center[1]}`,
    second = `${center[0] + 1},${center[1]}`;
  const scoped = {
    ...quest,
    recipe: {
      ...quest.recipe,
      targetLocation: "target_set",
      target: {
        requiresUniqueCellProgress: true,
        cells: [
          { ix: center[0], iy: center[1], key: first },
          { ix: center[0] + 1, iy: center[1], key: second }
        ]
      }
    }
  };
  app.window.__gwState.questEvidence = [
    {
      quest_id: quest.id,
      obs_id: "101",
      player_id: "player-a",
      status: "verified",
      payload: { target_cell_key: first }
    },
    {
      quest_id: quest.id,
      obs_id: "102",
      player_id: "player-a",
      status: "verified",
      payload: { target_cell_key: first }
    },
    {
      quest_id: quest.id,
      obs_id: "103",
      player_id: "player-a",
      status: "pending_verification",
      payload: { target_cell_key: second }
    },
    {
      quest_id: quest.id,
      obs_id: "104",
      player_id: "player-b",
      status: "verified",
      payload: { target_cell_key: second }
    }
  ];
  assert.equal(app.ui.getQuestProgress(scoped).claimed, 1);
});
