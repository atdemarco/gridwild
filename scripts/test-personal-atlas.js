/* global setImmediate,EventTarget,Event */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

function run(name, window, globals = {}) {
  const code = fs.readFileSync(path.join(__dirname, "..", "js", name + ".js"), "utf8");
  vm.runInNewContext(code, { window, ...globals }, { filename: name });
}

test("atlas page keeps days, times, flags and precise cell IDs without media", () => {
  const window = { GridWildGrid: { latLngToCell: ([lat, lng]) => ({ ix: lat, iy: lng }) } };
  run("gw-pyrite-core", window);
  run("gw-personal-atlas", window);
  const { groupChanges, mergePage, size, readRow } = window.GridWildPersonalAtlas;
  const sighting = {
    id: "8",
    lat: -12,
    lng: 122,
    acc: 20,
    hp: true,
    d: "2026-02-03",
    t: "2026-02-03T00:35:40+12:00",
    ps: "hidden",
    gen: "Acer",
    q: "research",
    tid: 9
  };
  const first = mergePage(
    null,
    groupChanges(
      [
        sighting,
        { ...sighting, id: "9", t: null, hp: false },
        { ...sighting, id: "10", acc: 21 },
        { ...sighting, id: "11", geoprivacy: "private" }
      ],
      []
    ).get(0)
  );
  assert.equal(first.rows.byteLength, 2 * 32);
  assert.equal(first.taxa.length, 1);
  assert.ok(!JSON.stringify(first).includes("hidden"));
  const row = readRow(first, 0);
  assert.equal(row.d, sighting.d);
  assert.equal(row.t, "2026-02-02T12:35:40.000Z");
  assert.equal(row.ix, -12);
  assert.equal(row.iy, 122);
  assert.equal(row.q, "research");
  assert.equal(row.hp, true);
  assert.equal(readRow(first, 1).t, null);
  assert.equal(readRow(first, 1).hp, false);
  const page = mergePage(first, groupChanges([{ ...sighting, lat: 10, tid: 22 }], ["9"]).get(0));
  assert.equal(size(page), 1);
  assert.equal(readRow(page, 0).ix, 10);
  assert.equal(readRow(page, 0).tid, 22);
  assert.equal(size(mergePage(page, groupChanges([], ["8"]).get(0))), 0);
  assert.equal(size(first), 2);
});

function mapFixture() {
  const window = new EventTarget();
  window.GridWildGrid = { gridSizeM: 6.096, latLngToCell: ([lat, lng]) => ({ ix: lng, iy: lat }) };
  window.__gwFilters = { onlyMe: true };
  window.GridWildSeasonalityFilter = {
    isActive: () => window.__gwFilters.seasonal,
    activeMonthIndexes: () => [11, 0, 1]
  };
  run("gw-pyrite-core", window);
  run("gw-personal-atlas", window);
  run("gw-metrics", window);
  const bank = window.GridWildPersonalAtlas;
  const cache = {
    username: "fern",
    player_id: "tester",
    inat_id: 3,
    atlas_revision: 0,
    observations: []
  };
  window.GridWildRecentINat = { getCache: () => cache };
  let page,
    reads = 0;
  window.GridWildObservationStore = {
    async visitAtlasPages(owner, start, visit) {
      reads++;
      assert.equal(owner[0], "tester");
      assert.equal(owner[1], 3);
      if (start(cache) !== false) visit(page);
    }
  };
  run("gw-atlas-spatial", window);
  run("gw-atlas-heat", window, { CustomEvent: Event, performance: { now: () => 0 } });
  function change(rows, removed = [], recent = []) {
    page = bank.mergePage(page, bank.groupChanges(rows, removed).get(0));
    cache.atlas_count = bank.size(page);
    cache.atlas_revision++;
    cache.observations = recent;
    window.dispatchEvent(new Event("gwRecentINatUpdated"));
  }
  const row = {
    id: "1",
    d: "2025-01-01",
    t: "2024-12-31T13:00:00Z",
    icon: "Plantae",
    gen: "Pinus",
    lat: -32,
    lng: -33,
    acc: 8
  };
  return { row, change, window, cache, me: window.GridWildMeOverlayFilter, reads: () => reads };
}

