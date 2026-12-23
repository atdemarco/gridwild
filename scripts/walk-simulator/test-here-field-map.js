/* global window, document, CustomEvent */
const assert = require("node:assert/strict");

module.exports = async function checkFieldMap(page, webgl) {
  const shell = page.locator("#gwOverviewShell");
  const field = page.locator("#gwOverviewMap");
  const fan = shell.locator(".gw-camera-cone");
  const arrow = shell.locator(".gw-explorer-heading");
  const edge = shell.locator(".gw-camera-edge");
  const rect = shell.locator(".gw-overview-viewport");
  const wheel = async id => {
    const tool = page.locator("#" + id);
    await tool.evaluate(el => el.dispatchEvent(new CustomEvent("gwTourHighlight", { bubbles: true })));
    await tool.tap({ timeout: 6000 });
  };
  const client = await page.context().newCDPSession(page);
  const drag = async (dx, dy, element = field) => {
    const box = await element.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    for (let i = 0; i <= 5; i++) {
      await client.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x: x + dx * i / 5, y: y + dy * i / 5, id: 1 }]
      });
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const position = () => page.evaluate(() => {
    const svg = document.querySelector(".gw-overview-camera");
    const camera = svg.firstElementChild.transform.baseVal.getItem(0).matrix;
    const box = svg.getBoundingClientRect();
    const dot = document.querySelector(".gw-overview-user-dot").getBoundingClientRect();
    return {
      dx: camera.e - box.width / 2, dy: camera.f - box.height / 2,
      gpsX: dot.x + dot.width / 2 - box.x - box.width / 2,
      gpsY: dot.y + dot.height / 2 - box.y - box.height / 2,
      locked: window.__gwState.lockToLocation,
      selected: window.GridWildSelectionTool.getSelection()?.cells.length || 0
    };
  });
  async function check(x, y, locked, selected = 0) {
    await fan.waitFor();
    const p = await position();
    assert.ok(Math.hypot(p.gpsX, p.gpsY) < 1, JSON.stringify(p));
    assert.ok(Math.hypot(p.dx - x, p.dy - y) < 1, JSON.stringify(p));
    assert.equal(p.locked, locked);
    assert.equal(p.selected, selected);
  }
  const follow = async () => {
    await page.locator("#recenterFab").tap();
    await page.waitForFunction(() => window.fieldFrame.view.walk?.following);
    await check(0, 0, true);
  };

  await rect.waitFor();
  await page.evaluate(() => {
    const renderer = window.GridWildHereSvg;
    const draw = renderer.render;
    renderer.render = (world, view, layer) => {
      window.fieldFrame = { world, view };
      return draw(world, view, layer);
    };
  });
  await wheel("gwHudViewSwitch");
  await page.waitForFunction(() => window.fieldFrame?.view.walk?.following);
  assert.equal(await page.locator("#gwHereImmersiveViewport canvas").count(), webgl ? 1 : 0);
  assert.equal(await rect.isVisible(), false);
  await check(0, 0, true);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("gwHereHeading", { detail: 45 })));
  await page.waitForFunction(() => window.fieldFrame.view.walk.heading === 45);
  await arrow.waitFor();
  const heading = await arrow.getAttribute("transform");
  assert.match(heading, /rotate\(45\)/);
  await drag(112, 0, page.locator("#gwHereImmersiveViewport"));
  await page.waitForFunction(() => window.fieldFrame.view.headingDeg > 70);
  assert.equal(await arrow.getAttribute("transform"), heading);
  const rotation = await fan.evaluate(path => path.parentNode.transform.baseVal.getItem(1).angle);
  assert.ok(rotation > 70);
  const shape = await fan.getAttribute("d");
  await page.mouse.move(170, 420);
  await page.mouse.wheel(0, -240);
  await page.waitForFunction(old => document.querySelector(".gw-camera-cone").getAttribute("d") !== old, shape);

  await drag(-22, 11);
  await page.waitForFunction(() => window.fieldFrame.view.walk?.following === false);
  await check(-22, 11, false);
  await field.tap();
  // The CSS box expands before Leaflet runs its deferred invalidateSize.
  await page.waitForFunction(() => {
    const box = document.querySelector(".gw-overview-camera").getBoundingClientRect();
    const dot = document.querySelector(".gw-overview-user-dot").getBoundingClientRect();
    return box.width > 300 && Math.abs(dot.x + dot.width / 2 - box.x - box.width / 2) < 1;
  });
  await check(-22, 11, false);
  await drag(90, -70);
  await page.waitForTimeout(450);
  await check(68, -59, false);
  await shell.locator(".gw-overview-minimize").tap();
  await edge.waitFor();
  assert.equal(await fan.isVisible(), false);
  await drag(-24, 14);
  await fan.waitFor();
  // Walk north with follow disabled. The explorer stays centered, so the
  // stationary camera's location should shift south on the Field Map.
  const before = await position();
  const fixed = await page.evaluate(() => window.fieldFrame.view.walk.focus);
  await page.locator("#walkSpeed").evaluate(select => {
    select.value = "12";
    select.dispatchEvent(new window.Event("change"));
  });
  await page.keyboard.down("w");
  try {
    await page.waitForFunction(y => {
      const svg = document.querySelector(".gw-overview-camera");
      return svg.firstElementChild.transform.baseVal.getItem(0).matrix.f - svg.clientHeight / 2 > y + 1;
    }, before.dy, { timeout: 8000 });
  } finally {
    await page.keyboard.up("w");
  }
  const after = await position();
  assert.ok(Math.hypot(after.gpsX, after.gpsY) < 1);
  const still = await page.evaluate(() => window.fieldFrame.view.walk.focus);
  assert.ok(Math.hypot(fixed.ix - still.ix, fixed.iy - still.iy) < 0.01);
  await follow();

  await wheel("gwHudSelectTool");
  await page.locator("#gwHerePaint").waitFor();
  await drag(-16, 12);
  await check(0, 0, true);
  await page.locator("#gwHerePaint").getByText("Cancel").tap();
  await page.evaluate(() => {
    const api = window.GridWildGrid;
    window.GridWildSelectionTool.setSelectionFromCells(api.cellsForBounds(api.centerAreaBounds(2)),
      { label: "Field test", toast: false });
  });
  await page.waitForFunction(() => !window.fieldFrame.view.walk);
  await page.evaluate(() => window.GridWildHerePanel.close());
  const start = await position();
  await drag(-19, 14);
  await page.waitForFunction(() => window.fieldFrame.view.walk?.following === false);
  await check(start.dx - 19, start.dy + 14, false, 25);
  await page.evaluate(() => window.GridWildHerePanel.open());
  await page.locator("#gwHereTitle", { hasText: "Field test" }).waitFor();
  await follow();
  await wheel("gwHudViewSwitch");
  await rect.waitFor();
  assert.equal(await shell.locator(".gw-overview-camera").count(), 0);
  await drag(15, -8);
  assert.equal(await page.evaluate(() => window.__gwState.lockToLocation), false);
  await client.detach();
  console.log({ webgl, fieldMap: "heading, orbit, zoom, drag, expansion, edge, paint, selection, GPS and 2D return passed" });
};
