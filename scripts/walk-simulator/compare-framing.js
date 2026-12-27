// Run from the repository root with playwright-core on NODE_PATH.
// The same browser page, GPS fix, lens and map zoom serve each A/B/C comparison.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createServer } = require("./server");
const { profiles } = require("./framing");
const out = ".netlify/living-world";
const sites = {
  rabaut: "Rabaut Park", creek: "Rock Creek", yosemite: "Yosemite Valley",
  georgetown: "Georgetown University", midtown: "Midtown Manhattan",
  central: "Central Park", sf: "San Francisco", largo: "Key Largo",
  desert: "Sonoran Desert", boulder: "Boulder foothills",
  basin: "Tidal Basin", potomac: "Potomac River", canal: "C&O Canal"
};
const names = Object.keys(profiles);
const sky = process.argv.find(x => x.startsWith("--sky="))?.slice(6) || "day";
assert(["day", "sunset", "twilight", "night"].includes(sky));
const full = process.argv.includes("--all");
const gpu = !process.argv.includes("--svg");
const profiler = process.argv.includes("--profile") && require("./profile-render");
const classicGeometry = process.argv.includes("--classic-geometry");
const verifyGeometry = process.argv.includes("--verify-geometry");
const visibility = process.argv.includes("--visibility");
const classicVisibility = process.argv.includes("--classic-visibility");
const classicCrossings = process.argv.includes("--classic-crossings");
const checkHorizon = process.argv.includes("--check-horizon");
const checkGrounding = process.argv.includes("--check-grounding");
const classicGrounding = process.argv.includes("--classic-grounding");
const checkAerial = process.argv.includes("--check-aerial");
const classicAerial = process.argv.includes("--classic-aerial");
const classicFoliage = process.argv.includes("--classic-foliage");
const checkFoliage = process.argv.includes("--check-foliage");
const checkSeasons = process.argv.includes("--check-seasons");
const classicSeasons = process.argv.includes("--classic-seasons");
const checkAmbient = process.argv.includes("--check-ambient");
const noAmbient = process.argv.includes("--no-ambient");
const noWildlife = process.argv.includes("--no-wildlife");
const classicWater = process.argv.includes("--classic-ripples");
const checkWater = process.argv.includes("--check-ripples");
const waterside = process.argv.includes("--waterside");
const streets = process.argv.includes("--streets");
const checkStreets = process.argv.includes("--check-streets");
const classicStreets = process.argv.includes("--classic-streets");
const checkGait = process.argv.includes("--check-gait");
const classicGait = process.argv.includes("--classic-gait");
const horizon = checkHorizon || process.argv.includes("--gpu-horizon");
const portrait = { width: 390, height: 844 };

