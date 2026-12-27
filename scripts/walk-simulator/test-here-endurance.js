/* global window, document, CustomEvent, Event */
const assert = require("node:assert/strict");

// Keep timers running while simulating visibility. This catches background work
// even when desktop Chrome would normally throttle a background tab for us.
module.exports = async function checkEndurance(page, webgl, classic) {
  await page.evaluate(() => {
    const svg = window.GridWildHereSvg;
    const draw = svg.render;
    window.frames = [];
    let lastCells;
    svg.render = (world, view, ...args) => {
      window.frames.push({
        hidden: document.hidden, moving: view.walk?.moving, active: view.walk?.active,
        following: view.walk?.following, point: view.walk?.point, rebuilt: world.cells !== lastCells
      });
      lastCells = world.cells;
      return draw(world, view, ...args);
    };
    window.visibility = hidden => {
      Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    window.pulse = (offset, accuracyMeters = 5) => {
      const gps = { ...window.startFix, lat: window.startFix.lat + offset / 111320, accuracyMeters };
      window.__gwLastUserLocation = gps;
      window.dispatchEvent(new CustomEvent("gwUserLocationUpdated", {
        detail: { latitude: gps.lat, longitude: gps.lng, accuracy: accuracyMeters }
      }));
    };
    document.getElementById("gwHudViewSwitch").click();
  });
  await page.waitForFunction(() => window.frames.at(-1)?.following);
  await page.waitForTimeout(2400);
  await page.evaluate(() => {
    window.startFix = window.__gwLastUserLocation;
    window.startPoint = window.frames.at(-1).point;
    window.__gwState.showGpsCircle = false;
    window.frames.length = 0;
  });
  const take = () => page.evaluate(() => window.frames.splice(0));
  await page.waitForTimeout(800);
  const idle = await take();
  for (const offset of [-0.1, 0.1, -1.5, 1.5, -2, 2, -2, 0]) {
    await page.evaluate(m => window.pulse(m, 6), offset);
    await page.waitForTimeout(180);
  }
  const jitter = await take();
  await page.evaluate(() => {
    window.__gwState.showGpsCircle = true;
    window.pulse(0, 12);
  });
  await page.waitForSelector('#gwHereImmersiveViewport [data-layer="gps-accuracy"]', {state:"attached"});
  await take();
  await page.evaluate(() => window.pulse(0, 12.2));
  await page.waitForTimeout(250);
  const ringNoise = await take();
  await page.evaluate(() => window.pulse(0, 12.6));
  await page.waitForFunction(() => window.frames.length > 0);
  await page.evaluate(() => { window.__gwState.showGpsCircle = false; });
  await take();
  await page.evaluate(() => window.pulse(4));
  await page.waitForFunction(() => window.frames.some(f => f.moving) && !window.frames.at(-1).active);
  const walk = await take();
  const hidden = [], wake = [], wakeBuilds = [];
  for (let cycle = 0; cycle < 3; cycle++) {
    await page.evaluate(() => {
      window.frames.length = 0;
      window.visibility(true);
    });
    for (let i = 0; i < 3; i++) {
      await page.evaluate(offset => {
        window.pulse(offset);
        window.dispatchEvent(new Event("gwOsmFeaturesUpdated"));
        window.dispatchEvent(new Event("gwCharacterChanged"));
      }, 5 + 3 * cycle + i);
      await page.waitForTimeout(160);
    }
    // The real GPS watch restarts at the simulator origin on resume.
    hidden.push(...await page.evaluate(() => {
      window.pulse(0);
      window.visibility(false);
      return window.frames.splice(0).filter(f => f.hidden);
    }));
    await page.waitForFunction(() => window.frames.some(f => f.following && !f.hidden));
    // Include the delayed bootstrap, survey, niche and draft notifications.
    // A short check here used to end before the extra rebuilds happened.
    await page.waitForTimeout(1100);
    const resumed = await take();
    wakeBuilds.push(resumed.filter(f => f.rebuilt).length);
    assert.deepEqual(resumed.at(-1).point, await page.evaluate(() => window.startPoint));
    wake.push(...resumed);
    assert.equal(await page.locator("#gwHereImmersiveViewport canvas").count(), webgl ? 1 : 0);
  }
  const repeats = jitter.filter(f => !f.rebuilt).length;
  console.log({webgl, classic, idle: idle.length, stationaryCameraDraws: repeats,
    walk: walk.length, hiddenDraws: hidden.length, resumedDraws: wake.length, wakeBuilds});
  if (!classic) {
    assert.equal(repeats, 0);
    assert.equal(ringNoise.filter(f => !f.rebuilt).length, 0);
    assert.equal(hidden.length, 0);
    assert.ok(wakeBuilds.every(n => n >= 1 && n <= 3), "unexpected wake builds: " + wakeBuilds);
    // A real terrain update must still invalidate the scene after wake.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("gwReliefReady")));
    await page.waitForFunction(() => window.frames.some(f => f.rebuilt));
    await take();
  }
  if (process.argv.includes("--soak")) {
    // Cross the minute sky update during a continuous simulated walk.
    const canvas = await page.locator("#gwHereImmersiveViewport canvas").elementHandles();
    const laps = [];
    for (let lap = 0; lap < 3; lap++) {
      for (const key of ["w", "d", "s", "a"]) {
        await page.keyboard.down(key);
        await page.waitForTimeout(5200);
        await page.keyboard.up(key);
      }
      const frames = await take();
      const moving = frames.filter(f => f.moving).length;
      assert.ok(moving > 0);
      if (webgl) assert.ok(await canvas[0].evaluate(el => el.isConnected));
      laps.push({ moving, rebuilds: frames.filter(f => f.rebuilt).length });
    }
    console.log({ webgl, laps });
    await page.waitForTimeout(1500);
    await take();
    await page.waitForTimeout(1100);
    assert.ok((await take()).every(f => !f.active), "Walking animation did not settle");
  }
  await page.evaluate(() => {
    document.getElementById("gwHudViewSwitch").click();
    window.frames.length = 0;
  });
  await page.evaluate(() => window.pulse(20));
  await page.waitForTimeout(300);
  assert.deepEqual(await take(), []);
  assert.equal(await page.locator("#gwHereImmersiveViewport canvas").count(), 0);
};
