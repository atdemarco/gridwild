// Optional mobile Chrome benchmark. Run from the repo root with playwright-core on NODE_PATH.
// node scripts/test-here-3d-browser.js [baseline-commit]
// Append --compare-world to ignore only the replaced avatar when comparing to Phase 2.
// Benchmarks pin SVG for historical comparisons. --webgl tests the app default.
// --renderer checks startup and fallback without instrumenting the Here panel.
// --landscape compares the same backend across art revisions, checking
// unchanged map overlays on flat terrain and avatar identity on slopes.
// --coverage compares the explorer's projection while mapped extents change.
// --walking exercises full-screen GPS, compass and touch with the simulator.
// --camera measures idle, repeated heading, turning and GPS walking redraws.
// --endurance checks stationary GPS noise, background updates and repeated resumes.
// --battery simulates a low battery, charging and Vista restoration.
// --labels checks projected name collisions, orientation, size and tap handling.
// --framing checks rotation, horizon visibility and gesture continuity.
// --transitions checks outer geometry and camera cost. Add --horizon for the largest area.
// --obstructions checks an approaching wall, building picking and camera cost.
// --lighting samples finished lens colors under three sun angles.
// --switch checks the tool wheel, independent Here sheet and return to 2D.
// --quests checks the navigation HUD, route fallback and simulated arrival.
// --quest-start checks Field Actions with a delayed quest save and a stale list.
// --cards checks overlapping inspection, quest navigation and sheets in standalone 3D.
// --features checks visible 3D patch, path, survey and niche interactions.
// --roads compares revised and classic surfaces. --no-roads checks the line fallback.
// --buildings compares Atlas facades with the --classic-buildings fallback.
// --vegetation checks seasonal Atlas planting and the --classic-vegetation fallback.
// --water checks waterways and bridges at three DC sites. Compare with --classic-water.
// --terrain compares both relief settings against the same simulator hills.
// --atmosphere checks the Atlas sky and horizon across daylight and camera changes.
// --selection checks 3D paint, erase, 2D handoff and GPS return.
// --field-map checks the explorer-centered 3D inset and expanded map.
// --presence tests the real presence bridge against synthetic signed-in responses.
// --discovery checks personal pins, GPS entry hints, path and patch controls.
// --moments checks 3D discovery, offline photo placement and quest celebrations.
// --distance exercises the settings slider and bounded full-screen tile requests.
// --life compares the fine HUD and Here after a live change to Dominant Life.
// --scales checks the richness and breadth ramps, plus cached 3D life groups.
// --analytical compares nearby and distant 3D cells to the fine 2D analytical lenses.
// --compass checks Android readings in the shared HUD and Here camera.
// --interactive checks full-screen picking and actions with the same simulator.
// The local walk simulator reads public map tiles and uses a disposable account.
/* global window, document, map, CustomEvent, requestAnimationFrame, GridWildHerePanel, GridWildOsmFeaturesLayer */
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { createServer } = require("./walk-simulator/server");

const file = "js/gw-here-panel.js";
const baseline = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
const camera = process.argv.includes("--camera");
const framing = process.argv.includes("--framing");
const transitions = process.argv.includes("--transitions");
const endurance = process.argv.includes("--endurance");
const battery = process.argv.includes("--battery");
const walking = battery || camera || endurance || framing || process.argv.includes("--walking");
const hudSwitch = process.argv.includes("--switch");
const analytical = process.argv.includes("--analytical");
const lighting = process.argv.includes("--lighting");
const questStart = process.argv.includes("--quest-start");
const quests = questStart || process.argv.includes("--quests");
const cards = process.argv.includes("--cards");
const features = process.argv.includes("--features");
const roads = process.argv.includes("--roads");
const buildings = process.argv.includes("--buildings");
const vegetation = process.argv.includes("--vegetation");
const water = process.argv.includes("--water");
const terrain = process.argv.includes("--terrain");
const atmosphere = process.argv.includes("--atmosphere");
const layers = process.argv.includes("--layers");
const selection = process.argv.includes("--selection");
const fieldMap = process.argv.includes("--field-map");
const presence = process.argv.includes("--presence");
const discovery = process.argv.includes("--discovery") || process.argv.includes("--moments");
const compass = process.argv.includes("--compass");
const labels = process.argv.includes("--labels");
const obstructions = process.argv.includes("--obstructions");
const interactive = labels || obstructions || process.argv.includes("--interactive");
const webgl = process.argv.includes("--webgl");
const coverage = process.argv.includes("--coverage");
const landscape = coverage || process.argv.includes("--landscape");
const current = fs.readFileSync(file, "utf8");
const atBaseline = (path) =>
  execFileSync("git", ["show", baseline + ":" + path], { encoding: "utf8" });

