/* global document,window,localStorage,indexedDB,performance,TextEncoder,navigator,GridWildRecentINat,GridWildObservationStore,
 GridWildPyriteLake, GridWildPersonalAtlas,GridWildINatAuth,GridWildINatSync,GridWildGrid,GridWildSheets,
 GridWildAtlasHistory,GridWildHerePanel,GridWildGenusCodex,GridWildPatches,GridWildPaths,
 GridWildPathModel,GridWildAtlasCoverage,GridWildDuoClassroom,CustomEvent,getComputedStyle */
// Run in a disposable Chrome profile with fixture accounts and no external requests.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const { checkActivity, timeActivity } = require("./atlas-activity-browser");
const root = path.resolve(__dirname, "..");
const origin = "https://www.gridwild.com";
const player = "3374d822-9724-4cb7-bffd-f655f0ff5a02";
const owner = [player, 31];

function observation(id, options = {}) {
  return {
    id,
    user: { id: 31 },
    observed_on: "2025-05-09",
    time_observed_at: "2025-05-10T01:00:10Z",
    geojson: { coordinates: [-77, 38.9] },
    positional_accuracy: 20,
    taxon: { id: 10, name: "Acer rubrum", iconic_taxon_name: "Plantae", rank: "species" },
    photos: [{ url: origin + "/photo/square.jpg" }],
    quality_grade: "research",
    ...options
  };
}

async function bench(page) {
  const report = await page.evaluate(async () => {
    const atlas = window.GridWildPersonalAtlas;
    const store = window.GridWildObservationStore;
    const stats = [];
    const owner = ["synthetic", 7];
    const dates = Array.from({ length: 7305 }, (_, i) =>
      new Date(Date.UTC(2005, 0, 1 + i)).toISOString().slice(0, 10)
    );
    const names = Array.from(
      { length: 4000 },
      (_, i) =>
        "Genus" +
        String.fromCharCode(97 + Math.floor(i / 676), 97 + (Math.floor(i / 26) % 26), 97 + (i % 26))
    );
    names[0] = "Acer";
    names[1] = "Platanus";
    const started = performance.now();
    let bytes = 0,
      dictionaries = 0;
    // Stream batches over a range of IDs in realistic sparse and dense areas.
    for (let start = 0; start < 250000; start += 2000) {
      const rows = Array.from({ length: 2000 }, (_, offset) => {
        const n = start + offset;
        const day = dates[Math.floor((n * dates.length) / 250000)];
        const gen = names[n % names.length];
        return {
          id: String(1000000 + n * 991),
          lat: 38 + (n % 1709) / 10000,
          lng: -77 - (n % 607) / 4000,
          d: day,
          acc: 10,
          hp: true,
          tid: (n % 8000) + 1,
          gen,
          r: "species",
          sci: gen + (n % 8000 < 4000 ? " alba" : " rubra"),
          icon: "Plantae",
          t: day + "T12:24:00Z"
        };
      });
      await store.updateAtlas(owner, {
        rows,
        removed: [],
        guard() {},
        update: (_prev, _recent, count) => ({
          meta: { atlas_count: count, player_id: owner[0], inat_id: owner[1] },
          observations: []
        })
      });
      if ([10000, 50000, 250000].includes(start + rows.length)) {
        const summary = await store.readAtlas(owner);
        if (summary.atlas_count !== start + rows.length) throw Error("lost or double-counted rows");
        stats.push({ count: summary.atlas_count, ms: Math.round(performance.now() - started) });
      }
    }
    const end = atlas.pageFor(1000000 + 249999 * 991);
    for (let page = 0; page <= end; page++) {
      const value = await store.readAtlas(owner, page);
      if (!value) continue;
      bytes += value.rows.byteLength;
      dictionaries += new TextEncoder().encode(JSON.stringify(value.taxa)).byteLength;
    }
    const original = GridWildRecentINat.getCache;
    const fixture = {
      ...(await store.readAtlas(owner)),
      player_id: owner[0],
      inat_id: owner[1],
      username: "synthetic",
      observations: []
    };
    GridWildRecentINat.getCache = () => fixture;
    window.__gwFilters.onlyMe = true;
    const me = window.GridWildMeOverlayFilter;
    const start = performance.now();
    await me.ready();
    const indexMs = Math.round(performance.now() - start);
    const m = GridWildGrid.gridSizeM;
    const sample = (i) => {
      const { ix, iy } = GridWildGrid.latLngToCell([
        38 + (i % 1709) / 10000,
        -77 - (i % 607) / 4000
      ]);
      return me.entriesInMeterBounds((ix - 50) * m, (ix + 51) * m, (iy - 50) * m, (iy + 51) * m);
    };
    const timings = [];
    for (let i = 0; i < 80; i++) {
      const start = performance.now();
      const area = sample(i * 2879);
      if (!area.length) throw Error("Missing a sampled viewport");
      timings.push(performance.now() - start);
    }
    timings.sort((a, b) => a - b);
    const heat = { ...me.stats(), indexMs, medianViewMs: timings[40], p95ViewMs: timings[75] };
    const wideStart = performance.now();
    window.map.setView([38.085, -77.075], 10, { animate: false });
    me.invalidate();
    let wide;
    do {
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      wide = window.getGridWildHeatDataStats().render.last;
      if (performance.now() - wideStart > 30000)
        throw Error("Stalled overview " + JSON.stringify(wide));
    } while (wide?.status !== "static-me-overlay" || wide.mode !== "coarse" || wide.pending);
    heat.overviewMs = Math.round(performance.now() - wideStart);
    heat.overviewCells = wide.fineItemCount;
    heat.bins = wide.itemCount;
    heat.cachedBins = me.stats().cachedBins;
    const coverageStart = performance.now();
    const source = await GridWildAtlasCoverage.read();
    let visits = 0;
    for (let i = 0; i < 80; i++) {
      const { ix, iy } = GridWildGrid.latLngToCell([
        38 + (i % 1709) / 10000,
        -77 - (i % 607) / 4000
      ]);
      source.visitArchived({ minIx: ix - 5, minIy: iy - 5, maxIx: ix + 5, maxIy: iy + 5 }, () => {
        visits++;
      });
    }
    const coverage = { ms: Math.round(performance.now() - coverageStart), visits };
    window.__gwFilters.onlyMe = false;
    me.invalidate();
    const historyStart = performance.now();
    const saved = await GridWildAtlasHistory.read();
    const history = {
      ms: Math.round(performance.now() - historyStart),
      genera: saved.seen.size,
      count: saved.monthTotals.reduce((a, b) => a + b, 0),
      months: saved.monthTotals.filter(Boolean).length,
      reused: saved === (await GridWildAtlasHistory.read())
    };
    // Opening the whole course catalog must reuse the same summary, even at 250k.
    const visit = store.visitAtlasPages;
    let extraScans = 0;
    store.visitAtlasPages = (...args) => {
      extraScans++;
      return visit(...args);
    };
    try {
      GridWildDuoClassroom.open({ trackId: "field" });
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      const guide = document.querySelector(".gw-courses");
      history.guideLessons = guide.querySelectorAll("[data-gw-field-rows]").length;
      history.guidePair = Array.from(
        guide.querySelectorAll('[data-gw-field-rows="field_Acer_Platanus"] .gw-field-sighting'),
        (r) => r.textContent.trim()
      );
      history.extraScans = extraScans;
    } finally {
      GridWildDuoClassroom.close();
      store.visitAtlasPages = visit;
    }
    window.restoreRecentFixture = () => {
      GridWildRecentINat.getCache = original;
    };
    return { stats, bytes, dictionaryJSONBytes: dictionaries, heat, coverage, history };
  });
  report.activity = await page.evaluate(timeActivity);
  report.milestones = await page.evaluate(async () => {
    const start = performance.now();
    const s = await window.GridWildAtlasMilestones.read();
    const elapsed = Math.round(performance.now() - start);
    const again = await window.GridWildAtlasMilestones.read();
    return {
      elapsed,
      observations: s.totals.obs_total,
      species: s.totals.species_total,
      genera: s.totals.genera_total,
      date: s.earned.obs_total_250000,
      reused: s === again
    };
  });
  report.surveys = await page.evaluate(async () => {
    const { ix, iy } = GridWildGrid.latLngToCell([38, -77]);
    const survey = {
      name: "Historical sample",
      targetTaxon: "Plantae",
      geometries: { boundary: [{ gridCells: [[ix, iy]] }] }
    };
    const input = window.GridWildSurveyProgress.workerInput([]);
    const worker = new window.Worker("js/gw-survey-coverage.js");
    const start = performance.now();
    const results = {};
    try {
      await new Promise((resolve, reject) => {
        worker.onerror = (error) => reject(Error(error.message));
        worker.onmessage = ({ data }) => {
          if (data.error || data.result?.partial) return reject(Error(data.error || "Partial history"));
          results[data.id] = data.result.observations;
          if (results.group != null && results.other != null) resolve();
        };
        worker.postMessage(input);
        worker.postMessage({ id: "group", survey, detail: true });
        worker.postMessage({ id: "other", survey: { ...survey, targetTaxon: "Aves" }, detail: false });
      });
      return { ...results, elapsed: Math.round(performance.now() - start) };
    } finally {
      worker.terminate();
    }
  });
  assert.equal(report.surveys.group, 1);
  assert.equal(report.surveys.other, 0);
  await page.evaluate(() => {
    window.restoreRecentFixture();
    delete window.restoreRecentFixture;
  });
  assert.equal(report.activity.count, 250000);
  assert.equal(report.activity.rows, 40);
  assert.equal(report.milestones.observations, 250000);
  assert.equal(report.milestones.species, 8000);
  assert.equal(report.milestones.genera, 4000);
  assert.ok(report.milestones.reused && report.milestones.date);
  assert.equal(report.bytes, 8000000);
  assert.equal(report.heat.observations, 250000);
  assert.equal(report.heat.rowBytes, 4000000);
  assert.equal(report.heat.idBytes, 2000000);
  assert.ok(report.coverage.visits >= 80);
  assert.ok(report.heat.cachedTiles <= 64 && report.heat.cachedCells <= 4096);
  assert.ok(report.heat.cachedBins <= 8192);
  assert.equal(report.heat.overviewCells, 250000);
  assert.equal(report.history.genera, 4000);
  assert.equal(report.history.months, 12);
  assert.equal(report.history.count, 250000);
  assert.equal(report.history.reused, true);
  assert.equal(report.history.guideLessons, 145);
  assert.equal(report.history.extraScans, 0);
  assert.match(report.history.guidePair[0], /Acer · 63 sightings/);
  assert.match(report.history.guidePair[1], /Platanus · 63 sightings/);
  console.log("Synthetic archive writes, excluding the recent list:", report);
}

