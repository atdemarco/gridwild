// Local 3D road surfaces. Uses the near-line renderer's existing clip and detail budgets.
(() => {
  "use strict";

  // Nominal widths in ground metres for visual hierarchy, not surveyed boundaries.
  function style(feature, refine = true) {
    const tags = feature.sourceFeature?.tags;
    const highway = tags?.highway;
    if (feature.cls === "trail") {
      // Vector tiles use kind_detail as highway. Raw OSM also uses footway subtypes.
      if (refine && (highway === "crossing" || tags?.footway === "crossing" || tags?.cycleway === "crossing"))
        return { type: "crossing", width: 2.2 };
      if (refine && highway === "sidewalk")
        return { type: "walkway", width: 1.8, fill: "#e4cdaa" };
      if (highway === "footway" || highway === "steps" || highway === "cycleway")
        return { type: "walkway", width: highway === "cycleway" ? 2.5 : 1.8, fill: "#e4cdaa" };
      return { type: "trail", width: highway === "track" ? 2.8 : 1.45, fill: "#c28e52" };
    }
    const width = feature.cls === "major" ? 10 : highway === "tertiary" ? 8 :
      feature.cls === "street" ? 6.4 : 3.6;
    return { type: "pavement", width, fill: "#777572" };
  }

  // Project widths in the ground plane. Each segment has rounded ends and the
  // same winding, so bends, reversals and duplicate tile fragments join by fill.
  function screenPoint(p) {
    return p.x.toFixed(1) + " " + p.y.toFixed(1);
  }

  function ribbon(a, b, radius, project, lift) {
    return traceRibbon(a, b, radius, (ix, iy) => screenPoint(project({ ix, iy }, lift)));
  }

  function traceRibbon(a, b, radius, token) {
    const dx = b.ix - a.ix, dy = b.iy - a.iy;
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) return "";
    const x = dx * radius / length, y = dy * radius / length;
    function vertex(p, side, cap = 0) {
      return token(p.ix - side * y + cap * x, p.iy + side * x + cap * y);
    }
    // A single cubic per end keeps short bends round without long miter spikes.
    const end = 4 / 3;
    return "M" + vertex(a, 1) + "L" + vertex(b, 1) +
      "C" + vertex(b, 1, end) + " " + vertex(b, -1, end) + " " + vertex(b, -1) +
      "L" + vertex(a, -1) + "C" + vertex(a, -1, -end) + " " + vertex(a, 1, -end) + " " + vertex(a, 1) + "Z";
  }

  // Vegetation calls this without a width. Keep its existing exclusion zones
  // independent of how we style crossings and sidewalks in the renderer.
  function radiusCells(feature, meters, width = style(feature, false).width) {
    return Math.min(1.6, width / (2 * meters));
  }

  function connected(a, b) {
    return Math.abs(a.ix - b.ix) < 1e-6 && Math.abs(a.iy - b.iy) < 1e-6;
  }

  // Share the projected shoulders at bends and terrain samples. Split the
  // strip at gaps, hairpins and short corners where a miter would fold back.
  function strip(parts, radius, token, flatEnds) {
    if (!flatEnds && parts.length === 1) return traceRibbon(parts[0].a, parts[0].b, radius, token);
    function vertex(p, x, y) {
      return token(p.ix + x * radius, p.iy + y * radius);
    }
    function cap(p, x, y) {
      if (flatEnds) return "L" + vertex(p, y, -x);
      return "C" + vertex(p, -y + 4*x/3, x + 4*y/3) + " " +
        vertex(p, y + 4*x/3, -x + 4*y/3) + " " + vertex(p, y, -x);
    }
    let d = "", left, right, start, prev;
    function finish() {
      if (!prev) return;
      const {b, x, y} = prev;
      d += left + "L" + vertex(b, -y, x) + cap(b, x, y) + right + start + "Z";
    }
    for (const {a,b} of parts) {
      const dx = b.ix - a.ix, dy = b.iy - a.iy, length = Math.hypot(dx, dy);
      if (length < 1e-6) continue;
      const x = dx / length, y = dy / length;
      const dot = prev && prev.x*x + prev.y*y;
      if (prev && connected(prev.b, a) && dot > -0.4 &&
          radius * Math.abs(prev.x*y - prev.y*x) <= Math.min(length,prev.length) * (1+dot) / 2) {
        const nx = -(prev.y+y)/(1+dot), ny = (prev.x+x)/(1+dot);
        left += "L" + vertex(a, nx, ny);
        right = "L" + vertex(a, -nx, -ny) + right;
      } else {
        finish();
        left = "M" + vertex(a, -y, x);
        right = "L" + vertex(a, y, -x);
        start = flatEnds ? "" : cap(a, -x, -y);
      }
      prev = { b, x, y, length };
    }
    finish();
    return d;
  }

  // One cache per prepared scene. Keep at most one visible strip per feature.
  // The camera can change clipping, the segment budget or the bends over a
  // hill. Only reuse the strip when the ordered ground endpoints still match.
  function retainGeometry(zAt, bounds) {
    const segments = new WeakMap(), strips = new WeakMap();
    function segment(points, i, clip) {
      let rows = segments.get(points);
      if (!rows) segments.set(points, rows = []);
      if (rows[i] === undefined) {
        const part = clip(points[i - 1], points[i], bounds);
        if (part) {
          part.a.z = zAt(part.a.ix, part.a.iy);
          part.b.z = zAt(part.b.ix, part.b.iy);
        }
        rows[i] = part;
      }
      return rows[i];
    }
    function same(a, b) {
      return a === b || (a.ix === b.ix && a.iy === b.iy);
    }
    function surface(feature, parts, radius, lift, flatEnds, geometry) {
      let shape = strips.get(feature);
      if (!shape || shape.parts.length !== parts.length ||
          !parts.every(({a,b}, i) => same(a, shape.parts[i].a) && same(b, shape.parts[i].b))) {
        // Strip construction walks the right edge backwards. Record numbered
        // vertices, then put them in SVG path order once, including cubic caps.
        const vertices = [];
        const path = strip(parts, radius, (ix, iy) => {
          const index = vertices.push({ ix, iy, z: zAt(ix, iy) + lift }) - 1;
          return "@" + index + ";";
        }, flatEnds);
        const tokens = path.split(/@(\d+);/);
        for (let i = 1; i < tokens.length; i += 2) tokens[i] = vertices[tokens[i]];
        shape = { parts, tokens };
        strips.set(feature, shape);
      }
      // A cubic stays inside the hull of its control points. Only drop the
      // fill when every vertex lies beyond the same edge, including tap slop.
      let sides = geometry.clip ? 15 : 0;
      const tokens = shape.tokens;
      let d = tokens[0];
      for (let i = 1; i < tokens.length; i += 2) {
        const p = tokens[i];
        const q = geometry.project(p.ix, p.iy, p.z);
        if (sides) sides &= geometry.clip(q);
        d += screenPoint(q) + tokens[i + 1];
      }
      return { d, visible: !sides };
    }
    return { zAt, bounds, segment, surface };
  }

  // Only shared ground vertices with at least three distinct arms are
  // junctions. Never join projected crossings or duplicate tile fragments.
  function junctionMarks(project) {
    const nodes = new Map(), lines = [];
    function arm(p, q, layer, radius) {
      const key = layer + ":" + p.ix.toFixed(5) + ":" + p.iy.toFixed(5);
      let node = nodes.get(key);
      if (!node) nodes.set(key, node = {arms: new Set(), radius});
      const angle = Math.atan2(q.iy-p.iy, q.ix-p.ix);
      node.arms.add(Math.round((angle / (2*Math.PI) + 1) * 360) % 360);
      node.radius = Math.max(radius, node.radius);
      return node;
    }
    function add(feature, parts, radius, lift, tier) {
      const layer = (feature.isBridge ? "b" : "g") + (feature.sourceFeature?.tags?.layer || 0);
      const segments = [];
      for (const {a,b} of parts) {
        if (connected(a,b)) continue;
        const from = arm(a,b,layer,radius), to = arm(b,a,layer,radius);
        if (feature.cls === "major") segments.push({a,b,from,to,length:Math.hypot(b.ix-a.ix,b.iy-a.iy)});
      }
      if (segments.length) lines.push({segments, lift, tier, radius});
    }
    function gap(node) {
      return node.arms.size >= 3 ? node.radius * 1.5 : 0;
    }
    function render() {
      for (const {segments, lift, tier, radius} of lines) {
        // Trim whole runs so a gap can span several short terrain samples.
        let d = "";
        for (let i = 0; i < segments.length;) {
          const start = gap(segments[i].from);
          let end = i, total = segments[i].length;
          while (segments[end].to === segments[end+1]?.from && !gap(segments[end].to)) {
            total += segments[++end].length;
          }
          const stop = total - gap(segments[end].to);
          let offset = 0;
          for (; i <= end; i++) {
            const {a,b,length} = segments[i];
            const token = t => {
              const p = project({ix:a.ix+(b.ix-a.ix)*t, iy:a.iy+(b.iy-a.iy)*t},lift);
              return p.x.toFixed(1) + " " + p.y.toFixed(1);
            };
            if (stop-start >= radius && offset+length > start && offset < stop) {
              if (offset <= start) d += "M" + token((start-offset)/length);
              d += "L" + token(Math.min(1, (stop-offset)/length));
            }
            offset += length;
          }
        }
        if (d) tier.marks += '<path data-road-mark="" d="' + d +
          '" fill="none" stroke-width=".7" stroke="#ffe2a1" stroke-dasharray="4 3"/>';
      }
      lines.length = 0;
    }
    return {add, render};
  }

  function prepare(gridSizeM, latitude = 0, refine = true) {
    const meters = gridSizeM * Math.cos(latitude * Math.PI / 180);
    if (!(meters > 0)) return null;

    let retained;
    function frame(project, muted, zoom, water, colors, geometry, street) {
      let cache;
      if (geometry && refine) {
        const { zAt, bounds } = geometry;
        if (!retained || retained.zAt !== zAt || retained.bounds !== bounds)
          retained = retainGeometry(zAt, bounds);
        cache = retained;
      }
      const tiers = Array.from({ length: 4 }, () => ({ edges: "", fills: "", marks: "", crossings: "", joints: "" }));
      const marks = refine && zoom >= 0.65 && junctionMarks(project);
      let tunnels = "", hints = "";

      function add(feature, ref, parts, center, lift, highlight) {
        const group = '<g data-layer="osm-' + feature.cls + '"' + ref + '>';
        if (feature.isTunnel) {
          tunnels += group + '<path data-center="" d="' + center +
            '" fill="none" stroke="#594c43" stroke-width="2.4" stroke-dasharray="3 2"/></g>';
        } else {
          const { type, width, fill: base } = style(feature, refine);
          const fill = colors?.[type] || base;
          const radius = radiusCells(feature, meters, width);
          let d = "", visible = true;
          if (cache) ({ d, visible } = cache.surface(feature, parts, radius, lift, type === "crossing", geometry));
          else if (refine) d = strip(parts, radius, (ix, iy) => screenPoint(project({ ix, iy }, lift)), type === "crossing");
          else for (const { a, b } of parts) d += ribbon(a, b, radius, project, lift);
          const pedestrian = type !== "pavement";
          const tier = tiers[(feature.isBridge ? 2 : 0) + Number(pedestrian)];
          if (!d) return;
          if (type === "crossing") {
            if (visible || highlight) tiers[feature.isBridge ? 2 : 0].crossings += group + '<path data-surface="crossing" d="' +
              d + '" fill="#fff1ce" fill-opacity=".35"/></g>';
          } else {
            // Preserve the compound curb path and junction graph. Removing
            // one subpath can change antialiasing on a visible segment.
            tier.edges += d;
            if (street && visible && !highlight && type === "walkway" &&
                ["footway","sidewalk"].includes(feature.sourceFeature?.tags?.highway))
              tier.joints += street.paving(parts, project, radius, meters, lift);
            if (visible || highlight) tier.fills += group + '<path data-surface="' + type + '" d="' + d +
              '" fill="' + fill + '" stroke="' + fill + '" stroke-width=".35"/></g>';
            if (marks && !pedestrian) marks.add(feature, parts, radius, lift, tier);
            else if (zoom >= 0.65 && (feature.cls === "major" || type === "trail")) {
              const paint = pedestrian ? 'stroke="#f6db99" stroke-dasharray="1 2.3"' :
                'stroke="#ffe2a1" stroke-dasharray="4 3"';
              tier.marks += '<path d="' + center + '" fill="none" stroke-width=".7" ' + paint + '/>';
            }
          }
        }
        if (highlight) {
          hints += '<g data-layer="osm-' + feature.cls + '"' + ref + ' data-path-hint="" fill="none">' +
            '<path data-center="" d="' + center + '" stroke="#162925" stroke-width="3"/>' +
            '<path d="' + center + '" stroke="#ffedaa" stroke-width="1.5"/></g>';
        }
      }

      function render() {
        let result = tunnels;
        if (marks) marks.render();
        for (const i of refine ? [1,0,3,2] : [0,1,2,3]) {
          const tier = tiers[i];
          if (!tier.edges) {
            result += tier.crossings;
            continue;
          }
          // Draw every curb before any pavement so intersections have no interior seams.
          const path = '<path fill="none" d="' + tier.edges + '"';
          if (water && i >= 2) {
            result += path + ' data-bridge-shadow="" transform="translate(0 1.6)" stroke="#153337" stroke-opacity=".42" stroke-width="4"/>';
          }
          result += path + ' stroke="#514537" stroke-width="' + [2.6, 1.55, 4, 2.5][i] + '"/>';
          if (water && i >= 2) result += path + ' stroke="#f5e0b4" stroke-width="' + (i === 2 ? 2.55 : 1.6) + '"/>';
          else if (i % 2 === 0) result += path + ' stroke="#ddccac" stroke-width="1.65"/>';
          result += tier.fills;
          if (tier.joints) result += '<path data-paving="" d="'+tier.joints+
            '" stroke="#605344" stroke-opacity=".32" stroke-width=".55" fill="none" pointer-events="none"/>';
          result += tier.marks + tier.crossings;
        }
        return result ? '<g data-layer="road-surfaces" stroke-linejoin="round"' + muted + '>' +
          result + '</g>' + hints : "";
      }

      // The refined renderer generates junction-aware marks from ground
      // geometry. Only a few surface types still draw a projected centerline.
      function needsCenter(feature, highlight) {
        return highlight || feature.isTunnel || (zoom >= 0.65 && style(feature, refine).type === "trail");
      }
      return { add, render, refine, cache, needsCenter };
    }
    // Let outer continuations use the same ground width and palette as the street.
    frame.profile = feature => {
      const { type, width, fill } = style(feature, refine);
      return { type, fill, radius: radiusCells(feature, meters, width), lift: feature.isBridge ? 0.35 : 0.08 };
    };
    return frame;
  }

  const api = { prepare, radiusCells, ribbon };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereRoads = api;
})();
