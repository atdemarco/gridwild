// A view of the loaded GridWild geography in fractional grid coordinates.
// The adapter supplies data and coordinate conversion. No DOM, network or screen projection.
/* global module */
(function () {
  const HERE_3D_QUEST_TARGET_MAX_CELLS = 420;
  const HERE_3D_QUEST_TARGET_MAX_REGIONS = 24;
  const HERE_3D_PATCH_MAX_RING_POINTS = 140;
  const HERE_3D_BUILDING_MAX_POINTS = 34;
  const hereFeatureRings = new WeakMap();
  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || 0));
  }

  function stableHash(value) {
    const text = String(value || "");
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
  }

  function downsampleRing(ring = [], maxPoints = HERE_3D_PATCH_MAX_RING_POINTS) {
    if (!Array.isArray(ring) || ring.length <= maxPoints) return ring;
    const stride = Math.ceil(ring.length / maxPoints);
    return ring.filter((_, index) => index % stride === 0);
  }

  function gridBoundsForPoints(points = []) {
    const valid = (Array.isArray(points) ? points : []).filter(
      (point) => Number.isFinite(point?.ix) && Number.isFinite(point?.iy)
    );
    if (!valid.length) return null;

    return {
      minIx: Math.min(...valid.map((point) => point.ix)),
      maxIx: Math.max(...valid.map((point) => point.ix)),
      minIy: Math.min(...valid.map((point) => point.iy)),
      maxIy: Math.max(...valid.map((point) => point.iy))
    };
  }

  function boundsOverlap(a, b, pad = 0) {
    if (!a || !b) return false;
    return !(
      a.maxIx < b.minIx - pad ||
      a.minIx > b.maxIx + pad ||
      a.maxIy < b.minIy - pad ||
      a.minIy > b.maxIy + pad
    );
  }

  function centerForGridPoints(points = []) {
    const valid = (Array.isArray(points) ? points : []).filter(
      (point) => Number.isFinite(point?.ix) && Number.isFinite(point?.iy)
    );
    if (!valid.length) return null;

    return {
      ix: valid.reduce((sum, point) => sum + point.ix, 0) / valid.length,
      iy: valid.reduce((sum, point) => sum + point.iy, 0) / valid.length
    };
  }

  function highwayClass(tags = {}) {
    const highway = String(tags.highway || "").toLowerCase();
    if (["motorway", "trunk", "primary", "secondary"].includes(highway)) return "major";
    if (["tertiary", "residential", "unclassified", "living_street", "road"].includes(highway))
      return "street";
    if (["path", "footway", "cycleway", "bridleway", "track"].includes(highway)) return "trail";
    return "service";
  }

  function osmFeatureName(tags = {}) {
    const value =
      tags.name ||
      tags["name:en"] ||
      tags.official_name ||
      tags.loc_name ||
      tags.alt_name ||
      tags.ref ||
      "";
    return String(value).trim().replace(/\s+/g, " ");
  }

  function osmFlag(value) {
    const text = String(value || "").toLowerCase();
    return Boolean(text && text !== "no" && text !== "false" && text !== "0");
  }

  function osmLanduseClass(tags = {}) {
    if (tags.building) return "building";
    if (tags.natural === "water" || tags.waterway === "riverbank") return "water";
    if (
      tags.amenity === "grave_yard" ||
      tags.historic === "cemetery" ||
      tags.landuse === "cemetery"
    )
      return "cemetery";
    if (tags.natural === "wetland") return "wetland";
    if (tags.natural === "scrub" || tags.natural === "heath" || tags.natural === "shrubbery")
      return "scrub";
    if (
      tags.landuse === "allotments" ||
      tags.landuse === "orchard" ||
      tags.landuse === "farmland" ||
      tags.landuse === "farmyard" ||
      tags.landuse === "vineyard" ||
      tags.landuse === "plant_nursery" ||
      tags.landuse === "greenhouse_horticulture"
    ) {
      return "cultivated";
    }
    if (tags.natural === "wood" || tags.landuse === "forest" || tags.landcover === "trees")
      return "wood";
    if (
      tags.natural === "grassland" ||
      tags.landuse === "grass" ||
      tags.landuse === "meadow" ||
      tags.landcover === "grass" ||
      tags.landcover === "meadow" ||
      tags.landcover === "flowerbed"
    ) {
      return "grass";
    }
    if (
      tags.leisure === "park" ||
      tags.leisure === "garden" ||
      tags.leisure === "nature_reserve" ||
      tags.boundary === "protected_area" ||
      tags.boundary === "national_park" ||
      tags.landuse === "recreation_ground" ||
      tags.landuse === "village_green"
    ) {
      return "park";
    }
    return "other";
  }

  function questCellKey(ix, iy) {
    return `${Math.floor(Number(ix))},${Math.floor(Number(iy))}`;
  }

  function signedGridPolygonArea(points = []) {
    if (!Array.isArray(points) || points.length < 3) return 0;
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      area += a.ix * b.iy - b.ix * a.iy;
    }
    return area / 2;
  }

  function gridPointInRing(point, ring = []) {
    if (!point || !Array.isArray(ring) || ring.length < 3) return false;
    let inside = false;
    const x = Number(point.ix);
    const y = Number(point.iy);
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = Number(ring[i]?.ix);
      const yi = Number(ring[i]?.iy);
      const xj = Number(ring[j]?.ix);
      const yj = Number(ring[j]?.iy);
      if (![xi, yi, xj, yj].every(Number.isFinite)) continue;
      const crosses = yi > y !== yj > y;
      const denom = yj - yi;
      if (crosses && Math.abs(denom) > 1e-9 && x < ((xj - xi) * (y - yi)) / denom + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  function treeHabitatClass(tags = {}, includeGrass = false) {
    const cls = osmLanduseClass(tags);
    if (includeGrass && cls === "grass") return cls;
    if (["wood", "park", "cemetery", "scrub"].includes(cls)) return cls;
    if (tags.natural === "tree_row" || tags.landcover === "trees") return "wood";
    return "";
  }

  // Derive the anchor once for both the elevation request and scene assembly.
  function anchor(bounds, selected, centerCell, userCell) {
    const renderBounds = bounds;
    function inBounds(cellInfo) {
      return (
        cellInfo &&
        cellInfo.ix >= renderBounds.minIx &&
        cellInfo.ix <= renderBounds.maxIx &&
        cellInfo.iy >= renderBounds.minIy &&
        cellInfo.iy <= renderBounds.maxIy
      );
    }
    if (!selected) {
      if (inBounds(centerCell)) return centerCell;
      if (inBounds(userCell)) return userCell;
    }
    return { ix: (bounds.minIx + bounds.maxIx) / 2, iy: (bounds.minIy + bounds.maxIy) / 2 };
  }

  // Sample the existing elevation lattice once per frame. Complete missing
  // corners from immediate neighbors only, without requesting more DEM tiles.
  function elevationSampler(step, readMeters) {
    const samples = new Map();
    function sample(x, y) {
      let column = samples.get(x);
      if (!column) {
        column = new Map();
        samples.set(x, column);
      }
      if (!column.has(y)) column.set(y, readMeters(x * step, y * step));
      return column.get(y);
    }
    function corner(x, y) {
      const value = sample(x, y);
      if (Number.isFinite(value)) return value;
      const near = [sample(x - 1, y), sample(x + 1, y), sample(x, y - 1), sample(x, y + 1)].filter(
        Number.isFinite
      );
      return near.length ? near.reduce((sum, n) => sum + n, 0) / near.length : null;
    }
    const blocks = new Map();
    return (ix, iy, fallback) => {
      const gx = ix / step,
        gy = iy / step;
      const x = Math.floor(gx),
        y = Math.floor(gy);
      let column = blocks.get(x);
      if (!column) {
        column = new Map();
        blocks.set(x, column);
      }
      if (!column.has(y)) {
        column.set(y, [corner(x, y), corner(x + 1, y), corner(x, y + 1), corner(x + 1, y + 1)]);
      }
      const heights = column.get(y);
      const u = gx - x,
        v = gy - y;
      // Hot path for relief vertices. Missing corners are null, so the
      // local fallback can be blended directly without normalizing weights.
      if (Number.isFinite(fallback)) {
        const south = (heights[0] ?? fallback) * (1-u) + (heights[1] ?? fallback) * u;
        const north = (heights[2] ?? fallback) * (1-u) + (heights[3] ?? fallback) * u;
        return south * (1-v) + north * v;
      }
      let sum = 0,
        weight = 0;
      for (let i = 0; i < 4; i++) {
        if (!Number.isFinite(heights[i])) continue;
        const w = (i & 1 ? u : 1 - u) * (i & 2 ? v : 1 - v);
        weight += w;
        sum += w * heights[i];
      }
      return weight > 0 ? sum / weight : null;
    };
  }

  // Accept measured heights in metres or feet. A level count is a weaker
  // hint than a height. Leave malformed/missing values to the footprint estimate.
  function buildingHeight(tags = {}) {
    const raw = String(tags.height ?? "")
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*(m|ft|')?$/i);
    const meters = raw ? Number(raw[1]) * (raw[2] && raw[2].toLowerCase() !== "m" ? 0.3048 : 1) : 0;
    if (meters > 0 && meters < 1000) return meters;
    const levels = Number(tags["building:levels"]);
    return levels > 0 && levels < 250 ? levels * 3.1 : null;
  }

  function build(input) {
    const {
      renderBounds,
      featureRenderBounds,
      gridSizeM,
      cameraCell,
      featureTier,
      expanded,
      largeFrame,
      lightweightMotion,
      features: osmFeatures,
      layers,
      toGrid,
      inArea,
      detailRadius,
      linearRadius
    } = input;

    function distanceFromCamera(ix, iy) {
      return Math.hypot(ix - (cameraCell.ix + 0.5), iy - (cameraCell.iy + 0.5));
    }
    function isSlimCell(cell) {
      if (!expanded) return false;

      return distanceFromCamera(Number(cell?.ix) + 0.5, Number(cell?.iy) + 0.5) > detailRadius;
    }

    function isSlimPoint(ix, iy) {
      if (!expanded) return false;

      return distanceFromCamera(ix, iy) > linearRadius;
    }

    function cull3dDetailCell(cell) {
      return !largeFrame && isSlimCell(cell);
    }

    function cull3dDetailPoint(ix, iy) {
      return !largeFrame && isSlimPoint(ix, iy);
    }
    function questTargetCellsFor3d(target) {
      if (!target || target.mode === "anywhere") return [];
      const area = input.questBounds || renderBounds;

      const rawCells =
        target.mode === "target_set"
          ? Array.isArray(target.cells)
            ? target.cells
            : []
          : Number.isFinite(Number(target.ix)) && Number.isFinite(Number(target.iy))
            ? (() => {
                const radius = Math.max(
                  0,
                  Math.min(10, Math.round(Number(target.radiusCells) || 0))
                );
                const out = [];
                for (let iy = Number(target.iy) - radius; iy <= Number(target.iy) + radius; iy++) {
                  for (
                    let ix = Number(target.ix) - radius;
                    ix <= Number(target.ix) + radius;
                    ix++
                  ) {
                    out.push({ ix, iy });
                  }
                }
                return out;
              })()
            : [];

      const cells = [];
      const seen = new Set();
      for (const cell of rawCells) {
        const ix = Math.floor(Number(cell?.ix));
        const iy = Math.floor(Number(cell?.iy));
        if (!Number.isFinite(ix) || !Number.isFinite(iy)) continue;
        if (
          ix < area.minIx ||
          ix > area.maxIx ||
          iy < area.minIy ||
          iy > area.maxIy
        ) {
          continue;
        }

        const key = questCellKey(ix, iy);
        if (seen.has(key)) continue;
        seen.add(key);
        cells.push({
          ix,
          iy,
          key,
          distance: distanceFromCamera(ix + 0.5, iy + 0.5)
        });
      }

      return cells
        .sort((a, b) => a.distance - b.distance || a.key.localeCompare(b.key))
        .slice(0, HERE_3D_QUEST_TARGET_MAX_CELLS);
    }

    function contiguousQuestTargetRegions(cells = []) {
      const byKey = new Map(cells.map((cell) => [cell.key, cell]));
      const visited = new Set();
      const regions = [];
      const neighbors = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ];

      for (const start of cells) {
        if (visited.has(start.key)) continue;

        const queue = [start];
        const regionCells = [];
        visited.add(start.key);

        for (let i = 0; i < queue.length; i++) {
          const cell = queue[i];
          regionCells.push(cell);

          for (const [dx, dy] of neighbors) {
            const key = questCellKey(cell.ix + dx, cell.iy + dy);
            const next = byKey.get(key);
            if (!next || visited.has(key)) continue;
            visited.add(key);
            queue.push(next);
          }
        }

        let minIx = Infinity;
        let maxIx = -Infinity;
        let minIy = Infinity;
        let maxIy = -Infinity;
        let sumX = 0;
        let sumY = 0;
        const keySet = new Set();

        regionCells.forEach((cell) => {
          minIx = Math.min(minIx, cell.ix);
          maxIx = Math.max(maxIx, cell.ix);
          minIy = Math.min(minIy, cell.iy);
          maxIy = Math.max(maxIy, cell.iy);
          sumX += cell.ix + 0.5;
          sumY += cell.iy + 0.5;
          keySet.add(cell.key);
        });

        const cx = sumX / Math.max(1, regionCells.length);
        const cy = sumY / Math.max(1, regionCells.length);
        regions.push({
          cells: regionCells,
          keySet,
          minIx,
          maxIx,
          minIy,
          maxIy,
          cx,
          cy,
          distance: distanceFromCamera(cx, cy)
        });
      }

      return regions
        .sort((a, b) => b.cells.length - a.cells.length || a.distance - b.distance)
        .slice(0, HERE_3D_QUEST_TARGET_MAX_REGIONS);
    }

    function featureGridPoints(feature, maxPoints = 96) {
      const raw = Array.isArray(feature?.points) ? feature.points : [];
      if (!raw.length) return [];
      const stride = Math.max(1, Math.ceil(raw.length / maxPoints));
      return raw
        .filter((_, index) => index % stride === 0 || index === raw.length - 1)
        .map((point) => toGrid(point))
        .filter(Boolean);
    }
    function featureGridRing(feature) {
      const raw = Array.isArray(feature?.points) ? feature.points : [];
      const cached = hereFeatureRings.get(raw);
      if (cached?.gridSizeM === gridSizeM && cached.crs === input.crs) return cached;
      const ring = [];
      for (const point of raw) {
        const gridPoint = toGrid(point);
        if (!gridPoint) continue;
        const prev = ring[ring.length - 1];
        if (prev && Math.hypot(prev.ix - gridPoint.ix, prev.iy - gridPoint.iy) < 1e-5) {
          continue;
        }
        ring.push(gridPoint);
      }

      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first && last && Math.hypot(first.ix - last.ix, first.iy - last.iy) < 1e-5) {
        ring.pop();
      }
      const geometry = { gridSizeM, crs: input.crs, ring, bounds: gridBoundsForPoints(ring) };
      hereFeatureRings.set(raw, geometry);
      return geometry;
    }

    function buildingFootprintLift(points = [], areaCells = null) {
      const area = Math.abs(Number(areaCells ?? signedGridPolygonArea(points)));
      const bounds = gridBoundsForPoints(points);
      const bboxArea =
        bounds && Number.isFinite(bounds.minIx)
          ? Math.max(0, bounds.maxIx - bounds.minIx) * Math.max(0, bounds.maxIy - bounds.minIy)
          : 0;
      const effectiveAreaCells = Math.max(area, bboxArea * 0.28, 0.35);
      const footprintSideM = Math.sqrt(effectiveAreaCells) * gridSizeM;
      const heightM = clamp(4.4 + footprintSideM * 0.24, 4.8, 24);
      return clamp(heightM / gridSizeM, 0.78, 3.9);
    }

    function buildings() {
      if (!featureTier.showBuildings || !layers.buildings) return [];
      const maxPoints = largeFrame
        ? Math.round(HERE_3D_BUILDING_MAX_POINTS * 1.35)
        : HERE_3D_BUILDING_MAX_POINTS;
      const rows = [];

      for (const feature of Array.isArray(osmFeatures.buildings) ? osmFeatures.buildings : []) {
        if (!inArea(feature, true)) continue;
        const { ring: rawRing, bounds: rawBounds } = featureGridRing(feature);
        if (rawRing.length < 3) continue;
        if (!boundsOverlap(rawBounds, featureRenderBounds, 1.1)) continue;

        const center = centerForGridPoints(rawRing);
        if (!center || cull3dDetailPoint(center.ix, center.iy)) continue;

        const areaSigned = signedGridPolygonArea(rawRing);
        const areaCells = Math.abs(areaSigned);
        if (areaCells < 0.04) continue;

        const ring = downsampleRing(rawRing, maxPoints);
        if (ring.length < 3) continue;

        const heightM = buildingHeight(feature.tags);
        const lift = heightM
          ? clamp(0.38 + Math.log1p(heightM / gridSizeM) * 1.55, 0.5, 3.9)
          : buildingFootprintLift(rawRing, areaCells);
        rows.push({
          id: feature.id,
          name: osmFeatureName(feature.tags) || "OSM building",
          distance: distanceFromCamera(center.ix, center.iy),
          heightM,
          roofShape: feature.tags?.["roof:shape"],
          raisedPart: Number(feature.tags?.min_height) > 0 || feature.tags?.building === "part",
          seed: stableHash(feature.id ?? `${center.ix},${center.iy}`),
          ring,
          center,
          lift,
          winding: Math.sign(areaSigned) || 1
        });
      }
      // The renderer spends its budget on visible footprints in this order.
      // Tile iteration order can put an entire distant block ahead of the player.
      return rows.sort((a, b) => a.distance - b.distance);
    }

    const atlas = input.look !== "woodland" && input.look !== "diorama";
    const waterStyle = atlas && layers.water && input.waterStyle;
    function surfaces(features, limit, pointLimit, padding, water = false) {
      const rows = [];
      const area = waterStyle && water && input.groundBounds ? input.groundBounds : featureRenderBounds;
      for (const feature of features || []) {
        const landuse = osmLanduseClass(feature.tags);
        let points;
        if (waterStyle && feature.closed && (water || landuse === "wetland" || input.clipAtlasLand)) {
          // Clip before simplifying both sides of a shoreline. A distant corner
          // of a park can otherwise project above the horizon behind a lake.
          const { ring, bounds } = featureGridRing(feature);
          if (!boundsOverlap(bounds, area, padding)) continue;
          points = waterStyle.clip(ring, area, pointLimit);
          if (points.length < 3) continue;
        } else points = featureGridPoints(feature, pointLimit);
        if (
          points.length < 2 ||
          !boundsOverlap(gridBoundsForPoints(points), area, padding)
        )
          continue;
        const center = centerForGridPoints(points);
        rows.push({
          id: feature.id,
          closed: feature.closed,
          tags: feature.tags,
          points,
          landuse,
          ...(waterStyle && feature.waterTile ? { tile: gridBoundsForPoints(feature.waterTile.map(toGrid)) } : {}),
          distance: distanceFromCamera(center?.ix || 0, center?.iy || 0)
        });
      }
      return rows.sort((a, b) => a.distance - b.distance).slice(0, limit);
    }
    function lines(kind, features) {
      const rows = [];
      for (const feature of features || []) {
        const distanceOnly = !inArea(feature);
        if (distanceOnly && !input.inDistance?.(feature)) continue;
        const points = (feature.points || []).map(toGrid).filter(Boolean);
        if (points.length < 2) continue;
        const tags = feature.tags || {};
        rows.push({
          id: feature.id,
          sourceFeature: feature,
          distanceOnly,
          points,
          name: osmFeatureName(tags),
          cls: kind === "trail" ? "trail" : highwayClass(tags),
          isBridge: osmFlag(tags.bridge),
          isTunnel: osmFlag(tags.tunnel),
          crossing: osmFlag(tags.ford) || osmFlag(tags.crossing),
          clipped: feature.clipped_to_tile
        });
      }
      return rows;
    }

    function namedPlaces(kind, features) {
      const places = [];
      for (const feature of features || []) {
        const name = feature.tags && osmFeatureName(feature.tags);
        if (!name || !inArea(feature)) continue;
        const points = featureGridPoints(feature, kind === "place" ? 2 : 80);
        const candidateBounds = gridBoundsForPoints(points);
        if (!points.length || !boundsOverlap(candidateBounds, featureRenderBounds, 1.4)) continue;
        const center =
          kind === "place"
            ? points[0]
            : {
                ix:
                  (Math.max(candidateBounds.minIx, featureRenderBounds.minIx) +
                    Math.min(candidateBounds.maxIx, featureRenderBounds.maxIx)) /
                  2,
                iy:
                  (Math.max(candidateBounds.minIy, featureRenderBounds.minIy) +
                    Math.min(candidateBounds.maxIy, featureRenderBounds.maxIy)) /
                  2
              };
        if (!center || cull3dDetailPoint(center.ix, center.iy)) continue;
        places.push({ name, kind, center });
      }
      return places;
    }

    // Return repeatable candidate sequences. Each renderer can stop at its own
    // visible population limit without off-screen candidates using up that budget.
    const vegetation = atlas && input.vegetation;
    function treeGroups() {
      if (!featureTier.showTrees || !layers.parks) return [];
      const featureRows = [];

      for (const feature of Array.isArray(osmFeatures.parks) ? osmFeatures.parks : []) {
        const cls = treeHabitatClass(feature.tags, !!vegetation);
        if (!cls || !feature.closed) continue;

        const { ring: rawRing, bounds: rawBounds } = featureGridRing(feature);
        if (rawRing.length < 3) continue;
        if (!boundsOverlap(rawBounds, featureRenderBounds, 0.8)) continue;

        const areaCells = Math.abs(signedGridPolygonArea(rawRing));
        if (areaCells < 0.18) continue;

        const center = centerForGridPoints(rawRing);
        const featureKey =
          feature.id ||
          osmFeatureName(feature.tags) ||
          `${cls}:${Math.round(rawBounds.minIx)}:${Math.round(rawBounds.minIy)}`;
        const priority = cls === "wood" ? 24 : cls === "park" ? 17 : cls === "cemetery" ? 15 : 10;
        featureRows.push({
          key: featureKey,
          cls,
          ring: downsampleRing(rawRing, largeFrame ? 180 : 120),
          bounds: {
            minIx: Math.max(rawBounds.minIx, featureRenderBounds.minIx - 0.5),
            maxIx: Math.min(rawBounds.maxIx, featureRenderBounds.maxIx + 1.5),
            minIy: Math.max(rawBounds.minIy, featureRenderBounds.minIy - 0.5),
            maxIy: Math.min(rawBounds.maxIy, featureRenderBounds.maxIy + 1.5)
          },
          areaCells,
          score:
            priority + Math.min(18, Math.sqrt(areaCells)) - distanceFromCamera(center.ix, center.iy)
        });
      }

      const groups = featureRows
        .sort((a, b) => b.score - a.score)
        .slice(0, largeFrame ? 54 : 28);
      if (vegetation) return groups;
      return groups.map((row) => ({
        key: row.key,
        limit: clamp(Math.ceil(Math.sqrt(row.areaCells) * 0.9), 2, 26),
        candidates: () => treeCandidates(row)
      }));
    }
    function* treeCandidates(row) {
      const step =
        row.cls === "wood"
          ? expanded
            ? 3
            : 2
          : row.cls === "park" || row.cls === "cemetery"
            ? expanded
              ? 4
              : 3
            : expanded
              ? 5
              : 4;
      const startIx = Math.floor(row.bounds.minIx / step) * step + 0.5;
      const startIy = Math.floor(row.bounds.minIy / step) * step + 0.5;

      for (let iy = startIy; iy <= row.bounds.maxIy; iy += step) {
        for (let ix = startIx; ix <= row.bounds.maxIx; ix += step) {
          const seed = stableHash(`${row.key}:${Math.floor(ix)}:${Math.floor(iy)}`);
          const keepMod = row.cls === "wood" ? 2 : row.cls === "scrub" ? 4 : 3;
          if (seed % keepMod === 0) continue;

          const jitterRange = Math.min(0.76, step * 0.34);
          const jx = ((seed % 19) / 18 - 0.5) * jitterRange;
          const jy = ((stableHash(`y:${seed}`) % 19) / 18 - 0.5) * jitterRange;
          const x = ix + jx;
          const y = iy + jy;
          if (cull3dDetailPoint(x, y)) continue;
          if (!gridPointInRing({ ix: x, iy: y }, row.ring)) continue;

          const dupeKey = `${Math.floor(x * 2)},${Math.floor(y * 2)}`;
          yield { ix: x, iy: y, cls: row.cls, seed, key: dupeKey };
        }
      }
    }

    const priors = !lightweightMotion && featureTier.includeCellPriors;
    let maxCount = 1;
    const cells = input.cells.map((item) => {
      const { ix, iy, key, metrics } = item;
      // The extra heat ring should not multiply per-cell searches or plant
      // fallback trees over distant heat. Keep those within the original frame.
      const osm =
        priors &&
        ix >= renderBounds.minIx &&
        ix <= renderBounds.maxIx &&
        iy >= renderBounds.minIy &&
        iy <= renderBounds.maxIy &&
        !cull3dDetailCell(item)
          ? input.readPrior(ix, iy)
          : null;
      const land = osm?.landuseClass;
      const seed = land ? stableHash(key) : 0;
      const tree =
        featureTier.showTrees && layers.parks &&
        (["wood", "park", "cemetery", "scrub"].includes(land) || (vegetation && land === "grass")) &&
        seed % 3 !== 0
          ? { ix: ix + 0.5, iy: iy + 0.5, cls: land, seed, key: ix + "," + iy }
          : null;
      maxCount = Math.max(maxCount, Number(metrics?.count) || 0);
      return {
        ix,
        iy,
        key,
        metrics,
        heat: input.heat(item),
        selected: input.selected(item),
        fog: input.fog(key, ix, iy)?.state,
        osm,
        tree
      };
    });
    const world = {
      renderBounds,
      featureRenderBounds,
      groundBounds: input.groundBounds || featureRenderBounds,
      gridSizeM,
      latitude: input.latitude,
      cameraCell,
      centerCell: input.centerCell,
      player: input.player,
      sky: input.sky,
      look: input.look,
      elevation: input.elevation,
      cells,
      maxCount,
      patches: input.patches,
      niches: input.niches,
      questRegions: contiguousQuestTargetRegions(questTargetCellsFor3d(input.questTarget)),
      buildings: buildings(),
      trees: treeGroups(),
      roads: featureTier.showLinear && layers.roads ? lines("road", osmFeatures.roads) : [],
      trails:
        featureTier.showLinear && featureTier.showTrails && layers.trails
          ? lines("trail", osmFeatures.trails)
          : [],
      habitats: layers.parks
        ? surfaces(
            osmFeatures.parks,
            featureTier.maxHabitatFeatures,
            featureTier.maxHabitatPoints,
            1.5
          )
        : [],
      water: layers.water
        ? surfaces(osmFeatures.water, featureTier.maxWaterFeatures, featureTier.maxWaterPoints, 1.6, true)
        : [],
      places: featureTier.showPlaceLabels
        ? {
            place: namedPlaces("place", osmFeatures.places),
            water: namedPlaces("water", osmFeatures.water),
            habitat: namedPlaces("habitat", osmFeatures.parks)
          }
        : null,
      detail: {
        featureTier,
        expanded,
        largeFrame,
        lightweightMotion,
        barriers: layers.roads && featureTier.showBarriers,
        distanceFromCamera,
        isSlimCell,
        cull3dDetailPoint,
        cull3dDetailCell
      }
    };
    if (atlas && input.seasons)
      world.seasons = input.seasons.create(world.sky.month, world.latitude ?? world.sky.location?.lat);
    if (waterStyle) world.waterArt = waterStyle.prepare(world, input.latitude, input.ribbon, gridPointInRing);
    if (atlas && input.terrain) world.terrain = input.terrain.prepare(world, layers);
    if (atlas && input.atmosphere) world.atmosphere = input.atmosphere;
    if (vegetation && layers.parks && featureTier.showTrees) {
      world.vegetation = vegetation.prepare(world, input.latitude, input.roadRadius, gridPointInRing);
      world.trees = world.vegetation.groups;
    }
    return world;
  }
  const api = {
    build,
    elevationSampler,
    buildingHeight,
    anchor,
    gridBoundsForPoints,
    boundsOverlap,
    centerForGridPoints,
    downsampleRing,
    clamp,
    stableHash,
    questCellKey
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWorld = api;
})();
