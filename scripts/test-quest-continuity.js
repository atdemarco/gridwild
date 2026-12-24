const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  crypto = require("node:crypto");
const { Event, EventTarget, DOMException } = globalThis;
class CustomEvent extends Event {
  constructor(type, options = {}) {
    super(type);
    this.detail = options.detail;
  }
}
const clone = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const settle = async () => {
  for (let n = 0; n < 35; n++) await Promise.resolve();
};
const rawQuest = (
  id = "quest-a",
  target = { mode: "area_3x3", ix: 10, iy: 20, radiusCells: 4 }
) => ({
  id,
  title: "Photograph three plants",
  description: "Reach the marked 9×9 area and document three plants.",
  status: "active",
  created_at: "2026-12-06T12:00:00Z",
  quest_type: "explore",
  reward_wildpoints: 20,
  player_quests: [{ player_id: "alice", status: "active" }],
  recipe: {
    targetLocation: target.mode,
    target,
    quantity: 3,
    iconicTaxon: "Plantae",
    evidence: "photo_gps20"
  },
  quest_evidence: []
});
const evidence = (id = "101", questId = "quest-a", status = "verified", playerId = "alice") => ({
  id: "e-" + id,
  player_id: playerId,
  quest_id: questId,
  obs_id: id,
  status,
  source: "inat_observation",
  payload: { lat: 38.9, lng: -77, taxon_name: "Acer", target_cell_key: "10,20" }
});
function fixture(records = new Map(), options = {}) {
  let playerId = options.playerId ?? "alice",
    scope = options.scope || `player:${playerId}`,
    fail = false,
    releaseRead;
  const hold = options.holdRead ? new Promise((resolve) => (releaseRead = resolve)) : null;
  const draws = [],
    document = Object.assign(new EventTarget(), {
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => ({}),
      head: { appendChild: () => {} }
    });
  const window = Object.assign(new EventTarget(), {
    __gwState: {},
    navigator: { onLine: true },
    crypto: crypto.webcrypto
  });
  const storage = {
    owner: () => scope,
    ready: async () => {},
    stableJson: JSON.stringify,
    readMeta: async (key) => {
      if (hold) await hold;
      return clone(records.get(scope + "/" + key)) || null;
    },
    changeMeta: async (key, update) => {
      if (fail) throw new DOMException("Quest storage full", "QuotaExceededError");
      const next = update(clone(records.get(scope + "/" + key)) || null);
      records.set(scope + "/" + key, clone(next));
      return clone(next);
    }
  };
  window.GridWildDraftStorage = storage;
  window.GridWildAPI = {
    getPlayerId: () => playerId,
    getSessionToken: () => "session-" + playerId
  };
  window.GridWildOnline = { isReady: () => true };
  window.GridWildINatAuth = { getUser: () => ({ id: 42 }) };
  window.GridWildQuests = {
    getVisibleQuests: () =>
      window.__gwState.quests?.map((quest) => ({
        ...quest,
        dbId: quest.id,
        source: "db",
        status: quest.player_quests?.[0]?.status || quest.status
      })) || [],
    renderQuestListIntoPage: () => {},
    isIdentificationQuest: (quest) => quest?.recipe?.objectiveType === "identify_unknowns"
  };
  let layerQuest = null;
  window.GridWildQuestLayer = {
    embark: (quest, settings) => {
      layerQuest = quest;
      draws.push({ quest: clone(quest), settings });
    },
    clear: () => (layerQuest = null),
    getActiveQuest: () => layerQuest
  };
  const context = {
    window,
    document,
    navigator: window.navigator,
    CustomEvent,
    console,
    Date,
    JSON,
    localStorage: { getItem: () => null, setItem: () => {} },
    setTimeout,
    clearTimeout,
    GRID_SIZE_M: 6.096
  };
  vm.createContext(context);
  vm.runInContext(read("js/gw-quest-evidence.js"), context);
  vm.runInContext(read("js/gw-quest-continuity.js"), context);
  const api = window.GridWildQuestContinuity;
  const seed = async (quest = rawQuest(), rows = [evidence()]) => {
    await api.restore();
    window.__gwState.quests = [clone(quest)];
    window.__gwState.activeQuestId = quest.id;
    window.__gwState.questEvidence = clone(rows);
    await api.capture({ confirmed: true });
  };
  return {
    api,
    window,
    records,
    draws,
    seed,
    layer: () => layerQuest,
    snapshot: () => clone(records.get(scope + "/active-quest-v1")),
    failWrites: (value) => (fail = value),
    release: () => releaseRead?.(),
    player: (id, newScope = `player:${id}`) => {
      playerId = id;
      scope = newScope;
      window.dispatchEvent(new CustomEvent("gwAccountChanged"));
    },
    bootstrap: (id, quests) => {
      window.__gwState.activeQuestId = id;
      if (quests) {
        window.__gwState.quests = quests;
        window.__gwState.questEvidence = quests.flatMap((quest) => quest.quest_evidence || []);
      }
      api.bootstrap({
        player: { id: playerId },
        state: { active_quest_id: id },
        ...(quests ? { quests } : {})
      });
    }
  };
}
test("a temporary quest can render before it has a saved evidence record", async () => {
  const app = fixture();
  await app.seed();
  const previous = app.snapshot();
  const pending = { id: "pending-grid", _optimistic: true };
  app.window.__gwState.activeQuestId = pending.id;
  app.window.GridWildQuestLayer.embark(pending);
  assert.equal(app.api.hudLabel(pending.id), "Starting quest…");
  assert.equal(app.api.hudLabel("unknown"), "");
  assert.equal(await app.api.capture(), false);
  app.window.dispatchEvent(new CustomEvent("gwQuestDataReady"));
  assert.equal(app.layer(), pending);
  assert.equal(app.window.__gwState.activeQuestId, pending.id);
  assert.deepEqual(app.snapshot(), previous);
});