// A split baseline must use its own world and renderer, even when the panel is unchanged.
function referenceProbe() {
  if (!baseline) return "";
  const panel = atBaseline(file);
  if (!panel.includes("window.GridWildHereWorld")) return probe(panel, "drawReference");
  const svg = atBaseline("js/gw-here-svg.js");
  const art = svg.includes("window.GridWildHereLandscape")
    ? atBaseline("js/gw-here-landscape.js")
    : "";
  const gpu = landscape && webgl ? atBaseline("js/gw-here-webgl.js") : "";
  const figure = svg.includes("window.GridWildHereCharacter")
    ? atBaseline("js/gw-field-portrait.js") + "\n" + atBaseline("js/gw-here-character.js")
    : "";
  const source = panel
    .replaceAll("window.GridWildHereWebGL", gpu ? "modules.GridWildHereWebGL" : "null")
    .replaceAll("window.GridWildHereWorld", "modules.GridWildHereWorld")
    .replaceAll("window.GridWildHereSvg", "modules.GridWildHereSvg");
  return `(() => {
    const modules = {devicePixelRatio:window.devicePixelRatio};
    ((window) => {
      ${atBaseline("js/gw-here-world.js")}
      ${figure}
      ${art}
      ${svg}
      ${gpu}
    })(modules);
    ${probe(source, "drawReference")}
  })();`;
}

// Run both versions against the same Leaflet instance and data in a single browser task.
// Expose the camera only in this test page. Freeze the sky so the output is comparable.
function probe(source, name) {
  const end = source.lastIndexOf('if (document.readyState === "loading")');
  assert.ok(end > 0);
  return (
    source
      .slice(0, end)
      .replace(
        "const state = hereCelestialState();",
        'const state = hereCelestialState(new Date("2026-06-01T17:00:00Z"));'
      ) +
    `
    window.${name} = (yaw, pitch, zoom, motion, mode="immersive", hills=false, cameraOnly=false) => {
      hereElevationCacheLoaded = true;
      if (hills !== (hereElevationCache.size > 0)) {
        hereElevationCache.clear();
        if (hills) {
          const center = gridApi().centerCell();
          for (let i=-4; i<=4; i++) for (let j=-4; j<=4; j++) {
            const sample = hereElevationSampleFor(center.ix+i*HERE_ELEVATION_SAMPLE_CELLS,center.iy+j*HERE_ELEVATION_SAMPLE_CELLS);
            hereElevationCache.set(sample.key,{elevationM:150+18*i+14*j,fetchedAt:Date.now()});
          }
        }
      }
      herePanelOpen = true;
      hereMap3dImmersed = mode === "immersive";
      hereMap3dYawOffsetDeg = yaw;
      hereMap3dPitchDeg = pitch;
      hereMap3dZoom = zoom;
      hereMap3dMotionUntil = motion ? Date.now() + 5000 : 0;
      const start = performance.now();
      renderHereMapOnlyForCurrentView({ motion: cameraOnly, cameraOnly });
      return performance.now() - start;
    };
  })();`
  );
}

