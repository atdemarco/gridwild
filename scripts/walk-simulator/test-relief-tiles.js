/* global window, document, localStorage, navigator */
// Serve the proposed R2 layout locally. Optional --dem-sample reads public
// PNGs from the build source in Node only, never in the GridWild client.
const assert = require("node:assert/strict");
const { coverage } = require("../plan-terrain-r2");
module.exports = async function checkTiles(page) {
  const grouped = process.argv.includes("--groups");
  const metres = grouped || process.argv.includes("--metres");
  const version = grouped ? "-m1-g2-v1" : metres ? "-m1-v1" : "-v1";
  const cacheName = "gw-relief" + version;
  const national = process.argv.includes("--dem-us");
  if (national) assert(grouped, "Use --groups with --dem-us");
  const cdn = "https://assets.gridwild.com/terrain/" + (national ? "us" : "pilot") + version + "/";
  const pilot = process.argv.includes("--dem-pilot");
  const real = national || pilot || process.argv.includes("--dem-sample");
  const png = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "rgb(128,84,128)";
      ctx.fillRect(0, 0, 256, 256);
      return canvas.toDataURL().split(",")[1];
    }),
    "base64"
  );
  const manifest = {
    version: 1,
    ...(grouped ? { groupSize: 2 } : {}),
    ...(metres ? { format: "GWH1", unitsPerMetre: 1 } : {}),
    rows: { 11: coverage(11), 13: coverage(13) }
  };
  let requests = 0,
    indices = 0,
    missing = false;
  await page.route("**/map-data/terrain/us" + version + "/**", async (r) => {
    const file = new URL(r.request().url()).pathname.split("/us" + version + "/")[1];
    if (file === "coverage.json") {
      indices++;
      if ((national || pilot) && !missing) {
        const index = await fetch(cdn + "coverage.json");
        assert.ok(index.ok);
        return r.fulfill({ json: await index.json() });
      }
      return missing ? r.fulfill({ status: 404 }) : r.fulfill({ json: manifest });
    }
    assert.match(
      file,
      grouped
        ? /^groups\/(11|13)\/\d+\/\d+\.bin$/
        : metres
          ? /^height\/(11|13)\/\d+\/\d+\.bin$/
          : /^terrarium\/(11|13)\/\d+\/\d+\.png$/
    );
    requests++;
    let body = png;
    if (real) {
      assert(!metres || pilot || national);
      const res = await fetch(
        (national || pilot ? cdn : "https://s3.amazonaws.com/elevation-tiles-prod/") + file
      );
      assert.ok(res.ok);
      body = Buffer.from(await res.arrayBuffer());
    }
    if (metres && !real)
      body = require("../terrain-release").encodeHeights(new Int32Array(65536).fill(84 * 256));
    if (grouped && !real) body = require("../terrain-release").packGroup([body, body, body, body]);
    return r.fulfill({ contentType: metres ? "application/octet-stream" : "image/png", body });
  });
  async function open() {
    await page.waitForFunction(() => window.GridWildHerePanel);
    await page.evaluate(() => {
      const model = window.GridWildHereWorld,
        build = model.build;
      model.build = (input) => {
        const world = build(input);
        window.lastRelief = world.elevation;
        return world;
      };
      window.GridWildHerePanel.open();
    });
  }
  const untilDetailed = () =>
    page.waitForFunction(
      () => window.lastRelief?.detailed && Number.isFinite(window.lastRelief.baseM)
    );
  await open();
  await untilDetailed();
  await page.waitForFunction(async (name) => {
    const cache = await window.caches.open(name);
    const urls = (await cache.keys()).map((k) => k.url);
    return urls.some((x) => x.includes("/11/")) && urls.some((x) => x.includes("/13/"));
  }, cacheName);
  await page.waitForTimeout(1200);
  const base = await page.evaluate(() => window.lastRelief.baseM);
  if (!real) assert.equal(base, metres ? 84 : 84.5);
  assert.ok(Number.isFinite(base) && base > -100 && base < 500);
  await page.evaluate(() => {
    window.GridWildHerePanel.close();
    window.lastRelief = null;
    document.getElementById("gwHudViewSwitch").click();
  });
  await untilDetailed();
  await page.evaluate(() => document.querySelector('[aria-label="Open settings"]').click());
  const toggle = page.locator("#toggleDetailedTerrain_clone");
  await toggle.waitFor({ state: "attached" });
  assert.equal(await toggle.isChecked(), true);
  await toggle.evaluate((e) => e.click());
  await page.waitForFunction(() => window.lastRelief?.detailed === false);
  assert.equal(await page.evaluate(() => localStorage.getItem("gw_here_detailed_terrain")), "0");
  await toggle.evaluate((e) => e.click());
  await untilDetailed();
  const survey = await page.evaluate(() => {
    const scene = window.GridWildHerePanel.surveyScene(window.map.getCenter(), 23, []);
    return scene.build(null).elevation.detailed;
  });
  assert.ok(survey);
  await page.waitForTimeout(900);
  assert.ok(requests >= 2 && requests <= 8);
  assert.equal(indices, 1);
  if (grouped) assert.equal(requests, 3);
  const previous = requests;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { value: false }));
  await open();
  await untilDetailed();
  assert.equal(requests, previous);
  assert.equal(indices, 1);
  await page.evaluate((name) => window.caches.delete(name), cacheName);
  missing = true;
  await page.reload({ waitUntil: "domcontentloaded" });
  await open();
  await page.waitForFunction(() => window.lastRelief?.detailed === false);
  await page.waitForTimeout(1600);
  assert.equal(indices, 2);
  assert.equal(requests, previous);
  assert.equal(await page.evaluate(() => window.lastRelief.detailed), false);
  console.log({ real, pilot, national, base, requests, offlineReload: true, missingRelease: true });
};