async function checkKnowledge(page) {
  await page.locator("#gwMyKnowledgeBtn").click();
  const journal = page.locator(".gw-knowledge");
  await journal.locator(".kn-counts strong").first().waitFor();
  assert.equal(await journal.locator(".kn-counts strong").first().innerText(), "5");
  const maple = journal.locator('[data-genus-name="Acer"]');
  assert.match(await maple.innerText(), /1,?202 sightings/);
  if (process.env.ATLAS_SCREENSHOT) {
    await page.waitForFunction(() => {
      const toast = document.getElementById("gwToast");
      return !toast || getComputedStyle(toast).opacity === "0";
    });
    await page.screenshot({ path: process.env.ATLAS_SCREENSHOT.replace(/\.png$/, "-journal.png") });
  }
  await maple.click();
  const atlas = page.locator(".gw-atlas-sightings");
  await atlas.locator("summary").click();
  assert.match(await atlas.innerText(), /First 2016-12-31 · Latest 2025-05-09/);
  assert.equal(await atlas.locator(".gw-month").count(), 12);
  await atlas.locator(".gw-month").last().click();
  assert.equal(await atlas.locator("output").innerText(), "December (1)");
  if (process.env.ATLAS_SCREENSHOT) {
    await page.screenshot({ path: process.env.ATLAS_SCREENSHOT.replace(/\.png$/, "-history.png") });
  }
  await page.locator("#gwCodexBack").click();
  await page.evaluate(() => {
    window.originalReadArea = GridWildHerePanel.readGuideArea;
    GridWildHerePanel.readGuideArea = async () => ({
      label: "May test selection",
      rows: ["Corvus", "Acer", "Bombus"].map((genus_name) => ({
        genus_name,
        served_rank: "genus",
        count: 5,
        month_counts: [0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0]
      }))
    });
  });
  await journal.locator('[data-page="gaps"]').click();
  await journal.locator('[data-month="4"]').click();
  assert.match(await journal.innerText(), /May · 2 genera · 1,?202 sightings/);
  assert.match(await journal.locator('[data-genus-name="Corvus"]').innerText(), /Seen before/);
  assert.match(
    await journal.locator('[data-genus-name="Bombus"]').innerText(),
    /No saved sighting/
  );
  assert.equal(await maple.count(), 0);
  await journal.locator("[data-close]").click();
  await page.evaluate(() => {
    GridWildHerePanel.readGuideArea = window.originalReadArea;
    delete window.originalReadArea;
  });
  await page.evaluate(() =>
    GridWildGenusCodex.open(null, {
      discover: true,
      rows: ["Corvus", "Pinus", "Acer", "Bombus"].map((genus_name) => ({
        genus_name,
        served_rank: "genus",
        count: 5
      }))
    })
  );
  const nearby = page.locator(".gw-discovery");
  assert.equal(await nearby.locator("[data-gw-unseen]").isChecked(), true);
  assert.equal(await nearby.locator("[data-gw-nearby]").count(), 1);
  assert.equal(await nearby.locator("[data-gw-nearby]").getAttribute("data-gw-nearby"), "Bombus");
  // Reidentify one archived observation while the panel is open. Neither
  // the total number of records nor the 10,000 recent observations change.
  await reidentifyArchivedFind(page, "Lynx", "Mammalia");
  await nearby.locator('[data-gw-nearby="Corvus"]').waitFor();
  assert.equal(await nearby.locator("[data-gw-nearby]").count(), 2);
  await nearby.locator("[data-gw-unseen]").uncheck();
  assert.equal(await nearby.locator("[data-gw-nearby]").count(), 4);
  await nearby.locator("#gwCodexBack").click();
  await page.locator("#gwMyKnowledgeBtn").click();
  await journal.locator('[data-page="other"]').click();
  await journal.locator('[data-genus-name="Lynx"]').click();
  assert.match(await atlas.locator("summary").innerText(), /2020-06-01/);
  await page.locator("#gwCodexBack").click();
  await journal.locator("[data-close]").click();
  console.log(
    "PASS offline My Knowledge, first/latest dates, monthly counts and discovery with Me off"
  );
}

