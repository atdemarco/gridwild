/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkVegetation(page, webgl, classic) {
  const root = page.locator("#gwHereImmersiveViewport");
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await root.locator('[data-pick^="building:"]').first().waitFor();
  await page.waitForTimeout(1100);
  assert.equal(await root.locator("canvas").count(), webgl ? 1 : 0);
  const preview = process.env.GW_PLANT_PREVIEW;
  await page.evaluate(() => {
    const model = window.GridWildHereWorld;
    const build = model.build;
    model.build = input => {
      // Hold the same location, geometry and light for the seasonal comparison.
      const sky = { ...input.sky, month: window.plantMonth || 6 };
      const world = build({ ...input, sky, vegetation: window.compareOld ? null : input.vegetation });
      window.plantWorld = world;
      return world;
    };
  });
  const views = [];
  for (const [name, month, zoom] of [["april", 4, 1.45], ["july", 7, 1.45], ["october", 10, 1.45],
    ["january", 1, 1.45], ["overview", 1, 0.5], ["walking", 1, 1]]) {
    await page.evaluate(([m,z]) => {
      window.plantMonth = m;
      window.drawCurrent(0, 48, z, false);
    }, [month, zoom]);
    const state = await root.evaluate(el => {
      const trees = [...el.querySelectorAll('[data-layer="tree"]')];
      return {
        positions: trees.map(tree => tree.getAttribute("transform")),
        atlas: !!window.plantWorld.vegetation,
        color: el.querySelector("#gwCrown0").innerHTML,
        pine: el.querySelector("#gwCrown1").innerHTML
      };
    });
    assert.equal(state.atlas, !classic);
    assert.ok(state.positions.length && state.positions.length <= 140);
    assert.doesNotMatch(state.positions.join(""), /NaN|Infinity/);
    views.push(state);
    if (preview) await page.screenshot({ path: preview + name + ".png", scale: "css" });
  }
  const seasons = views.slice(0, 4);
  assert.equal(new Set(seasons.map(s => s.color)).size, classic ? 1 : 4);
  assert.equal(new Set(seasons.map(s => s.pine)).size, 1);
  for (const s of seasons) assert.deepEqual(s.positions, seasons[0].positions);
  if (classic) return;

  const stats = await page.evaluate(() => {
    // Compare the same input with and without 12C, including scene preparation.
    const times = [[], []];
    const deltas = [];
    for (let i = -2; i < 12; i++) {
      for (const mode of i % 2 ? [0,1] : [1,0]) {
        window.compareOld = mode === 0;
        const duration = window.drawCurrent(0, 48, 1, false);
        if (i >= 0) times[mode].push(duration);
      }
      if (i >= 0) deltas.push(times[1][i] - times[0][i]);
    }
    return [...times, deltas].map(a => {
      a.sort((x,y) => x-y);
      return +((a[5] + a[6]) / 2).toFixed(2);
    });
  });
  console.log({ webgl, plants: views.map(s => s.positions.length), previousMs: stats[0],
    updatedMs: stats[1], pairedDeltaMs: stats[2] });
};