// Record render submissions, not GPU or display timings. An observer on the
// foreground catches both the SVG overlay and the pure SVG fallback.
async function benchmark(page, name) {
  await page.evaluate(() => {
    const api = window.GridWildHereSvg, render = api.render;
    let started, cells, pointer, limited;
    const root = document.getElementById("gwHereImmersiveViewport");
    root.addEventListener("pointermove", e => {
      if (e.buttons && !pointer) pointer = performance.now();
    }, true);
    api.render = (world, view, layer) => {
      if (view.walk) {
        started = performance.now();
        limited = !!view.reduceDecoration;
      }
      return render(world, view, layer);
    };
    window.frameLog = [];
    new MutationObserver(() => {
      if (!started) return;
      const now = performance.now();
      const scene = window.GridWildHerePanel.getVistaScene();
      window.frameLog.push({ now, limited, stages: window.stageTimes, draw: now - started, reused: scene.world.cells === cells,
        input: pointer ? now - pointer : null });
      cells = scene.world.cells;
      pointer = started = null;
    }).observe(root, { childList: true, subtree: true });
  });
  const stats = [];
  const start = await page.evaluate(() => {
    const { view, world } = window.GridWildHerePanel.getVistaScene();
    return { zoom: view.zoom, following: view.walk.following, cells: world.cells.length,
      bearing: view.headingDeg, pitch: view.pitchDeg };
  });
  assert(start.following && start.zoom === 1 && start.cells === 961 && start.bearing === 0);
  assert.equal(start.pitch, { classic: 48, walk: 61, scout: 69 }[name]);
  await page.evaluate(() => window.GridWildHerePanel.refresh());
  await page.waitForTimeout(700);
  const reset = () => page.evaluate(() => { window.frameLog.length = 0; });
  const sample = async action => {
    const frames = await page.evaluate(() => window.frameLog);
    const p = (values, quantile) => values.length
      ? +values.sort((a,b) => a-b)[Math.ceil(values.length * quantile) - 1].toFixed(1) : null;
    const draw = frames.filter(f => f.reused).map(f => f.draw);
    const interval = frames.slice(1).map((f,i) => f.now - frames[i].now);
    const events = frames.filter(f => f.input !== null).map(f => f.input);
    const metrics = { name, action, draws: frames.length, rebuilds: frames.length - draw.length,
      limited: frames.filter(f => f.limited).length,
      drawMedian: p(draw, 0.5), drawP95: p(draw, 0.95), intervalMedian: p(interval, 0.5),
      intervalP95: p(interval, 0.95), dragMedian: p(events, 0.5), dragP95: p(events, 0.95) };
    if (profiler) metrics.stages = profiler.summarize(frames);
    console.log(metrics);
    stats.push(metrics);
    if (action === "orbit") assert(events.length > 0);
    if (action === "walk") assert(draw.length > 0);
  };
  await reset();
  await page.waitForTimeout(1000);
  await sample("idle");
  await page.mouse.move(142, 402);
  await reset();
  await page.mouse.down();
  await page.mouse.move(262, 402, { steps: 20 });
  await page.mouse.move(142, 402, { steps: 20 });
  await page.mouse.up();
  await page.waitForTimeout(550);
  await sample("orbit");
  await reset();
  await page.keyboard.down("w");
  await page.waitForTimeout(4000);
  await page.keyboard.up("w");
  await page.waitForFunction(() => !window.GridWildHerePanel.getVistaScene().view.walk.active);
  await sample("walk");
  return stats;
}

function report(rows) {
  const id = sky + (gpu ? "-gl" : "-svg");
  fs.writeFileSync(out + "/" + id + ".json", JSON.stringify(rows, null, 2));
  const sections = rows.map(({ site, layout, frames }) => `
    <section id="${site}-${layout}">
      <h2>${sites[site]} <span> / ${layout}${layout === "Overview" ? " · 0.32×" : ""}</span></h2>
      <div>${frames.map(f => `
        <figure>
          <figcaption>${profiles[f.name]} <span>${f.sky}% sky · ${f.pitch}° tilt</span></figcaption>
          <a href="${f.file}"><img loading="lazy" src="${f.file}" alt="${sites[site]} in ${profiles[f.name]}"></a>
        </figure>`).join("")}</div>
    </section>`).join("");
  fs.writeFileSync(out + "/" + id + ".html", `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>GridWild · Camera study</title>
    <style>
    body{margin:0 auto;padding:22px;max-width:1170px;background:#191711;color:#fff6df;font:16px system-ui}
    h1{font-size:clamp(25px,4vw,40px);margin:10px 0}h2{font-size:21px;margin:0 0 12px}
    strong,figcaption{color:#ffda89;font-weight:700}p,span{color:#d6c7ad;font-weight:400}
    section{border-top:1px solid #564733;margin:32px 0;padding-top:16px}
    section div{display:grid;grid-template-columns:repeat(3,minmax(235px,1fr));gap:14px;overflow:auto;scroll-snap-type:x proximity}
    figure{margin:0;scroll-snap-align:start}figcaption{display:flex;justify-content:space-between;align-items:center;margin:0 0 8px}
    figcaption span{font-size:13px}img{border-radius:12px;width:100%}a{color:#ffda89;text-underline-offset:4px}
    nav{display:flex;gap:12px;flex-wrap:wrap;font-size:14px}
    </style><strong>GRIDWILD &nbsp; / &nbsp; LIVING WORLD</strong>
    <h1>Camera study · ${sky}</h1>
    <p>Compare the same GPS position at the same zoom. Sky is the height of the center horizon as a share of the screen. Tap a frame to enlarge.</p>
    <nav>${rows.filter(r=>r.layout==="Portrait").map(r=>`<a href="#${r.site}-Portrait">${sites[r.site]}</a>`).join("")}</nav>
    ${sections}</html>`);
}

