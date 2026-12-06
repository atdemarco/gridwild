const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const plants = {
  id: 47126,
  name: "Plantae",
  iconic_taxon_name: "Plantae",
  preferred_common_name: "Plants"
};
const quest = {
  id: "quest-1",
  dbId: "quest-1",
  source: "db",
  quest_type: "identify",
  recipe: {
    objectiveType: "identify_unknowns",
    quantity: 1,
    iconicTaxon: "Any",
    targetLocation: "anywhere"
  }
};
const input = () => ({
  observation: { id: "100", uri: "https://www.inaturalist.org/observations/100" },
  taxon: plants,
  confidence: "coarse",
  quest
});

function harness(options = {}) {
  const activeQuest = JSON.parse(JSON.stringify(quest));
  const store = options.store || new Map();
  const events = [];
  const requests = [];
  const claims = [];
  let actor = { playerId: "explorer-a", token: "session-a", id: 42, login: "naturalist" };
  const currentIds = new Map();
  let writes = 0;
  let claimFails = false;
  let loseResponse = false;
  let completeCalls = 0;
  const node = () => ({
    isConnected: false,
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    remove() {},
    classList: { add() {} }
  });
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: node,
    head: { appendChild() {} },
    body: { appendChild() {} }
  };
  const window = {
    navigator: options.navigator,
    __gwState: {
      quests: [{ id: quest.id, player_quests: [{ player_id: "explorer-a", status: "active" }] }]
    },
    addEventListener() {},
    dispatchEvent: (event) => events.push(event),
    setTimeout: (fn, delay) => {
      const timer = setTimeout(fn, delay);
      timer.unref();
      return timer;
    },
    clearTimeout,
    GridWildAPI: {
      getPlayerId: () => actor.playerId,
      getSessionToken: () => actor.token,
      async claimIdentificationEvidence(payload) {
        if (claimFails) {
          const error = new Error("GridWild connection interrupted");
          error.status = 503;
          throw error;
        }
        const claim = {
          ...payload,
          id: "claim-" + actor.playerId,
          player_id: actor.playerId,
          status: "verified",
          payload: { ...payload.payload, inat_user_id: actor.id, quality_grade: "needs_id" }
        };
        claims.push(claim);
        return {
          claim,
          evidence: {
            quest_id: payload.quest_id,
            obs_id: payload.observation_id,
            player_id: actor.playerId,
            source: "identification",
            status: "verified",
            verification_status: "verified"
          }
        };
      },
      async completeQuest() {
        completeCalls++;
        const rewardedPlayerId = actor.playerId;
        options.beforeCompletion?.();
        return {
          reward: 80,
          player: { id: rewardedPlayerId },
          player_quest: { completed_at: new Date().toISOString() }
        };
      }
    },
    GridWildINatAuth: {
      refresh: async () => (actor.token ? { user: { id: actor.id, login: actor.login } } : null),
      getUser: () => ({ id: actor.id, login: actor.login }),
      getUsername: () => actor.login,
      isConnected: () => !!actor.token,
      async apiFetch(url, request = {}) {
        requests.push({ url, request });
        await options.beforeRequest?.(url, request);
        if (request.method === "POST") {
          writes++;
          const body = JSON.parse(request.body).identification;
          const identification = {
            id: 900 + writes,
            observation_id: body.observation_id,
            taxon: { ...plants, id: body.taxon_id },
            user: { id: actor.id },
            current: true,
            created_at: new Date().toISOString()
          };
          if (options.postError || options.postStatus)
            return response({ error: "ID rejected" }, options.postStatus || 422);
          currentIds.set(body.observation_id, [identification]);
          if (loseResponse) {
            loseResponse = false;
            throw new TypeError("Response lost after iNat received the ID");
          }
          return response(identification);
        }
        const obsId = Number(new URL(url).pathname.split("/").at(-1));
        return response({
          results: [
            { id: obsId, quality_grade: "needs_id", identifications: currentIds.get(obsId) || [] }
          ]
        });
      }
    },
    GridWildQuests: { getVisibleQuests: () => [activeQuest], loadQuests: () => [] }
  };
  const context = {
    window,
    document,
    localStorage: {
      getItem: (key) => store.get(key) || null,
      setItem: (key, value) => {
        if (options.storageError?.()) throw new Error("Storage full");
        store.set(key, String(value));
      }
    },
    CustomEvent: class {
      constructor(type, data) {
        this.type = type;
        this.detail = data?.detail;
      }
    },
    URL,
    console: { warn() {} },
    confirm: () => false,
    fetch: async (url) => {
      requests.push({ url });
      if (url.includes("/taxa/autocomplete")) return response({ results: [plants] });
      if (options.unknownResponse) return options.unknownResponse(new URL(url));
      const page = Number(new URL(url).searchParams.get("page") || 1);
      return response({
        total_results: options.totalResults || 2,
        results: options.observations || [
          {
            id: 100 + page - 1,
            photos: [{ url: "https://example.org/square.jpg" }],
            geojson: { coordinates: [-77, 38.9] },
            user: { id: 99, login: "observer" }
          }
        ]
      });
    }
  };
  vm.createContext(context);
  vm.runInContext(read("js/gw-identify-service.js"), context);
  vm.runInContext(read("js/gw-photo-gestures.js"), context);
  if (options.ui) vm.runInContext(read("js/gw-identify.js"), context);
  return {
    window,
    store,
    requests,
    claims,
    quest: activeQuest,
    service: window.GridWildIdentifyService,
    evidence: window.GridWildIdentificationEvidence,
    setIds: (ids) => {
      currentIds.set(100, ids);
    },
    setClaimFailure: (value) => {
      claimFails = value;
    },
    loseNextResponse: () => {
      loseResponse = true;
    },
    setActor: (value) => {
      actor = value;
    },
    writes: () => writes,
    completeCalls: () => completeCalls
  };
}

