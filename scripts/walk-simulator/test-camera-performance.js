/* global window, CustomEvent */
const assert = require("node:assert/strict");

// Measure the actual full-screen camera, without changing the sensor or draw loop.
module.exports = async function checkCamera(page, webgl) {
  await page.waitForTimeout(1800);
  await page.evaluate(() => {
    const svg = window.GridWildHereSvg;
    const render = svg.render;
    let cells;
    window.samples = [];
    svg.render = (world, view, layer) => {
      const start = performance.now();
      const result = render(world, view, layer);
      if (view.walk) {
        window.samples.push({ ms: performance.now() - start, yaw: view.walk.yaw,
          moving: view.walk.moving, active: view.walk.active, rebuilt: world.cells !== cells });
        cells = world.cells;
      }
      return result;
    };
    window.turnTo = detail => window.dispatchEvent(new CustomEvent("gwHereHeading", { detail }));
    window.turnTo(0);
  });
  const settled = () => page.waitForFunction(() => window.samples.length && !window.samples.at(-1).active);
  await settled();
  const reset = () => page.evaluate(() => { window.samples = []; });
  async function report(stage) {
    const frames = await page.evaluate(() => window.samples);
    const camera = frames.filter(f => !f.rebuilt);
    const ms = camera.map(f => f.ms).sort((a,b) => a-b);
    console.log({ stage, draws: frames.length, rebuilds: frames.length - camera.length,
      medianRenderMs: ms.length ? +ms[Math.floor(ms.length / 2)].toFixed(2) : null,
      moving: frames.filter(f => f.moving).length });
    return frames;
  }
  await reset();
  await page.waitForTimeout(1000);
  await report("idle 1s");
  await reset();
  for (let i=0; i<10; i++) {
    await page.evaluate(() => window.turnTo(0));
    await page.waitForTimeout(100);
  }
  const repeats = await report("10 identical compass events");
  if (!process.argv.includes("--classic-camera")) {
    assert.equal(repeats.filter(f => !f.rebuilt).length, 0, "Unchanged heading repainted the camera");
  }
  await reset();
  for (const angle of [90, 180, 270, 0]) {
    await page.evaluate(value => window.turnTo(value), angle);
    await page.waitForFunction(value => window.samples.at(-1)?.yaw === value &&
      !window.samples.at(-1).active, angle);
  }
  const turns = await report("four quarter turns");
  assert.ok(turns.some(f => f.active));
  await reset();
  await page.keyboard.down("w");
  await page.waitForTimeout(4000);
  await page.keyboard.up("w");
  await settled();
  const walking = await report("4s walk and settle");
  assert.ok(walking.some(f => f.moving));
  assert.equal(await page.locator("#gwHereImmersiveViewport canvas").count(), webgl ? 1 : 0);
  assert.ok(repeats.every(f => f.yaw === 0));
};
