/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkAtmosphere(page, webgl, classic) {
  const root = page.locator("#gwHereImmersiveViewport");
  await page.evaluate(() => {
    document.getElementById("gwHudViewSwitch").click();
    window.setDay = window.GridWildPreviewSky;
  });
  await root.locator('[data-layer="osm-water"]').first().waitFor({ state: "attached" });
  await page.waitForTimeout(1200);
  assert.equal(await root.locator("canvas").count(), webgl ? 1 : 0);
  const preview = process.env.GW_SKY_PREVIEW;
  const frames = {};
  for (const [name, altitude, yaw, pitch, zoom] of [
    ["day", 35, 0, 48, 1], ["sunset", 2, 0, 48, 1], ["twilight", -8, 0, 48, 1],
    ["night", -25, 0, 48, 1], ["wide", 24, 160, 65, 0.39], ["close", 24, 160, 55, 1.8]
  ]) {
    const state = await page.evaluate(([alt, angle, tilt, z]) => {
      window.GridWildPreviewSky = sky => {
        window.setDay(sky);
        sky.sun.altitudeDeg = alt;
        sky.moon.altitudeDeg = alt < -5 ? 30 : -30;
      };
      window.drawCurrent(angle, tilt, z, false);
      const el = document.getElementById("gwHereImmersiveViewport");
      const has = id => !!el.querySelector('[data-layer="' + id + '"]');
      return {
        sky: document.querySelectorAll("#gwHereSkyGradient").length,
        clouds: has("atlas-clouds"), haze: has("horizon-mist"), sun: has("sun"),
        stars: has("sky-stars"), moon: has("moon"), water: !!el.querySelector('[data-water="atlas"]'),
        mist: el.querySelector("#gwFarMist")?.getAttribute("y1"),
        valid: !/NaN|Infinity|undefined/.test(el.innerHTML),
        ridges: el.querySelectorAll('[data-layer="elevation-ridge"]').length
      };
    }, [altitude, yaw, pitch, zoom]);
    if (preview) await page.screenshot({ path: preview + name + ".png", scale: "css" });
    assert.equal(state.sky, 1);
    assert.ok(state.valid, name);
    if (name !== "close") assert.equal(state.clouds, !classic);
    frames[name] = state;
  }
  assert.ok(frames.day.sun && !frames.day.stars && frames.sunset.sun);
  assert.ok(frames.night.moon && frames.night.stars && !frames.night.sun);
  assert.ok(frames.day.water && frames.night.water);
  if (classic) return;
  assert.ok(frames.day.haze && frames.day.ridges && frames.day.ridges <= 4);
  assert.notEqual(frames.day.mist, frames.wide.mist);
  const stats = await page.evaluate(() => {
    const current = window.GridWildHereAtmosphere;
    const times = [[], []], deltas = [];
    window.GridWildPreviewSky = window.setDay;
    for (let i = -2; i < 11; i++) {
      for (const active of i % 2 ? [1,0] : [0,1]) {
        window.GridWildHereAtmosphere = active ? current : null;
        const ms = window.drawCurrent(i * 12, 48, 1, false);
        if (i >= 0) times[active].push(ms);
      }
      if (i >= 0) deltas.push(times[1][i] - times[0][i]);
    }
    window.GridWildHereAtmosphere = current;
    const median = a => +a.sort((x,y) => x-y)[Math.floor(a.length/2)].toFixed(2);
    return { previousMs: median(times[0]), updatedMs: median(times[1]), pairedDeltaMs: median(deltas) };
  });
  console.log({ webgl, ...stats });
};
