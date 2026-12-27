/* global window, document, CustomEvent, DOMPoint */
const assert = require("node:assert/strict");

module.exports = async function checkSelection(page, webgl) {
  const viewport = "#gwHereImmersiveViewport";
  const toolbar = page.locator("#gwHerePaint");
  const button = name => toolbar.getByRole("button", { name, exact: true });
  const selection = () => page.evaluate(() =>
    window.GridWildSelectionTool.getSelection()?.cells.map(cell => cell.key).sort() || []);
  const wheel = async id => {
    const tool = page.locator("#" + id);
    await tool.evaluate(el =>
      el.dispatchEvent(new CustomEvent("gwTourHighlight", { bubbles: true })));
    await tool.tap({ timeout: 5000 });
  };
  const follow = async () => {
    await page.waitForFunction(() => window.currentFrame?.view.walk?.following);
    assert.deepEqual(await selection(), []);
    assert.ok(await page.locator(viewport).isVisible());
    assert.equal(await toolbar.count(), 0);
    assert.equal(await page.locator("#gwHerePanel").isVisible(), false);
  };
  const gps = async () => {
    await page.locator("#recenterFab").tap();
    await follow();
  };
  await page.evaluate(() => {
    const renderer = window.GridWildHereSvg;
    const render = renderer.render;
    renderer.render = (world, view, layer) => {
      window.currentFrame = { world, view };
      return render(world, view, layer);
    };
  });
  await wheel("gwHudViewSwitch");
  await follow();
  assert.equal(await page.locator(viewport + " canvas").count(), webgl ? 1 : 0);
  await wheel("gwHudSelectTool");
  await toolbar.waitFor();
  assert.ok(await button("Done").isDisabled());

  // Aim at five known geographic squares, independent of device scale and yaw.
  const line = await page.evaluate(() => {
    const { world, view } = window.currentFrame;
    const { project } = window.GridWildHereSvg.projection(world, view);
    const matrix = document.querySelector('#gwHereImmersiveViewport svg[role="img"]').getScreenCTM();
    const center = world.cells[Math.floor(world.cells.length / 2)];
    window.frozenFrame = window.currentFrame;
    return [-2, -1, 0, 1, 2].map(dx => {
      const ix = center.ix + dx, iy = center.iy;
      const p = project(ix + 0.5, iy + 0.5, world.elevation.zAt(ix + 0.5, iy + 0.5));
      const point = new DOMPoint(p.x, p.y).matrixTransform(matrix);
      return { key: window.GridWildGrid.cellKey(ix, iy), x: point.x, y: point.y };
    });
  });
  const check = await require("./test-feedback")(page);
  const client = await page.context().newCDPSession(page);
  const touch = (type, p) => client.send("Input.dispatchTouchEvent", {
    type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : []
  });
  await touch("touchStart", line[0]);
  await touch("touchMove", line[4]);
  await touch("touchEnd");
  await client.detach();
  await toolbar.getByText("5 squares selected").waitFor({ timeout: 5000 });
  await check("paint",{layer:"selection-preview",stroke:"#fffbe0"});
  if (await page.evaluate(() => !!window.GridWildHereIlluminated))
    assert.ok(await page.locator(viewport+' [data-layer="selection-preview"] [data-layer="selection-corners"]').getAttribute("d"));
  await button("Erase").tap();
  await page.touchscreen.tap(line[2].x, line[2].y);
  await toolbar.getByText("4 squares selected").waitFor({ timeout: 5000 });
  await check("paint",{layer:"selection-preview",stroke:"#ffc2a3"});
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("gwHereHeading", { detail: 95 }));
    window.dispatchEvent(new CustomEvent("gwUserLocationUpdated"));
    window.GridWildHerePanel.refresh();
  });
  await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() => window.currentFrame === window.frozenFrame));
  assert.equal(await page.locator("#gwHereInspect").count(), 0);
  await button("Done").tap();
  await page.waitForSelector("#gwHerePanel:not([hidden]) #gwHereTitle");
  await page.waitForFunction(() => !window.currentFrame.view.walk);
  const expected = line.filter((_, i) => i !== 2).map(p => p.key).sort();
  assert.deepEqual(await selection(), expected);
  assert.equal(await page.locator("#gwHereMeta").textContent(), "4 cells");
  await page.getByRole("button", { name: "Minimize Here" }).tap();
  await page.waitForSelector('.gw-info-puck[data-kind="here"]');
  assert.deepEqual(await selection(), expected);
  await wheel("gwHudInvestigateBtn");
  await page.waitForSelector("#gwHerePanel:not([hidden]) #gwHereMeta");
  assert.equal(await page.locator(".gw-info-puck").isVisible(), false);
  assert.equal(await page.locator("#gwHereMeta").textContent(), "4 cells");
  await wheel("gwHudInvestigateBtn");
  assert.deepEqual(await selection(), expected);
  await gps();

  await wheel("gwHudSelectTool");
  await page.touchscreen.tap(180, 455);
  await button("Cancel").tap();
  await follow();
  await wheel("gwHudSelectTool");
  await page.touchscreen.tap(180, 455);
  await button("Done").tap();
  await page.waitForFunction(() => !window.currentFrame.view.walk);
  assert.equal((await selection()).length, 1);
  await wheel("gwHudSelectTool");
  assert.deepEqual(await selection(), []);
  await page.evaluate(() => window.GridWildHerePanel.close());
  await follow();

  // A preexisting 2D area should survive the switch until the first GPS tap.
  await wheel("gwHudViewSwitch");
  await page.evaluate(() => {
    const grid = window.GridWildGrid;
    window.GridWildSelectionTool.setSelectionFromCells(grid.cellsForBounds(grid.centerAreaBounds(2)),
      { source: "lasso", toast: false });
  });
  await wheel("gwHudViewSwitch");
  await page.waitForFunction(() => !window.currentFrame.view.walk);
  assert.equal((await selection()).length, 25);
  await gps();
  await wheel("gwHudSelectTool");
  await toolbar.waitFor();
  await gps();
  await wheel("gwHudSelectTool");
  await toolbar.waitFor();
  await wheel("gwHudViewSwitch");
  assert.equal(await toolbar.count(), 0);
  assert.ok(await page.evaluate(() =>
    !document.body.classList.contains("gw-selection-active") && window.map.dragging.enabled()));

  // Starting from Here normally leaves a minimized puck. Done should open the
  // report over 3D, and returning to walking should stay in full screen.
  await page.evaluate(() => window.GridWildHerePanel.open());
  await page.waitForSelector("#gwHereMap.is-3d svg");
  await page.evaluate(() => document.querySelector("[data-here-3d-immerse]").click());
  await follow();
  await wheel("gwHudSelectTool");
  await page.touchscreen.tap(180, 455);
  await button("Done").tap();
  await page.waitForSelector("#gwHerePanel:not([hidden]) #gwHerePie");
  assert.equal(await page.locator("#gwHereMap .gw-here-hud-mirror").count(), 0);
  assert.equal((await selection()).length, 1);
  await gps();

  await page.evaluate(() => {
    const grid = window.GridWildGrid;
    window.disableLocationLock();
    window.GridWildSelectionTool.setSelectionFromCells(grid.cellsForBounds(grid.centerAreaBounds(1)), {
      source: "patch_selection", label: "Test patch", toast: false
    });
  });
  await page.waitForFunction(() => !window.currentFrame.view.walk);
  await gps();
  assert.equal(await page.evaluate(() => window.__gwState.lockToLocation), true);
  console.log({ webgl, selection: "paint, erase, freeze, Done, Clear, Cancel, GPS, both entries and patch return passed" });
};
