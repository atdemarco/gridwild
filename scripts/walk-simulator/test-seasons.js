const assert = require("node:assert/strict");

module.exports = async function checkSeasons(page,out,gpu,classic) {
  const backend = gpu ? "gl" : "svg";
  const scope = "#gwHereImmersiveViewport";
  assert.equal(await page.locator(scope+" canvas").count(),gpu ? 1 : 0);
  assert.equal(await page.evaluate(()=>!!window.GridWildHereSeasons),!classic);
  let baseline;
  for (const month of [4,7,10,1]) {
    await page.evaluate(m=>window.GridWildPreviewMonth(m),month);
    await page.waitForFunction(m=>window.GridWildHerePanel.getVistaScene().world.sky.month===m,month);
    const {state,shapes,season} = await page.evaluate(selector=>{
      const root = document.querySelector(selector);
      const {world,view} = window.GridWildHerePanel.getVistaScene();
      const crowns = [...root.querySelectorAll("[data-plant]")];
      for(const node of crowns) {
        const id = node.querySelector("use[href^='#gwCrown']").getAttribute("href");
        if (!root.querySelector(id)) throw Error("Missing crown "+id);
      }
      return {season:world.seasons?.month,shapes:crowns.map(c=>Number(c.dataset.plant)),state:{
        camera:[view.pitchDeg,view.headingDeg,view.zoom],
        roots:crowns.map(c=>c.getAttribute("transform")),
        targets:[...root.querySelectorAll("[data-pick]")].map(n=>n.dataset.pick),
        heat:world.cells.filter(c=>c.heat.heatVisible).map(c=>[c.key,c.heat.fillColor,c.heat.fillOpacity])
      }};
    },scope);
    assert.equal(season,classic ? undefined : month);
    assert.ok(state.roots.length && state.heat.length);
    baseline ||= state;
    assert.deepEqual(state,baseline,"Month changed placement, interaction or heat");
    if (classic || month===7) assert.ok(shapes.every(id=>id<13));
    else if (month===4) assert.ok(shapes.includes(15));
    else if (month===10) assert.ok(new Set(shapes.filter(id=>id>=16 && id<=18)).size>1);
    else assert.ok(shapes.some(id=>id===13 || id===14));
    await page.screenshot({path:out+"/seasons-"+backend+(classic?"-classic":"")+"-"+month+".png",scale:"css"});
  }
  // Restore the same location as a saved composition. It must rebuild with
  // the prior art even though the camera has not crossed a grid boundary.
  await page.evaluate(()=>{
    const panel = window.GridWildHerePanel;
    const {view} = panel.getVistaScene();
    panel.restoreVistaCamera({mode:"3d",cameraZoom:view.zoom,pitch:view.pitchDeg,bearing:view.headingDeg});
  });
  await page.waitForFunction(()=>window.GridWildHerePanel.getVistaScene()?.world &&
    !window.GridWildHerePanel.getVistaScene().world.seasons,null,{timeout:6500});
  console.log(backend,classic?"classic":"seasonal",baseline.roots.length,"plants,",baseline.heat.length,
    "heat cells, camera, pick targets and Vista restoration passed");
};
