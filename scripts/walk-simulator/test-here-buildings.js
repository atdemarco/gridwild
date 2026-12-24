/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkBuildings(page, webgl, classic) {
  const root = page.locator("#gwHereImmersiveViewport");
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await root.locator('[data-pick^="building:"]').first().waitFor();
  await page.waitForTimeout(1100);
  assert.equal(await root.locator("canvas").count(), webgl ? 1 : 0);

  // Draw the same block in both lighting conditions with the real camera.
  await page.evaluate(() => {
    const renderer = window.GridWildHereSvg;
    const draw = renderer.render;
    renderer.render = (world, view, layer) => {
      if (window.nightScene) world = { ...world, sky: { ...world.sky, phase: "night",
        sun: { altitudeDeg: -30, azimuthDeg: 120 }, moon: { altitudeDeg: 32, azimuthDeg: 240 } } };
      if (window.testAngle !== undefined) view = { ...view, headingDeg: window.testAngle };
      if (window.oldStyle !== undefined) view = { ...view, classicBuildings: window.oldStyle };
      return draw(world, view, layer);
    };
  });
  const preview = process.env.GW_BUILDING_PREVIEW;
  for (const [name, yaw, zoom] of [["walking", 0, 1], ["near", 0, 1.75],
    ["night", 0, 1.3], ["overview", 45, 0.5]]) {
    await page.evaluate(([angle, z, night]) => {
      window.nightScene = night;
      window.testAngle = angle;
      window.drawCurrent(0, 48, z, false);
    }, [yaw, zoom, name === "night"]);
    assert.ok(await root.locator('[data-layer="buildings"]').count());
    assert.equal(await root.locator("[data-facade]").count() > 0, !classic && zoom > 0.55);
    assert.equal(await root.locator('[data-facade][d*="NaN"],[data-facade][d*="Infinity"]').count(), 0);
    if (preview) await page.screenshot({ path: preview + name + ".png", scale: "css" });
  }
  if (classic) return;
  const stats = await page.evaluate(() => {
    window.nightScene = false;
    const times = [[], []], deltas = [];
    for (let i = -4; i < 36; i++) {
      window.testAngle = (i % 18) * 20;
      // Two orbits, with the order reversed for each heading on the second pass.
      for (const style of (i + Math.floor(i / 18)) % 2 ? [0, 1] : [1, 0]) {
        window.oldStyle = style === 0;
        const ms = window.drawCurrent(0, 48, 1, true, "immersive", false, i > -4);
        if (i >= 0) times[style].push(ms);
      }
      if (i >= 0) deltas.push(times[1][i] - times[0][i]);
    }
    return [...times, deltas].map(row => {
      row.sort((a,b) => a-b);
      return +((row[17] + row[18]) / 2).toFixed(2);
    });
  });
  console.log({ webgl, previousMs: stats[0], updatedMs: stats[1], pairedDeltaMs: stats[2] });
};
