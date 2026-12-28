/* global window,document,localStorage,Event,DOMPoint,performance,navigator */
// Disposable browser, simulated GPS and local-only requests. No production writes.
const { chromium } = require("playwright-core");
const { createServer } = require("./walk-simulator/server");
const assert = require("node:assert/strict");

async function saveArea(page, kind) {
  const type = page.locator("#gwGeomType");
  await type.waitFor();
  assert.equal(await type.inputValue(), kind === "boundary" ? "boundary" : "dense");
  if (kind !== "boundary") assert.ok(await type.locator('[value="boundary"]').isDisabled());
  await type.selectOption(kind);
  await page.click("#gwGeomEditSave");
}

async function repaintBoundary(page) {
  await page.tap("[data-panel=objects]");
  await page
    .locator(".gw-cd-object-list button")
    .filter({ hasText: /^Boundary/ })
    .first()
    .tap();
  await page.tap("[data-action=repaint]");
}

async function main() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath:
        process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      headless: true,
      args: ["--enable-unsafe-swiftshader"]
    });
    const preview = process.argv.includes("--preview");
    const paint = process.argv.includes("--paint");
    const lifecycle = process.argv.includes("--lifecycle");
    const field = process.argv.includes("--field");
    const progress = process.argv.includes("--progress");
    const world = process.argv.includes("--world");
    const camera = process.argv.includes("--camera");
    const mobile = camera || progress || field || lifecycle || paint || preview || process.argv.includes("--mobile");
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 },
      hasTouch: true,
      isMobile: mobile
    });
    const errors = [],
      requests = [];
    let mode = "fail";
    page.on("pageerror", (e) => errors.push(e.stack || e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) return route.abort();
      if (mobile && u.pathname === "/js/gw-here-panel.js") {
        const source = require("node:fs").readFileSync("js/gw-here-panel.js", "utf8");
        return route.fulfill({
          contentType: "application/javascript",
          body: source.replace(
            'if (document.readyState === "loading")',
            'window.testCamera = () => [hereMap3dYawOffsetDeg,hereMap3dPitchDeg,hereMap3dZoom]; window.testView = setHere3dView; if (document.readyState === "loading")'
          )
        });
      }
      if (u.pathname.startsWith("/map-data/")) return route.fulfill({ status: 404 });
      if (u.pathname.endsWith("/save-survey")) {
        if (mode === "disconnected") return route.abort("internetdisconnected");
        const body = route.request().postDataJSON();
        requests.push(body);
        if (mode !== "ok")
          return route.fulfill({
            status: mode === "fail" ? 503 : mode === "forbidden" ? 403 : 409,
            json: { error: mode }
          });
        return route.fulfill({
          json: {
            survey: {
              id: body.survey.id,
              owner_player_id: body.player_id,
              updated_at: "2026-12-01T10:00:00Z",
              survey_json: body.survey
            }
          }
        });
      }
      return route.continue();
    });
    async function enter(three = true, suffix = "") {
      await page.goto(origin + suffix, { timeout: 30000 });
      await page.waitForFunction(
        () => window.__gwState?.bootstrapReady && document.getElementById("gwHudViewSwitch")
      );
      if (!three) return;
      await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
      await page.waitForSelector("#gwHereImmersiveViewport");
      await page.waitForTimeout(450);
    }
    if (camera) {
      await checkCamera(page, enter);
      assert.deepEqual(errors, []);
      return;
    }
    if (process.argv.includes("--segments")) {
      mode = "ok";
      await enter(false, process.argv.includes("--svg") ? "/?here3d=svg" : "");
      await require("./survey-segments-browser")(page, requests, mobile);
      assert.deepEqual(errors, []);
      return;
    }
    if (world) {
      mode = "ok";
      await enter(false,process.argv.includes("--svg")?"/?here3d=svg":"");
      await require("./survey-world-browser")(page,requests,mobile);
      assert.deepEqual(errors, []);
      return;
    }
    if (progress) {
      await enter(false);
      await require("./survey-progress-browser")(page);
      assert.deepEqual(errors, []);
      return;
    }
    if (field) {
      mode = "disconnected";
      await checkField(page, enter, requests, () => {
        mode = "ok";
      });
      assert.deepEqual(errors, []);
      return;
    }
    if (lifecycle) {
      await checkLifecycle(page, enter);
      assert.deepEqual(errors, []);
      return;
    }
    if (paint) {
      mode = "ok";
      await enter(false);
      await checkPaint(page, requests);
      assert.deepEqual(errors, []);
      return;
    }
    if (preview) {
      for (const svg of [false, true]) {
        await enter(!svg, svg ? "/?here3d=svg" : "");
        await checkPreview(page, svg);
      }
      assert.equal(requests.length, 0);
      assert.deepEqual(errors, []);
      return;
    }
    if (mobile) {
      mode = "ok";
      await checkPhone(page, enter, requests);
      assert.deepEqual(errors, []);
      return;
    }
    await enter();
    await page.tap("#btnInfo");
    await page.tap("#gwFieldSurveyBuilderBtn");
    await page.tap(".gw-plan-preview [data-back]");
    await page.fill("#gwCdName", "Creek test");
    const counts = () => page.locator("#gwCdRight .gw-cd-stat b").allTextContents();
    assert.deepEqual(
      await page
        .locator(".gw-cd-tools [data-tool]")
        .evaluateAll((buttons) => buttons.map((b) => b.dataset.tool)),
      ["select", "area", "path", "asset"]
    );
    assert.equal(await page.locator("#gwCdAssetName").count(), 0);
    async function draw(tool, points) {
      await page.click(tool === "path" ? "[data-tool=path]" : "[data-tool=area]");
      if (tool !== "path") await page.click(".gw-brush button:text-is('Outline')");
      for (const [x, y] of points.slice(0, -1)) await page.mouse.click(x, y);
      await page.mouse.dblclick(...points.at(-1), { delay: 50 });
      if (tool !== "path") await saveArea(page, tool);
      await page.waitForSelector("[data-tool=select].active");
    }
    await draw("boundary", [
      [480, 225],
      [820, 225],
      [820, 540],
      [480, 540]
    ]);
    await page.click("[data-tool=path]");
    await page.click("[data-tool=select]");
    await page.mouse.click(600, 300);
    const handles = page.locator(
      '#gwSurveyDesignerMap .leaflet-overlay-pane path[stroke="#ffffff"]'
    );
    await handles.first().waitFor();
    assert.equal(await handles.count(), 4);
    const before = await handles.first().boundingBox();
    await page.mouse.move(480, 225);
    await page.mouse.down();
    await page.mouse.move(505, 240, { steps: 4 });
    await page.mouse.up();
    assert.ok((await handles.first().boundingBox()).x > before.x + 20);
    await page.tap("#gwCdUndo");
    await page.mouse.click(600, 300);
    assert.equal((await handles.first().boundingBox()).x, before.x);
    await draw("path", [
      [501, 330],
      [715, 370],
      [746, 522]
    ]);
    await draw("dense", [
      [632, 448],
      [687, 448],
      [652, 507]
    ]);
    await draw("exclusion", [
      [550, 430],
      [610, 430],
      [580, 490]
    ]);
    const editAt = async (x, y) => {
      await page.mouse.click(x, y, { button: "right" });
      await page.click('.gw-cd-context-menu [data-action="edit"]');
    };
    await editAt(650, 466);
    assert.equal(await page.inputValue("#gwGeomType"), "dense");
    await page.fill("#gwGeomLabel", "Pond");
    await page.fill("#gwGeomLineWeight", "6");
    await page.selectOption("#gwGeomType", "exclusion");
    assert.equal(await page.inputValue("#gwGeomFillColor"), "#ff7a6b");
    await page.click("#gwGeomEditSave");
    assert.deepEqual(await counts(), ["1", "1", "2", "0", "0"]);
    await editAt(650, 466);
    assert.equal(await page.inputValue("#gwGeomLabel"), "Pond");
    assert.equal(await page.inputValue("#gwGeomLineWeight"), "6");
    await page.selectOption("#gwGeomType", "dense");
    await page.click("#gwGeomEditCancel");
    assert.deepEqual(await counts(), ["1", "1", "2", "0", "0"]);
    await page.click("#gwCdUndo");
    await page.tap("[data-tool=asset]");
    await page.touchscreen.tap(650, 466);
    await editAt(650, 466);
    assert.equal(await page.inputValue("#gwAssetEditType"), "other");
    await page.fill("#gwAssetEditName", "Creek light");
    await page.selectOption("#gwAssetEditType", "light_trap");
    await page.fill("#gwAssetEditInstructions", "By the bridge");
    await page.click("#gwAssetEditSave");
    const all = ["1", "1", "1", "1", "1"];
    assert.deepEqual(await counts(), all);
    await page.tap("#gwCdUndo");
    assert.deepEqual(await counts(), all);
    await page.tap("#gwCdUndo");
    assert.deepEqual(await counts(), ["1", "1", "1", "1", "0"]);
    await page.tap("#gwCdRedo");
    await page.tap("#gwCdRedo");
    assert.deepEqual(await counts(), all);
    await page.tap("#gwCdMinimize");
    await page.tap(".gw-cd-puck-main");
    await page.tap(".gw-plan-preview [data-back]");
    assert.deepEqual(await counts(), all);
    await page.tap("#gwCdSave");
    await page.waitForFunction(
      () => document.querySelector("#gwCdSave")?.textContent === "Retry save"
    );
    const list = () => page.evaluate(() => window.GridWildSurveyDrafts.list());
    const [saved] = await list();
    assert.equal(saved.draft.geometries.boundary.length, 4);
    assert.equal(saved.draft.geometries.paths[0].length, 3);
    assert.equal(saved.draft.geometries.assets[0].instructions, "By the bridge");
    assert.equal(saved.draft.geometries.assets[0].name, "Creek light");
    assert.ok(saved.owner);
    console.log("Nested geometry, undo, redo, minimize, local save passed");
    mode = "ok";
    await enter();
    await page.tap("#btnQuest");
    await page.tap("#gwExploreSurveysBtn");
    await page.tap("[data-survey-resume]");
    assert.equal(await page.inputValue("#gwCdName"), "Creek test");
    assert.deepEqual(await counts(), all);
    await page.tap("#gwCdSave");
    await page.waitForFunction(
      () => document.querySelector("#gwCdSaveStatus")?.textContent === "Saved to GridWild"
    );
    assert.equal((await list()).length, 0);
    assert.equal(requests.at(-1).expected_updated_at, null);
    assert.deepEqual(requests.at(-1).survey, saved.draft);
    assert.equal(
      await page.evaluate(
        () =>
          window.GridWildSurveyDesigner.loadSurveys().filter((s) => s.name === "Creek test").length
      ),
      1
    );
    console.log("Reload, reopen, retry and deduplication passed");
    await page.tap("#gwCdClose");
    await page.evaluate(() => window.GridWildQuests.openSurveyExplorer());
    await page
      .locator(".gwSurveyExplorerRow")
      .filter({ hasText: "Creek test" })
      .locator("span")
      .first()
      .tap();
    await page.tap("#gwSurveyInfoEdit");
    await page.tap(".gw-plan-preview [data-back]");
    assert.deepEqual(await counts(), all);
    const outline = {
      type: "Polygon",
      coordinates: [
        [
          [-77.04, 38.91],
          [-77.041, 38.911],
          [-77.04, 38.912],
          [-77.04, 38.91]
        ]
      ]
    };
    await page.setInputFiles("#gwCdGeoFile", {
      name: "outline.geojson",
      mimeType: "application/geo+json",
      buffer: Buffer.from(JSON.stringify(outline))
    });
    await page.waitForSelector("#gwSurveyDesignerMap .gw-cd-imported", { state: "attached" });
    mode = "forbidden";
    await page.fill("#gwCdName", "Edited after reopen");
    await page.tap("#gwCdSave");
    await page.waitForSelector("#gwCdCopy");
    assert.match(await page.textContent("#gwCdSaveStatus"), /permission/);
    assert.equal((await list())[0].draft.name, "Edited after reopen");
    await page.tap("#gwCdClose");
    await page.evaluate(() => window.GridWildQuests.openSurveyExplorer());
    await page.tap("[data-survey-resume]");
    await page.waitForSelector("#gwSurveyDesignerMap .gw-cd-imported", { state: "attached" });
    assert.deepEqual(await counts(), all);
    mode = "conflict";
    await page.fill("#gwCdName", "Changed");
    await page.tap("#gwCdSave");
    await page.waitForFunction(() =>
      document.querySelector("#gwCdSaveStatus")?.textContent.includes("version changed")
    );
    assert.equal(requests.at(-1).expected_updated_at, "2026-12-01T10:00:00Z");
    assert.equal((await list()).length, 1);
    mode = "ok";
    await page.tap("#gwCdCopy");
    await page.waitForFunction(
      () => document.querySelector("#gwCdSaveStatus")?.textContent === "Saved to GridWild"
    );
    assert.notEqual(requests.at(-1).survey.id, saved.draft.id);
    assert.equal(requests.at(-1).survey.publicMode, "private");
    assert.deepEqual(requests.at(-1).survey.geometries.boundary.at(-1).geojson, outline);
    await page.tap("#gwCdClose");
    assert.ok(await page.isVisible("#gwHereImmersiveViewport"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.GridWildQuests.openSurveyExplorer());
    await page.waitForSelector("[data-survey-resume]");
    await page.evaluate(() => {
      localStorage.setItem("gwPlayerId", "other");
      window.dispatchEvent(new Event("gwAccountChanged"));
    });
    assert.equal((await list()).length, 0);
    assert.equal(await page.locator("[data-survey-resume]").count(), 0);
    await page.evaluate((owner) => {
      localStorage.setItem("gwPlayerId", owner);
      window.GridWildQuests.openSurveyExplorer();
    }, saved.owner);
    await page.tap("[data-survey-discard]");
    await page.tap("#gwQuestConfirmOkBtn");
    await page.waitForFunction(() => !window.GridWildSurveyDrafts.list().length);
    assert.deepEqual(errors, []);
    console.log("Conflict, private copy, return to 3D, account isolation and local discard passed");
  } finally {
    await browser?.close();
    server.close();
  }
}
async function checkField(page, enter, requests, reconnect) {
  const tap = (selector) => page.tap(selector);
  const settle = () => page.waitForTimeout(290);
  const session = await page.context().newCDPSession(page);
  const sleepAndResume = async () => {
    await session.send("Page.setWebLifecycleState", { state: "frozen" });
    await new Promise((resolve) => setTimeout(resolve, 350));
    await session.send("Page.setWebLifecycleState", { state: "active" });
    await settle();
  };
  await enter(true);
  const data = await page.evaluate(() => {
    const grid = window.GridWildGrid;
    const { ix, iy } = grid.centerCell();
    const at = (x, y) => {
      const { sw, ne } = grid.cellBounds(ix + x, iy + y);
      return { lat: (sw.lat + ne.lat) / 2, lng: (sw.lng + ne.lng) / 2 };
    };
    const cells = Array.from({ length: 2400 }, (_, i) => [
      ix + (i % 60) - 30,
      iy + Math.floor(i / 60) - 20
    ]);
    const assets = Array.from({ length: 40 }, (_, i) => ({
      ...at((i % 8) - 4, Math.floor(i / 8) - 2),
      name: "Station " + i,
      id: "station-" + i
    }));
    const paths = Array.from({ length: 8 }, (_, i) => [at(-10, i), at(10, i)]);
    const geometries = {
      boundary: [{ gridCells: cells }],
      denseZones: [[{ gridCells: cells.slice(600, 1200) }]],
      exclusions: [[{ gridCells: cells.slice(0, 60) }]],
      paths,
      assets
    };
    const start = performance.now();
    window.GridWildSurveyDesigner.open({
      id: "local-stress",
      name: "Field recovery",
      publicMode: "private",
      geometries
    });
    return { ms: Math.round(performance.now() - start), geometries };
  });
  await settle();
  await page.waitForSelector('.gw-plan-viewport svg[role="img"]');
  await sleepAndResume();
  await tap("[data-back]");
  await repaintBoundary(page);
  await settle();
  assert.match(await page.textContent(".gw-brush output"), /2400/);
  await tap(".gw-brush button:text-is('Erase')");
  await page.evaluate(() => {
    const samples = [];
    window.gridStrokeTimes = samples;
    const canvas = document.querySelector(".gw-brush-grid");
    canvas.addEventListener("pointermove", (event) => {
      if (!event.buttons) return;
      const start = performance.now();
      window.requestAnimationFrame(() => samples.push(Math.round(performance.now() - start)));
    });
  });
  await page.mouse.move(95, 330);
  await page.mouse.down();
  await page.mouse.move(276, 330, { steps: 22 });
  await page.mouse.up();
  await settle();
  const times = await page.evaluate(() => window.gridStrokeTimes);
  times.sort((a, b) => a - b);
  assert.ok(times.length > 5);
  const edited = await page.textContent(".gw-brush output");
  assert.doesNotMatch(edited, /2400/);
  await page.setViewportSize({ width: 844, height: 390 });
  await settle();
  await sleepAndResume();
  assert.equal(await page.textContent(".gw-brush output"), edited);
  await tap(".gw-brush button:text-is('Done')");
  await page.context().setOffline(true);
  await tap("#gwCdSave");
  await page.waitForFunction(
    () => document.querySelector("#gwCdSave").textContent === "Retry save"
  );
  const [pending] = await page.evaluate(() => window.GridWildSurveyDrafts.list());
  assert.ok(pending.draft.geometries.boundary[0].gridCells.length < 2400);
  assert.deepEqual(pending.draft.geometries.assets, data.geometries.assets);
  await page.context().setOffline(false);
  reconnect();
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(false, "/?surveyBuilder=outline");
  await tap("#btnQuest");
  await tap("#gwExploreSurveysBtn");
  await tap("[data-survey-resume]");
  await settle();
  assert.ok(await page.isHidden("#gwCdPreview"));
  await tap("[data-tool=area]");
  assert.ok(await page.isHidden(".gw-brush"));
  await tap("[data-action=cancel]");
  assert.ok(await page.isVisible("[data-tool=select].active"));
  await tap("#gwCdSave");
  await page.waitForFunction(() => !window.GridWildSurveyDrafts.list().length);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].survey, pending.draft);
  await tap("#gwCdClose");
  await page.evaluate(() => window.GridWildSurveyDesigner.open());
  await settle();
  await tap("[data-tool=area]");
  for (const [x, y] of [
    [81, 198],
    [280, 235],
    [190, 447]
  ])
    await page.touchscreen.tap(x, y);
  await tap("[data-action=finish]");
  await saveArea(page, "boundary");
  await tap("#gwCdSave");
  await page.waitForFunction(
    () => document.getElementById("gwCdSaveStatus").textContent === "Saved to GridWild"
  );
  assert.equal(requests[1].survey.geometries.boundary.length, 3);
  console.log(
    "2400 squares, 40 stations, 8 paths, preview, rotate, freeze/resume, offline save, outline retry and new outline passed",
    {
      openMs: data.ms,
      strokeSamples: times.length,
      medianFrameWaitMs: times[Math.floor(times.length / 2)],
      p95FrameWaitMs: times[Math.floor(0.95 * times.length)]
    }
  );
}
async function checkLifecycle(page, enter) {
  const { surveyQuest } = require("../netlify/functions/_survey-quest");
  let row = null,
    member = null,
    quest = null,
    fail = false;
  const owner = "dfecdda0-00e9-4bfc-a85c-85d3ac31a501";
  await page.route("**/.netlify/functions/*", async (route) => {
    const name = route.request().url().split("/").pop();
    const body = route.request().postDataJSON() || {};
    const ok = (json) => route.fulfill({ json });
    switch (name) {
      case "get-bootstrap":
        return ok({
          player: { id: owner, username: "walker" },
          player_session: { token: "test", expires_at: "2099-01-01T00:00:00Z" },
          state: {}
        });
      case "get-surveys":
        return ok({ surveys: row ? [row] : [], player_surveys: member ? [member] : [] });
      case "get-survey-by-id":
        return ok({ survey: row });
      case "save-survey":
        row = {
          id: body.survey.id,
          owner_player_id: owner,
          public_mode: body.survey.publicMode,
          survey_json: body.survey,
          updated_at: new Date().toISOString()
        };
        return ok({ survey: row });
      case "set-player-survey-state":
        if (fail) return route.fulfill({ status: 503, json: { error: "No connection" } });
        member = { ...body };
        return ok({ player_survey: member });
      case "delete-survey":
        row = null;
        member = null;
        return ok({ ok: true });
      case "create-quest": {
        const db = {
          from() {
            return this;
          },
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle() {
            return { data: row };
          }
        };
        const result = await surveyQuest(db, owner, body.recipe.surveyId);
        quest = {
          ...result,
          id: "survey-quest",
          reward_wildpoints: 0,
          quest_type: "explore",
          created_at: new Date().toISOString()
        };
        return ok({ quest });
      }
      case "get-quests":
        return ok({ quests: quest ? [quest] : [] });
      case "accept-quest":
        return ok({
          player_quest: {
            player_id: owner,
            quest_id: quest.id,
            status: "active",
            accepted_at: new Date().toISOString()
          }
        });
      case "set-active-quest":
        return ok({ ok: true });
      default:
        return route.fallback();
    }
  });
  const tap = (selector) => page.tap(selector);
  const file = (name, value) =>
    page.setInputFiles("#gwCdGeoFile", {
      name,
      mimeType: "application/json",
      buffer: Buffer.from(value)
    });
  const wait = () => page.waitForTimeout(240);
  const features = () => page.evaluate(() => window.GridWildSurveyLayer.getMapFeatures().length);
  await enter(false);
  await tap("#btnInfo");
  await tap("#gwFieldSurveyBuilderBtn");
  await tap("[data-panel=details]");
  const original = {
    name: "Plot 13",
    id: "old-id",
    publicMode: "public",
    timeRange: "custom",
    startDate: "2023-01-01",
    endDate: "2025-01-01",
    targetTaxon: "Plantae",
    geometries: {
      boundary: [
        {
          gridCells: [
            [-1400000, 770000],
            [-1400001, 770000]
          ]
        }
      ],
      exclusions: [[{ gridCells: [[-1400001, 770000]] }]],
      paths: [
        [
          { lat: 38.9, lng: -77 },
          { lat: 38.9001, lng: -77 }
        ]
      ],
      labels: { boundary: "Garden" }
    }
  };
  await file("bad.json", "{");
  await wait();
  await file("bad.geojson", JSON.stringify({ type: "Point", coordinates: [47, 194] }));
  await wait();
  assert.equal(await page.inputValue("#gwCdName"), "New Survey");
  await file("survey.json", JSON.stringify(original));
  await page.waitForFunction(() => document.getElementById("gwCdName").value === "Plot 13");
  await tap("[data-panel=details]");
  assert.equal(await page.inputValue("#gwCdPublicMode"), "private");
  await page.selectOption("#gwCdPublicMode", "unlisted");
  const pending = page.waitForEvent("download");
  await tap("#gwCdExport");
  const download = await pending;
  const contents = require("node:fs").readFileSync(await download.path(), "utf8");
  const exported = JSON.parse(contents);
  assert.notEqual(exported.id, original.id);
  assert.deepEqual(exported.geometries.boundary, original.geometries.boundary);
  await tap("#gwCdSave");
  await page.waitForFunction(() => !document.getElementById("gwCdSave").disabled);
  await tap("[data-panel=map]");
  assert.equal(await features(), 0);
  await tap("#gwCdJoin");
  await wait();
  assert.equal(await features(), 3);
  await tap("#gwCdClose");
  await enter(false);
  await page.waitForFunction(() => window.GridWildSurveyLayer.getMapFeatures().length === 3);
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await page.waitForSelector("#gwHereImmersiveViewport");
  assert.equal(await features(), 3);
  await page.evaluate(() => window.GridWildQuests.openSurveyExplorer());
  await tap(".gwSurveyVisibilityBtn");
  await wait();
  assert.equal(await features(), 0);
  await page.evaluate(() => {
    const api = window.GridWildSurveyLayer;
    api.setSurveyViewEnabled(false);
    api.setSurveyViewEnabled(true);
  });
  assert.equal(await features(), 0);
  fail = true;
  await tap(".gwSurveyVisibilityBtn");
  await wait();
  assert.equal(await features(), 0);
  fail = false;
  await tap(".gwSurveyVisibilityBtn");
  await wait();
  assert.equal(await features(), 3);
  await tap(".gwSurveyJoinBtn");
  await wait();
  assert.equal(await features(), 0);
  await enter(false, "/?survey=" + row.id + "&debug=1");
  await page.waitForSelector("#gwSurveyInfoJoin");
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (link) => {
          window.testLink = link;
        }
      }
    })
  );
  await tap("#gwSurveyInfoShare");
  await wait();
  assert.equal(await page.evaluate(() => new URL(window.testLink).search), "?survey=" + row.id);
  assert.equal(await page.evaluate(() => new URL(window.testLink).pathname), "/open/");
  await tap("#gwSurveyInfoJoin");
  await wait();
  assert.equal(await features(), 3);
  await tap("#gwSurveyGenerate");
  await page.waitForSelector('[data-quest-status-id="survey-quest"]');
  assert.equal(quest.recipe.surveyId, row.id);
  assert.equal(quest.recipe.target.cellKey, "-1400000,770000");
  const matched = await page.evaluate(() => {
    const q = window.__gwState.quests[0],
      { lat, lng } = q.recipe.target;
    const obs = {
      id: 1,
      observed_on: "2024-01-01",
      iconic_taxon_name: "Plantae",
      lat,
      lng,
      accuracy: 11,
      hasPhoto: true
    };
    window.GridWildQuestObservations.getObservations = () => [
      obs,
      { ...obs, id: 2, iconic_taxon_name: "Fungi" },
      { ...obs, id: 3, lng: lng - 0.00006 },
      { ...obs, id: 4, observed_on: "2021-11-11" }
    ];
    return window.GridWildQuestEvidence.getCandidatesForQuest(q).map((o) => o.id);
  });
  assert.deepEqual(matched, [1]);
  await tap("#gwQuestEmbarkBtn");
  await page.waitForFunction(
    () => window.GridWildQuestLayer?.getActiveQuest()?.id === "survey-quest"
  );
  assert.equal(
    await page.evaluate(() => window.GridWildQuestLayer.getActiveQuest().recipe.target.cellKey),
    quest.recipe.target.cellKey
  );
  await enter(false);
  await page.evaluate(async () => {
    await window.ensureGridWildSurveyDataLoaded();
    window.GridWildQuests.openSurveyExplorer();
  });
  await tap(".gwSurveyExplorerRow>span:first-child");
  await tap("#gwSurveyInfoEdit");
  await tap("[data-panel=details]");
  await file("export.json", contents);
  await page.waitForFunction(() => document.getElementById("gwCdPublicMode").value === "private");
  await tap("#gwCdSave");
  await wait();
  assert.notEqual(row.id, exported.id);
  assert.deepEqual(row.survey_json.geometries, exported.geometries);
  await tap("#gwCdClose");
  await page.evaluate((id) => window.GridWildQuests.openSurveyInfo(id), row.id);
  await tap("#gwSurveyInfoDelete");
  await tap("#gwQuestConfirmOkBtn");
  await wait();
  assert.equal(row, null);
  console.log(
    "Mobile JSON round trip, membership, visibility, failed sync, share link, quest, evidence filter and delete passed"
  );
}
async function checkPaint(page, requests) {
  const tap = (selector) => page.tap(selector);
  const action = (name) => tap(".gw-brush button:text-is('" + name + "')");
  const count = async () =>
    Number((await page.textContent(".gw-brush output")).split(" · ")[1].split(" ")[0]);
  const wait = () => page.waitForTimeout(160);
  const areaTool = async () => {
    await tap("[data-tool=area]");
    await wait();
  };
  const save = async () => {
    await tap("#gwCdSave");
    await page.waitForFunction(
      () => document.querySelector("#gwCdSaveStatus").textContent === "Saved to GridWild"
    );
    return requests.at(-1).survey;
  };
  await tap("#btnInfo");
  await tap("#gwFieldSurveyBuilderBtn");
  await tap("[data-panel=details]");
  await page.fill("#gwCdName", "Painted meadow");
  await tap("[data-panel=map]");
  await areaTool();
  const session = await page.context().newCDPSession(page);
  const finger = (type, x) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 287 }] : [] });
  await finger("touchStart", 60);
  await finger("touchMove", 280);
  await finger("touchEnd");
  await wait();
  const full = await count();
  assert.ok(full > 3, "A quick swipe must include the intervening squares");
  await action("Erase");
  await page.touchscreen.tap(160, 287);
  await wait();
  assert.equal(await count(), full - 1);
  await action("Undo");
  assert.equal(await count(), full);
  await action("Redo");
  assert.equal(await count(), full - 1);
  await action("Pan");
  await page.touchscreen.tap(170, 330);
  assert.equal(await count(), full - 1);
  await page.setViewportSize({ width: 844, height: 390 });
  await wait();
  assert.ok(await page.locator(".gw-brush").evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.equal(await count(), full - 1);
  await action("Done");
  await saveArea(page, "boundary");
  await page.setViewportSize({ width: 390, height: 844 });
  await wait();
  await tap("[data-action=repaint]");
  await wait();
  assert.equal(await count(), full - 1);
  await page.touchscreen.tap(230, 450);
  await action("Cancel");
  for (const kind of ["dense", "exclusion"]) {
    await areaTool();
    await page.touchscreen.tap(100, 287);
    await page.touchscreen.tap(235, 287);
    await action("Erase");
    await page.touchscreen.tap(235, 287);
    await wait();
    assert.equal(await count(), 1);
    await action("Done");
    await saveArea(page, kind);
  }
  await tap("[data-action=cancel]");
  await tap("#gwCdUndo");
  await tap("#gwCdRedo");
  const survey = await save();
  const g = survey.geometries;
  assert.equal(g.boundary[0].gridCells.length, full - 1);
  assert.equal(g.denseZones[0][0].gridCells.length, 1);
  assert.deepEqual(g.exclusions, g.denseZones);
  await tap("[data-panel=objects]");
  await page
    .locator(".gw-cd-object-list button")
    .filter({ hasText: /^Boundary/ })
    .first()
    .tap();
  await tap("[data-action=edit]");
  await page.fill("#gwGeomLabel", "Meadow edge");
  await page.fill("#gwGeomLineColor", "#acbfef");
  await page.selectOption("#gwGeomType", "dense");
  await tap("#gwGeomEditSave");
  const moved = (await save()).geometries;
  assert.deepEqual(moved.boundary, []);
  assert.deepEqual(moved.denseZones, [...g.denseZones, g.boundary]);
  assert.equal(moved.labels.denseZones[1], "Meadow edge");
  assert.equal(moved.styles.denseZones[1].lineColor, "#acbfef");
  await tap("[data-action=edit]");
  await page.selectOption("#gwGeomType", "boundary");
  await tap("#gwGeomEditSave");
  const restored = (await save()).geometries;
  assert.deepEqual(restored.boundary, g.boundary);
  assert.deepEqual(restored.denseZones, g.denseZones);
  assert.deepEqual(restored.labels.denseZones, g.labels.denseZones);
  assert.equal(restored.labels.boundary, "Meadow edge");
  assert.equal(restored.styles.boundary.lineColor, "#acbfef");
  await tap("#gwCdClose");
  await page.evaluate((id) => window.GridWildSurveyDesigner.openExisting(id), survey.id);
  await page.waitForTimeout(350);
  await repaintBoundary(page);
  await wait();
  assert.equal(await count(), full - 1);
  await action("Cancel");
  await tap("#gwCdPreview");
  const area = page.locator('.gw-plan-viewport [data-layer="survey-boundary"] [data-area]');
  assert.equal((await area.getAttribute("d")).split("M").length, 3);
  await tap("[data-back]");
  await tap("[data-panel=objects]");
  await page.locator(".gw-cd-object-list button").filter({ hasText: "Dense" }).first().tap();
  await tap("[data-action=repaint]");
  await wait();
  await page.touchscreen.tap(65, 215);
  await wait();
  assert.equal(await count(), 2);
  await action("Done");
  const updated = (await save()).geometries;
  assert.equal(updated.denseZones.length, 1);
  assert.equal(updated.denseZones[0][0].gridCells.length, 2);
  assert.deepEqual(updated.boundary, g.boundary);
  await tap("#gwCdClose");
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.evaluate((id) => window.GridWildSurveyDesigner.openExisting(id), survey.id);
  await page.waitForTimeout(350);
  await page
    .locator('#gwSurveyDesignerMap .leaflet-overlay-pane path[stroke="#acbfef"]')
    .first()
    .evaluate((el) => {
      el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
  await page.click("#gwCdRepaint");
  await wait();
  assert.equal(await count(), full - 1);
  await page.mouse.move(620, 330);
  await page.mouse.down();
  await page.mouse.move(740, 330);
  await page.mouse.up();
  await wait();
  assert.ok((await count()) > full - 1);
  await page.click(".gw-brush button:text-is('Done')");
  await page.click("#gwCdRepaint");
  await page.click(".gw-brush button:text-is('Cancel')");
  // Render the saved survey as a joined overlay, with a detached hollow block.
  const rendered = await page.evaluate((id) => {
    const state = window.__gwState;
    const cells = state.surveys.find((row) => row.id === id).survey_json.geometries.boundary[0]
      .gridCells;
    const [ix, iy] = cells[0];
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++) {
        if (x || y) cells.push([ix + x, iy + 5 + y]);
      }
    state.playerSurveys = [{ survey_id: id, joined: true, visible: true }];
    state.showSurveyView = true;
    const toggle = document.getElementById("toggleSurveyView");
    if (toggle) toggle.checked = true;
    window.GridWildSurveyLayer.render();
    return window.GridWildSurveyLayer.getMapFeatures().map((row) => [row.kind, row.points.length]);
  }, survey.id);
  assert.deepEqual(rendered, [
    ["boundary", 4],
    ["exclusion", 1],
    ["dense", 2]
  ]);
  console.log(
    "Touch painting, erasing, undo, pan, cancel, three area types, save, reopen, 3D and repaint passed"
  );
}
async function checkCamera(page, enter) {
  const tap = (s) => page.tap(s);
  await enter(true);
  await page.evaluate(() => {
    const api = window.GridWildHereSvg;
    const project = api.projection;
    api.projection = (world, view) => {
      const result = project(world, view);
      if (view.cameraBounds) {
        window.planner = {
          center: window.map.options.crs.unproject(window.L.point(
            result.focus.ix * world.gridSizeM, result.focus.iy * world.gridSizeM)),
          yaw: view.headingDeg, pitch: view.pitchDeg, zoom: view.zoom,
          pixels: result.focal * view.screenScale / result.cameraDepth
        };
      }
      return result;
    };
    const mount = window.GridWildSurveyView.mount;
    window.GridWildSurveyView.mount = (map) => {
      window.planningMap = map;
      return mount(map);
    };
    window.testView({ zoom: 1.4, pitch: 51 });
  });
  await page.waitForFunction(() => window.GridWildHerePanel.getSurveyCamera()?.pitchDeg === 51);
  const match3d = async () => {
    await page.waitForSelector(".gw-plan-viewport svg[role=img]");
    await page.waitForFunction(() => !!window.planner);
    const result = await page.evaluate(() => {
      const hud = window.GridWildHerePanel.getSurveyCamera();
      const depth = window.GridWildHereSvg.cameraDepth(hud.cameraBounds, hud.zoom);
      const plan = window.planner;
      return {
        distance: window.L.latLng(hud.center).distanceTo(plan.center),
        scale: plan.pixels / (hud.focalPx * hud.zoom / depth),
        yaw: plan.yaw - hud.headingDeg,
        pitch: plan.pitch - hud.pitchDeg,
        zoom: plan.zoom - hud.zoom
      };
    });
    assert.ok(result.distance < 0.01 && Math.abs(result.scale - 1) < 0.001, JSON.stringify(result));
    assert.deepEqual([result.yaw, result.pitch, result.zoom], [0, 0, 0]);
  };
  await page.mouse.move(245, 370);
  await page.mouse.down();
  await page.mouse.move(130, 402, {steps: 6});
  await page.mouse.up();
  await page.waitForTimeout(300);
  await tap("#btnInfo");
  await tap("#gwFieldSurveyBuilderBtn");
  await match3d();
  await tap("#gwCdMinimize");
  await page.evaluate(() => {
    window.GridWildHerePanel.setImmersed(false);
    window.disableLocationLock();
    window.map.setView([38.912, -77.07], 18.25, { animate: false });
  });
  await page.waitForTimeout(550);
  await page.evaluate(() => { window.__gwCompassMapRotationDeg = -65; });
  await tap(".gw-cd-puck-main");
  await page.waitForSelector("#gwSurveyDesignerMap");
  const frame = await page.locator(".gw-cd-map").boundingBox();
  const x = frame.x + frame.width / 2, y = frame.y + frame.height / 2;
  const position = () => page.evaluate(() => {
    const map = window.planningMap;
    return [map.getZoom(), map.getCenter().distanceTo(window.map.getCenter())];
  });
  const [zoom, distance] = await position();
  assert.ok(zoom === 18.25 && distance < 1);
  await tap("[data-tool=asset]");
  await page.touchscreen.tap(x + 65, y + 31);
  const asset = await page.locator("#gwSurveyDesignerMap .leaflet-overlay-pane path").last().boundingBox();
  assert.ok(Math.abs(asset.x + asset.width / 2 - x - 65) < 3 &&
    Math.abs(asset.y + asset.height / 2 - y - 31) < 3, JSON.stringify(asset));
  await tap("[data-action=cancel]");
  await page.mouse.move(x, y - 80);
  await page.mouse.down();
  await page.mouse.move(x + 60, y - 80, {steps: 8});
  await page.waitForTimeout(160);
  await page.mouse.up();
  const moved = await page.locator("#gwSurveyDesignerMap .leaflet-overlay-pane path").last().boundingBox();
  assert.ok(Math.abs(moved.x - asset.x - 60) < 3 && Math.abs(moved.y - asset.y) < 3, JSON.stringify(moved));
  await tap("[data-tool=area]");
  await page.waitForSelector(".gw-brush-grid");
  await page.touchscreen.tap(x - 75, y - 45);
  await page.waitForTimeout(180);
  assert.match(await page.textContent(".gw-brush output"), /1 square\b/);
  await tap(".gw-brush button:text-is('Done')");
  await saveArea(page, "boundary");
  const square = await page.locator("#gwSurveyDesignerMap .leaflet-overlay-pane path[fill-rule=evenodd]").first().boundingBox();
  assert.ok(square && x - 75 >= square.x && x - 75 <= square.x + square.width &&
    y - 45 >= square.y && y - 45 <= square.y + square.height, JSON.stringify(square));
  await tap("#gwCdMinimize");
  await page.evaluate(() => {
    window.planner = null;
    window.document.getElementById("gwHudViewSwitch").click();
    window.testView({zoom:0.46,pitch:32});
  });
  await page.waitForTimeout(500);
  await tap(".gw-cd-puck-main");
  await match3d();
  await page.waitForSelector(".gw-plan-objects [data-object=asset]");
  console.log("HUD projection, rotated asset placement, painting, panning and restores in both modes passed");
}
async function checkPhone(page, enter, requests) {
  const tap = (selector) => page.tap(selector);
  const tool = async (name) => {
    const area = ["boundary", "dense", "exclusion"].includes(name);
    await tap("[data-tool=" + (area ? "area" : name) + "]");
    if (area) await tap(".gw-brush button:text-is('Outline')");
  };
  const action = (name) => tap("[data-action=" + name + "]");
  const panel = (name) => tap("[data-panel=" + name + "]");
  const pause = () => page.waitForTimeout(250);
  const point = (x, y) => page.touchscreen.tap(x, y);
  const corners = page.locator('#gwSurveyDesignerMap .leaflet-overlay-pane path[stroke="#ffffff"]');
  const counts = () => page.locator("#gwCdRight .gw-cd-stat b").allTextContents();
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await pause();
  };
  const hud = () =>
    page.evaluate(() => [
      window.map.getCenter(),
      window.map.getZoom(),
      window.__gwState.lockToLocation,
      window.GridWildSelectionTool?.getSelection()?.signature,
      window.GridWildHerePanel.isImmersed(),
      window.testCamera()
    ]);
  const checkMap = async () => {
    const rect = await page.locator("#gwSurveyDesignerMap").boundingBox();
    assert.ok(rect?.width > 275 && rect.height > 200, JSON.stringify(rect));
    assert.ok(
      await page.evaluate(() =>
        document
          .querySelector(".gw-survey-designer")
          .contains(document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2))
      )
    );
  };
  async function field() {
    await tap("#btnInfo");
    await tap("#gwFieldSurveyBuilderBtn");
    await pause();
  }
  async function quest() {
    await tap("#btnQuest");
    await tap("#gwExploreSurveysBtn");
    await tap("#gwNewSurveyBtn");
    await pause();
  }
  await enter();
  await page.evaluate(() => window.testView({ yaw: 42, zoom: 1.4, pitch: 51 }));
  await field();
  await tap(".gw-plan-preview [data-back]");
  await checkMap();
  const original = await hud();
  await tap("#gwCdFind");
  assert.equal(await page.locator("#gwLocationPickerGoBtn").count(), 0);
  const picker = page.locator("#gwLocationPickerMap");
  const start = await page.inputValue("#gwLocationPickerInput");
  await picker.tap({ position: { x: 75, y: 80 } });
  assert.notEqual(await page.inputValue("#gwLocationPickerInput"), start);
  await tap("#gwLocationPickerUseSelectedBtn");
  await pause();
  await panel("details");
  await page.fill("#gwCdName", "Garden walk");
  await page.fill("#gwCdDescription", "Test only");
  await page.selectOption("#gwCdPublicMode", "unlisted");
  await page.selectOption("#gwCdTimeRange", "custom");
  await page.fill("#gwCdStart", "2026-12-25");
  await page.fill("#gwCdEnd", "2026-12-27");
  await page.selectOption("#gwCdTargetTaxon", "Insecta");
  await panel("map");
  await tool("path");
  await point(140, 252);
  assert.ok(await page.isDisabled("[data-action=finish]"));
  await action("cancel");
  await tool("boundary");
  for (const [x, y] of [
    [55, 210],
    [325, 210],
    [325, 575],
    [55, 575]
  ])
    await point(x, y);
  await tap("#gwCdUndo");
  await tap("#gwCdUndo");
  assert.ok(await page.isDisabled("[data-action=finish]"));
  await tap("#gwCdRedo");
  await tap("#gwCdRedo");
  await action("finish");
  await saveArea(page, "boundary");
  assert.equal(await corners.count(), 4);
  await point(55, 210);
  await point(64, 233);
  await action("insert");
  await point(180, 190);
  assert.equal(await corners.count(), 5);
  await point(180, 190);
  await action("remove");
  assert.equal(await corners.count(), 4);
  await action("edit");
  await page.fill("#gwGeomLabel", "My garden");
  await page.fill("#gwGeomLineWeight", "5");
  await page.fill("#gwGeomFillOpacity", "0.3");
  await tap("#gwGeomEditSave");
  await tap("#gwCdMinimize");
  await resize(844, 390);
  await tap(".gw-cd-puck-main");
  await tap(".gw-plan-preview [data-back]");
  await pause();
  await checkMap();
  assert.equal(await corners.count(), 4);
  await action("edit");
  await tap("#gwGeomEditCancel");
  await resize(390, 844);
  console.log("3D entry, location, details, touch vertices, minimize and rotation passed");
  for (const [name, points] of [
    [
      "path",
      [
        [90, 310],
        [285, 330]
      ]
    ],
    [
      "dense",
      [
        [195, 390],
        [275, 390],
        [255, 450]
      ]
    ],
    [
      "exclusion",
      [
        [90, 393],
        [158, 390],
        [143, 443]
      ]
    ]
  ]) {
    await tool(name);
    for (const [x, y] of points) await point(x, y);
    await action("finish");
    if (name !== "path") await saveArea(page, name);
    await point(...points[0]);
    assert.ok(await page.isDisabled("[data-action=remove]"));
    await action("cancel");
  }
  await tool("asset");
  await point(240, 410);
  await action("move");
  await point(195, 350);
  await action("edit");
  await page.fill("#gwAssetEditName", "Station one");
  await page.selectOption("#gwAssetEditType", "camera_trap");
  await page.selectOption("#gwAssetEditIcon", { index: 1 });
  await page.fill("#gwAssetEditInstructions", "By the gate");
  await tap("#gwAssetEditSave");
  await panel("details");
  assert.equal(await page.locator("#gwCdAddAsset").count(), 0);
  await checkMap();
  const target = await page.locator("#gwSurveyDesignerMap").boundingBox();
  const form = await page.locator(".gw-cd-left").boundingBox();
  assert.ok(target.y + target.height <= form.y + 1);
  assert.ok(
    await page.locator("#gwSurveyDesignerMap").evaluate((map) => {
      const r = map.getBoundingClientRect();
      return map.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })
  );
  await panel("map");
  await tool("asset");
  await point(135, 320);
  await pause();
  assert.equal(await page.textContent(".gw-cd-station-label"), "Station 2");
  const marker = await page
    .locator("#gwSurveyDesignerMap .leaflet-overlay-pane path")
    .last()
    .boundingBox();
  assert.ok(Math.abs(marker.x + marker.width / 2 - 135) < 2);
  assert.ok(Math.abs(marker.y + marker.height / 2 - 320) < 2);
  await action("delete");
  await tap("#gwCdUndo");
  assert.equal((await counts())[4], "2");
  await tap("#gwCdRedo");
  assert.deepEqual(await counts(), ["1", "1", "1", "1", "1"]);
  await tap("#gwCdClear");
  assert.deepEqual(await counts(), ["0", "0", "0", "0", "0"]);
  await tap("#gwCdUndo");
  await panel("objects");
  await page.locator(".gw-cd-object-list button").filter({ hasText: "My garden" }).tap();
  await tap("#gwCdSave");
  await page.waitForFunction(
    () => document.querySelector("#gwCdSaveStatus").textContent === "Saved to GridWild"
  );
  const survey = requests.at(-1).survey,
    g = survey.geometries;
  assert.deepEqual(
    [survey.name, survey.description, survey.publicMode, survey.timeRange, survey.targetTaxon],
    ["Garden walk", "Test only", "unlisted", "custom", "Insecta"]
  );
  assert.ok(survey.locality);
  assert.equal(g.boundary.length, 4);
  assert.equal(g.styles.boundary.lineWeight, 5);
  assert.equal(g.labels.boundary, "My garden");
  assert.equal(g.styles.boundary.fillOpacity, 0.3);
  assert.equal(g.assets[0].name, "Station one");
  assert.equal(g.assets[0].instructions, "By the gate");
  assert.equal(g.assets[0].type, "camera_trap");
  assert.ok(g.assets[0].icon);
  await tap("#gwCdClose");
  const returned = await hud();
  // Leaflet rounds to map pixels on screen rotation.
  assert.ok(
    await page.evaluate(
      ([before, after]) => window.map.distance(before, after) < 0.25,
      [original[0], returned[0]]
    )
  );
  assert.deepEqual(returned.slice(1), original.slice(1));
  console.log(
    "Nested objects, movement, editing, deletion, clearing, undo, save and HUD state passed"
  );
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [899, 900],
    [901, 900],
    [1366, 850]
  ]) {
    await resize(w, h);
    await page.evaluate((id) => window.GridWildSurveyDesigner.openExisting(id), survey.id);
    await pause();
    await checkMap();
    assert.deepEqual(await counts(), ["1", "1", "1", "1", "1"]);
    await tap("#gwCdClose");
  }
  await resize(844, 390);
  await enter();
  await quest();
  await tap(".gw-plan-preview [data-back]");
  await checkMap();
  await panel("details");
  const landscape = await page.locator("#gwSurveyDesignerMap").boundingBox();
  assert.ok(landscape.width > 300 && landscape.height > 200);
  assert.ok(
    landscape.x + landscape.width <= (await page.locator(".gw-cd-left").boundingBox()).x + 1
  );
  await panel("map");
  await tap("#gwCdClose");
  await enter(false);
  await page.evaluate(() => {
    window.__gwState.lockToLocation = false;
    window.map.setView([38.9084, -77.0711], 17, { animate: false });
    window.GridWildSelectionTool.setSelectionFromCells([window.GridWildGrid.centerCell()], {
      toast: false
    });
  });
  await quest();
  await checkMap();
  const home = await hud();
  assert.ok(home[3]);
  await tool("path");
  await point(165, 155);
  await point(351, 233);
  await action("finish");
  await tap("#gwCdMinimize");
  await tap(".gw-cd-puck-main");
  await action("delete");
  await tap("#gwCdClose");
  await tap("#gwQuestConfirmCancelBtn");
  await tap("#gwCdClose");
  await tap("#gwQuestConfirmOkBtn");
  assert.deepEqual(await hud(), home);
  await resize(390, 844);
  await enter(false);
  await page.evaluate(() => {
    window.__gwState.lockToLocation = false;
    window.map.setView([38.9084, -77.0711], 17, { animate: false });
  });
  await field();
  await checkMap();
  await tap("#gwCdFind");
  const [lat, lng] = (await page.inputValue("#gwLocationPickerInput")).split(",").map(Number);
  assert.ok(Math.abs(lat - 38.9084) < 0.00001 && Math.abs(lng + 77.0711) < 0.00001);
  await tap("#gwLocationPickerCloseBtn");
  await tap("#gwCdClose");
  console.log("Reopen at five viewport sizes and both entry points from both HUDs passed");
}
async function checkPreview(page, svg) {
  const tap = (s) => page.tap(s);
  const host = ".gw-plan-viewport ";
  const open = async () => {
    if (await page.isVisible("#gwCdPreview")) await tap("#gwCdPreview");
    await page.waitForSelector(host + 'svg[role="img"]');
    assert.equal(await page.locator(host + "canvas").count(), svg ? 0 : 1);
  };
  const state = () =>
    page.evaluate(() =>
      JSON.stringify([
        window.map.getCenter(),
        window.map.getZoom(),
        window.testCamera(),
        window.__gwState.lockToLocation,
        window.__gwState.playerSurveys,
        window.__gwState.surveys,
        window.GridWildSurveyLayer.getMapFeatures().length,
        window.GridWildSurveyDrafts.list()
      ])
    );
  const before = await state();
  await page.evaluate(() => {
    const api = window.GridWildSurveyLayer;
    const read = api.getMapFeatures;
    api.getMapFeatures = () => [
      ...read(),
      {
        survey: { id: "joined", name: "Joined only" },
        kind: "asset",
        asset: { name: "Hidden pin" },
        point: window.L.latLng(38.926, -77.037)
      }
    ];
    for (const name of [
      "setSurveyState",
      "join",
      "leave",
      "show",
      "hide",
      "setSurveyViewEnabled"
    ]) {
      api[name] = () => {
        throw Error("Unexpected change to a live survey");
      };
    }
    window.GridWildPreviewHeights = (origin) => (x, y) =>
      50 + (x - origin.ix) * 0.5 + (y - origin.iy) * 0.35;
    const at = (x, y) => ({ lat: 38.926 + y * 0.00005, lng: -77.037 + x * 0.00006 });
    const ring = (r) => [at(-r, -r), at(r, -r), at(r, r), at(-r, r)];
    const coords = (r) => [...ring(r), ring(r)[0]].map((p) => [p.lng, p.lat]);
    window.sampleSurvey = {
      id: "draft-only",
      name: "Unpublished",
      publicMode: "private",
      geometries: {
        boundary: [
          ...ring(7),
          {
            source: "geojson_import",
            geojson: { type: "Polygon", coordinates: [coords(5), coords(3)] }
          }
        ],
        paths: [[at(-4, -2), at(4, 2)]],
        denseZones: [ring(2)],
        exclusions: [ring(1)],
        assets: [
          { ...at(0, 0), name: "Station A", icon: "A" },
          { ...at(0, 0), name: "Station B", icon: "B" }
        ],
        labels: {
          paths: ["Stream walk"],
          boundary: "Meadow",
          denseZones: ["Nest zone"],
          exclusions: ["Keep out"]
        }
      }
    };
    window.restoreSurveyRead = () => {
      api.getMapFeatures = read;
    };
    window.GridWildSurveyDesigner.open(window.sampleSurvey);
  });
  await page.waitForTimeout(260);
  await tap('[data-panel="details"]');
  await page.fill("#gwCdName", "Local edits");
  await tap('[data-panel="map"]');
  if (!svg) {
    await page.waitForSelector(host + '[data-layer="survey-route"]');
    await tap("[data-back]");
  }
  await open();
  assert.equal(await page.textContent(".gw-plan-preview strong"), "Local edits");
  for (const key of ["boundary", "route", "dense", "exclusion", "asset"]) {
    assert.ok(await page.locator(host + '[data-layer="survey-' + key + '"]').count());
  }
  assert.equal(await page.locator(host + '[data-layer="survey-asset"]').count(), 2);
  assert.equal(await page.locator(host + '[data-layer="path-ribbon"]').count(), 0);
  assert.equal(
    await page.locator(host + '[data-layer="survey-route"]').getAttribute("aria-label"),
    "Stream walk"
  );
  const area = page.locator(host + '[aria-label="Imported outline"] [data-area]');
  assert.equal(await area.getAttribute("fill-rule"), "evenodd");
  assert.equal((await area.getAttribute("d")).split("M").length, 3);
  const pin = page.locator(host + '[aria-label="Station B"] circle');
  const insideHole = await pin.evaluate((el) => {
    const area = el.ownerSVGElement.querySelector('[aria-label="Imported outline"] [data-area]');
    return !area.isPointInFill(new DOMPoint(el.cx.baseVal.value, el.cy.baseVal.value));
  });
  assert.ok(insideHole);
  const line = page.locator(host + '[data-layer="survey-route"] [data-stroke]');
  const initial = await line.getAttribute("d");
  await tap('[data-zoom="1.25"]');
  await page.waitForTimeout(180);
  assert.notEqual(await line.getAttribute("d"), initial);
  await tap("[data-fit]");
  await page.waitForTimeout(180);
  assert.equal(await line.getAttribute("d"), initial);
  const box = await pin.boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector(".gw-plan-objects [data-object=asset]");
  assert.equal(await page.locator(".gw-plan-objects [data-object=asset]").count(), 2);
  assert.equal(await page.locator(".gw-plan-objects").getByText("Imported outline").count(), 0);
  await page.locator(".gw-plan-objects").getByText("Station B").tap();
  await tap('[data-place="edit"]');
  assert.equal(await page.inputValue("#gwAssetEditName"), "Station B");
  await tap("#gwAssetEditCancel");
  assert.ok(await page.isVisible(".gw-plan-viewport"));
  await tap("[data-back]");
  await tap('[data-action="edit"]');
  assert.equal(await page.inputValue("#gwAssetEditName"), "Station B");
  await tap("#gwAssetEditCancel");
  assert.equal(await page.inputValue("#gwCdName"), "Local edits");
  await page.evaluate(() => {
    window.GridWildSurveyDesigner.close();
    const survey = window.sampleSurvey;
    survey.geometries.assets = Array.from({ length: 26 }, (_, i) => ({
      lat: 38.926,
      lng: -77.037,
      name: "Station " + i
    }));
    window.GridWildSurveyDesigner.open(survey);
  });
  await open();
  assert.match(await page.textContent(".gw-plan-notice"), /limits/);
  assert.equal(await page.locator(host + "[data-layer=survey-asset]").count(), 24);
  await tap("[data-back]");
  await tap("#gwCdClose");
  await page.evaluate(() => window.restoreSurveyRead());
  await page.evaluate(() => window.GridWildSurveyDesigner.open());
  const count = () => page.locator("#gwCdRight .gw-cd-stat b").last().textContent();
  const place = async (mode, dx) => {
    await tap("[data-place=" + mode + "]");
    await page.waitForTimeout(210);
    const box = await page.locator(".gw-plan-viewport").boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2 + dx, box.y + box.height * 0.55);
    await page.waitForSelector('[data-place="move"]');
    await page.waitForTimeout(240);
    assert.ok(await page.isVisible('[data-place="move"]'));
  };
  await open();
  await tap("[data-panel=details]");
  await page.waitForTimeout(220);
  assert.ok((await page.locator(".gw-plan-viewport").boundingBox()).height > 180);
  await place("asset", 25);
  assert.equal(await count(), "1");
  assert.equal(await page.textContent(".gw-cd-station-label"), "Marker post 1");
  assert.ok(await page.locator(host+"[data-layer=survey-asset] polygon").count()>0);
  await place("move", 48);
  assert.equal(await count(), "1");
  await tap("[data-place=deselect]");
  await tap("[data-place=asset]");
  await tap("[data-place=cancel]");
  assert.equal(await count(), "1");
  await place("asset", -55);
  assert.equal(await count(), "2");
  await tap("[data-back]");
  await tap('[data-action="cancel"]');
  await tap("#gwCdUndo");
  assert.equal(await count(), "1");
  await page.evaluate(() => window.GridWildSurveyDesigner.close());
  assert.equal(await state(), before);
  console.log(
    (svg ? "SVG" : "WebGL") +
      " survey preview, holes, overlapping taps, draft state and limits passed"
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
