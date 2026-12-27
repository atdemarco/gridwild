const assert = require("node:assert/strict");

module.exports = async function checkAmbient(page, gpu, off, noWildlife, site) {
  const root = "#gwHereImmersiveViewport";
  assert.equal(!!await page.locator(root+" canvas").count(),gpu);
  assert.equal(await page.evaluate(()=>!!window.GridWildHereAmbient),!off);
  assert.equal(await page.evaluate(()=>!!window.GridWildHereWildlife),!off && !noWildlife);
  const animations = () => page.locator(root+" [data-ambient]").evaluateAll(nodes =>
    nodes.flatMap(n => n.getAnimations({subtree:true}).map(a=>a.animationName)));
  const replay = kind => page.evaluate(name=>{
    window.GridWildPreviewAmbient = name;
    window.dispatchEvent(new Event("gwNatureMotionChange"));
  },kind);
  if (off) {
    await replay("birds");
    await page.waitForTimeout(400);
    assert.equal(await page.locator(root+" [data-ambient]").count(),0);
    assert.equal(await page.evaluate(()=>window.gridWildNatureMotion()),true);
    console.log("Ambient module skipped independently of wind and water");
    return;
  }
  const kinds = site === "basin" ? ["waterfowl","dragonfly"] :
    ["butterfly","leaf","fireflies","birds",...(noWildlife ? [] : ["songbird","moth"])];
  for (const kind of kinds) {
    await replay(kind);
    await page.waitForFunction(k=>document.querySelector('#gwHereImmersiveViewport [data-ambient="'+k+'"]')
      ?.getAnimations({subtree:true}).length, kind, {timeout:8000});
    const count = (await animations()).length;
    assert.ok(count>0 && count<=3,kind+" animation budget");
    const result = await page.locator(root+" [data-ambient]").evaluate(node=>{
      const {view,world} = window.GridWildHerePanel.getVistaScene();
      const targets = ambient => {
        const box = document.createElement("div");
        box.innerHTML = window.GridWildHereSvg.render(world,{...view,ambient});
        return [...box.querySelectorAll("[data-pick]")].map(n=>n.dataset.pick);
      };
      return { inert:getComputedStyle(node).pointerEvents==="none" && node.getAttribute("aria-hidden")==="true",
        finite:node.getAnimations({subtree:true}).every(a=>a.effect.getComputedTiming().endTime<=7900),
        without:targets(null), with:targets(view.ambient) };
    });
    assert.ok(result.inert && result.finite);
    assert.deepEqual(result.with,result.without);
  }
  console.log(gpu ? "WebGL" : "SVG",site,kinds.join(", "),"finite animations and unchanged pick targets");
  if (site === "basin") return;
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.waitForTimeout(400);
  assert.deepEqual(await animations(),[]);
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.evaluate(()=>document.querySelector('[aria-label="Open settings"]').click());
  const toggle = page.locator("#togglePlantWind_clone");
  await toggle.evaluate(el=>el.click());
  await page.waitForFunction(()=> !window.gridWildNatureMotion() &&
    !document.querySelector("#gwHereImmersiveViewport [data-ambient]"));
  await toggle.evaluate(el=>el.click());
  await page.waitForFunction(()=>document.querySelector("#gwHereImmersiveViewport [data-ambient]")?.getAnimations({subtree:true}).length);
  await page.waitForTimeout(8100);
  assert.deepEqual(await animations(),[],"all animation work ends at rest");
  await page.evaluate(()=>window.GridWildHerePanel.refresh());
  await page.waitForTimeout(450);
  assert.deepEqual(await animations(),[],"refresh must not replay the effect");
  console.log(gpu ? "WebGL" : "SVG","ambient controls, idle and refresh passed");
};
