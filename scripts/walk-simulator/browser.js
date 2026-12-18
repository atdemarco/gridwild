/* global window, document, navigator, Event */
// Optional full-app test, like the party browser checks. Only read public tiles
// when GW_WALK_MAP=1. Otherwise the park and its GPS boundary are local fixtures.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createServer } = require("./server");

async function checkToolWheel(page) {
  const drum = page.locator(".gw-tool-wheel");
  const centered = () => drum.locator(".is-centered").getAttribute("id");
  const camera = () => page.evaluate(() => [window.map.getCenter(), window.map.getZoom()]);
  const before = await camera();
  const box = await drum.boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  assert.equal(y, 422);
  assert.equal(await drum.locator("button").count(), 6);
  assert.equal(await centered(), "legendPill");
  assert((await page.locator("#gwHudCompactLegend").boundingBox()).y < 24);
  await page.waitForFunction(() => document.querySelector(".gw-tool-wheel.is-idle"));
  await page.waitForTimeout(600);
  const visible = () =>
    drum
      .locator("button")
      .evaluateAll(
        (buttons) => buttons.filter((b) => window.getComputedStyle(b).opacity > 0).length
      );
  assert.equal(await visible(), 3);
  await page.locator("#gwLocationPickerBtn").tap();
  await page.waitForTimeout(350);
  assert.equal(await visible(), 5);
  assert.equal(await centered(), "gwLocationPickerBtn");
  assert.equal(await page.locator("#gwLocationPickerCloseBtn:visible").count(), 0);
  await page.locator("#gwHudGeometryToggle").tap();
  await page.waitForTimeout(350);
  const layers = page.locator("#gwHudTaxaFilter");
  assert(!(await layers.isVisible()));
  await page.touchscreen.tap(x, y);
  assert(await layers.isVisible());
  await page.touchscreen.tap(x, y);
  assert(!(await layers.isVisible()));

  // Leave the wheel's hit area mid-drag. Capture must keep the map still.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, dy) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: y + dy }]
    });
  for (const direction of [1, -1]) {
    await touch("touchStart", 0);
    await touch("touchMove", direction * 190);
    await touch("touchMove", direction * 392);
    await page.waitForTimeout(300);
    await touch("touchEnd");
    await page.waitForTimeout(360);
    assert.equal(await centered(), direction === 1 ? "gwLocationPickerBtn" : "gwHudGeometryToggle");
  }
  await touch("touchStart", 0);
  await touch("touchMove", -32);
  await touch("touchMove", -64);
  await touch("touchEnd");
  await page.waitForTimeout(720);
  assert.notEqual(await centered(), "gwFieldGuideBookBtn", "a flick should coast past one item");
  const snapped = await drum.locator(".is-centered").boundingBox();
  assert.equal(snapped.y + snapped.height / 2, y);
  assert.deepEqual(await camera(), before);
  await drum.locator(".is-centered").focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  assert.equal(await centered(), "gwHudSelectTool");
  await page.keyboard.press("ArrowDown");
  assert.equal(await centered(), "legendPill");
  await page.touchscreen.tap(x, y);
  await page.locator("#sheetLegend.is-open").waitFor();
  console.log("Tool Wheel fade, taps, rotation, inertia, snap, keyboard and map isolation passed");
}

