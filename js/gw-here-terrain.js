// Optional Illustrated Atlas relief and surface treatments. All positions
// come from the existing grid, DEM samples and local map features.
(() => {
  "use strict";

  // Strong near the explorer (~4x the old scale), with a soft limit in
  // mountainous areas. Keep distant slopes clear of the camera plane.
  function height(delta) {
    const z = delta / 8;
    const limit = z < 0 ? 3.2 : 4.2;
    return z / Math.sqrt(1 + (z / limit) ** 2);
  }

  const materials = {
    wood: [37, 100, 72], park: [90, 143, 89], grass: [142, 169, 82],
    scrub: [112, 137, 79], cultivated: [193, 139, 62], cemetery: [110, 140, 114]
  };

  function cover(cls, color, seasons) {
    const rgb = seasons?.cover[cls] || materials[cls];
    if (!rgb) return "";
    const opacity = cls === "wood" ? 0.26 : cls === "cultivated" ? 0.22 : 0.18;
    return color(rgb, opacity);
  }

  // A long road can span a crest or dip even when its endpoints are level.
  // Sample the middle only on long, visible segments. Leave bridges straight.
  function bend({a, b}, pa, pb, project, lift, budget = 1) {
    const dx = b.ix - a.ix, dy = b.iy - a.iy;
    if (dx * dx + dy * dy < 25) return null;
    const mid = { ix: a.ix + dx / 2, iy: a.iy + dy / 2 };
    const p = project(mid, lift);
    const x = pb.x - pa.x, y = pb.y - pa.y;
    const cross = (p.x - pa.x) * y - (p.y - pa.y) * x;
    // One long span may cross both a crest and a dip with a level midpoint.
    // Subdivide just once more, retaining only visible deviations.
    if (budget >= 3 && dx * dx + dy * dy >= 100 && x * x + y * y > 1600) {
      const first = bend({a, b:mid}, pa, p, project, lift);
      const last = bend({a:mid, b}, p, pb, project, lift);
      if (first || last) return {mid, p, first, last};
    }
    return cross * cross > x * x + y * y ? { mid, p } : null;
  }

  // Accumulate building density on a small, world-aligned lattice. Blend
  // smoothly toward warm stone under blocks of buildings. One isolated
  // building should leave the surrounding earth almost unchanged.
  function builtUp(buildings) {
    if (!buildings.length) return () => 0;
    const bins = new Map();
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (let i = 0; i < Math.min(buildings.length, 240); i++) {
      const {ix, iy} = buildings[i].center;
      const x = Math.floor(ix / 8), y = Math.floor(iy / 8);
      left = Math.min(left, x-1);
      right = Math.max(right, x+1);
      bottom = Math.min(bottom, y-1);
      top = Math.max(top, y+1);
      if (!bins.has(x)) bins.set(x, new Map());
      const column = bins.get(x);
      column.set(y, Math.min(6, (column.get(y) || 0) + 1));
    }
    const at = (x,y) => bins.get(x)?.get(y) || 0;
    return (x, y) => {
      const u = x / 8 - 0.5, v = y / 8 - 0.5;
      if (u < left || u > right || v < bottom || v > top) return 0;
      const i = Math.floor(u), j = Math.floor(v);
      const dx = u - i, dy = v - j;
      return Math.round(((1 - dx) * at(i, j) + dx * at(i+1, j)) * (1 - dy) +
        ((1 - dx) * at(i, j+1) + dx * at(i+1, j+1)) * dy);
    };
  }

  function prepare(world, layers) {
    const density = builtUp(world.buildings);
    const seasons = world.seasons;
    // Lighting is geographic. Cache once per scene, including through camera
    // rotations. SVG and WebGL read the same colors at the same mesh vertices.
    let sample, previousLight;
    function ground(tint, lx, ly, daylight, warmth) {
      const light = [lx, ly, daylight, warmth].join(",");
      if (light === previousLight) return sample;
      previousLight = light;
      const palette = [];
      sample = (x, y, size, a, b, c, d, near) => {
        const slope = ((b - a + d - c) * lx + (c - a + d - b) * ly) / (2 * size);
        const facing = -slope / (0.085 + Math.abs(slope));
        const shade = Math.round(16 + facing * 14 + Math.max(-2, Math.min(2, (a+b+c+d) / 5)));
        const stone = density(x + size / 2, y + size / 2);
        const rgb = palette[stone * 33 + shade] ??=
          tint(seasons?.stoneColors[stone] || [189 - stone * 1.5, 178 - stone * 3, 124 + stone * 3], 0.72 + shade * 0.0175);
        return { rgb, alpha: 0.7 + 0.19 * near };
      };
      return sample;
    }

    // Pick repeatable, nearby sites only. Use the priors the world already
    // read. Limit each square to a few etched strokes, batched into two paths.
    const marks = [];
    if (world.detail.featureTier.showGroundDetails && !world.detail.lightweightMotion) {
      const reach = world.detail.largeFrame ? 10 : 6;
      for (const cell of world.cells) {
        const {ix, iy, osm, selected} = cell;
        if (selected || Math.abs(ix - world.cameraCell.ix) > reach ||
            Math.abs(iy - world.cameraCell.iy) > reach) continue;
        const seed = (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663)) >>> 0;
        if (seed % 5 || (cell.heat.heatVisible && cell.metrics?.count > 0)) continue;
        const land = osm?.landuseClass;
        if (land === "water" || land === "wetland" || land === "building") continue;
        const cls = layers.parks && materials[land] ? land : "earth";
        marks.push({ ix: ix + 0.28 + (seed % 43) / 100, iy: iy + 0.28 + ((seed >>> 8) % 43) / 100, cls, seed });
      }
    }
    function details(project, view, art) {
      if (view.zoom < 0.72 || !marks.length) return "";
      let dark = "", light = "", count = 0;
      for (const site of marks) {
        const p = project(site, 0.045);
        if (p.scale < 13 || p.x < 0 || p.x > view.w || p.y < 0 || p.y > view.h) continue;
        const s = Math.min(2, p.scale * 0.045) * (0.75 + site.seed % 5 * 0.1);
        const pt = (x, y) => (p.x + x*s).toFixed(1) + " " + (p.y + y*s).toFixed(1);
        if (site.cls === "cultivated") {
          dark += "M" + pt(-2,0) + "L" + pt(1.5,-0.6) + "M" + pt(-1.3,1) + "L" + pt(2,0.4);
          light += "M" + pt(-2,-0.4) + "L" + pt(1.5,-1);
        } else if (site.cls === "wood" || site.cls === "scrub") {
          dark += "M" + pt(-1,0) + "Q" + pt(0,-1.5) + " " + pt(1.4,0.4) + "Z";
          light += "M" + pt(-1.6,0.6) + "L" + pt(-0.5,0.2);
        } else if (site.cls !== "earth") {
          dark += "M" + pt(-1,-0.9) + "L" + pt(0,0) + "L" + pt(0.5,-1.5);
          light += "M" + pt(0.7,0) + "L" + pt(1.6,-0.8);
        } else {
          dark += "M" + pt(-1,0) + "L" + pt(0.3,0) + "M" + pt(1.2,0.6) + "h0.4";
          light += "M" + pt(-0.7,-0.5) + "L" + pt(0,-0.5);
        }
        if (++count >= 56) break;
      }
      return dark ? `<g data-layer="osm-ground-detail" fill="none" stroke-linecap="round" stroke-width=".58" opacity=".38">
        <path stroke="${art.color(seasons?.dark || [78, 77, 49])}" d="${dark}"/>
        <path stroke="${art.color(seasons?.light || [255, 238, 182])}" d="${light}"/></g>` : "";
    }
    return { ground, cover: (cls,color) => cover(cls,color,seasons), details, bend };
  }

  const api = { height, prepare };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereTerrain = api;
})();