function coverageFixture() {
  const fixture = mapFixture();
  const { window } = fixture;
  window.__gwFilters = { onlyMe: false, seasonal: true, iconicTaxa: ["Aves"] };
  window.GridWildAPI = { getPlayerId: () => "tester" };
  window.GridWildINatAuth = { getUser: () => ({ id: 3, login: "fern" }) };
  const globals = {
    CustomEvent: Event,
    document: { querySelectorAll: () => [] },
    console: { warn() {} }
  };
  run("gw-patch-location", window);
  run("gw-quest-observations", window, globals);
  run("gw-atlas-coverage", window, globals);
  window.GridWildPatches = {
    locationPatches: {
      patchEcologySample: () => ({
        estimatedCellCount: 8,
        sampled: false,
        bounds: { minIx: -34, maxIx: -31, minIy: -32, maxIy: -31 }
      }),
      patchRings: () => [],
      cellCenterPoint: (ix, iy) => ({ ix, iy }),
      pointInRings: ({ ix }) => ix !== -34
    }
  };
  return { ...fixture, coverage: window.GridWildAtlasCoverage };
}

test("personal Patch squares use the full unfiltered archive, deduplicate overlaps and honor precise overrides", async () => {
  const { row, coverage, window, change, reads, me } = coverageFixture();
  const old = { ...row, id: "2", lng: -32 };
  change(
    [
      row,
      old,
      { ...old, id: "3" },
      { ...row, id: "4", lng: -34 },
      { ...row, id: "5", lng: -31 },
      { ...row, id: "6", lng: 5 }
    ],
    [],
    [row]
  );
  window.GridWildDraftStorage = {
    uploadReceipts: () => [
      {
        handoff: { inatObservationId: 5, gridwildPlayerId: "tester", inatUserId: 3 },
        location: { lat: 20, lng: 10 }
      }
    ]
  };
  const patch = { geometry: {} };
  const result = await coverage.patch(patch);
  assert.equal(result.count, "2 of 8 squares");
  assert.equal(coverage.percent(result.data), "25%");
  assert.equal(me.stats(), null);
  assert.equal(reads(), 1);
  const source = await coverage.read();
  assert.equal(source.points.length, 2);
  const archive = [];
  source.visitArchived({ minIx: -33, maxIx: -31, minIy: -32, maxIy: -32 }, (ix, iy, id) =>
    archive.push(id)
  );
  assert.deepEqual(archive.sort(), [2, 3]);
  // A single index serves private coverage and filtered heat. Only heat
  // applies the currently selected group and season.
  window.__gwFilters.onlyMe = true;
  await me.ready();
  assert.equal(me.metricsForCell(-32, -32), null);
  assert.equal(reads(), 1);
  assert.equal((await coverage.patch(patch)).data.observed, 2);
  change([{ ...old, lng: -33 }], ["3"], [row]);
  assert.equal((await coverage.patch(patch)).data.observed, 1);
  assert.equal(reads(), 2);
  source.visitArchived({ minIx: -33, maxIx: -31, minIy: -32, maxIy: -32 }, () =>
    assert.fail("stale query")
  );
  assert.ok(!window.GridWildQuestObservations.getObservations().some((o) => o.id === "2"));
});

test("coverage avoids a scan for small collections, handles offline read failures and rejects late results", async () => {
  const { row, coverage, change, reads, window } = coverageFixture();
  change([row], [], [row]);
  assert.equal((await coverage.patch({})).data.observed, 1);
  assert.equal(reads(), 0);
  const store = window.GridWildObservationStore;
  const source = store.visitAtlasPages;
  change([{ ...row, id: "2", lng: -32 }], [], [row]);
  store.visitAtlasPages = async () => {
    throw Error("IDB unavailable");
  };
  const fallback = await coverage.patch({});
  assert.equal(fallback.partial, true);
  assert.match(fallback.note, /recent sightings/);
  assert.equal(fallback.data.observed, 1);
  let release;
  store.visitAtlasPages = async (...args) => {
    await source(...args);
    await new Promise((resolve) => {
      release = resolve;
    });
  };
  const pending = coverage.patch({});
  await flush();
  window.GridWildRecentINat.getCache = () => ({ observations: [] });
  window.dispatchEvent(new Event("gwAccountChanged"));
  release();
  assert.equal(await pending, null);
});

function historyFixture() {
  const fixture = mapFixture();
  const { window } = fixture;
  window.__gwFilters.onlyMe = false;
  window.GridWildGenusLocal = { ready() {}, knownGenus: (name) => name === "Acer" };
  run("gw-atlas-history", window, { console: { warn() {} } });
  return { ...fixture, history: window.GridWildAtlasHistory };
}