test("an offline restart restores the exact target, instructions and verified progress", async () => {
  const first = fixture();
  await first.seed();
  const next = fixture(first.records);
  next.window.navigator.onLine = false;
  assert.equal(await next.api.restore(), true);
  const quest = next.window.GridWildQuests.getVisibleQuests()[0];
  assert.equal(quest.recipe.target.radiusCells, 4);
  assert.equal(quest.description, rawQuest().description);
  assert.equal(next.window.GridWildQuestEvidence.getQuestProgress(quest).claimed, 1);
  assert.equal(next.api.isReadOnly(quest), true);
  assert.deepEqual(clone(next.draws[0].settings), { restore: true, focus: true });
});
test("only the active quest and this explorer’s confirmed evidence enter the snapshot", async () => {
  const app = fixture(),
    quest = rawQuest();
  quest.recipe.api_token = "do-not-store";
  quest.recipe.photo = "data:image/png;base64,YQ==";
  await app.seed(quest, [
    evidence(),
    evidence("102", "quest-a", "claimed"),
    evidence("103", "quest-a", "submitted"),
    evidence("104", "quest-a", "verified", "bob"),
    evidence("105", "other"),
    { ...evidence("106"), payload: { mocked: true } }
  ]);
  assert.equal(app.snapshot().evidence.length, 1);
  const text = JSON.stringify(app.snapshot());
  assert(!text.includes("do-not-store"));
  assert(!text.includes("data:image"));
  assert(!text.includes("bob"));
  assert(!text.includes("session-alice"));
});
test("grid-fill progress restores unique credited cells without needing observation downloads", async () => {
  const app = fixture(),
    quest = rawQuest("quest-a", {
      mode: "target_set",
      cells: [
        { ix: 10, iy: 20 },
        { ix: 11, iy: 20 },
        { ix: 12, iy: 20 }
      ]
    });
  quest.recipe.target.requiresUniqueCellProgress = true;
  await app.seed(quest, [evidence(), evidence("102")]);
  const next = fixture(app.records);
  await next.api.restore();
  const progress = next.window.GridWildQuestEvidence.getQuestProgress(
    next.window.GridWildQuests.getVisibleQuests()[0]
  );
  assert.equal(progress.claimed, 1);
  assert.equal(progress.target, 3);
});
test("identification progress can be recovered from verified evidence without a live iNat login", async () => {
  const app = fixture(),
    quest = rawQuest();
  quest.recipe.objectiveType = "identify_unknowns";
  const row = {
    ...evidence(),
    source: "identification",
    external_id: "501",
    payload: { taxon_id: 47126, taxon_name: "Plantae" }
  };
  await app.seed(quest, [row]);
  const next = fixture(app.records);
  await next.api.restore();
  const claims = next.api.identificationClaims(next.window.GridWildQuests.getVisibleQuests()[0]);
  assert.equal(claims.length, 1);
  assert.equal(claims[0].externalId, "501");
});
test("optimistic claim notifications cannot increase saved progress or its confirmation time", async () => {
  const app = fixture();
  await app.seed();
  const before = app.snapshot();
  app.window.__gwState.questEvidence.push(evidence("102", "quest-a", "claimed"));
  await app.api.capture();
  assert.equal(app.snapshot().version, before.version);
  assert.equal(app.snapshot().evidence.length, 1);
});
test("completion persists a cleared active quest even when the later refresh fails", async () => {
  const app = fixture();
  await app.seed();
  app.api.finish("quest-a");
  await settle();
  const next = fixture(app.records);
  assert.equal(await next.api.restore(), false);
  assert.equal(next.layer(), null);
  assert.equal(app.snapshot().quest, null);
});
test("a completed or paused server quest cannot be resurrected by cached state", async () => {
  for (const status of ["completed", "paused", "abandoned"]) {
    const app = fixture();
    await app.seed();
    const next = fixture(app.records);
    await next.api.restore();
    const quest = rawQuest();
    quest.player_quests[0].status = status;
    next.bootstrap("quest-a", [quest]);
    await settle();
    assert.equal(next.window.__gwState.activeQuestId, null);
    assert.equal(next.layer(), null);
    assert.equal(next.snapshot().quest, null);
  }
});
test("fresh authoritative evidence replaces cached progress, including revoked credit", async () => {
  const app = fixture();
  await app.seed();
  const next = fixture(app.records);
  await next.api.restore();
  next.bootstrap("quest-a", [rawQuest()]);
  await settle();
  assert.equal(next.api.getState().restored, false);
  assert.equal(next.snapshot().evidence.length, 0);
  assert.equal(
    next.window.GridWildQuestEvidence.getQuestProgress(
      next.window.GridWildQuests.getVisibleQuests()[0]
    ).claimed,
    0
  );
});
test("a deferred bootstrap retains the saved quest until fresh quest data arrives", async () => {
  const app = fixture();
  await app.seed();
  const next = fixture(app.records);
  await next.api.restore();
  next.bootstrap("quest-a");
  assert(next.layer());
  assert.equal(next.api.getState().restored, true);
  assert.equal(next.api.isReadOnly("quest-a"), true);
});
test("a fast no-active-quest bootstrap wins over a slow storage restore", async () => {
  const app = fixture();
  await app.seed();
  const next = fixture(app.records, { holdRead: true });
  next.bootstrap(null);
  next.release();
  await next.api.restore();
  await settle();
  assert.equal(next.layer(), null);
  assert.equal(next.window.__gwState.activeQuestId, null);
  assert.equal(next.snapshot().quest, null);
});
test("a different active quest reported before cache restore never draws the old target", async () => {
  const app = fixture();
  await app.seed();
  const next = fixture(app.records, { holdRead: true });
  next.bootstrap("quest-b");
  next.release();
  await next.api.restore();
  await settle();
  assert.equal(next.draws.length, 0);
  assert.equal(next.snapshot().quest, null);
});
test("switching accounts hides the previous target and restores only the new owner’s snapshot", async () => {
  const app = fixture();
  await app.seed();
  app.player("bob");
  await app.api.restore();
  assert.equal(app.layer(), null);
  assert.equal(app.window.__gwState.quests.length, 0);
  app.player("alice");
  await app.api.restore();
  assert.equal(app.layer().id, "quest-a");
});
test("guest snapshots remain bound to the guest player even though their storage scope is shared", async () => {
  const app = fixture(undefined, { scope: "device" });
  await app.seed();
  const next = fixture(app.records, { scope: "device", playerId: "bob" });
  assert.equal(await next.api.restore(), false);
  assert.equal(next.layer(), null);
});
test("a failed snapshot write preserves the last usable copy and can be retried", async () => {
  const app = fixture();
  await app.seed();
  const before = app.snapshot();
  app.failWrites(true);
  app.window.__gwState.questEvidence.push(evidence("102"));
  assert.equal(await app.api.capture(), false);
  assert.equal(app.snapshot().version, before.version);
  assert.match(app.api.getState().error, /storage full/);
  app.failWrites(false);
  await app.api.capture();
  assert.equal(app.snapshot().evidence.length, 2);
});
test("rapid confirmed progress changes save the latest state without false tab conflicts", async () => {
  const app = fixture();
  await app.seed();
  const writes = [];
  for (let n = 0; n < 8; n++) {
    app.window.__gwState.questEvidence.push(evidence(String(200 + n)));
    writes.push(app.api.capture());
  }
  await Promise.all(writes);
  assert.equal(app.snapshot().evidence.length, 9);
  assert.equal(app.api.getState().conflict, false);
});
test("a stale tab cannot overwrite another tab’s newly active quest", async () => {
  const first = fixture();
  await first.seed();
  const second = fixture(first.records);
  await second.api.restore();
  const quest = rawQuest("quest-b");
  second.window.__gwState.quests = [quest];
  second.window.__gwState.activeQuestId = quest.id;
  second.window.__gwState.questEvidence = [];
  await second.api.capture({ confirmed: true });
  first.window.__gwState.questEvidence.push(evidence("102"));
  assert.equal(await first.api.capture(), false);
  assert.equal(first.snapshot().activeQuestId, "quest-b");
  assert.equal(first.api.getState().conflict, true);
});
test("malformed targets are not regenerated from the current map and the original cache is retained", async () => {
  const app = fixture();
  await app.seed();
  const record = app.snapshot();
  record.quest.recipe.target = null;
  app.records.set("player:alice/active-quest-v1", record);
  const next = fixture(app.records);
  assert.equal(await next.api.restore(), false);
  assert.equal(next.draws.length, 0);
  assert(next.snapshot().quest);
  assert.match(next.api.getState().error, /could not be read/);
});
test("offline restored progress cannot trigger claims or completion requests", async () => {
  const app = fixture();
  await app.seed();
  const next = fixture(app.records);
  next.window.navigator.onLine = false;
  await next.api.restore();
  const quest = next.layer();
  const claim = next.window.GridWildQuestEvidence.claimObservationForQuest({ id: 102 }, quest);
  assert.equal(claim.ok, false);
  assert.match(claim.reason, /Reconnect/);
});
function questLoader() {
  let player = "alice",
    revision = 0,
    request;
  const timers = [],
    window = Object.assign(new EventTarget(), {
      __gwState: { questDataLoaded: false, quests: [rawQuest()] },
      setTimeout: (callback) => timers.push(callback),
      GridWildAPI: {
        getPlayerId: () => player,
        getSessionToken: () => "token-" + player,
        getQuests: () => request()
      },
      GridWildQuestContinuity: { revision: () => revision }
    });
  const context = { window, CustomEvent, warnGridWildLoadFailure: () => {} };
  vm.createContext(context);
  const source = read("js/gw-shell.js");
  vm.runInContext(
    source.slice(
      source.indexOf("let gwQuestDataPromise = null;"),
      source.indexOf("let gwSurveyDataPromise = null;")
    ),
    context
  );
  return {
    window,
    load: context.ensureQuestDataLoaded,
    timers,
    setRequest: (fn) => (request = fn),
    changePlayer: (id) => (player = id),
    changeRevision: () => revision++
  };
}
test("a malformed successful quest response cannot erase a usable saved view", async () => {
  const app = questLoader();
  app.setRequest(async () => ({ error: "Unavailable" }));
  await assert.rejects(app.load(), /saved quest has been kept/);
  assert.equal(app.window.__gwState.quests[0].id, "quest-a");
});
test("a delayed quest-list response cannot replace a different explorer’s state", async () => {
  const app = questLoader();
  let finish;
  app.setRequest(() => new Promise((resolve) => (finish = resolve)));
  const pending = app.load();
  app.changePlayer("bob");
  app.window.__gwState.quests = [rawQuest("bob-quest")];
  finish({ quests: [rawQuest()] });
  await pending;
  assert.equal(app.window.__gwState.quests[0].id, "bob-quest");
});
test("a quest-list request started before a local quest change is discarded and refreshed", async () => {
  const app = questLoader();
  let finish;
  app.setRequest(() => new Promise((resolve) => (finish = resolve)));
  const pending = app.load();
  app.changeRevision();
  app.window.__gwState.quests = [rawQuest("quest-b")];
  finish({ quests: [] });
  await pending;
  assert.equal(app.window.__gwState.quests[0].id, "quest-b");
  assert.equal(app.timers.length, 1);
  app.setRequest(async () => ({ quests: [rawQuest("quest-b")] }));
  await app.timers[0]();
  assert.equal(app.window.__gwState.questDataLoaded, true);
});
