/* global window, document, CustomEvent */
const assert = require("node:assert/strict");

// Uses the actual simulator watch and the browser's two-finger event ordering.
module.exports = async function checkHereWalking(page, webgl) {
  const viewport = "#gwHereImmersiveViewport";
  const avatar = viewport + " [data-character]";
  await page.waitForSelector(avatar + '[data-step="0"][data-yaw="330"]');
  const size = () => page.locator(avatar).evaluate(el => el.transform.baseVal.getItem(1).matrix.a);
  const walkingSize = await size();
  assert.ok(Math.abs(walkingSize - 42 / 55) < 0.001);
  if (process.env.GW_WALK_PREVIEW) await page.screenshot({path: process.env.GW_WALK_PREVIEW + "walking.png", scale: "css"});
  assert.equal(await page.locator(viewport + " canvas").count(), webgl ? 1 : 0);
  await page.evaluate(() => {
    const renderer = window.GridWildHereSvg;
    const render = renderer.render;
    window.walkFrames = [];
    renderer.render = (world, view, layer) => {
      const html = render(world, view, layer);
      if (view.walk) {
        const { step, focus, heading, yaw, following, active } = view.walk;
        const { zoom, pitchDeg } = view;
        window.walkFrames.push({ step, focus, heading, yaw, following, active, zoom, pitchDeg });
      }
      return html;
    };
  });
  const last = () => page.evaluate(() => window.walkFrames.at(-1));
  const locked = () => page.evaluate(() => window.__gwState.lockToLocation);
  const client = await page.context().newCDPSession(page);
  async function drag(dx, dy, spread) {
    const touch = (type, t) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd"
            ? []
            : [-1, 1].map((side, i) => ({
                x: 195 + dx * t + side * (58 + spread * t),
                y: 425 + dy * t,
                id: i + 1
              }))
      });
    await touch("touchStart", 0);
    for (let i = 1; i <= 6; i++) await touch("touchMove", i / 6);
    await touch("touchEnd", 1);
    await page.waitForTimeout(750);
  }
  await drag(0, 0, 36);
  assert.equal(await locked(), true);
  const zoom = (await last()).zoom;
  assert.ok(zoom > 1.4);
  assert.ok(await size() > walkingSize);
  for (const [dx, dy] of [
    [75, 0],
    [0, -80]
  ]) {
    const before = await last();
    await drag(dx, dy, 0);
    assert.equal(await locked(), false);
    const after = await last();
    assert.equal(after.following, false);
    assert.equal(after.zoom, zoom);
    assert.ok(Math.hypot(after.focus.ix - before.focus.ix, after.focus.iy - before.focus.iy) > 0.5);
    await page.locator("#recenterFab").tap();
    await page.waitForFunction(() => window.walkFrames.at(-1)?.following);
    assert.equal(await locked(), true);
  }
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.walkFrames.some((f) => f.step && f.heading === 0));
  await page.keyboard.up("w");
  await page.waitForFunction(() => !window.walkFrames.at(-1).active);
  await page.mouse.move(155, 430);
  await page.mouse.down();
  await page.mouse.move(285, 430, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const orbit = await last();
  assert.ok(orbit.following && Math.abs(orbit.yaw - 58.5) < 2);
  await page.keyboard.down("d");
  await page.waitForFunction(() => {
    const frame = window.walkFrames.at(-1);
    return frame.heading === 90 && frame.yaw === 90;
  });
  await page.keyboard.up("d");
  await page.waitForFunction(() => !window.walkFrames.at(-1).active);
  assert.equal((await last()).step, 0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("gwHereHeading", { detail: 0 })));
  await page.waitForFunction(() => window.walkFrames.at(-1).yaw === 0);
  const frames = await page.evaluate(() => window.walkFrames);
  assert.ok(frames.some((f) => f.step === 1) && frames.some((f) => f.step === -1));
  assert.equal((await last()).pitchDeg, 48);
  await drag(0, 0, -49);
  assert.equal((await last()).zoom, 0.32);
  assert.ok(Math.abs(await size() / walkingSize - 0.45) < 0.002);
  if (process.env.GW_WALK_PREVIEW) await page.screenshot({path: process.env.GW_WALK_PREVIEW + "overview.png", scale: "css"});
  assert.equal((await last()).pitchDeg, 73);
  await drag(0, 0, 12);
  const midway = await last();
  assert.ok(midway.pitchDeg > 48 && midway.pitchDeg < 73);
  await drag(0, 0, -20);
  await page.mouse.move(195, 430);
  await page.mouse.down();
  await page.mouse.move(195, 370, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(750);
  assert.ok(Math.abs((await last()).pitchDeg - 53.8) < 0.1);
  await drag(0, 0, 30);
  assert.equal((await last()).pitchDeg, 48);
  assert.equal(await locked(), true);
  await page.evaluate(() => {
    const grid = window.GridWildGrid;
    window.GridWildSelectionTool.setSelectionFromCells(
      grid.cellsForBounds(grid.centerAreaBounds(2)),
      { toast: false }
    );
  });
  await page.waitForSelector(avatar + ":not([data-step])");
  await page.evaluate(() => window.GridWildSelectionTool.clear());
  await page.waitForSelector(avatar + '[data-step="0"]');
  console.log({
    webgl,
    walkingFrames: frames.length,
    gestures: "pinch, pan, recenter, orbit, follow, overview tilt and return"
  });
  await page.evaluate(() => window.GridWildHerePanel.setImmersed(false));
  await page.waitForSelector("#gwHerePanel:not([hidden]) #gwHereMap.is-3d svg");
  assert.equal(await page.locator("#gwHereMap [data-step]").count(), 0);
  await page.evaluate(() => window.GridWildHerePanel.close());
  assert.equal(await page.locator(viewport + " svg").count(), 0);
};
