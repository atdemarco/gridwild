// Adapter between the live HUD and the versioned public scene. Never serialize
// __gwState, selection, a Leaflet object, the walk pose or a renderer scene.
(function () {
  const schema = window.GridWildVistaState;
  const card = (id) =>
    Array.from(document.querySelectorAll(".gw-lens-card")).find((el) => el.dataset.lens === id);
  const lens = (id) => card(id)?.querySelector(".gw-card-title")?.textContent.trim() || "Explorer";
  const byId = (id) => document.getElementById(id);
  function capture() {
    const hud = window.GridWildSurveyView.capture(),
      state = window.__gwState,
      filters = window.__gwFilters || {};
    const c = hud.camera;
    if (hud.immersive && !c) throw new Error("Let the 3D landscape finish loading first.");
    const center = window.L.latLng(hud.center).wrap();
    const paths = window.GridWildPaths?.options;
    const data = {
      version: 1,
      mode: c ? "3d" : "2d",
      lat: center.lat,
      lng: center.lng,
      zoom: hud.zoom,
      width: window.innerWidth,
      height: window.innerHeight,
      bearing: c?.headingDeg ?? -hud.rotation,
      pitch: c?.pitchDeg,
      basePitch: c?.basePitch,
      cameraZoom: c?.manualZoom,
      effectiveZoom: c?.zoom,
      span: c?.span,
      fov: c?.fovDeg,
      targetRatio: c?.targetRatio,
      distance: window.GridWildRenderDistance?.level(),
      base: state.baseMap,
      light: state.dayNightMode,
      lens: state.activeLens,
      heat: filters.showHeat,
      seasonal: filters.seasonal,
      taxa: filters.iconicTaxa,
      paths: paths?.enabled,
      streets: paths?.streets
    };
    for (const k of [
      ...schema.flags,
      "coarseHeatBinSize",
      "heatZThreshold",
      "heatZThresholdDirection",
      "heatMorphMinSize"
    ])
      data[k] = state[k];
    return schema.normalize(data);
  }
  function placeName(v) {
    let best = Infinity,
      title = "";
    const features =
      window.GridWildOsmFeaturesLayer?.getFeatures({ includeClippedBasemapPolygons: true }) || {};
    const radius = Math.min(
      2000,
      window.map.distance(window.map.getCenter(), window.map.getBounds().getNorthEast()) * 0.5
    );
    // Prefer the mapped park actually containing the camera focus.
    let smallest = Infinity;
    for (const area of features.parks || []) {
      const points = area.points;
      if (!area.tags?.name || !points || points.length < 3) continue;
      let inside = false,
        size = 0;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i],
          b = points[j];
        size += a.lng * b.lat - b.lng * a.lat;
        if (
          a.lat > v.lat !== b.lat > v.lat &&
          v.lng < ((b.lng - a.lng) * (v.lat - a.lat)) / (b.lat - a.lat) + a.lng
        )
          inside = !inside;
      }
      if (inside && Math.abs(size) < smallest) {
        title = area.tags.name;
        smallest = Math.abs(size);
      }
    }
    if (title) return title.slice(0, 65);
    for (const item of features.places || []) {
      const pt = item.points?.[0],
        name = item.tags?.name;
      if (!name || !Number.isFinite(pt?.lat) || !Number.isFinite(pt.lng)) continue;
      const distance = window.map.distance([v.lat, v.lng], pt);
      if (distance < best && distance < radius) {
        title = name;
        best = distance;
      }
    }
    return title
      ? (best > 60 ? "Near " : "") + title.slice(0, 65)
      : v.lat.toFixed(4) + ", " + v.lng.toFixed(4);
  }
  function area() {
    const map = window.map,
      camera = window.GridWildHerePanel.getSurveyCamera();
    let b = map.getBounds();
    if (camera?.cameraBounds) b = window.GridWildGrid.boundsToLatLngBounds(camera.cameraBounds);
    const wrap = (x) => window.L.Util.wrapNum(x, [-180, 180], true);
    const all = b.getEast() - b.getWest() >= 360;
    return {
      north: b.getNorth(),
      south: b.getSouth(),
      west: all ? -180 : wrap(b.getWest()),
      east: all ? 180 : wrap(b.getEast())
    };
  }
  // Only trusted imagery. Marker, account, quest, selection, fog and party
  // panes are never scraped. Undo the AABB expansion of rotated Leaflet tiles.
  function draw2d(ctx, v, privateHeat) {
    const map = window.map,
      box = map.getContainer().getBoundingClientRect();
    const scale = Math.max(640 / box.width, 400 / box.height);
    ctx.fillStyle = v.light === "night" ? "#252824" : "#e1dfd7";
    ctx.fillRect(0, 0, 640, 400);
    let drawn = 0;
    const selectors = [
      ".leaflet-tile-pane canvas.leaflet-tile-loaded",
      ".leaflet-tile-pane img.leaflet-tile-loaded",
      "#gwOsmContextCanvas",
      "#gwGridHeatCanvas",
      "#gwOsmPriorsCanvas",
      "#gwOsmBuildingCanvas",
      "#gwStructuresCanvas"
    ];
    const layers = Array.from(map.getContainer().querySelectorAll(selectors.join(",")));
    const z = (el) =>
      Number(window.getComputedStyle(el.closest(".leaflet-pane") || el).zIndex) || 0;
    for (const el of layers.sort((a, b) => z(a) - z(b))) {
      if (el.id === "gwGridHeatCanvas" && (!v.heat || privateHeat || !el.gwPublicFrame)) continue;
      const r = el.getBoundingClientRect();
      if (
        !r.width ||
        !r.height ||
        !el.width ||
        !el.height ||
        r.bottom < box.top ||
        r.top > box.bottom ||
        r.left > box.right ||
        r.right < box.left
      )
        continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === "hidden") continue;
      const a = (-v.bearing * Math.PI) / 180;
      const w = parseFloat(style.width),
        h = parseFloat(style.height);
      const k = r.width / (Math.abs(Math.cos(a) * w) + Math.abs(Math.sin(a) * h));
      ctx.save();
      ctx.translate(
        320 + (r.left + r.width / 2 - box.left - box.width / 2) * scale,
        200 + (r.top + r.height / 2 - box.top - box.height / 2) * scale
      );
      ctx.rotate(a);
      ctx.scale(k * scale, k * scale);
      ctx.globalAlpha = Number(style.opacity);
      if (style.filter !== "none") ctx.filter = style.filter;
      ctx.drawImage(el, -w / 2, -h / 2, w, h);
      ctx.restore();
      drawn++;
    }
    return drawn;
  }
  // Draw the frozen public geometry with the existing SVG backend. This also
  // works on WebGL devices without a second context or preserveDrawingBuffer.
  async function draw3d(ctx, privateHeat) {
    const { world, view } = window.GridWildHerePanel.getVistaScene();
    privateHeat ||= world.privateHeat;
    const safeWorld = {
      ...world,
      player: null,
      patches: [],
      niches: [],
      features: null,
      layers: null,
      questRegions: [],
      distance: privateHeat ? null : world.distance,
      cells: world.cells.map((cell) => ({
        ...cell,
        fog: null,
        selected: false,
        ...(privateHeat ? { metrics: null, heat: {} } : {})
      }))
    };
    const { w, h, headingDeg, pitchDeg, zoom, fovDeg, targetRatio, screenScale, classicBuildings } =
      view;
    const safeView = {
      w,
      h,
      headingDeg,
      pitchDeg,
      zoom,
      fovDeg,
      targetRatio,
      screenScale,
      classicBuildings,
      cameraBounds: view.cameraBounds,
      walk: { focus: view.walk?.focus || world.cameraCell, following: true }
    };
    const markup = window.GridWildHereSvg.render(safeWorld, safeView).replace(
      "<svg ",
      '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="' +
        Math.round((960 * h) / w) +
        '" '
    );
    const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.max(640 / img.width, 400 / img.height);
      const top = (400 - img.height * scale) * (view.targetRatio ?? 0.62);
      ctx.drawImage(img, (640 - img.width * scale) / 2, top, img.width * scale, img.height * scale);
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async function thumbnail(view) {
    try {
      // Wait briefly for the current frame, never recapture a different scene
      // if a GPS fix or compass change occurs during a load.
      const start = Date.now();
      const base = window.GridWildBaseMaps?.layers?.[view.base];
      while (
        Date.now() - start < 1100 &&
        (view.mode === "2d"
          ? base?.isLoading?.()
          : window.GridWildHerePanel.getVistaScene()?.world.detail.lightweightMotion)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 90));
        if (!sameView(view, capture())) return null;
      }
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 400;
      const ctx = canvas.getContext("2d");
      const state = window.__gwState;
      const sensitive =
        window.__gwFilters?.onlyMe ||
        state.showFog ||
        state.godsEyeEnabled ||
        state.dynamicINatEnabled ||
        window.GridWildPyriteLake?.isEnabled?.();
      const ok = view.mode === "3d" ? await draw3d(ctx, sensitive) : draw2d(ctx, view, sensitive);
      if (!ok) return null;
      // Never bank a flat background while tiles are unavailable.
      const pixels = new Uint32Array(ctx.getImageData(0, 0, 640, 400).data.buffer);
      if (!pixels.some((pixel) => pixel !== pixels[0])) return null;
      return canvas.toDataURL("image/jpeg", 0.83);
    } catch {
      return null;
    }
  }
  function sameView(a, b) {
    return Object.keys(a).every((k) => {
      if (["width", "height", "fov", "targetRatio", "basePitch"].includes(k)) return true;
      if (k === "lat" || k === "lng") return Math.abs(a[k] - b[k]) < 0.00001;
      if (k === "bearing") return Math.abs(a[k] - b[k]) < 0.1;
      return JSON.stringify(a[k]) === JSON.stringify(b[k]);
    });
  }
  function compose() {
    const view = capture(),
      place = placeName(view);
    return {
      view,
      place,
      ...schema.describe(view, place, lens(view.lens)),
      image: thumbnail(view)
    };
  }

  function applySettings(v, personal) {
    const s = window.__gwState,
      f = window.__gwFilters;
    for (const k of [
      ...schema.flags,
      "coarseHeatBinSize",
      "heatZThreshold",
      "heatZThresholdDirection",
      "heatMorphMinSize"
    ])
      s[k] = v[k];
    s.showOsmFeatures = v.showOsmBuildings;
    s.seasonalityFilterEnabled = v.seasonal;
    s.onlyMeFilterEnabled = personal;
    Object.assign(f, {
      showHeat: v.heat,
      seasonal: v.seasonal,
      iconicTaxa: [...v.taxa],
      onlyMe: personal
    });
    for (const el of document.querySelectorAll("input[data-iconic]"))
      el.checked = v.taxa.includes(el.dataset.iconic);
    for (const [id, enabled] of Object.entries({
      toggleHeat: v.heat,
      toggleOsmBuildings: v.showOsmBuildings,
      toggleSuperchunkHeat: v.coarseHeatEnabled,
      toggleHeatZThreshold: v.heatZThresholdEnabled,
      toggleHeatMorphMin: v.heatMorphMinEnabled,
      toggleLinesOnTop: v.osmLinesOnTop,
      togglePaths: v.paths,
      togglePathStreets: v.streets
    })) {
      for (const suffix of ["", "_clone"])
        if (byId(id + suffix)) byId(id + suffix).checked = enabled;
    }
    if (s.baseMap !== v.base) window.GridWildBaseMaps.setBaseMap(v.base, { persist: false });
    if (s.dayNightMode !== v.light) window.GridWildMapMode.setMode(v.light, { persist: false });
    const paths = window.GridWildPaths;
    if (paths && (paths.options.enabled !== v.paths || paths.options.streets !== v.streets))
      paths.configure({ enabled: v.paths, streets: v.streets });
    if (v.mode === "3d") window.GridWildRenderDistance?.preview(v.distance);
    window.GridWildOsmFeaturesLayer?.setFeatureVisible?.("buildings", v.showOsmBuildings);
    window.GridWildOsmFeaturesLayer?.scheduleRender?.();
    for (const cache of [
      window.GridWildMeOverlayFilter,
      window.GridWildCoarseHeatCache,
      window.GridWildCoarseHeatTileCache
    ])
      cache?.invalidate?.();
    window.GridWildHudHighContrast?.sync();
    window.GridWildHudZThresholdControl?.sync();
    window.syncGridWildCoarseHeatControls?.();
    window.GridWildHudCoarseHeatControl?.sync();
    window.dispatchEvent(
      new CustomEvent("gridwild:filterschange", {
        detail: { iconicTaxa: v.taxa, seasonal: v.seasonal, onlyMe: personal }
      })
    );
    window.activateGridWildLens(card(v.lens) || card("classic"), false);
    window.applyGridWildHeatVisibility?.(v.heat);
  }
  function restore(raw, personal = false) {
    const v = schema.normalize(raw),
      here = window.GridWildHerePanel;
    if (!here || byId("gwHerePaint") || document.body.classList.contains("gw-selection-active"))
      throw new Error("Finish selecting squares or wait for the map to load.");
    if (v.mode === "3d" && !byId("gwHudViewSwitch")) v.mode = "2d";
    const map = window.map;
    window.GridWildSheets.close("vistas");
    window.pauseGridWildFollow();
    map.stop();
    window.GridWildCompass?.setFixedBearing(v.mode === "2d" ? v.bearing : 0);
    if (window.GridWildSelectionTool?.getSelection()) window.GridWildSelectionTool.clear();
    const target = [v.lat, v.lng];
    map.setView(target, v.zoom, { animate: false });
    // A Vista is a completed jump. Resolve its region before the first
    // scheduled 3D draw instead of waiting for the normal pan debounce.
    const basemap = window.GridWildOsmBasemap;
    if (basemap?.enabled?.()) basemap.selectShard("vista");
    applySettings(v, personal);
    here.restoreVistaCamera(v);
    if (v.mode === "3d") window.GridWildOverviewMap?.focusDestination?.(target);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const el = v.mode === "3d" ? byId("gwHereImmersiveViewport") : map.getContainer();
      el?.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 340, easing: "ease-out" });
    }
  }
  window.GridWildVistaMap = { capture, compose, restore, lens, area, sameView };
})();
