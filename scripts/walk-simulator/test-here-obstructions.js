/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkObstructions(page, webgl, classic) {
  const host = page.locator("#gwHereImmersiveViewport");
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await host.locator('[data-pick^="building:"]').first().waitFor();
  await page.waitForTimeout(1200);
  assert.equal(await host.locator("canvas").count(), webgl ? 1 : 0);
  const result = await page.evaluate(() => {
    const el = document.getElementById("gwHereImmersiveViewport");
    const svg = window.GridWildHereSvg, draw = svg.render;
    let enabled = true, headingDeg = 0;
    svg.render = (world,view,layer) => {
      const active = {...view,headingDeg};
      if (!enabled) active.obstructions = null;
      return draw(world,active,layer);
    };
    // Same world and camera sequence, with the original check as control.
    const times = [[],[]];
    for (let i=-3; i<15; i++) {
      headingDeg = 24*i;
      for (const mode of i%2 ? [1,0] : [0,1]) {
        enabled = !!mode;
        const t = window.drawCurrent(0,48,0.72,true,"immersive",false,i>-3);
        if (i>=0) times[mode].push(t);
      }
    }
    const median = a => +a.sort((a,b)=>a-b)[7].toFixed(2);
    const delta = median(times[1].map((n,i)=>n-times[0][i]));
    // Move a test footprint through the same line of sight on both backends.
    // Keep the scene's building index intact so real touches can inspect it.
    let offset = 0, modern, frames = [];
    svg.render = (world,view,layer) => {
      modern = !!view.obstructions;
      const focus = view.walk?.point || {ix:world.player.cell.ix+0.5,iy:world.player.cell.iy+0.5};
      const at = (x,y) => ({ix:focus.ix+offset+x,iy:focus.iy+y});
      const block = {...world.buildings[0], name:"Test building",center:at(0,-1),lift:3.5,
        ring:[at(-1,-1.6),at(1,-1.6),at(1,-0.4),at(-1,-0.4)],winding:1};
      world.buildings = [block,...world.buildings.slice(1)];
      return draw(world,{...view,headingDeg:0},layer);
    };
    for (let i=0;i<=20;i++) {
      offset = (20-i)*0.1;
      window.drawCurrent(0,48,1,false,"immersive",false,i>0);
      const node = el.querySelector('[data-pick="building:0"]');
      frames.push(Number(node.getAttribute("opacity")));
    }
    const box = el.querySelector('[data-pick="building:0"]').getBoundingClientRect();
    return {modern,frames,x:box.left+box.width*0.25,y:box.top+box.height*0.55,
      delta,previous:median(times[0]),updated:median(times[1])};
  });
  console.log({webgl, ...result});
  assert.equal(result.modern, !classic);
  assert.ok(result.frames[0] > 0.8 && result.frames.at(-1)>0 && result.frames.at(-1)<0.3);
  if (!classic) assert.ok(new Set(result.frames).size >= 5);
  const preview = process.env.GW_OBSTRUCTION_PREVIEW;
  if (preview) await page.screenshot({path:preview+"wall.png",scale:"css"});
  await page.touchscreen.tap(result.x,result.y);
  await page.locator("#gwHereInspect").getByText("Building",{exact:true}).waitFor({timeout:6000});
};