test("reviewed identification is posted once and confirmed needs-ID evidence earns credit immediately", async () => {
  const app = harness();
  const first = app.service.claimIdentification(input());
  assert.equal(first, app.service.claimIdentification(input()));
  const result = await first;
  assert.equal(result.ok, true);
  assert.equal(app.writes(), 1);
  assert.equal(app.claims[0].external_identification_id, "901");
  assert.equal(app.claims[0].payload.quality_grade, "needs_id");
  assert.equal(app.evidence.getClaimedForQuest(quest).length, 1);
  assert.equal(app.window.__gwState.questEvidence[0].verification_status, "verified");
});

test("a lost iNat response is recovered from the user's current identification without another POST", async () => {
  const app = harness();
  app.loseNextResponse();
  assert.equal((await app.service.claimIdentification(input())).ok, false);
  assert.equal((await app.service.claimIdentification(input())).ok, true);
  assert.equal(app.writes(), 1);
});

test("failed quest verification preserves the real receipt and retries credit without duplicating the ID", async () => {
  const app = harness();
  app.setClaimFailure(true);
  const failed = await app.service.claimIdentification(input());
  assert.equal(failed.ok, false);
  assert.equal(failed.submitted, true);
  assert.match(failed.reason, /Your ID is on iNaturalist/);
  assert.equal(app.evidence.loadClaims()[0].externalId, "901");
  assert.equal(app.evidence.getClaimedForQuest(quest).length, 0);
  app.setClaimFailure(false);
  assert.equal((await app.service.claimIdentification(input())).ok, true);
  assert.equal(app.writes(), 1);
  assert.equal(app.evidence.getClaimedForQuest(quest).length, 1);
});

test("changing a user's existing identification requires an explicit replacement decision", async () => {
  const app = harness();
  app.setIds([{ id: 500, user: { id: 42 }, taxon: { id: 1, name: "Animalia" }, current: true }]);
  const waiting = await app.service.claimIdentification(input());
  assert.equal(waiting.needsReplacementConfirmation, true);
  assert.equal(app.writes(), 0);
  assert.equal(
    (await app.service.claimIdentification({ ...input(), replaceExisting: true })).ok,
    true
  );
  assert.equal(app.writes(), 1);
});

test("rejected IDs and disconnected users never produce quest credit", async () => {
  const app = harness({ postError: true });
  assert.equal((await app.service.claimIdentification(input())).ok, false);
  assert.equal(app.claims.length, 0);
  assert.equal(app.evidence.getClaimedForQuest(quest).length, 0);
  app.setActor({ playerId: "explorer-a", token: "", id: 42, login: "naturalist" });
  assert.equal((await app.service.claimIdentification(input())).ok, false);
  assert.equal(app.writes(), 1);
});

