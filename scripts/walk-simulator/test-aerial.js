const assert = require("node:assert/strict");

module.exports = async function checkAerial(page, site, sky, out, gpu, classic) {
  const name = ["aerial",site,sky,gpu ? "gl" : "svg",classic ? "classic" : "new"].join("-");
  await page.screenshot({path:out+"/"+name+".png",scale:"css"});
  const result = await page.evaluate(({classic,gpu}) => {
    const {world,view} = window.GridWildHerePanel.getVistaScene();
    const root = document.getElementById("gwHereImmersiveViewport");
    if (!!view.aerial === classic || !!root.querySelector("canvas") !== gpu) throw Error("Unexpected renderer");
    const sample = document.createElement("div");
    const render = window.GridWildHereSvg.render;
    let poses=0, ridges=0;
    for (let i=0;i<24;i++) {
      const camera = {...view,headingDeg:i*35%360,zoom:[.42,1,1.6][i%3]};
      if (i%2) Object.assign(camera,{w:view.h,h:view.w,pitchDeg:48});
      const layer = {};
      const markup = render(world,camera,layer);
      if (/NaN|Infinity|undefined/.test(markup+layer.background)) throw Error("Invalid geometry");
      if (!!layer.aerial === classic) throw Error("Wrong air uniform");
      const picks = s => (s.match(/data-pick="[^"]+"/g)||[]).join();
      if (picks(markup)!==picks(render(world,{...camera,aerial:false},{}))) throw Error("Tap targets changed");
      sample.innerHTML = layer.background + markup;
      for (const ref of sample.querySelectorAll('[fill^="url(#gwRange"]')) {
        if (!sample.querySelector(ref.getAttribute("fill").slice(4,-1))) throw Error("Missing ridge gradient");
        ridges++;
      }
      const mist = sample.querySelector("#gwFarMist");
      if (mist && +mist.getAttribute("y2") >= layer.camera.targetScreenY) throw Error("Mist reached the avatar");
      poses++;
    }
    return {poses,ridges};
  },{classic,gpu});
  console.log(name,result);
  if (!classic && site==="yosemite") assert(result.ridges>0);
  return result;
};