test("Recent and gallery expand only the requested rows while merging confirmed uploads", () => {
  const w = new EventTarget();
  const entries = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i + 1), d: i ? "2024-01-01" : "2025-02-01"
  }));
  let expanded = 0;
  w.GridWildRecentINat = {
    getCache: () => ({ inat_id: 3, observations: entries }),
    expandCompact: row => { expanded++; return row; },
    getRecentObservations() { throw Error("Unexpected expansion of all recent observations"); }
  };
  w.GridWildAPI = { getPlayerId: () => "tester" };
  w.GridWildINatAuth = { getUser: () => ({ id: 3 }) };
  const uploaded = (id, user = 3, player = "tester") => ({
    observedAt: "2025-01-10",
    handoff: { inatObservationId: id, gridwildPlayerId: player, inatUserId: user }
  });
  w.GridWildDraftStorage = { uploadReceipts: () => [
    uploaded("10001"), uploaded("10001"), uploaded("9000"),
    uploaded("10002", 4), uploaded("10003", 3, "someone else")
  ] };
  run("gw-trip-finds", w, { clearTimeout });
  const first = w.GridWildTripFinds.recentPage(0, 3);
  assert.equal(expanded, 3);
  assert.equal(first.total, 10001);
  assert.deepEqual(Array.from(first.items, o => o.id), ["1", "10001", "2"]);
  assert.equal(w.GridWildTripFinds.recentPage(10000, 48).items[0].id, "10000");
  assert.equal(expanded, 4);
});

test("a different revision in another tab cannot be mixed into heat, history or Activity", async () => {
  const { row, history, change, window, me, cache } = historyFixture();
  run("gw-atlas-activity", window);
  change([row, { ...row, id: "2", gen: "Acer" }], [], [row]);
  window.GridWildRecentINat.ready = async () => cache;
  window.GridWildObservationStore.visitAtlasPages = async (_owner, start) =>
    start({ ...cache, atlas_revision: cache.atlas_revision + 1 });
  assert.ok((await history.read()).unavailable);
  await assert.rejects(window.GridWildAtlasActivity.read(), /changed/);
  window.__gwFilters.onlyMe = true;
  await me.ready();
  assert.ok(me.stats().partial);
  assert.equal(me.stats().observations, 1);
});

test("Activity and Codex share a pending sort and discard it on account change", async () => {
  const { row, change, window, cache, model } = milestonesFixture();
  change([row, { ...row, id: "2" }], [], [row]);
  let created = 0, closed = 0;
  window.Worker = class {
    constructor() { created++; }
    postMessage(input) {
      assert.deepEqual(Object.keys(input).sort(), ["count", "inat", "player", "revision"]);
    }
    terminate() { closed++; }
  };
  const calls = [window.GridWildAtlasActivity.read(), model.read()];
  await flush();
  assert.equal(created, 1);
  cache.player_id = "someone else";
  window.dispatchEvent(new Event("gwAccountChanged"));
  assert.deepEqual(await Promise.all(calls), [null, null]);
  assert.equal(closed, 1);
});

