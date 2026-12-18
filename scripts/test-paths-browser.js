/* global window, document, Event, L, DOMPoint */
// Exercise the actual HUD in the isolated simulator. Optional public map reads.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const fs = require("node:fs");
const { createServer } = require("./walk-simulator/server");

async function main() {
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
    hasTouch: true
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const live = process.env.GW_PATH_MAP === "1";
  const shot = (name) =>
    process.env.GW_SCREENSHOTS ? page.screenshot({ path: ".netlify/path-" + name + ".png" }) : null;
  if (!live) await page.route("**/map-data/**", (route) => route.fulfill({ status: 404 }));
  const run = (fn) => page.evaluate(fn);
  const wait = (condition) => page.waitForFunction(condition, null, { timeout: 20000 });
  const tap = (selector) => page.locator(selector).first().tap({ timeout: 4000 });
  try {
    await page.goto(origin);
    await wait(() => window.__gwState.bootstrapReady);
    assert.equal(await run(() => window.GridWildPaths.options.enabled), false);
    await tap("#legendPill");
    await page.locator("#togglePaths_clone").check();
    await run(() => window.GridWildSheets.closeAll());
    await page.waitForTimeout(500);
    if (live) {
      for (const [name, lat, lng] of [
        ["Adams", 38.9267, -77.03704],
        ["Rock", 38.961, -77.051],
        ["Anhinga", 25.38234, -80.60953],
        ["Dagny", 25.1761, -80.3695]
      ]) {
        await page.evaluate(
          ([lat, lng]) => {
            window.GridWildPaths.clear();
            window.jumpToGridWildGps(lat, lng);
            window.map.stop().setView([lat, lng], 17, { animate: false });
          },
          [lat, lng]
        );
        await wait(() =>
          window.GridWildOsmFeaturesLayer.getFeatures().trails.some((f) =>
            f.points.some((p) => window.map.distance(p, window.map.getCenter()) < 420)
          )
        );
        const target = await run(() => {
          const data = window.GridWildOsmFeaturesLayer.getFeatures(),
            model = window.GridWildPathModel;
          const lines = model
            .build([...data.trails, ...data.roads])
            .filter((l) => l.lengthMeters > 20);
          const hits = lines.map((l) => {
            const mid = model.slice(l, 0, l.lengthMeters * 0.5).at(-1);
            return {
              mid,
              d: window.map.distance(mid, window.map.getCenter()),
              label: l.name || l.pathType,
              length: l.lengthMeters
            };
          });
          return hits.sort((a, b) => a.d - b.d)[0];
        });
        assert(target && target.d < 750, name + " nearby geometry");
        await page.evaluate((mid) => window.map.setView(mid, 18, { animate: false }), target.mid);
        await page.waitForTimeout(1100);
        await page.touchscreen.tap(195, 422);
        await wait(() => !document.querySelector("#gwPaths").hidden);
        if (await page.locator(".gp-choice").count()) await tap(".gp-choice");
        await wait(() => document.querySelector(".gp-bars"));
        console.log(
          name,
          target.label,
          Math.round(target.d) + " m from test point",
          await page.locator(".gp-status").innerText()
        );
        await page.locator("[data-option=ribbon]").selectOption("seasonalpulse");
        await shot(name);
        await tap("[data-close]");
      }
    }
    await run(() => {
      const map = window.map;
      window.jumpToGridWildGps(38.9267, -77.03704);
      map.stop().setView([38.9267, -77.03704], 19, { animate: false });
      const point = (x, y) => map.containerPointToLatLng([x, y]);
      const geometry = [
        ["Alpha", 390],
        ["Beta", 490],
        ["Fork", 530],
        ["Other", 542]
      ].map(([name, y], i) => ({
        tags: { highway: "footway", name },
        id: i + 1,
        points: [point(42, y), point(350, y)]
      }));
      const layer = window.GridWildOsmFeaturesLayer;
      layer.getFeatures = () => ({
        trails: geometry,
        roads: [],
        places: [],
        parks: [],
        buildings: [],
        water: []
      });
      layer.getVersion = () => -1;
      window.dispatchEvent(new Event("gwOsmFeaturesUpdated"));
      window.jobs = [];
      window.GridWildGrid.metadataRecordsForCells = (cells) =>
        new Promise((resolve, reject) => window.jobs.push({ cells, resolve, reject }));
      window.finish = (index, count) => {
        const job = window.jobs[index];
        job.resolve(
          new Map(
            count
              ? [
                  [
                    job.cells[0].key,
                    {
                      count,
                      genera: [
                        {
                          count,
                          genus_name: "Quercus",
                          served_rank: "genus",
                          iconic_taxon_name: "Plantae",
                          month_counts: [0, count]
                        }
                      ]
                    }
                  ]
                ]
              : []
          )
        );
      };
    });
    await page.waitForTimeout(600);
    await run(() => {
      window.patchCalls = 0;
      window.GridWildPatches.showPatchAtLatLng = async () => {
        window.patchCalls++;
        return [];
      };
    });
    await page.mouse.dblclick(120, 390);
    await page.waitForTimeout(500);
    assert(
      await run(
        () =>
          window.patchCalls > 0 &&
          window.jobs.length === 0 &&
          document.querySelector("#gwPaths").hidden
      )
    );
    await page.touchscreen.tap(120, 390);
    await wait(() => window.jobs.length === 1);
    assert.match(await page.locator(".gp-status").innerText(), /Loading/);
    await page.touchscreen.tap(140, 490);
    await wait(() => window.jobs.length === 2);
    await run(() => {
      window.finish(1, 7);
      window.finish(0, 9);
    });
    await wait(() => document.querySelector(".gp-bars"));
    assert.match(await page.locator(".gp-status").innerText(), /7 records/);
    assert.match(await page.locator(".gp-head").innerText(), /Beta/);
    await tap("[data-more]");
    assert.match(await page.locator(".gp-details").innerText(), /Quercus/);
    await tap("[data-inspect]");
    await page.locator("[data-option=cells]").check();
    await page.locator("[data-option=corridor]").check();
    await page.locator("[data-option=width]").selectOption("25");
    await wait(() => window.jobs.length === 3);
    assert(await run(() => window.jobs[2].cells.length > window.jobs[1].cells.length));
    await run(() => window.jobs[2].reject(new Error("offline")));
    await wait(() => document.querySelector("[data-retry]"));
    await run(() => {
      const point = window.map.containerPointToLatLng([140, 490]);
      window.GridWildQuestObservations.getObservations = () => [
        { id: "42", lat: point.lat, lng: point.lng, genus_name: "Quercus" }
      ];
      window.dispatchEvent(new Event("gwQuestObservationsUpdated"));
    });
    assert.match(await page.locator(".gp-stat b").last().innerText(), /^[1-9]\d*%$/);
    await tap("[data-retry]");
    await run(() => window.finish(3, 0));
    await wait(() => document.querySelector(".gp-status")?.textContent.includes("0 records"));
    assert.match(await page.locator(".gp-status").innerText(), /0 records/);
    await tap("[data-close]");
    await page.touchscreen.tap(143, 536);
    await wait(() => document.querySelectorAll(".gp-choice").length === 2);
    await tap(".gp-choice");
    await run(() => window.finish(4, 1));
    await run(() => window.map.panBy([14, 28], { animate: false }));
    assert.match(await page.locator(".gp-head").innerText(), /Fork|Other/);
    await tap("[data-close]");
    const target = await run(() => {
      const map = window.map,
        pane = map.getPane("mapPane");
      pane.style.transformOrigin = "195px 422px";
      pane.style.transform += " rotate(32deg)";
      const el = document.querySelector("path[stroke='#a3ffdf']");
      const start = map.latLngToLayerPoint(
        window.GridWildOsmFeaturesLayer.getFeatures().trails[0].points[0]
      );
      const hit = new DOMPoint(start.x + 56, start.y).matrixTransform(
        el.ownerSVGElement.getScreenCTM()
      );
      return [hit.x, hit.y];
    });
    await page.touchscreen.tap(...target);
    await wait(() => document.querySelector("#gwPaths .gp-head")?.textContent.includes("Alpha"));
    await run(() => window.finish(5, 2));
    await run(() => window.GridWildPaths.configure({ enabled: false }));
    assert.equal(await page.locator("path[stroke='#a3ffdf']").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "Path controls, double-click, race, retry, personal, inventory, width, overlap, pan, rotation and cleanup passed"
    );
  } catch (e) {
    console.error(errors, await page.locator("#gwPaths").innerText());
    await shot("error");
    throw e;
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