async function main() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath:
        process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      headless: true
    });
    const page = await browser.newPage({
      ...(compass ? { userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36" } : {}),
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: webgl ? 3 : 1,
      viewport: { width: 390, height: 844 }
    });
    const errors = [];
    page.on("pageerror", (e) => {
      if (!errors.length) console.error(e);
      errors.push(e.message);
    });
    await page.route("**/*", (r) =>
      r
        .request()
        .url()
        .startsWith(addr + "/")
        ? r.continue()
        : r.abort()
    );
    if (process.argv.includes("--renderer")) {
      await require("./walk-simulator/test-here-renderer")(page, addr);
      assert.deepEqual(errors, []);
      return;
    }
    await page.route("**/" + file, (r) =>
      r.fulfill({
        contentType: "application/javascript",
        body: [current, probe(current, "drawCurrent"), referenceProbe()].join("\n")
      })
    );
    const params = new URLSearchParams();
    if (process.argv.includes("--gpu-horizon")) params.set("horizon3d", "gpu");
    if (process.argv.includes("--classic-crossings")) params.set("crossings3d", "classic");
    if (process.argv.includes("--classic-endurance")) params.set("endurance3d", "classic");
    if (process.argv.includes("--no-battery")) params.set("battery3d", "off");
    if (process.argv.includes("--classic-lighting")) params.set("lighting3d", "classic");
    if (process.argv.includes("--classic-tiles")) params.set("tiles3d", "classic");
    if (obstructions) params.set("sky", "day");
    if (process.argv.includes("--classic-obstructions")) params.set("obstructions3d", "classic");
    if (transitions) params.set("sky", "day");
    if (transitions && process.argv.includes("--horizon")) {
      await page.addInitScript(() => window.localStorage.setItem("gw_here_render_distance", "2"));
    }
    if (process.argv.includes("--classic-transitions")) params.set("transitions3d", "classic");
    if (process.argv.includes("--classic-framing")) params.set("framing3d", "classic");
    if (framing) params.set("sky", "day");
    if (process.argv.includes("--classic-camera")) params.set("camera3d", "classic");
    if (process.argv.includes("--classic-labels")) params.set("labels3d", "classic");
    if (process.argv.includes("--near-only")) params.set("distance3d", "off");
    if (compass) params.set("compass", "debug");
    if (!webgl) params.set("here3d", "svg");
    if (process.argv.includes("--no-feedback")) params.set("feedback3d", "off");
    if (process.argv.includes("--no-moments")) params.set("moments3d", "off");
    if (process.argv.includes("--no-presence")) params.set("presence3d", "off");
    if (process.argv.includes("--no-discovery")) params.set("discovery3d", "off");
    if (process.argv.includes("--no-features")) params.set("features3d", "off");
    if (process.argv.includes("--no-layers")) params.set("layers3d", "off");
    if (process.argv.includes("--no-roads")) params.set("roads3d", "off");
    if (process.argv.includes("--classic-junctions")) params.set("junctions3d", "classic");
    if (process.argv.includes("--classic-buildings")) params.set("buildings3d", "off");
    if (process.argv.includes("--classic-vegetation")) params.set("vegetation3d", "off");
    if (process.argv.includes("--classic-water")) params.set("water3d", "off");
    if (water) params.set("walk3d", "off"); // Use the same camera bearing on each run.
    if (terrain || atmosphere) {
      params.set("hills", "1");
      params.set("walkSite", "creek");
    }
    if (atmosphere || process.argv.includes("--compare-elevation")) params.set("sky", "day");
    if (process.argv.includes("--classic-atmosphere")) params.set("atmosphere3d", "off");
    if (process.argv.includes("--classic-terrain")) params.set("terrain3d", "off");
    if (!water && !vegetation && !buildings && !roads && !layers && !features && !fieldMap && !selection && !cards && !analytical && !hudSwitch && !discovery && !presence && !walking && !quests && !interactive && !compass && !process.argv.includes("--distance") && !process.argv.includes("--life")) {
      params.set("walk3d", "off");
      params.set("interact3d", "off");
    }
    if (process.argv.includes("--relief-tiles") && !process.argv.includes("--groups")) params.set("relief3d",process.argv.includes("--metres")?"single":"png");
    await page.goto(addr + "/?" + params, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.GridWildHerePanel);
    if (battery) {
      await require("./walk-simulator/test-here-battery")(page, webgl, params.has("battery3d") || params.has("endurance3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes("--compare-elevation")) {
      await require("./walk-simulator/test-relief-formats")(page);
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes("--relief-tiles")) {
      await require("./walk-simulator/test-relief-tiles")(page);
      assert.deepEqual(errors, []);
      return;
    }
    if (obstructions) {
      await require("./walk-simulator/test-here-obstructions")(page, webgl, params.has("obstructions3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (transitions) {
      await require("./walk-simulator/test-here-transitions")(page, webgl, params.has("transitions3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (framing) {
      await require("./walk-simulator/test-here-framing")(page, webgl, params.has("framing3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (atmosphere) {
      await require("./walk-simulator/test-here-atmosphere")(page, webgl, params.has("atmosphere3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (terrain) {
      await require("./walk-simulator/test-here-terrain")(page, webgl, params.has("terrain3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (water) {
      await require("./walk-simulator/test-here-water")(page, webgl, params.has("water3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (vegetation) {
      await require("./walk-simulator/test-here-vegetation")(page, webgl, params.has("vegetation3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (buildings) {
      await require("./walk-simulator/test-here-buildings")(page, webgl, params.has("buildings3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (roads) {
      await require("./walk-simulator/test-here-roads")(page, webgl, params.has("roads3d"), params.has("junctions3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (layers) {
      await require("./walk-simulator/test-here-layers")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (features) {
      await require("./walk-simulator/test-here-features")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (fieldMap) {
      await require("./walk-simulator/test-here-field-map")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (selection) {
      await require("./walk-simulator/test-hud-selection")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (cards) {
      await require("./walk-simulator/test-hud-cards")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (analytical) {
      await require("./walk-simulator/test-analytical-heat")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (questStart) {
      await require("./walk-simulator/test-quest-start")(page);
      assert.deepEqual(errors, []);
      return;
    }
    if (lighting) {
      await require("./walk-simulator/test-here-lighting")(page, webgl, params.has("lighting3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (endurance) {
      await require("./walk-simulator/test-here-endurance")(page, webgl, params.has("endurance3d"));
      assert.deepEqual(errors, []);
      return;
    }
    if (hudSwitch) {
      await require("./walk-simulator/test-hud-switch")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    await page.evaluate(() => GridWildHerePanel.open());
    await page.waitForSelector("#gwHereMap.is-3d svg");
    assert.equal(await page.locator("#gwHereMap3dToggle").count(), 0);
    await page.waitForSelector("[data-here-3d-immerse]", { state: "attached" });
    assert.equal(await page.locator("[data-here-3d-expand]").count(), 0);
    await page.evaluate(() => document.querySelector("[data-here-3d-immerse]").click());
    await page.waitForSelector("#gwHereImmersiveViewport svg");
    const checkSky = async () => {
      assert.equal(await page.locator("#gwHereSkyGradient").count(), 1);
      assert.equal(await page.locator("#gwHereImmersiveViewport #gwHereSkyGradient").count(), 1);
    };
    await checkSky();
    if (discovery) {
      await require("./walk-simulator/test-discovery")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (presence) {
      await require("./walk-simulator/test-presence")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (compass) {
      await require("./walk-simulator/test-compass")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    await page.waitForFunction(
      () => GridWildOsmFeaturesLayer.getFeatures({ includeDetail: true }).buildings.length > 100
    );
    const scales = process.argv.includes("--scales");
    if (scales) {
      for (const lens of ["richness", "breadth"]) {
        await page.evaluate((name) => document.querySelector('[data-lens="' + name + '"]').click(), lens);
        await page.waitForFunction((name) => window.__gwState.activeLens === name, lens);
        for (const contrast of [true, false]) {
          const result = await page.evaluate((high) => {
            window.__gwState.highContrastLensEnabled = high;
            window.GridWildHudLegend.refresh();
            window.GridWildHudCompactLegend.refresh();
            window.paintLegendFromHeatFunction();
            const metrics = window.__gwState.activeLens === "breadth"
              ? [1, 2, 3, 4, 5, 6].map((iconic_n) => ({ count: 30, iconic_n }))
              : [1, 2, 4, 8, 14, 25].map((species) => ({ count: 30, species }));
            const colors = metrics.map((m) => window.metricsToFill(m).fillColor);
            const probe = document.createElement("div");
            probe.style.backgroundImage = "linear-gradient(to right, " + colors.join(", ") + ")";
            const bars = ["#gwHudCompactLegendBar", "#gwHudLegendBar", ".gw-huebar"];
            return { distinct: new Set(colors).size, match: bars.every((s) =>
              document.querySelector(s)?.style.backgroundImage === probe.style.backgroundImage) };
          }, contrast);
          assert.deepEqual(result, { distinct: 6, match: true });
        }
        if (process.env.GW_SCALE_PREVIEW) {
          await page.locator("#gwHudCompactLegend").screenshot({ path: process.env.GW_SCALE_PREVIEW + lens + ".png" });
        }
      }
    }
    if (scales || process.argv.includes("--life")) {
      await page.evaluate((name) => {
        const svg = window.GridWildHereSvg;
        const draw = svg.render;
        svg.render = (world, view, layer) => {
          if (world.distance && window.__gwState.activeLens === name)
            window.lifeWorld = world;
          return draw(world, view, layer);
        };
        if (name === "breadth") window.GridWildHerePanel.refresh();
        else document.querySelector('[data-lens="dominantlife"]').click();
      }, scales ? "breadth" : "dominantlife");
      await page.waitForFunction((breadth) =>
        window.lifeWorld?.cells.some((cell) => breadth ? cell.metrics?.iconic_n > 0 :
          cell.metrics?.dominant_iconic === "Plantae"), scales
      );
      const result = await page.evaluate(require("./walk-simulator/test-analytical-heat").compareHeat);
      console.log({ webgl, ...result });
      assert.ok(result.groups >= 2 && result.near > 0 && result.outer > 0);
      assert.equal(result.wrong, 0);
      assert.equal(result.missing, 0);
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes("--distance")) {
      await page.evaluate(() => {
        const api = window.GridWildPMTilesHeat;
        const warm = api.warmHereHeat;
        window.distanceChecks = { jobs: [], done: [] };
        api.warmHereHeat = async (...args) => {
          const limit = args[2];
          window.distanceChecks.jobs.push(limit);
          await warm(...args);
          if (args[3]()) window.distanceChecks.done.push(limit);
        };
        const svg = window.GridWildHereSvg;
        const draw = svg.render;
        svg.render = (world, view, layer) => {
          const { groundBounds, cells, distance } = world;
          window.distanceChecks.scene = {
            span: groundBounds.maxIx - groundBounds.minIx + 1,
            grid: cells.length,
            pad: distance?.limits.pad,
            heat: distance?.heat.length,
            lines: distance?.lines.length
          };
          return draw(world, view, layer);
        };
        document.querySelector('[aria-label="Open settings"]').click();
      });
      const slider = page.locator("#gwRenderDistance");
      await slider.waitFor({ state: "visible" });
      await page.waitForTimeout(800);
      assert.equal(await slider.getAttribute("aria-valuetext"), "Standard");
      const setLevel = async (fraction, label, pad, limit) => {
        const box = await slider.boundingBox();
        await slider.tap({ position: { x: box.width * fraction, y: box.height / 2 } });
        assert.equal(await slider.getAttribute("aria-valuetext"), label);
        await page.waitForFunction(({ pad, limit }) => {
          const { done, scene } = window.distanceChecks;
          return scene?.pad === pad && (!limit || done.includes(limit));
        }, { pad, limit });
        await page.waitForTimeout(700);
        return page.evaluate(() => window.distanceChecks.scene);
      };
      assert.deepEqual(await page.evaluate(() => window.distanceChecks.jobs), []);
      const far = await setLevel(0.5, "Far", 72, 12);
      const horizon = await setLevel(0.98, "Horizon", 132, 24);
      const standard = await setLevel(0.02, "Standard", 24, 0);
      assert.ok(standard.span < far.span && far.span < horizon.span);
      assert.equal(far.grid, standard.grid);
      assert.equal(horizon.grid, standard.grid);
      assert.ok(horizon.lines >= far.lines && far.lines >= standard.lines);
      assert.ok(horizon.heat >= far.heat && far.heat >= standard.heat);
      assert.equal(await page.evaluate(() => window.localStorage.getItem("gw_here_render_distance")), "0");
      assert.deepEqual(errors, []);
      console.log({ webgl, standard, far, horizon });
      return;
    }
    if (quests) {
      await require("./walk-simulator/test-navigation")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (camera) {
      await require("./walk-simulator/test-camera-performance")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (walking) {
      await require("./walk-simulator/test-here")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (labels) {
      await require("./walk-simulator/test-here-labels")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    if (interactive) {
      await require("./walk-simulator/test-interactions")(page, webgl);
      assert.deepEqual(errors, []);
      return;
    }
    // Exercise real pointer input and the normal puck restore path outside the timing loop.
    const moving = webgl ? "[data-character]" : '[data-layer="terrain"] polygon';
    const attribute = webgl ? "data-yaw" : "points";
    const target = "#gwHereImmersiveViewport " + moving;
    const oldPoints = await page.locator(target).first().getAttribute(attribute);
    await page.mouse.move(155, 430);
    await page.mouse.down();
    await page.mouse.move(250, 410, { steps: 5 });
    await page.waitForFunction(
      ({ target, attribute, oldPoints }) => {
        const el = document.querySelector(target);
        return el && el.getAttribute(attribute) !== oldPoints;
      },
      { target, attribute, oldPoints }
    );
    await page.mouse.up();
    await page.evaluate(() => GridWildHerePanel.setImmersed(false));
    await page.waitForSelector("#gwHerePanel:not([hidden]) #gwHereMap.is-3d svg");
    await page.evaluate(() => document.querySelector("[data-here-3d-reset]").click());
    await page.evaluate(() => GridWildHerePanel.setImmersed(true));
    await page.waitForSelector("#gwHereImmersiveViewport svg");
    await checkSky();
    for (const z of [19, 18, 17]) {
      await page.evaluate((z) => map.setZoom(z, { animate: false }), z);
      await page.waitForTimeout(2200);
      const report = await page.evaluate(
        async ({ compareWorld, webgl, landscape, coverage }) => {
          const scene = document.querySelector("#gwHereImmersiveViewport");
          const inset = document.getElementById("gwHereMap");
          const ref = window.drawReference,
            now = window.drawCurrent;
          const samples = { before: [], after: [] };
          const frame = () => new Promise((r) => requestAnimationFrame(r));
          const median = (list) =>
            list.length
              ? +list.sort((a, b) => a - b)[Math.floor(list.length / 2)].toFixed(1)
              : null;
          const stats = {
            zoom: map.getZoom(),
            hidden: !!inset.closest("[hidden]"),
            buildings: GridWildOsmFeaturesLayer.getFeatures({ includeDetail: true }).buildings
              .length
          };
          const snapshot = (el, hills) => {
            if (coverage) return el.querySelector("[data-character]").outerHTML;
            if (landscape) {
              const player = el.querySelector("[data-character]");
              if (!player) throw Error("Missing character");
              if (hills) return player.dataset.character + player.dataset.yaw;
              // Older labels used invisible text paths. Compare the mapped geometry only.
              const routes = Array.from(el.querySelectorAll('[data-layer^="osm-"]:not([data-layer$="-label"]) path'), (node) =>
                node.getAttribute("d")
              );
              return (
                routes.join("|") +
                Array.from(
                  el.querySelectorAll(
                    '[data-character], [data-layer="osm-water"], [data-layer="patch-outline"], [data-layer="quest-target-3d"]'
                  ),
                  (node) => node.outerHTML
                ).join("")
              );
            }
            if (webgl) {
              return Array.from(
                el.querySelectorAll(
                  '[data-layer]:not([data-layer="terrain"]):not([data-layer="ground-surface"]), [data-character]'
                ),
                (node) => node.outerHTML
              ).join("");
            }
            const html = el.innerHTML;
            if (!compareWorld) return html;
            const avatar = el.querySelector('[aria-label="Avatar in viewport"]');
            if (!avatar) throw Error("Missing avatar");
            return html.replace(avatar.outerHTML, "[avatar]");
          };
          const compare = (...args) => {
            const el = args[4] && args[4] !== "immersive" ? inset : scene;
            if (ref) ref(...args);
            const before = ref && snapshot(el, args[5]);
            // WebGL moves its one canvas between hosts. The controls must survive.
            const thumbnail = webgl ? inset.lastElementChild : inset.firstElementChild;
            now(...args);
            if (webgl) {
              const canvas = el.querySelector(".gw-here-webgl canvas");
              if (
                !canvas ||
                canvas.width * canvas.height > 1000000 ||
                canvas.getContext("webgl2").getError()
              )
                throw Error("Missing, oversized or invalid WebGL surface");
            }
            if (
              el === scene &&
              thumbnail !== (webgl ? inset.lastElementChild : inset.firstElementChild)
            )
              throw Error("Hidden thumbnail was rebuilt");
            if (!el.querySelector("[data-character] path"))
              throw Error("Missing explorer geometry");
            const after = snapshot(el, args[5]);
            if (
              landscape &&
              (!el.querySelector('[id="gwCrown0"]') || /NaN|Infinity/.test(el.innerHTML))
            )
              throw Error("Invalid landscape");
            if (!el.querySelector("svg") || (ref && before !== after)) {
              let i = 0;
              while (i < before.length && before[i] === after[i]) i++;
              throw Error(
                "Scene mismatch at " +
                  JSON.stringify([stats.zoom, ...args]) +
                  " " +
                  JSON.stringify([before.slice(i - 40, i + 80), after.slice(i - 40, i + 80)])
              );
            }
          };
          compare(29, 39, 0.95, false, "inset");
          compare(120, 57, 1.2, true, "inset");
          if (inset.querySelector('[data-layer^="distance-"]')) throw Error("Inset gained distant layers");
          compare(0, 48, 1, false);
          if (coverage) {
            const count = (layer) => [...scene.querySelectorAll('[data-layer="distance-' + layer + '"] path')]
              .reduce((n, path) => n + path.getAttribute("d").split("M").length - 1, 0);
            stats.outerSquares = count("heat");
            stats.outerSegments = count("roads");
            if (stats.outerSegments > 104 || stats.outerSquares > 960)
              throw Error("Distant draw budget exceeded");
          }
          stats.terrain = webgl
            ? Number(scene.querySelector("canvas").dataset.cells)
            : scene.querySelectorAll('[data-layer="terrain"]').length;
          stats.avatar = !!scene.querySelector('[aria-label="Avatar in viewport"]');
          stats.drawnBuildings = scene.querySelectorAll('[data-layer="buildings"]').length;
          if (stats.zoom === 17 && (!stats.drawnBuildings || stats.drawnBuildings > 36))
            throw Error("Expected a limited set of nearby buildings in the wide view");
          if (stats.zoom === 19) {
            now(0, 48, 0.55, false);
            const pulledBack = webgl
              ? Number(scene.querySelector("canvas").dataset.cells)
              : scene.querySelectorAll('[data-layer="terrain"]').length;
            if (
              pulledBack <= stats.terrain ||
              (webgl && (stats.terrain !== 961 || pulledBack !== 2601))
            )
              throw Error("3D zoom did not extend the close heat grid");
            now(0, 48, 0.32, false);
            if (webgl && Number(scene.querySelector("canvas").dataset.cells) !== pulledBack)
              throw Error("Extra zoom-out increased terrain budget");
          }
          compare(83, 27, 0.84, true);
          compare(233, 67, 1.45, false);
          compare(137, 61, 1.25, false, "immersive", true);
          if (!scene.textContent.includes("Copernicus DEM"))
            throw Error("Expected simulated elevations");
          if (webgl) {
            // Time contiguous drags. Alternating the two renderers each frame
            // would remove and reattach the canvas on every sample.
            for (const pass of ["before", "after"]) {
              const draw = pass === "before" ? ref : now;
              if (!draw) continue;
              draw(0, 48, 1, false);
              for (let i = 0; i < 11; i++) {
                await frame();
                const ms = draw(i * 3, 48, 1, true, "immersive", false, true);
                if (i >= 2) samples[pass].push(ms);
              }
            }
          } else
            for (let i = 0; i < 11; i++) {
              await frame();
              const args = [i * 3, 48, 1, true];
              const passes = i % 2 ? ["before", "after"] : ["after", "before"];
              for (const pass of passes) {
                const draw = pass === "before" ? ref : now;
                if (!draw) continue;
                const ms = draw(...args);
                if (i >= 2) samples[pass].push(ms);
              }
            }
          return { ...stats, beforeMs: median(samples.before), currentMs: median(samples.after) };
        },
        { compareWorld: process.argv.includes("--compare-world"), webgl, landscape, coverage }
      );
      console.log(report);
      assert.ok(report.hidden && report.avatar && report.terrain > 0);
    }
    // Exercise the actual open panel and event handlers after timing. These
    // overrides live only in the disposable test page.
    await page.evaluate(() => {
      window.GridWildCompass.getState = () => ({ heading: null });
      const renderer = window.GridWildAvatarRenderer;
      const state = renderer.getAvatarState();
      renderer.getAvatarState = () => ({
        ...state,
        character: { ...state.character, archetype: "night_moth_seeker" },
        color: "night",
        equipped: { hat: { id: "moth_hood" } }
      });
      window.dispatchEvent(new CustomEvent("gwCharacterChanged"));
    });
    await page.waitForSelector('#gwHereImmersiveViewport [data-character="Bat"][data-yaw="330"]');
    await page.evaluate(() => {
      window.GridWildCompass.getState = () => ({ heading: 0 });
      window.dispatchEvent(new CustomEvent("gwCompassReady"));
    });
    await page.waitForSelector('#gwHereImmersiveViewport [data-character="Bat"][data-yaw="180"]');
    if (webgl) {
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForFunction(() => {
        const canvas = document.querySelector("#gwHereImmersiveViewport canvas");
        return canvas && canvas.width > canvas.height;
      });
      await page.evaluate(() => {
        const canvas = document.querySelector("#gwHereImmersiveViewport canvas");
        canvas.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
      });
      await page.waitForSelector('#gwHereImmersiveViewport [data-layer="terrain"]');
      assert.equal(await page.locator("#gwHereImmersiveViewport canvas").count(), 0);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