async function inspect(page, site, layout) {
  const frames = [];
  for (const name of names) {
    await page.keyboard.press(String(names.indexOf(name) + 1));
    await page.waitForFunction(n => {
      const scene = window.GridWildHerePanel.getVistaScene();
      return scene?.view.walk?.following && !scene.world.detail.lightweightMotion &&
        document.querySelector('#walkFraming [aria-pressed=true]').dataset.profile === n &&
        (scene.view.basePitch !== undefined) === (n !== "classic") &&
        Math.abs(scene.view.w / scene.view.h - innerWidth / innerHeight) < 0.01;
    }, name);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const f = await page.evaluate(() => {
      const { world, view } = window.GridWildHerePanel.getVistaScene();
      const camera = window.GridWildHereSvg.projection(world, view);
      const root = document.getElementById("gwHereImmersiveViewport");
      const avatar = root.querySelector("[data-character]").getBoundingClientRect();
      const { ix, iy } = camera.focus;
      const p = camera.project(ix, iy, world.elevation.zAt(ix, iy));
      const hit = window.GridWildHereInteractions.groundAt(world, camera.project, p);
      return {
        sky: +(100 * Number(root.querySelector("#gwHereSkyGradient").getAttribute("y2")) / view.h).toFixed(1),
        heading: view.headingDeg, zoom: view.zoom, pitch: +view.pitchDeg.toFixed(2),
        fov: +view.fovDeg.toFixed(2), cells: world.cells.length, detail: !!world.elevation.detailed,
        center: [ix, iy], roads: world.roads.length, buildings: world.buildings.length,
        heat: world.cells.filter(c => c.metrics?.count > 0).length,
        gpu: !!root.querySelector("canvas"), feet: Math.round(avatar.bottom),
        clearance: Math.round(document.getElementById("btnCamera").getBoundingClientRect().top - avatar.bottom),
        pickError: hit && Math.hypot(hit.ix - ix, hit.iy - iy),
        valid: avatar.width > 0 && avatar.top > 0 && !/NaN|Infinity/.test(root.innerHTML)
      };
    });
    const file = [site, layout, sky, gpu ? "gl" : "svg", name].join("-") + ".png";
    await page.screenshot({ path: out + "/" + file, scale: "css" });
    assert.equal(f.gpu, gpu);
    assert(f.valid && f.clearance > 0 && f.detail, file + " " + JSON.stringify(f));
    assert(f.pickError !== null && f.pickError < 0.05, file + " pick " + f.pickError);
    if (frames.length) {
      for (const key of ["heading", "zoom", "center", "cells"])
        assert.deepEqual(f[key], frames[0][key], file + " changed " + key);
    }
    frames.push({ name, file, ...f });
  }
  console.log(site, layout, "sky %", frames.map(x => x.sky), "cells", frames[0].cells,
    "roads", frames[0].roads, "heat", frames[0].heat);
  return { site, layout, frames };
}

