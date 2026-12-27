const assert = require("node:assert/strict");

module.exports = async function checkStreets(page,name,classic,gpu) {
  const result = await page.evaluate(classic => {
    const root = document.querySelector("#gwHereImmersiveViewport");
    const count = selector => root.querySelectorAll(selector).length;
    const {world,view} = window.GridWildHerePanel.getVistaScene();
    if (!!view.streetscape === classic) throw Error("Unexpected streetscape flag");
    const draw = window.GridWildHereSvg.render;
    const host = document.createElement("div");
    let poses = 0;
    if (!classic) for (let i = 0; i < 12; i++) {
      const camera = {...view, headingDeg:i*31, zoom:[1,1.6,.42][i%3], reduceDecoration:i===9};
      if (i%2) Object.assign(camera,{w:view.h,h:view.w,pitchDeg:48});
      const input = {...world,detail:{...world.detail,lightweightMotion:i%4===1}};
      const targets = [];
      for (const streetscape of [false,true]) {
        const svg = draw(input,{...camera,streetscape},{});
        if (/NaN|Infinity|undefined/.test(svg)) throw Error("Invalid coordinates");
        host.innerHTML=svg;
        targets.push([...host.querySelectorAll("[data-pick]")].map(el=>
          [el.dataset.pick,el.getAttribute("opacity"),el.getAttribute("aria-label")]).join("|"));
        const ornaments = host.querySelectorAll("[data-bay],[data-eaves],[data-paving]");
        for (const el of ornaments)
          if (el.getAttribute("pointer-events")!=="none") throw Error("Decoration intercepts a tap");
        if ((!streetscape || camera.zoom<.55 || camera.reduceDecoration) && ornaments.length)
          throw Error("Ornaments in a simplified view");
        if (host.querySelectorAll("[data-bay]").length>16 || host.querySelectorAll("[data-eaves]").length>48)
          throw Error("Building detail budget exceeded");
        const paving = [...host.querySelectorAll("[data-paving]")].map(el=>el.getAttribute("d")).join("");
        if ((paving.match(/M/g)||[]).length>64 || (input.detail.lightweightMotion && paving))
          throw Error("Walkway detail budget exceeded");
      }
      if (targets[0] !== targets[1]) throw Error("Targets or obstruction opacity changed");
      poses++;
    }
    return {poses,gpu:!!root.querySelector("canvas"),buildings:count('[data-layer="buildings"]'),
      facades:count("[data-facade]"),walkways:count('[data-surface="walkway"]'),
      bays:count("[data-bay]"),roofs:count("[data-eaves]"),joints:count("[data-paving]")};
  },classic);
  console.log(name,result);
  assert.equal(result.gpu,gpu);
  if (classic) assert.equal(result.bays+result.roofs+result.joints,0);
  else if (name.includes("georgetown")) assert(result.bays && result.roofs && result.joints);
  return result;
};
