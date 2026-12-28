/* global CustomEvent,document,window */
const { chromium } = require("playwright-core");
const { createServer } = require("./walk-simulator/server");
const { fixture, alice, bob } = require("./test-vistas");
const assert = require("node:assert/strict");
async function test() {
  const tiles = process.env.GW_WALK_MAP === "1";
  const db = await fixture(),
    server = createServer(),
    errors = [];
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    headless: true
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port + "/";
  let page;
  async function launch(owner, link = "") {
    page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true
    });
    page.setDefaultTimeout(8500);
    if (tiles) await page.addInitScript(() => { window.GridWildPreviewTerrain = "us"; });
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await page.route("**/*", async (route) => {
      const req = route.request();
      if (!req.url().startsWith(url) || (!tiles && req.url().includes("/map-data/")))
        return route.abort();
      if (req.url().endsWith("/vistas")) {
        const payload = req.postDataJSON();
        try {
          return await route.fulfill({ json: await db.run(owner, payload) });
        } catch (e) {
          console.error(e.message);
          return route.fulfill({ status: e.statusCode || 500, json: { error: e.message } });
        }
      }
      return route.continue();
    });
    await page.goto(url + link, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.GridWildHerePanel && window.__gwState.bootstrapReady);
    await page.evaluate((id) => {
      window.GridWildAPI.getPlayerId = () => id;
      window.GridWildAccount.isSignedIn = () => !!id;
    }, owner);
  }
  const get = () => page.evaluate(() => window.GridWildVistaMap.capture());
  const set = (v) => page.evaluate((data) => window.GridWildVistaMap.restore(data), v);
  const open = async () => {
    await page
      .locator("#gwVistas")
      .evaluate((el) => el.dispatchEvent(new CustomEvent("gwTourHighlight", { bubbles: true })));
    await page.locator("#gwVistas").tap();
    await page.waitForSelector(".vs-capture");
  };
  const tap = async (a) =>
    page
      .locator('#sheetVistas [data-v="' + a + '"]')
      .first()
      .tap();
  const shot = async (name) => {
    if (process.env.GW_SCREENSHOTS)
      await page.screenshot({ path: ".netlify/vistas-" + name + ".png" });
  };
  const ready = () =>
    page.waitForFunction(
      () =>
        document.querySelector("#sheetVistas [role=status]")?.textContent !== "Loading Vistas…" &&
        !!document.querySelector(".vs-list")
    );
  try {
    await launch(alice);
    if (tiles) {
      await page.waitForFunction(
        () =>
          window.GridWildOsmFeaturesLayer.getFeatures({ includeClippedBasemapPolygons: true })
            .places.length > 0,
        null,
        { timeout: 30000 }
      );
      await page.waitForTimeout(1400);
      await open();
      await ready();
      await page.waitForSelector(".vs-capture img");
      await shot("live-2d");
      await tap("new");
      await tap("save");
      await ready();
      await page.locator("#sheetVistas [data-close-sheet]").tap();
      await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
      await page.waitForFunction(() => window.GridWildHerePanel.getSurveyCamera());
      await page.waitForTimeout(1300);
      await open();
      await ready();
      await page.waitForSelector(".vs-capture img");
      await tap("new");
      await tap("save");
      await ready();
      await page.waitForSelector(".vs-list article:nth-child(2) img");
      await page.waitForSelector(".vs-list article:first-child img");
      await shot("live-cards");
      assert.equal(db.files.size, 2);
      await page.locator("#sheetVistas [data-close-sheet]").tap();
      // Stay in 3D with GPS in DC. Both remote Vistas previously showed
      // heat alone because the previous archive claimed the new bounds.
      const start = await get();
      await page.evaluate(() => {
        const setView = window.L.Map.prototype.setView;
        window.L.Map.prototype.setView = function (...args) {
          if (this.getContainer().id === "gwOverviewMap") window.testInset = this;
          return setView.apply(this, args);
        };
      });
      for (const [lat, lng] of [[37.80507, -122.453], [25.38225, -80.60765]]) {
        const previous = await page.evaluate(() => window.GridWildOsmBasemap.url());
        await set({ ...start, lat, lng, zoom: 17, span: 101, cameraZoom: 0.64 });
        await page.waitForFunction(({ lat, lng, previous }) => {
          const url = window.GridWildOsmBasemap.url();
          const info = window.GridWildOsmFeaturesLayer.getCacheStatus().basemapPmtiles;
          const world = window.GridWildHerePanel.getVistaScene()?.world;
          const inset = window.testInset;
          return url && url !== previous && info.sourceUrl === url &&
            world?.elevation?.detailed && world.trails.length && world.water.length &&
            inset?.getCenter().equals([lat, lng]) &&
            inset.getContainer().querySelector(".leaflet-tile-loaded") !== null;
        }, { lat, lng, previous }, { timeout: 30000 });
      }
      assert.deepEqual(errors, []);
      console.log("Saved local postcards and loaded Crissy Field and Everglades terrain, map and inset");
      return;
    }
    // Use a deterministic public tile and a private overlay in the offline
    // simulator. Only the public tile should survive the JPEG composite.
    await page.evaluate(() => {
      const tile = document.createElement("canvas");
      tile.className = "leaflet-tile leaflet-tile-loaded";
      tile.width = 390;
      tile.height = 844;
      const ctx = tile.getContext("2d");
      ctx.fillStyle = "#659463";
      ctx.fillRect(0, 0, 390, 844);
      ctx.fillStyle = "#93b7ba";
      ctx.fillRect(0, 0, 88, 844);
      window.map.getPane("tilePane").append(tile);
      const marker = tile.cloneNode();
      marker.getContext("2d").fillStyle = "red";
      marker.getContext("2d").fillRect(0, 0, 390, 844);
      window.map.getPane("markerPane").append(marker);
      window.GridWildOsmFeaturesLayer.getFeatures = () => ({
        places: [{ tags: { name: "Rabaut Park" }, points: [window.map.getCenter()] }]
      });
    });
    const initial = await get();
    await open();
    await ready();
    assert.deepEqual(await get(), initial);
    await shot("gallery");
    await tap("new");
    await shot("edit");
    await tap("save");
    await ready();
    await page.waitForSelector(".vs-list article");
    const query = async () => (await db.run(alice, { action: "list", scope: "mine" })).items;
    const first = (await query())[0];
    assert.equal(first.visibility, "private");
    assert.equal(first.preview, true);
    assert.equal(first.title, "Rabaut Park");
    const sample = await page
      .locator(".vs-list img")
      .first()
      .evaluate(async (img) => {
        await img.decode();
        const c = document.createElement("canvas").getContext("2d");
        c.drawImage(img, 0, 0, 100, 80);
        return Array.from(c.getImageData(50, 40, 1, 1).data);
      });
    assert.ok(sample[1] > sample[0] && sample[1] > sample[2], sample.join(","));
    await tap("menu");
    await tap("refresh");
    await tap("picture");
    await ready();
    assert.deepEqual((await query())[0].view_state, first.view_state);
    assert.equal(db.files.size, 1);
    await tap("menu");
    await tap("edit");
    await page.fill("#sheetVistas textarea", "Notes <b>test</b>");
    await page.selectOption("#sheetVistas [name=visibility]", "public");
    await tap("save");
    await ready();
    assert.deepEqual((await query())[0].view_state, first.view_state);
    await page.locator("#sheetVistas [data-close-sheet]").tap();
    await set({ ...initial, bearing: 45, lens: "dominantlife" });
    await page.waitForFunction(() => window.__gwCompassMapRotationDeg === -45);
    const samePlace = await get();
    assert.equal(samePlace.lens, "dominantlife");
    assert.equal(samePlace.lat, initial.lat);
    assert.equal(samePlace.bearing, 45);
    assert.equal(await page.evaluate(() => window.__gwState.lockToLocation), false);
    await page.evaluate(() => window.handleUserPositionUpdate(39, -77, true));
    assert.equal((await get()).lat, samePlace.lat);
    await page.evaluate(() => {
      window.__gwFilters.onlyMe = true;
    });
    assert.equal(await page.evaluate(() => window.GridWildVistaMap.capture().onlyMe), undefined);
    const view = {
      ...initial,
      lat: 38.9253,
      lng: -77.0367,
      mode: "3d",
      bearing: 133,
      pitch: 36,
      cameraZoom: 0.41,
      lens: "richness",
      seasonal: true,
      taxa: ["Aves"]
    };
    await set(view);
    await page.waitForFunction(
      () => window.GridWildHerePanel.getSurveyCamera()?.headingDeg === 133
    );
    const actual = await get();
    assert.equal(actual.pitch, 36);
    assert.deepEqual(actual.taxa, ["Aves"]);
    assert.equal(actual.lens, "richness");
    await page.evaluate(() => {
      const renderer = window.GridWildHereSvg,
        original = renderer.render;
      renderer.render = (world, view, layer) => {
        if (view.walk?.following && !view.walk.point && !world.player) {
          if (
            view.presence ||
            view.discovery ||
            view.navigation ||
            world.patches.length ||
            world.questRegions.length ||
            world.features ||
            world.cells.some((c) => c.selected || c.fog)
          )
            throw Error("Private geometry in thumbnail");
          // Exercise both centerlines through the real SVG image decoder.
          // The offline map has no tunnel or highlighted path of its own.
          const roads = window.GridWildHereRoads.prepare(5)(p => ({ x: p.ix, y: p.iy }), "", 1);
          const parts = [{ a: { ix: 5, iy: 10 }, b: { ix: 50, iy: 10 } }];
          roads.add({ cls: "street", isTunnel: true }, "", parts, "M5 10L50 10", 0, false);
          roads.add({ cls: "trail" }, "", parts, "M5 10L50 10", 0, true);
          const markup = roads.render();
          if (markup.match(/data-center/g)?.length !== 2) throw Error("Missing road centerlines");
          window.checkedVistaPreview = true;
          return original(world, view, layer).replace("</svg>", markup + "</svg>");
        }
        return original(world, view, layer);
      };
    });
    await open();
    await ready();
    await page.waitForSelector(".vs-capture img");
    assert.ok(await page.evaluate(() => window.checkedVistaPreview));
    await tap("new");
    await tap("save");
    await ready();
    await page.waitForSelector(".vs-list article:nth-child(2) img");
    await shot("cards");
    const second = (await query())[0];
    assert.equal(second.preview, true);
    await page.locator(".vs-list article:nth-child(2) [data-v=open]").tap();
    await page.waitForFunction(() => !window.GridWildHerePanel.isImmersed());
    assert.equal((await get()).lens, first.view_state.lens);
    await page.waitForFunction(() => !window.__gwCompassMapRotationDeg);
    await page.locator("#gwVistaNotice [data-v=run]").tap();
    await page.waitForFunction(
      () => window.GridWildHerePanel.getSurveyCamera()?.headingDeg === 133
    );
    assert.equal((await get()).pitch, 36);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.GridWildHerePanel && window.__gwState.bootstrapReady);
    await page.evaluate((id) => {
      window.GridWildAPI.getPlayerId = () => id;
      window.GridWildAccount.isSignedIn = () => true;
    }, alice);
    await open();
    await ready();
    await tap("open");
    await page.waitForFunction(
      () => window.GridWildHerePanel.getSurveyCamera()?.headingDeg === 133
    );
    const reload = await get();
    for (const k of [
      "pitch",
      "cameraZoom",
      "zoom",
      "effectiveZoom",
      "span",
      "fov",
      "seasonal",
      "taxa",
      "lens",
      "bearing"
    ])
      assert.deepEqual(reload[k], actual[k], k);
    assert.ok(
      Math.abs(reload.lat - actual.lat) < 0.00001 && Math.abs(reload.lng - actual.lng) < 0.00001
    );
    console.log(
      "Saved and reopened 2D and 3D, edited metadata, returned, restored filters across reload"
    );
    // Move the camera after opening. The link and mail must restore the saved revision.
    await set({ ...actual, bearing: 210, lat: actual.lat + 0.001 });
    await page.waitForFunction(
      () => window.GridWildHerePanel.getSurveyCamera()?.headingDeg === 210
    );
    await page.locator("#gwVistaNotice [data-v=share]").tap();
    const panel = page.locator("#gwVistaShare");
    await panel.locator("input[type=search]").fill("bo");
    await panel.locator("select").selectOption(bob);
    await shot("share");
    await panel.locator("button[type=submit]").tap();
    await panel.getByText("Sent to @bob.").waitFor();
    await page.setViewportSize({ width: 320, height: 568 });
    await panel.locator("[data-create]").tap();
    await panel.locator("[readonly]").waitFor();
    const urlText = await panel.locator("[readonly]").inputValue();
    const sharedUrl = new URL(urlText);
    assert.equal(sharedUrl.pathname, "/open/");
    assert.equal(sharedUrl.searchParams.get("snapshot"), "1");
    for (const [name, scheme] of [
      ["email", "mailto:"],
      ["text", "sms:"]
    ]) {
      const href = await panel.locator("[data-" + name + "]").getAttribute("href");
      assert.ok(href.startsWith(scheme) && decodeURIComponent(href).includes(urlText));
    }
    assert.ok(
      await panel.evaluate(
        (el) =>
          el.querySelector("[data-copy]").getBoundingClientRect().bottom <=
          el.getBoundingClientRect().bottom + 1
      )
    );
    await shot("share-links");
    assert.equal(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
    await panel.locator("[data-close]").tap();
    await page.locator("#gwVistaNotice [data-v=run]").waitFor();
    await page.close();
    await launch(null, sharedUrl.search);
    await page.waitForSelector("#gwVistaNotice [data-v=run]");
    await page.waitForFunction(
      () => window.GridWildHerePanel.getSurveyCamera()?.headingDeg === 133
    );
    assert.ok(Math.abs((await get()).lat - actual.lat) < 0.00001);
    await page.close();
    await launch(bob);
    const mail = (await db.db.query("select * from player_interactions where type='vista_share'"))
      .rows;
    assert.equal(mail.length, 1);
    await page.evaluate(async (notifications) => {
      window.GridWildAPI.getSessionToken = () => "simulated";
      window.GridWildAPI.getPlayerInteractions = async () => ({ notifications });
      await window.GridWildPlayerInteractions.refresh();
    }, mail);
    await page.locator("[data-gw-inbox-toggle]").first().tap();
    await page.locator("[data-gw-vista-mail]").tap();
    await page.waitForFunction(
      () => window.GridWildHerePanel.getSurveyCamera()?.headingDeg === 133
    );
    assert.equal(await page.locator("#gwVistaNotice [data-v=share]").count(), 0);
    assert.equal((await get()).lens, actual.lens);
    console.log("Shared the original camera by email/text link and recipient-only GridWild inbox");
    await page.close();
    await launch(bob, "?vista=" + first.id);
    await page.waitForSelector("#gwVistaNotice [data-v=run]");
    assert.equal(await page.locator("#gwVistaNotice b").count(), 0);
    await page.locator("#gwVistaNotice .vs-x").tap();
    await open();
    await tap("community");
    await ready();
    await page.selectOption(".vs-tabs select", "newest");
    await ready();
    await tap("menu");
    await tap("bookmark");
    await ready();
    await tap("mine");
    await page.selectOption(".vs-tabs select", "bookmarks");
    await ready();
    await page.waitForSelector(".vs-list article");
    await tap("menu");
    await tap("copy");
    await tap("save");
    await ready();
    await page.waitForSelector(".vs-list article");
    for (const [width, height] of [
      [320, 568],
      [844, 390],
      [1366, 768]
    ]) {
      await page.setViewportSize({ width, height });
      await shot(width);
      assert.ok(
        await page
          .locator("#sheetVistas .gw-sheet-body")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
      );
    }
    await page.locator("#sheetVistas [data-close-sheet]").tap();
    await page.waitForTimeout(300);
    const tool = page.locator("#gwVistas");
    const pos = await tool.boundingBox();
    const x = pos.x + pos.width / 2,
      y = pos.y + pos.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 20);
    await page.waitForTimeout(720);
    await page.mouse.up();
    assert.equal((await db.run(bob, { action: "list", scope: "mine" })).items.length, 1);
    await tool.evaluate((el) =>
      el.dispatchEvent(new CustomEvent("gwTourHighlight", { bubbles: true }))
    );
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(720);
    await page.mouse.up();
    await page.waitForSelector("#gwVistaNotice [data-v=run]");
    assert.equal((await db.run(bob, { action: "list", scope: "mine" })).items.length, 2);
    await page.locator("#gwVistaNotice [data-v=run]").tap();
    await page.waitForSelector("#sheetVistas textarea");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("gwAccountChanged")));
    await page.waitForSelector("#sheetVistas", { state: "hidden" });
    assert.equal(await page.locator("#sheetVistas textarea").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "Fresh link, Community, bookmark, private copy, phone/desktop layouts and wheel gestures passed"
    );
  } catch (err) {
    console.log(
      await page?.evaluate(
        () =>
          document.querySelector("#sheetVistas")?.innerText +
          " " +
          document.querySelector("#gwVistaNotice")?.innerText
      )
    );
    await shot("failed");
    throw err;
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
    await db.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
