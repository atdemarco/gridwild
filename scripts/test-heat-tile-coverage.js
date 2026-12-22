const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const code = fs.readFileSync(path.join(__dirname, "../js/initgrid.js"), "utf8");
function fixture(view) {
  const context = {
    PMTILES_HEAT_TILE_PAD_RATIO: 0.25,
    map: {
      getBounds: () => ({
        pad: () => ({
          getWest: () => view[0],
          getSouth: () => view[1],
          getEast: () => view[2],
          getNorth: () => view[3]
        })
      })
    }
  };
  vm.createContext(context);
  vm.runInContext(
    code.slice(
      code.indexOf("function clampPMTilesTile("),
      code.indexOf("function clampPMTilesHeatZoom(")
    ) +
      code.slice(
        code.indexOf("function getPMTilesHeatTileRange("),
        code.indexOf("function pmtilesHeatMetricsFromProperties(")
      ),
    context
  );
  return (bounds, z = 11) => context.getPMTilesHeatTileRange(z, bounds ? { bounds } : null);
}
test("neighboring national archives do not each request the entire viewport", () => {
  const range = fixture([-77.4, 38.5, -76.8, 39.3]);
  const full = range();
  const pieces = [
    [-77.4, 38.5, -77.2, 38.9],
    [-77.2, 38.5, -77, 38.9],
    [-77, 38.5, -76.8, 38.9],
    [-77.4, 38.9, -77.2, 39.3],
    [-77.2, 38.9, -77, 39.3],
    [-77, 38.9, -76.8, 39.3]
  ].map((b) => range(b));
  assert(pieces.reduce((n, r) => n + r.tileCount, 0) < 6 * full.tileCount);
  const covered = new Set();
  for (const r of pieces)
    for (let x = r.startX; x <= r.endX; x++)
      for (let y = r.startY; y <= r.endY; y++) covered.add(`${x},${y}`);
  assert.equal(covered.size, full.tileCount, "clipping preserves every viewport tile");
});
test("archive outside the padded view requests no tiles", () => {
  const r = fixture([-77.4, 38.5, -76.8, 39.3])([-80, 35, -79, 36]);
  assert.equal(r.tileCount, 0);
  assert(r.endX < r.startX && r.endY < r.startY);
});
test("archive without valid coverage retains the existing viewport fallback", () => {
  const range = fixture([-77.4, 38.5, -76.8, 39.3]);
  assert.deepEqual(range({ west: "invalid" }), range());
});
test("a cell-sized sparse archive and exact tile boundaries remain inclusive", () => {
  const range = fixture([-0.2, -0.2, 0.2, 0.2]);
  assert.equal(range([0, 0, 0, 0], 19).tileCount, 1);
  const r = range({ west: -0.0001, south: -0.0001, east: 0.0001, north: 0.0001 }, 19);
  assert.equal(r.tileCount, 4);
});

test("unrelated grid scales cannot exhaust the selected scale's feature budget", () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(
    code.slice(
      code.indexOf("function coarsePMTilesFeaturesForBin("),
      code.indexOf("function renderCoarsePMTilesHeatCanvas(")
    ),
    context
  );
  const selected = { bin_size: 64, count: 1 };
  const tile = { features: [...Array.from({ length: 65001 }, () => ({ bin_size: 4 })), selected] };
  const rows = context.coarsePMTilesFeaturesForBin(tile, 64);
  assert.equal(rows.length, 1);
  assert.equal(rows[0], selected);
  assert.equal(context.coarsePMTilesFeaturesForBin(tile, "64"), rows, "reuse indexed scale");
  assert.equal(context.coarsePMTilesFeaturesForBin(tile, 32).length, 0);
});

test("only unfiltered wide life and season views prefer the overview archive", () => {
  const state = { activeLens: "dominantlife" };
  const context = {
    window: { __gwState: state, GridWildCoarsePMTiles: { levelForBin() {} } },
    getHeatMapZoomMultiplier: () => 2 ** (13.25 - 17),
    getAutoCoarseHeatBinSize: () => 8
  };
  vm.createContext(context);
  vm.runInContext(
    code.slice(code.indexOf("function canUseCoarsePMTilesHeat("), code.indexOf("function getPrecomputedCoarseView(")) +
    code.slice(code.indexOf("function preferOverviewLifeHeat("), code.indexOf("function renderGridHeatCanvas(")),
    context
  );
  for (const lens of ["dominantlife", "seasonalpulse"]) {
    state.activeLens = lens;
    assert.equal(context.preferOverviewLifeHeat(), true);
    for (const key of ["GridWildMeOverlayFilter", "GridWildIconicOverlayFilter", "GridWildSeasonalityFilter"]) {
      context.window[key] = { isActive: () => true };
      assert.equal(context.preferOverviewLifeHeat(), false, key);
      delete context.window[key];
    }
  }
  state.coarsePMTilesHeatEnabled = false;
  assert.equal(context.preferOverviewLifeHeat(), false);
  state.coarsePMTilesHeatEnabled = true;
  state.activeLens = "breadth";
  assert.equal(context.preferOverviewLifeHeat(), false);
  state.activeLens = "dominantlife";
  context.getHeatMapZoomMultiplier = () => 0.25;
  assert.equal(context.preferOverviewLifeHeat(), false);
});