test("identification receipts stay scoped to their GridWild account and old mocks earn no credit", async () => {
  const app = harness();
  await app.service.claimIdentification(input());
  app.setActor({ playerId: "explorer-b", token: "session-b", id: 99, login: "other" });
  assert.equal(app.evidence.loadClaims().length, 0);
  await app.service.claimIdentification(input());
  assert.equal(app.evidence.loadClaims().length, 1);
  app.setActor({ playerId: "explorer-a", token: "session-a", id: 42, login: "naturalist" });
  assert.equal(app.evidence.loadClaims().length, 1);
  app.store.set(
    "gw_identification_claims_v1",
    JSON.stringify([
      {
        playerId: "explorer-a",
        questId: "quest-1",
        observationId: "100",
        status: "claimed",
        mocked: true,
        externalId: null
      }
    ])
  );
  assert.equal(app.evidence.getClaimedForQuest(quest).length, 0);
});

test("Identify Unknowns loads actual unknown taxa, searches names, posts the chosen ID, and completes the quest", async () => {
  const app = harness({ ui: true });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest, fix: { lat: 38.9, lng: -77 } });
  const url = new URL(app.requests.find((row) => !row.request).url);
  assert.equal(url.searchParams.get("iconic_taxa"), "unknown");
  assert.equal(url.searchParams.get("quality_grade"), "needs_id");
  assert.equal((await ui.searchTaxa("plants"))[0].id, plants.id);
  ui.selectTaxon(plants);
  assert.equal((await ui.submitIdentificationClaim(app.quest)).ok, true);
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
  assert.equal(app.completeCalls(), 1);
  assert.equal(ui.getDeck().observations.length, 0);
  assert.match(ui.getDeck().toast, /80 Wildpoints/);
  assert.doesNotMatch(ui.renderQuestSheetPanel(), /Mock IDs/);
});

test("Identify Unknowns advances immediately and preserves failed credit in its queue, guarding double-clicks", async () => {
  const app = harness({ ui: true });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  app.setClaimFailure(true);
  const first = ui.submitIdentificationClaim(app.quest);
  const duplicate = await ui.submitIdentificationClaim(app.quest);
  assert.equal(duplicate.ok, false);
  assert.equal((await first).queued, true);
  assert.equal(ui.getDeck().observations.length, 0);
  assert.equal(ui.getDeck().submitting, false);
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
  assert.equal(app.service.getQueue()[0].status, "failed");
  assert.match(ui.renderQuestSheetPanel(), /Retry credit/);
});

test("after completing an identification quest, further IDs are submitted without claiming that quest again", async () => {
  const app = harness({ ui: true, observations: [{ id: 100 }, { id: 101 }] });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  assert.equal((await ui.submitIdentificationClaim(app.quest)).ok, true);
  await app.service.processQueue();
  assert.equal(app.window.__gwState.quests[0].player_quests[0].status, "completed");
  ui.selectTaxon(plants);
  assert.equal((await ui.submitIdentificationClaim(app.quest)).ok, true);
  await new Promise((resolve) => setTimeout(resolve, 1150));
  await app.service.processQueue();
  assert.equal(app.claims[1].quest_id, null);
  assert.equal(app.writes(), 2);
  assert.equal(app.completeCalls(), 1);
});

test("a late quest reward response cannot replace the newly signed-in explorer's player state", async () => {
  const app = harness({
    ui: true,
    beforeCompletion: () =>
      app.setActor({ playerId: "explorer-b", token: "session-b", id: 99, login: "other" })
  });
  app.window.__gwState.player = { id: "explorer-b" };
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  await ui.submitIdentificationClaim(app.quest);
  await app.service.processQueue();
  assert.equal(app.window.__gwState.player.id, "explorer-b");
});

test("taxon-specific quests retain their search filter and pin assignment observation IDs", async () => {
  const app = harness({ ui: true });
  const scoped = {
    ...quest,
    recipe: {
      ...quest.recipe,
      iconicTaxon: "Plantae",
      target: { taxonId: "47126", observationIds: ["100"] }
    }
  };
  await app.window.GridWildIdentify.fetchUnknownObservations({ quest: scoped });
  const url = new URL(app.requests[0].url);
  assert.equal(url.searchParams.get("iconic_taxa"), "Plantae");
  assert.equal(url.searchParams.get("taxon_id"), "47126");
  assert.equal(url.searchParams.get("id"), "100");
});

