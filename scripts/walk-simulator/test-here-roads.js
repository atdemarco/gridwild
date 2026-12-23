/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkRoads(page, webgl, legacy) {
  page.setDefaultTimeout(15000);
  const root = page.locator("#gwHereImmersiveViewport");
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await root.locator('[data-pick^="building:"]').first().waitFor();
  await page.waitForTimeout(1100);
  assert.equal(await root.locator("canvas").count(), webgl ? 1 : 0);
  assert.ok(await root.locator('[data-pick^="road:"]').count());
  const surfaces = root.locator("[data-surface]");
  const preview = process.env.GW_ROAD_PREVIEW;
  const capture = async name => {
    if (preview) await page.screenshot({ path: preview + name + ".png", scale: "css" });
  };
  await capture("walking");
  if (legacy) assert.equal(await surfaces.count(), 0);
  else {
    assert.ok(await root.locator('[data-surface="pavement"]').count());
    assert.ok(await root.locator('[data-pick^="trail:"] [data-surface]').count());
  }
  const stats = await page.evaluate(() => {
    const times = [[], []], nodes = [];
    const viewport = document.getElementById("gwHereImmersiveViewport");
    const svg = window.GridWildHereSvg;
    const draw = svg.render;
    let enabled = 1, headingDeg = 0;
    svg.render = (world, view, layer) => draw(
      enabled ? world : { ...world, roadSurfaces: null }, { ...view, headingDeg }, layer
    );
    for (let i = 0; i < 18; i++) {
      headingDeg = i * 10;
      for (const mode of i % 2 ? [0, 1] : [1, 0]) {
        enabled = mode;
        const t = window.drawCurrent(0, 48, 1, true, "immersive", false, i > 0);
        if (i >= 3) times[mode].push(t);
        if (!i) nodes[mode] = viewport.querySelectorAll("path").length;
      }
    }
    svg.render = draw;
    return { medianMs: times.map(t => +t.sort((a,b) => a-b)[7].toFixed(2)), nodes };
  });
  for (const [yaw, zoom, name] of [[35, 0.5, "overview"], [90, 1.4, "street"]]) {
    await page.evaluate(([y,z]) => window.drawCurrent(y, 48, z, false), [yaw, zoom]);
    if (!legacy) assert.ok(await surfaces.count());
    assert.equal(await root.locator('path[d*="NaN"],path[d*="Infinity"]').count(), 0);
    await capture(name);
  }
  await page.evaluate(() => window.drawCurrent(0, 48, 1, false));
  console.log({ webgl, legacy, ...stats });
  if (!legacy) {
    await page.touchscreen.tap(180, 590);
    const card = page.locator("#gwHereInspect");
    await card.getByText("Columbia Road Northwest", { exact: true }).waitFor();
    await card.getByText("Ground square").waitFor();
  }
};