test("heat drawing skips detail lists while preserving group and month metrics", () => {
  const context = { parseGridDateMs: () => 0 };
  vm.createContext(context);
  vm.runInContext(
    code.slice(code.indexOf("function parseGridWildJsonProp("), code.indexOf("function getCoarsePMTilesTransportZoom(")),
    context
  );
  const props = {
    ix: -16, iy: 32, bin_size: 16, count: 8, species: 5, observers: 3,
    dominant_iconic: "Plantae", iconic_n: 2, peak_month: 3, seasonal_strength: 0.75,
    iconic_counts_json: '{"Plantae":5,"Aves":3}', month_totals_json: "[1,1,6]",
    top_taxa_json: '[{"n":"Quercus"}]', top_observers_json: '[{"id":23}]'
  };
  const read = (heatOnly) => context.precomputedCoarseMetrics(
    context.coarsePMTilesCellFromProperties(props, 16, heatOnly)
  );
  const full = read(false);
  assert.equal(full.top_taxa[0].served_display_name, "Quercus");
  assert.equal(full.top_observers[0].observer_id, 23);
  for (const key of ["top_taxa", "top_observers", "served_rank_counts", "policy_action_counts", "playable_group_counts"]) {
    delete full[key];
    Object.defineProperty(props, key + "_json", { get() { throw Error(key); } });
  }
  assert.deepEqual(read(true), full);
});

// Exercise the live redraw scheduler with a controllable clock and frame queue.
function heatScheduler(painted = 10) {
  const frames = [];
  const timers = new Map();
  const motion = { active: false, tilesChanged: false };
  const context = {
    gridHeatRaf: null,
    gridHeatTileBatchTimer: null,
    gridHeatLoadingRetryTimer: null,
    gridHeatPendingRenderOptions: null,
    gridHeatLastRenderState: { painted },
    gridHeatMotionState: motion,
    gridHeatCanvasCoversCurrentViewport: () => true,
    clearTimeout: (key) => timers.delete(key),
    window: {
      setTimeout(fn, delay) {
        timers.set(fn, delay);
        return fn;
      },
      GridWildMapMotionQueue: {
        requestFrame: (key, draw) => {
          assert.equal(key, "grid-heat");
          frames.push(draw);
        }
      }
    },
    renderGridHeatCanvas() {
      context.gridHeatRaf = null;
    }
  };
  vm.createContext(context);
  vm.runInContext(
    code.slice(
      code.indexOf("const GRID_HEAT_TILE_BATCH_MS"),
      code.indexOf("const GRID_HEAT_STALE_FRAME_MAX_MS")
    ) +
      code.slice(
      code.indexOf("function needsGridHeatLoadingRetry("),
        code.indexOf("window.setShimmerVisible =")
      ) +
      code.slice(
        code.indexOf("function endGridHeatMotion("),
        code.indexOf("function drawFineHeatItem(")
      ),
    context
  );
  return { context, timers, frames, motion, arrive: context.scheduleHeatTileRedraw };
}

test("pending requests don't repaint identical heat on a retry timer", () => {
  const { needsGridHeatLoadingRetry: retry } = heatScheduler().context;
  const pending = { status: "pending", pendingTiles: 6, requestedMissingTiles: 6 };
  assert.equal(retry(pending), false);
  assert.equal(retry({ ...pending, deferredTiles: 2 }), true);
  assert.equal(retry({ status: "pending", pendingSources: 1 }), true);
  assert.equal(retry({ status: "empty" }), false);
});

test("intermediate heat tiles share a fixed deadline even with a slow last tile", () => {
  const { arrive, frames, timers } = heatScheduler();
  arrive(4, {}, true);
  const [timer] = timers.keys();
  arrive(3, {}, true);
  arrive(2, {}, false);
  assert.equal(frames.length, 0);
  assert.equal(timers.size, 1);
  assert.equal(timers.get(timer), 100);
  timers.delete(timer);
  timer();
  assert.equal(frames.length, 1);
  arrive(1, {}, true);
  assert.equal(timers.size, 0);
  frames.shift()();
  arrive(0, {}, false);
  assert.equal(frames.length, 1);
});

test("the first useful heat and final response bypass batching and replace loading retries", () => {
  const { context, arrive, frames, timers } = heatScheduler(0);
  context.scheduleGridHeatLoadingRetry();
  arrive(6, {}, false);
  assert.equal(frames.length, 0);
  arrive(5, {}, true);
  assert.equal(frames.length, 1);
  assert.equal(timers.size, 0);
  frames.shift()();
  context.gridHeatLastRenderState.painted = 12;
  arrive(4, {}, true);
  arrive(1, {}, true);
  arrive(0, {}, true);
  assert.equal(timers.size, 0);
  assert.equal(frames.length, 1);
});

test("held Z19 tiles batch while budgeted requests and direct UI changes proceed immediately", () => {
  const { context, arrive, frames, timers } = heatScheduler(0);
  arrive(8, { partialDrawHeld: true }, true);
  assert.equal(frames.length, 0);
  arrive(7, { partialDrawHeld: true, deferredTiles: 2 }, false);
  assert.equal(frames.length, 1);
  assert.equal(timers.size, 0);
  frames.shift()();
  arrive(4, { partialDrawHeld: true }, true);
  context.scheduleGridHeatCanvasRender({ force: true, reason: "lens" });
  assert.equal(frames.length, 1);
  assert.equal(timers.size, 0);
});

test("heat arriving during a covered pan repaints once on release, even if the canvas still fits", () => {
  const { context, arrive, frames, motion } = heatScheduler();
  motion.active = true;
  arrive(0, {}, true);
  assert.equal(frames.length, 0);
  assert.equal(motion.tilesChanged, true);
  context.endGridHeatMotion({ type: "moveend" });
  context.scheduleGridHeatCanvasRender();
  assert.equal(frames.length, 1);
  assert.equal(motion.tilesChanged, false);
  frames.shift()();
  motion.active = true;
  context.endGridHeatMotion({ type: "moveend" });
  assert.equal(frames.length, 0);
});