async function reidentifyArchivedFind(page, genus, group) {
  await page.evaluate(
    async ({ owner, genus, group }) => {
      const cache = GridWildRecentINat.getCache();
      const row = {
        ...cache.observations[0],
        id: "2000001",
        gen: genus,
        r: "genus",
        d: "2020-06-01",
        icon: group
      };
      const result = await GridWildObservationStore.updateAtlas(owner, {
        rows: [row],
        removed: [],
        guard() {},
        update: (previous) => ({ meta: { ...previous } })
      });
      Object.assign(cache, result.meta);
      window.dispatchEvent(new CustomEvent("gwRecentINatUpdated", { detail: cache }));
    },
    { owner, genus, group }
  );
}

async function checkFieldGuide(page) {
  const lessonId = "field_Acer_Platanus";
  const { lessons } = require("../js/gw-duo-classroom");
  const lesson = lessons[lessonId];
  await page.evaluate(() => GridWildDuoClassroom.open({ trackId: "field" }));
  const guide = page.locator(".gw-duo-body");
  const status = guide.locator("[data-gw-field-atlas]");
  const rows = guide.locator(`[data-gw-field-rows="${lessonId}"]`);
  const goal = guide.locator(".gw-saved-goal");
  await status.filter({ hasText: "of 250 genera seen" }).waitFor();
  assert.match(await rows.innerText(), /Acer · 1,?202 sightings/);
  assert.equal(await rows.locator("[data-gw-goal]").count(), 0);
  await guide.locator(`[data-gw-duo-start="${lessonId}"]`).click();
  for (const item of lesson.items) {
    const text = await guide
      .locator(item.clue ? ".gw-duo-field-clue" : ".gw-duo-question")
      .innerText();
    const answer = text === (item.clue || item.question) ? "Acer" : "Platanus";
    await guide.locator(`[data-gw-duo-choice="${answer}"]`).click();
    await guide.locator("[data-gw-duo-next]").click();
  }
  assert.match(await guide.locator(".gw-field-results").innerText(), /1,?202 sightings/);
  assert.equal(await rows.locator('[data-gw-goal="Acer"]').count(), 0);
  await rows.locator('[data-gw-goal="Platanus"]').click();
  await guide.locator("[data-gw-duo-map]").click();
  assert.match(await status.innerText(), /Mastered lessons with both genera seen · 0 of 1/);
  assert.match(await goal.innerText(), /Find · Platanus/);
  const scores = () => page.evaluate(() => GridWildDuoClassroom.getFieldProgress());
  const progress = await scores();
  assert.equal(progress.goals.Platanus, lessonId);
  assert.equal(progress.completedLessons[lessonId].bestCorrect, 3);
  await reidentifyArchivedFind(page, "Platanus", "Plantae");
  await goal.filter({ hasText: "Last seen 2020-06-01" }).waitFor();
  assert.match(await goal.innerText(), /✓ Found/);
  assert.match(await status.innerText(), /Mastered lessons with both genera seen · 1 of 1/);
  assert.equal(await rows.locator("[data-gw-goal]").count(), 0);
  assert.deepEqual(await scores(), progress);
  assert.ok(await guide.evaluate((body) => body.scrollWidth <= body.clientWidth + 1));
  if (process.env.ATLAS_SCREENSHOT) {
    await status.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.ATLAS_SCREENSHOT.replace(/\.png$/, "-guide.png") });
  }
  // A failed read cannot turn a saved goal into a false gap.
  await page.evaluate(() => {
    window.restoreAtlas = GridWildAtlasHistory;
    window.GridWildAtlasHistory = { cached: () => null, read: async () => ({ unavailable: true }) };
    window.dispatchEvent(new CustomEvent("gwRecentINatUpdated"));
  });
  await status.locator("[data-gw-field-retry]").waitFor();
  assert.doesNotMatch(await rows.innerText(), /sighting/);
  assert.match(await goal.innerText(), /Goal · Platanus/);
  await page.evaluate(() => {
    window.GridWildAtlasHistory = window.restoreAtlas;
    delete window.restoreAtlas;
  });
  await status.locator("[data-gw-field-retry]").click();
  assert.match(await goal.innerText(), /✓ Found/);
  await reidentifyArchivedFind(page, "Lynx", "Mammalia");
  await goal.filter({ hasText: "Find · Platanus" }).waitFor();
  assert.deepEqual(await scores(), progress);
  await goal.locator("[data-gw-goal]").click();
  assert.equal(await goal.count(), 0);
  await page.evaluate(() => GridWildDuoClassroom.close());
  console.log(
    "PASS offline lesson results, archived field goals, ID corrections and independent mastery"
  );
}