test("a slow background request does not block the next card or change its selected ID", async () => {
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const app = harness({
    ui: true,
    observations: [{ id: 100 }, { id: 101 }],
    beforeRequest: async (_url, request) => {
      if (request.method === "POST") await blocked;
    }
  });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  const queued = await ui.submitIdentificationClaim(app.quest);
  assert.equal(queued.queued, true);
  assert.equal(ui.getDeck().observations[0].id, "101");
  assert.equal(ui.getDeck().submitting, false);
  assert.equal(app.evidence.getClaimedForQuest(app.quest).length, 0);
  const worker = app.service.processQueue();
  ui.selectTaxon({ id: 1, name: "Animalia", label: "Animals" });
  release();
  await worker;
  assert.equal(app.claims[0].taxon_id, plants.id);
  assert.equal(ui.getDeck().selectedTaxon.id, 1);
  assert.equal(ui.getDeck().observations[0].id, "101");
});

test("queued IDs are immutable, deduplicated, durable, and contain no session credentials", async () => {
  const app = harness();
  const chosen = { ...input(), taxon: { ...plants } };
  const accepted = await app.service.enqueueIdentification(chosen);
  chosen.taxon.name = "Changed later";
  assert.notEqual(accepted.job.input.taxon.name, chosen.taxon.name);
  assert.equal((await app.service.enqueueIdentification(input())).job.id, accepted.job.id);
  assert.equal(app.service.getQueue().length, 1);
  const stored = app.store.get("gw_identification_queue_v1");
  assert.doesNotMatch(stored, /session-a|sessionToken|jwt|access_token/);
  // Simulate closing the page after the request started but before its response.
  const rows = JSON.parse(stored);
  rows[0].status = "processing";
  const resumed = harness({
    store: new Map([["gw_identification_queue_v1", JSON.stringify(rows)]])
  });
  await resumed.service.processQueue();
  assert.equal(resumed.writes(), 1);
  assert.equal(resumed.service.getQueue().length, 0);
  await app.service.processQueue();
});

test("rapidly queued IDs submit serially and excess IDs become standalone after the quest is filled", async () => {
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const seen = [];
  const app = harness({
    ui: true,
    observations: [{ id: 100 }, { id: 101 }],
    beforeRequest: async (url, request) => {
      if (request.method === "POST") {
        seen.push(JSON.parse(request.body).identification.observation_id);
        if (seen.length === 1) await blocked;
      }
    }
  });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  await ui.submitIdentificationClaim(app.quest);
  const worker = app.service.processQueue();
  ui.selectTaxon(plants);
  await ui.submitIdentificationClaim(app.quest);
  assert.equal(app.service.getQueue().length, 2);
  release();
  await worker;
  assert.deepEqual(seen, [100]);
  await new Promise((resolve) => setTimeout(resolve, 1150));
  await app.service.processQueue();
  assert.deepEqual(seen, [100, 101]);
  assert.equal(app.claims[0].quest_id, quest.id);
  assert.equal(app.claims[1].quest_id, null);
  assert.equal(app.completeCalls(), 1);
});

test("a queued lost response retries safely and failed jobs do not halt later IDs", async () => {
  const app = harness();
  app.loseNextResponse();
  const first = await app.service.enqueueIdentification(input());
  await app.service.enqueueIdentification({ ...input(), observation: { id: "101" } });
  await app.service.processQueue();
  assert.equal(app.service.getQueue()[0].status, "failed");
  await new Promise((resolve) => setTimeout(resolve, 1150));
  await app.service.processQueue();
  assert.equal(app.writes(), 2);
  assert.equal(app.service.getQueue().length, 1);
  await app.service.retryQueuedIdentification(first.job.id);
  await new Promise((resolve) => setTimeout(resolve, 1150));
  await app.service.processQueue();
  assert.equal(app.service.getQueue().length, 0);
  assert.equal(app.writes(), 2);
});

test("existing IDs needing replacement pause for explicit review without a background prompt", async () => {
  const app = harness();
  app.setIds([{ id: 500, user: { id: 42 }, taxon: { id: 1, name: "Animals" }, current: true }]);
  const { job } = await app.service.enqueueIdentification(input());
  await app.service.processQueue();
  assert.equal(app.service.getQueue()[0].status, "needs_confirmation");
  assert.equal(app.writes(), 0);
  await app.service.retryQueuedIdentification(job.id);
  assert.equal(app.service.getQueue()[0].status, "needs_confirmation");
  await app.service.retryQueuedIdentification(job.id, true);
  await new Promise((resolve) => setTimeout(resolve, 1150));
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
  assert.equal(app.service.getQueue().length, 0);
});

