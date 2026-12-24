/* global window, document, URL */
const assert = require("node:assert/strict");

module.exports = async function checkWater(page, webgl, classic) {
  const root = page.locator("#gwHereImmersiveViewport");
  for (const [name, yaw] of [["creek", 160], ["potomac", 160], ["canal", 90]]) {
    const url = new URL(page.url());
    url.searchParams.set("walkSite", name);
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.GridWildHerePanel);
    await page.evaluate(() => {
      const model = window.GridWildHereWorld;
      const build = model.build;
      model.build = input => (window.waterWorld = build(input));
      document.getElementById("gwHudViewSwitch").click();
    });
    await root.locator('[data-layer="osm-water"]').first().waitFor({ state: "attached" });
    await page.waitForTimeout(1250);
    const state = await page.evaluate(angle => {
      window.drawCurrent(angle, 48, 1, false);
      const w = window.waterWorld;
      const el = document.getElementById("gwHereImmersiveViewport");
      const water = el.querySelector('[data-layer="osm-water"]');
      return {
        areas: w.water.filter(f => f.closed).length,
        channels: w.water.filter(f => !f.closed).length,
        atlas: !!el.querySelector('[data-water="atlas"]'),
        bridge: !!el.querySelector("[data-bridge-shadow]"),
        valid: !!water && !/NaN|Infinity/.test(water.innerHTML)
      };
    }, yaw);
    console.log(name, state);
    assert.ok(state.areas && state.channels && state.valid);
    assert.equal(state.atlas, !classic);
    if (name === "canal") assert.equal(state.bridge, !classic);
    assert.equal(await root.locator("canvas").count(), webgl ? 1 : 0);
    if (process.env.GW_WATER_PREVIEW)
      await page.screenshot({path: process.env.GW_WATER_PREVIEW + name + ".png", scale: "css"});
  }
};
