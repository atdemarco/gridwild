/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkCompass(page, webgl) {
  await page.waitForSelector("#gwHereImmersiveViewport [data-step]");
  assert.equal(await page.locator("#gwHereImmersiveViewport canvas").count(), webgl ? 1 : 0);
  await page.waitForFunction(
    () =>
      window.GridWildCompass.getState().mode === "headsUp" &&
      !window.GridWildCompass.getState().transition
  );
  await page.evaluate(() => {
    const renderer = window.GridWildHereSvg;
    const render = renderer.render;
    window.walkFrames = [];
    renderer.render = (world, view, layer) => {
      if (view.walk) window.walkFrames.push(view.walk);
      return render(world, view, layer);
    };
  });
  // Simulate Android Chromium with the phone pointed west on Reservoir Rd.
  // Direct sensor events exercise the actual HUD pipeline before Here gets the heading.
  await page.evaluate(() => {
    window.dispatchEvent(
      Object.assign(new window.Event("deviceorientation"), {
        absolute: false,
        alpha: 190
      })
    );
  });
  assert.equal(await page.evaluate(() => window.GridWildCompass.getState().heading), null);
  await page.evaluate(() => {
    window.dispatchEvent(
      Object.assign(new window.Event("deviceorientationabsolute"), {
        absolute: true,
        alpha: 79.3
      })
    );
  });
  await page.waitForFunction(
    () => {
      const frame = window.walkFrames.at(-1);
      return !!frame && Math.abs(frame.yaw - 270) < 0.5 && !frame.active;
    },
    null,
    { timeout: 6000 }
  );
  const heading = await page.evaluate(() => {
    const compass = window.GridWildCompass.getState();
    const wrap = document.querySelector(".gw-user-heading-wrap");
    return {
      bearing: window.__gwCompassMapBearing,
      camera: window.walkFrames.at(-1).yaw,
      marker: Number(wrap.style.transform.match(/rotate\(([\d.]+)deg/)[1]),
      offset: compass.reading.offset
    };
  });
  assert.ok(Math.abs(heading.offset + 10.7) < 0.5);
  assert.ok(Math.abs(heading.bearing - heading.camera) < 0.01);
  assert.ok(Math.abs(heading.marker - heading.camera) < 0.01);
  await page.waitForFunction(() =>
    document.querySelector("#gwCompassDebug")?.innerText.includes("280.7")
  );
  await page.getByRole("button", { name: "Close compass diagnostics" }).tap();
  console.log("Android compass", heading);
};
