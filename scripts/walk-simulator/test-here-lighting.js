/* global window, document, createImageBitmap, Blob */
const assert = require("node:assert/strict");

// Use the app's palettes, terrain projection and renderer on an unobstructed
// test patch. Read the composited pixels, including the ground under the heat.
module.exports = async function checkLighting(page, webgl, rollback) {
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await page.locator('#gwHereImmersiveViewport [data-layer="buildings"]').first().waitFor({state:"attached"});
  await page.waitForTimeout(900);
  const lenses = ["classic","richness","breadth","dominantlife","seasonalpulse","stability"];
  const enabled = await page.evaluate(({lenses,webgl}) => {
    const svg = window.GridWildHereSvg;
    const draw = svg.render;
    let base;
    svg.render = (world,...args) => { base = world; return draw(world,...args); };
    try { window.drawCurrent(0,48,1,false); } finally { svg.render = draw; }
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0 auto auto 0;z-index:2147483647;width:390px;height:480px;background:#161616";
    host.id = "testLighting";
    // Resolve the test scene's SVG paint IDs before those of the live HUD.
    document.body.prepend(host);
    const gpu = webgl && window.GridWildHereWebGL.create(()=>{});
    const origin = base.cameraCell;
    const view = {w:390,h:480,headingDeg:0,pitchDeg:60,fovDeg:52,zoom:1.1,aerial:true};
    const cells = [];
    for (let j=0; j<lenses.length; j++) for (let i=0; i<6; i++) {
      const metrics = { count:[1,3,6,10,18,30][i],species:[1,2,3,6,12,24][i],observers:1+i,
        iconic_n:i+1, dominant_iconic:window.GWLenses.dominantLifeGroups[i].iconic,
        peak_month:i*2+1, seasonal_strength:0.85, month_entropy:0.72*i };
      const heat = {...window.GWLenses.compose(metrics,lenses[j]),heatVisible:true};
      cells.push({ix:origin.ix+i-3,iy:origin.iy+3-j,metrics,heat,osm:{landuseClass:"wood"}});
    }
    window.lightFrame = (phase,classic,aerial) => {
      view.aerial = aerial;
      const altitudeDeg = {day:55,sunset:1,night:-24}[phase];
      const sky = {...base.sky,phase,sun:{altitudeDeg,azimuthDeg:175},moon:{altitudeDeg:38,azimuthDeg:25},moonPhase:0.6};
      const world = {...base,sky,player:null,centerCell:null,cells:cells.slice(),maxCount:30,
        buildings:[],trees:[],water:[],habitats:[{closed:true,landuse:"wood",tags:{natural:"wood"},
          points:[[-5,-5],[5,-5],[5,6],[-5,6]].map(([x,y])=>({ix:origin.ix+x,iy:origin.iy+y}))}],
        roads:[],trails:[],places:{place:[],water:[],habitat:[]},
        patches:[],niches:[],questRegions:[],layers:null,features:null,waterArt:null,distance:null,
        elevation:{hasElevation:false,zAt:()=>0},detail:{...base.detail,lightweightMotion:true}};
      world.heatLight = classic ? null : window.GridWildHereLandscape.heatLight(sky);
      world.terrain = window.GridWildHereTerrain.prepare(world,{});
      if (gpu) gpu.draw(host,{world,view});
      else host.innerHTML = draw(world,view);
      const {project} = svg.projection(world,view);
      return cells.map(c=>project(c.ix+0.5,c.iy+0.5,0));
    };
    return !!base.heatLight;
  }, {lenses,webgl});
  assert.equal(enabled, !rollback, "The HUD honors the lighting switch");
  const shots = process.env.GW_LIGHT_PREVIEW;
  const rows = [];
  const near = new Map();
  for (const [classic,aerial] of [[true,true],[false,false],[false,true]]) {
    const frames = [];
    for (const phase of ["day","sunset","night"]) {
      const points = await page.evaluate(args=>window.lightFrame(...args),[phase,classic,aerial]);
      const png = await page.screenshot({clip:{x:0,y:0,width:390,height:480},scale:"css",
        ...(shots && {path:shots+(classic?"old-":aerial?"new-":"previous-")+phase+".png"})});
      frames.push(await page.evaluate(async ({image,points})=>{
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(window.atob(image),c=>c.charCodeAt(0))],{type:"image/png"}));
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d",{willReadFrequently:true});
        ctx.drawImage(bitmap,0,0);
        return points.map(p=>Array.from(ctx.getImageData(Math.floor(p.x),Math.floor(p.y),1,1).data).slice(0,3));
      },{image:png.toString("base64"),points}));
      if (!aerial) near.set(phase,frames.at(-1).flat());
      else if (!classic) {
        const maxDelta = Math.max(...frames.at(-1).flat().map((n,i)=>Math.abs(n-near.get(phase)[i])));
        console.log({phase,maxDelta});
        assert.ok(maxDelta <= 10, "Unexpected color shift under nearby heat");
      }
    }
    const drift = frames[0].map((_,i)=>[0,1,2].reduce((sum,k)=>{
      const samples = frames.map(f=>f[i][k]);
      return sum+Math.max(...samples)-Math.min(...samples);
    },0)/3);
    const means = lenses.map((_,i)=>+(drift.slice(i*6,i*6+6).reduce((a,b)=>a+b)/6).toFixed(1));
    assert.ok(new Set(frames[0].map(rgb=>rgb.join())).size > 24);
    console.log({webgl,classic,aerial,means});
    if (aerial) rows.push(means);
  }
  lenses.forEach((lens,i) => {
    assert.ok(rows[1][i] > 0 && rows[1][i] < rows[0][i] * 0.9,
      lens + " retains a subtle day/night change with less color drift over woodland");
  });
};
