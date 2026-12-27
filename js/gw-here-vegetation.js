// Optional Illustrated Atlas vegetation. All plants are illustrative. Positions
// depend on grid coordinates, never on the camera heading or a frame timer.
(function () {
  "use strict";

  // A repeatable mix for neighboring and negative grid coordinates.
  function sample(x, y) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function season(month, latitude) {
    const m = latitude < 0 ? (month + 5) % 12 + 1 : month;
    // Latitude only moderates the illustration. It is not a climate map.
    const strength = Math.min(1, Math.max(0, (Math.abs(latitude) - 25) / 16));
    const phase = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 0][m - 1] ?? 2;
    const intensity = [1, 0.85, 0.4, 1, 0.65, 0, 0, 0, 0.35, 1, 0.8, 0.85][m - 1] || 0;
    return { phase, mix: strength * intensity };
  }

  function nearLine(p, a, b, radius) {
    const x = b.ix - a.ix, y = b.iy - a.iy;
    const px = p.ix - a.ix, py = p.iy - a.iy;
    const t = Math.max(0, Math.min(1, (px * x + py * y) / (x * x + y * y || 1)));
    return (px - t * x) ** 2 + (py - t * y) ** 2 <= radius * radius;
  }

  // Index the scene's existing geometry once. Camera-only frames reuse the
  // resulting candidates and never repeat these intersection tests.
  function exclusions(world, meters, roadRadius, inside) {
    const bins = new Map();
    const bounds = world.featureRenderBounds;
    const bucket = n => Math.floor(n / 6);
    function add(points, radius = 0) {
      let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
      for (const p of points) {
        left = Math.min(left, p.ix);
        right = Math.max(right, p.ix);
        bottom = Math.min(bottom, p.iy);
        top = Math.max(top, p.iy);
      }
      const x1 = bucket(Math.max(bounds.minIx - 1, left - radius));
      const x2 = bucket(Math.min(bounds.maxIx + 2, right + radius));
      const y1 = bucket(Math.max(bounds.minIy - 1, bottom - radius));
      const y2 = bucket(Math.min(bounds.maxIy + 2, top + radius));
      const entry = { points, radius };
      for (let x = x1; x <= x2; x++) {
        for (let y = y1; y <= y2; y++) {
          const key = x + "," + y;
          if (!bins.has(key)) bins.set(key, []);
          bins.get(key).push(entry);
        }
      }
    }
    function line(points, radius) {
      for (let i = 1; i < points.length; i++) add([points[i - 1], points[i]], radius);
    }
    for (const b of world.buildings) add(b.ring);
    for (const water of world.water) {
      if (water.closed) add(water.points);
      else line(water.points, Math.max(0.5, water.radius || 0));
    }
    for (const rows of [world.roads, world.trails]) {
      for (const road of rows) {
        if (road.distanceOnly || road.isTunnel) continue;
        const radius = roadRadius ? roadRadius(road, meters) : 0.25;
        line(road.points, radius + 0.26);
      }
    }
    return p => bins.get(bucket(p.ix) + "," + bucket(p.iy))?.some(({points, radius}) =>
      radius ? nearLine(p, points[0], points[1], radius) : inside(p, points));
  }

  // Visit the nearest grid sites first, including when a large woodland
  // extends well beyond the feature buffer. One shared cap bounds dense scenes.
  function* sites(bounds, center, step) {
    const left = Math.floor(bounds.minIx / step), right = Math.floor(bounds.maxIx / step);
    const bottom = Math.floor(bounds.minIy / step), top = Math.floor(bounds.maxIy / step);
    const x = Math.min(right, Math.max(left, Math.floor(center.ix / step)));
    const y = Math.min(top, Math.max(bottom, Math.floor(center.iy / step)));
    const reach = Math.max(x - left, right - x, y - bottom, top - y);
    for (let r = 0; r <= reach; r++) {
      for (let j = Math.max(bottom, y - r); j <= Math.min(top, y + r); j++) {
        const edge = Math.abs(y - j) === r;
        for (let i = x - r; i <= x + r; i += edge ? 1 : 2 * r)
          if (i >= left && i <= right) yield [i, j];
      }
    }
  }

  function prepare(world, latitude, roadRadius, inside) {
    const { cameraCell, cells, detail, sky } = world;
    const lat = latitude ?? sky.location?.lat ?? 0;
    const calendar = season(sky.month, lat);
    const groups = [];
    const result = { groups, calendar, style: light => style(light, calendar, world.seasons) };
    if (!world.trees.length && !cells.some(c => c.tree)) return result;
    const blocked = exclusions(world, world.gridSizeM * Math.cos(lat * Math.PI / 180), roadRadius, inside);
    const occupied = new Set();
    let checks = detail.largeFrame ? 3600 : 1300;
    let remaining = detail.largeFrame ? 480 : 200;
    const step = detail.expanded ? 3 : 2;
    for (const row of world.trees) {
      if (checks <= 0 || remaining <= 0) break;
      const { cls, ring, bounds, areaCells } = row;
      const points = [];
      const wood = cls === "wood";
      const limit = Math.max(3, Math.min(wood ? 88 : 42, Math.ceil(Math.sqrt(areaCells) * (wood ? 2 : 1.3))));
      for (const [i, j] of sites(bounds, cameraCell, step)) {
        if (--checks < 0 || !remaining || points.length >= limit * 3) break;
        const seed = sample(i, j);
        // Vary local density over several adjacent sites to leave open glades.
        const grove = sample(Math.floor(i / 3), Math.floor(j / 3)) % 5;
        const chance = wood ? 82 : cls === "scrub" ? 64 : cls === "grass" ? 43 : 48;
        const cover = seed % 100;
        const understory = cover >= chance && (wood || cls === "park");
        if (cover >= (grove === 0 ? chance * 0.27 : chance + (understory ? 18 : 0))) continue;
        const ix = (i + 0.15 + ((seed >>> 9) & 255) / 365) * step;
        const iy = (j + 0.15 + ((seed >>> 17) & 255) / 365) * step;
        const key = i + "," + j;
        if (occupied.has(key) || detail.cull3dDetailPoint(ix, iy)) continue;
        const p = { ix, iy, cls: understory ? (wood ? "scrub" : "grass") : cls, seed, key };
        if (!inside(p, ring) || blocked(p)) continue;
        occupied.add(key);
        points.push(p);
        remaining--;
        // Occasional paired crowns and low plants share the same clearing.
        // Check each root separately, including the smaller one near a path.
        if (!understory && remaining && points.length < limit * 3 &&
            (wood || cls === "park") && (seed >>> 2) % 3 === 0) {
          const neighbor = {
            ix: ix + (seed & 1 ? 0.69 : -0.69), iy: iy + (seed & 2 ? 0.43 : -0.43),
            cls: wood ? "wood" : "scrub", seed: sample(j + 41, i), key: key + ":pair"
          };
          if (!detail.cull3dDetailPoint(neighbor.ix, neighbor.iy) &&
              inside(neighbor, ring) && !blocked(neighbor)) {
            points.push(neighbor);
            remaining--;
          }
        }
      }
      if (points.length) groups.push({ key: row.key, limit, candidates: () => points.values() });
    }
    // Land-cover priors can fill gaps outside mapped polygons. Do not refill
    // a clearing, duplicate a planted site or put fallback trees in the road.
    for (const c of cells) {
      const t = c.tree;
      if (!t) continue;
      const key = Math.floor(t.ix / step) + "," + Math.floor(t.iy / step);
      if (occupied.has(key) || blocked(t) || world.trees.some(row =>
        t.ix >= row.bounds.minIx && t.ix <= row.bounds.maxIx &&
        t.iy >= row.bounds.minIy && t.iy <= row.bounds.maxIy && inside(t, row.ring))) {
        c.tree = null;
      } else {
        occupied.add(key);
      }
    }
    return result;
  }

  // Reuse shaded silhouettes across all visible squares. The warm, pale
  // patches on deciduous trees change season while conifers keep their color.
  function style({ color, ink, shadowX, shadowY, view }, { phase, mix }, seasons) {
    const summer = [[37, 86, 69], [73, 129, 84], [127, 169, 91], [191, 208, 127]];
    const accent = [
      [[67, 87, 81], [103, 123, 100], [150, 154, 117], [205, 193, 150]],
      [[41, 100, 72], [91, 150, 84], [156, 189, 99], [226, 220, 139]],
      summer,
      [[80, 82, 59], [159, 115, 62], [197, 150, 75], [238, 196, 107]]
    ][phase];
    const [shade, leaf, sun, tip] = seasons ? seasons.foliage.map(rgb => color(rgb)) : summer.map((rgb, i) =>
      color(rgb.map((n, k) => n + (accent[i][k] - n) * mix)));
    const pine = color([41, 105, 88]), pineTip = color([105, 155, 111]);
    const bark = color([95, 75, 53]);
    const trunk = `<path fill="${bark}" d="M-.13 0L-.06-1.45H.08L.15 0Z"/>`;
    const edge = `stroke="${ink}" stroke-opacity=".63" stroke-width=".08" stroke-linejoin="round"`;
    const flower = color([251, 224, 149]);
    const flip = shadowX > 0 ? -1 : 1;
    const foliage = view?.foliage && (typeof module !== "undefined" && module.exports
      ? require("./gw-here-foliage") : window.GridWildHereFoliage);
    const wind = foliage && !view.reduceDecoration && foliage.breeze(view.breezeMs, flip, view.weather?.lean);
    const shadow = `<ellipse cx="${(shadowX * 0.74).toFixed(2)}" cy="${(shadowY * 0.3).toFixed(2)}" rx="1.03" ry=".31" fill="#17293c" opacity=".25"/>`;
    // Each render creates its own style. Only include the silhouettes
    // referenced by this view, including the grass under the flowers.
    let used = 0;
    function symbols(visibleOnly = false) {
      const mask = visibleOnly ? used : 255 | used;
      return [
      mask & 1 ? `<g id="gwCrown0">${trunk}
        <path fill="${shade}" ${edge} d="M-1.06-1.23L-1.19-1.81-.84-2.12-.73-2.6-.12-2.88.51-2.69.73-2.28 1.08-2.08 1.2-1.47.89-1.11.34-1.03.01-.81-.56-.9Z"/>
        <path fill="${leaf}" d="M-1.03-1.84L-.73-2.07-.66-2.53-.11-2.82.51-2.62.71-2.22 1.04-2.04 1.14-1.5.6-1.23.13-1.45-.37-1.24-.61-1.7Z"/>
        <path fill="${sun}" d="M-.57-2.47L-.09-2.8.48-2.59.59-2.25.13-1.95-.18-2.16-.52-2.11ZM.24-1.7L.73-2.18 1.04-1.98 1.12-1.61.71-1.41Z"/>
        <path fill="${tip}" d="M-.34-2.57L-.04-2.79.42-2.57.02-2.49Z"/>
      </g>` : "",
      mask & 2 ? `<g id="gwCrown1">${trunk}
        <path fill="${color([30, 77, 73])}" ${edge} d="M0-3.75L-.64-2.28H-.39L-.83-1.52H-.56L-1.02-.79-.22-.53.61-.58 1.02-.79.56-1.52H.83L.39-2.28H.64Z"/>
        <path fill="${pine}" d="M0-3.68L.6-2.32.23-2.4.76-1.57.27-1.69.95-.83.19-.7-.44-.89.02-1.49-.32-1.64.03-2.22-.17-2.33Z"/>
        <path fill="${pineTip}" d="M0-3.68L.6-2.32.23-2.53ZM.23-2.36L.76-1.57.3-1.82ZM.35-1.52L.95-.83.53-1Z"/>
      </g>` : "",
      mask & 4 ? `<g id="gwCrown2">
        <path fill="${shade}" ${edge} d="M-1.18-.31L-1-.83-.61-.93-.34-1.33.21-1.42.65-.91.99-.85 1.19-.24.27-.05-.67-.07Z"/>
        <path fill="${leaf}" d="M-.9-.8L-.57-.8-.31-1.29.22-1.35.59-.89.96-.8 1.09-.37.3-.53-.14-.31Z"/>
        <path fill="${sun}" d="M-.37-1.17L.21-1.35.53-.92.1-.76ZM.35-.63L.87-.82 1.09-.41Z"/>
      </g>` : "",
      mask & 8 ? `<g id="gwCrown3">${trunk}
        <path fill="${shade}" ${edge} d="M-.57-1.04L-.8-1.62-.59-2.81-.14-3.44.23-3.39.68-2.46.78-1.53.44-1.05 0-.87Z"/>
        <path fill="${leaf}" d="M-.49-2.55L-.11-3.39.24-3.31.62-2.42.69-1.58.36-1.2-.14-1.58Z"/>
        <path fill="${sun}" d="M-.1-3.29L.15-3.31.6-2.37.24-1.88Z"/>
      </g>` : "",
      mask & 16 ? `<g id="gwCrown4">${trunk}
        <path fill="${shade}" ${edge} d="M-1.39-1.41L-1.33-2.09-.81-2.21-.31-2.6.53-2.52.92-2.13 1.32-2.01 1.46-1.46.85-1.17.1-1.25-.39-1.02Z"/>
        <path fill="${leaf}" d="M-1.3-1.83L-.84-2.13-.29-2.54.53-2.46.92-2.07 1.28-2 1.4-1.54.86-1.36.02-1.64-.53-1.41Z"/>
        <path fill="${sun}" d="M-.86-2.07L-.24-2.54.51-2.44.89-2.06.28-1.84-.21-2.02ZM.57-1.85L1.19-2 1.38-1.53Z"/>
      </g>` : "",
      mask & 32 ? `<g id="gwCrown5">
        <path fill="${shade}" d="M-.73-.08L-1.09-.67-.48-.3-.53-1.15-.1-.38.38-1.31.32-.49.95-.9.52-.08Z"/>
        <path fill="${sun}" d="M-.19-.12L-.4-.9.03-.27.37-1.27.23-.13Z"/>
      </g>` : "",
      mask & 64 ? `<g id="gwCrown6"><use href="#gwCrown5"/>
        <path stroke="${flower}" stroke-width=".3" stroke-linecap="round" d="M-.52-1.07h.06M.37-1.32h.06M.88-.86h.06"/>
      </g>` : "",
      mask & 128 ? `<g id="gwCrown7"><path fill="${shade}" d="M-.12 0L-.18-.72-.86-1.32-.68-2.22.06-2.78.8-2.05.85-1.3.16-.72.13 0Z"/>
        <path fill="${leaf}" d="M.06-2.78L.8-2.05.82-1.36.25-1.06Z"/>
      </g>` : ""
      ].join("\n      ") +
        (mask & 0x1f00 ? foliage.symbols(mask, { shade, leaf, sun, tip, pine, pineTip, bark, ink, edge }) : "") +
        (mask >> 13 ? seasons.symbols(mask, color, bark, edge) : "");
    }
    function tree(p, cls, seed, obstructed, small, distanceFade, shade, ambient) {
      const variant = (seed >>> 4) % 12;
      const conifer = cls === "cemetery" || (cls === "wood" && variant < 4) ||
        (cls === "park" && variant === 0);
      const grass = cls === "grass" || (cls === "scrub" && variant < 3);
      const low = grass || cls === "scrub" || (!conifer && variant === 5);
      const r = Math.min(small ? 5.2 : 8.4, p.scale * (0.131 + (seed % 11) * 0.005));
      const minimum = low ? 2.4 : 1.15;
      if (r < minimum) return "";
      const size = (r * (low ? 0.78 : 1)).toFixed(2);
      const natural = low ? 0.76 : 0.9;
      const coverage = typeof obstructed === "function"
        ? obstructed(p, size * (low ? 1.2 : 1.35), size * (low ? 1.45 : conifer ? 3.75 : 3.15)) : 0;
      let opacity = obstructed === true ? 0.22 : coverage ? +(natural * (1 - 0.84 * coverage)).toFixed(2) : natural;
      if (distanceFade != null) {
        const strength = distanceFade * Math.min(1, (r - minimum) / 0.6);
        if (strength < 1) opacity = (opacity * strength).toFixed(2);
      }
      const flowers = variant < 3 && r > 3.2 && (phase === 1 || phase === 2 || mix < 0.2);
      const original = grass ? (flowers ? 6 : 5) : low ? 2 : conifer ? 1 :
        r < 2.5 ? 7 : variant < 4 ? 3 : variant > 8 ? 4 : 0;
      const baseShape = foliage ? foliage.variant(original, seed, r) : original;
      const shape = seasons && !low && !conifer ? seasons.crown(baseShape,seed,r) : baseShape;
      used |= 1 << shape;
      if (shape === 6) used |= 1 << 5;
      const base = grass || r < 2.5 ? "" : shade ? shade.tree(low) : shadow;
      const motion = wind ? wind(seed, r, low, opacity) : "";
      ambient?.plant?.(p, r, opacity, conifer, low, seed);
      return `<g data-layer="tree" data-plant="${shape}" opacity="${opacity}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${size})">${base}<use href="#gwCrown${shape}"${motion} transform="scale(${flip} 1)"/></g>`;
    }
    return { symbols, tree };
  }

  const api = { prepare, season };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereVegetation = api;
})();
