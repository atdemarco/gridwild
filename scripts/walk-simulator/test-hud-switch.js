/* global window, document, localStorage */
const assert = require("node:assert/strict");

module.exports = async function checkHudSwitch(page, webgl) {
  const button = page.locator(".gw-tool-wheel #gwHudViewSwitch");
  const viewport = "#gwHereImmersiveViewport";
  const pref = () => page.evaluate(() => localStorage.getItem("gw_here_map_3d_enabled"));
  async function checkHerePill(immersed) {
    const pill = page.locator('.gw-info-puck[data-kind="here"]');
    const minimize = page.getByRole("button", { name: "Minimize Here" });
    await minimize.tap();
    await pill.waitFor();
    await checkMap(immersed);
    await pill.locator(".gw-info-puck-main").tap();
    await minimize.waitFor();
    assert.equal(await pill.isVisible(), false);
    assert.equal(await page.evaluate(() => window.GridWildHerePanel.isImmersed()), immersed);
    await minimize.tap();
    await pill.locator(".gw-info-puck-close").tap();
    assert.equal(await page.evaluate(() => window.GridWildInfoPuck.currentKind()), null);
    await checkMap(immersed);
  }
  async function checkMap(immersed) {
    if (immersed) {
      await page.waitForSelector(viewport + " [data-character][data-step]");
      assert.equal(await page.locator(viewport + " canvas").count(), webgl ? 1 : 0);
      assert.equal(await page.locator("#gwHereSkyGradient").count(), 1);
    } else {
      await page.waitForSelector(viewport, { state: "hidden" });
      assert.equal(await page.locator(viewport + " > *").count(), 0);
    }
    assert.equal(await button.textContent(), immersed ? "2D" : "3D");
    assert.equal(await page.locator("#gwHerePanel").isVisible(), false);
    assert.equal(await page.evaluate(() => window.GridWildHerePanel.isOpen()), false);
    assert.equal(await page.evaluate(() => window.GridWildHerePanel.isImmersed()), immersed);
    assert.equal(await page.evaluate(() => window.GridWildInfoPuck?.currentKind?.() === "here-3d"), false);
  }

  await checkMap(false);
  const original = await pref();
  await button.tap();
  await page.waitForSelector("#gwHudViewSwitch.is-centered");
  await checkMap(false);
  await button.tap();
  await checkMap(true);
  assert.equal(await page.locator("#gwHereMap > *").count(), 0);
  if (process.env.GW_SWITCH_PREVIEW) {
    await page.screenshot({ path: process.env.GW_SWITCH_PREVIEW, scale: "css" });
  }
  await page.evaluate(() => {
    const renderer = window.GridWildHereSvg;
    const render = renderer.render;
    renderer.render = (world, view, layer) => {
      if (view.walk?.following && view.walk.step && view.walk.heading === 0) window.walkedNorth = true;
      return render(world, view, layer);
    };
  });
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.walkedNorth);
  await page.keyboard.up("w");
  await page.evaluate(() => window.GridWildHerePanel.open());
  await page.waitForSelector("#gwHerePanel:not([hidden]) #gwHereMap.is-immersed-inset", { state: "attached" });
  assert.equal(await page.locator("#gwHereMap svg, #gwHereMap canvas").count(), 0);
  assert.equal(await page.locator("#gwHereMap3dToggle").count(), 0);
  await checkHerePill(true);
  await checkMap(true);
  await button.tap();
  await checkMap(false);
  assert.equal(await pref(), original);

  // The traditional inset can still expand, then exit directly via the wheel.
  await page.evaluate(() => window.GridWildHerePanel.open());
  await page.waitForSelector("#gwHereMap.is-3d svg");
  assert.equal(await page.locator("#gwHereMap3dToggle").count(), 0);
  await checkHerePill(false);
  await checkMap(false);
  await page.evaluate(() => window.GridWildHerePanel.open());
  await page.waitForSelector("#gwHereMap.is-3d svg");
  await page.evaluate(() => document.querySelector("[data-here-3d-immerse]").click());
  await page.waitForSelector(viewport + " svg");
  assert.equal(await button.textContent(), "2D");
  await button.tap();
  await checkMap(false);
  await page.setViewportSize({ width: 320, height: 620 });
  // A placement hundreds of metres from an unlocked map center must follow
  // the new fix, even when the 3D camera can see only a fraction of that map.
  await page.evaluate(() => {
    window.pauseGridWildFollow();
    window.map.setZoom(15, { animate: false });
  });
  await page.locator("#walkPlace").tap();
  await page.touchscreen.tap(260, 225);
  await page.waitForFunction(() => window.__gwState.lockToLocation &&
    window.map.distance(window.map.getCenter(), window.__gwLastUserLocation) < 1);
  assert.equal(await page.evaluate(() => window.__gwState.lockZoom), 15);
  await button.tap();
  await checkMap(true);
  await button.focus();
  const start = await page.evaluate(() => window.GridWildHerePanel.getVistaScene().view.walk.point.ix);
  await page.keyboard.down("d");
  try {
    await page.waitForFunction(ix => {
      const { walk } = window.GridWildHerePanel.getVistaScene().view;
      return walk.following && walk.point.ix > ix + 0.2 && walk.point.ix === walk.focus.ix;
    }, start);
  } finally {
    await page.keyboard.up("d");
  }
  await checkMap(true);
  await button.tap();
  await checkMap(false);
  assert.equal(await pref(), original);
  await page.evaluate(() => localStorage.setItem("gw_here_map_3d_enabled", "false"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.GridWildHerePanel);
  await checkMap(false);
  await page.goto(new URL("?hud3d=off", page.url()).href);
  await page.waitForFunction(() => window.GridWildHerePanel);
  assert.equal(await button.count(), 0);
  await page.evaluate(() => window.GridWildHerePanel.open());
  await page.waitForSelector("#gwHereMap.is-3d svg");
  console.log({ webgl, hud: "wheel, walking, Here, return, narrow viewport, reload and rollback passed" });
};