async function checkCoverage(page) {
  await page.evaluate(() => {
    const { ix, iy } = GridWildGrid.latLngToCell([38.9, -77]);
    const { sw } = GridWildGrid.cellBounds(ix, iy);
    const { ne } = GridWildGrid.cellBounds(ix + 1, iy + 1);
    const patch = {
      id: "atlas-garden",
      name: "Atlas Garden",
      source: "manual",
      geometry: { rings: [[sw, { lat: sw.lat, lng: ne.lng }, ne, { lat: ne.lat, lng: sw.lng }]] }
    };
    GridWildPatches.locationPatches.details(patch);
  });
  const coverage = page.locator("[data-gw-personal-coverage]");
  await coverage.filter({ hasText: "25%" }).waitFor();
  assert.match(await coverage.innerText(), /1 of 4 squares/);
  await page.locator("#gwPatchPeekBookmarkBtn").click();
  await coverage.filter({ hasText: "25%" }).waitFor();
  await page.locator("#gwPatchExploreBtn").click();
  await page
    .locator(".gw-patch-explorer [data-gw-personal-coverage]")
    .filter({ hasText: "25%" })
    .waitFor();
  await page.locator("[data-gw-patch-explorer-close]").first().click();
  console.log(
    "PASS offline preview, saved Patch and explorer count 1,204 archived finds as one square"
  );

  await page.evaluate(() => {
    const { ix, iy } = GridWildGrid.latLngToCell([38.9, -77]);
    const center = GridWildPatches.locationPatches.cellCenterPoint;
    const line = (name, offset) => ({
      ...GridWildPathModel.measure([center(ix - 7, iy + offset), center(ix + 7, iy + offset)]),
      name,
      pathType: "footway"
    });
    GridWildGrid.metadataRecordsForCells = async () => new Map();
    GridWildPaths.configure({ enabled: true, width: 3, interval: 10, ribbon: "personal" });
    const real = GridWildAtlasCoverage;
    const gate = new Promise((resolve) => {
      window.releaseCoverage = resolve;
    });
    window.GridWildAtlasCoverage = {
      ...real,
      read: async () => {
        const snapshot = await real.read();
        await gate;
        return snapshot;
      }
    };
    GridWildPaths.openPath(line("Earlier Path", 30));
    window.GridWildAtlasCoverage = real;
    GridWildPaths.openPath(line("Atlas Walk", 0));
  });
  const personal = page.locator("#gwPaths .gp-stat b").last();
  await personal.filter({ hasText: "≈" }).waitFor();
  const value = await personal.innerText();
  assert.match(value, /≈[1-9]\d?%/);
  await page.evaluate(() => window.releaseCoverage());
  await page.waitForFunction(() =>
    GridWildPaths.getRibbon()?.samples.some((s) => s.color === "#ffc95d")
  );
  assert.equal(await personal.innerText(), value);
  assert.equal(await page.locator("#gwPaths .gp-stat b").first().innerText(), "0%");
  await page.locator("#gwPaths [data-more]").click();
  const list = page.locator("#gwPaths [data-personal]");
  await list.locator("summary").click();
  assert.match(await list.innerText(), /1,?204/);
  assert.match(await list.innerText(), /square centers/);
  assert.equal(await list.locator("a").count(), 40);
  const first = await list.locator("a").first().getAttribute("href");
  assert.match(first, /^https:\/\/www\.inaturalist\.org\/observations\/\d+$/);
  if (process.env.ATLAS_SCREENSHOT)
    await page.screenshot({ path: process.env.ATLAS_SCREENSHOT.replace(/\.png$/, "-path.png") });
  await list.locator("button").last().click();
  assert.notEqual(await list.locator("a").first().getAttribute("href"), first);
  await page.evaluate(() => GridWildPaths.configure({ enabled: false }));
  console.log(
    "PASS estimated Path length, gold ribbon, stale response isolation and paged iNat links"
  );
}

async function checkMilestones(page) {
  const open = async () => {
    await page.evaluate(() => GridWildSheets.open("me"));
    await page.locator("#gwAchievementCodexBtn").click();
  };
  const dialog = page.locator("dialog.gw-ach-backdrop");
  const tab = (name) => dialog.locator('[data-tab="' + name + '"]');
  const card = (name) => dialog.locator('[data-track="' + name + '"]');
  const checkFit = async () =>
    assert.ok(
      await dialog.evaluate((node) =>
        [...node.querySelectorAll(".ach-body,.ach-layout,.ach-track,.ach-aside,nav")].every(
          (el) => el.scrollWidth <= el.clientWidth + 1
        )
      )
    );
  await page.evaluate(() => {
    localStorage.setItem(
      "gw_user_achievements_v1",
      JSON.stringify({ obs_total_500000: { unlocked: true } })
    );
  });
  await open();
  assert.equal(await card("obs_total").locator(".ach-number b").innerText(), "11,205");
  assert.equal(await card("genera_total").locator(".ach-number b").innerText(), "5");
  await checkFit();
  assert.equal(
    await page.evaluate(() => !!window.GridWildAchievements.getStore().obs_total_500000),
    false
  );
  await card("obs_total").locator("summary").click();
  await dialog.locator('[data-achievement-id="obs_total_1"] button').click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await page.locator(".ac-totals strong").first().innerText(), "1");
  assert.equal(
    await page.locator(".ac-find a").first().getAttribute("href"),
    "https://www.inaturalist.org/observations/50"
  );
  await page.keyboard.press("Escape");
  await open();
  await tab("calendar").click();
  assert.equal(
    await dialog.locator('[data-achievement-id="month_12"]').getAttribute("data-day"),
    "2016-12-31"
  );
  await tab("groups").click();
  // The lesson test just reidentified this archived bird as a lynx. Change
  // only its ID metadata twice while the Codex is open, keeping the count fixed.
  assert.equal(await card("bird_obs").locator(".ach-number b").innerText(), "0");
  await reidentifyArchivedFind(page, "Corvus", "Aves");
  assert.equal(await card("bird_obs").locator(".ach-number b").innerText(), "1");
  await reidentifyArchivedFind(page, "Lynx", "Mammalia");
  assert.equal(await card("bird_obs").locator(".ach-number b").innerText(), "0");
  await checkFit();
  await tab("verified").click();
  assert.equal(await dialog.locator(".ach-track").count(), 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await tab("overview").click();
  await checkFit();
  await card("grid_cells").locator("summary").click();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => GridWildSheets.closeAll());
  console.log(
    "PASS Codex history, archived milestone to Activity, player isolation and responsive layout"
  );
}