test("queue ownership survives account switches without submitting another user's choices", async () => {
  const app = harness();
  await app.service.enqueueIdentification(input());
  app.setActor({ playerId: "explorer-b", token: "session-b", id: 99, login: "other" });
  assert.equal(app.service.getQueue().length, 0);
  await app.service.processQueue();
  assert.equal(app.writes(), 0);
  app.setActor({ playerId: "explorer-a", token: "session-a", id: 42, login: "naturalist" });
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
});

test("storage failure retains the current card and never accepts an unsaved ID", async () => {
  const app = harness({ ui: true, storageError: () => true });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  const result = await ui.submitIdentificationClaim(app.quest);
  assert.equal(result.ok, false);
  assert.equal(ui.getDeck().observations[0].id, "100");
  assert.equal(ui.getDeck().selectedTaxon.id, plants.id);
  assert.equal(app.writes(), 0);
  assert.match(result.reason, /Storage full/);
});

test("rate limiting pauses the whole queue instead of immediately trying another observation", async () => {
  const app = harness({ postStatus: 429 });
  await app.service.enqueueIdentification(input());
  await app.service.enqueueIdentification({ ...input(), observation: { id: "101" } });
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
  const jobs = app.service.getQueue();
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].status, "queued");
  assert(jobs[0].nextAttemptAt > Date.now() + 59000);
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
});

test("offline queues stay saved until connectivity returns", async () => {
  const navigator = { onLine: false };
  const app = harness({ navigator });
  await app.service.enqueueIdentification(input());
  await app.service.processQueue();
  assert.equal(app.writes(), 0);
  assert.equal(app.service.getQueue()[0].status, "queued");
  navigator.onLine = true;
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
  assert.equal(app.service.getQueue().length, 0);
});

test("retrying a queued credit failure claims the receipt and completes the quest without another iNat write", async () => {
  const app = harness({ ui: true });
  app.setClaimFailure(true);
  const { job } = await app.service.enqueueIdentification(input());
  await app.service.processQueue();
  assert.equal(app.service.getQueue()[0].status, "failed");
  assert.equal(app.completeCalls(), 0);
  app.setClaimFailure(false);
  await app.service.retryQueuedIdentification(job.id);
  await new Promise((resolve) => setTimeout(resolve, 1150));
  await app.service.processQueue();
  assert.equal(app.writes(), 1);
  assert.equal(app.completeCalls(), 1);
  assert.equal(app.service.getQueue().length, 0);
});

test("the browser worker lock prevents two tabs from submitting the same queued observation", async () => {
  const held = new Map();
  const locks = {
    async request(name, options, callback) {
      if (typeof options === "function") {
        callback = options;
        options = {};
      }
      if (options.ifAvailable && held.has(name)) return callback(null);
      while (held.has(name)) await held.get(name);
      let release;
      held.set(
        name,
        new Promise((resolve) => {
          release = resolve;
        })
      );
      try {
        return await callback({ name });
      } finally {
        held.delete(name);
        release();
      }
    }
  };
  let releaseRequest;
  const gate = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  const navigator = { locks, onLine: true };
  const app = harness({
    navigator,
    beforeRequest: async (_url, request) => {
      if (request.method === "POST") await gate;
    }
  });
  await app.service.enqueueIdentification(input());
  const other = harness({ navigator, store: app.store });
  const worker = app.service.processQueue();
  await other.service.processQueue();
  assert.equal(other.writes(), 0);
  releaseRequest();
  await worker;
  await other.service.processQueue();
  assert.equal(app.writes() + other.writes(), 1);
  assert.equal(other.service.getQueue().length, 0);
});

test("restoring an interrupted reward completes the saved quest receipt without another identification", async () => {
  const app = harness({ ui: true });
  await app.service.enqueueIdentification(input());
  await app.service.claimIdentification(input());
  const restored = harness({ ui: true, store: new Map(app.store) });
  await restored.service.processQueue();
  assert.equal(restored.writes(), 0);
  assert.equal(restored.completeCalls(), 1);
  assert.equal(restored.service.getQueue().length, 0);
  await app.service.processQueue();
});

test("pending and failed queued observations do not reappear on deck refresh", async () => {
  const app = harness({ ui: true });
  await app.service.enqueueIdentification(input());
  await app.window.GridWildIdentify.fetchUnknownObservations({ quest: app.quest });
  assert.equal(app.window.GridWildIdentify.getDeck().observations.length, 0);
  await app.service.processQueue();
});

