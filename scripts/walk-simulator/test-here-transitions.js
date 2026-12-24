/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkTransitions(page, webgl, classic) {
  const shots = process.env.GW_TRANSITION_PREVIEW;
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  const root = page.locator("#gwHereImmersiveViewport");
  await root.locator('[data-layer="road-surfaces"]').first().waitFor({state:"attached"});
  await page.waitForTimeout(1400);
  await page.evaluate(() => {
    const svg = window.GridWildHereSvg;
    const draw = svg.render;
    svg.render = (world, view, layer) => {
      window.scene = {world,view};
      return draw(world, view, layer);
    };
  });
  if (process.argv.includes("--horizon")) {
    await page.waitForFunction(() => {
      window.drawCurrent(0,48,1,false);
      return window.scene.world.distance.heat.length > 1500;
    }, null, {polling:500, timeout:30000});
  }
  let tapers = 0;
  for (const [name, yaw, zoom] of [["walking",0,1],["avenue",42,0.58],["overview",90,0.32],["west",245,0.52]]) {
    const stats = await page.evaluate(([angle,scale]) => {
      window.drawCurrent(angle,48,scale,false);
      const el = document.getElementById("gwHereImmersiveViewport");
      const {world} = window.scene;
      const {distance,featureRenderBounds:b} = world;
      const count = id => el.querySelectorAll('[data-layer="'+id+'"]').length;
      const paths = el.querySelectorAll('[data-layer="distance-line"] path');
      const segments = [...paths].reduce((n,p) => n+p.getAttribute("d").split("M").length-1, 0);
      const squares = [...el.querySelectorAll('[data-layer="distance-heat"] path')]
        .filter(path => !path.getAttribute("fill").startsWith("rgba(9,12,14,"))
        .reduce((n,p) => n+p.getAttribute("d").split("M").length-1, 0);
      const {project} = window.GridWildHereSvg.projection(world, window.scene.view);
      const {w,h} = window.scene.view;
      const visible = distance.heat.filter(cell => {
        const p = project(cell.ix+0.5,cell.iy+0.5,cell.z);
        return p.x>=0 && p.x<=w && p.y>=0 && p.y<=h;
      });
      return {grid:world.cells.length, near:b.maxIx-b.minIx+1, lines:count("distance-line"),
        visible:visible.length, filtered:visible.filter(c=>c.style===null).length,
        unstyled:visible.filter(c=>c.style===undefined).length,
        smooth:!!distance.blend, segments, squares, tapers:el.querySelectorAll('[data-surface="extension"][d*="Z"]').length,
        bounded:segments <= distance.limits.lineLimit && squares <= distance.limits.heatLimit,
        heat:distance?.heat.length, trees:count("tree"), houses:count("buildings"),
        valid:!el.querySelector('path[d*="NaN"],path[d*="Infinity"]'), canvas:!!el.querySelector("canvas")};
    }, [yaw,zoom]);
    console.log(name, JSON.stringify(stats));
    assert.equal(stats.canvas, webgl);
    assert.equal(stats.smooth, !classic);
    assert.ok(stats.valid && stats.bounded && stats.lines > 0);
    if (process.argv.includes("--horizon")) assert.ok(stats.squares > 0);
    tapers += stats.tapers;
    if (shots) await page.screenshot({ path: shots + name + ".png", scale:"css" });
  }
  assert.equal(tapers > 0, !classic);
  if (classic) return;
  const timing = await page.evaluate(() => {
    const api = window.GridWildHereDistance, svg = window.GridWildHereSvg;
    const prepare = api.prepare, draw = svg.render;
    let previous;
    api.prepare = (world, options) => {
      previous = prepare(world, {...options, smooth:false});
      return prepare(world, options);
    };
    window.drawCurrent(0,48,0.58,true);
    api.prepare = prepare;
    const current = window.scene.world.distance;
    if (current.lines.length !== previous.lines.length || current.heat.length !== previous.heat.length)
      throw Error("Changed source data during transitions");
    let headingDeg, enabled;
    svg.render = (world,view,layer) => draw(
      enabled ? world : {...world,distance:previous}, {...view,headingDeg}, layer);
    const times = [[],[]];
    for (let i=-3;i<15;i++) {
      headingDeg = 24*i;
      for (const mode of i%2 ? [1,0] : [0,1]) {
        enabled = mode;
        const ms = window.drawCurrent(0,48,0.58,true,"immersive",false,true);
        if (i>=0) times[mode].push(ms);
      }
    }
    svg.render = draw;
    const median = samples => +samples.sort((a,b)=>a-b)[7].toFixed(2);
    const pairedMs = median(times[1].map((t,i)=>t-times[0][i]));
    return {pairedMs, classicMs:median(times[0]), smoothMs:median(times[1])};
  });
  console.log({webgl, ...timing});
};