async function main() {
  const liveMap = process.env.GW_WALK_MAP === "1";
  const chrome = [
    process.env.CHROME_PATH,
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].find((p) => p && fs.existsSync(p));
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ["--disable-background-networking"]
  });
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    permissions: []
  });
  const screenshot = (name) =>
    process.env.GW_SCREENSHOTS ? page.screenshot({ path: ".netlify/walk-" + name + ".png" }) : null;
  const errors = [],
    external = [],
    calls = new Set();
  const position = () => page.evaluate(() => window.__gwLastUserLocation);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname.startsWith("/.netlify/functions/")) calls.add(url.pathname.split("/").pop());
    if (!liveMap && url.pathname.startsWith("/map-data/")) return route.fulfill({ status: 404 });
    return route.continue();
  });
  page.setDefaultTimeout(15000);
  try {
    await page.goto(origin);
    await page.waitForFunction(
      () => window.__gwLastUserLocation && window.__gwState?.bootstrapReady
    );
    assert.equal((await position()).lat, 38.9263);
    assert(
      await page.evaluate(
        () =>
          window.__gwState.lockToLocation &&
          !navigator.serviceWorker &&
          !window.GridWildAchievements &&
          !window.GridWildPresence &&
          !window.GridWildObservationOutbox
      )
    );
    assert(await page.locator("#btnCamera").isDisabled());
    assert(await page.locator("#btnCommunity").isDisabled());
    if (liveMap) {
      await page.waitForFunction(
        () =>
          window.GridWildOsmFeaturesLayer.getFeatures({
            includeClippedBasemapPolygons: true
          }).places.some((p) => p.tags.name === "Rabaut Park"),
        null,
        { timeout: 30000 }
      );
    } else {
      await page.evaluate(() => {
        const parks = [
          {
            id: "park",
            tags: { name: "Rabaut Park", leisure: "park" },
            points: [
              { lat: 38.92655, lng: -77.03725 },
              { lat: 38.92655, lng: -77.0368 },
              { lat: 38.92691, lng: -77.0368 },
              { lat: 38.92691, lng: -77.03725 }
            ]
          }
        ];
        window.GridWildOsmFeaturesLayer.getFeatures = () => ({ parks, places: [] });
        window.dispatchEvent(new Event("gwOsmFeaturesUpdated"));
      });
    }
    await screenshot("start");
    await page.locator("#walkToggle").tap();
    const panel = await page.locator("#walkSim").boundingBox();
    assert(panel.y > 422, "controls must leave the avatar visible");
    await screenshot("open");
    await page.locator("#walkSpeed").selectOption("12");
    await page.locator("#walkAccuracy").selectOption("100");
    await page.keyboard.down("w");
    await page.waitForFunction(() => window.__gwLastUserLocation.lat >= 38.92666);
    await page.keyboard.up("w");
    const inside = await position();
    assert.equal(inside.accuracyMeters, 100);
    assert(inside.lat < 38.9269);
    await page.waitForTimeout(1550);
    assert.equal((await position()).lat, inside.lat);
    const park = page.locator("#gwPatchBanner:visible .gw-pb-name", { hasText: "Rabaut Park" });
    assert.equal(await park.count(), 0, "bad accuracy blocks entry");
    await page.locator("#walkAccuracy").selectOption("5");
    await park.waitFor();
    await page.waitForTimeout(400);
    await screenshot("inside");
    assert(await page.evaluate(() => window.GridWildFog.getStats().surveyed >= 2));
    console.log("Walking, stopping, GPS accuracy, fog, and Rabaut Park entry passed");
    await page.keyboard.down("ArrowUp");
    await page.waitForFunction(() => window.__gwLastUserLocation.lat >= 38.92728);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.keyboard.up("ArrowUp");
    await park.waitFor({ state: "hidden" });
    await page.locator("#walkReset").tap();
    assert.equal((await position()).lat, 38.9263);
    await page.locator("#walkToggle").tap();
    const before = await position();
    await page.locator("[data-go=d]").tap();
    assert((await position()).lng > before.lng);
    await page.locator("#walkPlace").tap();
    const target = await page.evaluate(() => window.map.containerPointToLatLng([269, 337]));
    await page.touchscreen.tap(269, 337);
    const placed = await position();
    assert(
      Math.abs(target.lat - placed.lat) < 0.00002 && Math.abs(target.lng - placed.lng) < 0.00002
    );
    assert.equal(await page.locator("#walkPlace").getAttribute("aria-pressed"), "false");
    await page.touchscreen.tap(102, 335);
    assert.equal((await position()).lat, placed.lat, "ordinary map taps must not teleport");
    await page.evaluate(() => {
      const input = document.body.appendChild(document.createElement("input"));
      input.focus();
    });
    await page.keyboard.type("wasd");
    assert.equal((await position()).lat, placed.lat);
    assert.equal((await position()).lng, placed.lng);
    await page.evaluate(() => {
      document.activeElement.blur();
      window.resumeGridWildLocation();
    });
    await page.waitForTimeout(160);
    await page.keyboard.press("ArrowLeft");
    assert((await position()).lng < placed.lng);
    console.log("Exit, reset, touch, placement, text entry and GPS resume passed");
    await checkToolWheel(page);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert(
      ![...calls].some((name) =>
        /^(upsert|create|send|award|submit|claim|save|join|sync|upload)-/.test(name)
      )
    );
    console.log("No external browser calls or account writes", [...calls]);
  } catch (error) {
    console.log(errors, external.slice(0, 4), [...calls], await position());
    await screenshot("error");
    throw error;
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
