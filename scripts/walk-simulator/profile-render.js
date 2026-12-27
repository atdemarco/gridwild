// Timers are injected only into the simulator page. Production scripts and
// normal frame timing runs pay no instrumentation cost.
const assert = require("node:assert/strict");
const stages = {
  panel: [
    ["const walk = walkPose(immersive && !selection);", "start"],
    ["if (!immersive && scene && window.GridWildHereLabels)", "scene"]
  ],
  webgl: [
    ["const overlay = svg.render(world, view, layer);", "hud"],
    ["const { sinHeading, cosHeading, sinPitch, cosPitch, focal, targetScreenY, cameraDepth } =", "otherSvg"],
    ["if (!view.optimizeCamera || lastSky !== layer.background)", "terrain"],
    ["front.innerHTML = overlay;", "skyDom"]
  ],
  svg: [
    ["const distance = world.distance?.render", "setup"],
    ["const habitatPolygons = renderHabitatPolygons();", "distance"],
    ["const osmLines = renderRaisedOsmLines();", "areas"],
    ["const paved = world.roadSurfaces && osmLines;", "roads"],
    ["const buildings = renderBuildingExtrusions();", "selection"],
    ["const trees = renderTreeSprites();", "buildings"],
    ["const features = world.features?.render", "trees"]
  ]
};

async function instrument(page) {
  await page.addInitScript(() => {
    let last;
    window.recordStage = name => {
      const now = performance.now();
      if (name === "start") window.stageTimes = {};
      else if (window.stageTimes) window.stageTimes[name] = now - last;
      last = now;
    };
  });
  await page.route(/\/js\/gw-here-(panel|webgl|svg)\.js(?:\?|$)/, async route => {
    const key = new URL(route.request().url()).pathname.split("-").pop().split(".")[0];
    const response = await route.fetch();
    let body = await response.text();
    for (const [anchor, name] of stages[key]) {
      assert.equal(body.split(anchor).length, 2, "Update profile anchor " + name);
      body = body.replace(anchor, 'window.recordStage("' + name + '");\n' + anchor);
    }
    if (key === "webgl") body = body.replace("front.innerHTML = overlay;",
      'front.innerHTML = overlay; window.recordStage("overlayDom");');
    await route.fulfill({ response, body });
  });
}

function summarize(frames) {
  const rows = frames.filter(f => f.stages?.overlayDom != null);
  assert.equal(rows.length, frames.length, "Profiling requires WebGL");
  const result = {};
  for (const reused of [true, false]) {
    const group = rows.filter(f => f.reused === reused);
    if (!group.length) continue;
    const median = values => +values.sort((a,b) => a-b)[Math.floor(values.length / 2)].toFixed(2);
    const costs = Object.fromEntries(Object.keys(group[0].stages).map(key =>
      [key, median(group.map(f => f.stages[key]))]));
    costs.total = median(group.map(f => Object.values(f.stages).reduce((s,t) => s+t, 0)));
    result[reused ? "retained" : "rebuilt"] = costs;
  }
  return result;
}
// Alternate the order on identical poses in the same loaded world. This
// compares SVG generation only, without DOM insertion, GPS noise or network.
async function compareGeometry(page, site) {
  const result = await page.evaluate(() => {
    const { world, view } = window.GridWildHerePanel.getVistaScene();
    if (!view.retainGeometry || !view.walk) throw Error("Expected LW4 full-screen walking");
    const samples = [[], []], roads = [[], []], buildings = [[], []];
    let surfaces = 0;
    const focus = view.walk.focus;
    for (let i = 0; i < 60; i++) {
      const pose = { ...view, headingDeg: i < 20 ? 0 : i < 40 ? i * 13 : (i - 40) * 3,
        zoom: [1, 0.52, 1.6, 1, 1, 1][Math.floor(i / 10)],
        walk: { ...view.walk, focus: { ix: focus.ix, iy: focus.iy + i / 50 } } };
      const outputs = [];
      for (const mode of (i % 2 ? [0, 1] : [1, 0])) {
        const layer = {};
        window.recordStage?.("start");
        const start = performance.now();
        outputs[mode] = window.GridWildHereSvg.render(world, { ...pose, retainGeometry: !!mode }, layer);
        if (i >= 4) {
          samples[mode].push(performance.now() - start);
          if (window.stageTimes) {
            roads[mode].push(window.stageTimes.roads);
            buildings[mode].push(window.stageTimes.buildings);
          }
        }
      }
      if (outputs[0] !== outputs[1]) {
        const a = outputs[0], b = outputs[1];
        let k = 0;
        while (a[k] === b[k]) k++;
        throw Error("Pose " + i + " changed at " + k + " " + a.slice(k-30,k+80) + " vs " + b.slice(k-30,k+80));
      }
      if (outputs[1].includes('data-layer="road-surfaces"')) surfaces++;
    }
    const median = times => +times.sort((a,b) => a-b)[times.length / 2].toFixed(2);
    return { matching: 60, surfaces, svgMs: samples.map(median),
      roadsMs: roads[0].length ? roads.map(median) : undefined,
      buildingsMs: buildings[0].length ? buildings.map(median) : undefined };
  });
  console.log(site, result);
  assert(result.surfaces > 0, site + " has no visible paved geometry");
  return { site, ...result };
}
module.exports = { instrument, summarize, compareGeometry };