test("the unknowns deck ignores malformed observations and can fetch later pages", async () => {
  const app = harness({
    ui: true,
    totalResults: 100,
    observations: [null, { photos: [] }, { id: 100, geojson: { coordinates: [-77, 38.9] } }]
  });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations();
  assert.equal(ui.getDeck().observations.length, 1);
  assert.equal(ui.getDeck().hasMore, true);
  await ui.fetchUnknownObservations({ nextPage: true });
  assert.equal(new URL(app.requests.at(-1).url).searchParams.get("page"), "2");
});

test("empty nearby searches widen gradually and retain the search center and taxon filters", async () => {
  const app = harness({
    ui: true,
    unknownResponse: (url) =>
      response({
        total_results: Number(url.searchParams.get("radius")) >= 100 ? 1 : 0,
        results: Number(url.searchParams.get("radius")) >= 100 ? [{ id: 102 }] : []
      })
  });
  const scoped = {
    ...quest,
    recipe: { ...quest.recipe, iconicTaxon: "Plantae", target: { taxonId: "47126" } }
  };
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: scoped, fix: { lat: 45, lng: -70 } });
  const urls = app.requests.map((row) => new URL(row.url));
  assert.deepEqual(
    urls.map((url) => Number(url.searchParams.get("radius"))),
    [25, 50, 100]
  );
  assert(
    urls.every(
      (url) =>
        url.searchParams.get("lat") === "45" &&
        url.searchParams.get("lng") === "-70" &&
        url.searchParams.get("page") === "1"
    )
  );
  assert(
    urls.every(
      (url) =>
        url.searchParams.get("taxon_id") === "47126" &&
        url.searchParams.get("iconic_taxa") === "Plantae"
    )
  );
  assert.equal(ui.getDeck().radiusKm, 100);
  assert.equal(ui.getDeck().observations[0].id, "102");
  assert.match(ui.getDeck().toast, /widened to 100 km/);
});

test("reviewed pages are exhausted before widening the radius", async () => {
  const app = harness({
    ui: true,
    unknownResponse: (url) => {
      const page = Number(url.searchParams.get("page"));
      return response({ total_results: 90, results: [{ id: 99 + page }] });
    }
  });
  app.evidence.skipObservation({ id: 100 });
  app.evidence.skipObservation({ id: 101 });
  await app.window.GridWildIdentify.fetchUnknownObservations();
  const urls = app.requests.map((row) => new URL(row.url));
  assert.deepEqual(
    urls.map((url) => url.searchParams.get("page")),
    ["1", "2", "3"]
  );
  assert(urls.every((url) => url.searchParams.get("radius") === "25"));
  assert.equal(app.window.GridWildIdentify.getDeck().observations[0].id, "102");
});

test("submitting the last nearby card automatically refills from a wider area", async () => {
  const app = harness({
    ui: true,
    unknownResponse: (url) =>
      response({
        total_results: 1,
        results: [{ id: Number(url.searchParams.get("radius")) === 25 ? 100 : 101 }]
      })
  });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest, fix: { lat: 45, lng: -70 } });
  ui.selectTaxon(plants);
  await ui.submitIdentificationClaim(app.quest);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await app.service.processQueue();
  assert.equal(ui.getDeck().observations[0].id, "101");
  assert.equal(ui.getDeck().radiusKm, 50);
  assert.equal(ui.getDeck().searchFix.lat, 45);
  assert.equal(app.writes(), 1);
});

test("each load has a request budget and continues later pages from the original center", async () => {
  const app = harness({
    ui: true,
    unknownResponse: (url) =>
      response({
        total_results: 300,
        results: [{ id: Number(url.searchParams.get("page")) < 5 ? 100 : 101 }]
      })
  });
  app.evidence.skipObservation({ id: 100 });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ fix: { lat: 45, lng: -70 } });
  assert.equal(app.requests.length, 4);
  assert.equal(ui.getDeck().page, 4);
  assert.equal(ui.getDeck().hasMore, true);
  assert.match(ui.getDeck().toast, /More pages/);
  await ui.fetchUnknownObservations({ nextPage: true });
  const url = new URL(app.requests.at(-1).url);
  assert.equal(url.searchParams.get("page"), "5");
  assert.equal(url.searchParams.get("lat"), "45");
  assert.equal(url.searchParams.get("lng"), "-70");
  assert.equal(url.searchParams.get("radius"), "25");
  assert.equal(ui.getDeck().observations[0].id, "101");
});