async function checkGallery(page) {
  await page.evaluate(() => {
    window.thumbnailRequests = [];
    const ensure = GridWildRecentINat.ensureObservationPhotos;
    GridWildRecentINat.ensureObservationPhotos = async ids => {
      window.thumbnailRequests.push(...ids);
    };
    window.restoreThumbnails = () => { GridWildRecentINat.ensureObservationPhotos = ensure; };
    GridWildSheets.open("me");
    document.getElementById("gwAllPriorObservationsBtn").click();
    window.thumbnailRequests.length = 0;
    const range = document.querySelector(".gw-observation-gallery-modal select");
    for (const index of [6, 7]) {
      range.selectedIndex = index;
      range.dispatchEvent(new window.Event("change"));
    }
  });
  const gallery = page.locator(".gw-observation-gallery-modal");
  const tiles = gallery.locator(".gw-observation-gallery-tile");
  await page.waitForFunction(() => window.thumbnailRequests.length > 0);
  const requested = await page.evaluate(() => window.thumbnailRequests);
  const visible = await tiles.evaluateAll(items => items.map(o => o.dataset.obsId));
  assert.equal(visible.length, 48);
  assert.ok(requested.length < visible.length && requested.every(id => visible.includes(id)));
  assert.ok(await gallery.evaluate(el => el.scrollWidth <= el.clientWidth));
  if (process.env.ATLAS_SCREENSHOT)
    await page.screenshot({ path: process.env.ATLAS_SCREENSHOT.replace(/\.png$/, "-gallery.png") });
  await tiles.first().tap();
  await page.locator("#gwObservationDetailsDoneBtn").tap();
  await gallery.locator("[data-next]").tap();
  await gallery.locator("#gwObservationGalleryFloatingCloseBtn").tap();
  await page.evaluate(() => {
    window.restoreThumbnails();
    GridWildSheets.closeAll();
  });
  console.log("PASS gallery skips previous pages and off-screen thumbnails, details and touch paging");
}

async function checkSurveyHistory(page) {
  const reports = await page.evaluate(async () => {
    const gridCells = [[38.9, -77], [38.90015, -77]].map(point => {
      const { ix, iy } = GridWildGrid.latLngToCell(point);
      return [ix, iy];
    });
    const survey = { name: "Atlas survey", geometries: { boundary: [{ gridCells }] } };
    const input = window.GridWildSurveyProgress.workerInput();
    const run = (job) => new Promise((resolve, reject) => {
      const worker = new window.Worker("js/gw-survey-coverage.js");
      worker.onerror = (error) => {
        worker.terminate();
        reject(Error(error.message));
      };
      worker.onmessage = ({ data }) => {
        worker.terminate();
        if (data.error) reject(Error(data.error));
        else resolve(data.result);
      };
      worker.postMessage(job);
    });
    const walk = { surveys: [survey], ids: ["1000"], start: Date.parse("2025-05-10T00:00:00Z") };
    const stale = { ...input, atlas: { ...input.atlas, revision: input.atlas.revision - 1 } };
    return {
      survey: await run({ ...input, survey, detail: false }),
      walk: await run({ ...input, walk }),
      partial: await run({ ...stale, walk })
    };
  });
  assert.deepEqual(reports.survey, {
    total: 2, observations: 1204, sampled: 1, missing: 2, archived: 1204
  });
  assert.deepEqual(reports.walk, { sampled: 1, added: 0 });
  assert.deepEqual(reports.partial, { sampled: 0, partial: true });
  console.log("PASS offline survey history, archived walk and stale revision fallback");
}

