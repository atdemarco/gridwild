/* global window, document, Event, EventTarget */
const assert = require("node:assert/strict");

module.exports = async function checkBattery(page, webgl, disabled) {
  await page.evaluate(() => {
    const battery = Object.assign(new EventTarget(), { level: 0.55, charging: false });
    window.reads = 0;
    Object.defineProperty(window.navigator, "getBattery", {
      value: async () => { window.reads++; return battery; }
    });
    window.changeCharge = (level, charging) => {
      const event = charging === battery.charging ? "levelchange" : "chargingchange";
      Object.assign(battery, { level, charging });
      battery.dispatchEvent(new Event(event));
    };
    document.getElementById("gwHudViewSwitch").click();
  });
  const ready = active => page.waitForFunction(expected =>
    window.GridWildHerePanel.getVistaScene()?.view.batterySaver === expected, active);
  const sample = () => page.evaluate(() => {
    const canvas = document.querySelector("#gwHereImmersiveViewport canvas");
    const { view, world } = window.GridWildHerePanel.getVistaScene();
    return {
      camera: window.GridWildHerePanel.getSurveyCamera(),
      cells: world.cells.length, following: view.walk.following,
      pixels: canvas ? canvas.width * canvas.height : 0,
      saving: view.batterySaver, breeze: view.breezeMs, reads: window.reads
    };
  });
  await ready(false);
  await page.waitForFunction(() => window.GridWildHerePanel.getVistaScene()?.view.walk?.following);
  await page.waitForTimeout(1200);
  const normal = await sample();
  assert.equal(normal.reads, disabled ? 0 : 1);
  await page.evaluate(() => window.changeCharge(0.2, false));
  if (disabled) {
    await page.waitForTimeout(300);
    assert.equal((await sample()).saving, false);
    return;
  }
  await ready(true);
  const low = await sample();
  assert.equal(low.breeze, null);
  assert.equal(low.following, true);
  assert.deepEqual(low.camera, normal.camera);
  assert.equal(low.cells, normal.cells);
  if (webgl) assert.ok(low.pixels > 0 && low.pixels < normal.pixels * 0.5);
  await page.evaluate(() => window.changeCharge(0.2, true));
  await ready(false);
  assert.equal((await sample()).pixels, normal.pixels);
  await page.evaluate(() => window.changeCharge(0.15, false));
  await ready(true);
  await page.evaluate(() => window.GridWildVistaMap.restore(window.GridWildVistaMap.capture()));
  await ready(false);
  assert.equal((await sample()).pixels, normal.pixels);
  await page.evaluate(() => document.getElementById("recenterFab").click());
  await ready(true);
  assert.equal((await sample()).reads, 1);
  console.log({ webgl, normalPixels: normal.pixels, lowPixels: low.pixels, cells: low.cells });
};
