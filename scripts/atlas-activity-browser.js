/* global window, document, GridWildGrid, GridWildHerePanel, GridWildMeOverlayFilter,
 GridWildObservationActivity, GridWildPlaylists, GridWildSheets, performance */
// Reuse the isolated, offline Personal Atlas browser fixture.
const assert = require("node:assert/strict");

async function checkActivity(page) {
  await page.evaluate(() => GridWildSheets.open("me"));
  await page.locator("#gwObservationActivityBtn").click();
  const activity = page.locator("dialog.gw-activity");
  const action = (name) => activity.locator(`[data-action="${name}"]`);
  const count = activity.locator(".ac-totals strong").first();
  const value = async () => Number((await count.innerText()).replace(/,/g, ""));
  const checkWidth = async () => {
    assert.ok(
      await activity.evaluate((d) =>
        [d, ...d.querySelectorAll(".ac-main,.ac-overview,.ac-list,.ac-panel,.ac-side")].every(
          (el) => el.scrollWidth <= el.clientWidth + 1
        )
      )
    );
  };
  assert.equal(await value(), 11205);
  await checkWidth();
  await action("create").click();
  await activity.locator(".ac-find input").first().check();
  await action("next").click();
  await activity.locator(".ac-find input").first().check();
  assert.match(await action("create").innerText(), /Wildlist · 2$/);
  await action("prev").click();
  assert.ok(await activity.locator(".ac-find input").first().isChecked());
  await activity.locator(".ac-nav select").selectOption("2016");
  assert.match(await action("create").innerText(), /Wildlist · 2$/);
  await action("reset").click();
  assert.ok(await activity.locator(".ac-find input").first().isChecked());
  await action("clear").click();
  for (let i = 0; i < 5; i++) {
    await action("pick").click();
    await action("next").click();
  }
  assert.match(await action("create").innerText(), /Wildlist · 200$/);
  assert.ok(await activity.locator(".ac-find input").first().isDisabled());
  await action("clear").click();
  await action("overview").click();
  await activity.locator(".ac-nav select").selectOption("2016");
  await activity.locator('.ac-month-cards [data-month="12"]').click();
  await activity.locator('[data-day="2016-12-31"]').click();
  assert.equal(await value(), 1);
  await action("timeline").click();
  const find = activity.locator(".ac-find a").first();
  assert.equal(await find.getAttribute("href"), "https://www.inaturalist.org/observations/50");
  await checkWidth();
  await action("create").click();
  await page.locator("#gwWildlistEditBtn").click();
  assert.equal(await page.locator(".gwCustomWildlistObsCheck:checked").count(), 1);
  await page.locator("#gwSaveCustomWildlistBtn").click();
  await page.locator("#gwWildlistCloseBtn").click();
  const saved = await page.evaluate(() => GridWildPlaylists.loadAll()[0]);
  assert.equal(saved.snapshotObservations[0].id, "50");
  assert.equal(saved.snapshotObservations[0].observed_on, "2016-12-31");
  assert.equal(saved.snapshotObservations[0].lat, null);
  assert.equal(saved.source.type, "atlas");

  await page.evaluate(() => GridWildObservationActivity.open());
  await activity.locator('.ac-year-line [data-year="2016"][data-month="12"]').click();
  await activity.locator(".ac-hours button:enabled").first().click();
  assert.equal(await value(), 1);
  await action("map").click();
  await page.evaluate(() => GridWildMeOverlayFilter.ready());
  const cell = () =>
    page.evaluate(() => {
      const { ix, iy } = GridWildGrid.latLngToCell([38.9, -77]);
      return GridWildMeOverlayFilter.metricsForCell(ix, iy)?.count;
    });
  assert.equal(await cell(), 1);
  const chip = page.locator(".gw-activity-chip button");
  await chip.first().click();
  assert.equal(await value(), 1);
  await action("reset").click();
  await activity.locator(".ac-nav select").selectOption("2025");
  await action("map").click();
  assert.equal(await cell(), 1202);
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await page.waitForFunction(() =>
    GridWildHerePanel.getVistaScene()?.world?.cells.some(
      (c) => c.heat.heatVisible && c.metrics?.count === 1202
    )
  );
  await chip.last().click();
  assert.equal(await page.evaluate(() => window.__gwFilters.onlyMe), false);
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => GridWildObservationActivity.open());
  await activity.locator('.ac-year-line [data-year="2016"]:not([data-month])').click();
  assert.equal(await activity.locator(".ac-week-grid [data-day]").count(), 366);
  await activity.locator('[data-day="2016-12-31"]').click();
  assert.equal(await value(), 1);
  assert.ok(await find.isVisible());
  await checkWidth();
  await page.keyboard.press("Escape");
  await activity.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 390, height: 844 });
  console.log(
    "PASS Activity mobile, desktop, leap year, 200 picks, archived Wildlist editing, hour and year on 2D and 3D heat"
  );
}

async function timeActivity() {
  const start = performance.now();
  GridWildObservationActivity.open();
  const query = (selector) => document.querySelector("dialog.gw-activity " + selector);
  do {
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    if (performance.now() - start > 20000) throw Error("Activity did not open");
  } while (!query(".ac-totals"));
  const ms = Math.round(performance.now() - start);
  const count = +query(".ac-totals strong").textContent.replace(/,/g, "");
  const before = performance.now();
  query(".ac-year-line [data-year]").click();
  const filterMs = Math.round(performance.now() - before);
  const rows = document.querySelectorAll("dialog.gw-activity .ac-find").length;
  query("[data-action=close]").click();
  return { ms, count, filterMs, rows };
}
module.exports = { checkActivity, timeActivity };