async function checkMap(page) {
  await page.evaluate(async (owner) => {
    // The newest 10k contain nothing in DC except one record at the second site.
    // Its old neighbor and the 1,204 earlier records now exist only in the archive.
    const recent = Array.from({ length: 10000 }, (_, i) => ({
      id: String(3000000 + i),
      lat: i ? 40 : 38.90015,
      lng: i ? -79 : -77,
      d: "2026-01-15",
      acc: 15,
      gen: "Pinus",
      icon: "Plantae"
    }));
    const earlier = { ...recent[0], id: "2000001", gen: "Corvus", icon: "Aves", d: "2020-06-01" };
    await GridWildObservationStore.updateAtlas(owner, {
      rows: [...recent, earlier],
      removed: [],
      guard() {},
      update: (prev, _, count) => ({
        meta: { ...prev, atlas_count: count },
        observations: recent
      })
    });
  }, owner);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => window.GridWildHerePanel && document.getElementById("gwHudViewSwitch")
  );
  const cells = await page.evaluate(async () => {
    await GridWildRecentINat.ready();
    window.map.setView([38.9, -77], 17, { animate: false });
    Object.assign(window.__gwState, {
      activeLens: "dominantlife",
      showFog: false,
      coarseHeatEnabled: false
    });
    Object.assign(window.__gwFilters, {
      iconicTaxa: [],
      seasonal: false,
      onlyMe: false,
      showHeat: true
    });
    document.getElementById("gwHudMeToggle").click();
    const me = window.GridWildMeOverlayFilter;
    const a = GridWildGrid.latLngToCell([38.9, -77]);
    const b = GridWildGrid.latLngToCell([38.90015, -77]);
    const cache = GridWildRecentINat.getCache();
    const inArea = await GridWildGrid.mergedGeneraRecordForBounds(
      GridWildGrid.normalizeCellBounds(a, b),
      { applyFilters: true }
    );
    const picked = await GridWildGrid.mergedGeneraRecordForCells([b, b], { applyFilters: true });
    const distant = [];
    GridWildGrid.visitCachedHeat(GridWildGrid.normalizeCellBounds(a, b), (ix, iy) =>
      distant.push([ix, iy])
    );
    return {
      me: me.isActive(),
      stats: me.stats(),
      active: cache.observations.length,
      a: GridWildGrid.metricsForCell(a.ix, a.iy),
      b: GridWildGrid.hereHeatMetrics(b.ix, b.iy),
      center: GridWildGrid.centerCell(),
      address: a,
      distant,
      area: inArea.__metrics,
      selected: picked.__metrics,
      names: picked.genera.map((r) => r.genus_name).sort()
    };
  });
  assert.equal(cells.me, true);
  assert.equal(cells.active, 10000);
  assert.equal(cells.stats.observations, 11205);
  assert.equal(cells.stats.partial, false);
  assert.equal(cells.a.count, 1204);
  assert.equal(cells.b.count, 2);
  assert.equal(cells.b.month_totals[5], 1);
  assert.equal(cells.b.month_totals[0], 1);
  assert.equal(cells.area.count, 1206);
  assert.equal(cells.area.nActiveSquares, 2);
  assert.equal(cells.selected.count, 2);
  assert.deepEqual(cells.names, ["Corvus", "Pinus"]);
  assert.equal(cells.distant.length, 2);
  const frame = async (mode, count) => {
    await page
      .waitForFunction(
        ([mode, count]) => {
          const r = window.getGridWildHeatDataStats().render.last;
          return (
            r?.status === "static-me-overlay" &&
            r.mode === mode &&
            r.fineItemCount === count &&
            r.painted > 0
          );
        },
        [mode, count]
      )
      .catch(async (error) => {
        console.error(
          "Missing personal heat",
          cells,
          await page.evaluate(() => window.getGridWildHeatDataStats().render.last)
        );
        throw error;
      });
  };
  await frame("fine", 2);
  assert.equal(
    await page.evaluate(() => document.getElementById("gwGridHeatCanvas").gwPublicFrame),
    false
  );
  await page.evaluate(() => {
    window.__gwFilters.iconicTaxa = ["Aves"];
    window.GridWildMeOverlayFilter.invalidate();
  });
  await frame("fine", 1);
  await page.evaluate(() => {
    window.__gwState.coarseHeatEnabled = true;
    window.GridWildMeOverlayFilter.invalidate();
  });
  await frame("coarse", 1);
  await page.evaluate(() => {
    window.__gwFilters.iconicTaxa = [];
    window.__gwState.coarseHeatEnabled = false;
    window.GridWildMeOverlayFilter.invalidate();
  });
  await frame("fine", 2);
  console.log(
    "PASS offline 2D analytical heat, fine and coarse, selected cells, bounded area, distant cells and group filtering"
  );
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await page
    .waitForFunction(() => {
      const world = window.GridWildHerePanel.getVistaScene()?.world;
      return (
        world?.privateHeat &&
        world.cells.some((cell) => cell.heat.heatVisible && cell.metrics?.count === 1204)
      );
    })
    .catch(async (error) => {
      console.error(
        "Missing 3D heat",
        await page.evaluate(() => {
          const panel = window.GridWildHerePanel;
          const world = panel.getVistaScene()?.world;
          return {
            immersed: panel.isImmersed(),
            center: world?.centerCell,
            active: world?.cells.filter((c) => c.metrics).slice(0, 2)
          };
        })
      );
      throw error;
    });
  const result = await page.evaluate(() => {
    const world = window.GridWildHerePanel.getVistaScene().world;
    const cold = world.cells.find((cell) => cell.metrics?.count === 1204);
    const style = GridWildGrid.metricsToFill(cold.metrics);
    document.getElementById("gwHudMeToggle").click();
    return {
      matching: style.fillColor === cold.heat.fillColor,
      personal: window.GridWildMeOverlayFilter.stats(),
      community: GridWildGrid.hereHeatMetrics(cold.ix, cold.iy)?.source
    };
  });
  assert.equal(result.matching, true);
  assert.equal(result.personal, null);
  assert.notEqual(result.community, "personal_atlas");
  await page.waitForFunction(
    () => window.GridWildHerePanel.getVistaScene()?.world?.privateHeat === false
  );
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await page.evaluate(() => GridWildSheets.open("me"));
  assert.match(await page.locator("#gwAtlasStatus").innerText(), /Layer Controls .*Me/);
  assert.equal(
    (await page.locator("#gwAllPriorObservationsBtn").textContent()).trim(),
    "Recent gallery"
  );
  await checkKnowledge(page);
  await page.evaluate(() => GridWildSheets.closeAll());
  await checkFieldGuide(page);
  await checkMilestones(page);
  await checkActivity(page);
  console.log(
    "PASS full-screen 3D reads the same archived cell and lens color and drops private heat when Me is off"
  );
}

async function checkLargeMigration(browser) {
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" })
  );
  await page.goto(origin);
  await page.evaluate(async (player) => {
    localStorage.setItem(
      "gw_recent_inat_obs_v2",
      JSON.stringify({ username: "pilot", player_id: player })
    );
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("gridwild-observations", 3);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore("observations", { keyPath: "id" });
        for (let i = 1; i <= 12001; i++)
          store.put({
            id: String(i),
            d: i === 1 ? "2016-09-01" : "2019-09-01",
            t: null,
            acc: 10,
            hp: true,
            lat: 38.9,
            lng: -77,
            gen: "Quercus",
            icon: "Plantae"
          });
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    window.GridWildAPI = { getPlayerId: () => player, getSessionToken: () => "test-only" };
    window.GridWildINatAuth = {
      getUser: () => ({ id: 31 }),
      getUsername: () => "pilot",
      requireUsername: () => "pilot"
    };
    window.GridWildGrid = { latLngToCell: () => ({ ix: 12, iy: 34 }) };
  }, player);
  for (const name of [
    "gw-pyrite-core",
    "gw-personal-atlas",
    "gw-observation-store",
    "gw-inat-recent"
  ])
    await page.addScriptTag({ path: path.join(root, "js", name + ".js") });
  const result = await page.evaluate(async (owner) => {
    await GridWildRecentINat.activateAtlas();
    const cache = GridWildRecentINat.getCache();
    const page = await GridWildObservationStore.readAtlas(owner, 0);
    // A failure after the page put must roll back both records and metadata.
    try {
      await GridWildObservationStore.updateAtlas(owner, {
        rows: [],
        removed: ["1"],
        guard() {
          throw Error("account changed");
        },
        update() {
          throw Error("unexpected write");
        }
      });
    } catch (err) {
      if (err.message !== "account changed") throw err;
    }
    const stored = await GridWildObservationStore.readAtlas(owner, 0);
    const findOld = (value) => {
      for (let i = 0; i < GridWildPersonalAtlas.size(value); i++) {
        const row = GridWildPersonalAtlas.readRow(value, i);
        if (row.id === "1") return row.d;
      }
    };
    return {
      count: cache.atlas_count,
      active: cache.observations.length,
      oldest: findOld(page),
      alsoActive: cache.observations.some((o) => o.id === "1"),
      preserved: findOld(stored),
      saved: GridWildPersonalAtlas.size(stored),
      after: cache.migration
    };
  }, owner);
  assert.deepEqual(result, {
    count: 12001,
    active: 10000,
    oldest: "2016-09-01",
    alsoActive: false,
    preserved: "2016-09-01",
    saved: 12001,
    after: null
  });
  console.log("PASS multi-batch migration, bounded recent list and rollback on account switch");
  await page.close();
}

