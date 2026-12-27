const assert = require("node:assert/strict");

// Same loaded terrain, camera and feature budgets. The timing includes SVG
// generation and DOM insertion, excluding deferred layout and GPU paint.
module.exports = async function checkGrounding(page, site, sky, out) {
  const root = page.locator("#gwHereImmersiveViewport");
  await root.locator('[data-layer="boot-shade"]').waitFor({ state: "attached", timeout: 8000 });
  await page.screenshot({ path: out + "/grounding-" + site + "-" + sky + ".png", scale: "css" });
  const result = await page.evaluate(() => {
    const {world,view} = window.GridWildHerePanel.getVistaScene();
    const host = document.createElement("div");
    const samples = [[],[]];
    const nodes = [0,0];
    let trees = 0, footings = 0;
    for (let i = 0; i < 29; i++) {
      const pose = {...view, headingDeg:i*41%360, zoom:[1,1.6,.42][i%3]};
      if (i%2) Object.assign(pose, {w:view.h,h:view.w,pitchDeg:48});
      const input = {...world, detail:{...world.detail,lightweightMotion:i%4<2}};
      const targets = [];
      for (const mode of i%2 ? [0,1] : [1,0]) {
        const start = performance.now();
        const html = window.GridWildHereSvg.render(input,{...pose,grounding:!!mode},{});
        host.innerHTML = html;
        if (i>=4) samples[mode].push(performance.now()-start);
        if (/NaN|Infinity/.test(html)) throw Error("Invalid coordinates");
        nodes[mode] += host.querySelectorAll("*").length;
        targets[mode] = [...host.querySelectorAll("[data-pick]")].map(g=>g.dataset.pick).join();
        if (mode) {
          for (const use of host.querySelectorAll("use")) {
            const ref = use.getAttribute("href");
            if (ref?.startsWith("#gw") && !host.querySelector(ref)) throw Error("Dangling "+ref);
          }
          if (host.querySelector('[data-layer="ground-shade"]')) footings++;
          trees += host.querySelectorAll('ellipse[fill="url(#gwTreeShade)"]').length;
        }
      }
      if (targets[0] !== targets[1]) throw Error("Pick targets changed at pose " + i);
    }
    const median = row => +row.sort((a,b)=>a-b)[12].toFixed(2);
    return {footings,trees, nodes:nodes.map(n=>Math.round(n/29)),
      deltaMs:median(samples[1].map((t,i)=>t-samples[0][i])), drawMs:samples.map(median)};
  });
  if (site === "rabaut") assert(result.footings && result.trees);
  console.log(site, result);
  return {site,...result};
};
