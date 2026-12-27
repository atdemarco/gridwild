const assert = require("node:assert/strict");

// Compare the same world, canvas, motions and render order. Read back only
// a few frames, outside the timed section, to check the composited result.
module.exports = async function checkHorizon(page, site) {
  const result = await page.evaluate(async () => {
    const {world,view} = window.GridWildHerePanel.getVistaScene();
    if (!view.gpuHorizon || !window.GridWildHereHorizon) throw Error("GPU horizon disabled");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-2000px;top:0;width:390px;height:844px";
    document.body.append(host);
    const backend = window.GridWildHereWebGL.create(() => { throw Error("Context lost"); });
    const canvas = document.createElement("canvas");
    canvas.width = 390;
    canvas.height = 844;
    const ctx = canvas.getContext("2d", {willReadFrequently:true});
    const serializer = new XMLSerializer();
    async function composite(image, overlay) {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([overlay], {type:"image/svg+xml"}));
      try {
        img.src = url;
        await img.decode();
        ctx.putImageData(image,0,0);
        ctx.drawImage(img,0,0,390,844);
        return ctx.getImageData(0,0,390,844).data;
      } finally { URL.revokeObjectURL(url); }
    }
    const times = [[],[]], nodes = [0,0], changes = [];
    let picks = 0, lines = 0, heat = 0;
    const draw = (pose, mode, capture) => {
      const start = performance.now();
      backend.draw(host, {world, view:{...pose, gpuHorizon:!!mode}});
      const cost = performance.now() - start;
      const svg = host.querySelector('svg[role="img"]');
      const count = svg.querySelectorAll("*").length;
      let image, overlay;
      if (capture) {
        const source = host.querySelector("canvas");
        const gl = source.getContext("webgl2");
        if (gl.getError() !== gl.NO_ERROR) throw Error("WebGL draw failed");
        ctx.clearRect(0,0,390,844);
        ctx.drawImage(source,0,0,390,844);
        image = ctx.getImageData(0,0,390,844);
        svg.setAttribute("width",390);
        svg.setAttribute("height",844);
        overlay = serializer.serializeToString(svg);
      }
      // Force the same layout on both sides, outside the render timer.
      // Otherwise only the GPU pass flushes layout before the next draw.
      if (mode) {
        if (svg.querySelector('[data-layer="distance-heat"]')) throw Error("Unexpected SVG fallback");
        if (svg.gwPickRoads) {
          lines += svg.gwPickRoads().split('data-layer="distance-line"').length - 1;
        }
      } else heat += svg.querySelectorAll('[data-layer="distance-heat"] path').length;
      window.GridWildHereInteractions.featuresAt(svg, world, new DOMPoint(0,0), 2);
      const hits = [...svg.querySelectorAll("[data-pick]")].map(g =>
        g.dataset.pick + (g.dataset.layer === "distance-line" ? g.querySelector("path").getAttribute("d") : "")).sort();
      return {cost, count, svg, image, overlay, hits};
    };
    try {
      for (let i = 0; i < 28; i++) {
        const pose = {...view, zoom:[1,.45,1.6][i%3], headingDeg:i*35%360};
        const frames = [], capture = i===6 || i===13 || i===20;
        for (const mode of i%2 ? [0,1] : [1,0]) {
          const f = frames[mode] = draw(pose,mode,capture);
          if (i >= 4 && !capture) {
            times[mode].push(f.cost);
            nodes[mode] += f.count;
          }
          if (mode && capture) {
            for (const path of f.svg.querySelectorAll('g[visibility="hidden"] [data-pick] path')) {
              const p = path.getPointAtLength(path.getTotalLength()/2);
              if (p.x<0 || p.y<0 || p.x>pose.w || p.y>pose.h) continue;
              if (!path.isPointInStroke(p)) throw Error("Road center missed");
              const hits = window.GridWildHereInteractions.featuresAt(f.svg,world,p,2);
              if (!hits.length) throw Error("Road tap failed");
              picks++;
              break;
            }
          }
        }
        if (frames[0].hits.join("|") !== frames[1].hits.join("|")) throw Error("Pick geometry changed " + i);
        if (capture) {
          const a = await composite(frames[0].image,frames[0].overlay);
          const b = await composite(frames[1].image,frames[1].overlay);
          let n=0, total=0;
          for (let j=0;j<a.length;j+=4) {
            const delta = Math.max(...[0,1,2,3].map(k=>Math.abs(a[j+k]-b[j+k])));
            if (delta > 32) n++;
            total += delta;
          }
          changes.push({strongPct:+(400*n/a.length).toFixed(2), mean:+(4*total/a.length).toFixed(2)});
        }
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    } finally {
      backend.dispose();
      host.remove();
    }
    const median = row => +row.sort((a,b)=>a-b)[Math.floor(row.length/2)].toFixed(2);
    return {lines,heat,picks, changes, nodes:nodes.map(n=>Math.round(n/times[0].length)),
      deltaMs:median(times[1].map((t,i)=>t-times[0][i])), drawMs:times.map(median)};
  });
  console.log(site, result);
  assert(result.nodes[1] <= result.nodes[0]);
  assert(result.changes.every(f=>f.strongPct < 1 && f.mean < 2), "Inspect horizon differences at " + site);
  return {site,...result};
};
