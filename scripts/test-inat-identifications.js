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
  const store = new Map();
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
    __gwState: {
      quests: [{ id: quest.id, player_quests: [{ player_id: "explorer-a", status: "active" }] }]
    },
    addEventListener() {},
    dispatchEvent: (event) => events.push(event),
    setTimeout: (fn) => {
      fn();
      return 1;
    },
    clearTimeout() {},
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
          if (options.postError) return response({ error: "ID rejected" }, 422);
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
      setItem: (key, value) => store.set(key, String(value))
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
  assert.equal(app.writes(), 1);
  assert.equal(app.completeCalls(), 1);
  assert.equal(ui.getDeck().observations.length, 0);
  assert.match(ui.getDeck().toast, /80 Wildpoints/);
  assert.doesNotMatch(ui.renderQuestSheetPanel(), /Mock IDs/);
});

test("Identify Unknowns keeps the current observation after a failed credit claim and guards double-clicks", async () => {
  const app = harness({ ui: true });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  app.setClaimFailure(true);
  const first = ui.submitIdentificationClaim(app.quest);
  const duplicate = await ui.submitIdentificationClaim(app.quest);
  assert.equal(duplicate.ok, false);
  assert.equal((await first).ok, false);
  assert.equal(ui.getDeck().observations.length, 1);
  assert.equal(ui.getDeck().submitting, false);
  assert.equal(app.writes(), 1);
  assert.match(ui.renderQuestSheetPanel(), /Retry credit/);
});

test("after completing an identification quest, further IDs are submitted without claiming that quest again", async () => {
  const app = harness({ ui: true, observations: [{ id: 100 }, { id: 101 }] });
  const ui = app.window.GridWildIdentify;
  await ui.fetchUnknownObservations({ quest: app.quest });
  ui.selectTaxon(plants);
  assert.equal((await ui.submitIdentificationClaim(app.quest)).ok, true);
  assert.equal(app.window.__gwState.quests[0].player_quests[0].status, "completed");
  ui.selectTaxon(plants);
  assert.equal((await ui.submitIdentificationClaim(app.quest)).ok, true);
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