test("Atlas history counts each ID once, by observation day, regardless of layer filters", async () => {
  const { row, history, change, reads, window } = historyFixture();
  window.__gwFilters.seasonal = true;
  const old = { ...row, id: "2", d: "2010-04-30", t: "2010-05-01T00:00:00Z" };
  const rows = [
    row,
    old,
    { ...old, id: "3", d: "2011-04-10" },
    { ...row, id: "4", gen: "Acer", sci: "Acer", d: null, t: null },
    { ...row, id: "5", gen: "Insecta", r: "class" },
    { ...row, id: "6", gen: "Rosaceae", sci: "Rosaceae" },
    { ...row, id: "7", gen: "Unknown" },
    { ...row, id: "8", gen: "Corvus", r: "species", d: "2009-11-12" }
  ];
  change(rows, [], [row]);
  const [all, shared] = await Promise.all([history.read(), history.read()]);
  assert.equal(all, shared);
  assert.equal(history.cached(), all);
  assert.equal(await history.read(), all);
  assert.equal(reads(), 1);
  assert.equal(all.seen.size, 3);
  assert.equal(all.seen.get("Acer"), "");
  assert.equal(all.seen.get("Corvus"), "2009-11-12");
  assert.equal(all.seen.get("Pinus"), "2025-01-01");
  const pine = all.byGenus.get("Pinus");
  assert.equal(pine.count, 3);
  assert.equal(pine.first, "2010-04-30");
  assert.equal(pine.last, "2025-01-01");
  assert.deepEqual(Array.from(pine.months), [1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(all.monthTotals), [1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 1, 0]);
  assert.deepEqual(
    Array.from(all.calendar, (set) => set.size),
    [1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0]
  );
  assert.deepEqual(all.byGenus, history.summarize(rows).byGenus);
  change([{ ...old, gen: "Ulmus", r: "species" }], [], [row]);
  assert.equal(history.cached(), undefined);
  const corrected = await history.read();
  assert.equal(corrected.byGenus.get("Pinus").first, "2011-04-10");
  assert.equal(corrected.byGenus.get("Ulmus").count, 1);
  change([], ["2"], [row]);
  assert.ok(!(await history.read()).seen.has("Ulmus"));
  assert.equal(reads(), 3);
});

test("Atlas history uses a complete recent list directly and isolates player and iNat accounts", async () => {
  const { row, history, change, cache, reads } = historyFixture();
  change([row], [], [row]);
  assert.equal((await history.read()).byGenus.get("Pinus").count, 1);
  cache.player_id = "other";
  cache.observations = [{ ...row, gen: "Corvus" }];
  assert.equal(history.cached(), undefined);
  assert.deepEqual(Array.from((await history.read()).seen.keys()), ["Corvus"]);
  cache.inat_id = 4;
  cache.observations = [{ ...row, gen: "Acer" }];
  assert.equal(history.cached(), undefined);
  assert.deepEqual(Array.from((await history.read()).seen.keys()), ["Acer"]);
  assert.equal(reads(), 0);
});

test("Atlas history never publishes a partial scan or the previous user's delayed result", async () => {
  const { row, history, change, window } = historyFixture();
  change([row, { ...row, id: "2" }], [], [row]);
  const store = window.GridWildObservationStore;
  const original = store.visitAtlasPages;
  store.visitAtlasPages = async (_owner, start) => start({ atlas_count: 2 });
  const partial = await history.read();
  assert.ok(partial.unavailable);
  assert.equal(partial.seen.size, 0);
  let release;
  store.visitAtlasPages = async (...args) => {
    await original(...args);
    await new Promise((resolve) => {
      release = resolve;
    });
  };
  const pending = history.read();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(history.cached(), undefined);
  window.GridWildRecentINat.getCache = () => ({ observations: [] });
  window.dispatchEvent(new Event("gwAccountChanged"));
  release();
  assert.equal((await pending).seen.size, 0);
  assert.equal((await history.read()).seen.size, 0);
});

function milestonesFixture() {
  const fixture = historyFixture();
  const { window, cache } = fixture;
  run("gw-taxonomy", window);
  run("gw-atlas-activity", window);
  run("gw-atlas-milestones", window);
  window.GridWildRecentINat.ready = async () => cache;
  window.GridWildDraftObservations = {
    loadDrafts() {
      throw Error("Draft access");
    }
  };
  return { ...fixture, model: window.GridWildAtlasMilestones };
}

test("Private milestones use the full current Atlas, calendar dates, eligible ranks and one ID per observation", async () => {
  for (const small of [true, false]) {
    const { model, row, change, reads, window } = milestonesFixture();
    const base = { ...row, t: null, d: "2024-02-28", sci: "Pinus strobus", r: "species" };
    const rows = [
      { ...base, id: "6", d: null, q: "research", lng: 17, r: "genus", sci: "Pinus" },
      {
        ...base,
        id: "3",
        d: "2024-03-01",
        q: "research",
        r: "subspecies",
        sci: "Pinus strobus strobus"
      },
      { ...base, id: "2", d: "2024-02-29", r: "family", gen: "Rosaceae", sci: "Rosaceae" },
      {
        ...base,
        id: "5",
        d: "2024-12-01",
        gen: "Bombus",
        sci: "Bombus impatiens",
        com: "Bee",
        icon: "Insecta",
        lng: 1
      },
      base,
      {
        ...base,
        id: "4",
        d: "2024-03-01",
        r: "order",
        gen: "Diptera",
        sci: "Diptera",
        com: "Bee fly",
        icon: "Insecta",
        ord: "Diptera"
      }
    ];
    change(rows, [], small ? rows : [rows[3]]);
    assert.equal(reads(), 0);
    const [s, shared] = await Promise.all([model.read(), model.read()]);
    assert.equal(s, shared);
    assert.equal(s, model.cached());
    assert.equal(reads(), small ? 0 : 1);
    assert.equal(s.totals.obs_total, 6);
    assert.equal(s.totals.species_total, 2);
    assert.equal(s.totals.genera_total, 2);
    assert.equal(s.totals.grid_cells, 3);
    assert.equal(s.totals.bee_obs, 1);
    assert.equal(s.totals.fly_obs, 1);
    assert.equal(s.totals.research_grade, 2);
    assert.equal(s.totals.weekend_25, 1);
    assert.equal(s.totals.night_10, 0);
    assert.equal(s.timed, 0);
    assert.equal(s.life.Plantae, 4);
    assert.equal(s.first, "2024-02-28");
    assert.equal(s.last, "2024-12-01");
    assert.equal(s.streak, 3);
    assert.equal(s.activeDays, 4);
    assert.equal(s.peak, 2);
    assert.equal(s.busiest, "2024-03-01");
    assert.equal(s.earned.month_12, "2024-12-01");
    assert.equal(s.earned.obs_total_5, "2024-12-01");
    assert.equal(s.earned.research_grade_1, "2024-03-01");
    assert.equal(s.totals.all_12_months, 3);
    assert.equal(s.totals.genera_total, (await window.GridWildAtlasHistory.read()).seen.size);
    const changed = { ...rows[3], r: "family", gen: "Apidae", sci: "Apidae" };
    change(
      [changed],
      [],
      small ? rows.map((item) => (item.id === "5" ? changed : item)) : [changed]
    );
    assert.equal(model.cached(), undefined);
    assert.equal((await model.read()).totals.species_total, 1);
    change([{ ...changed, geoprivacy: "private" }], ["6"], [base]);
    const revised = await model.read();
    assert.equal(revised.totals.obs_total, 4);
    assert.equal(revised.totals.grid_cells, 1);
    assert.ok(!("obs_total_5" in revised.earned));
    assert.ok(!("month_12" in revised.earned));
  }
});

test("Codex hours require actual times and one observation unlocks any calendar month", async () => {
  const { row, change, model } = milestonesFixture();
  const items = Array.from({ length: 12 }, (_, i) => {
    const d = "2024-" + String(i + 1).padStart(2, "0") + "-01";
    return { ...row, id: String(i + 1), d, t: i < 10 ? d + "T04:44:00" : null };
  });
  change(items, [], [items[0]]);
  const s = await model.read();
  assert.equal(s.earned.all_12_months, "2024-12-01");
  for (let m = 1; m <= 12; m++) assert.equal(s.earned["month_" + m], items[m - 1].d);
  assert.equal(s.totals.night_10, 10);
  assert.equal(s.earned.dawn_10, "2024-10-01");
  assert.equal(s.earned.secret_444, "2024-01-01");
  assert.equal(s.earned.night_10, "2024-10-01");
  assert.equal(s.timed, 10);
  assert.equal(new Set(model.definitions.map((def) => def.id)).size, model.definitions.length);
  change(
    [{ ...row, id: "80", d: null, t: null, q: "research" }],
    items.map((x) => x.id),
    []
  );
  const undated = await model.read();
  assert.equal(undated.earned.obs_total_1, null);
  assert.equal(undated.earned.research_grade_1, null);
  assert.equal(undated.activeDays, 0);
  assert.equal(undated.streak, 0);
});

test("Codex rejects incomplete archives and drops delayed results after account changes", async () => {
  const { row, change, cache, window, model } = milestonesFixture();
  change([row, { ...row, id: "2" }], [], [row]);
  const store = window.GridWildObservationStore;
  const visit = store.visitAtlasPages;
  store.visitAtlasPages = async (owner, start) => start(cache);
  await assert.rejects(model.read(), /Incomplete/);
  assert.equal(model.cached(), undefined);
  let release;
  store.visitAtlasPages = async (...args) => {
    await visit(...args);
    await new Promise((resolve) => {
      release = resolve;
    });
  };
  const pending = model.read();
  await new Promise((resolve) => setImmediate(resolve));
  window.GridWildRecentINat.getCache = () => ({ observations: [] });
  window.dispatchEvent(new Event("gwAccountChanged"));
  release();
  assert.equal(await pending, null);
  assert.equal(model.cached(), undefined);
  assert.equal(await model.read(), null);
});

test("Private milestones never enter account rewards or revive after a delayed verification response", async () => {
  const { row, window, change, model } = milestonesFixture();
  let player = "tester",
    resolveVerification;
  window.GridWildOnline = { isReady: () => true };
  window.GridWildAPI = {
    getPlayerId: () => player,
    upsertPlayerAchievements(...args) {
      assert.deepEqual(args, []);
      return new Promise((resolve) => {
        resolveVerification = resolve;
      });
    }
  };
  const rows = [
    { player_id: player, achievement_id: "night_10", unlocked: false },
    { player_id: "other", achievement_id: "fly_obs_25", unlocked: true }
  ];
  window.__gwState = { playerAchievements: rows };
  run("gw-achievements", window, { document: { getElementById: () => null }, CustomEvent: Event });
  const api = window.GridWildAchievements;
  change([row], [], [row]);
  assert.ok((await model.read()).earned.obs_total_1);
  assert.deepEqual(Object.keys(api.getStore()), ["night_10"]);
  assert.equal(resolveVerification, undefined);
  const pending = api.evaluateCurrent({ source: "verified_refresh" });
  player = "next";
  resolveVerification({ achievements: [{ ...rows[0], unlocked: true }] });
  await pending;
  assert.equal(window.__gwState.playerAchievements, rows);
  assert.deepEqual(Object.keys(api.getStore()), []);
});

test("Activity and heat agree across local dates, missing times, months, hours and signed tile edges", async () => {
  for (const small of [true, false]) {
    const { row, window, cache, change, me, reads } = mapFixture();
    run("gw-atlas-activity", window);
    const api = window.GridWildAtlasActivity;
    window.GridWildRecentINat.ready = async () => cache;
    window.GridWildRecentINat.expandCompact = (record) => record;
    const items = [
      row,
      { ...row, id: "2", d: "2024-01-02", t: null, captive: true },
      { ...row, id: "3", d: "2024-02-29", t: "2024-02-29T00:00:00Z" },
      { ...row, id: "4", d: null, t: null }
    ];
    change(items, [], small ? items : [row]);
    const data = await api.read();
    assert.equal(data.count, 4);
    assert.equal(data.undated, 1);
    assert.equal(data.years.get(2024)[1], 1);
    assert.equal(data.months[0], 2);
    assert.equal(data.calendar.get("2025-01-01"), 1);
    assert.equal(data.select().unknown, 2);
    assert.equal(data.select().activeDays, 3);
    const hour = new Date(row.t).getHours();
    const results = data.select({ month: 1 });
    assert.equal(results.hours[hour], 1);
    assert.equal(data.row(results.rows[0]).id, "1");
    assert.equal(data.row(results.rows[1]).t, null);
    assert.equal(data.wildlist(results.rows)[0].lat, row.lat);
    assert.throws(() => data.wildlist(new Uint32Array(201)), /200/);
    await me.ready();
    for (const [period, expected, captive] of [
      [{}, 4, 1],
      [{ year: 2024 }, 2, 1],
      [{ month: 1 }, 2, 1],
      [{ month: 1, hour }, 1, 0],
      [{ day: "2024-01-02", hour: 0 }, 0, 0],
      [{ day: "2024-02-29" }, 1, 0],
      [{ undated: true }, 1, 0]
    ]) {
      me.setActivity(period);
      assert.equal(data.select(period).rows.length, expected);
      const metrics = me.metricsForCell(-33, -32);
      assert.equal(metrics?.count || 0, expected);
      assert.equal(metrics?.n_captive || 0, captive);
      const here = await me.generaRecordForCells([{ ix: -33, iy: -32 }]);
      assert.equal(here.genera[0]?.count || 0, expected);
    }
    me.setActivity(null);
    assert.equal(me.metricsForCell(-33, -32).count, 4);
    assert.equal(reads(), small ? 0 : 2);
    cache.player_id = "other";
    assert.equal(data.valid(), false);
  }
});

test("Activity refuses incomplete and stale archived history", async () => {
  const { row, window, cache, change } = mapFixture();
  run("gw-atlas-activity", window);
  window.GridWildRecentINat.ready = async () => cache;
  change([row, { ...row, id: "2" }], [], [row]);
  window.GridWildObservationStore.visitAtlasPages = async (_owner, start) => start(cache);
  await assert.rejects(window.GridWildAtlasActivity.read(), /Incomplete/);
  window.GridWildObservationStore.visitAtlasPages = async (_owner, start) => {
    start(cache);
    cache.atlas_revision++;
  };
  assert.equal(await window.GridWildAtlasActivity.read(), null);
  cache.migration = {};
  await assert.rejects(window.GridWildAtlasActivity.read(), /migration/);
});

test("Atlas tiles handle signed edges, cold-only squares, moved observations and removals", async () => {
  const { row, me, change, reads, window } = mapFixture();
  const neighbor = { ...row, id: "2", lng: -32 };
  const distant = { ...row, id: "3", lat: 32, lng: 32 };
  change([row, neighbor, distant], [], [distant]);
  assert.equal(reads(), 0);
  const m = window.GridWildGrid.gridSizeM;
  await me.ready();
  assert.equal(me.stats().observations, 3);
  assert.equal(me.entriesInMeterBounds(-33 * m, -32 * m, -32 * m, -31 * m).length, 1);
  assert.equal(me.entriesInMeterBounds(-32 * m, -31 * m, -32 * m, -31 * m)[0].key, "-32,-32");
  assert.equal(me.entriesInMeterBounds(-1e6, 1e6, -1e6, 1e6).length, 3);
  assert.equal(me.metricsForCell(-33, -32).count, 1);
  assert.equal(me.metricsForCell(-33, -32).month_totals[0], 1);
  const moved = { ...row, lng: -32 };
  change([moved], [], [distant]);
  await me.ready();
  assert.equal(me.metricsForCell(-33, -32), null);
  assert.equal(me.metricsForCell(-32, -32).count, 2);
  change([], ["1"], [distant]);
  await me.ready();
  assert.equal(me.metricsForCell(-32, -32).count, 1);
  assert.equal(reads(), 3);
});

test("overview bins stay complete across negative tile edges and cached pans", async () => {
  const { row, me, change, window } = mapFixture();
  const records = [-37, -36, -33, -32, -31, -30, 31, 32].map((lng, i) => ({
    ...row,
    lng,
    id: String(i + 1)
  }));
  change(records);
  await me.ready();
  const m = window.GridWildGrid.gridSizeM;
  const group = (cells, size) => {
    const bins = new Map();
    for (const { ix, iy, metrics } of cells) {
      const x = Math.floor(ix / size) * size;
      if (!bins.has(x)) bins.set(x, { ix: x, iy: Math.floor(iy / size) * size, fineItemCount: 0 });
      bins.get(x).fineItemCount += metrics.count;
    }
    return [...bins.values()];
  };
  const pan = (left, right) => me.canvasFrame(left * m, right * m, -32 * m, -31 * m, 6, group);
  assert.equal(pan(-33, -32).fineCount, 4);
  assert.equal(pan(31, 32).fineCount, 2);
  assert.equal(pan(-37, 33).fineCount, records.length);
  assert.equal(pan(-31, -30).fineCount, 4);
  assert.equal(pan(-30, -29).fineCount, 1);
  window.__gwFilters.iconicTaxa = ["Aves"];
  assert.equal(pan(-37, 33).fineCount, 0);
  window.__gwFilters.onlyMe = false;
  assert.equal(me.stats(), null);
});

test("group and seasonal filters use exact joint counts, genera, captive flags and the ten most recent days", async () => {
  const { row, me, window, reads, change } = mapFixture();
  const records = Array.from({ length: 13 }, (_, i) => ({
    ...row,
    id: String(i + 1),
    d: "2024-01-" + String(i + 1).padStart(2, "0"),
    captive: i === 12
  }));
  records.push(
    { ...row, id: "14", icon: "Aves", gen: "Corvus", d: "2024-02-14" },
    { ...row, id: "15", icon: "Insecta", gen: "Apis", d: "2025-01-09" },
    { ...row, id: "16", icon: "Plantae", gen: "Acer", d: "2025-07-14" }
  );
  change(records);
  await me.ready();
  assert.equal(me.metricsForCell(-33, -32).count, 16);
  Object.assign(window.__gwFilters, { seasonal: true, iconicTaxa: ["Plantae", "Aves"] });
  const metrics = me.metricsForCell(-33, -32);
  assert.equal(metrics.count, 14);
  assert.equal(metrics.genera, 2);
  assert.equal(metrics.n_captive, 1);
  assert.equal(metrics.iconic_n, 2);
  assert.equal(metrics.dominant_iconic, "Plantae");
  assert.equal(metrics.month_totals[1], 1);
  assert.equal(metrics.peak_month, 1);
  assert.equal(metrics.median_last10_observed, "2024-01-09");
  assert.equal(metrics.last_observed, "2024-02-14");
  assert.equal(metrics.seasonal_strength, 13 / 14);
  const record = await me.generaRecordForCells([{ ix: -33, iy: -32 }]);
  assert.equal(record.__metrics.count, 14);
  assert.equal(record.genera.find((r) => r.genus_name === "Corvus").month_counts[1], 1);
  assert.equal(reads(), 1);
});

test("the warm list requires no storage scan, and a delayed scan or Here lookup cannot restore a different player's data", async () => {
  const { row, me, window, cache, change, reads } = mapFixture();
  change([row], [], [row]);
  await me.ready();
  assert.equal(reads(), 0);
  assert.equal(me.metricsForCell(-33, -32).count, 1);
  let release;
  window.loadGenusNameToTaxonomyEntryIndex = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const record = me.generaRecordForCells([{ ix: -33, iy: -32 }]);
  await flush();
  cache.player_id = "another";
  release({});
  assert.equal((await record).genera.length, 0);
  cache.player_id = "tester";
  change([{ ...row, id: "2" }], [], [row]);
  const original = window.GridWildObservationStore.visitAtlasPages;
  window.GridWildObservationStore.visitAtlasPages = async (...args) => {
    await new Promise((resolve) => {
      release = resolve;
    });
    return original(...args);
  };
  const ready = me.ready();
  assert.equal(me.stats().loading, true);
  window.GridWildRecentINat.getCache = () => ({ observations: [] });
  release();
  await ready;
  assert.equal(me.metricsForCell(-33, -32), null);
  assert.equal(me.stats(), null);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));
function app() {
  let now = Date.UTC(2026, 11, 31),
    saved = new Date(now).toISOString(),
    linked = true;
  const timers = new Map(),
    calls = [];
  const window = new EventTarget(),
    document = new EventTarget(),
    navigator = { onLine: true };
  const fire = (name) => window.dispatchEvent(new Event(name));
  window.GridWildAPI = { getPlayerId: () => "a" };
  window.GridWildINatAuth = { getUser: () => (linked ? { id: 5 } : null) };
  window.GridWildRecentINat = {
    ready: () => Promise.resolve(),
    getCache: () => ({ refreshed_at: saved }),
    async refreshRecentObservations(_, opts) {
      calls.push(opts.automatic);
      saved = new Date(now).toISOString();
    }
  };
  run("gw-inat-sync", window, {
    document,
    navigator,
    CustomEvent: Event,
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    setTimeout(fn, ms) {
      timers.set(fn, now + ms);
      return fn;
    },
    clearTimeout(fn) {
      timers.delete(fn);
    }
  });
  return {
    calls,
    timers,
    sync: () => window.GridWildINatSync.sync(),
    async advance(ms) {
      await flush();
      now += ms;
      for (const [fn, at] of [...timers])
        if (at <= now) {
          timers.delete(fn);
          fn();
        }
      await flush();
    },
    link(value) {
      linked = value;
      fire("gwINatAuthChanged");
    },
    hide(value) {
      document.hidden = value;
      document.dispatchEvent(new Event("visibilitychange"));
    },
    connect(value) {
      navigator.onLine = value;
      fire(value ? "online" : "offline");
    }
  };
}
test("one hourly check, manual sync coalesces and restarts the hour", async () => {
  const a = app();
  await a.advance(3599999);
  assert.deepEqual(a.calls, []);
  await a.advance(1);
  assert.deepEqual(a.calls, [true]);
  await a.advance(60000);
  await Promise.all([a.sync(), a.sync()]);
  assert.deepEqual(a.calls, [true, false]);
  await a.advance(3599999);
  assert.deepEqual(a.calls, [true, false]);
  await a.advance(1);
  assert.deepEqual(a.calls, [true, false, true]);
});
test("hidden, offline and unlinked sessions stay quiet and reconnect catches up once", async () => {
  const a = app();
  a.hide(true);
  await a.advance(7200000);
  assert.equal(a.timers.size, 0);
  a.connect(false);
  a.hide(false);
  await a.advance(7200000);
  assert.equal(a.calls.length, 0);
  a.connect(true);
  a.connect(true);
  await a.advance(2000);
  assert.deepEqual(a.calls, [true]);
  a.link(false);
  await a.advance(7200000);
  assert.deepEqual(a.calls, [true]);
  assert.equal(a.timers.size, 0);
});
