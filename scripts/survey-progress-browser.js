/* global window,document,Event */
const assert = require("node:assert/strict");

module.exports = async function checkProgress(page) {
  await page.evaluate(async () => {
    const grid = window.GridWildGrid;
    const { ix, iy } = grid.latLngToCell(window.map.getCenter());
    const point = (x, y = 0) => {
      const { sw, ne } = grid.cellBounds(ix + x, iy + y);
      return { lng: (sw.lng + ne.lng) / 2, lat: (sw.lat + ne.lat) / 2 };
    };
    const coords = (x, y) => Object.values(point(x, y));
    const make = (id, name, cells) => ({
      id,
      name,
      publicMode: "public",
      targetTaxon: "Lepidoptera",
      timeRange: "custom",
      startDate: "2025-01-01",
      endDate: "2025-12-31",
      geometries: {
        boundary: [{ gridCells: cells.map(([x, y]) => [ix + x, iy + y]) }],
        paths: [[point(0), point(1)]],
        labels: { paths: ["Meadow trail"] },
        assets: [{ ...point(1), name: "Oak stand" }]
      }
    });
    const state = window.__gwState;
    state.surveys = [
      make("a", "Meadow butterflies", [
        [0, 0],
        [1, 0],
        [2, 0],
        [1, 1],
        [2, 1],
        [3, 1]
      ]),
      make("b", "Orchard", [[1, 0]])
    ];
    state.playerSurveys = state.surveys.map(({ id }) => ({
      survey_id: id,
      joined: true,
      visible: true
    }));
    state.showSurveyView = true;
    const toggle = document.getElementById("toggleSurveyView");
    if (toggle) toggle.checked = true;
    window.GridWildSurveyLayer.render();
    await window.GridWildRecentINat.ready();
    // The simulator boots a guest. A linked iNat history also requires a
    // signed-in GridWild player to select that player's local atlas.
    window.GridWildAPI.getSessionToken = () => "survey-test-session";
    const auth = window.GridWildINatAuth;
    auth.getUser = () => ({ id: 31, login: "walker" });
    auth.getUsername = () => "walker";
    const local = window.GridWildQuestObservations.getObservations;
    window.GridWildQuestObservations.getObservations = (options) => [
      ...local(options),
      {
        id: 111,
        ...point(0),
        hasPhoto: true,
        accuracy: 20,
        surveyOrder: "Lepidoptera",
        observed_on: "2025-03-02"
      }
    ];
    window.calls = [];
    auth.apiFetch = async (url) => {
      const params = new URL(url).searchParams;
      window.calls.push(Object.fromEntries(params));
      const raw = {
        user: { id: 31 },
        positional_accuracy: 20,
        observed_on: "2025-09-14",
        photos: [{ url: "https://example.invalid/square.jpg" }],
        taxon: { iconic_taxon_name: "Insecta", ancestor_ids: [47157] },
        geojson: { coordinates: coords(1) }
      };
      const rows = Array.from({ length: 121 }, (_, i) => ({ ...raw, id: 501 + i }));
      rows.push(
        { ...raw, id: 21, geojson: { coordinates: coords(2) }, user: { id: 99 } },
        { ...raw, id: 22, geojson: { coordinates: coords(2) }, obscured: true },
        { ...raw, id: 23, geojson: { coordinates: coords(2) }, photos: [] },
        { ...raw, id: 24, private_geojson: { coordinates: coords(3, 1) }, obscured: true }
      );
      const start = (Number(params.get("page")) - 1) * 100;
      return {
        ok: true,
        json: async () => ({ total_results: rows.length, results: rows.slice(start, start + 100) })
      };
    };
    window.GridWildQuests.openSurveyExplorer();
  });
  const card = page.locator("[data-survey-progress]");
  const summary = page.locator('.gwSurveyExplorerRow [data-survey-summary="a"]');
  await summary.filter({ hasText: "1 of 6 squares" }).waitFor();
  await summary.tap();
  await card.locator("canvas").waitFor();
  assert.equal(await page.locator(".gw-survey-sampled").count(), 0);
  assert.deepEqual(await page.evaluate(() => window.calls), []);
  await card.locator("[data-check-history]").tap();
  await card.locator("[role=status]").filter({ hasText: "Checked 125 records" }).waitFor();
  assert.match(await card.innerText(), /3 of 6 squares · 123 matching observations/);
  const { calls, stored } = await page.evaluate(() => ({
    calls: window.calls,
    stored: window.GridWildRecentINat.getRecentObservations()
  }));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].user_id, "31");
  assert.equal(calls[0].d1, "2025-01-01");
  assert.equal(calls[0].d2, "2025-12-31");
  assert.ok(Number(calls[0].nelat) > Number(calls[0].swlat));
  assert.equal(stored.length, 122);
  assert.ok(
    stored.some((obs) => !obs.photo_url && obs.hasPhoto && obs.surveyOrder === "Lepidoptera")
  );
  // Simulate the same user's next download. Two more matches were saved
  // outside Recent. The private coordinate from the last check is not stored.
  await page.evaluate(async () => {
    const cache = window.GridWildRecentINat.getCache();
    const { ix, iy } = window.GridWildGrid.latLngToCell(window.map.getCenter());
    window.reviseSurveyHistory = async (order) => {
      const rows = [1, 2].map((x) => {
        const { sw, ne } = window.GridWildGrid.cellBounds(ix + x, iy + 1);
        return {
          id: String(70 + x), acc: 20, hp: true, d: "2025-01-01",
          icon: "Insecta", ord: order, lat: (sw.lat + ne.lat) / 2, lng: (sw.lng + ne.lng) / 2
        };
      });
      const result = await window.GridWildObservationStore.updateAtlas(
        [cache.player_id, cache.inat_id], {
          rows, removed: [], guard() {},
          update: (prev, _, count) => ({ meta: { ...prev, atlas_count: count } })
        }
      );
      Object.assign(cache, result.meta);
      window.dispatchEvent(new Event("gwRecentINatUpdated"));
    };
    await window.reviseSurveyHistory("Lepidoptera");
  });
  await card.filter({ hasText: "Includes 2 older Atlas observations" }).waitFor();
  assert.match(await card.innerText(), /4 of 6 squares · 124 matching observations/);
  assert.deepEqual(await page.evaluate(() => window.calls), calls);
  await page.evaluate(() => window.reviseSurveyHistory("Diptera"));
  await card.filter({ hasText: "2 of 6 squares" }).waitFor();
  assert.doesNotMatch(await card.innerText(), /older Atlas observations/);
  await page.evaluate(() => window.reviseSurveyHistory("Lepidoptera"));
  await card.filter({ hasText: "Includes 2 older Atlas observations" }).waitFor();
  // A different revision must not mix old and new snapshots. Retry must
  // restore the full local result without running another iNaturalist check.
  await page.evaluate(() => {
    window.GridWildRecentINat.getCache().atlas_revision--;
    window.dispatchEvent(new Event("gwRecentINatUpdated"));
  });
  await card.filter({ hasText: "Partial history" }).waitFor();
  assert.match(await card.innerText(), /2 of 6 squares/);
  await page.evaluate(() => { window.GridWildRecentINat.getCache().atlas_revision++; });
  await card.locator("[data-retry-atlas]").tap();
  await card.filter({ hasText: "4 of 6 squares" }).waitFor();
  assert.equal(await card.locator("[data-retry-atlas]").count(), 0);
  assert.deepEqual(await page.evaluate(() => window.calls), calls);
  await card.getByText("Paths · 1").tap();
  await card.getByText("Meadow trail").waitFor();
  await card.getByText("Stations · 1 of 1 sampled").tap();
  await card.getByText("Oak stand").waitFor();
  assert.ok(
    await page
      .locator(".gw-survey-info .gw-quest-modal")
      .evaluate((el) => el.scrollWidth <= el.clientWidth)
  );
  if (process.env.GW_PROGRESS_SCREENSHOT)
    await page.screenshot({ path: process.env.GW_PROGRESS_SCREENSHOT });
  await card.locator("[data-highlight]").tap();
  await page.locator(".gw-survey-sampled canvas").first().waitFor({ state: "attached" });
  assert.equal(await page.evaluate(() =>
    window.GridWildSurveyProgress.inView({ minIx: -4e6, maxIx: 4e6, minIy: -4e6, maxIy: 4e6 })
      .length), 4);
  await page.tap("#gwSurveyInfoClose");
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await page.waitForSelector('#gwHereImmersiveViewport [data-layer="survey-coverage"]', {
    state: "attached"
  });
  await page.evaluate(() => window.GridWildQuests.openSurveyInfo("b"));
  await card.locator("[data-highlight]").tap();
  const count = () =>
    page.evaluate(
      () =>
        window.GridWildSurveyProgress.inView({ minIx: -4e6, maxIx: 4e6, minIy: -4e6, maxIy: 4e6 })
          .length
    );
  assert.equal(await count(), 1);
  await page.evaluate(() => {
    window.__gwState.playerSurveys[1].visible = false;
    window.dispatchEvent(new Event("gwSurveyStateChanged"));
  });
  assert.equal(await count(), 0);
  assert.ok(await card.locator("[data-highlight]").isDisabled());
  await page.waitForSelector('[data-layer="survey-coverage"]', { state: "detached" });
  await page.evaluate(() => {
    window.GridWildINatAuth.getUser = () => null;
    window.GridWildINatAuth.getUsername = () => "";
    window.dispatchEvent(new Event("gwINatDisconnected"));
  });
  assert.match(await card.innerText(), /Link iNaturalist/);
  console.log(
    "Personal surveys, history paging, Atlas corrections and retry, privacy, 2D and 3D highlights passed."
  );
};