test("widening stops at 200 km and API failures do not trigger further searches", async () => {
  const app = harness({
    ui: true,
    unknownResponse: () => response({ total_results: 0, results: [] })
  });
  await app.window.GridWildIdentify.fetchUnknownObservations();
  assert.deepEqual(
    app.requests.map((row) => new URL(row.url).searchParams.get("radius")),
    ["25", "50", "100", "200"]
  );
  assert.equal(app.window.GridWildIdentify.getDeck().radiusKm, 200);
  assert.match(app.window.GridWildIdentify.getDeck().toast, /within 200 km/);
  const failed = harness({
    ui: true,
    unknownResponse: () => response({ error: "Unavailable" }, 503)
  });
  await failed.window.GridWildIdentify.fetchUnknownObservations();
  assert.equal(failed.requests.length, 1);
  assert.match(failed.window.GridWildIdentify.getDeck().error, /HTTP 503/);
});

test("empty Patch and assigned-observation quests never widen outside their permitted source", async () => {
  const scopedQuests = [
    {
      ...quest,
      recipe: {
        ...quest.recipe,
        targetLocation: "patch_polygon",
        target: {
          lat: 38.9,
          lng: -77,
          radiusMeters: 1000,
          rings: [
            [
              { lat: 38, lng: -78 },
              { lat: 39, lng: -78 },
              { lat: 39, lng: -76 },
              { lat: 38, lng: -76 }
            ]
          ]
        }
      }
    },
    { ...quest, recipe: { ...quest.recipe, target: { observationIds: ["100"] } } },
    {
      ...quest,
      recipe: {
        ...quest.recipe,
        targetLocation: "here",
        target: { lat: 38.9, lng: -77, radiusMeters: 100 }
      }
    }
  ];
  for (const scoped of scopedQuests) {
    const app = harness({
      ui: true,
      unknownResponse: () => response({ total_results: 0, results: [] })
    });
    await app.window.GridWildIdentify.fetchUnknownObservations({ quest: scoped });
    assert.equal(app.requests.length, 1);
    const url = new URL(app.requests[0].url);
    if (scoped.recipe.target.observationIds) assert.equal(url.searchParams.get("id"), "100");
    if (scoped.recipe.targetLocation === "patch_polygon")
      assert.equal(url.searchParams.get("radius"), "1");
  }
});

test("a superseded empty search cannot widen or replace the newer deck", async () => {
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const app = harness({
    ui: true,
    unknownResponse: async (url) => {
      if (url.searchParams.get("lat") === "45") {
        await waiting;
        return response({ total_results: 0, results: [] });
      }
      return response({ total_results: 1, results: [{ id: 200 }] });
    }
  });
  const ui = app.window.GridWildIdentify;
  const first = ui.fetchUnknownObservations({ fix: { lat: 45, lng: -70 } });
  await ui.fetchUnknownObservations({ fix: { lat: 46, lng: -70 } });
  release();
  await first;
  assert.equal(app.requests.length, 2);
  assert.equal(ui.getDeck().observations[0].id, "200");
  assert.equal(ui.getDeck().searchFix.lat, 46);
});

const authority = require("../netlify/functions/_quest-authority");
test("quest credit does not wait for RG, including older RG recipes, and still checks other requirements", () => {
  const observation = {
    id: 100,
    observed_on: new Date().toISOString(),
    quality_grade: "needs_id",
    taxon: plants,
    photos: [{ id: 1 }],
    positional_accuracy: 8
  };
  const legacy = {
    recipe: {
      evidence: "research_grade",
      iconicTaxon: "Plantae",
      timeframe: "today",
      targetLocation: "anywhere"
    }
  };
  assert.doesNotThrow(() => authority.assertObservationQualifiesForQuest(observation, legacy));
  assert.equal(authority.normalizeQuestRecipe(legacy.recipe).evidence, "observation");
  assert.throws(() =>
    authority.assertObservationQualifiesForQuest(
      { ...observation, taxon: { iconic_taxon_name: "Fungi" } },
      legacy
    )
  );
  assert.throws(() =>
    authority.assertObservationQualifiesForQuest(
      { ...observation, positional_accuracy: 100 },
      { recipe: { ...legacy.recipe, evidence: "photo_gps20" } }
    )
  );
  assert.doesNotThrow(() =>
    authority.assertIdentificationObservationQualifiesForQuest(observation, quest)
  );
});

