const assert = require("node:assert/strict");

module.exports = async function checkRipples(page, name, classic, gpu) {
  if (!classic && name.startsWith("water-basin-")) assert(await page.evaluate(()=>{
    const root = document.getElementById("gwHereImmersiveViewport");
    const y = +root.querySelector("#gwHereSkyGradient").getAttribute("y2");
    return [...root.querySelectorAll('[data-layer="osm-habitat"]')].every(g=>g.getBBox().y>=y-5);
  }), "A park crossed the Tidal Basin skyline");
  const result = await page.evaluate(classic => {
    const {world,view} = window.GridWildHerePanel.getVistaScene();
    const root = document.getElementById("gwHereImmersiveViewport");
    if (!!view.ripples === classic) throw Error("Unexpected ripples setting");
    const waves = root.querySelectorAll(".gw-water-wave");
    for (const wave of waves) {
      const anim = wave.getAnimations()[0];
      if (!anim || anim.effect.getTiming().iterations !== 2) throw Error("Missing bounded animation");
      const matrix = ms => {
        anim.currentTime = anim.effect.getTiming().delay + ms;
        return getComputedStyle(wave).transform;
      };
      if (matrix(4500)===matrix(5895)) throw Error("No ripple motion");
    }
    const host = document.createElement("div");
    let poses = 0;
    const render = window.GridWildHereSvg.render;
    if (!classic) for (let i=0; i<12; i++) {
      const camera = {...view,headingDeg:i*30,zoom:[1,1.6,.42][i%3],breezeMs:0};
      if (i%2) Object.assign(camera,{w:view.h,h:view.w,pitchDeg:48});
      const html = render(world,camera,{});
      if (/NaN|Infinity|undefined/.test(html)) throw Error("Invalid coordinates");
      const picks = s => (s.match(/data-pick="[^"]+"/g)||[]).join();
      if (picks(html)!==picks(render(world,{...camera,ripples:false},{}))) throw Error("Changed tap targets");
      host.innerHTML=html;
      const surface = host.querySelector('[data-layer="water-reflection"]');
      if (surface) {
        if (surface.getAttribute("clip-path") !== "url(#gwWetSurface)" ||
            !host.querySelector("#gwWetSurface use")) throw Error("Missing water clip");
        for (const ref of host.querySelectorAll('[data-water="atlas"] use'))
          if (!host.querySelector(ref.getAttribute("href"))) throw Error("Missing surface path");
        if (surface.querySelectorAll(".gw-water-wave").length>3) throw Error("Motion budget exceeded");
        poses++;
      }
    }
    return {gpu:!!root.querySelector("canvas"), water:world.water.length,
      waves:waves.length, poses,
      areas:world.water.filter(f=>f.closed).length,
      visible:!!root.querySelector('[data-layer="water-reflection"]')};
  },classic);
  console.log(name,result);
  assert.equal(result.gpu,gpu);
  assert(result.water);
  if (!classic) assert(result.poses>0);
  if (!classic && name.startsWith("water-basin-")) {
    assert(result.visible && result.waves>0);
    await page.emulateMedia({reducedMotion:"reduce"});
    const running = () => page.locator("#gwHereImmersiveViewport .gw-water-wave")
      .evaluateAll(nodes=>nodes.some(n=>n.getAnimations().length>0));
    assert.equal(await running(),false);
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.evaluate(()=>document.querySelector('[aria-label="Open settings"]').click());
    const toggle = page.locator("#togglePlantWind_clone");
    await toggle.evaluate(el=>el.click());
    await page.waitForFunction(()=>!document.querySelector("#gwHereImmersiveViewport .gw-water-wave"));
    assert(await page.locator('#gwHereImmersiveViewport [data-layer="water-reflection"]').count());
    await toggle.evaluate(el=>el.click());
    await page.waitForFunction(()=>document.querySelector("#gwHereImmersiveViewport .gw-water-wave")?.getAnimations().length);
    await page.waitForTimeout(10000);
    assert.equal(await running(),false);
  }
  return result;
};
