/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkFraming(page, webgl, classic) {
  const viewport = "#gwHereImmersiveViewport";
  const preview = process.env.GW_FRAMING_PREVIEW;
  await page.evaluate(() => {
    const api = window.GridWildHereSvg, draw = api.render;
    api.render = (world, view, layer) => {
      const markup = draw(world, view, layer);
      if (view.walk) {
        const { headingDeg, pitchDeg, zoom, w, h, fovDeg } = view;
        const camera = api.projection(world, view);
        window.framingScene = { world, view, camera };
        window.cameraFrame = { headingDeg, pitchDeg, zoom, w, h, fovDeg, focal: camera.focal,
          targetRatio: view.targetRatio,
          following: view.walk.following, cells: world.cells.length };
      }
      return markup;
    };
    document.getElementById("gwHudViewSwitch").click();
  });
  await page.waitForSelector(viewport + ' [data-pick^="building:"]');
  await page.waitForTimeout(1100);
  async function inspect(width, height, name) {
    await page.setViewportSize({width, height});
    await page.waitForFunction(() => {
      const frame = window.cameraFrame;
      return frame && Math.abs(frame.w/frame.h - window.innerWidth/window.innerHeight) < 0.01;
    });
    await page.waitForTimeout(350);
    const frame = await page.evaluate(() => {
      const root = document.getElementById("gwHereImmersiveViewport");
      const sky = root.querySelector("#gwHereSkyGradient");
      const player = root.querySelector("[data-character]").getBoundingClientRect();
      const canvas = root.querySelector("canvas");
      const { world, camera } = window.framingScene;
      const { ix, iy } = camera.focus;
      const point = camera.project(ix, iy, world.elevation.zAt(ix, iy));
      const picked = window.GridWildHereInteractions.groundAt(world, camera.project, point);
      return { ...window.cameraFrame, sky: Number(sky.getAttribute("y2")) / window.cameraFrame.h,
        tapError: picked ? Math.hypot(picked.ix-ix, picked.iy-iy) : Infinity,
        button: document.getElementById("btnCamera").getBoundingClientRect().top,
        cone: document.querySelector(".gw-camera-cone").getBBox().width,
        feet: Math.round(player.bottom), head: Math.round(player.top),
        gpu: !!canvas, valid: !/NaN|Infinity/.test(root.innerHTML) };
    });
    if (preview) await page.screenshot({ path: preview + name + ".png", scale: "css" });
    assert.equal(frame.gpu, webgl);
    assert.ok(frame.valid && frame.following);
    assert.ok(frame.tapError < 0.05, "Camera focus missed its ground square");
    if (!classic) assert.ok(frame.feet < frame.button, name + " overlaps camera button");
    console.log(name, frame.fovDeg.toFixed(1), "deg", (100*frame.sky).toFixed(1), "% sky", frame.head, frame.feet, "px", frame.cells, "cells");
    return frame;
  }
  const start = await inspect(390, 844, "portrait");
  assert.equal(start.fovDeg, 52);
  assert.equal(start.pitchDeg, classic ? 48 : 61);
  if (!classic) assert.equal(start.targetRatio, 0.645);
  for (const [width, height] of [[844,390],[740,360],[932,430],[667,375],[1024,768],[780,295]]) {
    const frame = await inspect(width, height, "wide" + width);
    assert.equal(frame.zoom, start.zoom);
    assert.equal(frame.pitchDeg, 48);
    assert.equal(frame.headingDeg, start.headingDeg);
    assert.equal(frame.cells, start.cells);
    if (classic) assert.equal(frame.fovDeg, 52);
    else {
      assert.ok(frame.fovDeg > start.fovDeg && frame.cone > start.cone);
      assert.ok(frame.sky > 0.14 && frame.sky < 0.29);
    }
  }
  const back = await inspect(390, 844, "return");
  assert.equal(back.focal, start.focal);
  assert.equal(back.sky, start.sky);
  // Orbit, tilt and zoom using the production input handlers, then rotate again.
  await page.mouse.move(170, 410);
  await page.mouse.down();
  await page.mouse.move(245, 390, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, 260);
  await page.waitForFunction(() => window.cameraFrame.zoom < 0.9);
  const adjusted = await inspect(390, 844, "adjusted");
  assert.notEqual(adjusted.headingDeg, start.headingDeg);
  assert.notEqual(adjusted.pitchDeg, start.pitchDeg);
  const adjustedWide = await inspect(844,390,"adjustedWide");
  assert.notEqual(adjustedWide.pitchDeg, 48);
  const restored = await inspect(390,844,"restored");
  for (const frame of [adjustedWide, restored])
    for (const prop of ["headingDeg", "zoom"]) assert.equal(frame[prop], adjusted[prop]);
  assert.equal(restored.pitchDeg, adjusted.pitchDeg);
  assert.equal(restored.targetRatio, adjusted.targetRatio);
  // Pinch to the overview limit in landscape, then switch back to portrait.
  await inspect(844,390,"beforePinch");
  const client = await page.context().newCDPSession(page);
  for (const radius of [85, 65, 45, 28, 16]) {
    await client.send("Input.dispatchTouchEvent", {
      type: radius === 85 ? "touchStart" : "touchMove",
      touchPoints: [-1, 1].map((sign, i) => ({ x: 422 + sign * radius, y: 178, id: i + 1 }))
    });
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(650);
  const overview = await inspect(844,390,"overview");
  assert.equal(overview.zoom, 0.32);
  const upright = await inspect(390,844,"overviewPortrait");
  assert.equal(upright.pitchDeg, overview.pitchDeg);
  assert.equal(upright.zoom, overview.zoom);
  assert.equal(upright.headingDeg, overview.headingDeg);
  if (!classic) assert.ok(Math.abs(upright.targetRatio - 0.49) < 1e-6);

  // A saved overview already contains the final tilt. Test both the current
  // schema and an older scenic view without explicit bounds.
  const capture = () => page.evaluate(() => window.GridWildVistaMap.capture());
  const restore = v => page.evaluate(raw => window.GridWildVistaMap.restore(raw), v);
  const saved = await capture();
  await restore({ ...saved, span: undefined, basePitch: undefined, cameraZoom: 1,
    pitch: 38, bearing: 140 });
  await page.waitForFunction(() => window.GridWildHerePanel.getSurveyCamera()?.headingDeg === 140);
  const scenic = await capture();
  assert.equal(scenic.pitch, 38);
  assert.equal(scenic.targetRatio, 0.62);
  await page.mouse.move(195, 395);
  await page.mouse.wheel(0, 240);
  await page.waitForFunction(() => window.GridWildHerePanel.getSurveyCamera()?.manualZoom < 1);
  assert.equal((await capture()).pitch, 38);
  await restore(saved);
  await page.waitForFunction(() => window.GridWildHerePanel.getVistaScene()?.view.cameraBounds);
  const reopened = await capture();
  for (const prop of ["pitch", "fov", "cameraZoom", "bearing", "targetRatio"])
    assert.equal(reopened[prop], saved[prop], prop);
  await page.locator("#recenterFab").tap();
  await page.waitForFunction(() => window.GridWildHerePanel.getVistaScene()?.view.walk?.following);
  const returned = await capture();
  for (const prop of ["pitch", "fov", "cameraZoom", "targetRatio"])
    assert.equal(returned[prop], saved[prop], prop);
};