async function visit(browser, addr, site, rows, profile) {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, deviceScaleFactor: 3, viewport: portrait });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    const query = new URLSearchParams({ walkSite: site, terrainUS: 1, sky, lw: profile || "classic" });
    if (profiler) await profiler.instrument(page);
    if (classicGeometry) query.set("geometry3d", "classic");
    if (classicCrossings) query.set("crossings3d", "classic");
    if (classicGrounding) query.set("grounding3d", "classic");
    if (classicAerial) query.set("aerial3d", "classic");
    if (classicFoliage) query.set("foliage3d", "classic");
    if (classicSeasons) query.set("seasons3d","classic");
    if (noAmbient) query.set("ambient3d", "off");
    if (noWildlife) query.set("wildlife3d", "off");
    if (classicWater) query.set("ripples3d", "classic");
    if (classicStreets) query.set("streetscape3d", "classic");
    if (classicGait) query.set("gait3d", "classic");
    if (checkGait) query.set("animal", "urban_ranger");
    if (horizon) query.set("horizon3d", "gpu");
    if (classicVisibility || verifyGeometry) query.set("visibility3d", "classic");
    if (process.argv.includes("--classic-motion")) query.set("motion3d", "classic");
    if (!gpu) query.set("here3d","svg");
    await page.goto(addr + "/?" + query, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: "#walkSim {display:none !important}" });
    await page.waitForFunction(() => window.GridWildHerePanel?.getVistaScene()?.world.elevation.detailed, null, { timeout: 60000 });
    await page.waitForTimeout(3200);
    if (checkSeasons) {
      await require("./test-seasons")(page, out, gpu, classicSeasons);
      assert.deepEqual(errors, []);
      return;
    }
    if (checkAmbient) {
      await require("./test-ambient")(page, gpu, noAmbient, noWildlife, site);
      assert.deepEqual(errors, []);
      return;
    }
    if (checkGait) {
      await require("./test-gait")(page, out, gpu);
      assert.deepEqual(errors, []);
      return;
    }
    if (checkStreets) {
      const name = ["streets", site, sky, gpu ? "gl" : "svg", classicStreets ? "classic" : "new"].join("-");
      await page.screenshot({path:out+"/"+name+".png",scale:"css"});
      const result = await require("./test-streets")(page,name,classicStreets,gpu);
      assert.deepEqual(errors, []);
      return result;
    }
    if (checkWater) {
      const name = ["water", site, sky, gpu ? "gl" : "svg", classicWater ? "classic" : "new"].join("-");
      await page.screenshot({path:out+"/"+name+".png",scale:"css"});
      const result = await require("./test-ripples")(page, name, classicWater, gpu);
      assert.deepEqual(errors, []);
      return result;
    }
    if (checkFoliage) {
      const result = await require("./test-foliage")(page, site, out, gpu);
      assert.deepEqual(errors, []);
      return result;
    }
    if (checkAerial) {
      const result = await require("./test-aerial")(page, site, sky, out, gpu, classicAerial);
      assert.deepEqual(errors, []);
      return result;
    }
    if (checkGrounding) {
      const result = await require("./test-grounding")(page, site, sky, out);
      assert.deepEqual(errors, []);
      return result;
    }
    if (checkHorizon) {
      const result = await require("./test-horizon")(page, site);
      assert.deepEqual(errors, []);
      return result;
    }
    if (visibility) {
      const result = await require("./test-visibility")(page, site);
      assert.deepEqual(errors, []);
      return result;
    }
    if (verifyGeometry) {
      const result = await require("./profile-render").compareGeometry(page, site);
      assert.deepEqual(errors, []);
      return result;
    }
    if (profile) {
      const stats = await benchmark(page, profile);
      assert.deepEqual(errors, []);
      return stats;
    }
    rows.push(await inspect(page, site, "Portrait"));
    if (sky === "day" && site === "rabaut") {
      for (const [layout, width, height] of [["Landscape",844,390], ["Desktop",1366,768]]) {
        await page.setViewportSize({width, height});
        await page.waitForTimeout(600);
        rows.push(await inspect(page, site, layout));
      }
      await page.setViewportSize(portrait);
      await page.waitForTimeout(600);
    }
    if (sky === "day" && (site === "rabaut" || site === "yosemite")) {
      const touch = await page.context().newCDPSession(page);
      for (const radius of [90, 66, 43, 28, 16]) {
        await touch.send("Input.dispatchTouchEvent", {
          type: radius === 90 ? "touchStart" : "touchMove",
          touchPoints: [-1, 1].map((sign, id) => ({ x: 195 + sign * radius, y: 380, id: id + 1 }))
        });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await touch.detach();
      await page.waitForTimeout(1200);
      const overview = await inspect(page, site, "Overview");
      assert.equal(overview.frames[0].zoom, 0.32);
      rows.push(overview);
    }
    assert.deepEqual(errors, []);
  } catch (err) {
    console.error(site, errors);
    throw err;
  } finally { await page.close(); }
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  if (process.argv.includes("--report")) {
    return report(JSON.parse(fs.readFileSync(out + "/" + sky + (gpu ? "-gl" : "-svg") + ".json", "utf8")));
  }
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const addr = "http://127.0.0.1:" + server.address().port;
  const rows = [];
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      headless: true
    });
    if (checkSeasons) {
      await visit(browser, addr, "creek", null, "walk");
      return;
    }
    if (checkGait || checkAmbient) {
      await visit(browser, addr, checkAmbient ? "central" : "rabaut", null, "walk");
      if (checkAmbient && !noAmbient && !noWildlife) await visit(browser, addr, "basin", null, "walk");
      return;
    }
    if (checkAerial) {
      for (const site of ["yosemite", "rabaut", "sf", "creek"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      return;
    }
    if (checkFoliage) {
      for (const site of ["creek", "yosemite", "rabaut"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      assert(rows.some(r => r.sway > 0), "Expected near plants to move");
      assert(rows.some(r => r.newShapes > 0), "Expected varied crowns");
      return;
    }
    if (checkWater) {
      for (const site of ["basin","canal","potomac"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      return;
    }
    if (checkStreets) {
      for (const site of ["georgetown","midtown","canal","sf"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      return;
    }
    if (checkGrounding) {
      for (const site of ["rabaut", "creek", "sf", "yosemite"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      fs.writeFileSync(out + "/grounding-" + sky + ".json", JSON.stringify(rows, null, 2));
      return;
    }
    if (checkHorizon) {
      for (const site of ["rabaut", "midtown", "sf", "creek"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      assert(rows.some(result => result.lines > 0 && result.picks > 0));
      fs.writeFileSync(out + "/horizon-" + sky + ".json", JSON.stringify(rows, null, 2));
      return;
    }
    if (verifyGeometry) {
      for (const site of ["rabaut", "midtown", "sf"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      fs.writeFileSync(out + "/geometry.json", JSON.stringify(rows, null, 2));
      return;
    }
    if (visibility) {
      for (const site of ["rabaut", "midtown", "sf", "creek"])
        rows.push(await visit(browser, addr, site, null, "walk"));
      fs.writeFileSync(out + "/visibility.json", JSON.stringify(rows, null, 2));
      return;
    }
    if (process.argv.includes("--timing")) {
      // Start each profile in a fresh context. The GPS button cycles through
      // lock modes, so reusing a walking session can change the map scale.
      const reverse = process.argv.includes("--reverse");
      const cameras = process.argv.includes("--walk-only") ? ["walk"] : names;
      for (const name of reverse ? [...cameras].reverse() : cameras)
        rows.push(...await visit(browser, addr, streets ? "georgetown" : waterside ? "basin" : "rabaut", null, name));
      const suffix = (profiler ? "-profile" : "") + (classicGeometry ? "-classic-geometry" : "") +
        (waterside ? "-basin" + (classicWater ? "-classic-ripples" : "-ripples") : "") +
        (streets ? "-georgetown" + (classicStreets ? "-classic-streets" : "-streets") : "") +
        (classicGait ? "-classic-gait" : "-gait") +
        (classicFoliage ? "-classic-foliage" : "-foliage") +
        (classicAerial ? "-classic-aerial" : "-aerial") +
        (classicGrounding ? "-classic-grounding" : "-grounding") +
        (classicCrossings ? "-classic-crossings" : "-buffered") + (horizon ? "-gpu-horizon" : "") +
        (classicVisibility ? "-classic-visibility" : "") +
        (process.argv.includes("--walk-only") ? "-walk" : "") +
        (process.argv.includes("--classic-motion") ? "-classic-motion" : "") +
        (reverse ? "-reverse" : "");
      fs.writeFileSync(out + "/timing-" + (gpu ? "gl" : "svg") + suffix + ".json", JSON.stringify(rows, null, 2));
      return;
    }
    for (const site of Object.keys(sites).slice(0, full ? undefined : 3)) {
      await visit(browser, addr, site, rows);
      report(rows);
    }
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