async function check(browser) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block"
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(err.message);
    console.error(err.stack || err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "warning" && /atlas|observation/i.test(msg.text()))
      console.warn(msg.text().slice(0, 240));
  });
  let updates = [
    observation(9),
    observation(10, { obscured: true }),
    observation(11, { positional_accuracy: 21 })
  ];
  let deletions = [],
    fail = false,
    history = [observation(5), observation(4)],
    offline = false;
  let limited = false;
  let offlineReads = 0;
  const times = [];
  const syncCalls = [];
  await page.route("**/*", async (route) => {
    const target = new URL(route.request().url());
    const params = target.searchParams;
    const send = (json) => route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
    if (target.origin === "https://api.inaturalist.org") {
      if (offline) {
        offlineReads++;
        return route.abort();
      }
      if (route.request().method() === "OPTIONS")
        return route.fulfill({
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "authorization"
          }
        });
      if (
        target.pathname.endsWith("/deleted") ||
        params.has("updated_since") ||
        params.get("order_by") === "id"
      ) {
        times.push(Date.now());
        if (limited) {
          limited = false;
          return route.fulfill({
            status: 429,
            headers: {
              "access-control-allow-origin": "*",
              "access-control-expose-headers": "Retry-After",
              "Retry-After": "2"
            },
            body: "busy"
          });
        }
      }
      if (target.pathname.endsWith("/deleted")) return send({ results: deletions });
      if (target.pathname.endsWith("/observations") && params.has("updated_since")) {
        syncCalls.push(Object.fromEntries(params));
        if (fail === true || (fail && Number(params.get("id_above")) >= fail))
          return send({ error: "bad reply" });
        const rows = updates.filter((o) => o.id > Number(params.get("id_above")));
        return send({ results: rows.slice(0, 200), total_results: rows.length });
      }
      if (params.get("order_by") === "id" && params.get("order") === "desc") {
        const rows = history.filter(
          (o) => !params.has("id_below") || o.id < Number(params.get("id_below"))
        );
        return send({ results: rows, total_results: rows.length });
      }
      if (params.has("swlat")) return send({ results: [observation(1234)], total_results: 1 });
      if (target.pathname.includes("/users/"))
        return send({ results: [{ login: "pilot", id: 31 }] });
      return send({ results: [], total_results: 0 });
    }
    if (target.origin !== origin) return route.abort();
    if (target.pathname === "/prime")
      return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
    if (target.pathname === "/photo/square.jpg")
      return route.fulfill({ path: path.join(root, "assets/gridwild-icon.svg") });
    if (target.pathname.startsWith("/.netlify/functions/")) {
      if (offline) return route.abort();
      const fn = target.pathname.split("/").pop();
      if (fn === "inat-token")
        return send({
          connected: true,
          user: { login: "pilot", id: 31 },
          api_token: "fixture",
          expires_at: "2099-01-01T00:00:00Z"
        });
      if (fn === "get-bootstrap")
        return send({
          player: { id: player, username: "pilot" },
          state: {},
          player_inventory: [],
          quests: [],
          parties: [],
          messages: [],
          surveys: [],
          player_surveys: []
        });
      return send({});
    }
    if (target.pathname === "/connection-check.json")
      return offline ? route.abort() : send({ gridwild: true });
    const file = path.resolve(
      root,
      target.pathname === "/" ? "index.html" : target.pathname.slice(1)
    );
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto(origin + "/prime");
  if (process.argv.includes("--audit")) {
    offline = true;
    await require("./atlas-performance-browser")(page, origin, player);
    assert.equal(offlineReads, 0);
    assert.deepEqual(errors, []);
    return;
  }
  await page.evaluate(async (player) => {
    localStorage.setItem("gw_onboarded_v1", "1");
    localStorage.setItem("gwPlayerId", player);
    localStorage.setItem("gwAccount", JSON.stringify({ playerId: player, username: "pilot" }));
    localStorage.setItem(
      "gwAccountSession",
      JSON.stringify({ token: "fixture", expiresAt: "2099-01-01T00:00:00Z" })
    );
    localStorage.setItem(
      "gw_recent_inat_obs_v2",
      JSON.stringify({ username: "pilot", player_id: player })
    );
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("gridwild-observations", 3);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore("observations", { keyPath: "id" });
        store.put({
          id: "3",
          d: "2018-09-01",
          t: null,
          acc: 12,
          hp: true,
          lat: 38.9,
          lng: -77,
          gen: "Quercus",
          icon: "Plantae"
        });
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
  }, player);
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const ids = () =>
    page.evaluate(() =>
      GridWildRecentINat.getRecentObservations()
        .map((o) => o.id)
        .sort()
    );
  const checkpoint = () => page.evaluate(() => GridWildRecentINat.getCache().synced_at);
  const sync = () =>
    page.evaluate(async () => {
      await GridWildINatSync.sync();
    });
  await page
    .waitForFunction(() => window.GridWildRecentINat?.getCache().synced_at)
    .catch(async (error) => {
      console.error(
        "Sync did not start",
        syncCalls,
        await page.evaluate(() => ({
          connection: window.GridWildConnectivity?.getState(),
          profile: window.GridWildINatAuth?.getUser(),
          state: window.GridWildINatSync?.state(),
          cache: window.GridWildRecentINat?.getCache()
        }))
      );
      await sync();
      throw error;
    });
  assert.deepEqual(await ids(), ["3", "9"]);
  assert.equal(syncCalls.length, 1);
  assert.equal(syncCalls[0].user_id, "31");
  assert.equal(syncCalls[0].order_by, "id");
  assert.equal(syncCalls[0].order, "asc");
  console.log(
    "PASS automatic sync preserves prior history and rejects imprecise/obscured sightings"
  );
  await page.evaluate(() => GridWildSheets.open("me"));
  const now = page.locator("#gwRefreshRecentINatBtn");
  await now.scrollIntoViewIfNeeded();
  assert.equal((await now.innerText()).toLowerCase().trim(), "sync now");
  await page.locator("#gwGetMoreRecentINatBtn").click();
  await page.waitForFunction(() => GridWildRecentINat.getCache().atlas_count === 4);
  updates = [observation(9, { taxon: { id: 180, name: "Salix alba" } }), observation(12)];
  limited = true;
  const retryStart = times.length;
  await now.click();
  await page.locator("#gwAtlasStatus").filter({ hasText: "requested a pause" }).waitFor();
  const bar = page.locator("#gwRecentINatProgress [role=progressbar]");
  assert.ok(await bar.isVisible());
  assert.ok(await now.isDisabled());
  if (process.env.ATLAS_SCREENSHOT) await page.screenshot({ path: process.env.ATLAS_SCREENSHOT });
  await page.evaluate(() => GridWildSheets.closeAll());
  await page.waitForFunction(() => GridWildRecentINat.getCache().atlas_count === 5);
  assert.ok(times[retryStart + 1] - times[retryStart] >= 1950);
  assert.ok(
    times.slice(1).every((t, i) => t - times[i] >= 1150),
    JSON.stringify(times)
  );
  await page.evaluate(() => GridWildSheets.open("me"));
  assert.ok(!(await bar.isVisible()));
  console.log("PASS 429 pause, paced retries and sync progress while using the HUD");
  assert.deepEqual(await ids(), ["12", "3", "4", "5", "9"]);
  assert.equal(await page.locator("#gwRecentINatList .gw-recent-inat-link").count(), 3);
  assert.match(await page.locator("#gwAtlasStatus").innerText(), /5 saved/);
  const stored = await page.evaluate(async (owner) => {
    const page = await GridWildObservationStore.readAtlas(owner, 0);
    return {
      rows: Array.from({ length: GridWildPersonalAtlas.size(page) }, (_, i) =>
        GridWildPersonalAtlas.readRow(page, i)
      ),
      cell: GridWildGrid.latLngToCell([38.9, -77]),
      taxa: page.taxa
    };
  }, owner);
  assert.ok(!JSON.stringify(stored.taxa).includes("photo/"));
  const edited = stored.rows.find((o) => o.id === "9");
  assert.equal(edited.gen, "Salix");
  assert.equal(edited.hp, true);
  assert.equal(edited.ix, stored.cell.ix);
  assert.equal(edited.iy, stored.cell.iy);
  assert.equal(edited.t, "2025-05-10T01:00:10.000Z");
  assert.equal(edited.d, "2025-05-09");
  console.log("PASS Me controls, history backfill, changed ID and compact rows");
  updates = [
    observation(5, { taxon_geoprivacy: "obscured" }),
    observation(12, { coordinates_obscured: true })
  ];
  deletions = [4];
  await sync();
  assert.deepEqual(await ids(), ["3", "9"]);
  const previous = await checkpoint();
  fail = true;
  await assert.rejects(sync(), /read iNaturalist/);
  assert.equal(await checkpoint(), previous);
  assert.deepEqual(await ids(), ["3", "9"]);
  fail = false;
  updates = Array.from({ length: 201 }, (_, i) => observation(i + 50));
  updates[0] = observation(50, {
    observed_on: "2016-12-31",
    time_observed_at: "2017-01-01T01:20:00Z"
  });
  deletions = [];
  const calls = syncCalls.length;
  await page.evaluate(() =>
    Promise.all([GridWildINatSync.sync(), GridWildINatSync.sync()]).then(() => true)
  );
  assert.equal(syncCalls.length, calls + 2);
  assert.equal(syncCalls.at(-1).id_above, "249");
  assert.equal((await ids()).length, 203);
  console.log("PASS privacy, deletion, retry, two-page ID cursor and concurrent requests");
  await page.evaluate(() =>
    GridWildPyriteLake.seedFromBounds({ south: 38, west: -78, east: -76, north: 39 })
  );
  assert.equal(await page.evaluate(() => GridWildPyriteLake.getState().summary.observations), 1);
  await page.evaluate(() => GridWildPyriteLake.clear());
  assert.equal((await ids()).length, 203);
  console.log("PASS public Pyrite is independent of the personal archive");
  const prior = await checkpoint();
  updates = Array.from({ length: 1001 }, (_, i) => observation(1000 + i));
  fail = 1999;
  await assert.rejects(sync(), /read iNaturalist/);
  assert.equal(await checkpoint(), prior);
  assert.equal(await page.evaluate(() => GridWildRecentINat.getCache().continuation.after), 1999);
  fail = false;
  await sync();
  assert.equal(syncCalls.at(-1).id_above, "1999");
  assert.equal((await ids()).length, 1204);
  console.log("PASS interrupted import restarts from the last committed ID");
  await checkGallery(page);
  const count = syncCalls.length;
  offline = true;
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { value: false }));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => GridWildRecentINat.ready().then(() => true));
  assert.equal((await ids()).length, 1204);
  assert.equal(syncCalls.length, count);
  await checkMap(page);
  await checkCoverage(page);
  await checkSurveyHistory(page);
  assert.equal(syncCalls.length, count);
  assert.equal(offlineReads, 0);
  const hasList = () =>
    page.evaluate(() =>
      window.GridWildPlaylists.loadAll().some((list) => list.source?.type === "atlas")
    );
  assert.ok(await hasList());
  await page.evaluate(() => window.GridWildObservationActivity.open());
  await page.locator("dialog.gw-activity .ac-totals").waitFor();
  await page.evaluate(() => {
    window.GridWildAPI.getPlayerId = () => "different";
    window.dispatchEvent(new window.CustomEvent("gwAccountChanged"));
  });
  await page.locator("dialog.gw-activity").waitFor({ state: "detached" });
  assert.equal(await hasList(), false);
  assert.deepEqual(await ids(), []);
  assert.equal(await page.evaluate(async () => (await GridWildAtlasHistory.read()).seen.size), 0);
  console.log("PASS offline reload and player isolation");
  if (process.argv.includes("--bench")) await bench(page);
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"
  });
  try {
    if (!process.argv.includes("--audit")) await checkLargeMigration(browser);
    await check(browser);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
