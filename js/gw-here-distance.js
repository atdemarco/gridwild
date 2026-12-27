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

  function ease(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t * t * (3 - 2 * t);
  }

  // Positive inside a square. Keep the fade tied to the actual data boundary
  // as the camera turns, including diagonal and wide landscape views.
  function inset(b, x, y) {
    return Math.min(x - b.minIx, y - b.minIy, b.maxIx + 1 - x, b.maxIy + 1 - y);
  }

  function transitions(near, outer) {
    const band = Math.min(8, (near.maxIx - near.minIx + 1) * 0.16);
    const minArea = 0.14;
    return {
      minArea,
      detail(x, y, used, cap) {
        const margin = inset(near, x, y);
        const edge = ease(margin / band);
        if (edge === 1 && used < cap * 0.86) return 1;
        const slots = ease((1 - used / cap) / 0.14);
        return 0.34 + 0.66 * Math.min(edge, slots);
      },
      heat(x, y, area, remaining) {
        // A handful of opacity steps preserves paint batching and lens hues.
        const factor = Math.min(ease(inset(outer, x, y) / 7), ease((area - minArea) / 0.38), ease(remaining / 40));
        return Math.max(1, Math.round(6 * factor)) / 6;
      },
      width(p) {
        return ease(1 + (inset(near, p.ix, p.iy) + 0.4) / band);
      }
    };
  }

  function prepare(world, { heatBounds, visit, read, clip, limits = levels[0], smooth = false }) {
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
    const blend = smooth ? transitions(near, outer) : null;
    function add(kind, index, a, b, surface) {
      if (Math.abs(a.ix - b.ix) + Math.abs(a.iy - b.iy) < 1e-6) return;
      const line = { kind, index, a, b };
      if (blend) {
        line.surface = surface;
        line.priority = Math.max(inset(near, a.ix, a.iy), inset(near, b.ix, b.iy));
      }
      lines.push(line);
    }
    for (const [kind, rows] of [
      ["road", world.roads],
      ["trail", world.trails]
    ]) {
      for (const [index, line] of rows.entries()) {
        const surface = blend && !line.isTunnel && world.roadSurfaces?.profile?.(line);
        for (let i = 1; i < line.points.length; i++) {
          const full = clip(line.points[i - 1], line.points[i], outer, 0);
          if (!full) continue;
          // Subtract the exact near stroke, including its clip padding.
          // A line through the whole frame can leave two separate pieces.
          const inner = line.distanceOnly ? null : clip(full.a, full.b, near);
          if (!inner) add(kind, index, full.a, full.b, surface);
          else {
            add(kind, index, full.a, inner.a, surface);
            add(kind, index, inner.b, full.b, surface);
          }
        }
      }
    }
    if (blend) {
      // Give continuations the first slots, even on long arterial roads.
      lines.sort((a,b) => b.priority - a.priority);
    } else if (limits.tileLimit) {
      // Source tile order is arbitrary. Keep roads near the dense grid first.
      const radius = ({ a, b }) => Math.max(
        Math.abs((a.ix + b.ix) / 2 - center.ix), Math.abs((a.iy + b.iy) / 2 - center.iy)
      );
      lines.sort((a, b) => radius(a) - radius(b));
    }
    return { heat: rings.flat(), lines, read, render, limits, blend };
  }

  // A single tapered quad at the end of nearby pavement. Cache its ground
  // coordinates and elevations, never its screen projection.
  function shoulders(line, profile, blend, z) {
    const {a, b} = line;
    const r0 = profile.radius * blend.width(a), r1 = profile.radius * blend.width(b);
    if (r0 + r1 < 0.01) return null;
    const dx = b.ix - a.ix, dy = b.iy - a.iy;
    const length = Math.hypot(dx, dy);
    function pair(p, radius, along) {
      const x = p.ix + along * dx, y = p.iy + along * dy;
      const nx = -dy * radius / length, ny = dx * radius / length;
      const vertex = (ix, iy) => [ix, iy, z(ix, iy) + profile.lift];
      return [vertex(x + nx, y + ny), vertex(x - nx, y - ny)];
    }
    const trim = Math.max(0, 1 - 12 / length);
    return {
      start: pair(a, r0, r0 === 0 ? trim : 0),
      end: pair(b, r1, r1 === 0 ? -trim : 0),
      tailStart: trim > 0 && r0 === 0,
      tailEnd: trim > 0 && r1 === 0
    };
  }

  function render(world, view, helpers) {
    const { w, h } = view;
    const { project, terrainStyle, colorWithAlpha, hit, esc, horizon } = helpers;
    const { heat, lines, read, limits, blend } = world.distance;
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
      if (area < (blend?.minArea ?? 0.42)) continue;
      if (cell.style === undefined) {
        const item = read(ix, iy);
        cell.style = item ? terrainStyle(item, world) : null;
      }
      if (!cell.style) continue;
      const { fill, alpha, fogAlpha } = cell.style;
      const strength = blend ? blend.heat(cx, cy, area, limits.heatLimit - drawn) : 1;
      if (horizon) {
        horizon.heat(a,b,c,d,fill,alpha * strength);
        if (fogAlpha) horizon.heat(a,b,c,d,"#090c0e",fogAlpha);
      } else {
        const path = "M" + point(a) + " " + point(b) + " " + point(c) + " " + point(d) + "Z";
        paint(colorWithAlpha(fill, alpha * strength), path);
        if (fogAlpha) paint("rgba(9,12,14," + fogAlpha + ")", path);
      }
      if (++drawn >= limits.heatLimit) break;
    }
    let squares = "";
    for (const [color, path] of fills)
      squares += '<path fill="' + esc(color) + '" d="' + path + '"/>';

    const paths = new Map();
    let segments = 0;
    for (const line of lines) {
      const { kind, index, a, b } = line;
      const row = (kind === "road" ? world.roads : world.trails)[index];
      const trail = row.cls === "trail";
      const profile = line.surface;
      const lift = profile ? profile.lift : trail ? 0.33 : row.cls === "major" ? 0.52 : 0.43;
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
      if (!paths.has(row)) paths.set(row, { kind, index, d: "", profile });
      const path = paths.get(row);
      if (profile && !row.distanceOnly && profile.type !== "crossing") {
        if (line.strip === undefined) line.strip = shoulders(line, profile, blend, z);
      }
      if (line.strip) {
        // Retrace the thin tail so its fill has no area. Each segment still
        // has one subpath, sharing the same stroke and inspection target.
        const {start, end, tailStart, tailEnd} = line.strip;
        path.d += "M" + point(project(...start[0])) + " " + point(project(...end[0])) +
          (tailEnd ? " " + point(q) : "") + " " + point(project(...end[1])) + " " +
          point(project(...start[1])) + (tailStart ? " " + point(p) : "") + "Z";
      } else if (horizon) (path.lines ||= []).push([p,q]);
      else path.d += "M" + point(p) + " " + point(q);
      if (++segments >= limits.lineLimit) break;
    }
    let roads = "";
    const deferred = [];
    const stroke = ([p,q]) => "M" + point(p) + " " + point(q);
    for (const [row, { kind, index, d, profile, lines }] of paths) {
      const width = row.cls === "major" ? 1.6 : row.cls === "trail" ? 0.75 : 1.15;
      const color = profile && (helpers.colors?.[profile.type] || profile.fill);
      const prefix =
        '<g data-layer="distance-line"' +
        hit(kind, index) +
        '><path ' + (color ? 'data-surface="extension" stroke-linejoin="round" fill="' + color + '" ' : "") + 'd="';
      const ink = color || (row.cls === "trail" ? "#bb8542" : "#72573d");
      const suffix =
        '" stroke="' +
        ink +
        '" stroke-width="' +
        width +
        '"/></g>';
      // Keep the full feature in SVG if it touches a tapered continuation.
      if (lines && !d) {
        for (const [a,b] of lines) horizon.line(a,b,width,ink,world.layers?.soften ? .41 : .78);
        if (view.interactive) deferred.push(() => prefix + lines.map(stroke).join("") + suffix);
      } else roads += prefix + d + (lines ? lines.map(stroke).join("") : "") + suffix;
    }
    return {
      heat: squares ? '<g data-layer="distance-heat">' + squares + "</g>" : "",
      pickRoads: deferred.length ? () => deferred.map(build => build()).join("") : null,
      roads: roads || deferred.length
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
