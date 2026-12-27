const assert = require("node:assert/strict");

module.exports = async function checkFoliage(page, site, out, gpu) {
  const name = "foliage-" + site + (gpu ? "-gl" : "-svg");
  const viewport = "#gwHereImmersiveViewport";
  await page.screenshot({path:out+"/"+name+".png",scale:"css"});
  const result = await page.evaluate(({viewport,gpu}) => {
    const root = document.querySelector(viewport);
    const {world,view} = window.GridWildHerePanel.getVistaScene();
    if (!view.foliage || !!root.querySelector("canvas") !== gpu) throw Error("Unexpected renderer");
    const crowns = [...root.querySelectorAll('[data-layer="tree"]')];
    const moving = root.querySelectorAll(".gw-breeze");
    const count = crowns.filter(g=>Number(g.dataset.plant)>7).length;
    for (const plant of moving) {
      const animation = plant.getAnimations()[0];
      if (!animation || animation.effect.getTiming().iterations !== 2) throw Error("Missing finite gust");
      animation.pause();
      const pose = t => {
        animation.currentTime = animation.effect.getTiming().delay + t;
        const m = plant.getCTM();
        const root = plant.parentElement.getCTM();
        if (Math.abs(m.e-root.e)+Math.abs(m.f-root.f) > .01) throw Error("Root moved");
        return m.c;
      };
      // The first iteration may have a negative start time after a redraw.
      if (Math.abs(pose(4500)-pose(5535)) < .001) throw Error("No sway");
      animation.play();
    }
    const render = window.GridWildHereSvg.render;
    const host = document.createElement("div");
    for (let i=0;i<12;i++) {
      const pose = {...view, headingDeg:i*31, zoom:[.42,1,1.6][i%3], breezeMs:0};
      if (i%2) Object.assign(pose,{w:view.h,h:view.w});
      const targets = [];
      for (const foliage of [false,true]) {
        const markup = render(world,{...pose,foliage},{});
        if (/NaN|Infinity|undefined/.test(markup)) throw Error("Invalid geometry");
        host.innerHTML=markup;
        targets.push([...host.querySelectorAll("[data-pick],[data-layer=tree]")].map(g=>
          g.dataset.pick || g.getAttribute("transform")+":"+g.getAttribute("opacity")).join("|"));
        for (const use of host.querySelectorAll('[href^="#gwCrown"]')) {
          if (!host.querySelector(use.getAttribute("href"))) throw Error("Missing plant symbol");
        }
        if (host.querySelectorAll(".gw-breeze").length > (foliage ? 10 : 0)) throw Error("Gust budget exceeded");
      }
      if (targets[0] !== targets[1]) throw Error("Target, position or obstruction changed");
    }
    return { trees:crowns.length, newShapes:count, sway:moving.length, poses:12 };
  },{viewport,gpu});
  console.log(name,result);
  if (result.sway) {
    await page.emulateMedia({reducedMotion:"reduce"});
    assert.equal(await page.locator(viewport+" .gw-breeze").evaluateAll(nodes =>
      nodes.some(n=>n.getAnimations().length)), false);
    await page.emulateMedia({reducedMotion:"no-preference"});
  }
  if (site === "creek") {
    await page.evaluate(() => document.querySelector('[aria-label="Open settings"]').click());
    const toggle = page.locator("#togglePlantWind_clone");
    assert.equal(await toggle.isChecked(), true);
    await toggle.evaluate(el=>el.click());
    await page.waitForFunction(() => !document.querySelector("#gwHereImmersiveViewport .gw-breeze"));
    assert.equal(await page.evaluate(()=>localStorage.getItem("gw_here_plant_wind")),"0");
    await toggle.evaluate(el=>el.click());
    assert.equal(await page.evaluate(()=>window.gridWildNatureMotion()),true);
    await page.waitForFunction(()=>document.querySelector("#gwHereImmersiveViewport .gw-breeze")?.getAnimations().length);
    await page.waitForTimeout(10000);
    assert.equal(await page.locator(viewport+" .gw-breeze").evaluateAll(nodes =>
      nodes.some(n=>n.getAnimations().length)),false,"Gust should end while stationary");
  }
  return result;
};
