/* global window, document, Blob, atob, performance */
// Paired mobile viewport test. Use identical source data and cameras.
// Decode timings start from local blobs and intentionally exclude network time.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { sites, CDN, heights, encodeHeights } = require("../terrain-release");
const { plan } = require("../../js/gw-here-relief");
module.exports = async function compare(page) {
  const source = fs.readFileSync("js/gw-here-relief.js", "utf8");
  await page.addScriptTag({
    content: "{const module={exports:{}};\n" + source + "\nwindow.benchRelief=module.exports;}"
  });
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;pointer-events:none;background:#222;";
    document.body.appendChild(host);
    window.reliefHost = host;
    window.reliefRenderer = window.GridWildHereWebGL.create(() => {
      throw Error("WebGL context lost");
    });
  });
  const times = [[], [], []];
  for (const [name, lat, lng] of sites) {
    const keys = plan(
      {
        ix: (((lng * Math.PI) / 180) * 6378137) / 6.096,
        iy: (Math.asinh(Math.tan((lat * Math.PI) / 180)) * 6378137) / 6.096
      },
      6.096
    );
    const dataset = [];
    for (const k of keys) {
      const file = ".netlify/terrain/samples/pilot-" + k.replaceAll("/", "-") + ".png";
      let png;
      if (fs.existsSync(file)) png = fs.readFileSync(file);
      else {
        const res = await fetch(CDN + "terrain/pilot-v1/terrarium/" + k + ".png");
        assert(res.ok);
        png = Buffer.from(await res.arrayBuffer());
      }
      const data = heights(png);
      dataset.push([
        k,
        [png, encodeHeights(data, 10), encodeHeights(data)].map((b) => b.toString("base64"))
      ]);
    }
    const report = await page.evaluate(
      async ({ dataset, lat, lng }) => {
        const { decodePNG, decodePacked, sampler } = window.benchRelief;
        const data = [new Map(), new Map(), new Map()],
          ms = [[], [], []];
        for (const [key, inputs] of dataset) {
          const blobs = inputs.map(
            (b, i) =>
              new Blob([Uint8Array.from(atob(b), (v) => v.charCodeAt(0))], {
                type: i ? "application/octet-stream" : "image/png"
              })
          );
          for (let pass = -1; pass < 3; pass++) {
            for (let j = 0; j < 3; j++) {
              const i = (pass + 3 + j) % 3;
              const t = performance.now();
              const a =
                i === 0
                  ? await decodePNG(blobs[0])
                  : await decodePacked(blobs[i], i === 1 ? 10 : 1);
              if (pass >= 0) ms[i].push(performance.now() - t);
              data[i].set(key, a);
            }
          }
          for (let i = 1; i <= 2; i++) {
            const orig = data[0].get(key),
              next = data[i].get(key);
            for (let j = 0; j < orig.length; j++)
              if (Math.abs(orig[j] - next[j]) > (i === 1 ? 0.051 : 0.5))
                throw Error("Pixel mismatch " + key);
          }
        }
        const api = window.GridWildHereRelief,
          request = api.request;
        const view = {
          w: 390,
          h: 844,
          headingDeg: 260,
          pitchDeg: 48,
          interactive: {},
          screenScale: 1,
          targetRatio: 0.54,
          zoom: 1,
          fovDeg: 52,
          optimizeCamera: true
        };
        const scenes = [];
        try {
          for (const tiles of data) {
            api.request = (_owner, o, size) => ({
              source: sampler(tiles, size, o),
              waiting: false
            });
            const scene = window.GridWildHerePanel.surveyScene({ lat, lng }, 24, []);
            const world = scene.build(null);
            world.elevation.ridgeBands = scene.ridges(view.headingDeg);
            if (!world.elevation.detailed) throw Error("Missing terrain");
            scenes.push({ view, world });
          }
        } finally {
          api.request = request;
        }
        window.reliefScenes = scenes;
        const { world } = scenes[0],
          { ix, iy } = world.cameraCell;
        const projection = window.GridWildHereSvg.projection(world, view);
        const diff = [[], []];
        for (let x = Math.floor(ix) - 24; x <= ix + 24; x++)
          for (let y = Math.floor(iy) - 24; y <= iy + 24; y++) {
            const points = scenes.map((s) => projection.project(x, y, s.world.elevation.zAt(x, y)));
            const p = points[0];
            if (p.x < 0 || p.x > view.w || p.y < 0 || p.y > view.h) continue;
            for (let i = 1; i <= 2; i++)
              diff[i - 1].push(Math.hypot(points[i].x - p.x, points[i].y - p.y));
          }
        return {
          ms,
          shift95: diff.map((a) => +a.sort((x, y) => x - y)[Math.floor(0.95 * a.length)].toFixed(2))
        };
      },
      { dataset, lat, lng }
    );
    report.ms.forEach((a, i) => times[i].push(...a));
    console.log(name, "95th percentile shift in CSS pixels (10 cm, 1 m)", report.shift95);
    if (process.env.GW_TERRAIN_PREVIEW) {
      for (const [i, label] of ["png", "dm", "m"].entries()) {
        await page.evaluate(
          (i) => window.reliefRenderer.draw(window.reliefHost, window.reliefScenes[i]),
          i
        );
        await page.waitForTimeout(150);
        await page.screenshot({
          path: process.env.GW_TERRAIN_PREVIEW + name.replace(" ", "-") + "-" + label + ".png",
          scale: "css"
        });
      }
    }
  }
  for (const [i, a] of times.entries()) {
    a.sort((x, y) => x - y);
    console.log(
      ["PNG", "10 cm", "1 m"][i],
      a.length,
      "decodes, median / p95 ms",
      a[Math.floor(a.length / 2)].toFixed(2),
      a[Math.floor(0.95 * a.length)].toFixed(2)
    );
  }
};
