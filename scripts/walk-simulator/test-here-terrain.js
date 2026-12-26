/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkTerrain(page, webgl, classic) {
  const root = page.locator("#gwHereImmersiveViewport");
  const relief = process.argv.includes("--relief");
  await page.evaluate(compare => {
    window.compareRelief = compare;
    const model = window.GridWildHereWorld;
    const build = model.build;
    model.build = input => (window.testWorld = build(input));
    document.getElementById("gwHudViewSwitch").click();
  }, relief);
  await root.locator('[data-layer="osm-water"]').first().waitFor({ state: "attached" });
  await page.waitForTimeout(1200);
  assert.equal(await root.locator("canvas").count(), webgl ? 1 : 0);
  const shots = process.env.GW_TERRAIN_PREVIEW;
  const heights = [];
  for (const [label, angle, zoom] of [["walking",160,1],["overview",120,0.62],["street",0,1.3],["uphill",80,1]]) {
    for (const enabled of classic ? [false] : [false, true]) {
      const state = await page.evaluate(([active, yaw, z]) => {
        window.newTerrain ||= window.GridWildHereTerrain;
        if (window.compareRelief) window.gridWildDetailedTerrain = () => !!active;
        else window.GridWildHereTerrain = active ? window.newTerrain : null;
        window.drawCurrent(yaw, 48, z, false);
        const w = window.testWorld;
        const el = document.getElementById("gwHereImmersiveViewport");
        const {ix, iy} = w.cameraCell;
        const zs = [-12,-6,0,6,12].map(dx => w.elevation.zAt(ix + dx, iy));
        return { zs, active: window.compareRelief ? w.elevation.detailed : !!w.terrain, simulated: w.elevation.simulated,
          valid: !/NaN|Infinity/.test(el.innerHTML),
          paths: el.querySelectorAll('[data-layer="osm-ground-detail"] path').length,
          cells: w.cells.length, water: !!el.querySelector('[data-water="atlas"]') };
      }, [enabled, angle, zoom]);
      assert.equal(state.active, enabled);
      assert.ok(state.simulated && state.valid);
      if (label === "walking") {
        assert.ok(state.water);
        heights.push(Math.max(...state.zs) - Math.min(...state.zs));
      }
      if (enabled) assert.ok(state.paths <= 2);
      if (shots) await page.screenshot({ path: shots + label + (enabled ? "" : "-old") + ".png", scale: "css" });
    }
  }
  if (classic) return;
  assert.ok(heights[1] > heights[0] * (relief ? 1.05 : 2));
  const result = await page.evaluate(() => {
    const times = [[], []], diffs = [];
    const median = a => +a.sort((x,y) => x-y)[Math.floor(a.length/2)].toFixed(2);
    for (let i = -2; i < 11; i++) {
      for (const active of i % 2 ? [1,0] : [0,1]) {
        if (window.compareRelief) window.gridWildDetailedTerrain = () => !!active;
        else window.GridWildHereTerrain = active ? window.newTerrain : null;
        const ms = window.drawCurrent(i * 12, 48, 1, false);
        if (i >= 0) times[active].push(ms);
      }
      if (i >= 0) diffs.push(times[1][i] - times[0][i]);
    }
    window.GridWildHereTerrain = window.newTerrain;
    return { previousMs: median(times[0]), updatedMs: median(times[1]), pairedDeltaMs: median(diffs) };
  });
  console.log({webgl, heights, ...result});
};
