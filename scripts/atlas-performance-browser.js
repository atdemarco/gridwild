/* global window,localStorage,navigator,performance */
// Offline performance probes use the same isolated Chrome profile and request
// interception as the Atlas tests. Timings are diagnostics, not pass criteria.
const assert = require("node:assert/strict");

module.exports = async function audit(page, origin, player) {
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { value: false }));
  await page.evaluate((player) => {
    localStorage.setItem("gw_onboarded_v1", "1");
    localStorage.setItem("gwPlayerId", player);
    localStorage.setItem("gwAccount", JSON.stringify({ playerId: player, username: "pilot" }));
    localStorage.setItem(
      "gwAccountSession",
      JSON.stringify({ token: "fixture", expiresAt: "2099-01-01T00:00:00Z" })
    );
  }, player);
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.GridWildGrid && window.GridWildObservationStore);
  const sizes = [5000, 50000, 250000];
  let prior = 0,
    workers = 0;
  page.on("worker", (task) => {
    if (task.url().endsWith("/js/gw-atlas-activity.js")) workers++;
  });
  for (const size of sizes) {
    await page.evaluate(
      async ({ player, prior, size }) => {
        const store = window.GridWildObservationStore;
        const owner = [player, 31];
        const meta = { username: "pilot", player_id: player, inat_id: 31 };
        const current = (await store.readAtlas(owner, "recent")) || [];
        // Use multiple ID pages, out-of-date-order finds and a populated
        // Recent list, without fetching photos or making external requests.
        for (let start = prior; start < size; start += 5000) {
          const rows = Array.from({ length: 5000 }, (_, i) => {
            const n = start + i;
            const date = new Date(Date.UTC(2015, 0, 1 + ((n * 67) % 3653), n % 24, n % 60));
            const gen = "Genus" + String.fromCharCode(65 + (n % 26), 65 + ((n >> 5) % 26));
            return {
              id: String(1000001 + n * 991),
              lat: 38 + (n % 1709) / 10000,
              lng: -77 - (n % 607) / 4000,
              d: date.toISOString().slice(0, 10),
              t: date.toISOString(),
              acc: 12,
              hp: true,
              gen,
              sci: gen + " alba",
              icon: "Plantae",
              r: "species",
              q: n % 3 ? "research" : "needs_id"
            };
          });
          current.push(...rows);
          current.sort((a, b) => b.t.localeCompare(a.t) || Number(b.id) - Number(a.id));
          current.length = Math.min(current.length, 10000);
          await store.updateAtlas(owner, {
            rows,
            removed: [],
            guard() {},
            update: (prev, recent, count) => ({
              meta: { ...meta, atlas_count: count },
              observations: start + rows.length === size ? current : undefined
            })
          });
        }
        localStorage.setItem("gw_recent_inat_obs_v2", JSON.stringify(await store.readAtlas(owner)));
      },
      { player, prior, size }
    );
    prior = size;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.GridWildMeOverlayFilter && window.map?.setView);
    const baseline = workers;
    const result = await page.evaluate(async (size) => {
      const w = window,
        recent = w.GridWildRecentINat,
        me = w.GridWildMeOverlayFilter;
      const cache = await recent.ready();
      if (cache.atlas_count !== size || cache.observations.length !== Math.min(size, 10000))
        throw Error("Incomplete offline account fixture");
      w.map.setView([38.09, -77.08], 18, { animate: false });
      const wait = (ms) => new Promise((resolve) => w.setTimeout(resolve, ms));
      await wait(350);
      const stats = {},
        tasks = [];
      const observer = new w.PerformanceObserver((list) => tasks.push(...list.getEntries()));
      observer.observe({ type: "longtask" });
      const now = () => performance.now();
      const measure = async (key, fn) => {
        await new Promise((resolve) => w.requestAnimationFrame(resolve));
        const start = now();
        const result = await fn();
        const stop = now();
        await wait(65);
        const work = tasks.filter((t) => t.startTime + t.duration > start && t.startTime < stop);
        stats[key] = {
          ms: Math.round(stop - start),
          maxTask: Math.max(0, ...work.map((t) => t.duration))
        };
        return result;
      };
      let scans = 0;
      const store = w.GridWildObservationStore;
      const visit = store.visitAtlasPages;
      store.visitAtlasPages = (...args) => {
        scans++;
        return visit(...args);
      };
      const history = await measure("history", () => w.GridWildAtlasHistory.read());
      if (history.monthTotals.reduce((sum, n) => sum + n, 0) !== size) throw Error("History count");
      w.__gwFilters.onlyMe = true;
      await measure("map", () => me.ready());
      if (me.stats()?.observations !== size) throw Error("Me count");
      const grid = w.GridWildGrid,
        m = grid.gridSizeM;
      const times = [];
      for (let i = 0; i < 60; i++) {
        const n = (i * 2879) % size;
        const { ix, iy } = grid.latLngToCell([38 + (n % 1709) / 10000, -77 - (n % 607) / 4000]);
        const start = now();
        const rows = me.entriesInMeterBounds(
          (ix - 50) * m,
          (ix + 51) * m,
          (iy - 50) * m,
          (iy + 51) * m
        );
        if (!rows.length) throw Error("Missing heat in occupied viewport");
        times.push(now() - start);
        if (i % 5 === 4) await wait(0);
      }
      times.sort((a, b) => a - b);
      stats.pan = { p50: +times[29].toFixed(1), p95: +times[56].toFixed(1) };
      const activity = await measure("timeline", () => w.GridWildAtlasActivity.read());
      if (activity?.count !== size) throw Error("Activity count");
      await measure("all", () => {
        if (activity.select().rows.length !== size) throw Error("Activity selection");
      });
      const filters = [];
      for (let i = 0; i < 12; i++) {
        const start = now();
        const rows = activity.select({ month: i + 1 }).rows;
        filters.push(now() - start);
        if (!rows.length) throw Error("Missing month");
        await wait(0);
      }
      stats.month = {
        p50: +filters.sort((a, b) => a - b)[5].toFixed(1),
        max: +filters[11].toFixed(1)
      };
      const codex = await measure("codex", () => w.GridWildAtlasMilestones.read());
      if (codex.totals.obs_total !== size) throw Error("Codex count");
      const before = scans;
      const reuse = await measure("repeat", async () => {
        await me.ready();
        return (
          history === (await w.GridWildAtlasHistory.read()) &&
          codex === (await w.GridWildAtlasMilestones.read())
        );
      });
      w.GridWildSheets.open("me");
      await wait(250);
      const total = cache.observations.length;
      const expanded = recent.getRecentObservations;
      let expansions = 0;
      recent.getRecentObservations = () => {
        expansions++;
        return expanded();
      };
      await measure("gallery", () =>
        w.document.getElementById("gwAllPriorObservationsBtn").click()
      );
      const root = w.document.querySelector(".gw-observation-gallery-modal");
      const tiles = () => root.querySelectorAll(".gw-observation-gallery-tile");
      if (tiles().length !== 48 || root.scrollWidth > root.clientWidth)
        throw Error("Unexpected initial gallery layout");
      root.querySelector("[data-next]").click();
      if (tiles()[0].dataset.obsId !== cache.observations[48].id) throw Error("Next page");
      const select = root.querySelector("select");
      select.selectedIndex = select.options.length - 1;
      select.dispatchEvent(new w.Event("change"));
      const last = tiles()[tiles().length - 1];
      if (
        last.dataset.obsId !== cache.observations[total - 1].id ||
        !root.querySelector("[data-next]").disabled
      )
        throw Error("Missing final observation");
      last.click();
      w.document.getElementById("gwObservationDetailsDoneBtn").click();
      root.querySelector("[data-prev]").click();
      if (tiles().length !== 48 || expansions) throw Error("Unbounded gallery expansion");
      root.querySelector("#gwObservationGalleryCloseBtn").click();
      recent.getRecentObservations = expanded;
      w.GridWildSheets.closeAll();
      observer.disconnect();
      store.visitAtlasPages = visit;
      return { size, stats, scans, extraScans: scans - before, reuse, heat: me.stats() };
    }, size);
    result.timelineWorkers = workers - baseline;
    console.log(JSON.stringify(result));
    assert.ok(result.reuse && result.extraScans === 0);
    assert.ok(result.heat.cachedCells <= 4096 && result.heat.cachedTiles <= 64);
    if (size <= 10000) assert.equal(result.scans, 0);
    else assert.equal(result.timelineWorkers, 2);
  }
};
