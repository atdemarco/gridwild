/* global window, caches */
// Local test document, real cross-origin CDN. No live app scripts or accounts.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const { sites, CDN } = require("./terrain-release");
const { plan, groupAddress } = require("../js/gw-here-relief");
async function main() {
  const national = process.argv.includes("--national");
  const grouped = national || process.argv.includes("--groups");
  const metres = grouped || process.argv.includes("--metres");
  const prefix = national ? "terrain/us-m1-g2-v1/" : grouped
    ? "terrain/pilot-m1-g2-v1/"
    : metres
      ? "terrain/pilot-m1-v1/"
      : "terrain/pilot-v1/";
  const pathFor = (k) =>
    grouped
      ? "groups/" + groupAddress(k).path + ".bin"
      : metres
        ? "height/" + k + ".bin"
        : "terrarium/" + k + ".png";
  const code = fs
    .readFileSync("js/gw-here-relief.js", "utf8")
    .replace(grouped ? "us-m1-g2-v1/" : metres ? "us-m1-v1/" : "us-v1/", prefix.slice(8));
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    headless: true
  });
  try {
    const locations = national
      ? [...sites, ["Yosemite", 37.7156, -119.6772], ["San Francisco", 37.801, -122.418]]
      : sites;
    for (const [name, lat, lon] of locations) {
      const context = await browser.newContext({
        isMobile: true,
        viewport: { width: 390, height: 844 }
      });
      const page = await context.newPage();
      const url =
        "https://gridwild.com/terrain-test" +
        (grouped ? "" : metres ? "?relief3d=single" : "?relief3d=png");
      const origin = {
        ix: (((lon * Math.PI) / 180) * 6378137) / 6.096,
        iy: (Math.asinh(Math.tan((lat * Math.PI) / 180)) * 6378137) / 6.096
      };
      const keys = plan(origin, 6.096),
        requests = [];
      const expected = new Set(
        ["coverage.json", ...keys.map(pathFor)].map((k) => CDN + prefix + k)
      );
      await page.route("**/*", (r) => {
        const path = r.request().url();
        if (path === url)
          return r.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Pilot</title>"
          });
        if (!expected.has(path)) return r.abort();
        requests.push(path);
        return r.continue();
      });
      page.on("requestfailed", (req) => console.error(req.url(), req.failure()?.errorText));
      await page.goto(url);
      await page.addScriptTag({ content: code });
      await page.evaluate((o) => {
        window.GridWildHereRelief.request("hud", o, 6.096);
      }, origin);
      await page.waitForFunction(
        (o) => !window.GridWildHereRelief.request("hud", o, 6.096).waiting,
        origin,
        { timeout: 35000, polling: 100 }
      );
      assert.equal(
        await page.evaluate(
          async (name) => (await (await caches.open(name)).keys()).length,
          grouped ? "gw-relief-m1-g2-v1" : metres ? "gw-relief-m1-v1" : "gw-relief-v1"
        ),
        expected.size
      );
      const result = await page.evaluate((o) => {
        const { source, waiting } = window.GridWildHereRelief.request("hud", o, 6.096);
        const local = [];
        for (let i = -40; i <= 40; i += 4)
          for (let j = -40; j <= 40; j += 4) local.push(source(o.ix + i, o.iy + j));
        const remote = [-1000, -250, 250, 1000].map((i) => source(o.ix + i, o.iy));
        return {
          ready: !waiting && local.concat(remote).every(Number.isFinite),
          base: source(o.ix, o.iy),
          range: Math.max(...local) - Math.min(...local)
        };
      }, origin);
      assert(result.ready && result.base >= -100 && result.base < 4900);
      if (name === "Hawaii") assert(result.base > 3500);
      if (name === "Boulder") assert(result.base > 1300 && result.range > 20);
      if (name === "Key Largo") assert(Math.abs(result.base) < 15);
      assert.equal(requests.length, expected.size);
      const initial = requests.length - 1;
      if (grouped) assert(initial < keys.length);
      // Stay within the real daily allowance while crossing a z13 tile boundary.
      const width = (2 * Math.PI * 6378137) / 8192 / 6.096;
      const seam = { ...origin, ix: Math.round(origin.ix / width) * width };
      for (const k of plan(seam, 6.096)) expected.add(CDN + prefix + pathFor(k));
      await page.waitForFunction(
        (o) => !window.GridWildHereRelief.request("hud", o, 6.096).waiting,
        seam,
        { timeout: 35000, polling: 100 }
      );
      const jump = await page.evaluate((o) => {
        const { source } = window.GridWildHereRelief.request("hud", o, 6.096);
        const a = source(o.ix - 0.00001, o.iy),
          b = source(o.ix + 0.00001, o.iy);
        return Number.isFinite(a) && Number.isFinite(b) ? Math.abs(a - b) : Infinity;
      }, seam);
      assert(jump < 0.01, "Elevation discontinuity at " + name);
      assert.equal(requests.length, expected.size);
      console.log(
        name,
        keys.length + " tiles in " + initial + " requests",
        result.base.toFixed(1) + " m, local range " + result.range.toFixed(1) + " m"
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
