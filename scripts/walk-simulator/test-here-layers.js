/* global window, document, map, Event */
const assert = require("node:assert/strict");

module.exports = async function checkLayers(page, webgl) {
  page.setDefaultTimeout(12000);
  const root = page.locator("#gwHereImmersiveViewport");
  const toggle = async (name, on) => {
    const input = page.locator("#toggle" + name + "_clone");
    await input.evaluate((el, checked) => {
      if (el.checked !== checked) el.click();
    }, on);
    assert.equal(await input.isChecked(), on, name);
  };
  await page.evaluate(() => {
    const svg = window.GridWildHereSvg;
    const original = svg.render;
    svg.render = (world, view, ...rest) => {
      if (world.layers) window.layerFrame = { world, view };
      return original(world, view, ...rest);
    };
    map.setZoom(13.25, { animate: false });
    document.getElementById("gwHudViewSwitch").click();
  });
  await page.waitForFunction(() => window.layerFrame?.world.cells.some(c => c.heat.heatVisible),
    null, { timeout: 35000 });
  assert.equal(await root.locator("canvas").count(), webgl ? 1 : 0);
  await page.evaluate(() => document.querySelector('[aria-label="Open settings"]').click());
  await page.waitForSelector("#toggleSuperchunkHeat_clone", {state:"attached"});
  const info = page.locator("#gwCameraInfo");
  assert.equal(await info.count(), 0);
  await toggle("CameraInfo", true);
  assert.match(await info.innerText(), /Heading .*Tilt .*Zoom .*Scene .*Base FOV .*Focus/s);
  assert.equal(await info.evaluate(el => window.getComputedStyle(el).pointerEvents), "none");
  assert.ok((await info.innerText()).includes(webgl ? "WebGL" : "SVG"));
  await toggle("CameraInfo", false);
  assert.equal(await info.count(), 0);
  assert.ok(await page.evaluate(() => window.getGridWildCoarseHeatState().autoEnabled));
  assert.equal(await page.locator("#toggleSuperchunkHeat_clone").isDisabled(), false);
  assert.equal(await page.locator("#toggleSuperchunkHeat_clone").isChecked(), false);
  await toggle("SuperchunkHeat", true);
  await page.waitForFunction(() => {
    const cells = window.layerFrame.world.cells;
    return new Set(cells.map(c => c.heat)).size < cells.length / 2 && cells.some(c => c.heat.heatVisible);
  });
  assert.ok(await page.evaluate(() => {
    const { world } = window.layerFrame;
    const size = window.getGridWildCoarseHeatState().savedBinSize;
    const bins = new Map();
    for (const cell of world.cells) {
      const id = Math.floor(cell.ix / size) + "," + Math.floor(cell.iy / size);
      if (bins.has(id) && bins.get(id) !== cell.heat) return false;
      bins.set(id, cell.heat);
    }
    return world.distance.heat.some(c => c.spanX > 1 || c.spanY > 1);
  }));
  await toggle("SuperchunkHeat", false);
  await page.waitForFunction(() => {
    const cells = window.layerFrame.world.cells;
    return new Set(cells.map(c => c.heat)).size === cells.length;
  });
  await page.evaluate(() => map.setZoom(19, { animate: false }));
  await toggle("GpsCircle", true);
  const circle = root.locator('[data-layer="gps-accuracy"]');
  await circle.waitFor();
  const before = await circle.boundingBox();
  await page.evaluate(() => {
    window.__gwLastUserLocation = { ...window.__gwLastUserLocation, accuracyMeters: 18 };
    window.dispatchEvent(new Event("gwUserLocationUpdated"));
  });
  await page.waitForFunction(width => document.querySelector('[data-layer="gps-accuracy"]').getBoundingClientRect().width > width * 1.5, before.width);
  await toggle("GpsCircle", false);
  await circle.waitFor({state:"detached"});
  await toggle("LinesOnTop", false);
  const softened = root.locator('[data-pick^="road:"][opacity="0.52"], [data-layer="road-surfaces"][opacity="0.52"] [data-pick^="road:"]').first();
  await softened.waitFor();
  await toggle("Heat", false);
  await softened.waitFor({state:"detached"});
  await toggle("LinesOnTop", true);
  await toggle("Heat", true);

  // Pick a known edge away from the avatar's temporary reveal.
  await page.evaluate(() => {
    const { ix, iy } = window.GridWildGrid.centerCell();
    window.edgeKey = (ix + 10) + "," + iy;
    window.GridWildFog.markVisited((ix + 11) + "," + iy);
    window.edgeFog = () => window.layerFrame.world.cells.find(c => c.key === window.edgeKey)?.fog;
  });
  await toggle("FogSmoothing", false);
  await toggle("Fog", true);
  await page.waitForFunction(() => window.edgeFog() >= 0.33);
  await toggle("FogSmoothing", true);
  await page.waitForFunction(() => window.edgeFog() > 0 && window.edgeFog() < 0.33);
  await toggle("GodsEye", true);
  await page.evaluate(() => {
    window.__gwState.lockToLocation = false;
    map.panBy([350, 120], {animate: false});
  });
  await page.waitForFunction(() => {
    const {ix,iy} = window.GridWildGrid.centerCell();
    return window.GridWildFog.getCellFogState(ix + "," + iy).state === "surveyed";
  });
  await toggle("GodsEye", false);
  await toggle("Fog", false);
  await page.evaluate(() => {
    // Supply a deterministic candidate in place of the 90-second random sample.
    window.GridWildCellSeededNiches.sparklesForCells = () => [
      { ...window.GridWildGrid.centerCell(), score: 0.8, delay: 1 }
    ];
  });
  await toggle("NicheSparkles", true);
  const sparkle = root.locator('[data-layer="niche-sparkle"]');
  await sparkle.waitFor();
  await toggle("NicheSparkles", false);
  await sparkle.waitFor({state:"detached"});
  await page.evaluate(() => {
    window.vibrations = [];
    Object.defineProperty(window.navigator, "vibrate", {
      value: pattern => window.vibrations.push(pattern)
    });
  });
  for (const enabled of [false, true]) {
    await toggle("Haptics", enabled);
    await page.evaluate(() => window.GridWildHudActionMenu.hapticFeedback());
    assert.deepEqual(await page.evaluate(() => window.vibrations), enabled ? [18] : []);
  }
  await toggle("CameraInfo", true);
  await info.waitFor();
  await page.evaluate(() => {
    map.setZoom(13.25, { animate: false });
    document.getElementById("gwHudViewSwitch").click();
  });
  await info.waitFor({state:"detached"});
  await page.waitForFunction(() => document.getElementById("toggleSuperchunkHeat").disabled);
  console.log({ webgl, layers: "manual heat, GPS accuracy, lines, fog, God’s Eye, sparkle and 2D return passed" });
};
