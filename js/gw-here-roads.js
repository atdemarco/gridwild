// Local 3D road surfaces. Uses the near-line renderer's existing clip and detail budgets.
(() => {
  "use strict";

  // Nominal widths in ground metres for visual hierarchy, not surveyed boundaries.
  function style(feature) {
    const highway = feature.sourceFeature?.tags?.highway;
    if (feature.cls === "trail") {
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
  function ribbon(a, b, radius, project, lift) {
    const dx = b.ix - a.ix, dy = b.iy - a.iy;
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) return "";
    const x = dx * radius / length, y = dy * radius / length;
    function vertex(p, side, cap = 0) {
      const q = project({ ix: p.ix - side * y + cap * x, iy: p.iy + side * x + cap * y }, lift);
      return q.x.toFixed(1) + " " + q.y.toFixed(1);
    }
    // A single cubic per end keeps short bends round without long miter spikes.
    const end = 4 / 3;
    return "M" + vertex(a, 1) + "L" + vertex(b, 1) +
      "C" + vertex(b, 1, end) + " " + vertex(b, -1, end) + " " + vertex(b, -1) +
      "L" + vertex(a, -1) + "C" + vertex(a, -1, -end) + " " + vertex(a, 1, -end) + " " + vertex(a, 1) + "Z";
  }

  function radiusCells(feature, meters, width = style(feature).width) {
    return Math.min(1.6, width / (2 * meters));
  }

  function prepare(gridSizeM, latitude = 0) {
    const meters = gridSizeM * Math.cos(latitude * Math.PI / 180);
    if (!(meters > 0)) return null;

    return function frame(project, muted, zoom, water, colors) {
      const tiers = Array.from({ length: 4 }, () => ({ edges: "", fills: "", marks: "" }));
      let tunnels = "", hints = "";

      function add(feature, ref, parts, center, lift, highlight) {
        const group = '<g data-layer="osm-' + feature.cls + '"' + ref + '>';
        if (feature.isTunnel) {
          tunnels += group + '<path data-center d="' + center +
            '" fill="none" stroke="#594c43" stroke-width="2.4" stroke-dasharray="3 2"/></g>';
        } else {
          const { type, width, fill: base } = style(feature);
          const fill = colors?.[type] || base;
          const radius = radiusCells(feature, meters, width);
          let d = "";
          for (const { a, b } of parts) d += ribbon(a, b, radius, project, lift);
          if (!d) return;
          const pedestrian = type !== "pavement";
          const tier = tiers[(feature.isBridge ? 2 : 0) + Number(pedestrian)];
          tier.edges += d;
          tier.fills += group + '<path data-surface="' + type + '" d="' + d +
            '" fill="' + fill + '" stroke="' + fill + '" stroke-width=".35"/></g>';
          if (zoom >= 0.65 && (feature.cls === "major" || type === "trail")) {
            const paint = pedestrian ? 'stroke="#f6db99" stroke-dasharray="1 2.3"' :
              'stroke="#ffe2a1" stroke-dasharray="4 3"';
            tier.marks += '<path d="' + center + '" fill="none" stroke-width=".7" ' + paint + '/>';
          }
        }
        if (highlight) {
          hints += '<g data-layer="osm-' + feature.cls + '"' + ref + ' data-path-hint="" fill="none">' +
            '<path data-center d="' + center + '" stroke="#162925" stroke-width="3"/>' +
            '<path d="' + center + '" stroke="#ffedaa" stroke-width="1.5"/></g>';
        }
      }

      function render() {
        let result = tunnels;
        for (const [i, tier] of tiers.entries()) {
          if (!tier.edges) continue;
          // Draw every curb before any pavement so intersections have no interior seams.
          const path = '<path fill="none" d="' + tier.edges + '"';
          if (water && i >= 2) {
            result += path + ' data-bridge-shadow="" transform="translate(0 1.6)" stroke="#153337" stroke-opacity=".42" stroke-width="4"/>';
          }
          result += path + ' stroke="#514537" stroke-width="' + [2.6, 1.55, 4, 2.5][i] + '"/>';
          if (water && i >= 2) result += path + ' stroke="#f5e0b4" stroke-width="' + (i === 2 ? 2.55 : 1.6) + '"/>';
          else if (i % 2 === 0) result += path + ' stroke="#ddccac" stroke-width="1.65"/>';
          result += tier.fills + tier.marks;
        }
        return result ? '<g data-layer="road-surfaces" stroke-linejoin="round"' + muted + '>' +
          result + '</g>' + hints : "";
      }

      return { add, render };
    };
  }

  const api = { prepare, radiusCells, ribbon };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereRoads = api;
})();