test("identification quest evidence must match its assigned observation and taxon", () => {
  const targeted = {
    recipe: {
      iconicTaxon: "Plantae",
      targetLocation: "anywhere",
      target: { observationIds: ["100"], taxonId: "47126" }
    }
  };
  assert.doesNotThrow(() =>
    authority.assertIdentificationObservationQualifiesForQuest({ id: 100 }, targeted)
  );
  assert.throws(() =>
    authority.assertIdentificationObservationQualifiesForQuest({ id: 200 }, targeted)
  );
  assert.doesNotThrow(() => authority.assertIdentificationTaxonQualifiesForQuest(plants, targeted));
  assert.doesNotThrow(() =>
    authority.assertIdentificationTaxonQualifiesForQuest(
      { id: 500, iconic_taxon_name: "Plantae", ancestor_ids: [47126] },
      targeted
    )
  );
  assert.throws(() =>
    authority.assertIdentificationTaxonQualifiesForQuest(
      { id: 47170, name: "Fungi", iconic_taxon_name: "Fungi" },
      targeted
    )
  );
});

test("an account switch during submission cannot post an ID under another explorer", async () => {
  const app = harness();
  const pending = app.service.claimIdentification(input());
  app.setActor({ playerId: "explorer-b", token: "session-b", id: 99, login: "other" });
  assert.equal((await pending).ok, false);
  assert.equal(app.writes(), 0);
  assert.equal(app.claims.length, 0);
});

function claimEndpoint() {
  const writes = [];
  const linkedUser = { id: 42 };
  const observation = {
    id: 100,
    quality_grade: "needs_id",
    identifications: [{ id: 901, user: linkedUser, current: true, taxon: plants }]
  };
  const db = {
    from(table) {
      let row;
      const query = {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        is() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        maybeSingle: async () => ({ data: null, error: null }),
        insert(value) {
          row = value;
          return this;
        },
        update(value) {
          row = value;
          return this;
        },
        upsert(value) {
          row = value;
          return this;
        },
        async single() {
          writes.push({ table, row });
          return { data: { id: "server-claim", ...row }, error: null };
        }
      };
      return query;
    }
  };
  const module = { exports: {} };
  vm.runInNewContext(read("netlify/functions/claim-identification.js"), {
    module,
    exports: module.exports,
    process: { env: {} },
    require(id) {
      if (id === "@supabase/supabase-js") return { createClient: () => db };
      if (id === "./_gridwild-player-session") return { authorizePlayerRequest: async () => {} };
      if (id === "./_quest-access") return { requireStartedQuest: async () => ({ quest }) };
      if (id === "./_inat-authority")
        return {
          requireLinkedINatUser: async () => ({ apiToken: "test", user: linkedUser }),
          fetchINatObservation: async () => observation,
          fetchINatTaxonContext: async () => plants,
          verifyINatIdentification: require("../netlify/functions/_inat-authority")
            .verifyINatIdentification
        };
      if (id === "./_quest-authority") return authority;
      throw new Error("Unexpected dependency " + id);
    }
  });
  return {
    writes,
    call: (externalId = "901") =>
      module.exports.handler({
        httpMethod: "POST",
        body: JSON.stringify({
          player_id: "explorer-a",
          quest_id: quest.id,
          observation_id: "100",
          taxon_id: plants.id,
          external_identification_id: externalId
        })
      })
  };
}

test("the real claim endpoint marks a confirmed needs-ID identification as fully credited evidence", async () => {
  const endpoint = claimEndpoint();
  const result = await endpoint.call();
  assert.equal(result.statusCode, 200);
  const { claim, evidence } = JSON.parse(result.body);
  assert.equal(claim.status, "verified");
  assert.equal(evidence.verification_status, "verified");
  assert.equal(evidence.status, "verified");
  assert.equal(evidence.payload.quality_grade, "needs_id");
  assert.equal(evidence.payload.credit_policy, "submission_verified");
});

test("the real claim endpoint rejects invented external IDs before storing reward evidence", async () => {
  const endpoint = claimEndpoint();
  assert.equal((await endpoint.call("999")).statusCode, 422);
  assert.equal(endpoint.writes.length, 0);
});
