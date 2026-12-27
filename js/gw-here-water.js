// Illustrated Atlas waterways. Prepare geometry once per world, reproject on orbit.
(() => {
  "use strict";

  function limits(b) {
    return { minIx: b.minIx - 1, minIy: b.minIy - 1, maxIx: b.maxIx + 2, maxIy: b.maxIy + 2 };
  }

  // Clip the whole ring, including when every vertex lies beyond the viewport.
  function clip(ring, bounds, budget) {
    const box = limits(bounds);
    for (const [axis, edge, sign] of [
      ["ix", box.minIx, 1], ["ix", box.maxIx, -1],
      ["iy", box.minIy, 1], ["iy", box.maxIy, -1]
    ]) {
      if (!ring.length) return [];
      const next = [];
      let a = ring[ring.length - 1];
      for (const b of ring) {
        const keep = (b[axis] - edge) * sign >= 0;
        if (keep !== ((a[axis] - edge) * sign >= 0)) {
          const t = (edge - a[axis]) / (b[axis] - a[axis]);
          next.push({ ix: a.ix + (b.ix - a.ix) * t, iy: a.iy + (b.iy - a.iy) * t });
        }
        if (keep) next.push(b);
        a = b;
      }
      ring = next;
    }
    if (ring.length <= budget) return ring;
    return Array.from({length: budget}, (_, i) => ring[Math.floor(i * ring.length / budget)]);
  }

  // A straight cut at a vector tile buffer or the scene edge isn't a shoreline.
  function cut(a, b, box) {
    return box && ((Math.abs(a.ix - b.ix) < 1e-6 && (a.ix <= box.minIx + 1e-6 || a.ix >= box.maxIx - 1e-6)) ||
      (Math.abs(a.iy - b.iy) < 1e-6 && (a.iy <= box.minIy + 1e-6 || a.iy >= box.maxIy - 1e-6)));
  }

  function radius(tags, meters) {
    const kind = tags?.waterway;
    const nominal = kind === "river" ? 9 : kind === "canal" ? 6 :
      kind === "ditch" || kind === "drain" ? 0.9 : 2;
    const measured = Number(tags?.width);
    return Math.min(2.5, (measured > 0 ? measured : nominal) / (2 * meters));
  }

  // Stable, sparse accents in world space. Cap both placement work and visible detail.
  function accents(areas, world, inside) {
    const sites = [];
    const limit = world.detail.largeFrame ? 56 : 20;
    let trials = 0;
    areasLoop: for (const {points} of areas) {
      const xs = points.map(p => p.ix), ys = points.map(p => p.iy);
      const {ix, iy} = world.cameraCell;
      const left = Math.max(ix - 18, Math.min(...xs)), right = Math.min(ix + 18, Math.max(...xs));
      const bottom = Math.max(iy - 18, Math.min(...ys)), top = Math.min(iy + 18, Math.max(...ys));
      const step = 3;
      for (let x = Math.floor(left / step); x <= right / step; x++) {
        for (let y = Math.floor(bottom / step); y <= top / step; y++) {
          if (++trials > 400) break areasLoop;
          const seed = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
          const ix = (x + (seed % 97) / 97) * step;
          const iy = (y + ((seed >>> 8) % 103) / 103) * step;
          if (inside({ix, iy}, points)) sites.push({ix, iy, seed, distance: world.detail.distanceFromCamera(ix, iy)});
        }
      }
    }
    return sites.sort((a, b) => a.distance - b.distance).slice(0, limit);
  }

  function prepare(world, latitude = 0, ribbon, inside) {
    const meters = world.gridSizeM * Math.cos(latitude * Math.PI / 180);
    const bounds = world.groundBounds;
    const box = limits(bounds);
    const marsh = world.habitats.filter(f => f.closed && f.landuse === "wetland");
    if (!world.water.length && !marsh.length) return null;
    const pools = world.water.filter(f => f.closed);
    const channels = world.water.filter(f => !f.closed);
    for (const f of channels) f.radius = radius(f.tags, meters);
    const highlights = world.detail.lightweightMotion ? [] : accents(pools, world, inside);
    const reeds = world.detail.lightweightMotion ? [] : accents(marsh, world, inside);

    return function draw(project, art, view, edge, clipSegment, sky, moving, waterSite) {
      const { w, h } = view;
      const { color, daylight } = art;
      const visible = p => p.x > -8 && p.x < w + 8 && p.y > -8 && p.y < h + 8;
      const xy = p => p.x.toFixed(1) + " " + p.y.toFixed(1);
      const base = color([44, 123, 145]);
      const shallow = color([129, 199, 185]);
      const bank = color([50, 83, 76]);
      const light = color([242, 253, 222]);
      let shores = "", streams = "", narrow = "";
      const channelSites = view.ripples && !moving && !view.reduceDecoration && view.zoom >= .6 ? [] : null;

      function polygons(rows, banks) {
        let d = "";
        for (const {points, tile} of rows) {
          const poly = points.map(p => project(p, 0.025));
          if (poly.every(p => p.x < -8) || poly.every(p => p.x > w + 8) ||
              poly.every(p => p.y < -8) || poly.every(p => p.y > h + 8)) continue;
          const coords = poly.map(xy);
          d += "M" + coords.join("L") + "Z";
          if (!banks) continue;
          let move = true;
          for (let i = 0; i < points.length; i++) {
            const j = (i + 1) % points.length;
            if (cut(points[i], points[j], box) || cut(points[i], points[j], tile)) {
              move = true;
              continue;
            }
            shores += (move ? "M" + coords[i] : "") + "L" + coords[j];
            move = false;
          }
        }
        return d;
      }

      for (const {points, radius} of channels) {
        for (let i = 1; i < points.length; i++) {
          const segment = clipSegment(points[i-1], points[i], bounds, 1 + radius);
          if (!segment) continue;
          const {a, b} = segment;
          const p = project(a, 0.025), q = project(b, 0.025);
          const pad = 3 + Math.max(p.scale, q.scale) * radius;
          if (Math.max(p.x, q.x) < -pad || Math.min(p.x, q.x) > w + pad ||
              Math.max(p.y, q.y) < -pad || Math.min(p.y, q.y) > h + pad) continue;
          if (waterSite) waterSite((p.x+q.x)/2,(p.y+q.y)/2,Math.min(p.scale,q.scale),false);
          if (ribbon && radius * Math.max(p.scale, q.scale) >= 1) {
            streams += ribbon(a, b, radius, project, 0.025);
            if (channelSites && channelSites.length < 16) {
              const size = Math.min(4, radius * Math.min(p.scale,q.scale)*.47);
              const mid = { x:(p.x+q.x)/2, y:(p.y+q.y)/2, size };
              if (size > 1 && visible(mid)) channelSites.push(mid);
            }
          } else narrow += "M" + xy(p) + "L" + xy(q);
        }
      }
      const water = polygons(pools, true);
      const wetlands = polygons(marsh, false);
      if (!(water || streams || narrow || wetlands)) return "";
      function stroke(d, ink, width, extra = "") {
        return d ? `<path d="${d}" stroke="${ink}" stroke-width="${width}" fill="none"${extra}/>` : "";
      }
      function details(sites, plants) {
        if (world.detail.lightweightMotion || view.zoom < 0.6) return "";
        let glints = "", stems = "", pools = "";
        for (const site of sites) {
          const p = project(site, 0.035);
          if (!visible(p) || p.scale < 6) continue;
          waterSite?.(p.x,p.y,p.scale,!plants);
          const s = Math.min(2.2, p.scale * 0.068) * (0.75 + (site.seed % 7) / 15);
          const pos = (x,y) => xy({x: p.x + s*x, y: p.y + s*y});
          if (plants) {
            pools += "M" + pos(-2,0) + "L" + pos(2,0);
            stems += "M" + pos(-0.5,0) + "l-0.9 -2M" + pos(0,0) + "L" + pos(0.2,-3) +
              "M" + pos(0.5,0) + "L" + pos(1.3,-1.9);
          }
          glints += "M" + pos(-1.7,0.3) + "L" + pos(1,0.3);
          if (site.seed % 3 === 0) glints += "M" + pos(0,1.3) + "L" + pos(1.8,1.3);
        }
        return stroke(pools, base, 1.6) + stroke(stems, color([85, 109, 48]), 0.9) +
          stroke(glints, light, 0.7, ` opacity="${(0.13 + daylight * 0.58).toFixed(2)}"`);
      }

      const marshArt = wetlands ? `<g data-layer="marsh"><path d="${wetlands}" fill="${color([73, 147, 111])}" opacity=".34"/>${details(reeds, true)}</g>` : "";
      // Composite once. A mapped river surface covers its redundant centerline,
      // and overlapping tile buffers cannot darken the heat underneath twice.
      const id = world.detail.largeFrame ? "gwWaterFar" : "gwWaterNear";
      const ripples = view.ripples && (typeof module !== "undefined" && module.exports
        ? require("./gw-here-ripples") : window.GridWildHereRipples);
      const surface = !water && !streams && !narrow ? "" : ripples ? ripples.draw({
        water, streams, narrow, shores, highlights, project, view, art, sky, bank, shallow, base, stroke, moving, channelSites, waterSite
      }) : `
        <defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${h * 0.38}" x2="0" y2="${h * 0.85}">
          <stop stop-color="${color([122, 181, 187])}"/><stop offset=".46" stop-color="${base}"/>
          <stop offset="1" stop-color="${color([39, 107, 125])}"/>
        </linearGradient></defs>
        ${stroke(streams, bank, 2.1)}${stroke(narrow, bank, 2.2)}
        ${streams ? `<path d="${streams}" fill="${base}"/>` : ""}${stroke(narrow, base, 1.1)}
        ${stroke(shores, bank, 3.4)}
        ${water ? `<path d="${water}" fill="url(#${id})"/>` : ""}
        ${stroke(shores, shallow, 1.65)}${stroke(shores, light, 0.48, ' stroke-dasharray="5 3"')}
        ${details(highlights, false)}`;
      const open = surface ? `<g data-layer="osm-water" data-water="atlas" opacity=".76">${surface}</g>` : "";
      return `<g stroke-linejoin="round" stroke-linecap="round"${edge}>${marshArt}${open}</g>`;
    };
  }

  const api = { clip, prepare };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWater = api;
})();
