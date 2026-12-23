/* global window, document, map, GridWildHerePanel, getGridWildHeatDataStats */
const assert = require("node:assert/strict");

module.exports = async function checkAnalyticalHeat(page, webgl) {
  // Observe the model before lighting, terrain shading and fog are applied.
  await page.evaluate(() => {
    const svg = window.GridWildHereSvg;
    const draw = svg.render;
    svg.render = (world, ...args) => {
      if (world.distance) {
        window.analyticalFrame = { world, lens: window.__gwState.activeLens };
      }
      return draw(world, ...args);
    };
    map.setZoom(13.25, { animate: false });
    document.querySelector('[data-lens="seasonalpulse"]').click();
    document.getElementById("gwHudViewSwitch").click();
  });
  // A cold overview only has aggregate tiles. The standalone scene needs its
  // own limited set of individual records and must repaint when they arrive.
  await page.waitForFunction(() => {
    const frame = window.analyticalFrame;
    return frame?.lens === "seasonalpulse" && getGridWildHeatDataStats().render.last.status === "coarse" &&
      frame.world.cells.some(c => c.heat.heatVisible && c.metrics?.peak_month);
  }, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => GridWildHerePanel.isOpen()), false);
  assert.equal(await page.locator("#gwHereImmersiveViewport canvas").count(), webgl ? 1 : 0);

  await page.evaluate(() => map.setZoom(19, { animate: false }));
  for (const lens of ["seasonalpulse", "stability", "dominantlife", "breadth", "cultivated", "wildbalance"]) {
    await page.evaluate(name => {
      window.analyticalFrame = null;
      document.querySelector('[data-lens="' + name + '"]').click();
    }, lens);
    await page.waitForFunction(name => {
      const frame = window.analyticalFrame;
      const result = getGridWildHeatDataStats().render.last;
      return result.status === "metadata-filter-painted" && !result.metadataFilterOutcome.pendingShards &&
        result.metadataFilterOutcome.mode === "fine" && frame?.lens === name &&
        frame.world.cells.length < 10201 && frame.world.cells.some(c => c.heat.heatVisible);
    }, lens, { timeout: 45000 });
    const result = await page.evaluate(compareHeat);
    console.log({ webgl, lens, ...result });
    assert.ok(result.near > 0 && result.outer > 0);
    if (lens === "seasonalpulse") assert.ok(result.colors > 1);
    assert.equal(result.wrong, 0);
    assert.equal(result.missing, 0);
  }
};

function compareHeat() {
  const world = window.analyticalFrame?.world || window.lifeWorld;
  const chunks = [...new Set(window.__gwMetadataShardCache.values())];
  const { items } = window.collectMetadataFilteredHeatItems(chunks, world.groundBounds);
  const expected = new Map(items.map(({ key, metrics }) => [key, window.metricsToFill(metrics)]));
  const groups = new Set(items.map(({ metrics }) =>
    window.__gwState.activeLens === "breadth" ? metrics.iconic_n : metrics.dominant_iconic));
  const colors = new Set();
  let wrong = 0, near = 0, outer = 0;
  function compare(ix, iy, heat) {
    if (!heat?.heatVisible) return false;
    const key = ix + "," + iy;
    const style = expected.get(key);
    if (style?.fillColor !== heat.fillColor || style?.fillOpacity !== heat.fillOpacity) wrong++;
    colors.add(heat.fillColor);
    expected.delete(key);
    return true;
  }
  for (const { ix, iy, heat } of world.cells) if (compare(ix, iy, heat)) near++;
  for (const { ix, iy } of world.distance.heat)
    if (compare(ix, iy, world.distance.read(ix, iy)?.heat)) outer++;
  return { near, outer, groups: groups.size, colors: colors.size, wrong, missing: expected.size };
}

module.exports.compareHeat = compareHeat;
