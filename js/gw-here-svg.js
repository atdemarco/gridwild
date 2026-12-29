// Pure SVG backend. All positions, habitat and gameplay data come from the world.
// Screen projection, painter order, visibility budgets, and styling belong here.
/* global module, require */
(function () {
  const { clamp, stableHash, questCellKey } =
    typeof module !== "undefined" && module.exports
      ? require("./gw-here-world")
      : window.GridWildHereWorld;
  const character =
    typeof module !== "undefined" && module.exports
      ? require("./gw-here-character")
      : window.GridWildHereCharacter;
  const HERE_3D_PATCH_MAX_LABELS = 5;
  const labelLayout = typeof module !== "undefined" && module.exports
    ? require("./gw-here-labels") : window.GridWildHereLabels;
  const contacts = typeof module !== "undefined" && module.exports
    ? require("./gw-here-grounding") : window.GridWildHereGrounding;
  const streetscape = typeof module !== "undefined" && module.exports
    ? require("./gw-here-streetscape") : window.GridWildHereStreetscape;
  const ambientMotion = typeof module !== "undefined" && module.exports
    ? require("./gw-here-ambient") : window.GridWildHereAmbient;
  const wildlife = typeof module !== "undefined" && module.exports
    ? require("./gw-here-wildlife") : window.GridWildHereWildlife;
  const landscape =
    typeof module !== "undefined" && module.exports
      ? require("./gw-here-landscape")
      : window.GridWildHereLandscape;
  const HERE_3D_ROAD_MAX_LABELS = 8;
  const HERE_3D_PLACE_MAX_LABELS = 10;
  const HERE_3D_BUILDING_MAX_FEATURES = 96;
  const HERE_3D_BARRIER_MAX_EDGES = 160;
  const HERE_3D_GROUND_DETAIL_MAX_MARKS = 180;
  const HERE_3D_GROUND_MAX_QUADS = 1024;
  const HERE_3D_TREE_MAX_SPRITES = 104;

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function colorWithAlpha(color, alpha = 1) {
    const raw = String(color || "").trim();
    const a = Math.max(0, Math.min(1, Number(alpha) || 0));
    if (raw.startsWith("#") && (raw.length === 7 || raw.length === 4)) {
      const hex =
        raw.length === 4
          ? raw
              .slice(1)
              .split("")
              .map((ch) => ch + ch)
              .join("")
          : raw.slice(1);
      const value = parseInt(hex, 16);
      if (Number.isFinite(value)) {
        const r = (value >> 16) & 255;
        const g = (value >> 8) & 255;
        const b = value & 255;
        return `rgba(${r},${g},${b},${a})`;
      }
    }
    if (raw.startsWith("hsl(")) {
      return raw.replace("hsl(", "hsla(").replace(/\)$/, `,${a})`);
    }
    if (raw.startsWith("rgba(")) {
      const parts = raw
        .slice(5, -1)
        .split(",")
        .map((part) => part.trim());
      if (parts.length >= 3) return `rgba(${parts[0]},${parts[1]},${parts[2]},${a})`;
    }
    return raw.startsWith("rgb(") ? raw.replace("rgb(", "rgba(").replace(")", `,${a})`) : raw;
  }

  function isINatPatch(patch) {
    return (
      patch?.source === "inat_project" ||
      patch?.metadata?.imported_from === "inat_project" ||
      /iNaturalist/i.test(String(patch?.source_label || ""))
    );
  }

  function patch3dTheme(patch) {
    if (isINatPatch(patch)) {
      return {
        line: "#7ddfff",
        glow: "rgba(125,223,255,0.30)",
        fill: "rgba(125,223,255,0.18)",
        text: "#d8fbff"
      };
    }

    return {
      line: "#ffd85a",
      glow: "rgba(255,216,90,0.28)",
      fill: "rgba(255,216,90,0.17)",
      text: "#fff0b8"
    };
  }

  function clipSegmentToCellBounds(a, b, bounds, pad = 0.4) {
    const minX = bounds.minIx - pad;
    const maxX = bounds.maxIx + 1 + pad;
    const minY = bounds.minIy - pad;
    const maxY = bounds.maxIy + 1 + pad;
    const dx = b.ix - a.ix;
    const dy = b.iy - a.iy;
    let t0 = 0;
    let t1 = 1;

    function clip(p, q) {
      if (Math.abs(p) < 1e-9) return q >= 0;
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
      return true;
    }

    if (
      clip(-dx, a.ix - minX) &&
      clip(dx, maxX - a.ix) &&
      clip(-dy, a.iy - minY) &&
      clip(dy, maxY - a.iy)
    ) {
      return {
        a: { ix: a.ix + dx * t0, iy: a.iy + dy * t0 },
        b: { ix: a.ix + dx * t1, iy: a.iy + dy * t1 }
      };
    }

    return null;
  }

  function osmHabitatTheme(cls) {
    const themes = {
      wood: {
        fill: "rgba(42,115,70,0.20)",
        stroke: "rgba(126,205,125,0.26)",
        line: "rgba(140,217,132,0.34)"
      },
      park: {
        fill: "rgba(84,139,78,0.17)",
        stroke: "rgba(171,217,130,0.24)",
        line: "rgba(179,220,139,0.30)"
      },
      grass: {
        fill: "rgba(126,165,81,0.15)",
        stroke: "rgba(204,223,135,0.20)",
        line: "rgba(207,229,145,0.26)"
      },
      wetland: {
        fill: "rgba(59,133,125,0.18)",
        stroke: "rgba(123,222,199,0.26)",
        line: "rgba(142,231,207,0.32)"
      },
      scrub: {
        fill: "rgba(102,143,80,0.16)",
        stroke: "rgba(178,205,120,0.20)",
        line: "rgba(190,213,134,0.25)"
      },
      cultivated: {
        fill: "rgba(146,132,70,0.14)",
        stroke: "rgba(220,198,122,0.20)",
        line: "rgba(226,203,131,0.25)"
      },
      cemetery: {
        fill: "rgba(108,125,102,0.15)",
        stroke: "rgba(202,212,187,0.22)",
        line: "rgba(209,218,196,0.28)"
      }
    };
    return (
      themes[cls] || {
        fill: "rgba(108,132,96,0.10)",
        stroke: "rgba(198,216,174,0.14)",
        line: "rgba(198,216,174,0.18)"
      }
    );
  }

  function normalizeDeg(value) {
    return (((Number(value) || 0) % 360) + 360) % 360;
  }

  function signedAngleDeg(fromDeg, toDeg) {
    return ((normalizeDeg(toDeg) - normalizeDeg(fromDeg) + 540) % 360) - 180;
  }

  function hereSkyTheme(phase, sunAltitudeDeg) {
    const sunsetGlow = clamp((10 - Math.abs(sunAltitudeDeg)) / 12, 0, 1);
    const nightFactor = clamp((-sunAltitudeDeg - 4) / 12, 0, 1);
    const themes = {
      day: {
        top: "#5f9ec8",
        mid: "#8fb8ce",
        horizon: "#efd28a",
        ground: "rgba(149,196,184,0.10)",
        starOpacity: 0
      },
      dusk: {
        top: "#263a5a",
        mid: "#7c6b72",
        horizon: "#df8656",
        ground: "rgba(226,122,84,0.18)",
        starOpacity: 0.08
      },
      "deep-dusk": {
        top: "#111d34",
        mid: "#303653",
        horizon: "#9c5b5d",
        ground: "rgba(184,92,105,0.13)",
        starOpacity: 0.34
      },
      night: {
        top: "#050a17",
        mid: "#0d1630",
        horizon: "#1b2437",
        ground: "rgba(93,124,156,0.08)",
        starOpacity: 0.72
      }
    };

    return {
      ...(themes[phase] || themes.day),
      phase,
      sunsetGlow,
      nightFactor
    };
  }

  function hereSkyPoint(body, width, height, headingDeg) {
    const delta = signedAngleDeg(headingDeg, body.azimuthDeg);
    const horizonY = height * 0.48;
    const topY = Math.max(6, height * 0.045);
    const altitudeT = clamp((body.altitudeDeg + 8) / 88, 0, 1);

    return {
      x: clamp(width / 2 + (delta / 155) * width * 0.55, 8, width - 8),
      y: horizonY - Math.pow(altitudeT, 0.76) * (horizonY - topY),
      azimuthDeltaDeg: delta,
      domeOpacity: clamp((190 - Math.abs(delta)) / 75, 0.28, 1)
    };
  }

  function renderHereSkyStars(width, height, opacity, heading = 0) {
    const alpha = clamp(opacity, 0, 1);
    if (alpha <= 0.02) return "";

    const count = Math.round(18 + alpha * 30);
    const stars = [];
    for (let i = 0; i < count; i++) {
      const hx = Math.imul(i + 1, 0x9e3779b1) >>> 0;
      const hy = Math.imul(hx ^ (hx >>> 16), 0x85ebca6b) >>> 0;
      const hr = Math.imul(hy ^ (hy >>> 13), 0xc2b2ae35) >>> 0;
      const u = (hx % 1000) / 1000;
      const x = (heading ? (u - normalizeDeg(heading) / 120 + 3) % 1 : u) * width;
      const y = 5 + ((hy % 1000) / 1000) * height * 0.36;
      const r = 0.22 + ((hr % 100) / 100) * 0.55;
      stars.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="rgba(245,241,219,${(alpha * (0.38 + (hr % 40) / 120)).toFixed(3)})"></circle>`
      );
    }
    return `<g data-layer="sky-stars">${stars.join("")}</g>`;
  }

  function renderHereSky(width, height, headingDeg, state, art) {
    const theme = hereSkyTheme(state.phase, state.sun.altitudeDeg);
    if (state.phase === "day") [theme.top, theme.mid, theme.horizon] = art.sky;
    const sunPoint = hereSkyPoint(state.sun, width, height, headingDeg);
    const moonPoint = hereSkyPoint(state.moon, width, height, headingDeg);
    const sunVisible = state.sun.altitudeDeg > -12;
    const moonVisible = state.moon.altitudeDeg > -8;
    const sunOpacity = clamp((state.sun.altitudeDeg + 12) / 18, 0, 1) * sunPoint.domeOpacity;
    const moonOpacity =
      clamp((state.moon.altitudeDeg + 8) / 14, 0, 1) *
      (0.26 + theme.nightFactor * 0.58) *
      moonPoint.domeOpacity;
    const sunR = clamp(4.2 + sunOpacity * 2.6 + theme.sunsetGlow * 2.4, 4.2, 9.2);
    const moonR = clamp(3.2 + theme.nightFactor * 2.2, 3.2, 6.2);
    const glowX = sunPoint.x.toFixed(1);
    const glowY = clamp(sunPoint.y, height * 0.18, height * 0.5).toFixed(1);
    const moonLit = clamp(0.26 + state.moonPhase * 0.58, 0.26, 0.88);

    return {
      title: `${theme.phase} sky; sun ${state.sun.altitudeDeg.toFixed(1)} deg; moon ${state.moon.altitudeDeg.toFixed(1)} deg`,
      defs: `
          <linearGradient id="gwHereSkyGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="${theme.top}"></stop>
            <stop offset="0.29" stop-color="${theme.mid}"></stop>
            <stop offset="0.46" stop-color="${theme.horizon}"></stop>
            <stop offset="0.72" stop-color="${theme.mid}"></stop>
          </linearGradient>
          <radialGradient id="gwHereSunsetGlow" cx="${glowX}" cy="${glowY}" r="${(height * 0.46).toFixed(1)}" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="rgba(255,193,104,${(0.48 + theme.sunsetGlow * 0.34).toFixed(3)})"></stop>
            <stop offset="0.42" stop-color="rgba(224,103,82,${(0.2 + theme.sunsetGlow * 0.24).toFixed(3)})"></stop>
            <stop offset="1" stop-color="rgba(224,103,82,0)"></stop>
          </radialGradient>
        `,
      markup: `
        <rect x="0" y="0" width="${width}" height="${height}" fill="url(#gwHereSkyGradient)"></rect>
        <rect x="0" y="0" width="${width}" height="${height}" fill="rgba(6,8,8,${(theme.nightFactor * 0.2).toFixed(3)})"></rect>
        ${theme.sunsetGlow > 0.02 ? `<circle cx="${glowX}" cy="${glowY}" r="${(height * 0.46).toFixed(1)}" fill="url(#gwHereSunsetGlow)" opacity="${theme.sunsetGlow.toFixed(3)}"></circle>` : ""}
        ${renderHereSkyStars(width, height, theme.starOpacity)}
        ${sunVisible ? `<g data-layer="sun" aria-label="Sun"><circle cx="${sunPoint.x.toFixed(1)}" cy="${sunPoint.y.toFixed(1)}" r="${(sunR * 2.6).toFixed(1)}" fill="rgba(255,201,99,${(0.12 * sunOpacity).toFixed(3)})"></circle><circle cx="${sunPoint.x.toFixed(1)}" cy="${sunPoint.y.toFixed(1)}" r="${sunR.toFixed(1)}" fill="rgba(255,220,129,${(0.84 * sunOpacity).toFixed(3)})" stroke="rgba(255,248,220,${(0.46 * sunOpacity).toFixed(3)})" stroke-width="0.7"></circle></g>` : ""}
        ${moonVisible ? `<g data-layer="moon" aria-label="Moon" opacity="${moonOpacity.toFixed(3)}"><circle cx="${moonPoint.x.toFixed(1)}" cy="${moonPoint.y.toFixed(1)}" r="${moonR.toFixed(1)}" fill="rgba(232,236,218,${moonLit.toFixed(3)})" stroke="rgba(255,255,235,0.54)" stroke-width="0.55"></circle><circle cx="${(moonPoint.x + (state.moonPhase - 0.5) * moonR * 1.7).toFixed(1)}" cy="${moonPoint.y.toFixed(1)}" r="${(moonR * 0.92).toFixed(1)}" fill="${theme.top}" opacity="${(0.22 + (1 - state.moonPhase) * 0.26).toFixed(3)}"></circle></g>` : ""}
        ${art.clouds(width, height)}
      `
    };
  }

  // Both backends use the same lens, land cover, selection and fog rules.
  function terrainStyle(item, world) {
    const slim = world.detail.isSlimCell(item);
    const elevationModel = world.elevation;
    const count = Number(item.metrics?.count) || 0;
    const style = item.heat;
    const osm = item.osm;
    const source = style.fillColor || "rgba(239,230,211,0.14)";
    const paint = style.heatVisible && world.heatLight && Number.isFinite(style.fillOpacity)
      ? world.heatLight(source, style.fillOpacity) : null;
    const fill = paint?.fill ?? source;
    const alpha = paint?.alpha ?? Math.max(
      style.heatVisible ? 0.18 : 0.06,
      Math.min(0.92, Number(style.fillOpacity || 0.2))
    );
    const selected = item.selected;
    const fog = item.fog;
    const fogAlpha = typeof fog === "number" ? fog :
      fog && (fog === "unknown" || fog === "expired") ? 0.34 : fog === "surveyed" ? 0.12 : 0;
    const landTint = slim || paint
      ? ""
      : {
          building: "rgba(126,92,64,0.20)",
          wood: "rgba(71,139,83,0.24)",
          park: "rgba(88,157,84,0.18)",
          grass: "rgba(126,174,83,0.16)",
          water: "rgba(60,138,178,0.28)",
          wetland: "rgba(66,151,137,0.18)",
          scrub: "rgba(116,151,79,0.15)",
          cultivated: "rgba(158,139,71,0.13)",
          cemetery: "rgba(125,139,114,0.14)"
        }[osm?.landuseClass] || "";
    const elevationM =
      !slim && !paint && elevationModel.hasElevation
        ? elevationModel.metersAt(item.ix + 0.5, item.iy + 0.5)
        : null;
    const elevationDeltaM =
      Number.isFinite(elevationM) && Number.isFinite(elevationModel.baseM)
        ? elevationM - elevationModel.baseM
        : 0;
    const highlight = !slim && !paint && style.heatVisible && count > 0;
    return { fill, alpha, selected, fogAlpha, landTint, elevationDeltaM, count, highlight };
  }

  function cameraDistance(bounds, zoom) {
    const span = Math.max(bounds.maxIx - bounds.minIx, bounds.maxIy - bounds.minIy) + 1;
    return 5.8 + span * 0.04 + Math.max(0, 1 - zoom) * 1.35;
  }

  // Use one camera for terrain, overlays and on-demand hit testing.
  function projection(world, view) {
    const { w, h, headingDeg, pitchDeg, zoom, fovDeg } = view;
    const { renderBounds, cameraCell, detail: { largeFrame: largeFeatureFrame } } = world;
    const focus = view.walk?.focus || cameraCell;
    const headingRad = (headingDeg * Math.PI) / 180;
    const pitchRad = (pitchDeg * Math.PI) / 180;
    const fovRad = (fovDeg * Math.PI) / 180;
    const targetScreenY = h * (view.targetRatio ?? (largeFeatureFrame ? 0.62 : 0.66));
    const focal = ((w * 0.5) / Math.tan(fovRad / 2)) * zoom;
    // A survey can use the HUD camera with a smaller local planning mesh.
    const cameraDepth = cameraDistance(view.cameraBounds || renderBounds, zoom);

    const sinHeading = Math.sin(headingRad);
    const cosHeading = Math.cos(headingRad);
    const sinPitch = Math.sin(pitchRad);
    const cosPitch = Math.cos(pitchRad);

    function depthAt(forward, z) {
      return Math.max(1.15, cameraDepth + forward * cosPitch * 0.62 - z * sinPitch * 0.5);
    }
    function worldToCamera(ix, iy, z = 0) {
      const dx = ix - focus.ix;
      const dy = iy - focus.iy;
      const right = dx * cosHeading - dy * sinHeading;
      const forward = dx * sinHeading + dy * cosHeading;
      const lift = forward * sinPitch + z * cosPitch;
      return {
        right,
        forward,
        lift,
        depth: depthAt(forward, z)
      };
    }

    function project(ix, iy, z = 0) {
      const cam = worldToCamera(ix, iy, z);
      const scale = focal / cam.depth;
      return {
        x: w / 2 + cam.right * scale * 0.72,
        y: targetScreenY - cam.lift * scale * 0.34,
        scale,
        depth: cam.depth,
        forward: cam.forward
      };
    }

    // Conservative test of a world-space box. The farthest possible depth
    // gives the widest screen opening, including the near-plane clamp. Use
    // the whole height interval so a roof or uphill road can enter first.
    const absSin = Math.abs(sinHeading), absCos = Math.abs(cosHeading);
    function outside(box, pad) {
      const x = box.x - focus.ix, y = box.y - focus.iy;
      const forward = x * sinHeading + y * cosHeading;
      const extent = box.rx * absSin + box.ry * absCos;
      const far = forward + extent, near = forward - extent;
      const depth = depthAt(far, box.low);
      const side = Math.abs(x * cosHeading - y * sinHeading) - box.rx * absCos - box.ry * absSin;
      return side * focal * 0.72 > (w / 2 + pad) * depth ||
        (near * sinPitch + box.low * cosPitch) * focal * 0.34 > (targetScreenY + pad) * depth ||
        -(far * sinPitch + box.high * cosPitch) * focal * 0.34 > (h - targetScreenY + pad) * depth;
    }
    return { focus, headingRad, targetScreenY, focal, cameraDepth, sinHeading, cosHeading, sinPitch, cosPitch,
      worldToCamera, project, outside: view.pitchDeg >= 0 && view.pitchDeg <= 90 ? outside : null };
  }

  function buildingBox(points, heights, roof) {
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    let low = roof, high = roof;
    for (let i = 0; i < points.length; i++) {
      const { ix, iy } = points[i];
      left = Math.min(left, ix);
      right = Math.max(right, ix);
      bottom = Math.min(bottom, iy);
      top = Math.max(top, iy);
      low = Math.min(low, heights[i]);
      high = Math.max(high, heights[i]);
    }
    return { x: (left + right) / 2, y: (bottom + top) / 2,
      rx: (right - left) / 2, ry: (top - bottom) / 2, low, high };
  }

  // Like the GPU buffer, these small lists live only as long as the scene's
  // cells. Keep the original grid order for ties when sorting by camera depth.
  const foregroundByCells = new WeakMap();
  // Retained buildings and elevation are stable across camera-only frames.
  const buildingHeights = new WeakMap();
  function buildingLevels(building, elevation, reuse) {
    const cached = reuse && buildingHeights.get(building);
    if (cached && cached.zAt === elevation.zAt) return cached;
    const { ring, center, lift } = building;
    const { zAt } = elevation;
    let roof = zAt(center.ix, center.iy) + lift;
    const ground = ring.map(p => {
      const z = zAt(p.ix, p.iy);
      if (elevation.hasElevation) roof = Math.max(roof, z + 0.18);
      return z + 0.025;
    });
    const levels = { zAt, ground, roof };
    if (reuse) buildingHeights.set(building, levels);
    return levels;
  }
  function foregroundCells(cells) {
    let result = foregroundByCells.get(cells);
    if (!result) {
      result = { details: [], trees: [], selected: [] };
      for (const item of cells) {
        if (item.tree || item.osm) result.details.push(item);
        if (item.tree) result.trees.push(item);
        if (item.selected) result.selected.push(item);
      }
      foregroundByCells.set(cells, result);
    }
    return result;
  }

  // Wall lighting depends on the world-space edge and the sky, never on
  // camera yaw. Fill the visible sides lazily as they turn into view.
  const wallMaterials = new WeakMap();
  function buildingWalls(building, world, view) {
    if (!view.retainGeometry) return null;
    const cached = wallMaterials.get(building);
    if (cached && cached.sky === world.sky && cached.look === world.look &&
        cached.atmosphere === world.atmosphere && cached.classic === view.classicBuildings &&
        cached.streetscape === view.streetscape)
      return cached.colors;
    const colors = [];
    wallMaterials.set(building, { sky: world.sky, look: world.look, atmosphere: world.atmosphere,
      classic: view.classicBuildings, streetscape:view.streetscape, colors });
    return colors;
  }

  // Walls, eaves and roof facets share projected corners within this draw.
  // Keep screen coordinates on this frame's points only.
  function sharedCorners(points) {
    return points.map(p => p.xy ??= p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
  }

  function render(world, view, terrainLayer = null) {
    const { w, h, headingDeg } = view;
    const {
      renderBounds,
      featureRenderBounds,
      gridSizeM,
      centerCell,
      cameraCell,
      cells,
      maxCount,
      patches: patchRows,
      elevation: elevationModel
    } = world;
    const {
      featureTier,
      largeFrame: largeFeatureFrame,
      expanded,
      lightweightMotion,
      distanceFromCamera,
      isSlimCell,
      cull3dDetailPoint,
      cull3dDetailCell
    } = world.detail;
    const camera = projection(world, view);
    const cull = terrainLayer && view.cullOffscreen && camera.outside;
    const { focus, headingRad, targetScreenY, focal, cameraDepth, sinHeading, cosHeading, sinPitch, cosPitch, worldToCamera, project } = camera;
    const hit = (kind, index) => view.interactive && (!world.features?.preview || kind === "survey")
      ? ' data-pick="' + kind + ':' + index + '"' : "";
    // Existing marker, occlusion and quest tether calculations add half a cell.
    const point = view.walk?.point;
    const soften = world.layers?.soften;
    const muted = soften ? ' opacity="0.52"' : "";
    const edge = soften ? ' stroke-opacity="0.52"' : "";
    const userCell = point ? { ix: point.ix - 0.5, iy: point.iy - 0.5 } : world.player?.cell;
    const streetStyle = view.streetscape && streetscape;
    const art = landscape.create(world.look, world.sky, headingDeg, view.classicBuildings, world.vegetation, world.terrain, world.atmosphere, view, streetStyle?.materials);
    const street = streetStyle && art.facade ? streetStyle.frame(art, view, focus, lightweightMotion) : null;
    const shade = view.grounding && art.atlas && contacts?.create(art, camera, elevationModel);
    const blend = world.distance?.blend;
    const sky = world.atmosphere
      ? world.atmosphere.frame(world, view, camera, renderHereSkyStars, signedAngleDeg)
      : renderHereSky(w, h, headingDeg, world.sky, art);
    const ambient = view.ambient && ambientMotion?.frame(view, sky.horizon, wildlife);
    const skyMarkup = sky.markup + (ambient?.sky || "");
    const patchLabelLimit = largeFeatureFrame ? 8 : HERE_3D_PATCH_MAX_LABELS;
    const roadLabelLimit = largeFeatureFrame ? 12 : HERE_3D_ROAD_MAX_LABELS;
    const placeLabelLimit = largeFeatureFrame ? 16 : HERE_3D_PLACE_MAX_LABELS;
    const labels = labelLayout?.create(view, largeFeatureFrame, esc, clipSegmentToCellBounds);
    function inBounds(cellInfo) {
      return (
        cellInfo &&
        cellInfo.ix >= renderBounds.minIx &&
        cellInfo.ix <= renderBounds.maxIx &&
        cellInfo.iy >= renderBounds.minIy &&
        cellInfo.iy <= renderBounds.maxIy
      );
    }

    function terrainZAt(ix, iy, lift = 0) {
      return elevationModel.zAt(ix, iy) + lift;
    }

    function terrainCellPolygon(ix, iy, inset = 0.04, lift = 0) {
      const a = inset;
      const b = 1 - inset;
      return [
        project(ix + a, iy + a, terrainZAt(ix + a, iy + a, lift)),
        project(ix + b, iy + a, terrainZAt(ix + b, iy + a, lift)),
        project(ix + b, iy + b, terrainZAt(ix + b, iy + b, lift)),
        project(ix + a, iy + b, terrainZAt(ix + a, iy + b, lift))
      ];
    }

    function pointsAttr(points) {
      return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    }

    function isVisiblePoly(points) {
      return points.some((p) => p.x > -30 && p.x < w + 30 && p.y > -30 && p.y < h + 40);
    }

    function isVisibleLine(points) {
      return points.some((p) => p.x > -35 && p.x < w + 35 && p.y > -35 && p.y < h + 45);
    }

    function renderQuestRegionBoundary(region) {
      const segments = [];
      const edges = [
        {
          neighbor: (cell) => questCellKey(cell.ix, cell.iy - 1),
          a: (cell) => ({ ix: cell.ix, iy: cell.iy }),
          b: (cell) => ({ ix: cell.ix + 1, iy: cell.iy })
        },
        {
          neighbor: (cell) => questCellKey(cell.ix + 1, cell.iy),
          a: (cell) => ({ ix: cell.ix + 1, iy: cell.iy }),
          b: (cell) => ({ ix: cell.ix + 1, iy: cell.iy + 1 })
        },
        {
          neighbor: (cell) => questCellKey(cell.ix, cell.iy + 1),
          a: (cell) => ({ ix: cell.ix + 1, iy: cell.iy + 1 }),
          b: (cell) => ({ ix: cell.ix, iy: cell.iy + 1 })
        },
        {
          neighbor: (cell) => questCellKey(cell.ix - 1, cell.iy),
          a: (cell) => ({ ix: cell.ix, iy: cell.iy + 1 }),
          b: (cell) => ({ ix: cell.ix, iy: cell.iy })
        }
      ];

      for (const cell of region.cells) {
        for (const edge of edges) {
          if (region.keySet.has(edge.neighbor(cell))) continue;
          const a = edge.a(cell);
          const b = edge.b(cell);
          const pa = project(a.ix, a.iy, terrainZAt(a.ix, a.iy, 0.34));
          const pb = project(b.ix, b.iy, terrainZAt(b.ix, b.iy, 0.34));
          if (!isVisibleLine([pa, pb])) continue;
          segments.push({
            depth: (pa.forward + pb.forward) / 2,
            d: `M${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`
          });
        }
      }

      const paths = segments
        .sort((a, b) => a.depth - b.depth)
        .map((segment) => segment.d)
        .join(" ");
      if (!paths) return "";

      return `
        <path d="${paths}" fill="none" stroke="rgba(214,72,70,0.22)" stroke-width="6.4" stroke-linecap="round" stroke-linejoin="round"></path>
        <path d="${paths}" fill="none" stroke="rgba(236,106,94,0.42)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"></path>
        <path d="${paths}" fill="none" stroke="rgba(255,188,174,0.78)" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"></path>
      `;
    }

    function renderQuestTargetTether(region) {
      if (!region || !userCell) return "";

      const ux = Number(userCell.ix) + 0.5;
      const uy = Number(userCell.iy) + 0.5;
      const tx = Number(region.cx);
      const ty = Number(region.cy);
      if (![ux, uy, tx, ty].every(Number.isFinite)) return "";

      const distance = Math.hypot(tx - ux, ty - uy);
      if (distance < 0.65) return "";

      const steps = Math.max(4, Math.min(34, Math.ceil(distance * 0.72)));
      const points = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const ease = t * t * (3 - 2 * t);
        const ix = tx + (ux - tx) * ease;
        const iy = ty + (uy - ty) * ease;
        const lift = 0.44 + Math.sin(Math.PI * t) * 0.18;
        points.push(project(ix, iy, terrainZAt(ix, iy, lift)));
      }

      if (!isVisibleLine(points)) return "";
      const d = points
        .map(
          (point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`
        )
        .join(" ");
      const width = largeFeatureFrame ? 2.2 : 1.55;

      return `
        <g data-layer="quest-target-tether" aria-label="Quest line from target to avatar">
          <path d="${d}" fill="none" stroke="rgba(118,28,34,0.34)" stroke-width="${(width + 5.6).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"></path>
          <path d="${d}" fill="none" stroke="rgba(225,86,78,0.46)" stroke-width="${(width + 2.4).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"></path>
          <path d="${d}" fill="none" stroke="rgba(255,196,184,0.82)" stroke-width="${width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3.2 5.4">
            <animate attributeName="stroke-dashoffset" values="0;-17.2" dur="2.35s" repeatCount="indefinite"></animate>
          </path>
        </g>
      `;
    }

    function renderQuestTarget3d(regions) {
      const navigation = view.navigation;
      const target = navigation?.destination;
      if (!regions.length && !target) return "";
      const primary = target
        ? { cx: target.ix, cy: target.iy, cells: regions.find((region) =>
            region.keySet.has(questCellKey(Math.floor(target.ix), Math.floor(target.iy))))?.cells || [] }
        : regions[0];
      const tether = navigation ? "" : renderQuestTargetTether(primary);
      const groundMarkup = regions
        .map((region, regionIndex) => {
          const fillOpacity = regionIndex === 0 ? 0.18 : 0.12;
          const cellPolys = region.cells
            .map((cell) => {
              const poly = terrainCellPolygon(cell.ix, cell.iy, 0.01, 0.2);
              if (!isVisiblePoly(poly)) return "";
              return `<polygon points="${pointsAttr(poly)}" fill="rgba(218,76,72,${fillOpacity})"></polygon>`;
            })
            .join("");
          if (!cellPolys) return "";

          const boundary = renderQuestRegionBoundary(region);
          return `
            <g data-layer="quest-target-region" aria-label="Quest target region">
              <animate attributeName="opacity" values="0.70;1;0.76" dur="${(2.2 + regionIndex * 0.18).toFixed(2)}s" repeatCount="indefinite"></animate>
              ${cellPolys}
              ${boundary}
            </g>
          `;
        })
        .join("");

      const area = world.groundBounds;
      if (navigation && (!target || target.ix < area.minIx || target.ix > area.maxIx + 1 ||
          target.iy < area.minIy || target.iy > area.maxIy + 1)) return groundMarkup;
      const baseZ = terrainZAt(primary.cx, primary.cy, 0.34);
      const beamHeight = clamp(5.2 + Math.sqrt(primary.cells.length) * 0.55, 6.4, 14.5);
      const base = project(primary.cx, primary.cy, baseZ);
      const top = project(primary.cx, primary.cy, terrainZAt(primary.cx, primary.cy, beamHeight));
      const haloR = clamp(
        Math.sqrt(primary.cells.length) * 1.3 + 5,
        7,
        largeFeatureFrame ? 24 : 16
      );
      const label = navigation ? "Quest destination" :
        primary.cells.length === 1
          ? "1 target cell"
          : `${primary.cells.length} connected target cells`;

      const visible = isVisibleLine([base, top]);
      if (labels && visible) {
        labels.reserve(base.x, (base.y + top.y) / 2, haloR + 3, Math.abs(base.y - top.y) / 2 + 8);
      }
      const beacon = visible
        ? `
          <g data-layer="quest-target-beacon" aria-label="${esc(label)}">
            <path d="M${top.x.toFixed(1)} ${top.y.toFixed(1)} L${base.x.toFixed(1)} ${base.y.toFixed(1)}" stroke="url(#gwHereQuestBeam)" stroke-width="${(largeFeatureFrame ? 16 : 10).toFixed(1)}" stroke-linecap="round" opacity="0.86"></path>
            <path d="M${top.x.toFixed(1)} ${top.y.toFixed(1)} L${base.x.toFixed(1)} ${base.y.toFixed(1)}" stroke="rgba(255,190,176,0.72)" stroke-width="${(largeFeatureFrame ? 2.4 : 1.6).toFixed(1)}" stroke-linecap="round">
              <animate attributeName="opacity" values="0.36;1;0.48" dur="1.65s" repeatCount="indefinite"></animate>
            </path>
            <ellipse cx="${base.x.toFixed(1)}" cy="${base.y.toFixed(1)}" rx="${haloR.toFixed(1)}" ry="${Math.max(3.2, haloR * 0.34).toFixed(1)}" fill="rgba(214,72,70,0.13)" stroke="rgba(245,130,116,0.42)" stroke-width="1.1">
              <animate attributeName="rx" values="${(haloR * 0.78).toFixed(1)};${(haloR * 1.24).toFixed(1)};${(haloR * 0.86).toFixed(1)}" dur="1.9s" repeatCount="indefinite"></animate>
              <animate attributeName="opacity" values="0.55;1;0.62" dur="1.9s" repeatCount="indefinite"></animate>
            </ellipse>
            <circle cx="${base.x.toFixed(1)}" cy="${base.y.toFixed(1)}" r="${clamp(4 + Math.sqrt(primary.cells.length) * 0.42, 4.5, 9).toFixed(1)}" fill="rgba(224,86,78,0.72)" stroke="rgba(255,204,190,0.62)" stroke-width="1.15"></circle>
          </g>
        `
        : "";

      return `
        <g data-layer="quest-target-3d">
          ${groundMarkup}
          ${tether}
          ${beacon}
        </g>
      `;
    }

    // Painter order depends on horizontal distance along the camera heading
    // alone. Compute it once per cell, preserving row order for ties.
    // GPU terrain is already depth-tested. Only the optional OSM details
    // and fallback trees need painter ordering in that foreground.
    const foreground = terrainLayer && view.optimizeCamera ? foregroundCells(cells) : null;
    // During motion both ground details and barriers are suppressed. Only
    // fallback trees still consume the sorted foreground on WebGL.
    const paintCells = foreground
      ? (lightweightMotion ? foreground.trees : foreground.details)
      : terrainLayer ? cells.filter(item => item.osm || item.tree) : cells;
    const sorted = paintCells
      .map((item) => ({ item, forward: worldToCamera(item.ix + 0.5, item.iy + 0.5).forward }))
      .sort((a, b) => a.forward - b.forward)
      .map((row) => row.item);

    const roadLabelCandidates = [];

    function renderRaisedOsmLines() {
      if (!featureTier.showLinear) return "";

      const clip = cull && (p => (p.x < -8 ? 1 : p.x > w + 8 ? 2 : 0) |
        (p.y < -8 ? 4 : p.y > h + 8 ? 8 : 0));
      const geometry = terrainLayer && view.retainGeometry
        ? { project, bounds: featureRenderBounds, zAt: elevationModel.zAt, clip } : null;
      const surfaces = world.roadSurfaces?.(terrainPoint, muted, view.zoom, world.waterArt && world.water.length, sky.roads, geometry, street);
      const cache = surfaces?.cache;
      const groups = [
        { kind: "road", features: world.roads },
        { kind: "trail", features: world.trails }
      ];
      const segments = [];
      const maxFeatures = featureTier.maxLinearFeatures;
      const maxSegments = featureTier.maxLinearSegments;
      let drawnSegments = 0;
      let bends = world.terrain && surfaces && elevationModel.hasElevation ? (largeFeatureFrame ? 36 : 12) : 0;

      function linePointToken(point) {
        return `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
      }

      function lineDeflectionDegrees(a, b, c) {
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const bcx = c.x - b.x;
        const bcy = c.y - b.y;
        const abLen = Math.hypot(abx, aby);
        const bcLen = Math.hypot(bcx, bcy);
        if (abLen < 1e-6 || bcLen < 1e-6) return 0;
        const dot = clamp((abx * bcx + aby * bcy) / (abLen * bcLen), -1, 1);
        return (Math.acos(dot) * 180) / Math.PI;
      }

      function appendLinePart(parts, a, b) {
        const previous = parts[parts.length - 1];
        if (previous) {
          const gap = Math.hypot(previous.end.x - a.x, previous.end.y - a.y);
          const previousPoint = previous.points[previous.points.length - 2];
          const deflection = previousPoint
            ? lineDeflectionDegrees(previousPoint, previous.end, b)
            : 180;
          if (gap <= 1.25 || (gap <= 4 && deflection <= 15)) {
            if (deflection <= 15 && previous.points.length > 1) {
              previous.points[previous.points.length - 1] = b;
            } else {
              previous.points.push(b);
            }
            previous.end = b;
            return;
          }
        }
        parts.push({ points: [a, b], end: b });
      }

      function linePartPath(part) {
        if (!part?.points?.length) return "";
        return part.points
          .map((point, index) => `${index === 0 ? "M" : "L"}${linePointToken(point)}`)
          .join(" ");
      }

      for (const group of groups) {
        let usedFeatures = 0;
        for (const [index, feature] of group.features.entries()) {
          if (feature.distanceOnly) continue;
          if (usedFeatures >= maxFeatures) break;
          if (drawnSegments >= maxSegments) break;
          const { name: labelName, points, cls, isBridge, isTunnel } = feature;
          const lift = surfaces ? (isBridge ? 0.35 : 0.08) :
            cls === "trail" ? 0.33 : cls === "major" ? 0.52 : 0.43;
          const width =
            cls === "major" ? 2.7 : cls === "street" ? 2.1 : cls === "trail" ? 1.35 : 1.75;
          const pathHint = view.discovery?.highlightPath(feature.sourceFeature);
          const needsCenter = !cache || surfaces.needsCenter(feature, pathHint);
          const stroke = pathHint ? "#162925" :
            cls === "trail"
              ? "rgba(191,137,63,0.92)"
              : art.atlas
                ? "#715137"
                : "rgba(95,84,75,0.92)";
          const core = pathHint ? "#ffedaa" : cls === "trail" ? "rgba(255,231,163,0.72)" : "rgba(239,222,194,0.50)";
          const crossingGlow = isBridge || feature.crossing;
          const lineCap = feature.clipped ? "butt" : "round";
          const shadowCap = "butt";
          const groundParts = [];
          const raisedParts = [];
          let depthSum = 0;
          let depthCount = 0;
          let drewFeature = false;
          for (let i = 1; i < points.length; i++) {
            if (drawnSegments >= maxSegments) break;
            const clipped = cache ? cache.segment(points, i, clipSegmentToCellBounds)
              : clipSegmentToCellBounds(points[i - 1], points[i], featureRenderBounds);
            if (!clipped) continue;
            if (
              cull3dDetailPoint(
                (clipped.a.ix + clipped.b.ix) / 2,
                (clipped.a.iy + clipped.b.iy) / 2
              )
            )
              continue;

            const groundA = !surfaces && project(
              clipped.a.ix,
              clipped.a.iy,
              terrainZAt(clipped.a.ix, clipped.a.iy, 0.04)
            );
            const groundB = !surfaces && project(
              clipped.b.ix,
              clipped.b.iy,
              terrainZAt(clipped.b.ix, clipped.b.iy, 0.04)
            );
            const raisedA = project(
              clipped.a.ix,
              clipped.a.iy,
              cache ? clipped.a.z + lift : terrainZAt(clipped.a.ix, clipped.a.iy, lift)
            );
            const raisedB = project(
              clipped.b.ix,
              clipped.b.iy,
              cache ? clipped.b.z + lift : terrainZAt(clipped.b.ix, clipped.b.iy, lift)
            );
            if (surfaces) {
              // Long roads can cross the entire view with both endpoints off screen.
              if (Math.max(raisedA.x, raisedB.x) < -35 || Math.min(raisedA.x, raisedB.x) > w + 35 ||
                  Math.max(raisedA.y, raisedB.y) < -35 || Math.min(raisedA.y, raisedB.y) > h + 45) continue;
            } else if (!isVisibleLine([groundA, groundB, raisedA, raisedB])) continue;

            const screenLength = Math.hypot(raisedB.x - raisedA.x, raisedB.y - raisedA.y);

            if (
              featureTier.showRoadLabels &&
              labelName &&
              screenLength >= Math.max(24, Math.min(58, labelName.length * 2.4))
            ) {
              roadLabelCandidates.push({
                key: feature.id || `${group.kind}:${labelName}`,
                ref: hit(group.kind, index),
                name: labelName,
                cls,
                a: raisedA,
                b: raisedB,
                screenLength,
                distance: distanceFromCamera(
                  (clipped.a.ix + clipped.b.ix) / 2,
                  (clipped.a.iy + clipped.b.iy) / 2
                )
              });
            }

            const bend = bends && !isBridge && !isTunnel && screenLength > 20 &&
              world.terrain.bend(clipped, raisedA, raisedB, terrainPoint, lift, surfaces.refine ? bends : 1);
            if (bend) {
              let a = clipped.a;
              const samples = needsCenter && [raisedA];
              for (const sample of [bend.first, bend, bend.last]) {
                if (!sample) continue;
                bends--;
                groundParts.push({a, b:sample.mid});
                if (samples) samples.push(sample.p);
                a = sample.mid;
              }
              groundParts.push({a, b:clipped.b});
              if (samples) {
                samples.push(raisedB);
                raisedParts.push({ points: samples, end: raisedB });
              }
            } else {
              if (surfaces) groundParts.push(clipped);
              else appendLinePart(groundParts, groundA, groundB);
              if (needsCenter) appendLinePart(raisedParts, raisedA, raisedB);
            }
            depthSum += (raisedA.forward + raisedB.forward) / 2;
            depthCount += 1;
            drawnSegments += 1;
            drewFeature = true;
          }

          if (drewFeature && (!needsCenter || raisedParts.length)) {
            const dRaised = raisedParts.map(linePartPath).filter(Boolean).join(" ");
            if (surfaces) {
              surfaces.add(feature, hit(group.kind, index), groundParts, dRaised, lift, pathHint);
              usedFeatures++;
              continue;
            }
            const dGround = groundParts.map(linePartPath).filter(Boolean).join(" ");
            const shadowJoin = "bevel";
            const lineJoin = "round";
            segments.push({
              depth: depthSum / Math.max(1, depthCount),
              markup: `
                <g data-layer="osm-${cls}"${hit(group.kind, index)}${pathHint ? ' data-path-hint=""' : muted}>
                  <path d="${dGround}" fill="none" stroke="rgba(0,0,0,0.26)" stroke-width="${(width + 2.2).toFixed(1)}" stroke-linecap="${shadowCap}" stroke-linejoin="${shadowJoin}"></path>
                  ${isTunnel ? `<path d="${dRaised}" fill="none" stroke="rgba(8,10,10,0.60)" stroke-width="${(width + 4.4).toFixed(1)}" stroke-linecap="${shadowCap}" stroke-linejoin="${shadowJoin}" stroke-dasharray="2.4 2.2"></path>` : ""}
                  <path d="${dRaised}" fill="none" stroke="rgba(255,231,163,0.18)" stroke-width="${(width + 3.1).toFixed(1)}" stroke-linecap="${shadowCap}" stroke-linejoin="${shadowJoin}"></path>
                  ${isBridge ? `<path d="${dRaised}" fill="none" stroke="rgba(244,224,181,0.44)" stroke-width="${(width + 4).toFixed(1)}" stroke-linecap="${shadowCap}" stroke-linejoin="${shadowJoin}"></path>` : ""}
                  <path d="${dRaised}" fill="none" stroke="${stroke}" stroke-width="${width.toFixed(1)}" stroke-linecap="${lineCap}" stroke-linejoin="${lineJoin}"></path>
                  <path d="${dRaised}" fill="none" stroke="${core}" stroke-width="${Math.max(0.5, width * 0.34).toFixed(1)}" stroke-linecap="${lineCap}" stroke-linejoin="${lineJoin}"></path>
                  ${crossingGlow ? `<path d="${dRaised}" fill="none" stroke="rgba(255,245,205,0.48)" stroke-width="0.8" stroke-linecap="${lineCap}" stroke-linejoin="${lineJoin}" stroke-dasharray="1.2 2"></path>` : ""}
                </g>
              `
            });
            usedFeatures++;
          }
          if (drawnSegments >= maxSegments) break;
        }
        if (drawnSegments >= maxSegments) break;
      }

      if (surfaces) return surfaces.render();
      return segments
        .sort((a, b) => a.depth - b.depth)
        .map((segment) => segment.markup)
        .join("");
    }

    function terrainPoint(point, lift = 0.05) {
      return project(point.ix, point.iy, terrainZAt(point.ix, point.iy, lift));
    }

    function terrainPolylineSegments(points, options = {}) {
      const lift = Number(options.lift ?? 0.08);
      const pad = Number(options.pad ?? 0.8);
      const closed = options.closed === true;
      const clipBounds = options.bounds || renderBounds;
      const segments = [];
      const count = closed ? points.length : points.length - 1;

      for (let i = 0; i < count; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        if (Math.hypot(a.ix - b.ix, a.iy - b.iy) < 1e-6) continue;
        const clipped = clipSegmentToCellBounds(a, b, clipBounds, pad);
        if (!clipped) continue;
        if (cull3dDetailPoint((clipped.a.ix + clipped.b.ix) / 2, (clipped.a.iy + clipped.b.iy) / 2))
          continue;

        const pa = terrainPoint(clipped.a, lift);
        const pb = terrainPoint(clipped.b, lift);
        if (!isVisibleLine([pa, pb])) continue;
        segments.push({
          a: pa,
          b: pb,
          depth: (pa.forward + pb.forward) / 2,
          d: `M${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`
        });
      }

      return segments;
    }

    function featurePolygonPoints(points, lift = 0.05) {
      return points.map((point) => terrainPoint(point, lift));
    }

    function renderGroundSurface() {
      // Cover the buffered roads and buildings without extending heat beyond the data.
      const area = world.groundBounds;
      const maxDim = Math.max(area.maxIx - area.minIx, area.maxIy - area.minIy) + 1;
      const step = Math.max(2, Math.ceil(maxDim / 28));
      const pad = step;
      const startIx = Math.floor((area.minIx - pad) / step) * step;
      const endIx = Math.ceil((area.maxIx + 1 + pad) / step) * step;
      const startIy = Math.floor((area.minIy - pad) / step) * step;
      const endIy = Math.ceil((area.maxIy + 1 + pad) / step) * step;
      const rows = [];

      for (let iy = startIy; iy < endIy; iy += step) {
        for (let ix = startIx; ix < endIx; ix += step) {
          if (rows.length >= HERE_3D_GROUND_MAX_QUADS) break;
          const cx = ix + step / 2;
          const cy = iy + step / 2;
          const lift = -0.16;
          const a = terrainZAt(ix, iy, lift),
            b = terrainZAt(ix + step, iy, lift);
          const c = terrainZAt(ix, iy + step, lift),
            d = terrainZAt(ix + step, iy + step, lift);
          const poly = [
            project(ix, iy, a),
            project(ix + step, iy, b),
            project(ix + step, iy + step, d),
            project(ix, iy + step, c)
          ];
          if (!isVisiblePoly(poly)) continue;
          const distance = distanceFromCamera(cx, cy);
          const near = clamp(1 - distance / Math.max(12, maxDim * 0.62), 0, 1);
          const { rgb, alpha } = art.ground(ix, iy, step, a, b, c, d, near);
          const tint = sky.aerial ? sky.aerial.ground(rgb, Math.hypot(cx-focus.ix,cy-focus.iy)) : rgb;
          const fill = "rgba(" + tint.join(",") + "," + alpha.toFixed(3) + ")";
          const strokeAlpha = 0.08;

          rows.push({
            depth: worldToCamera(cx, cy, terrainZAt(cx, cy, lift)).forward,
            markup: `<polygon points="${pointsAttr(poly)}" fill="${fill}" stroke="rgba(237,220,170,${strokeAlpha})" stroke-width="0.32" stroke-linejoin="round"></polygon>`
          });
        }
        if (rows.length >= HERE_3D_GROUND_MAX_QUADS) break;
      }

      if (!rows.length) return "";
      return `
        <g data-layer="ground-surface">
          ${rows
            .sort((a, b) => a.depth - b.depth)
            .map((row) => row.markup)
            .join("")}
        </g>
      `;
    }

    // Keep the avatar's silhouette and the next few steps readable. This is
    // a screen-space overlap test, not a change to any map geometry.
    const feet = inBounds(userCell)
      ? project(
          userCell.ix + 0.5,
          userCell.iy + 0.5,
          terrainZAt(userCell.ix + 0.5, userCell.iy + 0.5)
        )
      : null;
    const clearance = largeFeatureFrame ? 42 : 23;
    const avatarHeight = clearance * (character?.zoomScale(view.zoom) ?? 1);
    const sight = feet && view.obstructions?.create(view,
      {ix:userCell.ix + 0.5, iy:userCell.iy + 0.5}, feet, avatarHeight, project, terrainZAt);
    function obstructs(left, top, right, bottom, forward) {
      return (
        feet &&
        forward <= feet.forward + 0.3 &&
        left < feet.x + clearance * 0.44 &&
        right > feet.x - clearance * 0.44 &&
        top < feet.y + 3 &&
        bottom > feet.y - clearance
      );
    }

    // Map decorative rectangles onto a wall, interpolating between its four
    // projected corners. Keep window positions fixed when the camera moves.
    function renderFacade(building, side, a, b, c, d, height, budget) {
      const width = Math.min(Math.abs(b.x - a.x), Math.abs(c.x - d.x));
      if (width < 10 || height < 6 || budget.left <= 0 ||
          Math.max(a.x, b.x, c.x, d.x) < 0 || Math.min(a.x, b.x, c.x, d.x) > w ||
          Math.max(c.y, d.y) < 0 || Math.min(a.y, b.y) > h) return "";
      const { ring, seed, heightM, lift } = building;
      const p = ring[side], q = ring[(side + 1) % ring.length];
      const span = Math.hypot(q.ix - p.ix, q.iy - p.iy) * gridSizeM;
      // Fix rows and columns in map space so a pinch doesn't add storeys.
      const rows = clamp(Math.round((heightM || lift * gridSizeM) / 3.5), 1, 3);
      const cols = clamp(Math.round(span / 5), 1, 7);
      const visibility = clamp(Math.min(width / cols - 3, height / rows - 3.5) / 3, 0, 1)
        * clamp((view.zoom - 0.55) / 0.3, 0, 1);
      if (!visibility || rows * cols > budget.left) return "";
      budget.left -= rows * cols;
      function uv(u, v) {
        const x = a.x + u * (b.x - a.x), y = a.y + u * (b.y - a.y);
        return (x + v * (d.x + u * (c.x - d.x) - x)).toFixed(1) + " " +
          (y + v * (d.y + u * (c.y - d.y) - y)).toFixed(1);
      }
      function rect(l, r, t, bottom) {
        return "M" + uv(l,t) + "L" + uv(r,t) + "L" + uv(r,bottom) + "L" + uv(l,bottom) + "Z";
      }
      const palette = art.facade;
      const inset = 0.08;
      const spacing = (1 - 2 * inset) / cols;
      const half = Math.min(spacing * 0.19, 0.98 / span);
      const showSills = !lightweightMotion && height / rows > 6 && width / cols > 6;
      const bay = street?.bay(building, cols, rows, width, height, visibility, uv, rect);
      let panes = "", warm = "", sills = "";
      for (let row = 0; row < rows; row++) {
        const top = 0.1 + (row + 0.18) * 0.82 / rows;
        const bottom = top + 0.43 / rows;
        for (let col = 0; col < cols; col++) {
          if (row === rows-1 && col === bay?.col) continue;
          const x = inset + (col + 0.5) * spacing;
          const pane = rect(x - half, x + half, top, bottom);
          if (art.daylight < 0.45 && (seed + side + col * 3 + row * 2) % 5 === 0)
            warm += pane;
          else panes += pane;
          if (showSills)
            sills += "M" + uv(x - half * 1.2, bottom) + "L" + uv(x + half * 1.2, bottom);
          if (street && showSills && height / rows > 8 && width * half > 1.6)
            sills += "M" + uv(x - half, top) + "L" + uv(x + half, top);
          if (showSills && height / rows > 12 && width * half > 3)
            sills += "M" + uv(x, top) + "L" + uv(x, bottom);
        }
      }
      // Batch the entire wall by material, independent of its window count.
      const glass = (path, color) => path
        ? `<path data-facade="" d="${path}" fill="${color}" opacity="${(visibility * 0.57).toFixed(2)}"/>` : "";
      const windows = glass(panes, palette.glass) + glass(warm, palette.glow) + (bay?.svg || "");
      if (lightweightMotion) return windows;
      const trim = Math.min(0.08, 1.5 / height);
      return windows +
        `<path d="${rect(0,1,0,trim)}${rect(0,1,1-trim,1)}" fill="${palette.outline}" opacity="${(visibility * 0.34).toFixed(2)}"/>
        <path d="M${uv(0,trim)}L${uv(1,trim)}${sills}" fill="none" stroke="${palette.stone}" stroke-width=".65" opacity="${(visibility * 0.66).toFixed(2)}"/>`;
    }

    function renderBuildingExtrusions() {
      const corners = view.retainGeometry ? sharedCorners : pointsAttr;
      const maxRendered = Math.round(
        HERE_3D_BUILDING_MAX_FEATURES * (largeFeatureFrame ? 1.35 : 1) * featureTier.buildingScale
      );
      const rows = [];
      // Keep every building and its hit target. Only trim decorative roof
      // facets and windows during sustained slow motion frames.
      const detailedFrame = largeFeatureFrame && !view.reduceDecoration;
      let detailBudget = detailedFrame ? 36 : 12;
      let used = 0;
      const paneBudget = { left: detailedFrame ? 180 : 54 };
      const palette = art.facade;
      for (const [index, building] of world.buildings.entries()) {
        const { ring, center, lift, winding, name, seed, roofShape } = building;
        if (used >= maxRendered) break;
        const levels = buildingLevels(building, elevationModel, view.reuseBuildingHeights);
        const { ground, roof: roofZ } = levels;
        // Match the original padded visibility test before spending a detail
        // slot. Anything intersecting the margin still gets the exact test.
        if (cull && cull(levels.box ??= buildingBox(ring, ground, roofZ), 41)) continue;
        const base = ring.map((p, i) => project(p.ix, p.iy, ground[i]));
        const roof = ring.map((p) => project(p.ix, p.iy, roofZ));
        if (!isVisiblePoly(base) && !isVisiblePoly(roof)) continue;
        const slot = used++;
        let closest = Infinity,
          left = Infinity,
          right = -Infinity,
          top = Infinity,
          bottom = -Infinity;
        for (const p of base.concat(roof)) {
          closest = Math.min(closest, p.forward);
          left = Math.min(left, p.x);
          right = Math.max(right, p.x);
          top = Math.min(top, p.y);
          bottom = Math.max(bottom, p.y);
        }
        const depth = worldToCamera(center.ix, center.iy).forward;
        const fade = !sight && obstructs(left, top, right, bottom, closest);
        const obstruction = sight ? sight.building(left, top, right, bottom, closest, base, roof) : 0;
        const detailed = right - left > 10 && bottom - top > 6 && detailBudget > 0 && !fade;
        if (detailed) detailBudget--;
        const strength = (blend?.detail(center.ix, center.iy, slot, maxRendered) ?? 1) *
          (1 - 0.84 * obstruction);
        const opacity = fade ? 0.24 : sky.opacity?.(depth) ?? 0.96;
        // Casts can enter the view even when every wall is outside.
        if (shade && !fade && right - left > 4) shade.building(building, base, opacity * strength);
        if (cull && lightweightMotion && !detailed &&
            (right < -5 || left > w + 5 || bottom < -5 || top > h + 5)) continue;
        const colors = buildingWalls(building, world, view);
        const walls = [];
        let wallBases = "";
        for (let i = 0; i < ring.length; i++) {
          const j = (i + 1) % ring.length;
          const a = roof[i],
            b = roof[j],
            c = base[j],
            d = base[i];
          const dx = b.x - a.x,
            dy = b.y - a.y;
          // Reject rear-facing walls before allocating any paths.
          if (winding * (dx * (d.y - a.y) - dy * (d.x - a.x)) <= 0.01) continue;
          const fill = colors?.[i] ?? art.wall(seed, ring[j].ix - ring[i].ix, ring[j].iy - ring[i].iy, winding);
          if (colors) colors[i] = fill;
          const width = Math.hypot(dx, dy);
          const height = Math.min(d.y - a.y, c.y - b.y);
          if (shade && detailed) wallBases += shade.wall(a,b,c,d,height);
          let windows = "";
          if (palette) {
            if (detailed && view.zoom > 0.55)
              windows = renderFacade(building, i, a, b, c, d, height, paneBudget);
          } else if (detailed && width > 8 && height > 4 && !lightweightMotion) {
            const floors = Math.min(3, Math.max(1, Math.floor(height / 6)));
            const color = art.daylight < 0.4 && (seed + i) % 3 ? "#ffcf78" : art.ink;
            const path = [];
            for (let k = 0; k < floors; k++) {
              const t = ((k + 0.54) / floors) * 0.82;
              const x = a.x + (d.x - a.x) * t,
                y = a.y + (d.y - a.y) * t;
              const ux = b.x + (c.x - b.x) * t - x,
                uy = b.y + (c.y - b.y) * t - y;
              path.push(
                "M" +
                  (x + 0.13 * ux).toFixed(1) +
                  " " +
                  (y + 0.13 * uy).toFixed(1) +
                  "l" +
                  (0.74 * ux).toFixed(1) +
                  " " +
                  (0.74 * uy).toFixed(1)
              );
            }
            windows = `<path d="${path.join("")}" fill="none" stroke="${color}" stroke-dasharray="1.45 2.3" stroke-width="${Math.min(2, (height / floors) * 0.29).toFixed(1)}" opacity=".73"/>`;
          }
          walls.push({
            depth: (a.forward + b.forward) * 0.5,
            markup: `<polygon points="${corners([a, b, c, d])}" fill="${fill}" stroke="${palette?.outline || art.ink}" stroke-width="${palette ? 0.35 : art.atlas ? 0.52 : 0.23}"/>${windows}`
          });
        }
        const roofFill = art.roof(seed);
        let facets = "";
        let ridge;
        // A peaked roof only fits a simple convex footprint. Complex rings
        // retain the actual outline without connecting across courtyards.
        if (
          detailed &&
          ring.length === 4 &&
          roofShape !== "flat" &&
          ring.every((p, i) => {
            const q = ring[(i + 1) % 4],
              r = ring[(i + 2) % 4];
            return (
              ((q.ix - p.ix) * (r.iy - q.iy) - (q.iy - p.iy) * (r.ix - q.ix)) * winding > 0.001
            );
          })
        ) {
          const crestZ = roofZ + Math.min(0.42, lift * 0.35);
          ridge = street?.ridge(building, project, crestZ);
          const peak = ridge ? null : project(center.ix, center.iy, crestZ);
          for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4,
              p = ring[i],
              q = ring[j];
            const dx = q.ix - p.ix,
              dy = q.iy - p.iy;
            const lit = (winding * (dy * art.lx - dx * art.ly)) / Math.hypot(dx, dy);
            const strength = palette ? 0.04 + Math.abs(lit) * 0.14 : 0.07 + Math.abs(lit) * 0.25;
            const face = ridge && ridge[i] !== ridge[j]
              ? [roof[i], roof[j], ridge[j], ridge[i]] : [roof[i], roof[j], ridge?.[i] || peak];
            facets += `<polygon points="${corners(face)}" fill="${lit > 0 ? palette?.stone || "#ffe3a5" : "#25182b"}" opacity="${strength.toFixed(2)}"/>`;
          }
        }
        if (street && detailed) facets += street.eaves(building, roof, ridge, right-left, bottom-top);
        let shadow = "";
        if (!shade && !fade && !lightweightMotion && right - left > 4) {
          const reach = Math.min(1.8, lift * art.shadowLength);
          const cast = ring.map((p) =>
            project(p.ix - art.lx * reach, p.iy - art.ly * reach, terrainZAt(p.ix, p.iy, 0.02))
          );
          const alpha = palette ? ".14" : ".22";
          shadow = `<polygon points="${pointsAttr(cast)}" fill="#192434" opacity="${strength === 1 ? alpha : (alpha * strength).toFixed(2)}"/>`;
        }
        rows.push({
          depth,
          shadow,
          markup: `<g data-layer="buildings"${hit("building", index)} aria-label="${esc(name)}" opacity="${strength === 1 ? opacity : (opacity * strength).toFixed(2)}">
          ${walls
            .sort((a, b) => b.depth - a.depth)
            .map((row) => row.markup)
            .join("")}
          ${wallBases ? `<path data-wall-shade="" d="${wallBases}" fill="#19142b" opacity=".13"/>` : ""}<polygon points="${corners(roof)}" fill="${roofFill}" stroke="${palette?.outline || (art.atlas ? art.ink : "#f7dfb4")}" stroke-width="${palette ? 0.45 : art.atlas ? 0.6 : 0.36}"/>${facets}</g>`
        });
      }
      rows.sort((a, b) => b.depth - a.depth);
      return rows.map((row) => row.shadow).join("") + rows.map((row) => row.markup).join("");
    }

    function renderHabitatPolygons() {
      return world.habitats
        .map((feature) => {
          const { points } = feature;
          const theme = osmHabitatTheme(feature.landuse);
          const surface = world.terrain?.cover(feature.landuse, art.color);
          if (world.waterArt && feature.closed && feature.landuse === "wetland") return "";
          const isTreeRow = feature.tags?.natural === "tree_row";
          if (feature.closed && points.length >= 3) {
            const poly = featurePolygonPoints(points, 0.035);
            if (!isVisiblePoly(poly)) return "";
            return `
              <g data-layer="osm-habitat"${edge}>
                <polygon points="${pointsAttr(poly)}" fill="${surface || theme.fill}" stroke="${theme.stroke}" stroke-width="0.55" stroke-linejoin="round"></polygon>
              </g>
            `;
          }

          const lines = terrainPolylineSegments(points, {
            lift: isTreeRow ? 0.18 : 0.1,
            pad: 1.2,
            bounds: featureRenderBounds
          });
          if (!lines.length) return "";
          return `
            <g data-layer="osm-habitat-line"${muted}>
              ${lines
                .map(
                  (segment) =>
                    `<path d="${segment.d}" fill="none" stroke="${theme.line}" stroke-width="${isTreeRow ? "1.35" : "0.85"}" stroke-linecap="round" stroke-dasharray="${isTreeRow ? "1.2 2.1" : "2.5 2.2"}"></path>`
                )
                .join("")}
            </g>
          `;
        })
        .join("");
    }

    function waterStrokeWidth(tags = {}) {
      if (tags.waterway === "river" || tags.waterway === "canal") return 2.25;
      if (tags.waterway === "ditch" || tags.waterway === "drain") return 0.95;
      if (tags.waterway === "stream") return 1.35;
      return 1.65;
    }

    function renderWaterFeatures() {
      if (world.waterArt) return world.waterArt(terrainPoint, art, view, edge, clipSegmentToCellBounds,
        sky.reflection, lightweightMotion, ambient?.water);
      return world.water
        .map((feature) => {
          const { points } = feature;
          const width = waterStrokeWidth(feature.tags);
          const closed = feature.closed && points.length >= 3;
          const fill = closed
            ? (() => {
                const poly = featurePolygonPoints(points, 0.025);
                if (!isVisiblePoly(poly)) return "";
                return `<polygon points="${pointsAttr(poly)}" fill="rgba(43,108,143,0.24)" stroke="rgba(139,209,232,0.24)" stroke-width="0.6" stroke-linejoin="round"></polygon>`;
              })()
            : "";
          const lines = terrainPolylineSegments(points, {
            lift: 0.12,
            pad: 1.4,
            closed,
            bounds: featureRenderBounds
          });
          if (!fill && !lines.length) return "";

          return `
            <g data-layer="osm-water"${edge}>
              ${fill}
              ${lines
                .map(
                  (segment, index) => `
                    <path d="${segment.d}" fill="none" stroke="rgba(20,52,69,0.52)" stroke-width="${(width + 1.6).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"></path>
                    <path d="${segment.d}" fill="none" stroke="rgba(86,166,206,0.72)" stroke-width="${width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"></path>
                    ${index % 3 === 0 ? `<path d="${segment.d}" fill="none" stroke="rgba(217,247,255,0.36)" stroke-width="0.45" stroke-linecap="round" stroke-dasharray="3 5"></path>` : ""}
                  `
                )
                .join("")}
            </g>
          `;
        })
        .join("");
    }

    function renderBarrierEdges() {
      if (!world.detail.barriers) return "";

      const edges = [];
      const seen = new Set();
      const sides = [
        ["north", [0, 0], [1, 0]],
        ["east", [1, 0], [1, 1]],
        ["south", [0, 1], [1, 1]],
        ["west", [0, 0], [0, 1]]
      ];

      for (const item of sorted) {
        if (edges.length >= HERE_3D_BARRIER_MAX_EDGES) break;
        if (cull3dDetailCell(item)) continue;
        const barrier = item.osm?.barrierBetweenNeighbors;
        if (!barrier?.any) continue;

        for (const [side, start, end] of sides) {
          if (!barrier[side]) continue;
          const a = { ix: item.ix + start[0], iy: item.iy + start[1] };
          const b = { ix: item.ix + end[0], iy: item.iy + end[1] };
          const edgeKey = [
            Math.min(a.ix, b.ix).toFixed(2),
            Math.min(a.iy, b.iy).toFixed(2),
            Math.max(a.ix, b.ix).toFixed(2),
            Math.max(a.iy, b.iy).toFixed(2)
          ].join(":");
          if (seen.has(edgeKey)) continue;
          seen.add(edgeKey);

          const pa = terrainPoint(a, 0.18);
          const pb = terrainPoint(b, 0.18);
          if (!isVisibleLine([pa, pb])) continue;
          edges.push({
            depth: (pa.forward + pb.forward) / 2,
            d: `M${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`
          });
          if (edges.length >= HERE_3D_BARRIER_MAX_EDGES) break;
        }
      }

      if (!edges.length) return "";
      return `
        <g data-layer="osm-barriers">
          ${edges
            .sort((a, b) => a.depth - b.depth)
            .map(
              (edge) =>
                `<path d="${edge.d}" fill="none" stroke="rgba(255,220,188,0.48)" stroke-width="0.75" stroke-linecap="round" stroke-dasharray="1.2 1.65"></path>`
            )
            .join("")}
        </g>
      `;
    }

    function renderGroundDetails() {
      if (!featureTier.showGroundDetails) return "";
      if (world.terrain) return world.terrain.details(terrainPoint, view, art);

      const marks = [];
      for (const item of sorted) {
        if (marks.length >= HERE_3D_GROUND_DETAIL_MAX_MARKS) break;
        if (cull3dDetailCell(item)) continue;
        const osm = item.osm;
        const cls = osm?.landuseClass;
        if (world.waterArt && (cls === "water" || cls === "wetland")) continue;
        if (
          ![
            "park",
            "grass",
            "wetland",
            "scrub",
            "cultivated",
            "cemetery",
            "water",
            "wood"
          ].includes(cls)
        )
          continue;

        const hash = stableHash(item.key);
        if (hash % (expanded ? 5 : 4) !== 0) continue;
        const ox = ((hash % 17) / 16 - 0.5) * 0.42;
        const oy = (((hash >> 4) % 17) / 16 - 0.5) * 0.42;
        const p = project(
          item.ix + 0.5 + ox,
          item.iy + 0.5 + oy,
          terrainZAt(item.ix + 0.5 + ox, item.iy + 0.5 + oy, 0.2)
        );
        if (p.x < -18 || p.x > w + 18 || p.y < -18 || p.y > h + 18) continue;
        const s = Math.max(0.75, Math.min(2.4, p.scale * 0.055));

        if (cls === "water") {
          marks.push(
            `<path d="M${(p.x - s * 2.2).toFixed(1)} ${(p.y + s * 0.2).toFixed(1)} Q${p.x.toFixed(1)} ${(p.y - s * 0.45).toFixed(1)} ${(p.x + s * 2.2).toFixed(1)} ${(p.y + s * 0.1).toFixed(1)}" fill="none" stroke="rgba(211,247,255,0.34)" stroke-width="0.55" stroke-linecap="round"></path>`
          );
        } else if (cls === "wetland") {
          marks.push(
            `<path d="M${(p.x - s).toFixed(1)} ${(p.y + s).toFixed(1)} L${(p.x - s * 0.5).toFixed(1)} ${(p.y - s * 1.4).toFixed(1)} M${p.x.toFixed(1)} ${(p.y + s * 0.9).toFixed(1)} L${(p.x + s * 0.15).toFixed(1)} ${(p.y - s * 1.6).toFixed(1)} M${(p.x + s).toFixed(1)} ${(p.y + s).toFixed(1)} L${(p.x + s * 0.5).toFixed(1)} ${(p.y - s * 1.2).toFixed(1)}" fill="none" stroke="rgba(165,223,178,0.44)" stroke-width="0.55" stroke-linecap="round"></path>`
          );
        } else if (cls === "cultivated") {
          marks.push(
            `<path d="M${(p.x - s * 2.1).toFixed(1)} ${(p.y - s * 0.5).toFixed(1)} L${(p.x + s * 2.1).toFixed(1)} ${(p.y - s * 0.1).toFixed(1)} M${(p.x - s * 1.7).toFixed(1)} ${(p.y + s * 0.65).toFixed(1)} L${(p.x + s * 1.7).toFixed(1)} ${(p.y + s * 0.25).toFixed(1)}" fill="none" stroke="rgba(221,200,125,0.30)" stroke-width="0.5" stroke-linecap="round"></path>`
          );
        } else if (cls === "cemetery") {
          marks.push(
            `<rect x="${(p.x - s * 0.55).toFixed(1)}" y="${(p.y - s * 0.95).toFixed(1)}" width="${(s * 1.1).toFixed(1)}" height="${(s * 1.65).toFixed(1)}" rx="${(s * 0.25).toFixed(1)}" fill="rgba(214,219,196,0.22)" stroke="rgba(232,235,215,0.32)" stroke-width="0.35"></rect>`
          );
        } else {
          marks.push(
            `<path d="M${(p.x - s * 1.2).toFixed(1)} ${(p.y + s * 0.8).toFixed(1)} L${p.x.toFixed(1)} ${(p.y - s * 1.1).toFixed(1)} L${(p.x + s * 1.15).toFixed(1)} ${(p.y + s * 0.75).toFixed(1)}" fill="none" stroke="${cls === "scrub" || cls === "wood" ? "rgba(153,211,126,0.34)" : "rgba(190,222,132,0.30)"}" stroke-width="0.55" stroke-linecap="round" stroke-linejoin="round"></path>`
          );
        }
      }

      return marks.length ? `<g data-layer="osm-ground-detail">${marks.join("")}</g>` : "";
    }

    function treeSpriteAt(ix, iy, cls, seed, used, cap) {
      const p = project(ix, iy, terrainZAt(ix, iy, 0.025));
      if (p.x < -18 || p.x > w + 18 || p.y < -5 || p.y > h + 30) return null;
      const fade = sight?.tree ?? obstructs(p.x - 8, p.y - 22, p.x + 8, p.y, p.forward);
      const markup = art.tree(p, cls, seed, fade, !largeFeatureFrame, blend?.detail(ix, iy, used, cap), shade, ambient);
      return markup ? { depth: p.forward, markup } : null;
    }

    function renderTreeSprites() {
      if (!featureTier.showTrees) return "";

      const maxTrees = largeFeatureFrame
        ? Math.round(HERE_3D_TREE_MAX_SPRITES * 1.35)
        : HERE_3D_TREE_MAX_SPRITES;
      const cap = Math.round((expanded ? maxTrees * 0.82 : maxTrees) * featureTier.treeScale);
      const rows = [];
      const seen = new Set();
      function addTree(tree) {
        if (!tree || seen.has(tree.key)) return false;
        const sprite = treeSpriteAt(tree.ix, tree.iy, tree.cls, tree.seed, rows.length, cap);
        if (!sprite) return false;
        seen.add(tree.key);
        rows.push(sprite);
        return true;
      }
      for (const group of world.trees) {
        if (rows.length >= cap) break;
        let made = 0;
        for (const tree of group.candidates()) {
          if (addTree(tree)) made++;
          if (rows.length >= cap || made >= group.limit) break;
        }
      }
      for (const item of sorted) {
        if (rows.length >= cap) break;
        addTree(item.tree);
      }

      if (!rows.length) return "";
      return `
        <g data-layer="trees">
          ${rows
            .sort((a, b) => b.depth - a.depth)
            .map((row) => row.markup)
            .join("")}
        </g>
      `;
    }

    function groundTextAngle(ix, iy) {
      const a = terrainPoint({ ix: ix - 0.45, iy }, 0.3);
      const b = terrainPoint({ ix: ix + 0.45, iy }, 0.3);
      let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      if (angle > 90 || angle < -90) angle += 180;
      return angle;
    }

    function renderPlaceLabels() {
      if (!featureTier.showPlaceLabels) return "";

      const candidates = [];
      const seen = new Set();

      function addCandidate({ name, kind, center }, priority) {
        const key = name.toLowerCase();
        if (seen.has(key)) return;
        const p = terrainPoint(center, 0.34);
        if (p.x < -12 || p.x > w + 12 || p.y < -12 || p.y > h + 12) return;
        seen.add(key);
        candidates.push({
          name,
          kind,
          center,
          p,
          priority,
          score: priority - distanceFromCamera(center.ix, center.iy) * 1.1
        });
      }

      function addVisibleNamedCandidates(kind, priority, maxCandidates) {
        let added = 0;
        for (const place of world.places[kind]) {
          if (added >= maxCandidates) break;
          const before = candidates.length;
          addCandidate(place, priority);
          if (candidates.length > before) added++;
        }
      }
      if (!labels) addVisibleNamedCandidates("place", 32, 30);
      addVisibleNamedCandidates("water", 24, 18);
      addVisibleNamedCandidates("habitat", 22, 22);

      if (labels) {
        addVisibleNamedCandidates("place", 12, 30);
        return candidates.sort((a,b) => Number(a.kind === "place") - Number(b.kind === "place") || b.score - a.score)
          .slice(0, placeLabelLimit)
          .map(c => labels.landmark(c.name, c.p, c.kind)).join("");
      }

      return candidates
        .sort((a, b) => b.score - a.score)
        .slice(0, placeLabelLimit)
        .map((candidate) => {
          const text = candidate.name.slice(0, 28);
          const angle = groundTextAngle(candidate.center.ix, candidate.center.iy);
          const fill =
            candidate.kind === "water"
              ? "rgba(211,245,255,0.72)"
              : candidate.kind === "habitat"
                ? "rgba(226,238,184,0.68)"
                : "rgba(241,231,208,0.70)";
          return `
            <g data-layer="osm-place-label" aria-label="${esc(candidate.name)}">
              <text x="${candidate.p.x.toFixed(1)}" y="${candidate.p.y.toFixed(1)}" transform="rotate(${angle.toFixed(1)} ${candidate.p.x.toFixed(1)} ${candidate.p.y.toFixed(1)})" text-anchor="middle" font-size="4.2" font-weight="820" fill="${fill}" stroke="rgba(7,9,9,0.72)" stroke-width="1.25" paint-order="stroke">${esc(text)}</text>
            </g>
          `;
        })
        .join("");
    }

    function roadLabelText(name, screenLength) {
      const maxChars = Math.max(6, Math.min(24, Math.floor(screenLength / 4.1)));
      if (name.length <= maxChars) return name;
      return `${name.slice(0, Math.max(3, maxChars - 3)).trim()}...`;
    }

    function renderRoadLabels() {
      if (!featureTier.showRoadLabels) return "";
      if (!roadLabelCandidates.length) return "";
      if (labels) return labels.roads(roadLabelCandidates);

      const byFeature = new Map();
      roadLabelCandidates.forEach((candidate) => {
        const classBonus =
          candidate.cls === "major"
            ? 24
            : candidate.cls === "street"
              ? 14
              : candidate.cls === "trail"
                ? 10
                : 0;
        const scored = {
          ...candidate,
          score: candidate.screenLength + classBonus - candidate.distance * 1.8
        };
        const current = byFeature.get(scored.key);
        if (!current || scored.score > current.score) byFeature.set(scored.key, scored);
      });

      return Array.from(byFeature.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, roadLabelLimit)
        .map((candidate, index) => {
          const text = roadLabelText(candidate.name, candidate.screenLength);
          if (!text) return "";

          let start = candidate.a;
          let end = candidate.b;
          const angle = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
          if (angle > 90 || angle < -90) {
            start = candidate.b;
            end = candidate.a;
          }

          const pathId = `gwHereRoadLabel_${stableHash(`${candidate.key}:${candidate.name}:${index}`)}`;
          const fontSize = candidate.cls === "major" ? 4.8 : candidate.cls === "trail" ? 4.1 : 4.35;
          const fill =
            candidate.cls === "trail" ? "rgba(255,236,181,0.72)" : "rgba(240,226,204,0.68)";
          const stroke = candidate.cls === "trail" ? "rgba(48,31,12,0.78)" : "rgba(7,8,8,0.72)";
          const d = `M${start.x.toFixed(1)} ${start.y.toFixed(1)} L${end.x.toFixed(1)} ${end.y.toFixed(1)}`;

          return `
            <g data-layer="osm-road-label"${candidate.ref} aria-label="${esc(candidate.name)}">
              <path id="${pathId}" d="${d}" fill="none" stroke="none"></path>
              <text dy="-1.2" text-anchor="middle" font-size="${fontSize}" font-weight="850" fill="${fill}" stroke="${stroke}" stroke-width="1.35" paint-order="stroke">
                <textPath href="#${pathId}" startOffset="50%" text-anchor="middle">${esc(text)}</textPath>
              </text>
            </g>
          `;
        })
        .join("");
    }

    function renderElevationRidges() {
      if (!elevationModel.hasElevation) return "";

      const maxRingIndex = Math.max(1, elevationModel.ridgeBands.length - 1);
      return elevationModel.ridgeBands
        .slice()
        .reverse()
        .map((band, bandIndex) => {
          const points = band.samples
            .map((sample, index) => {
              const elevationM = elevationModel.metersAt(sample.ix, sample.iy);
              if (!Number.isFinite(elevationM)) return null;
              return {
                index,
                elevationM
              };
            })
            .filter(Boolean);

          if (points.length < Math.max(5, Math.floor(band.samples.length * 0.45))) return "";

          const elevations = points.map((point) => point.elevationM);
          const minM = Math.min(...elevations);
          const maxM = Math.max(...elevations);
          const maxRelM = maxM - elevationModel.baseM;
          const reliefM = maxM - minM;
          if (sky.ridge) return sky.ridge(band, points, minM, maxM, maxRingIndex);
          if (maxRelM < 55 && reliefM < 65) return "";

          const distanceM = Math.max(80, band.distanceCells * gridSizeM);
          const farFactor = clamp((Number(band.ringIndex) || 0) / maxRingIndex, 0, 1);
          const baseY = h * (0.405 - farFactor * 0.075);
          const bottomY = h * (0.58 - farFactor * 0.08);
          const topPoints = points.map((point) => {
            const x =
              band.samples.length <= 1 ? w / 2 : (point.index / (band.samples.length - 1)) * w;
            const relativeM = clamp(point.elevationM - elevationModel.baseM, -500, 2400);
            const angleDeg = (Math.atan2(relativeM, distanceM) * 180) / Math.PI;
            const reliefLift = clamp((point.elevationM - minM) * 0.014, 0, 18);
            const y = clamp(baseY - angleDeg * 2.35 - reliefLift, 8, h * 0.56);
            return { x, y };
          });

          const path = [
            `M0 ${bottomY.toFixed(1)}`,
            ...topPoints.map((point) => `L${point.x.toFixed(1)} ${point.y.toFixed(1)}`),
            `L${w} ${bottomY.toFixed(1)}`,
            "Z"
          ].join(" ");
          const ridgeLine = topPoints
            .map(
              (point, index) =>
                `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`
            )
            .join(" ");
          const opacity = 0.09 + (1 - farFactor) * 0.13;
          const strokeOpacity = 0.12 + (1 - farFactor) * 0.2;

          return `
            <g data-layer="elevation-ridge">
              <path d="${path}" fill="rgba(63,91,84,${opacity.toFixed(3)})"></path>
              <path d="${ridgeLine}" fill="none" stroke="rgba(209,231,203,${strokeOpacity.toFixed(3)})" stroke-width="0.7" stroke-linecap="round" stroke-linejoin="round"></path>
            </g>
          `;
        })
        .join("");
    }

    function patchLinePath(a, b, lift = 0.34) {
      const pa = project(a.ix, a.iy, terrainZAt(a.ix, a.iy, lift));
      const pb = project(b.ix, b.iy, terrainZAt(b.ix, b.iy, lift));
      if (!isVisibleLine([pa, pb])) return "";
      return `M${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`;
    }

    function renderPatchOutlines() {
      if (!patchRows.length) return "";

      return patchRows
        .map((row, index) => {
          const theme = patch3dTheme(row.patch);
          const home = row.patch?.is_home_patch === true;
          const raised = !!row.patch?.id && row.patch.id === view.interactive?.raisedId;
          const segments = [];

          row.rings.forEach((ring) => {
            for (let i = 0; i < ring.length; i++) {
              const a = ring[i];
              const b = ring[(i + 1) % ring.length];
              const clipped = clipSegmentToCellBounds(a, b, featureRenderBounds, 1.2);
              if (!clipped) continue;
              const d = patchLinePath(clipped.a, clipped.b, home ? 0.46 : 0.34);
              if (d) segments.push(d);
            }
          });

          if (!segments.length) return "";
          const glowWidth = raised ? 7 : home ? 5.6 : 4.4;
          const lineWidth = raised ? 2.4 : home ? 1.6 : 1.15;
          const dash = home || raised ? "" : ` stroke-dasharray="3.5 2.8"`;

          return `
            <g data-layer="patch-outline"${hit("patch", index)} aria-label="${esc(row.title)}">
              <path d="${segments.join(" ")}" fill="none" stroke="${theme.glow}" stroke-width="${glowWidth}" stroke-linecap="round" stroke-linejoin="round"></path>
              <path d="${segments.join(" ")}" fill="none" stroke="${theme.line}" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"${dash}></path>
            </g>
          `;
        })
        .join("");
    }

    function patchLabelEdge(row) {
      const candidates = [];

      row.rings.forEach((ring) => {
        for (let i = 0; i < ring.length; i++) {
          const clipped = clipSegmentToCellBounds(
            ring[i],
            ring[(i + 1) % ring.length],
            featureRenderBounds,
            1.2
          );
          if (!clipped) continue;

          const lift = row.patch?.is_home_patch ? 0.52 : 0.42;
          const a = project(
            clipped.a.ix,
            clipped.a.iy,
            terrainZAt(clipped.a.ix, clipped.a.iy, lift)
          );
          const b = project(
            clipped.b.ix,
            clipped.b.iy,
            terrainZAt(clipped.b.ix, clipped.b.iy, lift)
          );
          if (!isVisibleLine([a, b])) continue;

          const screenLength = Math.hypot(b.x - a.x, b.y - a.y);
          if (screenLength < 18) continue;

          const mid = {
            ix: (clipped.a.ix + clipped.b.ix) / 2,
            iy: (clipped.a.iy + clipped.b.iy) / 2
          };
          candidates.push({
            a,
            b,
            mid,
            screenLength,
            distance: distanceFromCamera(mid.ix, mid.iy)
          });
        }
      });

      return candidates.sort(
        (a, b) => a.distance - b.distance || b.screenLength - a.screenLength
      )[0];
    }

    function renderPatchLabel(row, labelIndex) {
      const title = row.title;
      const stats = row.stats;
      const theme = patch3dTheme(row.patch);
      if (labels) {
        const ref = hit("patch", patchRows.indexOf(row));
        const at = p => labels.landmark(title, p, "patch", ref, theme.text, stats);
        const center = at(terrainPoint(row.center, 0.44));
        if (center) return center;
        const edge = patchLabelEdge(row);
        return edge ? at({ x: (edge.a.x + edge.b.x) / 2, y: (edge.a.y + edge.b.y) / 2 }) : "";
      }
      const edge = patchLabelEdge(row);
      if (!edge) return "";

      const dx = edge.b.x - edge.a.x;
      const dy = edge.b.y - edge.a.y;
      const screenLength = Math.max(1, Math.hypot(dx, dy));
      const tx = dx / screenLength;
      const ty = dy / screenLength;
      let nx = -ty;
      let ny = tx;
      const midpoint = {
        x: (edge.a.x + edge.b.x) / 2,
        y: (edge.a.y + edge.b.y) / 2
      };
      const patchCenter = project(
        row.center.ix,
        row.center.iy,
        terrainZAt(row.center.ix, row.center.iy, 0.44)
      );
      if ((patchCenter.x - midpoint.x) * nx + (patchCenter.y - midpoint.y) * ny > 0) {
        nx *= -1;
        ny *= -1;
      }

      const labelOffset = 8.5 + labelIndex * 2.2;
      const textPoint = {
        x: midpoint.x + nx * labelOffset,
        y: midpoint.y + ny * labelOffset
      };
      const titleText = title.slice(0, Math.max(12, Math.min(30, Math.floor(screenLength / 3.7))));
      const statsText = stats.slice(0, Math.max(10, Math.min(34, Math.floor(screenLength / 4.2))));
      let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angle > 90 || angle < -90) angle += 180;
      const overA = {
        x: midpoint.x - tx * Math.min(screenLength * 0.44, 52),
        y: midpoint.y - ty * Math.min(screenLength * 0.44, 52)
      };
      const overB = {
        x: midpoint.x + tx * Math.min(screenLength * 0.44, 52),
        y: midpoint.y + ty * Math.min(screenLength * 0.44, 52)
      };

      return `
        <g data-layer="patch-label"${hit("patch", patchRows.indexOf(row))} aria-label="${esc(`${title} ${stats}`)}">
          <text x="${textPoint.x.toFixed(1)}" y="${(textPoint.y - 0.8).toFixed(1)}" transform="rotate(${angle.toFixed(1)} ${textPoint.x.toFixed(1)} ${textPoint.y.toFixed(1)})" text-anchor="middle" font-size="5.3" font-weight="950" fill="${theme.text}" stroke="rgba(6,8,8,0.78)" stroke-width="1.8" paint-order="stroke">${esc(titleText)}</text>
          <text x="${textPoint.x.toFixed(1)}" y="${(textPoint.y + 5.3).toFixed(1)}" transform="rotate(${angle.toFixed(1)} ${textPoint.x.toFixed(1)} ${textPoint.y.toFixed(1)})" text-anchor="middle" font-size="4.1" font-weight="800" fill="rgba(239,230,211,0.68)" stroke="rgba(6,8,8,0.66)" stroke-width="1.35" paint-order="stroke">${esc(statsText)}</text>
          <path d="M${overA.x.toFixed(1)} ${overA.y.toFixed(1)} L${overB.x.toFixed(1)} ${overB.y.toFixed(1)}" fill="none" stroke="${theme.glow}" stroke-width="4.4" stroke-linecap="round" opacity="0.34"></path>
          <path d="M${overA.x.toFixed(1)} ${overA.y.toFixed(1)} L${overB.x.toFixed(1)} ${overB.y.toFixed(1)}" fill="none" stroke="${theme.line}" stroke-width="1.55" stroke-linecap="round"></path>
        </g>
      `;
    }

    function renderPatchLabels() {
      if (!patchRows.length) return "";
      return patchRows
        .slice()
        .sort(
          (a, b) =>
            (labels && view.interactive?.raisedId ?
              Number(b.patch?.id === view.interactive.raisedId) - Number(a.patch?.id === view.interactive.raisedId) : 0) ||
            distanceFromCamera(a.center.ix, a.center.iy) -
            distanceFromCamera(b.center.ix, b.center.iy)
        )
        .slice(0, patchLabelLimit)
        .map(renderPatchLabel)
        .join("");
    }

    const tiles = world.illuminated;
    const darkness = !terrainLayer && tiles?.night(world.sky);
    const terrain = terrainLayer
      ? ""
      : sorted
          .map((item) => {
            const poly = terrainCellPolygon(item.ix, item.iy);
            // Cells need only a stroke margin, unlike buildings and labels.
            // Reject complete offscreen quads, keeping ones crossing an edge.
            if (
              poly.every((p) => p.x < -2) ||
              poly.every((p) => p.x > w + 2) ||
              poly.every((p) => p.y < -2) ||
              poly.every((p) => p.y > h + 2)
            )
              return "";
            const { fill, alpha, selected, fogAlpha, landTint, elevationDeltaM, count, highlight } =
              terrainStyle(item, world);
            const illuminated = tiles && world.heatLight && !selected && !fogAlpha &&
              item.heat.heatVisible && Number.isFinite(item.heat.fillOpacity) &&
              tiles.tile(poly, landscape.rgb(fill), alpha, item.heat.fillOpacity, darkness);
            const elevationTint =
              elevationDeltaM > 25
                ? `<polygon points="${pointsAttr(poly)}" fill="rgba(255,232,176,${clamp(elevationDeltaM / 1800, 0, 0.14).toFixed(3)})"></polygon>`
                : elevationDeltaM < -18
                  ? `<polygon points="${pointsAttr(poly)}" fill="rgba(48,96,126,${clamp(Math.abs(elevationDeltaM) / 900, 0, 0.12).toFixed(3)})"></polygon>`
                  : "";

            return `
        <g data-layer="terrain">
          ${illuminated || `<polygon points="${pointsAttr(poly)}" fill="${colorWithAlpha(fill, alpha)}" stroke="${selected ? "#ffe7a3" : "rgba(255,255,255,0.14)"}" stroke-width="${selected ? 1.2 : 0.35}"></polygon>`}
          ${elevationTint}
          ${landTint ? `<polygon points="${pointsAttr(poly)}" fill="${landTint}"></polygon>` : ""}
          ${highlight ? `<polygon points="${pointsAttr(terrainCellPolygon(item.ix, item.iy, 0.04, Math.sqrt(count / maxCount) * 0.18))}" fill="rgba(255,255,255,0.05)"></polygon>` : ""}
          ${fogAlpha ? `<polygon points="${pointsAttr(poly)}" fill="rgba(9,12,14,${fogAlpha})"></polygon>` : ""}
        </g>
      `;
          })
          .join("");

    const groundSurface = terrainLayer ? "" : renderGroundSurface();
    const elevationRidges = renderElevationRidges();
    if (terrainLayer) {
      terrainLayer.aerial = sky.aerial?.uniform;
      terrainLayer.background = `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">
        <defs>${sky.defs}</defs>${skyMarkup}${elevationRidges}</svg>`;
      terrainLayer.camera = {
        offsetX: cameraCell.ix - focus.ix,
        offsetY: cameraCell.iy - focus.iy,
        sinHeading,
        cosHeading,
        sinPitch,
        cosPitch,
        targetScreenY,
        focal,
        cameraDepth
      };
    }
    const distance = world.distance?.render(world, view, {
      project, terrainStyle, colorWithAlpha, hit, esc, colors: sky.roads, horizon: terrainLayer?.horizon
    });
    if (distance?.pickRoads) terrainLayer.pickRoads = distance.pickRoads;
    const habitatPolygons = renderHabitatPolygons();
    const waterFeatures = renderWaterFeatures();
    const groundDetails = lightweightMotion ? "" : renderGroundDetails();
    const barrierEdges = lightweightMotion ? "" : renderBarrierEdges();
    const patchOutlines = renderPatchOutlines();
    const osmLines = renderRaisedOsmLines();
    // Solid pavement can cover a selected square completely. Keep the outline
    // above it on both terrain backends, using one path for the whole selection.
    const paved = world.roadSurfaces && osmLines;
    let selectionEdges = "", selectionCorners = "";
    if (paved || tiles) {
      for (const cell of foreground?.selected ?? cells) {
        if (!cell.selected) continue;
        const poly = terrainCellPolygon(cell.ix, cell.iy);
        if (!isVisiblePoly(poly)) continue;
        if (paved) selectionEdges += "M" + pointsAttr(poly) + "Z";
        if (tiles) selectionCorners += tiles.corners(poly);
      }
    }
    const buildings = renderBuildingExtrusions();
    const trees = renderTreeSprites();

    const features = world.features?.render({ project, terrainZAt, hit, esc, w, h, reserve: labels?.reserve });
    const niches = lightweightMotion
      ? ""
      : world.niches
          .slice(0, 4)
          .map((entry, index) => {
            const selected = entry.key && entry.key === view.interactive?.nicheKey;
            const polys = entry.cells
              .slice(0, 90)
              .map((cell) => {
                if (isSlimCell(cell)) return "";
                const poly = terrainCellPolygon(cell.ix, cell.iy, 0.02, 0.72 + index * 0.12);
                if (!isVisiblePoly(poly)) return "";
                const style = selected
                  ? 'fill="rgba(255,209,108,0.26)" stroke="#ffe199" stroke-width="1.1"'
                  : 'fill="rgba(118,231,191,0.13)" stroke="rgba(118,231,191,0.38)" stroke-width="0.5"';
                return `<polygon points="${pointsAttr(poly)}" ${style}></polygon>`;
              })
              .join("");
            return `<g data-layer="niches"${entry.key ? hit("niche", index) : ""}>${polys}</g>`;
          })
          .join("");
    const questMarker = renderQuestTarget3d(world.questRegions);

    const userAvatar = inBounds(userCell)
      ? (() => {
          const ux = userCell.ix + 0.5;
          const uy = userCell.iy + 0.5;
          const ground = project(ux, uy, terrainZAt(ux, uy, 0.02));
          if (labels) {
            labels.reserve(ground.x, ground.y - avatarHeight * 0.44, avatarHeight * 0.57, avatarHeight * 0.65);
          }
          const player = view.walk ? { ...world.player, heading: view.walk.heading } : world.player;
          const figure = character?.render(player, view, ground, largeFeatureFrame, shade);
          if (figure) return `\n        ${figure}\n      `;
          const size = largeFeatureFrame ? 20 : 18;
          const x = ground.x;
          const ay = ground.y - size * 0.47;
          const bodyBottom = ay + size * 0.47;
          const bodyTop = ay + size * 0.08;
          const headY = ay - size * 0.12;
          const headR = size * 0.22;
          const bodyHalfBottom = size * 0.24;
          const bodyHalfTop = size * 0.15;
          const shadowRx = size * 0.38;
          const shadowRy = Math.max(1.5, size * 0.14);
          const stroke = clamp(size * 0.055, 0.72, 1.5);
          const headingLen = size * 0.42;
          return `
        <g aria-label="Avatar in viewport">
          <ellipse cx="${x.toFixed(1)}" cy="${(bodyBottom + size * 0.08).toFixed(1)}" rx="${shadowRx.toFixed(1)}" ry="${shadowRy.toFixed(1)}" fill="rgba(0,0,0,0.34)"></ellipse>
          <path d="M${(x - bodyHalfBottom).toFixed(1)} ${bodyBottom.toFixed(1)} L${(x - bodyHalfTop).toFixed(1)} ${bodyTop.toFixed(1)} L${(x + bodyHalfTop).toFixed(1)} ${bodyTop.toFixed(1)} L${(x + bodyHalfBottom).toFixed(1)} ${bodyBottom.toFixed(1)} Z" fill="#98e6c4" stroke="rgba(20,17,15,0.9)" stroke-width="${stroke.toFixed(2)}"></path>
          <circle cx="${x.toFixed(1)}" cy="${headY.toFixed(1)}" r="${headR.toFixed(1)}" fill="#f0d18a" stroke="rgba(20,17,15,0.94)" stroke-width="${Math.max(stroke, 0.85).toFixed(2)}"></circle>
          <path d="M${x.toFixed(1)} ${(headY - size * 0.42).toFixed(1)} L${(x + Math.sin(headingRad) * headingLen).toFixed(1)} ${headY.toFixed(1)}" stroke="#ffe7a3" stroke-width="${clamp(size * 0.07, 0.9, 1.8).toFixed(2)}" stroke-linecap="round"></path>
        </g>
      `;
        })()
      : "";

    const discovery = view.discovery?.render(project, labels?.reserve) || "";
    // Reserve shared space in priority order, independently of SVG paint order.
    const patchLabels = featureTier.showPatchLabels ? renderPatchLabels() : "";
    const placeLabels = renderPlaceLabels();
    const roadLabels = renderRoadLabels();
    const picked = view.interactive?.cell;
    const pickedPoly = picked && terrainCellPolygon(picked.ix, picked.iy, 0.02, 0.08);
    const pickedCorners = pickedPoly && tiles?.corners(pickedPoly);
    const inspection = picked
      ? `<polygon data-layer="inspected-cell" points="${pointsAttr(pickedPoly)}" stroke="#fff2a5" stroke-width="1.5" fill="#ffd85c" fill-opacity=".26"/>${pickedCorners ? tiles.accents(pickedCorners) : ""}`
      : "";

    const centerMarker = !view.walk?.following && inBounds(centerCell)
      ? (() => {
          const cx = centerCell.ix + 0.5;
          const cy = centerCell.iy + 0.5;
          const p = project(cx, cy, terrainZAt(cx, cy, 0.45));
          return `<circle cx="${p.x}" cy="${p.y}" r="2.7" fill="none" stroke="#f0d18a" stroke-width="1.2"></circle>`;
        })()
      : "";

    return `
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Here 3D viewport">
        <title>Here 3D viewport with ${sky.title}</title>
        <defs>
          ${terrainLayer ? "" : sky.defs}
          ${cull && !trees ? "" : art.symbols(!!cull)}
          ${shade ? shade.defs() : ""}
          <radialGradient id="gwHereViewportVignette" cx="50%" cy="54%" r="66%">
            <stop offset="58%" stop-color="rgba(6,8,8,0)"></stop>
            <stop offset="100%" stop-color="rgba(6,8,8,0.46)"></stop>
          </radialGradient>
          <linearGradient id="gwHereQuestBeam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="rgba(224,86,78,0)"></stop>
            <stop offset="0.18" stop-color="rgba(210,68,66,0.18)"></stop>
            <stop offset="0.42" stop-color="rgba(255,176,160,0.62)"></stop>
            <stop offset="1" stop-color="rgba(158,42,45,0.08)"></stop>
          </linearGradient>
        </defs>
        ${terrainLayer ? "" : skyMarkup}
        ${terrainLayer ? "" : elevationRidges}
        ${groundSurface}
        ${distance?.heat || ""}${terrain}
        ${habitatPolygons}
        ${world.terrain ? groundDetails + waterFeatures : waterFeatures + groundDetails}
        ${ambient?.surface?.() || ""}
        ${barrierEdges}
        ${paved ? "" : patchOutlines}
        ${features ? niches : ""}
        ${distance?.roads || ""}${osmLines}
        ${shade ? shade.ground() : ""}
        ${sky.mist || ""}
        ${sky.weatherAir || ""}
        ${paved ? patchOutlines : ""}
        ${selectionEdges ? `<path data-layer="selection-edges" d="${selectionEdges}" fill="none" stroke="#ffe7a3" stroke-width="1.2"/>` : ""}
        ${selectionCorners ? tiles.accents(selectionCorners) : ""}
        ${features ? "" : niches}
        ${world.features?.preview ? "" : features?.ground || ""}
        ${world.layers?.render(world, view, project, inBounds(userCell) ? userCell : null) || ""}
        ${view.navigation?.render(project) || ""}
        ${buildings}
        ${trees}
        ${ambient?.foreground?.() || ""}
        ${sky.precipitation || ""}
        ${world.features?.preview ? features?.ground : ""}
        ${roadLabels}
        ${placeLabels}
        ${patchLabels}
        ${features?.pins || ""}
        ${questMarker}
        ${centerMarker}${inspection}
        ${discovery}
        ${view.replayTrail?.(project) || ""}
        ${userAvatar}
        <rect x="0" y="0" width="${w}" height="${h}" fill="url(#gwHereViewportVignette)"></rect>
        ${elevationModel.hasElevation ? `<text x="${w - 4}" y="${h - 4}" text-anchor="end" font-size="5.2" fill="rgba(239,230,211,0.34)">${elevationModel.simulated ? "Simulated hills" : elevationModel.detailed ? "Mapzen · USGS et al." : "Copernicus DEM"}</text>` : ""}
        <path d="M0 0 H${w} V${h} H0 Z" fill="none" stroke="rgba(240,209,138,0.15)" stroke-width="1"></path>
      </svg>
    `;
  }
  const backend = { render, terrainStyle, cameraDepth: cameraDistance, projection, clipSegmentToCellBounds };
  if (typeof module !== "undefined" && module.exports) module.exports = backend;
  else window.GridWildHereSvg = backend;
})();
