/* global module */
// Optional outer layer for immersive Here. It uses the existing ground,
// projection and feature IDs, and never enlarges the dense terrain mesh.
(function () {
  // Padding is in grid cells outside the detailed feature area. Leave room in
  // the fine heat tile cache for the HUD and keep the dense mesh unchanged.
  const levels = [
    { pad: 24, heatLimit: 480, lineLimit: 104, tileLimit: 0 },
    { pad: 72, heatLimit: 800, lineLimit: 176, tileLimit: 12 },
    { pad: 132, heatLimit: 1200, lineLimit: 256, tileLimit: 24 }
  ];

  function profile(level) {
    return levels[level] || levels[0];
  }

  function prepare(world, { heatBounds, visit, read, clip, limits = levels[0] }) {
    const outer = world.groundBounds;
    const center = world.cameraCell;
    const width = outer.maxIx - outer.minIx + 1;
    const seen = new Set();
    const rings = [];
    visit?.(outer, (ix, iy, spanX = 1, spanY = 1) => {
      if (ix < outer.minIx || ix > outer.maxIx || iy < outer.minIy || iy > outer.maxIy) return;
      if (
        ix >= heatBounds.minIx &&
        ix <= heatBounds.maxIx &&
        iy >= heatBounds.minIy &&
        iy <= heatBounds.maxIy
      )
        return;
      const key = (iy - outer.minIy) * width + ix - outer.minIx;
      if (seen.has(key)) return;
      seen.add(key);
      const radius = Math.max(Math.abs(ix - center.ix), Math.abs(iy - center.iy));
      (rings[radius] ||= []).push(spanX === 1 && spanY === 1 ? { ix, iy } : { ix, iy, spanX, spanY });
    });

    const lines = [];
    const near = world.featureRenderBounds;
    function add(kind, index, a, b) {
      if (Math.abs(a.ix - b.ix) + Math.abs(a.iy - b.iy) < 1e-6) return;
      lines.push({ kind, index, a, b });
    }
    for (const [kind, rows] of [
      ["road", world.roads],
      ["trail", world.trails]
    ]) {
      for (const [index, line] of rows.entries()) {
        for (let i = 1; i < line.points.length; i++) {
          const full = clip(line.points[i - 1], line.points[i], outer, 0);
          if (!full) continue;
          // Subtract the exact near stroke, including its clip padding.
          // A line through the whole frame can leave two separate pieces.
          const inner = line.distanceOnly ? null : clip(full.a, full.b, near);
          if (!inner) add(kind, index, full.a, full.b);
          else {
            add(kind, index, full.a, inner.a);
            add(kind, index, inner.b, full.b);
          }
        }
      }
    }
    if (limits.tileLimit) {
      // Source tile order is arbitrary. Keep roads near the dense grid first.
      const radius = ({ a, b }) => Math.max(
        Math.abs((a.ix + b.ix) / 2 - center.ix), Math.abs((a.iy + b.iy) / 2 - center.iy)
      );
      lines.sort((a, b) => radius(a) - radius(b));
    }
    return { heat: rings.flat(), lines, read, render, limits };
  }

  function render(world, view, helpers) {
    const { w, h } = view;
    const { project, terrainStyle, colorWithAlpha, hit, esc } = helpers;
    const { heat, lines, read, limits } = world.distance;
    const point = (p) => p.x.toFixed(1) + " " + p.y.toFixed(1);
    const z = world.elevation.zAt;
    const fills = new Map();
    function paint(color, path) {
      fills.set(color, (fills.get(color) || "") + path);
    }
    // Batch identical paints. Manual coarse mode supplies clipped rectangles.
    let drawn = 0;
    for (const cell of heat) {
      const { ix, iy, spanX = 1, spanY = 1 } = cell;
      const cx = ix + spanX / 2, cy = iy + spanY / 2;
      const mid = project(cx, cy, (cell.z ??= z(cx, cy)));
      const margin = mid.scale * Math.max(spanX, spanY);
      if (
        mid.x < -margin ||
        mid.x > w + margin ||
        mid.y < -margin ||
        mid.y > h + margin
      )
        continue;
      if (cell.style === null) continue;
      // Terrain samples are stable across orbit, zoom and walking frames.
      // Retain the same 0.04 inset as the nearby squares.
      const x = ix + 0.04,
        y = iy + 0.04,
        x1 = ix + spanX - 0.04,
        y1 = iy + spanY - 0.04;
      const heights = (cell.heights ??= [z(x, y), z(x1, y), z(x1, y1), z(x, y1)]);
      const a = project(x, y, heights[0]),
        b = project(x1, y, heights[1]);
      const c = project(x1, y1, heights[2]),
        d = project(x, y1, heights[3]);
      const area = Math.abs((c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x)) * 0.5;
      if (area < 0.42) continue;
      if (cell.style === undefined) {
        const item = read(ix, iy);
        cell.style = item ? terrainStyle(item, world) : null;
      }
      if (!cell.style) continue;
      const { fill, alpha, fogAlpha } = cell.style;
      const path = "M" + point(a) + " " + point(b) + " " + point(c) + " " + point(d) + "Z";
      paint(colorWithAlpha(fill, alpha), path);
      if (fogAlpha) paint("rgba(9,12,14," + fogAlpha + ")", path);
      if (++drawn >= limits.heatLimit) break;
    }
    let squares = "";
    for (const [color, path] of fills)
      squares += '<path fill="' + esc(color) + '" d="' + path + '"/>';

    const paths = new Map();
    let segments = 0;
    for (const { kind, index, a, b } of lines) {
      const row = (kind === "road" ? world.roads : world.trails)[index];
      const trail = row.cls === "trail";
      const lift = trail ? 0.33 : row.cls === "major" ? 0.52 : 0.43;
      const p = project(a.ix, a.iy, (a.z ??= z(a.ix, a.iy) + lift));
      const q = project(b.ix, b.iy, (b.z ??= z(b.ix, b.iy) + lift));
      if (
        Math.max(p.x, q.x) < -2 ||
        Math.min(p.x, q.x) > w + 2 ||
        Math.max(p.y, q.y) < -2 ||
        Math.min(p.y, q.y) > h + 2
      )
        continue;
      if (Math.hypot(q.x - p.x, q.y - p.y) < 0.6) continue;
      if (!paths.has(row)) paths.set(row, { kind, index, d: "" });
      paths.get(row).d += "M" + point(p) + " " + point(q);
      if (++segments >= limits.lineLimit) break;
    }
    let roads = "";
    for (const [row, { kind, index, d }] of paths) {
      const width = row.cls === "major" ? 1.6 : row.cls === "trail" ? 0.75 : 1.15;
      roads +=
        '<g data-layer="distance-line"' +
        hit(kind, index) +
        '><path d="' +
        d +
        '" stroke="' +
        (row.cls === "trail" ? "#bb8542" : "#72573d") +
        '" stroke-width="' +
        width +
        '"/></g>';
    }
    return {
      heat: squares ? '<g data-layer="distance-heat">' + squares + "</g>" : "",
      roads: roads
        ? '<g data-layer="distance-roads" fill="none" stroke-linecap="round" opacity="' +
          (world.layers?.soften ? ".41" : ".78") + '">' +
          roads +
          "</g>"
        : ""
    };
  }
  const api = { prepare, profile };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereDistance = api;
})();
