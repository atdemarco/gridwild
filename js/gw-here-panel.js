(function () {
  const { clamp, downsampleRing, gridBoundsForPoints, boundsOverlap, centerForGridPoints } =
    window.GridWildHereWorld;
  const HERE_RADIUS_CELLS = 7;
  const MAX_TAXA_CELLS = 225;
  const MAX_SELECTION_TAXA_CELLS = 2400;
  const TAXON_COLORS = [
    "#79c86b",
    "#e0b24d",
    "#62b7c7",
    "#d47b63",
    "#9a8bd8",
    "#c77fb6",
    "#7fb069",
    "#d19a66",
    "#6f9ed4"
  ];

  const hereLook = new URLSearchParams(window.location.search).get("look");
  const previewMonth = ["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? Number(new URLSearchParams(window.location.search).get("vegetationMonth")) : 0;
  const classicBuildings = new URLSearchParams(window.location.search).get("buildings3d") === "off";
  const hereDistance = new URLSearchParams(window.location.search).get("distance3d") === "off"
    ? null : window.GridWildHereDistance;
  const distanceProfile = () => hereDistance?.profile(window.GridWildRenderDistance?.level());
  const smoothDistance = new URLSearchParams(window.location.search).get("transitions3d") !== "classic";
  const balanceHeat = new URLSearchParams(window.location.search).get("lighting3d") !== "classic";
  let heatRequest = null;
  const localHeatLimits = { tileLimit: 4 };
  // Keep transient controls outside the viewport that is redrawn on camera moves.
  const hudCards = document.createElement("div");
  hudCards.id = "gwHereCards";
  const navigation = new URLSearchParams(window.location.search).get("quests3d") === "off"
    ? null : window.GridWildHereNavigation?.create(latLngToGridPoint, hudCards);
  const walkModule = new URLSearchParams(window.location.search).get("walk3d") === "off"
    ? null : window.GridWildHereWalk;
  const optimizeCamera = new URLSearchParams(window.location.search).get("camera3d") !== "classic";
  const smoothMotion = !!walkModule?.createPacer &&
    new URLSearchParams(window.location.search).get("motion3d") !== "classic";
  const retainGeometry = new URLSearchParams(window.location.search).get("geometry3d") !== "classic";
  const cullOffscreen = new URLSearchParams(window.location.search).get("visibility3d") !== "classic";
  const gpuHorizon = new URLSearchParams(window.location.search).get("horizon3d") === "gpu";
  const bufferWalk = new URLSearchParams(window.location.search).get("crossings3d") !== "classic";
  const conservePower = new URLSearchParams(window.location.search).get("endurance3d") !== "classic";
  const batchWake = conservePower && new URLSearchParams(window.location.search).get("wake3d") !== "classic";
  const steadyGps = conservePower && new URLSearchParams(window.location.search).get("drift3d") !== "classic";
  const framingMode = new URLSearchParams(window.location.search).get("framing3d");
  const adaptFraming = framingMode !== "classic";
  const walkingFraming = adaptFraming && framingMode !== "original" ? window.GridWildHereFraming : null;
  const refineRoads = new URLSearchParams(window.location.search).get("junctions3d") !== "classic";
  const feedback = window.GridWildHereFeedback?.create();
  const interactions = new URLSearchParams(window.location.search).get("interact3d") === "off"
    ? null : window.GridWildHereInteractions?.create({
        feedback,
        hudCards,
        redraw: () => scheduleHereMapOnlyRefresh(10),
        openGenus: openHereGenusCodex,
        aggregate: aggregateGeneraFromRows
      });
  const presence = interactions && window.GridWildHereCharacter?.standingSprite &&
    window.GridWildHerePresence?.create(latLngToGridPoint);
  const moments = feedback && interactions && window.GridWildHereMoments?.create({
    feedback, latLngToGridPoint,
    scene: () => hereMap3dImmersed && !paintSession && !vistaFrame && interactions.currentScene()
  });
  const discovery = interactions && window.GridWildHereDiscovery?.create({
    onHint: moments?.hint,
    openGenus: openHereGenusCodex,
    redraw: (pinsChanged) => {
      // Pins are projected in discovery.frame on every camera draw. Their
      // index changing does not invalidate the terrain or heat data.
      if (batchWake && pinsChanged === false) return;
      if (batchWake && pinsChanged === true && walkSession && !herePaused()) queueWalkFrame();
      else scheduleHereMapOnlyRefresh(30);
    },
    close: () => interactions.close()
  });
  const HERE_ELEVATION_STORAGE_KEY = "gw_here_elevation_cache_v1";
  const HERE_ELEVATION_ENDPOINT = "/.netlify/functions/get-elevation";
  const HERE_ELEVATION_SAMPLE_CELLS = 24;
  const HERE_ELEVATION_MAX_BATCH = 40;
  const HERE_ELEVATION_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 120;
  const HERE_ELEVATION_MAX_CACHE_ENTRIES = 2600;
  const HERE_ELEVATION_MIN_FETCH_INTERVAL_MS = 1000 * 60;
  const HERE_ELEVATION_REQUEST_COOLDOWN_MS = 1000 * 60 * 20;
  const HERE_ELEVATION_RETRY_BASE_MS = 1000 * 60 * 10;
  const HERE_ELEVATION_RETRY_MAX_MS = 1000 * 60 * 60 * 2;
  const HERE_ELEVATION_QUEUE_DELAY_MS = 2500;
  const HERE_ELEVATION_MAX_PENDING = 180;
  const HERE_ELEVATION_LOCAL_Z_SCALE_M = 34;
  const HERE_ELEVATION_LOCAL_Z_MIN = -0.9;
  const HERE_ELEVATION_LOCAL_Z_MAX = 3.6;
  const HERE_LIST_VIEWS = [
    { id: "common", label: "Common Taxa" },
    { id: "rare", label: "Rare Taxa" },
    { id: "observers", label: "Top Observers" }
  ];
  let hereMap3dImmersed = false;
  // Share one renderer between the Here inset and full-screen HUD.
  let standalone3d = false;
  function here3dActive() {
    return hereMap3dImmersed || herePanelOpen;
  }
  function herePaused() {
    return conservePower && (document.hidden || !here3dActive());
  }
  let hereMap3dYawOffsetDeg = 0;
  let hereMap3dPitchDeg = 48;
  let hereOverviewAdjustment = null;
  let hereMap3dZoom = 1;
  let hereMap3dDrag = null;
  let hereMap3dMotionUntil = 0;
  let hereMap3dMotionSettleTimer = null;
  let here3dPuckActive = false;
  let here3dPuckSuppressDismiss = false;
  const hereMap3dPointers = new Map();
  let hereMapOnlyRefreshTimer = null;
  let wakeUntil = 0;
  let wakeDataTimer = null;
  let hereCameraFrame = null;
  let hereListView = "common";
  let genusCodexScriptPromise = null;
  let hereCodexOpeningGenus = "";
  let hereCodexOpeningToken = 0;
  let hereElevationCacheLoaded = false;
  let hereElevationFetchInFlight = false;
  let hereElevationTimer = null;
  let hereElevationDisabledUntil = 0;
  let hereElevationLastFetchAt = 0;
  let hereElevationRetryDelayMs = HERE_ELEVATION_RETRY_BASE_MS;
  let hereSkyRefreshTimer = null;
  const hereElevationCache = new Map();
  const hereElevationPending = new Map();
  const hereElevationRequestedAt = new Map();
  const here3dOsmFallbackRequestedAt = new Map();
  let here3dStableOsmSnapshot = null;
  // Tile geometry is immutable. A replacement tile supplies new point arrays,
  // and WeakMap entries follow the lifetime of the tile, not the whole walk.
  const hereFeatureExtents = new WeakMap();
  const hereObservationDownload = {
    busy: false,
    progressText: "",
    progressPct: 0
  };
  const herePyriteSeed = {
    busy: false,
    progressText: "",
    progressPct: 0
  };
  const HERE_3D_CAMERA = {
    defaultPitchDeg: 48,
    minPitchDeg: 16,
    maxPitchDeg: 78,
    minZoom: 0.32,
    overviewStartZoom: 0.45,
    overviewTiltDeg: 25,
    fullHeatZoom: 0.55,
    maxZoom: 2.65,
    hudFovWideZoom: 17,
    hudFovCloseZoom: 19,
    hudFovMaxCameraScale: 2.05,
    hudFovCameraScaleStrength: 0.22,
    baseViewCells: HERE_RADIUS_CELLS * 2 + 1,
    maxAutoViewCells: 101,
    detailRadiusCells: HERE_RADIUS_CELLS * 2.6,
    expandedDetailRadiusCells: HERE_RADIUS_CELLS * 3.3,
    linearDetailRadiusCells: HERE_RADIUS_CELLS * 2.9,
    expandedLinearDetailRadiusCells: HERE_RADIUS_CELLS * 3.6,
    fovDeg: 52,
    yawDragDegPerPx: 0.45,
    pitchDragDegPerPx: 0.32,
    pinchYawDegPerPx: 0.34,
    pinchPitchDegPerPx: 0.24,
    wheelZoomPerPx: 0.0016
  };
  const HERE_3D_HABITAT_MAX_FEATURES = 42;
  const HERE_3D_WATER_MAX_FEATURES = 48;
  const HERE_SKY_REFRESH_MS = 1000 * 60;
  const HERE_3D_OSM_MAX_REQUEST_CELLS =
    HERE_3D_CAMERA.maxAutoViewCells * HERE_3D_CAMERA.maxAutoViewCells;
  const HERE_3D_OSM_FALLBACK_COOLDOWN_MS = 1000 * 12;
  const HERE_3D_OSM_STABLE_HOLD_MS = 1000 * 10;
  const HERE_3D_OSM_STABLE_GROUPS = ["parks", "water", "roads", "trails", "places", "buildings"];
  const HERE_3D_FULLSCREEN_FEATURE_BUFFER = {
    close: { ratio: 0.62, minCells: 18, maxCells: 36, featureBoost: 1.28 },
    mid: { ratio: 0.36, minCells: 22, maxCells: 34, featureBoost: 1.32 },
    wide: { ratio: 0.28, minCells: 20, maxCells: 32, featureBoost: 1.42 }
  };
  const HERE_3D_FEATURE_TIERS = {
    close: {
      id: "close",
      maxSpanCells: 45,
      fetchProfile: "detail",
      includeCellPriors: true,
      showBuildings: true,
      showBarriers: true,
      showGroundDetails: true,
      showLinear: true,
      showTrails: true,
      showRoadLabels: true,
      showPlaceLabels: true,
      showTrees: true,
      showPatchLabels: true,
      maxHabitatFeatures: HERE_3D_HABITAT_MAX_FEATURES,
      maxHabitatPoints: 88,
      maxWaterFeatures: HERE_3D_WATER_MAX_FEATURES,
      maxWaterPoints: 100,
      maxLinearFeatures: 110,
      maxLinearSegments: 220,
      buildingScale: 1,
      treeScale: 1,
      maxOsmCells: 61 * 61
    },
    mid: {
      id: "mid",
      maxSpanCells: 89,
      fetchProfile: "detail",
      includeCellPriors: true,
      showBuildings: true,
      showBarriers: true,
      showGroundDetails: true,
      showLinear: true,
      showTrails: true,
      showRoadLabels: true,
      showPlaceLabels: true,
      showTrees: true,
      showPatchLabels: true,
      maxHabitatFeatures: 76,
      maxHabitatPoints: 76,
      maxWaterFeatures: 72,
      maxWaterPoints: 84,
      maxLinearFeatures: 140,
      maxLinearSegments: 240,
      buildingScale: 0.42,
      treeScale: 0.9,
      maxOsmCells: 95 * 95
    },
    wide: {
      id: "wide",
      maxSpanCells: HERE_3D_CAMERA.maxAutoViewCells,
      fetchProfile: "detail",
      includeCellPriors: false,
      showBuildings: true,
      showBarriers: false,
      showGroundDetails: false,
      showLinear: true,
      showTrails: true,
      showRoadLabels: true,
      showPlaceLabels: true,
      showTrees: true,
      showPatchLabels: true,
      maxHabitatFeatures: 92,
      maxHabitatPoints: 58,
      maxWaterFeatures: 86,
      maxWaterPoints: 64,
      maxLinearFeatures: 110,
      maxLinearSegments: 180,
      buildingScale: 0.28,
      treeScale: 0.55,
      maxOsmCells: HERE_3D_OSM_MAX_REQUEST_CELLS
    }
  };

  function gridApi() {
    return window.GridWildGrid;
  }

  function esc(value) {
    return gridApi()?.escapeHtml?.(value) || String(value ?? "");
  }

  function toast(message) {
    if (typeof window.showGridWildToast === "function") {
      window.showGridWildToast(message);
    }
  }

  function injectStyles() {
    if (document.getElementById("gwHerePanelStyles")) return;
    const style = document.createElement("style");
    style.id = "gwHerePanelStyles";
    style.textContent = `
      .gw-hud-toolband.has-here-tools {
        width: var(--gw-hud-control-width);
        grid-template-columns: repeat(3, var(--gw-hud-round-button-size));
        grid-auto-flow: row;
      }

      .gw-hud-toolband.has-here-tools .gw-hud-round-btn {
        box-sizing: border-box;
      }

      #gwHudViewSwitch {
        font-size: 17px;
        font-weight: 850;
        letter-spacing: 0.02em;
      }

      .gw-hud-select-btn.is-armed,
      .gw-hud-select-btn.has-selection,
      .gw-hud-investigate-btn.is-on {
        color: #ffe7a3;
        border-color: rgba(240,209,138,0.72);
        box-shadow:
          0 14px 34px rgba(0,0,0,0.46),
          inset 0 0 0 1px rgba(255,225,151,0.28),
          0 0 12px rgba(240,209,138,0.18);
      }

      .gw-hud-select-btn .gw-select-hand-icon,
      .gw-hud-select-btn.has-selection .gw-select-lasso-icon {
        display: none;
      }

      .gw-hud-select-btn.has-selection .gw-select-hand-icon {
        display: block;
      }

      .gw-selection-active #map {
        cursor: crosshair;
        touch-action: none;
      }

      .gw-here-panel {
        box-sizing: border-box;
        position: absolute;
        right: 12px;
        top: max(74px, calc(env(safe-area-inset-top) + 74px));
        z-index: 1325;
        width: 248px;
        pointer-events: auto;
        color: #efe6d3;
        background:
          linear-gradient(180deg, rgba(43, 36, 29, 0.97), rgba(20, 17, 15, 0.99));
        border: 1px solid rgba(240, 209, 138, 0.42);
        border-radius: 8px;
        box-shadow:
          0 14px 34px rgba(0,0,0,0.46),
          inset 0 1px 0 rgba(255,255,255,0.06),
          inset 0 0 0 1px rgba(255,255,255,0.025);
        padding: 9px;
        backdrop-filter: blur(4px) saturate(0.85);
        -webkit-backdrop-filter: blur(4px) saturate(0.85);
      }

      .gw-here-panel[hidden] {
        display: none;
      }

      .gw-here-head {
        display: flex;
        align-items: center;
        gap: 6px;
        margin: -4px -3px 4px 0;
      }

      .gw-here-title {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: 11px;
        line-height: 1;
        font-weight: 950;
        letter-spacing: 0;
        text-transform: uppercase;
        color: #f0d18a;
      }

      .gw-here-meta {
        font-size: 9.5px;
        line-height: 1;
        color: rgba(239,230,211,0.62);
        white-space: nowrap;
      }

      .gw-here-minimize {
        flex: none;
        width: 32px;
        height: 32px;
        padding: 0;
        border: 1px solid rgba(240,209,138,0.36);
        border-radius: 50%;
        background: rgba(240,209,138,0.09);
        color: #f0d18a;
        font: 700 19px/1 system-ui, sans-serif;
        cursor: pointer;
      }

      .gw-here-minimize:is(:hover, :focus-visible) {
        background: rgba(240,209,138,0.2);
      }

      .gw-here-map {
        position: relative;
        width: 100%;
        aspect-ratio: 1 / 0.72;
        overflow: hidden;
        border: 1px solid rgba(240,209,138,0.26);
        border-radius: 6px;
        background: rgba(8, 10, 9, 0.56);
      }

      /* Keep Leaflet sized and updating behind the HUD, without painting
         the street map or the light page through a lost compositor layer. */
      html:has(> body.gw-here-3d-immersed), body.gw-here-3d-immersed {
        background-color: #10130f;
      }
      body.gw-here-3d-immersed > #map {
        visibility: hidden;
      }

      .gw-here-immersive-viewport {
        position: fixed;
        inset: 0;
        z-index: 1188;
        overflow: hidden;
        pointer-events: auto;
        background:
          radial-gradient(circle at 50% 18%, rgba(240,209,138,0.12), transparent 42%),
          linear-gradient(180deg, #0c1211, #050707) #10130f;
        -webkit-tap-highlight-color: transparent;
        touch-action: none;
        overscroll-behavior: contain;
        user-select: none;
        cursor: grab;
      }

      .gw-here-immersive-viewport[hidden] {
        display: none;
      }

      .gw-here-immersive-viewport:active {
        cursor: grabbing;
      }

      .gw-here-immersive-viewport svg {
        display: block;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }

      #gwHereInspect {
        width: min(350px, 100%);
        min-height: 0;
        max-height: min(48dvh, 320px);
        overflow: auto;
        overscroll-behavior: contain;
        box-sizing: border-box;
        padding: 12px 14px;
        background: radial-gradient(ellipse at left top,#42403199,transparent 78%),#231e19fa;
        color: #fff2da;
        border: 1px solid #d4b471b0;
        box-shadow: 0 8px 28px #130c0870, inset 0 1px #fff0c214;
        border-radius: 18px;
        font-size: 13px;
      }
      #gwHereInspect :is(.head,.tools,.links,.square) {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      #gwHereInspect .head > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      #gwHereInspect strong { display: block; font-size: 17px; line-height: 1.2; margin-top: 3px; }
      #gwHereInspect small { color: #e5c88f; font-size: 10px; letter-spacing: .075em; text-transform: uppercase; font-weight: 750; }
      #gwHereInspect .square { flex-wrap: wrap; gap: 4px 10px; margin-top: 9px; border-top: 1px solid #ffdf9b33; padding-top: 9px; }
      #gwHereInspect button {
        font: inherit; font-weight: 700; color: #ffe6b0; background: #f7d89a0e;
        border: 1px solid #f5d59a55; border-radius: 12px; padding: 6px 9px;
        cursor: pointer; min-height: 38px;
      }
      #gwHereInspect button:active { filter: brightness(1.25); }
      #gwHereInspect .close { font-size: 19px; width: 38px; border-radius: 50%; }
      #gwHereInspect .tools { margin-top: 10px; flex-wrap: wrap; }
      #gwHereInspect .tools button { flex: 1 0 auto; }
      #gwHereInspect .primary { background: #ebcb8e; color: #261d14; }
      #gwHereInspect .links { flex-wrap: wrap; margin-top: 6px; }
      #gwHereInspect .links:empty { display: none; }
      #gwHereInspect .genus { color: #aee2c4; border-color: #96e8bb47; font-style: italic; overflow-wrap: anywhere; }
      #gwHereInspect .links { max-height: 102px; overflow-y: auto; }
      #gwHereInspect .matches { display: flex; gap: 6px; overflow-x: auto; margin-top: 8px; }
      #gwHereInspect .matches button { flex: none; max-width: 82%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

      body.gw-here-3d-immersed .gw-map-scale-hatch {
        opacity: 0;
      }

      .gw-here-map.is-immersed-inset {
        aspect-ratio: auto;
        height: 42px;
      }
      .gw-here-map.is-immersed-inset:empty { display: none; }

      .gw-here-map.is-3d {
        background:
          radial-gradient(circle at 50% 12%, rgba(240,209,138,0.10), transparent 42%),
          linear-gradient(180deg, rgba(13,18,17,0.78), rgba(6,8,8,0.92));
        touch-action: none;
        overscroll-behavior: contain;
        user-select: none;
        cursor: grab;
      }

      .gw-here-map.is-3d:active {
        cursor: grabbing;
      }

      .gw-here-map.is-3d svg {
        pointer-events: none;
      }

      .gw-here-webgl, .gw-here-webgl > * {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }

      .gw-here-map-immerse {
        position: absolute;
        top: 5px;
        right: 5px;
        z-index: 3;
        width: 22px;
        height: 22px;
        display: grid;
        place-items: center;
        border-radius: 999px;
        border: 1px solid rgba(240,209,138,0.36);
        background: rgba(20,17,15,0.82);
        color: #f0d18a;
        box-shadow: 0 5px 12px rgba(0,0,0,0.28);
        cursor: pointer;
        padding: 0;
      }

      .gw-here-map-immerse svg {
        width: 13px;
        height: 13px;
        stroke: currentColor;
        fill: none;
        stroke-width: 2.2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }

      .gw-here-map-immerse.is-on {
        color: #ffe7a3;
        border-color: rgba(240,209,138,0.68);
        background: rgba(59,45,24,0.90);
        box-shadow:
          0 5px 12px rgba(0,0,0,0.32),
          inset 0 0 0 1px rgba(255,225,151,0.22),
          0 0 12px rgba(240,209,138,0.18);
      }

      .gw-here-3d-controls {
        position: absolute;
        left: 7px;
        bottom: 7px;
        z-index: 3;
        display: inline-flex;
        gap: 4px;
        padding: 3px;
        border-radius: 999px;
        background: rgba(20,17,15,0.72);
        border: 1px solid rgba(240,209,138,0.22);
        box-shadow: 0 5px 12px rgba(0,0,0,0.22);
      }

      .gw-here-3d-control {
        width: 22px;
        height: 20px;
        display: grid;
        place-items: center;
        border: 0;
        border-radius: 999px;
        padding: 0;
        color: rgba(239,230,211,0.82);
        background: rgba(255,255,255,0.06);
        cursor: pointer;
        font-size: 12px;
        font-weight: 950;
        line-height: 1;
      }

      .gw-here-3d-control:hover {
        color: #f0d18a;
        background: rgba(240,209,138,0.14);
      }

      .gw-here-map svg,
      .gw-here-pie svg {
        display: block;
        width: 100%;
        height: 100%;
      }

      .gw-here-pie {
        position: relative;
        width: 100%;
        aspect-ratio: 1 / 0.76;
        margin-top: 9px;
        overflow: hidden;
        border-radius: 6px;
        background: rgba(239,230,211,0.08);
        border: 1px solid rgba(240,209,138,0.16);
      }

      .gw-here-pie-chart {
        width: 100%;
        height: 100%;
      }

      .gw-here-pie-home {
        position: absolute;
        right: 5px;
        top: 5px;
        z-index: 2;
        width: 24px;
        height: 24px;
        display: grid;
        place-items: center;
        border-radius: 999px;
        color: #f0d18a;
        background: rgba(20,17,15,0.82);
        border: 1px solid rgba(240,209,138,0.36);
        box-shadow: 0 5px 12px rgba(0,0,0,0.28);
        padding: 0;
        cursor: pointer;
      }

      .gw-here-pie-home svg {
        width: 14px;
        height: 14px;
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }

      .gw-here-pie-slice {
        cursor: zoom-in;
        transition: filter 120ms ease, transform 120ms ease;
      }

      .gw-here-pie-slice:hover {
        filter: brightness(1.12) saturate(1.08);
      }

      .gw-here-taxa-list {
        display: grid;
        gap: 6px;
        margin-top: 8px;
      }

      .gw-here-guide-actions {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 4px;
      }
      .gw-here-discover, .gw-here-key {
        font: 800 11px/1.2 system-ui, sans-serif;
        color: #f4d495;
        border: 1px solid #bd975563;
        border-radius: 18px;
        background: #37402b;
        min-height: 32px;
        cursor: pointer;
      }

      .gw-here-list-switch {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 3px;
        padding: 2px;
        border-radius: 999px;
        border: 1px solid rgba(240,209,138,0.18);
        background: rgba(0,0,0,0.18);
        min-width: 0;
      }

      .gw-here-list-option {
        position: relative;
        display: block;
        min-width: 0;
      }

      .gw-here-list-option input {
        position: absolute;
        inset: 0;
        opacity: 0;
        margin: 0;
        cursor: pointer;
      }

      .gw-here-list-pill {
        box-sizing: border-box;
        min-width: 0;
        height: 22px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 999px;
        padding: 0 5px;
        color: rgba(239,230,211,0.72);
        font-size: 7.4px;
        line-height: 1;
        font-weight: 950;
        text-align: center;
        text-transform: uppercase;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: clip;
        user-select: none;
      }

      .gw-here-list-option input:checked + .gw-here-list-pill {
        color: #201a14;
        background: #f0d18a;
        box-shadow:
          inset 0 1px 0 rgba(255,255,255,0.34),
          0 5px 12px rgba(0,0,0,0.24);
      }

      .gw-here-list-option input:focus-visible + .gw-here-list-pill {
        outline: 2px solid rgba(255,231,163,0.72);
        outline-offset: 2px;
      }

      .gw-here-list-option:hover .gw-here-list-pill {
        color: #f0d18a;
      }

      .gw-here-list-option:hover input:checked + .gw-here-list-pill {
        color: #201a14;
      }

      .gw-here-list-body {
        display: grid;
        gap: 4px;
        min-width: 0;
      }

      .gw-here-taxa-group {
        display: grid;
        gap: 4px;
      }

      .gw-here-taxa-heading {
        font-size: 8.5px;
        line-height: 1;
        color: rgba(240,209,138,0.72);
        font-weight: 950;
        text-transform: uppercase;
      }

      .gw-here-inline-list {
        display: block;
        color: rgba(239,230,211,0.76);
        font-size: 10px;
        line-height: 1.55;
      }

      .gw-here-inline-item {
        display: inline-block;
        vertical-align: baseline;
        white-space: nowrap;
      }

      .gw-here-inline-link {
        display: inline;
        border: 0;
        background: transparent;
        color: rgba(239,230,211,0.92);
        padding: 0;
        margin: 0;
        font: inherit;
        font-weight: 850;
        text-align: left;
        text-decoration: none;
        cursor: pointer;
      }

      .gw-here-inline-link.is-loading {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        color: #f0d18a;
        cursor: progress;
        text-decoration: none;
      }

      .gw-here-inline-link:disabled {
        opacity: 0.9;
        pointer-events: none;
      }

      .gw-here-inline-spinner {
        width: 0.78em;
        height: 0.78em;
        flex: 0 0 auto;
        border: 1.3px solid rgba(240,209,138,0.26);
        border-top-color: #f0d18a;
        border-radius: 999px;
        animation: gwHereInlineSpin 720ms linear infinite;
      }

      .gw-here-inline-link:hover {
        color: #f0d18a;
        text-decoration: underline;
        text-underline-offset: 2px;
      }

      .gw-here-inline-count {
        color: rgba(239,230,211,0.50);
        font-size: 0.82em;
        font-weight: 750;
      }

      .gw-here-inline-comma {
        color: rgba(239,230,211,0.42);
      }

      .gw-here-taxa-row {
        width: 100%;
        min-width: 0;
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 7px;
        border: 1px solid rgba(240,209,138,0.13);
        border-radius: 6px;
        background: rgba(0,0,0,0.14);
        color: rgba(239,230,211,0.88);
        padding: 5px 6px;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }

      .gw-here-taxa-row:hover {
        border-color: rgba(240,209,138,0.30);
        background: rgba(240,209,138,0.08);
      }

      .gw-here-observer-row {
        width: 100%;
        min-width: 0;
        display: grid;
        grid-template-columns: 24px minmax(0, 1fr) auto;
        align-items: center;
        gap: 7px;
        border: 1px solid rgba(240,209,138,0.13);
        border-radius: 6px;
        background: rgba(0,0,0,0.14);
        color: rgba(239,230,211,0.88);
        padding: 5px 6px;
        box-sizing: border-box;
      }

      .gw-here-observer-avatar {
        width: 24px;
        height: 24px;
        border-radius: 999px;
        object-fit: cover;
        background: rgba(240,209,138,0.10);
        border: 1px solid rgba(240,209,138,0.22);
      }

      .gw-here-observer-avatar.is-empty {
        display: grid;
        place-items: center;
        color: rgba(240,209,138,0.82);
        font-size: 10px;
        font-weight: 950;
      }

      .gw-here-observer-name {
        min-width: 0;
        display: grid;
        gap: 1px;
      }

      .gw-here-observer-login,
      .gw-here-observer-real {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-here-observer-login {
        font-size: 10px;
        font-weight: 850;
      }

      .gw-here-observer-real {
        font-size: 8.5px;
        font-weight: 750;
        color: rgba(239,230,211,0.50);
      }

      .gw-here-taxa-name {
        min-width: 0;
        display: grid;
        gap: 1px;
        overflow: hidden;
        font-size: 10px;
        font-weight: 850;
      }

      .gw-here-taxa-name-main,
      .gw-here-taxa-name-sub {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-here-taxa-name-sub {
        font-size: 8.5px;
        font-weight: 750;
        color: rgba(239,230,211,0.50);
      }

      .gw-here-taxa-count {
        flex: 0 0 auto;
        font-size: 9px;
        color: rgba(239,230,211,0.58);
        white-space: nowrap;
      }

      .gw-here-stats {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        margin-top: 6px;
        padding: 5px 6px;
        border-radius: 6px;
        border: 1px solid rgba(240,209,138,0.14);
        background: rgba(0,0,0,0.16);
        overflow: hidden;
      }

      .gw-here-stat {
        min-width: 0;
        flex: 0 1 auto;
        display: inline-flex;
        align-items: baseline;
        justify-content: center;
        gap: 2px;
        padding: 0;
        line-height: 1;
      }

      .gw-here-stat + .gw-here-stat::before {
        content: "|";
        color: rgba(240,209,138,0.32);
        font-size: 9px;
        font-weight: 800;
        line-height: 1;
        margin-right: 5px;
      }

      .gw-here-stat b,
      .gw-here-stat span {
        display: inline;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-here-stat b {
        font-size: 10px;
        line-height: 1.05;
      }

      .gw-here-stat span {
        font-size: 7.7px;
        line-height: 1;
        color: rgba(239,230,211,0.58);
        text-transform: uppercase;
        font-weight: 850;
      }

      .gw-here-download {
        display: grid;
        gap: 5px;
        margin-top: 6px;
      }

      .gw-here-download.is-hidden {
        display: none;
      }

      .gw-here-download-btn {
        width: 100%;
        min-height: 21px;
        border-radius: 6px;
        border: 1px solid rgba(240,209,138,0.18);
        background: rgba(240,209,138,0.06);
        color: rgba(239,230,211,0.72);
        font-size: 8px;
        line-height: 1;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0;
        cursor: pointer;
      }

      .gw-here-download-btn:hover:not(:disabled) {
        color: #f0d18a;
        border-color: rgba(240,209,138,0.34);
        background: rgba(240,209,138,0.10);
      }

      .gw-here-download-btn:disabled {
        opacity: 0.48;
        cursor: default;
      }

      .gw-here-pyrite-actions {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        gap: 4px;
      }

      .gw-here-pyrite-actions .gw-here-download-btn {
        min-width: 0;
        padding: 0 5px;
      }

      .gw-here-pyrite-summary {
        margin-top: 4px;
        font-size: 8px;
        line-height: 1.25;
        color: rgba(239,230,211,0.58);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .gw-here-download-progress {
        display: none;
        gap: 4px;
      }

      .gw-here-download-progress.is-active {
        display: grid;
      }

      .gw-here-download-progress-text {
        color: rgba(239,230,211,0.56);
        font-size: 8px;
        line-height: 1.15;
        font-weight: 800;
      }

      .gw-here-download-progress-track {
        height: 12px;
        border-radius: 999px;
        overflow: hidden;
        background: rgba(255,255,255,0.08);
        border: 1px solid rgba(215,183,116,0.16);
      }

      .gw-here-download-progress-bar {
        width: 0%;
        height: 100%;
        background: linear-gradient(90deg, rgba(140,110,54,0.95), rgba(240,209,138,0.98));
        transition: width 160ms ease;
      }

      .gw-selection-rect {
        stroke: #ffe7a3;
        stroke-width: 2.4;
        stroke-dasharray: 6 5;
        stroke-linejoin: round;
        fill: rgba(255,231,163,0.08);
        animation: gw-selection-dash 1.1s linear infinite;
      }

      @keyframes gw-selection-dash {
        to { stroke-dashoffset: -22; }
      }

      @keyframes gwHereInlineSpin {
        to { transform: rotate(360deg); }
      }

      ${window.GridWildHereFoliage?.css || ""}
      ${window.GridWildHereAmbient?.css || ""}
      ${window.GridWildHereWeatherArt?.css || ""}
      ${window.GridWildHereWildlife?.css || ""}
      ${window.GridWildHereRipples?.css || ""}

      @media (prefers-reduced-motion: reduce) {
        .gw-here-inline-spinner {
          animation: none;
        }
      }

      @media (max-width: 760px) {
        .gw-here-panel {
          top: max(70px, calc(env(safe-area-inset-top) + 70px));
          right: 9px;
          width: 176px;
          padding: 7px;
        }

        .gw-here-map {
          aspect-ratio: 1 / 0.82;
        }

        .gw-here-pie {
          aspect-ratio: 1 / 0.88;
        }

        .gw-here-taxa-list {
          max-height: 154px;
          overflow: auto;
        }

        .gw-here-list-switch {
          gap: 2px;
        }

        .gw-here-list-pill {
          height: 21px;
          padding: 0 3px;
          font-size: 6.4px;
        }

        .gw-here-stat {
          gap: 1px;
        }

        .gw-here-stat span {
          margin-top: 0;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureButton() {
    const band = document.querySelector(".gw-hud-toolband");
    if (!band) return;

    band.classList.add("has-here-tools");

    if (!document.getElementById("gwHudViewSwitch") &&
        new URLSearchParams(location.search).get("hud3d") !== "off") {
      const view = document.createElement("button");
      view.className = "gw-pill gw-hud-round-btn";
      view.id = "gwHudViewSwitch";
      view.type = "button";
      view.setAttribute("aria-controls", "gwHereImmersiveViewport");
      view.addEventListener("click", toggleHudView);
      band.insertBefore(view, band.querySelector("#gwLocationPickerBtn"));
    }

    if (!document.getElementById("gwHudInvestigateBtn")) {
      const investigateBtn = document.createElement("button");
      investigateBtn.className = "gw-pill gw-hud-round-btn gw-hud-investigate-btn";
      investigateBtn.id = "gwHudInvestigateBtn";
      investigateBtn.type = "button";
      investigateBtn.setAttribute("aria-label", "Investigate here");
      investigateBtn.setAttribute("aria-expanded", "false");
      investigateBtn.setAttribute("aria-controls", "gwHerePanel");
      investigateBtn.title = "Investigate";
      investigateBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M7 6.5h8.5l2.5 2.5v8.5H7z"></path>
          <path d="M15.5 6.5V9h2.5"></path>
          <circle cx="10.6" cy="11.6" r="3.1"></circle>
          <path d="m12.9 13.9 3.6 3.6"></path>
        </svg>
      `;
      band.appendChild(investigateBtn);
    }

    if (document.getElementById("gwHudSelectTool")) return;

    const btn = document.createElement("button");
    btn.className = "gw-pill gw-hud-round-btn gw-hud-select-btn";
    btn.id = "gwHudSelectTool";
    btn.type = "button";
    btn.setAttribute("aria-label", "Select cells");
    btn.setAttribute("aria-pressed", "false");
    btn.title = "Select cells";
    btn.innerHTML = `
      <svg class="gw-select-lasso-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M6.2 6.8c2.2-2.1 7.5-2.6 10.5-.8 3.4 2.1 3.1 6.8-.1 8.8-3 1.9-8.5 1.6-10.9-.5-2.4-2.1-2-5.5.5-7.5Z" stroke-dasharray="2.2 2.4"></path>
        <path d="M15.6 14.7 20 20"></path>
        <path d="M18.3 20h3.1"></path>
      </svg>
      <svg class="gw-select-hand-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M8 12.5V6.8a1.4 1.4 0 0 1 2.8 0v5"></path>
        <path d="M10.8 11.8V5.5a1.4 1.4 0 0 1 2.8 0v6.3"></path>
        <path d="M13.6 12V7a1.35 1.35 0 0 1 2.7 0v6"></path>
        <path d="M16.3 13v-2.2a1.3 1.3 0 0 1 2.6 0v4.4c0 3.8-2.5 5.8-5.8 5.8h-1.1c-2 0-3.4-.8-4.7-2.5L4.9 15a1.45 1.45 0 0 1 2.2-1.9L9 14.6"></path>
      </svg>
    `;
    band.appendChild(btn);
  }

  function ensurePanel() {
    let panel = document.getElementById("gwHerePanel");
    if (panel) return panel;

    panel = document.createElement("aside");
    panel.className = "gw-here-panel";
    panel.id = "gwHerePanel";
    panel.setAttribute("aria-label", "Here panel");
    panel.hidden = !herePanelOpen;
    panel.innerHTML = `
      <div class="gw-here-head">
        <div class="gw-here-title" id="gwHereTitle">Here</div>
        <div class="gw-here-meta" id="gwHereMeta">15 x 15</div>
        <button class="gw-here-minimize" type="button" aria-label="Minimize Here" title="Minimize Here">&minus;</button>
      </div>
      <div class="gw-here-map" id="gwHereMap"></div>
      ${window.GridWildWalkGoals?.entry() || ""}
      <div class="gw-here-pie" id="gwHerePie">
        <button class="gw-here-pie-home" id="gwHerePieHome" type="button" aria-label="Reset taxa chart" title="Reset taxa chart">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M3 11.5 12 4l9 7.5"></path>
            <path d="M6 10.5V20h12v-9.5"></path>
            <path d="M10 20v-5h4v5"></path>
          </svg>
        </button>
        <div class="gw-here-pie-chart" id="gwHerePieChart"></div>
      </div>
      <div class="gw-here-taxa-list" id="gwHereTaxaList"></div>
      <div class="gw-here-stats" id="gwHereStats"></div>
      <div class="gw-here-download is-hidden" id="gwHereObservationDownload">
        <button class="gw-here-download-btn" id="gwHereObservationDownloadBtn" type="button">Download My Observations</button>
        <div class="gw-here-download-progress" id="gwHereObservationDownloadProgress">
          <div class="gw-here-download-progress-text" id="gwHereObservationDownloadProgressText">Preparing download...</div>
          <div class="gw-here-download-progress-track">
            <div class="gw-here-download-progress-bar" id="gwHereObservationDownloadProgressBar"></div>
          </div>
        </div>
      </div>
      <div class="gw-here-download is-hidden" id="gwHerePyriteLake">
        <div class="gw-here-pyrite-actions">
          <button class="gw-here-download-btn" id="gwHerePyriteSeedBtn" type="button">Seed Pyrite</button>
          <button class="gw-here-download-btn" id="gwHerePyriteToggleBtn" type="button">On</button>
          <button class="gw-here-download-btn" id="gwHerePyriteClearBtn" type="button">Clear</button>
        </div>
        <div class="gw-here-download-progress" id="gwHerePyriteProgress">
          <div class="gw-here-download-progress-text" id="gwHerePyriteProgressText">Preparing seed...</div>
          <div class="gw-here-download-progress-track">
            <div class="gw-here-download-progress-bar" id="gwHerePyriteProgressBar"></div>
          </div>
        </div>
        <div class="gw-here-pyrite-summary" id="gwHerePyriteSummary">Pyrite: 0 obs</div>
      </div>
    `;
    panel.querySelector(".gw-here-minimize").addEventListener("click", minimizeHerePanel);
    document.body.appendChild(panel);
    return panel;
  }

  function ensureImmersiveViewport() {
    let viewport = document.getElementById("gwHereImmersiveViewport");
    if (viewport) return viewport;

    viewport = document.createElement("div");
    viewport.className = "gw-here-immersive-viewport is-3d";
    viewport.id = "gwHereImmersiveViewport";
    viewport.setAttribute("aria-label", "Immersive 3D Here viewport");
    viewport.hidden = true;
    document.body.append(viewport, hudCards);
    viewport.addEventListener("pointerdown", startHere3dDrag);
    viewport.addEventListener("pointermove", moveHere3dDrag);
    viewport.addEventListener("pointerup", endHere3dDrag);
    viewport.addEventListener("pointercancel", endHere3dDrag);
    if (interactions || walkModule) viewport.addEventListener("contextmenu", (event) => event.preventDefault());
    viewport.addEventListener("wheel", handleHere3dWheel, { passive: false });
    return viewport;
  }

  function syncHereMapClasses(mapEl) {
    if (!mapEl) return;
    const insetShows3d = !hereMap3dImmersed;
    mapEl.classList.toggle("is-3d", insetShows3d);
    mapEl.classList.toggle("is-immersed-inset", hereMap3dImmersed);
  }

  function arcPath(cx, cy, rOuter, rInner, startAngle, endAngle, explode = 0) {
    const mid = (startAngle + endAngle) / 2;
    const offX = Math.cos(mid) * explode;
    const offY = Math.sin(mid) * explode;
    const point = (r, a) => ({
      x: cx + offX + Math.cos(a) * r,
      y: cy + offY + Math.sin(a) * r
    });
    const p1 = point(rOuter, startAngle);
    const p2 = point(rOuter, endAngle);
    const p3 = point(rInner, endAngle);
    const p4 = point(rInner, startAngle);
    const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
    return [
      `M ${p1.x} ${p1.y}`,
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x} ${p2.y}`,
      `L ${p3.x} ${p3.y}`,
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x} ${p4.y}`,
      "Z"
    ].join(" ");
  }

  function keyForCell(cell) {
    if (!cell) return "";
    return cell.key || `${Math.floor(Number(cell.ix))},${Math.floor(Number(cell.iy))}`;
  }

  function boundsForCells(cells = []) {
    const normalized = (Array.isArray(cells) ? cells : [])
      .map((cell) => ({
        ix: Number(cell?.ix),
        iy: Number(cell?.iy)
      }))
      .filter((cell) => Number.isFinite(cell.ix) && Number.isFinite(cell.iy));

    if (!normalized.length) return null;

    return {
      minIx: Math.min(...normalized.map((cell) => Math.floor(cell.ix))),
      maxIx: Math.max(...normalized.map((cell) => Math.floor(cell.ix))),
      minIy: Math.min(...normalized.map((cell) => Math.floor(cell.iy))),
      maxIy: Math.max(...normalized.map((cell) => Math.floor(cell.iy)))
    };
  }

  function selectionKeySet(selection) {
    const cells = Array.isArray(selection?.cells) ? selection.cells : [];
    if (!cells.length) return null;
    return new Set(cells.map(keyForCell).filter(Boolean));
  }

  function selectionBounds(selectionOrBounds) {
    if (!selectionOrBounds) return null;
    if (selectionOrBounds.bounds) return selectionOrBounds.bounds;
    return selectionOrBounds;
  }

  function isCellSelected(item, selectedBounds, selectedKeys) {
    if (selectedKeys) return selectedKeys.has(keyForCell(item));
    return Boolean(
      selectedBounds &&
      item.ix >= selectedBounds.minIx &&
      item.ix <= selectedBounds.maxIx &&
      item.iy >= selectedBounds.minIy &&
      item.iy <= selectedBounds.maxIy
    );
  }

  function activeQuestTarget() {
    return window.GridWildQuestLayer?.getActiveQuest?.()?.__gwNormalizedTarget || null;
  }

  function overlappingNiches(bounds, features) {
    const layer = window.GridWildLocalNiches;
    if (features && layer?.isVisible?.() === false) return [];
    const niches = layer?.getNiches?.() || [];
    return niches
      .filter((niche) => !features || !layer.isDismissedNiche?.(niche))
      .map((niche) => ({
        niche,
        key: features && layer.nicheKey?.(niche),
        title: niche?.title || niche?.short_title || "Local niche",
        cells: (Array.isArray(niche?.grid_cell_ids) ? niche.grid_cell_ids : [])
          .map((key) => {
            const [ix, iy] = String(key).split(",").map(Number);
            return Number.isFinite(ix) && Number.isFinite(iy) ? { ix, iy } : null;
          })
          .filter(
            (cell) =>
              cell &&
              cell.ix >= bounds.minIx &&
              cell.ix <= bounds.maxIx &&
              cell.iy >= bounds.minIy &&
              cell.iy <= bounds.maxIy
          )
      }))
      .filter((entry) => entry.cells.length);
  }

  function patchTitle(patch) {
    return patch?.name || patch?.title || patch?.metadata?.title || "Untitled patch";
  }

  function normalizePatchRing(ring = []) {
    return (Array.isArray(ring) ? ring : [])
      .map((point) => ({
        lat: Number(point?.lat ?? point?.[0]),
        lng: Number(point?.lng ?? point?.lon ?? point?.[1])
      }))
      .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
  }

  function patchRings(patch) {
    const rings = Array.isArray(patch?.geometry?.rings) ? patch.geometry.rings : [];
    if (rings.length) return rings.map(normalizePatchRing).filter((ring) => ring.length >= 3);

    const boundary = normalizePatchRing(patch?.boundary || patch?.survey_geometry?.boundary || []);
    return boundary.length >= 3 ? [boundary] : [];
  }

  function latLngBoundsForRings(rings = []) {
    const points = (Array.isArray(rings) ? rings : [])
      .flat()
      .filter((point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng));
    if (!points.length) return null;

    return {
      minLat: Math.min(...points.map((point) => point.lat)),
      maxLat: Math.max(...points.map((point) => point.lat)),
      minLng: Math.min(...points.map((point) => point.lng)),
      maxLng: Math.max(...points.map((point) => point.lng))
    };
  }

  function latLngBoundsOverlap(a, b, pad = 0) {
    if (!a || !b) return false;
    if (b.getSouthWest) {
      b = { minLat: b.getSouth(), maxLat: b.getNorth(), minLng: b.getWest(), maxLng: b.getEast() };
    }
    return !(
      a.maxLat < b.minLat - pad ||
      a.minLat > b.maxLat + pad ||
      a.maxLng < b.minLng - pad ||
      a.minLng > b.maxLng + pad
    );
  }

  function hudLatLngBounds() {
    const leafletMap = typeof map !== "undefined" ? map : window.map;
    const bounds = leafletMap?.getBounds?.();
    if (!bounds?.getSouthWest || !bounds?.getNorthEast) return null;
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    if (![sw.lat, ne.lat, sw.lng, ne.lng].every((value) => Number.isFinite(Number(value)))) {
      return null;
    }
    return {
      minLat: Number(sw.lat),
      maxLat: Number(ne.lat),
      minLng: Number(sw.lng),
      maxLng: Number(ne.lng)
    };
  }

  function patch3dStatsText(patch) {
    const parts = [];
    if (patch?.is_home_patch) parts.push("Home");

    const source = patch?.source_label || patch?.source || "";
    if (source && !parts.length) parts.push(source);

    const distance = Number(patch?.distance_m);
    if (Number.isFinite(distance)) {
      parts.push(window.GridWildPatches?.formatDistance?.(distance) || `${Math.round(distance)} m`);
    }

    const unknowns = Number(patch?.subscription?.lastUnknownCount);
    if (patch?.subscription?.enabled === true && Number.isFinite(unknowns)) {
      parts.push(`${unknowns} unknown${unknowns === 1 ? "" : "s"}`);
    }

    const children = Array.isArray(patch?.child_patches) ? patch.child_patches.length : 0;
    if (children > 0) parts.push(`${children} child${children === 1 ? "" : "ren"}`);

    return parts.slice(0, 3).join(" / ") || "Patch";
  }

  function visiblePatch3dRows(renderBounds, options = {}) {
    if (window.GridWildPatches?.isVisible?.() === false) return [];
    const api = gridApi();
    const gridSizeM = Number(api?.gridSizeM) || 1;
    const hudBounds = options.latLngBounds || hudLatLngBounds();
    const seen = new Set();

    const saved = window.GridWildPatches?.getPatches?.() || [];
    const raised = hereMap3dImmersed && interactions?.raised();
    const previews = options.features ? window.GridWildPatches?.locationPatches?.previewed?.() || [] : [];
    return [raised, ...previews, ...saved]
      .filter((patch) => patch?.id && !seen.has(String(patch.id)) && seen.add(String(patch.id)))
      .map((patch) => {
        const latLngRings = patchRings(patch);
        if (hudBounds && !latLngBoundsOverlap(latLngBoundsForRings(latLngRings), hudBounds)) {
          return null;
        }

        const rings = latLngRings
          .map((ring) =>
            downsampleRing(ring)
              .map((point) => latLngToGridPoint(point, gridSizeM))
              .filter(Boolean)
          )
          .filter((ring) => ring.length >= 3);
        const points = rings.flat();
        const bounds = gridBoundsForPoints(points);
        if (!bounds || !boundsOverlap(bounds, renderBounds, 1.2)) return null;
        const center = centerForGridPoints(points);
        if (!center) return null;
        return {
          patch,
          rings,
          bounds,
          center
        };
      })
      .filter(Boolean);
  }

  function fogInfoForCell(key) {
    if (!(window.__gwState?.showFog ?? false)) return null;
    return window.GridWildFog?.getCellFogState?.(key) || null;
  }

  function hereHeatValue(metrics = {}) {
    const metric = window.__gwState?.heatMetric ?? "count";
    if (metric === "species") return Number(metrics.species) || 0;
    if (metric === "observers") return Number(metrics.observers) || 0;
    return Number(metrics.count) || 0;
  }

  function buildHereHeatZStats(cells = []) {
    if (window.__gwState?.heatZThresholdEnabled !== true) return null;

    const values = cells
      .map((item) => hereHeatValue(item?.metrics || {}))
      .filter((value) => value > 0);

    if (!values.length) return null;

    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance =
      values.reduce((sum, value) => {
        const d = value - mean;
        return sum + d * d;
      }, 0) / values.length;

    return {
      mean,
      sd: Math.sqrt(variance)
    };
  }

  function passesHereHeatZThreshold(value, stats) {
    if (window.__gwState?.heatZThresholdEnabled !== true || !stats) return true;

    const raw = Number(window.__gwState?.heatZThreshold);
    const threshold = Number.isFinite(raw) ? Math.max(-3, Math.min(3, raw)) : 0;
    const direction = window.__gwState?.heatZThresholdDirection === "below" ? "below" : "above";
    const z = stats.sd > 0 ? ((Number(value) || 0) - stats.mean) / stats.sd : 0;
    return direction === "below" ? z <= threshold : z >= threshold;
  }

  function hereHeatStyleForCell(item, stats) {
    const neutral = {
      fillColor: "rgb(239,230,211)",
      fillOpacity: 0.1,
      heatVisible: false
    };

    if ((window.__gwFilters?.showHeat ?? true) === false) return neutral;

    const metrics = item?.metrics || null;
    const heatValue = metrics ? hereHeatValue(metrics) : 0;
    if (!metrics || heatValue <= 0 || !passesHereHeatZThreshold(heatValue, stats)) {
      return neutral;
    }

    const style = item?.style || gridApi()?.metricsToFill?.(metrics) || null;
    if (!style) return neutral;

    return {
      fillColor: style.fillColor || neutral.fillColor,
      fillOpacity: Number(style.fillOpacity ?? neutral.fillOpacity),
      heatVisible: true
    };
  }

  function latLngToGridPoint(latlng, gridSizeM) {
    const leafletMap = typeof map !== "undefined" ? map : window.map;
    const leaflet = typeof L !== "undefined" ? L : window.L;
    if (!leafletMap?.options?.crs?.project || !Number.isFinite(gridSizeM) || gridSizeM <= 0)
      return null;

    const lat = Number(latlng?.lat ?? latlng?.[0]);
    const lng = Number(latlng?.lng ?? latlng?.lon ?? latlng?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const projected = leafletMap.options.crs.project(
      leaflet?.latLng ? leaflet.latLng(lat, lng) : { lat, lng }
    );
    if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return null;
    return {
      ix: projected.x / gridSizeM,
      iy: projected.y / gridSizeM
    };
  }

  function degToRad(value) {
    return (Number(value) || 0) * (Math.PI / 180);
  }

  function radToDeg(value) {
    return (Number(value) || 0) * (180 / Math.PI);
  }

  function normalizeDeg(value) {
    return (((Number(value) || 0) % 360) + 360) % 360;
  }

  function hereSkyLocation() {
    const gps = window.__gwLastUserLocation || null;
    const gpsLat = Number(gps?.lat);
    const gpsLng = Number(gps?.lng);
    if (Number.isFinite(gpsLat) && Number.isFinite(gpsLng)) {
      return {
        lat: gpsLat,
        lng: gpsLng,
        source: "gps"
      };
    }

    const center = (typeof map !== "undefined" ? map : window.map)?.getCenter?.();
    const lat = Number(center?.lat);
    const lng = Number(center?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return {
        lat,
        lng,
        source: "map"
      };
    }

    return {
      lat: 0,
      lng: 0,
      source: "fallback"
    };
  }

  function astroDays(date = new Date()) {
    const time = Number(date?.getTime?.());
    return (Number.isFinite(time) ? time : Date.now()) / 86400000 - 10957.5;
  }

  function rightAscension(eclipticLon, eclipticLat) {
    const obliquity = degToRad(23.4397);
    return Math.atan2(
      Math.sin(eclipticLon) * Math.cos(obliquity) - Math.tan(eclipticLat) * Math.sin(obliquity),
      Math.cos(eclipticLon)
    );
  }

  function declination(eclipticLon, eclipticLat) {
    const obliquity = degToRad(23.4397);
    return Math.asin(
      Math.sin(eclipticLat) * Math.cos(obliquity) +
        Math.cos(eclipticLat) * Math.sin(obliquity) * Math.sin(eclipticLon)
    );
  }

  function siderealTime(days, longitudeDeg) {
    const lw = degToRad(-longitudeDeg);
    return degToRad(280.16 + 360.9856235 * days) - lw;
  }

  function horizontalPosition(equatorial, location, days) {
    const phi = degToRad(location.lat);
    const hourAngle = siderealTime(days, location.lng) - equatorial.ra;
    const azimuthFromSouth = Math.atan2(
      Math.sin(hourAngle),
      Math.cos(hourAngle) * Math.sin(phi) - Math.tan(equatorial.dec) * Math.cos(phi)
    );
    const altitude = Math.asin(
      Math.sin(phi) * Math.sin(equatorial.dec) +
        Math.cos(phi) * Math.cos(equatorial.dec) * Math.cos(hourAngle)
    );

    return {
      azimuthDeg: normalizeDeg(radToDeg(azimuthFromSouth + Math.PI)),
      altitudeDeg: radToDeg(altitude)
    };
  }

  function solarCoordinates(days) {
    const meanAnomaly = degToRad(357.5291 + 0.98560028 * days);
    const equation =
      degToRad(1.9148) * Math.sin(meanAnomaly) +
      degToRad(0.02) * Math.sin(2 * meanAnomaly) +
      degToRad(0.0003) * Math.sin(3 * meanAnomaly);
    const perihelion = degToRad(102.9372);
    const eclipticLon = meanAnomaly + equation + perihelion + Math.PI;

    return {
      ra: rightAscension(eclipticLon, 0),
      dec: declination(eclipticLon, 0),
      eclipticLon
    };
  }

  function lunarCoordinates(days) {
    const meanLon = degToRad(218.316 + 13.176396 * days);
    const meanAnomaly = degToRad(134.963 + 13.064993 * days);
    const argumentLat = degToRad(93.272 + 13.22935 * days);
    const eclipticLon = meanLon + degToRad(6.289) * Math.sin(meanAnomaly);
    const eclipticLat = degToRad(5.128) * Math.sin(argumentLat);

    return {
      ra: rightAscension(eclipticLon, eclipticLat),
      dec: declination(eclipticLon, eclipticLat),
      eclipticLon,
      eclipticLat
    };
  }

  function hereSkyPhase(sunAltitudeDeg) {
    if (sunAltitudeDeg >= 6) return "day";
    if (sunAltitudeDeg >= -6) return "dusk";
    if (sunAltitudeDeg >= -12) return "deep-dusk";
    return "night";
  }

  function hereCelestialState(date = new Date(), location = hereSkyLocation()) {
    const days = astroDays(date);
    const sunCoords = solarCoordinates(days);
    const moonCoords = lunarCoordinates(days);
    const sun = horizontalPosition(sunCoords, location, days);
    const moon = horizontalPosition(moonCoords, location, days);
    const moonPhase = clamp(
      (1 - Math.cos(moonCoords.eclipticLon - sunCoords.eclipticLon)) / 2,
      0,
      1
    );
    const phase = hereSkyPhase(sun.altitudeDeg);

    return {
      location,
      month: Number.isInteger(previewMonth) && previewMonth >= 1 && previewMonth <= 12
        ? previewMonth : date.getMonth() + 1,
      phase,
      sun,
      moon,
      moonPhase
    };
  }

  function oddCellSpan(value, min, max) {
    const lo = Math.max(1, Math.round(Number(min) || 1));
    const hi = Math.max(lo, Math.round(Number(max) || lo));
    let span = Math.round(Number(value) || lo);
    if (span % 2 === 0) span += 1;
    if (span > hi) span = hi % 2 === 1 ? hi : hi - 1;
    if (span < lo) span = lo % 2 === 1 ? lo : lo + 1;
    return span;
  }

  function smoothStep01(value) {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function here3dHudFovState(selectedContext) {
    const baseCells = HERE_3D_CAMERA.baseViewCells;
    if (selectedContext) {
      return {
        spanCells: baseCells,
        scale: 1,
        coverageScale: 1,
        expanded: false
      };
    }

    const leafletMap = typeof map !== "undefined" ? map : window.map;
    const zoom = Number(leafletMap?.getZoom?.());
    const zoomRange = Math.max(0.1, HERE_3D_CAMERA.hudFovCloseZoom - HERE_3D_CAMERA.hudFovWideZoom);
    const t = Number.isFinite(zoom)
      ? clamp((HERE_3D_CAMERA.hudFovCloseZoom - zoom) / zoomRange, 0, 1)
      : 0;
    const eased = smoothStep01(t);
    const spanCells = oddCellSpan(
      baseCells + (HERE_3D_CAMERA.maxAutoViewCells - baseCells) * eased,
      baseCells,
      HERE_3D_CAMERA.maxAutoViewCells
    );
    const coverageScale = spanCells / baseCells;
    const cameraScale = clamp(
      1 + (coverageScale - 1) * HERE_3D_CAMERA.hudFovCameraScaleStrength,
      1,
      HERE_3D_CAMERA.hudFovMaxCameraScale
    );

    return {
      spanCells,
      scale: cameraScale,
      coverageScale,
      expanded: spanCells > baseCells
    };
  }

  function here3dFeatureTierFor(hudFov = here3dHudFovState(null)) {
    const spanCells = Number(hudFov?.spanCells) || HERE_3D_CAMERA.baseViewCells;
    if (spanCells <= HERE_3D_FEATURE_TIERS.close.maxSpanCells) {
      return HERE_3D_FEATURE_TIERS.close;
    }
    if (spanCells <= HERE_3D_FEATURE_TIERS.mid.maxSpanCells) {
      return HERE_3D_FEATURE_TIERS.mid;
    }
    return HERE_3D_FEATURE_TIERS.wide;
  }

  function here3dFrameFeatureTier(baseTier, options = {}) {
    if (!baseTier || options.largeFrame !== true) return baseTier;

    const policy = HERE_3D_FULLSCREEN_FEATURE_BUFFER[baseTier.id] || {};
    const boost = Number(policy.featureBoost) || 1;
    return {
      ...baseTier,
      maxHabitatFeatures: Math.round(baseTier.maxHabitatFeatures * boost),
      maxWaterFeatures: Math.round(baseTier.maxWaterFeatures * boost),
      maxLinearFeatures: Math.round(baseTier.maxLinearFeatures * boost),
      maxLinearSegments: Math.round(baseTier.maxLinearSegments * boost),
      maxHabitatPoints: Math.round(baseTier.maxHabitatPoints * Math.min(1.22, boost)),
      maxWaterPoints: Math.round(baseTier.maxWaterPoints * Math.min(1.2, boost))
    };
  }

  function expandCellBounds(bounds, padCells = 0) {
    const pad = Math.max(0, Math.round(Number(padCells) || 0));
    if (!bounds || pad <= 0) return bounds;
    return {
      minIx: Math.floor(Number(bounds.minIx)) - pad,
      maxIx: Math.ceil(Number(bounds.maxIx)) + pad,
      minIy: Math.floor(Number(bounds.minIy)) - pad,
      maxIy: Math.ceil(Number(bounds.maxIy)) + pad
    };
  }

  function squareBoundsAround(bounds, spanCells, options = {}) {
    const maxSpan = Number(options.maxSpanCells) || HERE_3D_CAMERA.maxAutoViewCells;
    const span = oddCellSpan(spanCells, 1, maxSpan);
    const radius = (span - 1) / 2;
    const cx = Math.round((Number(bounds.minIx) + Number(bounds.maxIx)) / 2);
    const cy = Math.round((Number(bounds.minIy) + Number(bounds.maxIy)) / 2);
    return {
      minIx: cx - radius,
      maxIx: cx + radius,
      minIy: cy - radius,
      maxIy: cy + radius
    };
  }

  function here3dRenderBoundsFor(
    bounds,
    selectedContext,
    hudFov = here3dHudFovState(selectedContext)
  ) {
    if (!bounds) return null;
    return hudFov.expanded ? squareBoundsAround(bounds, hudFov.spanCells) : bounds;
  }

  // Sample a wider ring from the HUD's local data without changing the camera,
  // the Here report/selection, or the area requested from the map services.
  function here3dHeatBounds(frame, selection, hudFov) {
    if (selection) return frame;
    const span = Math.max(31, hudFov.spanCells);
    // Keep the existing heat coverage curve and cap as the camera pulls back farther.
    const zoomOut = clamp((1 - hereMap3dZoom) / (1 - HERE_3D_CAMERA.fullHeatZoom), 0, 1);
    return squareBoundsAround(frame, span + zoomOut * 20);
  }

  function loadHereElevationCache() {
    if (hereElevationCacheLoaded) return;
    hereElevationCacheLoaded = true;

    try {
      const parsed = JSON.parse(localStorage.getItem(HERE_ELEVATION_STORAGE_KEY) || "null");
      const rows = Array.isArray(parsed?.entries) ? parsed.entries : [];
      const now = Date.now();

      for (const row of rows) {
        const key = String(row?.key || "");
        const elevationM = Number(row?.elevation_m);
        const fetchedAt = Number(row?.fetched_at);
        if (!key || !Number.isFinite(elevationM) || !Number.isFinite(fetchedAt)) continue;
        if (now - fetchedAt > HERE_ELEVATION_CACHE_TTL_MS) continue;
        hereElevationCache.set(key, {
          elevationM,
          fetchedAt,
          lastUsedAt: now
        });
      }
    } catch (err) {
      localStorage.removeItem(HERE_ELEVATION_STORAGE_KEY);
    }
  }

  function saveHereElevationCache() {
    loadHereElevationCache();

    try {
      const entries = Array.from(hereElevationCache.entries())
        .sort(
          (a, b) =>
            (b[1].lastUsedAt || b[1].fetchedAt || 0) - (a[1].lastUsedAt || a[1].fetchedAt || 0)
        )
        .slice(0, HERE_ELEVATION_MAX_CACHE_ENTRIES)
        .map(([key, entry]) => ({
          key,
          elevation_m: entry.elevationM,
          fetched_at: entry.fetchedAt
        }));

      localStorage.setItem(
        HERE_ELEVATION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          entries
        })
      );
    } catch (err) {
      // Terrain still renders flat if localStorage is unavailable.
    }
  }

  function gridPointToLatLng(ix, iy) {
    const api = gridApi();
    const leafletMap = typeof map !== "undefined" ? map : window.map;
    const leaflet = typeof L !== "undefined" ? L : window.L;
    const gridSizeM = Number(api?.gridSizeM) || 1;
    if (!leafletMap?.options?.crs?.unproject || !leaflet?.point) return null;
    const ll = leafletMap.options.crs.unproject(leaflet.point(ix * gridSizeM, iy * gridSizeM));
    if (!ll || !Number.isFinite(Number(ll.lat)) || !Number.isFinite(Number(ll.lng))) return null;
    return { lat: Number(ll.lat), lng: Number(ll.lng) };
  }

  function hereElevationSampleFor(ix, iy) {
    const q = HERE_ELEVATION_SAMPLE_CELLS;
    const sx = Math.round((Number(ix) || 0) / q) * q;
    const sy = Math.round((Number(iy) || 0) / q) * q;
    const key = `${sx},${sy}`;
    return { key, ix: sx, iy: sy };
  }

  function getHereElevationEntry(key) {
    loadHereElevationCache();
    const entry = hereElevationCache.get(key);
    if (!entry) return null;

    if (Date.now() - Number(entry.fetchedAt || 0) > HERE_ELEVATION_CACHE_TTL_MS) {
      hereElevationCache.delete(key);
      return null;
    }

    entry.lastUsedAt = Date.now();
    return entry;
  }

  function getHereElevationMeters(ix, iy) {
    const sample = hereElevationSampleFor(ix, iy);
    const entry = getHereElevationEntry(sample.key);
    return Number.isFinite(entry?.elevationM) ? entry.elevationM : null;
  }

  function addHereElevationSample(samples, ix, iy) {
    const sample = hereElevationSampleFor(ix, iy);
    if (samples.has(sample.key) || getHereElevationEntry(sample.key)) return sample;

    const ll = gridPointToLatLng(sample.ix, sample.iy);
    if (!ll) return sample;

    samples.set(sample.key, {
      ...sample,
      lat: ll.lat,
      lng: ll.lng
    });
    return sample;
  }

  function parseRetryAfterMs(value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;

    const dateMs = Date.parse(value || "");
    if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());

    return 0;
  }

  function scheduleHereElevationFlush(delayMs) {
    if (hereElevationTimer !== null || herePaused()) return;
    hereElevationTimer = setTimeout(
      () => {
        hereElevationTimer = null;
        flushHereElevationQueue();
      },
      Math.max(0, Number(delayMs) || 0)
    );
  }

  function flushHereElevationQueue() {
    if (herePaused() || hereElevationFetchInFlight || !hereElevationPending.size) return;
    const now = Date.now();
    const nextAllowedAt = Math.max(
      hereElevationDisabledUntil,
      hereElevationLastFetchAt + HERE_ELEVATION_MIN_FETCH_INTERVAL_MS
    );
    if (now < nextAllowedAt) {
      scheduleHereElevationFlush(nextAllowedAt - now);
      return;
    }

    const batch = Array.from(hereElevationPending.values()).slice(0, HERE_ELEVATION_MAX_BATCH);
    for (const point of batch) hereElevationPending.delete(point.key);
    if (!batch.length) return;

    hereElevationFetchInFlight = true;
    hereElevationLastFetchAt = now;

    fetch(HERE_ELEVATION_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify({
        points: batch.map((point) => ({
          key: point.key,
          lat: point.lat,
          lng: point.lng
        }))
      })
    })
      .then((resp) => {
        if (!resp.ok) {
          const err = new Error(`Elevation HTTP ${resp.status}`);
          err.status = resp.status;
          err.retryAfterMs = parseRetryAfterMs(resp.headers?.get?.("Retry-After"));
          throw err;
        }
        return resp.json();
      })
      .then((data) => {
        const now = Date.now();
        hereElevationRetryDelayMs = HERE_ELEVATION_RETRY_BASE_MS;
        for (const point of data?.points || []) {
          const key = String(point?.key || "");
          const elevationM = Number(point?.elevation_m);
          if (!key || !Number.isFinite(elevationM)) continue;
          hereElevationCache.set(key, {
            elevationM,
            fetchedAt: now,
            lastUsedAt: now
          });
        }
        saveHereElevationCache();
        scheduleRefresh(40);
      })
      .catch((err) => {
        const retryMs =
          err.status === 429
            ? Math.max(err.retryAfterMs || 0, hereElevationRetryDelayMs)
            : Math.min(HERE_ELEVATION_RETRY_BASE_MS, 1000 * 60 * 3);
        hereElevationDisabledUntil = Date.now() + retryMs;
        hereElevationRetryDelayMs = Math.min(
          HERE_ELEVATION_RETRY_MAX_MS,
          hereElevationRetryDelayMs * 2
        );
        if (err.status === 429) {
          console.info("GridWild elevation lookup is rate-limited; backing off.");
        } else {
          console.warn("GridWild elevation lookup failed:", err);
        }
      })
      .finally(() => {
        hereElevationFetchInFlight = false;
        if (hereElevationPending.size) {
          scheduleHereElevationFlush(
            Math.max(HERE_ELEVATION_MIN_FETCH_INTERVAL_MS, hereElevationDisabledUntil - Date.now())
          );
        }
      });
  }

  function queueHereElevationSamples(samples) {
    loadHereElevationCache();
    const now = Date.now();
    if (!samples?.size || now < hereElevationDisabledUntil || hereMap3dDrag) return;

    for (const point of samples.values()) {
      if (hereElevationPending.size >= HERE_ELEVATION_MAX_PENDING) break;
      if (!point?.key || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
      if (getHereElevationEntry(point.key)) continue;
      if (
        now - Number(hereElevationRequestedAt.get(point.key) || 0) <
        HERE_ELEVATION_REQUEST_COOLDOWN_MS
      )
        continue;
      hereElevationRequestedAt.set(point.key, now);
      hereElevationPending.set(point.key, point);
    }

    if (!hereElevationPending.size) return;
    scheduleHereElevationFlush(HERE_ELEVATION_QUEUE_DELAY_MS);
  }

  function collectHereElevationSamples(bounds, headingRad, origin) {
    const samples = new Map();
    const width = bounds.maxIx - bounds.minIx + 1;
    const height = bounds.maxIy - bounds.minIy + 1;
    const localStep = Math.max(4, Math.ceil(Math.max(width, height) / 4));
    const centerIx = (bounds.minIx + bounds.maxIx + 1) / 2;
    const centerIy = (bounds.minIy + bounds.maxIy + 1) / 2;

    for (let iy = bounds.minIy; iy <= bounds.maxIy; iy += localStep) {
      for (let ix = bounds.minIx; ix <= bounds.maxIx; ix += localStep) {
        addHereElevationSample(samples, ix + 0.5, iy + 0.5);
      }
    }

    [
      [bounds.minIx + 0.5, bounds.minIy + 0.5],
      [bounds.maxIx + 0.5, bounds.minIy + 0.5],
      [bounds.minIx + 0.5, bounds.maxIy + 0.5],
      [bounds.maxIx + 0.5, bounds.maxIy + 0.5],
      [centerIx, centerIy],
      [origin.ix + 0.5, origin.iy + 0.5]
    ].forEach((point) => addHereElevationSample(samples, point[0], point[1]));

    return { samples, ridgeBands: hereRidgeBands(headingRad, origin, samples) };
  }

  // Camera-only draws need grid coordinates, not a new elevation request list.
  function hereRidgeBands(headingRad, origin, samples, detailed = false) {
    const cos = Math.cos(headingRad);
    const sin = Math.sin(headingRad);
    const largeFrame = hereMap3dImmersed;
    const ringDistances = largeFrame ? [90, 220, 520, 1100] : [110, 300, 700];
    const sampleCounts = detailed ? (largeFrame ? [21, 25, 29, 33] : [15, 17, 21])
      : largeFrame ? [9, 11, 13, 15] : [7, 9, 11];
    const fovRad = (HERE_3D_CAMERA.fovDeg * Math.PI) / 180;
    const ridgeBands = [];

    ringDistances.forEach((forward, ringIndex) => {
      const count = sampleCounts[ringIndex] || 15;
      const bandSamples = [];
      const lateralMax = Math.tan(fovRad * 0.62) * forward;

      for (let i = 0; i < count; i++) {
        const t = count <= 1 ? 0 : (i / (count - 1)) * 2 - 1;
        const right = t * lateralMax;
        const dx = right * cos + forward * sin;
        const dy = -right * sin + forward * cos;
        const sample = detailed ? { ix: origin.ix + dx, iy: origin.iy + dy } : samples
          ? addHereElevationSample(samples, origin.ix + dx, origin.iy + dy)
          : hereElevationSampleFor(origin.ix + dx, origin.iy + dy);
        bandSamples.push(sample);
      }

      ridgeBands.push({
        ringIndex,
        distanceCells: forward,
        samples: bandSamples
      });
    });

    return ridgeBands;
  }

  function buildHereElevationModel(bounds, headingRad, cameraCell, centerCell, terrain, cachedOnly = false) {
    const origin = cameraCell ||
      centerCell || {
        ix: (bounds.minIx + bounds.maxIx) / 2,
        iy: (bounds.minIy + bounds.maxIy) / 2
      };
    const preview = ["localhost", "127.0.0.1"].includes(window.location.hostname) &&
      window.GridWildPreviewHeights;
    const relief = terrain && window.gridWildDetailedTerrain?.() && window.GridWildHereRelief;
    const request = relief && !preview && !document.hidden && (cachedOnly || here3dActive())
      ? relief.request(cachedOnly ? "survey" : "hud", origin, gridApi().gridSizeM) : null;
    const detailed = !!(relief && (preview || request?.source));
    const { samples, ridgeBands } = detailed
      ? { ridgeBands: hereRidgeBands(headingRad, origin, null, true) }
      : collectHereElevationSamples(bounds, headingRad, origin);
    if (!preview && !cachedOnly && !detailed && !request?.waiting) queueHereElevationSamples(samples);

    const read = preview ? preview(origin) : request?.source || getHereElevationMeters;
    const local = window.GridWildHereWorld.elevationSampler(detailed ? 4 : HERE_ELEVATION_SAMPLE_CELLS, read);
    // Sample distant profiles directly so orbiting cannot grow the local lattice indefinitely.
    const metersAt = detailed ? (x, y, fallback) =>
      Math.max(Math.abs(x - origin.ix), Math.abs(y - origin.iy)) > 200
        ? read(x, y) ?? fallback ?? null : local(x, y, fallback) : local;
    const originM = metersAt(origin.ix + 0.5, origin.iy + 0.5);
    const localElevations = [
      [origin.ix + 0.5, origin.iy + 0.5],
      [(bounds.minIx + bounds.maxIx + 1) / 2, (bounds.minIy + bounds.maxIy + 1) / 2],
      [bounds.minIx + 0.5, bounds.minIy + 0.5],
      [bounds.maxIx + 0.5, bounds.maxIy + 0.5],
      [bounds.minIx + 0.5, bounds.maxIy + 0.5],
      [bounds.maxIx + 0.5, bounds.minIy + 0.5]
    ]
      .map((point) => metersAt(point[0], point[1]))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    const baseM = Number.isFinite(originM)
      ? originM
      : localElevations.length
        ? localElevations[Math.floor(localElevations.length / 2)]
        : null;

    function zAt(ix, iy) {
      if (!Number.isFinite(baseM)) return 0;
      if (detailed) return relief.height(metersAt(ix, iy, baseM) - baseM,
        ix - origin.ix, iy - origin.iy);
      if (terrain) return terrain.height(metersAt(ix, iy, baseM) - baseM);
      const elevationM = metersAt(ix, iy);
      if (!Number.isFinite(elevationM)) return 0;
      return clamp(
        (elevationM - baseM) / HERE_ELEVATION_LOCAL_Z_SCALE_M,
        HERE_ELEVATION_LOCAL_Z_MIN,
        HERE_ELEVATION_LOCAL_Z_MAX
      );
    }

    return {
      baseM,
      metersAt,
      zAt,
      ridgeBands,
      detailed,
      simulated: !!preview,
      hasElevation: Number.isFinite(baseM)
    };
  }

  function here3dFrameSize(immersive = false) {
    if (!immersive) return { w: 220, h: 150 };

    const viewportW = Math.max(1, Number(window.innerWidth) || 390);
    const viewportH = Math.max(1, Number(window.innerHeight) || 720);
    const aspect = viewportW / viewportH;
    const shortSide = 260;
    return aspect >= 1
      ? { w: Math.round(shortSide * aspect), h: shortSide }
      : { w: shortSide, h: Math.round(shortSide / Math.max(0.2, aspect)) };
  }

  // Here owns the live data sources and camera controls. Both renderers and
  // tests can consume the same grid-space world without touching the HUD.
  function readHerePlayer(cell, heading) {
    if (!cell) return null;
    const avatar = window.GridWildAvatarRenderer?.getAvatarState?.();
    const equipment = {};
    for (const [slot, item] of Object.entries(avatar?.equipped || {})) {
      if (item?.id) equipment[slot] = item.id;
    }
    return {
      cell,
      heading: Number.isFinite(heading) ? heading : null,
      archetype: (["localhost","127.0.0.1"].includes(window.location.hostname) && window.GridWildPreviewAnimal) ||
        avatar?.character?.archetype || "naturalist",
      color: avatar?.color || "fern",
      icon: avatar?.baseIcon || "",
      equipment
    };
  }

  function buildHereScene(bounds, selectedContext, options) {
    const api = gridApi();
    if (!api) return null;

    const immersive = options.immersive === true;
    const largeFeatureFrame = immersive || hereMap3dImmersed;
    const hudFov = here3dHudFovState(selectedContext);
    const baseFeatureTier = here3dFeatureTierFor(hudFov);
    const featureTier = here3dFrameFeatureTier(baseFeatureTier, {
      largeFrame: largeFeatureFrame
    });
    const lightweightMotion = options.lightweightMotion === true || here3dUsesLightweightMotion();
    const renderBounds = here3dRenderBoundsFor(bounds, selectedContext, hudFov);
    const heatBounds = here3dHeatBounds(renderBounds, selectedContext, hudFov);
    const cells = api.cellsForBounds(heatBounds, { includeBounds: false, readMetrics: api.hereHeatMetrics });
    const selectedBounds = selectionBounds(selectedContext);
    const selectedKeys = (immersive && pannedSelection?.cellKeys) || selectionKeySet(selectedContext);
    const gridSizeM = Number(api.gridSizeM) || 1;
    const renderLatLngBounds = api.boundsToLatLngBounds?.(renderBounds) || null;
    const latitude = renderLatLngBounds?.getCenter?.().lat;
    const featureRenderBounds = largeFeatureFrame
      ? here3dFeatureBoundsFor(renderBounds, featureTier, { largeFrame: true })
      : heatBounds;
    // The distant apron uses only coarse terrain. Keep mesh density bounded
    // independently of the size of the heat grid and the feature request.
    const distance = immersive && !selectedContext && hereDistance;
    const limits = distance ? distanceProfile() : null;
    const groundBounds = expandCellBounds(featureRenderBounds, limits?.pad ?? 24);
    const distantArea = distance && api.boundsToLatLngBounds?.(groundBounds);
    const featureLatLngBounds =
      api.boundsToLatLngBounds?.(featureRenderBounds) || renderLatLngBounds;
    const userCell = api.currentUserCell?.();
    const centerCell = api.centerCell?.();
    const cameraCell = window.GridWildHereWorld.anchor(
      renderBounds, selectedContext, centerCell, userCell
    );
    const heading = window.GridWildCompass?.getState?.()?.heading;
    const headingDeg = options.walk?.yaw ?? ((Number.isFinite(heading) ? heading : 0) + hereMap3dYawOffsetDeg);
    const headingRad = (headingDeg * Math.PI) / 180;
    const state = hereCelestialState();
    if (["localhost", "127.0.0.1"].includes(window.location.hostname) && window.GridWildPreviewSky) {
      window.GridWildPreviewSky(state);
      state.phase = hereSkyPhase(state.sun.altitudeDeg);
    }
    const terrain = hereLook === "woodland" || hereLook === "diorama" ? null : window.GridWildHereTerrain;
    const elevationModel = buildHereElevationModel(
      renderBounds,
      headingRad,
      cameraCell,
      centerCell,
      terrain
    );
    const features = immersive && interactions && window.GridWildHereFeatures;
    const patchRows = visiblePatch3dRows(featureRenderBounds, {
      features,
      latLngBounds: featureLatLngBounds
    });
    const rawOsmFeatures =
      window.GridWildOsmFeaturesLayer?.getFeatures?.({
        includeDetail: true,
        includeClippedBasemapPolygons: true
      }) || {};
    const osmFeatures = stabilizeHere3dOsmFeatures(
      rawOsmFeatures,
      featureTier,
      featureLatLngBounds,
      {
        lightweightMotion,
        stableHold: hereMap3dImmersed
      }
    );
    const flags = window.__gwState || {};
    const layers = immersive && window.GridWildHereLayers;
    const showHeat = window.__gwFilters?.showHeat !== false;
    const coarse = layers && showHeat && flags.coarseHeatEnabled && layers.coarseHeat(
      api, cells, heatBounds, distance && groundBounds,
      window.getGridWildCoarseHeatState().savedBinSize, hereHeatStyleForCell, buildHereHeatZStats
    );
    const heatStats = coarse ? null : buildHereHeatZStats(cells);
    const fogReader = layers && flags.showFog && window.GridWildFogCanvas?.opacityReader?.();
    const fog = fogReader ? (_key, x, y) => ({ state: 0.34 * fogReader(x, y) }) : fogInfoForCell;
    const buildingBounds = featureTier.id === "wide"
      ? squareBoundsAround(renderBounds, 51)
      : featureRenderBounds;
    const nearby = api.boundsToLatLngBounds?.(expandCellBounds(buildingBounds, 2));
    const world = window.GridWildHereWorld.build({
      renderBounds,
      featureRenderBounds,
      groundBounds,
      gridSizeM,
      cameraCell,
      centerCell,
      player: readHerePlayer(userCell, heading),
      elevation: elevationModel,
      terrain,
      sky: state,
      atmosphere: window.GridWildHereAtmosphere,
      look: hereLook,
      seasons: options.walk && !vistaFrame ? window.GridWildHereSeasons : null,
      vegetation: window.GridWildHereVegetation,
      waterStyle: window.GridWildHereWater,
      clipAtlasLand: !!(options.walk && !vistaFrame && window.GridWildHereRipples),
      ribbon: window.GridWildHereRoads?.ribbon,
      roadRadius: window.GridWildHereRoads?.radiusCells,
      latitude,
      featureTier,
      expanded: hudFov.expanded,
      largeFrame: largeFeatureFrame,
      lightweightMotion,
      detailRadius: largeFeatureFrame
        ? HERE_3D_CAMERA.expandedDetailRadiusCells
        : HERE_3D_CAMERA.detailRadiusCells,
      linearRadius: largeFeatureFrame
        ? HERE_3D_CAMERA.expandedLinearDetailRadiusCells
        : HERE_3D_CAMERA.linearDetailRadiusCells,
      cells,
      heat: coarse?.heat || ((item) => hereHeatStyleForCell(item, heatStats)),
      selected: (item) => isCellSelected(item, selectedBounds, selectedKeys),
      fog,
      readPrior: (ix, iy) => window.GridWildOsmPriorsLayer?.getCell?.(ix, iy)?.osm || null,
      features: osmFeatures,
      crs: window.map?.options?.crs,
      toGrid: (point) => latLngToGridPoint(point, gridSizeM),
      inDistance: distantArea ? feature => here3dFeatureOverlapsLatLngBounds(feature, distantArea) : null,
      inArea(feature, building = false) {
        const area = building ? nearby : featureLatLngBounds;
        return !area || here3dFeatureOverlapsLatLngBounds(feature, area);
      },
      layers: {
        buildings: flags.showOsmBuildings !== false,
        roads: flags.showOsmRoads !== false,
        trails: flags.showOsmTrails !== false,
        water: flags.showOsmWater !== false,
        parks: flags.showOsmParks !== false
      },
      patches: patchRows.map((row) => ({
        ...row,
        title: patchTitle(row.patch),
        stats: patch3dStatsText(row.patch)
      })),
      questTarget: immersive && navigation && !selectedContext && activeQuestTarget()?.mode === "patch_polygon"
        ? null : activeQuestTarget(),
      questBounds: immersive && navigation && !selectedContext ? groundBounds : null,
      niches: lightweightMotion ? [] : overlappingNiches(renderBounds, features)
    });
    world.privateHeat = !!(window.__gwFilters?.onlyMe || window.GridWildPyriteLake?.isEnabled?.());
    if (showHeat && balanceHeat) world.heatLight = window.GridWildHereLandscape.heatLight(world.sky);
    if (balanceHeat && window.GridWildHereIlluminated) world.illuminated = window.GridWildHereIlluminated;
    if (layers) world.layers = layers.prepare(world, flags, showHeat);
    world.roadSurfaces = window.GridWildHereRoads?.prepare(gridSizeM, latitude, refineRoads);
    if (features) {
      world.features = features.prepare(world, point => latLngToGridPoint(point, gridSizeM), featureLatLngBounds);
    }
    if (distance) {
      world.distance = distance.prepare(world, {
        smooth: smoothDistance,
        limits,
        heatBounds,
        visit: showHeat ? coarse?.visit || api.visitCachedHeat : null,
        read(ix, iy) {
          const metrics = coarse ? null : (api.hereHeatMetrics || api.metricsForCell)(ix, iy, { requestMissingRecord: false });
          if (!metrics && !coarse) return null;
          const heat = coarse ? coarse.heat({ ix, iy }) : hereHeatStyleForCell({ metrics }, heatStats);
          if (!heat.heatVisible) return null;
          return { ix, iy, metrics, heat, fog: fog(api.cellKey(ix, iy), ix, iy)?.state };
        },
        clip: window.GridWildHereSvg.clipSegmentToCellBounds
      });
    }
    return {
      world,
      heading: Number.isFinite(heading) ? heading : 0,
      hudFov,
      view: hereCameraView(headingDeg, hudFov, immersive)
    };
  }

  // A planning scene deliberately has no live player, HUD selection, quests,
  // or heat requests. Shares public terrain tiles with the walking view.
  function surveyScene(center, span, rows, at = new Date()) {
    const api = gridApi();
    const gridSizeM = api.gridSizeM;
    const toGrid = point => latLngToGridPoint(point, gridSizeM);
    const cameraCell = toGrid(center);
    const x = Math.floor(cameraCell.ix), y = Math.floor(cameraCell.iy);
    const renderBounds = expandCellBounds({ minIx:x, maxIx:x, minIy:y, maxIy:y }, span);
    const area = api.boundsToLatLngBounds(renderBounds);
    const terrain = window.GridWildHereTerrain;
    loadHereElevationCache();
    function elevationForSurvey() {
      return buildHereElevationModel(renderBounds, 0, cameraCell, null, terrain, true);
    }
    const featureTier = HERE_3D_FEATURE_TIERS.close;
    const prepare = items => window.GridWildHereFeatures.prepare(
      { featureRenderBounds: renderBounds }, toGrid, area, items
    );
    const sky = hereCelestialState(at, center);
    function build(osm, elevation = elevationForSurvey()) {
      const world = window.GridWildHereWorld.build({
        renderBounds, featureRenderBounds: renderBounds, groundBounds: expandCellBounds(renderBounds, 20),
        gridSizeM, cameraCell, centerCell: null, player: null, terrain, elevation, sky,
        atmosphere: window.GridWildHereAtmosphere, look: hereLook, latitude: center.lat,
        vegetation: window.GridWildHereVegetation, waterStyle: window.GridWildHereWater,
        ribbon: window.GridWildHereRoads?.ribbon, roadRadius: window.GridWildHereRoads?.radiusCells,
        featureTier, expanded: true, largeFrame: true, lightweightMotion: false,
        detailRadius: HERE_3D_CAMERA.expandedDetailRadiusCells,
        linearRadius: HERE_3D_CAMERA.expandedLinearDetailRadiusCells,
        cells: [], features: here3dVisibleOsmFeatureGroups(osm || {}, featureTier),
        crs: window.map.options.crs, toGrid,
        inArea: feature => here3dFeatureOverlapsLatLngBounds(feature, area),
        layers: { buildings:true, roads:true, trails:true, parks:true, water:true },
        patches: [], questTarget: null, niches: []
      });
      world.features = prepare(rows);
      world.roadSurfaces = window.GridWildHereRoads?.prepare(gridSizeM, center.lat, refineRoads);
      return world;
    }
    return { area, build, prepare, elevationForSurvey,
      ridges: yaw => hereRidgeBands(degToRad(yaw), cameraCell, null, true) };
  }

  function hereOverviewTilt(zoom) {
    const { overviewStartZoom, minZoom, overviewTiltDeg } = HERE_3D_CAMERA;
    return overviewTiltDeg * smoothStep01((overviewStartZoom - zoom) / (overviewStartZoom - minZoom));
  }

  // Fade a manual overview adjustment out on the way back to the walking angle.
  function hereCameraPitch(tilt) {
    const { minPitchDeg, maxPitchDeg } = HERE_3D_CAMERA;
    const adjustment = hereOverviewAdjustment;
    const offset = adjustment ? adjustment.delta * Math.min(1, tilt / adjustment.tilt) : 0;
    return clamp(hereMap3dPitchDeg + tilt + offset, minPitchDeg, maxPitchDeg);
  }

  function hereCameraView(headingDeg, hudFov, immersive) {
    const { w, h } = here3dFrameSize(immersive);
    const manualZoom = clamp(hereMap3dZoom, HERE_3D_CAMERA.minZoom, HERE_3D_CAMERA.maxZoom);
    const pitchDeg = hereCameraPitch(hereOverviewTilt(manualZoom));
    // The HUD scale is already bounded. Only a deliberate zoom-out adds tilt.
    const composition = immersive && vistaFrame?.span && !window.__gwState?.lockToLocation &&
      hereLeafletMap().getZoom() === vistaFrame.zoom && manualZoom === vistaFrame.cameraZoom
      ? vistaFrame : null;
    const zoom = composition?.effectiveZoom ?? manualZoom / hudFov.scale;
    const screenScale = immersive ? Math.min(window.innerWidth / w, window.innerHeight / h) : null;
    const view = { w, h, headingDeg, pitchDeg, zoom, fovDeg: HERE_3D_CAMERA.fovDeg, classicBuildings, optimizeCamera, screenScale };
    if (adaptFraming && immersive && w > h) {
      // At walking zoom the normal horizon lands around one fifth of the
      // screen. Ease out of square framing, then expand sideways with width.
      const blend = smoothStep01((w / h - 1) / 0.5);
      const focal = h * ((0.5 / Math.tan(degToRad(view.fovDeg / 2))) * (1 - blend) + 0.86 * blend);
      view.fovDeg = 2 * Math.atan(w / (2 * focal)) * 180 / Math.PI;
      // Keep the explorer's feet above the camera button on short screens.
      view.targetRatio = clamp(1 - 119 / window.innerHeight, 0.5, 0.62);
    }
    if (composition) {
      // Preserve projection depth even when the original framing came from
      // a selection. Do not recreate the selection or change the tile budget.
      const last = composition.span - 1;
      view.cameraBounds = { minIx: 0, maxIx: last, minIy: 0, maxIy: last };
      if (composition.width === window.innerWidth && composition.height === window.innerHeight) {
        view.fovDeg = composition.fov;
        view.targetRatio = composition.targetRatio;
      }
    }
    return view;
  }

  // The optional backend owns one context across inset, expanded and immersed views.
  let terrainRenderer = null;
  let terrainScene = null;
  // Reference the current frame for on-demand postcards, including orbit frames.
  // The survey editor still receives just the camera snapshot.
  let immersiveCamera = null;
  let vistaFrame = null;
  const weatherArt = window.GridWildHereWeatherArt;
  let weatherSample;
  const weather = window.GridWildHereWeather?.create({
    get storage() { try { return window.sessionStorage; } catch { return null; } },
    onChange: ({ data, simulated }) => {
      window.dispatchEvent(new CustomEvent("gwWeatherState"));
      if (!weatherArt || weatherSample === data) return;
      weatherSample = data;
      if (walkSession && !vistaFrame && hereMap3dImmersed && !document.hidden) {
        if (simulated) walkSession.breezeStart = null;
        queueWalkFrame();
      }
    }
  });
  let weatherFocus = null;
  function pauseWeather() {
    weatherFocus = null;
    weather?.stop();
  }
  function syncWeather(force = false) {
    if (!weather) return;
    const focus = immersiveCamera?.view.walk?.focus;
    if (!focus || !hereMap3dImmersed || vistaFrame || document.hidden ||
        !window.gridWildLiveWeather?.() || window.GridWildSurveyDesigner?.isVisible?.())
      return pauseWeather();
    // Ignore orbit frames and sub-square GPS jitter. Recheck expiry on the existing sky tick.
    const ix = Math.floor(focus.ix), iy = Math.floor(focus.iy);
    if (!force && weatherFocus?.ix === ix && weatherFocus.iy === iy) return;
    weatherFocus = { ix, iy };
    weather.update(gridPointToLatLng(focus.ix, focus.iy), navigator.onLine !== false,
      window.GridWildPreviewWeather?.());
  }
  let beforeVista = null;
  function leaveVistaCamera() {
    if (beforeVista) {
      hereMap3dPitchDeg = beforeVista.pitch;
      hereMap3dZoom = beforeVista.zoom;
      hereOverviewAdjustment = beforeVista.adjustment;
      beforeVista = null;
    }
    vistaFrame = null;
  }
  function getSurveyCamera() {
    if (!hereMap3dImmersed || !immersiveCamera) return null;
    const { view, cameraCell, renderBounds } = immersiveCamera;
    const focus = view.walk?.focus || cameraCell;
    return {
      center: gridPointToLatLng(focus.ix, focus.iy),
      headingDeg: view.headingDeg,
      pitchDeg: view.pitchDeg,
      manualZoom: hereMap3dZoom,
      basePitch: view.basePitch ?? hereMap3dPitchDeg,
      fovDeg: view.fovDeg,
      span: view.cameraBounds ? view.cameraBounds.maxIx + 1 :
        Math.max(renderBounds.maxIx - renderBounds.minIx, renderBounds.maxIy - renderBounds.minIy) + 1,
      zoom: view.zoom,
      targetRatio: view.targetRatio ?? 0.62,
      focalPx: (view.w * view.screenScale) / (2 * Math.tan(degToRad(view.fovDeg / 2))),
      cameraBounds: { ...renderBounds }
    };
  }
  let insetScale = 0;
  let terrainDisabled = false;

  // Only the full-screen, unselected view owns a walking session. GPS and
  // compass providers are shared with the HUD. No polling or idle render loop.
  let walkSession = null;
  const batterySaver = conservePower && new URLSearchParams(window.location.search).get("battery3d") !== "off"
    ? walkModule?.createBatterySaver?.(window.navigator, queueWalkFrame) : null;
  let paintSession = null;
  // The report keeps its original cells when the Field Map moves the camera away.
  let pannedSelection = null;
  let fieldMapYaw = null;
  let walkFrame = null;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  reducedMotion?.addEventListener?.("change", () => {
    if (!walkSession) return;
    walkSession.gait?.cancel();
    scheduleHereMapOnlyRefresh();
  });

  function stopWalkCamera() {
    batterySaver?.stop();
    if (walkFrame !== null) cancelAnimationFrame(walkFrame);
    walkFrame = null;
    walkSession?.gait?.cancel();
    walkSession = null;
  }

  function motionPacer() {
    return terrainRenderer && !vistaFrame && walkSession?.pacer;
  }

  function renderCameraMotion(pacer) {
    const start = pacer && performance.now();
    renderHereMapOnlyForCurrentView({ motion: true, cameraOnly: true });
    if (pacer) pacer.record(performance.now() - start);
  }

  function queueWalkFrame() {
    if (paintSession || walkFrame !== null || !walkSession || document.hidden) return;
    walkFrame = requestAnimationFrame(function draw(now) {
      walkFrame = null;
      if (!walkSession || !hereMap3dImmersed || document.hidden || paintSession) return;
      // A pending touch draw will sample the latest walk pose and continue the animation.
      if (optimizeCamera && hereCameraFrame !== null) return;
      const pacer = motionPacer();
      const interval = terrainRenderer ? 40 : walkSession.view?.zoom < 0.65 ? 140 : 80;
      if (pacer ? !pacer.ready(now) : now - walkSession.lastPaint < interval) {
        queueWalkFrame();
        return;
      }
      renderCameraMotion(pacer);
    });
  }

  // Let the existing walk filter decide whether GPS actually moved the camera.
  // Accuracy can still change the visible ring while the explorer stands still.
  function updateWalkFix(session, now) {
    const fix = window.__gwLastUserLocation;
    if (!fix || session.fix === fix) return false;
    const showRadius = window.__gwState?.showGpsCircle;
    const radius = showRadius && Number.isFinite(fix.accuracyMeters) && fix.accuracyMeters > 0
      ? window.gridWildGpsRadius(fix.accuracyMeters) : 0;
    // Compare the displayed ring to the last drawn radius. Fractional changes
    // accumulate, and toggling the ring or losing accuracy still updates it.
    const radiusChanged = steadyGps
      ? Math.abs((session.radius || 0) - radius) >= 0.5
      : showRadius && session.fix?.accuracyMeters !== fix.accuracyMeters;
    session.fix = fix;
    const size = gridApi().gridSizeM;
    const meters = size * Math.cos(degToRad(fix.lat));
    const moved = session.motion.fix(latLngToGridPoint(fix, size), fix.accuracyMeters, meters, now,
      reducedMotion?.matches);
    if (moved || radiusChanged) session.radius = radius;
    return moved || radiusChanged;
  }

  function walkPose(enabled) {
    if (!enabled || !walkModule || document.hidden) {
      stopWalkCamera();
      return null;
    }
    const now = performance.now();
    const locked = window.__gwState?.lockToLocation === true;
    if (!walkSession) {
      const motion = walkModule.create({ classic: !smoothMotion, steady: steadyGps });
      motion.heading(window.GridWildCompass?.getState?.()?.heading, now, true);
      if (!locked && fieldMapYaw !== null) motion.look(fieldMapYaw);
      fieldMapYaw = null;
      walkSession = { motion, locked, lastPaint: now,
        pacer: smoothMotion && walkModule.createPacer(batterySaver?.active) };
    }
    if (!vistaFrame) batterySaver?.start();
    const session = walkSession;
    const { motion } = session;
    if (locked !== session.locked) {
      if (locked) motion.recenter();
      else motion.look(session.view?.headingDeg ?? 0);
      session.locked = locked;
    }
    updateWalkFix(session, now);
    const pose = motion.sample(now, reducedMotion?.matches);
    session.lastPaint = now;
    if (pose.active) queueWalkFrame();
    const following = locked && !!pose.point;
    const focus = following ? pose.point : latLngToGridPoint(hereLeafletMap().getCenter(), gridApi().gridSizeM);
    if (!focus) return null;
    if (!locked && !session.view) motion.look(pose.yaw);
    return { ...pose, following, focus };
  }

  function releaseHereTerrain() {
    terrainRenderer?.dispose();
    terrainRenderer = null;
    terrainScene = null;
  }

  function disableHereTerrain() {
    terrainDisabled = true;
    releaseHereTerrain();
    scheduleHereMapOnlyRefresh();
  }

  function onHereTerrainLoss(event) {
    // A context loss arrives between draws. Waiting for the scheduled refresh
    // would present an empty viewport. Reuse the last orbit pose immediately.
    const { host, lastDraw, controls } = terrainScene || {};
    const visible = lastDraw && host.contains(event.target);
    disableHereTerrain();
    if (visible) drawHereSvg(host, lastDraw, controls);
  }

  function drawHereSvg(host, scene, controls) {
    host.innerHTML = (scene ? window.GridWildHereSvg.render(scene.world, scene.view) : "") + controls;
  }

  function drawHereViewport3d(host, bounds, selection, immersive, cameraOnly) {
    const controls = immersive ? "" : renderHere3dControls();
    const backend = !terrainDisabled && window.GridWildHereWebGL;
    const walk = walkPose(immersive && !selection);
    if (walk?.following) {
      // Re-anchor the local scene at cell boundaries only. A bad raw GPS
      // fix must not pull the render bounds away from the filtered explorer.
      const ix = Math.floor(walk.point.ix), iy = Math.floor(walk.point.iy);
      bounds = { minIx: ix - HERE_RADIUS_CELLS, maxIx: ix + HERE_RADIUS_CELLS,
        minIy: iy - HERE_RADIUS_CELLS, maxIy: iy + HERE_RADIUS_CELLS };
    }
    let scene;
    // Keep the prepared mesh within one cell of the filtered GPS position.
    // Data changes and explicit refreshes always bypass this reuse.
    const buffered = bufferWalk && walk?.following && backend && !vistaFrame && terrainScene?.view.walk?.following;
    const sameFrame = buffered && walkModule.withinApron
      ? walkModule.withinApron(terrainScene.minIx, terrainScene.minIy, bounds.minIx, bounds.minIy)
      : terrainScene?.minIx === bounds.minIx && terrainScene?.minIy === bounds.minIy;
    if ((backend || walk) && cameraOnly && sameFrame && terrainScene?.host === host &&
        terrainScene.large === hereMap3dImmersed && terrainScene.selection === selection) {
      const { world, heading, hudFov } = terrainScene;
      const view = hereCameraView(walk?.yaw ?? (heading + hereMap3dYawOffsetDeg), hudFov, immersive);
      let elevation = world.elevation;
      if (elevation.hasElevation && (!optimizeCamera || view.headingDeg !== terrainScene.view.headingDeg)) {
        const radians = view.headingDeg * Math.PI / 180;
        const ridgeBands = optimizeCamera || elevation.detailed
          ? hereRidgeBands(radians, world.cameraCell, null, elevation.detailed)
          : collectHereElevationSamples(world.renderBounds, radians, world.cameraCell).ridgeBands;
        elevation = { ...elevation, ridgeBands };
      }
      const detail = { ...world.detail, lightweightMotion: !walk || walk.active || here3dUsesLightweightMotion() };
      scene = { world: { ...world, elevation, detail }, view };
      if (buffered) {
        const api = gridApi();
        scene.world.centerCell = api.centerCell?.() || world.centerCell;
        if (world.player) scene.world.player = { ...world.player, cell: api.currentUserCell?.() || world.player.cell };
      }
    } else {
      if (immersive) cancelWakeDataRefresh();
      scene = buildHereScene(bounds, selection, { immersive, walk });
      terrainScene = (backend || walk) && scene ? { ...scene, host, large: hereMap3dImmersed,
        minIx: bounds.minIx, minIy: bounds.minIy, selection } : null;
      // A boundary crossing rebuilds the world mid-stride. Draw that frame
      // with the same detail as its neighbors, keeping the full scene for rest.
      if (scene && walk?.active && motionPacer() && !scene.world.detail.lightweightMotion) {
        const detail = { ...scene.world.detail, lightweightMotion: true };
        scene.world = { ...scene.world, detail };
      }
    }
    if (!immersive && scene && window.GridWildHereLabels) {
      // The mobile inset is much narrower than the 220-unit viewBox.
      // Resize triggers a full refresh, so orbit frames can reuse this scale.
      if (!cameraOnly || !insetScale) insetScale = host.clientWidth / scene.view.w;
      scene.view.screenScale = insetScale;
    }
    if (walk && scene) {
      // Apply once before drawing, picking, Field Map and survey handoff.
      // The inset, explicit selections and saved Vistas keep their own cameras.
      if (!vistaFrame && walkingFraming)
        walkingFraming.apply(scene.view, hereMap3dZoom, hereOverviewTilt(hereMap3dZoom),
          window.GridWildPreviewCamera?.());
      scene.view.walk = walk;
      scene.view.batterySaver = !vistaFrame && !!batterySaver?.active();
      if (!vistaFrame && window.GridWildHereGait && window.GridWildHereCharacter?.gesture) {
        walkSession.gait ||= window.GridWildHereGait.create(frame => {
          if (frame && (document.hidden || reducedMotion?.matches || paintSession ||
              hereMap3dDrag || !hereMap3dImmersed || vistaFrame)) return false;
          return window.GridWildHereCharacter.gesture(host, immersiveCamera?.world?.player, frame);
        });
        walk.gait = walkSession.gait.update(walk, !reducedMotion?.matches && !document.hidden && !paintSession);
      } else walkSession.gait?.cancel();
      if (!vistaFrame && window.GridWildHereGrounding) scene.view.grounding = true;
      if (!vistaFrame && window.GridWildHereAerial) scene.view.aerial = true;
      if (!vistaFrame && scene.world.vegetation && window.GridWildHereFoliage) scene.view.foliage = true;
      if (!vistaFrame && scene.world.waterArt && window.GridWildHereRipples) scene.view.ripples = true;
      if (!vistaFrame && window.GridWildHereStreetscape) scene.view.streetscape = true;
      const ambient = !vistaFrame && !selection && window.GridWildHereAmbient;
      if (scene.view.foliage || scene.view.ripples || ambient || weatherArt) {
        scene.view.breezeMs = walkModule.breezeElapsed(walkSession, performance.now(),
          walk.active || here3dUsesLightweightMotion() || scene.world.detail.lightweightMotion ||
          scene.view.batterySaver || reducedMotion?.matches || document.hidden ||
          window.gridWildNatureMotion?.() === false);
      }
      if (retainGeometry && !vistaFrame && backend) scene.view.retainGeometry = true;
      if (cullOffscreen && !vistaFrame && backend) scene.view.cullOffscreen = true;
      if (gpuHorizon && !vistaFrame && backend) scene.view.gpuHorizon = true;
      if (motionPacer()) {
        scene.view.reuseBuildingHeights = true;
        scene.view.reduceDecoration = walkSession.pacer.limited && (walk.active || here3dUsesLightweightMotion());
      }
      walkSession.view = scene.view;
    }
    if (immersive && scene) {
      const { cameraCell, renderBounds } = scene.world;
      immersiveCamera = { view: scene.view, world: scene.world, cameraCell, renderBounds };
      syncWeather();
      if (walk && !vistaFrame && !selection) {
        if (weatherSample && weatherArt && scene.world.atmosphere)
          scene.view.weather = weatherArt.plan(weatherSample, scene.view.headingDeg);
        const ambient = window.GridWildHereAmbient;
        if (ambient && scene.view.breezeMs != null && !paintSession &&
            (!scene.view.weather?.shelter || window.GridWildPreviewAmbient))
          scene.view.ambient = ambient.plan(walkSession, scene.world, scene.view, window.GridWildPreviewAmbient,
            window.GridWildHereWildlife, gridApi()?.cachedSquareMetadata);
      }
      window.GridWildOverviewMap?.showHereView?.(scene);
    }
    if (immersive && scene && !selection) scene.view.obstructions = window.GridWildHereObstructions;
    if (immersive && navigation) {
      if (selection || !scene) navigation.stop();
      else scene.view.navigation = navigation.frame(scene.world, scene.view);
    }
    if (immersive && interactions && scene) scene.view.interactive = interactions.frame(host, scene);
    if (immersive && discovery) {
      if (selection || !scene) discovery.stop();
      else scene.view.discovery = discovery.frame(scene.world, scene.view);
    }
    if (immersive && presence) {
      if (selection || !scene) presence.stop();
      else {
        presence.frame(host, scene);
        scene.view.presence = presence;
      }
    }
    if (backend && scene) {
      try {
        terrainRenderer ||= backend.create(onHereTerrainLoss);
        if (terrainRenderer) {
          terrainRenderer.draw(host, scene, controls);
          terrainScene.lastDraw = scene;
          terrainScene.controls = controls;
          return;
        }
      } catch (error) {
        console.warn("Here switched to SVG", error);
      }
      disableHereTerrain();
    }
    drawHereSvg(host, scene, controls);
  }

  function renderImmersionIcon() {
    return `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M8.5 3.8H4v4.7"></path>
        <path d="M4 3.8l6.4 6.4"></path>
        <path d="M15.5 20.2H20v-4.7"></path>
        <path d="M20 20.2l-6.4-6.4"></path>
      </svg>
    `;
  }

  function renderHere3dControls() {
    const immersionLabel = hereMap3dImmersed ? "Restore top-down HUD" : "Immerse 3D viewport";
    return `
      <button class="gw-here-map-immerse${hereMap3dImmersed ? " is-on" : ""}" type="button" data-here-3d-immerse aria-pressed="${hereMap3dImmersed ? "true" : "false"}" aria-label="${immersionLabel}" title="${immersionLabel}">${renderImmersionIcon()}</button>
      <div class="gw-here-3d-controls" aria-label="3D view rotation controls">
        <button class="gw-here-3d-control" type="button" data-here-3d-rotate="-22.5" aria-label="Rotate view left" title="Rotate left">‹</button>
        <button class="gw-here-3d-control" type="button" data-here-3d-reset aria-label="Reset 3D rotation" title="Reset rotation">•</button>
        <button class="gw-here-3d-control" type="button" data-here-3d-rotate="22.5" aria-label="Rotate view right" title="Rotate right">›</button>
      </div>
    `;
  }

  function drawHereMaps(mapEl, bounds, selection, cameraOnly = false) {
    // The puck hides the whole panel. Rebuild the inset only when it reopens.
    if (!hereMap3dImmersed || !mapEl.closest("[hidden]")) {
      syncHereMapClasses(mapEl);
      if (!hereMap3dImmersed) {
        drawHereViewport3d(mapEl, bounds, selection, false, cameraOnly);
      } else {
        // The report sits over the full-screen world. Keep a single live map.
        mapEl.innerHTML = standalone3d ? "" : renderHere3dControls();
      }
    }
    syncHereImmersiveViewport(bounds, selection, cameraOnly);
  }

  function taxonDisplayName(name) {
    return window.GridWildTaxonomy?.displayName?.("iconic_taxon", name) || name || "Unknown";
  }

  function makeTaxonomyTree(record) {
    const root = {
      name: "Life",
      rank: "root",
      path: "root",
      weight: 0,
      genusNames: new Set(),
      rows: [],
      children: new Map()
    };

    const rows = Array.isArray(record?.genera) ? record.genera : [];

    function child(parent, rank, name) {
      const label = name || "Unknown";
      const key = `${rank}:${label}`;
      if (!parent.children.has(key)) {
        parent.children.set(key, {
          name: label,
          rank,
          path: `${parent.path}/${encodeURIComponent(key)}`,
          weight: 0,
          genusNames: new Set(),
          rows: [],
          children: new Map()
        });
      }
      return parent.children.get(key);
    }

    for (const row of rows) {
      const count = Math.max(0, Number(row?.count) || 0);
      if (count <= 0) continue;

      const genus = row?.genus_name || "Unknown";
      const parts = [
        ["iconic_taxon", row?.iconic_taxon_name || "Unknown"],
        ["order", row?.order_name || "Unknown"],
        ["family", row?.family_name || "Unknown"],
        ["genus", genus]
      ];

      let node = root;
      node.weight += count;
      node.rows.push(row);
      if (genus !== "Unknown") node.genusNames.add(genus);

      for (const [rank, name] of parts) {
        node = child(node, rank, name);
        node.weight += count;
        node.rows.push(row);
        if (genus !== "Unknown") node.genusNames.add(genus);
      }
    }

    function finalize(node) {
      return {
        ...node,
        genusCount: node.genusNames.size,
        children: Array.from(node.children.values())
          .map(finalize)
          .sort(
            (a, b) =>
              b.weight - a.weight || b.genusCount - a.genusCount || a.name.localeCompare(b.name)
          )
      };
    }

    return finalize(root);
  }

  function findPieNode(node, path) {
    if (!node) return null;
    if (node.path === path) return node;
    for (const child of node.children || []) {
      const found = findPieNode(child, path);
      if (found) return found;
    }
    return null;
  }

  function currentPieNode() {
    return findPieNode(herePieState.tree, herePieState.currentPath) || herePieState.tree;
  }

  function resetPieState(record, signature) {
    herePieState.signature = signature;
    herePieState.record = record;
    herePieState.tree = makeTaxonomyTree(record);
    herePieState.currentPath = "root";
    herePieState.pathStack = [];
  }

  function renderPie() {
    const node = currentPieNode();
    const counts = (node?.children || []).filter((child) => Number(child.weight) > 0).slice(0, 10);

    if (!counts.length) {
      return `
        <svg viewBox="0 0 220 160" role="img" aria-label="No taxa data" data-pie-back="true">
          <text x="110" y="74" text-anchor="middle" font-size="12" font-weight="850" fill="rgba(239,230,211,0.72)">No taxa yet</text>
          <text x="110" y="92" text-anchor="middle" font-size="10" fill="rgba(239,230,211,0.48)">selected cells are quiet</text>
        </svg>
      `;
    }

    const total = counts.reduce((sum, item) => sum + item.weight, 0) || 1;
    const cx = 75;
    const cy = 80;
    const rOuter = 50;
    const rInner = 22;
    let cursor = -Math.PI / 2;
    const slices = counts
      .map((item, index) => {
        const angle = (item.weight / total) * Math.PI * 2;
        const start = cursor;
        const end = cursor + angle;
        cursor = end;
        const color = TAXON_COLORS[index % TAXON_COLORS.length];
        const mid = (start + end) / 2;
        const lx = cx + Math.cos(mid) * 78;
        const ly = cy + Math.sin(mid) * 58;
        const pct = Math.round((item.weight / total) * 100);
        const label = taxonDisplayName(item.name);
        const canZoom = (item.children || []).length > 0;
        return `
        <g class="gw-here-pie-slice" data-pie-path="${esc(item.path)}" data-can-zoom="${canZoom ? "true" : "false"}">
          <title>${esc(label)} - ${item.weight} obs - ${item.genusCount} genera</title>
          <path d="${arcPath(cx, cy, rOuter, rInner, start, end, 3.5)}" fill="${color}" stroke="rgba(255,255,255,0.82)" stroke-width="1.2"></path>
          ${pct >= 9 ? `<text x="${lx}" y="${ly}" text-anchor="middle" font-size="9" font-weight="850" fill="rgba(239,230,211,0.88)">${esc(label)}</text>` : ""}
        </g>
      `;
      })
      .join("");

    const legend = counts
      .slice(0, 4)
      .map((item, index) => {
        const label = taxonDisplayName(item.name);
        return `
        <g transform="translate(142 ${38 + index * 22})">
          <rect x="0" y="-8" width="8" height="8" rx="2" fill="${TAXON_COLORS[index % TAXON_COLORS.length]}"></rect>
          <text x="13" y="-2" font-size="9.5" font-weight="800" fill="rgba(239,230,211,0.82)">${esc(label)}</text>
          <text x="13" y="10" font-size="8.5" fill="rgba(239,230,211,0.52)">${item.weight} obs</text>
        </g>
      `;
      })
      .join("");

    const centerLabel = node?.rank === "root" ? "Taxa" : taxonDisplayName(node.name);
    return `
      <svg viewBox="0 0 220 160" role="img" aria-label="Taxa pie chart">
        <rect x="0" y="0" width="220" height="160" fill="transparent" data-pie-back="true"></rect>
        ${slices}
        <circle cx="${cx}" cy="${cy}" r="${rInner - 2}" fill="rgba(20,17,15,0.94)" stroke="rgba(240,209,138,0.18)"></circle>
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="10.5" font-weight="950" fill="#f0d18a">${esc(centerLabel).slice(0, 16)}</text>
        <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="8.5" fill="rgba(239,230,211,0.55)">${node.weight} obs</text>
        ${legend}
      </svg>
    `;
  }

  function formatCommonName(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    return raw
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  function genusCommonName(genus) {
    const rec = window.GridWildGenusCodex?.genera?.[genus];
    return formatCommonName(
      rec?.common || window.GridWildTaxonomy?.displayName?.("genus", genus) || ""
    );
  }

  function taxonListLabel(row) {
    const genus = row?.genus || row?.genus_name || "Unknown";
    const common = genusCommonName(genus);
    if (common && common !== genus) {
      return { main: common, sub: genus };
    }

    return { main: genus, sub: "" };
  }

  function scaledListFontSize(count, maxCount, minPx = 10, maxPx = 13) {
    const value = Math.max(0, Number(count) || 0);
    const max = Math.max(1, Number(maxCount) || 1);
    const t = Math.sqrt(value / max);
    return (minPx + (maxPx - minPx) * t).toFixed(1);
  }

  function inlineComma(index, total) {
    return index < total - 1 ? `<span class="gw-here-inline-comma">, </span>` : "";
  }

  function aggregateGeneraFromRows(rows) {
    const byGenus = new Map();

    for (const row of rows) {
      const genus = row?.genus_name;
      if (!genus || genus === "Unknown") continue;
      const count = Number(row?.count) || 0;
      if (count <= 0) continue;

      if (!byGenus.has(genus)) {
        byGenus.set(genus, {
          genus,
          count: 0,
          family: row?.family_name || "",
          order: row?.order_name || "",
          iconic: row?.iconic_taxon_name || ""
        });
      }

      byGenus.get(genus).count += count;
    }

    return Array.from(byGenus.values());
  }

  function normalizeHereListView(value) {
    return HERE_LIST_VIEWS.some((option) => option.id === value) ? value : "common";
  }

  function renderHereListSwitcher() {
    const activeView = normalizeHereListView(hereListView);
    return `
      <div class="gw-here-list-switch" role="radiogroup" aria-label="Here detail list">
        ${HERE_LIST_VIEWS.map((option) => {
          const checked = option.id === activeView ? "checked" : "";
          return `
            <label class="gw-here-list-option" for="gwHereListView_${esc(option.id)}">
              <input id="gwHereListView_${esc(option.id)}" type="radio" name="gwHereListView" value="${esc(option.id)}" ${checked}>
              <span class="gw-here-list-pill">${esc(option.label)}</span>
            </label>
          `;
        }).join("")}
      </div>
    `;
  }

  function currentTaxaListContext() {
    const node = currentPieNode();
    const genera = aggregateGeneraFromRows(node?.rows || []);
    const common = genera
      .slice()
      .sort((a, b) => b.count - a.count || a.genus.localeCompare(b.genus))
      .slice(0, 5);
    const commonNames = new Set(common.map((row) => row.genus));
    let rare = genera
      .filter((row) => !commonNames.has(row.genus))
      .sort((a, b) => a.count - b.count || a.genus.localeCompare(b.genus))
      .slice(0, 5);

    if (!rare.length) {
      rare = genera
        .slice()
        .sort((a, b) => a.count - b.count || a.genus.localeCompare(b.genus))
        .slice(0, 5);
    }

    const nodeLabel = node?.rank === "root" ? "" : ` - ${taxonDisplayName(node.name)}`;
    const taxaMaxCount = Math.max(...genera.map((row) => Number(row.count) || 0), 1);

    return { common, genera, nodeLabel, rare, taxaMaxCount };
  }

  function renderTaxaSection(title, rows, context) {
    return `
      <div class="gw-here-taxa-group">
        <div class="gw-here-taxa-heading">${title}${esc(context.nodeLabel)}</div>
        <div class="gw-here-inline-list">
        ${rows
          .map((row, index) => {
            const label = taxonListLabel(row);
            const titleText = label.sub ? `${label.main} (${label.sub})` : label.main;
            const fontSize = scaledListFontSize(row.count, context.taxaMaxCount);
            const isOpening = row.genus === hereCodexOpeningGenus;
            return `
            <span class="gw-here-inline-item" style="font-size:${fontSize}px">
              <button class="gw-here-inline-link${isOpening ? " is-loading" : ""}" type="button" data-genus="${esc(row.genus)}" title="${esc(titleText)} - ${esc(row.family || row.order || row.iconic || row.genus)}"${isOpening ? ' aria-busy="true" disabled' : ""}><span>${esc(label.main)}</span>${isOpening ? '<span class="gw-here-inline-spinner" aria-hidden="true"></span>' : ""}</button>
              <span class="gw-here-inline-count">${row.count}</span>${inlineComma(index, rows.length)}
            </span>
          `;
          })
          .join("")}
        </div>
      </div>
    `;
  }

  function renderTaxaList(view = "common") {
    const context = currentTaxaListContext();
    if (!context.genera.length) {
      if (window.GridWildRegions?.coverage?.(herePieState.taxaContext?.bounds) === "missing")
        return '<div class="gw-here-taxa-heading">Open Offline regions on Wi-Fi to save genus details here.</div>';
      return `<div class="gw-here-taxa-heading">No genus-level taxa in this context</div>`;
    }

    if (view === "rare") {
      return renderTaxaSection("Rare taxa", context.rare, context);
    }

    return renderTaxaSection("Common taxa", context.common, context);
  }

  function renderTopObserversList(record, observerDict) {
    const rows = (Array.isArray(record?.top_observers) ? record.top_observers : [])
      .filter((row) => (Number(row?.observer_id) || row?.observer_login) && Number(row?.count) > 0)
      .sort(
        (a, b) =>
          Number(b.count) - Number(a.count) ||
          Number(b.species) - Number(a.species) ||
          String(a.observer_login || a.observer_id || "").localeCompare(
            String(b.observer_login || b.observer_id || "")
          )
      )
      .slice(0, 5);

    if (!rows.length) {
      return `
        <div class="gw-here-taxa-group">
          <div class="gw-here-taxa-heading">Top observers</div>
          <div class="gw-here-taxa-heading">No observer leaderboard for this context</div>
        </div>
      `;
    }

    const api = gridApi();
    const maxCount = Math.max(...rows.map((row) => Number(row.count) || 0), 1);

    return `
      <div class="gw-here-taxa-group">
        <div class="gw-here-taxa-heading">Top observers</div>
        <div class="gw-here-inline-list">
        ${rows
          .map((row, index) => {
            const observerId = Number(row.observer_id);
            const meta =
              Number.isFinite(observerId) && observerId > 0
                ? api?.observerMeta?.(observerDict, observerId) || {}
                : {};
            const login = row.observer_login || meta.login || `user ${observerId}`;
            const name = row.observer_name || meta.name || "";
            const count = Number(row.count) || 0;
            const species = Number(row.species) || 0;
            const fontSize = scaledListFontSize(count, maxCount, 9.8, 12.8);
            const url =
              row.observer_url ||
              (login && !login.startsWith("user ")
                ? `https://www.inaturalist.org/people/${encodeURIComponent(login)}`
                : "");

            return `
            <span class="gw-here-inline-item" style="font-size:${fontSize}px" title="${esc(name || login)}">
              ${
                url
                  ? `
                <a class="gw-here-inline-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation();">@${esc(login)}</a>
              `
                  : `
                <span class="gw-here-inline-link">@${esc(login)}</span>
              `
              }
              <span class="gw-here-inline-count">${count}${species ? `/${species} spp` : ""}</span>${inlineComma(index, rows.length)}
            </span>
          `;
          })
          .join("")}
        </div>
      </div>
    `;
  }

  function renderActiveContextList() {
    const activeView = normalizeHereListView(hereListView);
    if (activeView === "rare") return renderTaxaList("rare");
    if (activeView === "observers") {
      return renderTopObserversList(herePieState.record, herePieState.observerDict);
    }
    return renderTaxaList("common");
  }

  function renderContextLists(previewNote = "", bodyHtml = null) {
    const body = bodyHtml == null ? renderActiveContextList() : bodyHtml;
    return `
      ${renderHereListSwitcher()}
      <div class="gw-here-list-body">
        ${previewNote}${body}
      </div>
      ${bodyHtml == null ? `<div class="gw-here-guide-actions">
        ${herePieState.record?.genera?.length ? `<button type="button" class="gw-here-discover" ${hereCodexOpeningGenus ? "disabled" : ""}>${hereCodexOpeningGenus === "*" ? "Reading…" : "Discover nearby"}</button>` : ""}
        <button type="button" class="gw-here-key" aria-label="Open identification key for this area">ID key</button>
      </div>` : ""}
    `;
  }

  function contextCells(bounds, selection = null) {
    const api = gridApi();
    const selectedCells = Array.isArray(selection?.cells) ? selection.cells : [];
    const me = window.GridWildMeOverlayFilter;
    // The selection can outlive both a filter change and a sign-out.
    if (selectedCells.length && (me?.isActive() ||
        selectedCells.some(cell => cell.metrics?.source === "personal_atlas"))) {
      const read = me?.isActive() ? me.cellReader() : api.metricsForCell;
      return selectedCells.map(({ ix, iy }) => ({ metrics: read(ix, iy) }));
    }
    return selectedCells.length ? selectedCells : api?.cellsForBounds?.(bounds) || [];
  }

  function summarizeCells(bounds, selection = null) {
    const cells = contextCells(bounds, selection);
    return cells.reduce(
      (acc, cell) => {
        const m = cell.metrics || {};
        const count = Number(m.count) || 0;
        acc.obs += count;
        acc.species += Number(m.species) || 0;
        if (count > 0) acc.active++;
        return acc;
      },
      { cells: cells.length, active: 0, obs: 0, species: 0 }
    );
  }

  function summarizeTaxaRecord(record, fallback = {}) {
    const metrics = record?.__metrics || null;
    if (!metrics) return fallback;

    const cells = Math.max(
      0,
      Number(fallback.cells) || Number(metrics.nSquares) || Number(record?.genera?.length) || 0
    );
    const active = Math.max(
      0,
      Number(metrics.nActiveSquares) ||
        (Number(metrics.count) > 0 ? Number(fallback.active) || 1 : 0)
    );

    return {
      cells,
      active,
      obs: Math.max(0, Number(metrics.count) || 0),
      species: Math.max(0, Number(metrics.species) || Number(metrics.genera) || 0)
    };
  }

  function renderHereStats(summary = {}) {
    const cells = Math.max(0, Number(summary.cells) || 0);
    const active = Math.max(0, Number(summary.active) || 0);
    const obs = Math.max(0, Number(summary.obs) || 0);
    const species = Math.max(0, Number(summary.species) || 0);
    return `
        <div class="gw-here-stat" title="${obs} observations"><b>${compactStatNumber(obs)}</b><span>Obs</span></div>
        <div class="gw-here-stat" title="${species} species"><b>${compactStatNumber(species)}</b><span>Spp</span></div>
        <div class="gw-here-stat" title="${active} active cells of ${cells} cells"><b>${compactStatNumber(active)}/${compactStatNumber(cells)}</b><span>Cells</span></div>
      `;
  }

  function compactStatNumber(value) {
    const n = Math.max(0, Number(value) || 0);
    if (n >= 1000000) return `${(n / 1000000).toFixed(n >= 10000000 ? 0 : 1)}m`;
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
    return String(Math.round(n));
  }

  function cellCountForBounds(bounds) {
    if (!bounds) return 0;
    return (
      Math.max(0, bounds.maxIx - bounds.minIx + 1) * Math.max(0, bounds.maxIy - bounds.minIy + 1)
    );
  }

  function here3dLatLngBoundsKey(bounds, profile = "detail") {
    if (!bounds?.getSouth) return profile;
    return [
      profile,
      bounds.getSouth().toFixed(4),
      bounds.getWest().toFixed(4),
      bounds.getNorth().toFixed(4),
      bounds.getEast().toFixed(4)
    ].join(":");
  }

  function hereFeatureExtent(points) {
    const cached = hereFeatureExtents.get(points);
    if (cached) return cached;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const point of points) {
      const lat = Number(point?.lat ?? point?.[0]);
      const lng = Number(point?.lng ?? point?.lon ?? point?.[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
    }

    const extent = { minLat, maxLat, minLng, maxLng };
    hereFeatureExtents.set(points, extent);
    return extent;
  }

  function here3dFeatureOverlapsLatLngBounds(feature, bounds) {
    if (!bounds?.getSouth || !Array.isArray(feature?.points) || !feature.points.length) return false;
    const { minLat, maxLat, minLng, maxLng } = hereFeatureExtent(feature.points);
    return !(
      maxLat < bounds.getSouth() ||
      minLat > bounds.getNorth() ||
      maxLng < bounds.getWest() ||
      minLng > bounds.getEast()
    );
  }

  function here3dLatLngBoundsOverlap(a, b, padRatio = 0.18) {
    if (!a?.getSouth || !b?.getSouth) return false;

    const aSouth = a.getSouth();
    const aNorth = a.getNorth();
    const aWest = a.getWest();
    const aEast = a.getEast();
    const bSouth = b.getSouth();
    const bNorth = b.getNorth();
    const bWest = b.getWest();
    const bEast = b.getEast();
    if (![aSouth, aNorth, aWest, aEast, bSouth, bNorth, bWest, bEast].every(Number.isFinite)) {
      return false;
    }

    const padLat =
      Math.max(Math.abs(aNorth - aSouth), Math.abs(bNorth - bSouth), 0.0001) * padRatio;
    const padLng = Math.max(Math.abs(aEast - aWest), Math.abs(bEast - bWest), 0.0001) * padRatio;
    return !(
      aNorth < bSouth - padLat ||
      aSouth > bNorth + padLat ||
      aEast < bWest - padLng ||
      aWest > bEast + padLng
    );
  }

  function here3dVisibleOsmFeatureGroups(features = {}, featureTier = HERE_3D_FEATURE_TIERS.close) {
    return {
      parks: (window.__gwState?.showOsmParks ?? true) !== false ? features.parks || [] : [],
      water: (window.__gwState?.showOsmWater ?? true) !== false ? features.water || [] : [],
      roads:
        featureTier.showLinear && (window.__gwState?.showOsmRoads ?? true) !== false
          ? features.roads || []
          : [],
      trails:
        featureTier.showTrails && (window.__gwState?.showOsmTrails ?? true) !== false
          ? features.trails || []
          : [],
      places: featureTier.showPlaceLabels ? features.places || [] : [],
      buildings:
        featureTier.showBuildings && (window.__gwState?.showOsmBuildings ?? true) !== false
          ? features.buildings || []
          : []
    };
  }

  function here3dFeatureBoundsFor(renderBounds, featureTier, options = {}) {
    if (!renderBounds || options.largeFrame !== true) return renderBounds;

    const policy = HERE_3D_FULLSCREEN_FEATURE_BUFFER[featureTier?.id] || {};
    const width = Math.max(1, Number(renderBounds.maxIx) - Number(renderBounds.minIx) + 1);
    const height = Math.max(1, Number(renderBounds.maxIy) - Number(renderBounds.minIy) + 1);
    const span = Math.max(width, height);
    const padCells = clamp(
      Math.round(span * (Number(policy.ratio) || 0.28)),
      Number(policy.minCells) || 16,
      Number(policy.maxCells) || 32
    );
    return expandCellBounds(renderBounds, padCells);
  }

  function here3dVisibleOsmGroups(features, featureTier, latLngBounds) {
    const groups = here3dVisibleOsmFeatureGroups(features, featureTier);
    return new Set(HERE_3D_OSM_STABLE_GROUPS.filter((key) =>
      Array.isArray(groups[key]) &&
      groups[key].some((feature) => here3dFeatureOverlapsLatLngBounds(feature, latLngBounds))
    ));
  }

  function here3dOsmSnapshotUsable(snapshot, featureTier, latLngBounds) {
    if (!snapshot?.features || !snapshot.bounds || !latLngBounds?.getSouth) return false;
    if (Date.now() - Number(snapshot.at || 0) > HERE_3D_OSM_STABLE_HOLD_MS) return false;
    if (snapshot.profile !== featureTier.fetchProfile) return false;
    return here3dLatLngBoundsOverlap(snapshot.bounds, latLngBounds);
  }

  function stabilizeHere3dOsmFeatures(features = {}, featureTier, latLngBounds, options = {}) {
    const visible = here3dVisibleOsmGroups(features, featureTier, latLngBounds);
    const prior = here3dStableOsmSnapshot;
    let stabilized = features;
    let usedPrior = false;
    const stableHold = options.lightweightMotion === true || options.stableHold === true;

    if (stableHold && here3dOsmSnapshotUsable(prior, featureTier, latLngBounds)) {
      const previous = here3dVisibleOsmGroups(prior.features, featureTier, latLngBounds);
      const merged = { ...features };

      for (const key of HERE_3D_OSM_STABLE_GROUPS) {
        if (visible.has(key) || !previous.has(key)) continue;
        merged[key] = prior.features[key] || [];
        usedPrior = true;
      }

      if (usedPrior) stabilized = merged;
    }

    if (visible.size) {
      if (!usedPrior) {
        here3dStableOsmSnapshot = {
          at: Date.now(),
          bounds: latLngBounds,
          profile: featureTier.fetchProfile,
          features
        };
      }
      return stabilized;
    }

    if (stableHold && here3dOsmSnapshotUsable(prior, featureTier, latLngBounds)) {
      return prior.features;
    }

    return features;
  }

  function here3dHasVisibleOsmFeatures(source, featureTier, latLngBounds) {
    const features =
      source?.getFeatures?.({
        includeDetail: true,
        includeClippedBasemapPolygons: true
      }) || {};
    return here3dVisibleOsmGroups(features, featureTier, latLngBounds).size > 0;
  }

  function requestHere3dFallbackOsmCoverage(source, latLngBounds, featureTier) {
    if (herePaused()) return;
    if (!source || !latLngBounds?.isValid?.()) return;

    const status = source.getCacheStatus?.() || {};
    if (
      status.fetchInFlight ||
      status.detailCoverageQueued ||
      status.basemapPmtiles?.fetchInFlight
    ) {
      return;
    }

    const key = here3dLatLngBoundsKey(latLngBounds, featureTier.fetchProfile);
    const now = Date.now();
    if (
      now - Number(here3dOsmFallbackRequestedAt.get(key) || 0) <
      HERE_3D_OSM_FALLBACK_COOLDOWN_MS
    ) {
      return;
    }
    here3dOsmFallbackRequestedAt.set(key, now);

    if (featureTier.fetchProfile === "patch-view" && source.fetchParksForBounds) {
      source
        .fetchParksForBounds(latLngBounds, {
          broad: true,
          ignoreMinZoom: true,
          profile: "patch-view",
          silent: true
        })
        ?.catch?.((err) => console.warn("GridWild Here 3D OSM parks coverage failed:", err));
      return;
    }

    source
      .ensureDetailCoverage?.(latLngBounds, {
        bufferRatio: 0.22,
        coverageBufferRatio: 0.08,
        ignoreMinZoom: true,
        minIntervalMs: 2500,
        reason: "here-3d-fallback",
        silent: true
      })
      ?.catch?.((err) => console.warn("GridWild Here 3D OSM coverage failed:", err));
  }

  function cancelHereHeat() {
    clearTimeout(heatRequest?.timer);
    heatRequest = null;
  }

  function requestHereHeat(outer, limits, overview = false) {
    const heat = window.GridWildPMTilesHeat;
    if ((!overview && (!limits?.tileLimit || !heat?.warmHereHeat)) || document.hidden ||
        (navigator.onLine === false && !window.GridWildRegions?.available()) || window.__gwFilters?.showHeat === false ||
        window.GridWildMeOverlayFilter?.isActive?.() ||
        (window.GridWildIconicOverlayFilter?.isActive?.() && !(overview && window.GridWildRegions?.coverage?.(outer)))) {
      cancelHereHeat();
      return;
    }
    // Reuse the last area through GPS jitter, but pick up a new metadata
    // bundle even if the edge of the frame only moved by one square.
    const previous = heatRequest?.outer;
    const overviewKey = overview ? gridApi().hereOverviewKey(outer) : null;
    if (overview && heatRequest?.overviewKey === overviewKey) return;
    if (!overview && previous && heatRequest.limits === limits && !heatRequest.overviewKey &&
        Math.abs(previous.minIx - outer.minIx) < 12 && Math.abs(previous.minIy - outer.minIy) < 12 &&
        Math.abs(previous.maxIx - outer.maxIx) < 12 && Math.abs(previous.maxIy - outer.maxIy) < 12) return;
    cancelHereHeat();
    const request = { outer, limits, overviewKey };
    heatRequest = request;
    const current = () => heatRequest === request && (overview || limits === localHeatLimits ? here3dActive() : hereMap3dImmersed) &&
      !document.hidden && (navigator.onLine !== false || window.GridWildRegions?.available()) && window.__gwFilters?.showHeat !== false;
    request.timer = setTimeout(async () => {
      if (!current()) return;
      try {
        if (overview) await gridApi().warmHereOverviewMetadata(outer, current);
        else await heat.warmHereHeat(gridApi().boundsToLatLngBounds(outer), outer, limits.tileLimit, current);
      } catch (error) {
        if (current()) {
          cancelHereHeat();
          console.warn("Here 3D heat unavailable", error);
        }
      }
    }, 350);
  }

  function requestHere3dOsmCoverage(bounds, selectedContext = null) {
    if (!here3dActive()) return;
    const api = gridApi();
    if (!api) return;
    if (pannedSelection && selectedContext === pannedSelection) {
      bounds = api.centerAreaBounds(HERE_RADIUS_CELLS);
      selectedContext = null;
    }
    const hudFov = here3dHudFovState(selectedContext);
    const baseFeatureTier = here3dFeatureTierFor(hudFov);
    const featureTier = here3dFrameFeatureTier(baseFeatureTier, {
      largeFrame: hereMap3dImmersed
    });
    const renderBounds = here3dRenderBoundsFor(bounds, selectedContext, hudFov);
    if (!renderBounds) return;
    if (cellCountForBounds(renderBounds) > baseFeatureTier.maxOsmCells) return;

    const featureBounds = here3dFeatureBoundsFor(renderBounds, featureTier, {
      largeFrame: hereMap3dImmersed
    });
    const latLngBounds = api.boundsToLatLngBounds?.(featureBounds);
    if (!latLngBounds?.isValid?.()) return;

    const limits = hereMap3dImmersed && !selectedContext ? distanceProfile() : null;
    const outer = limits?.tileLimit ? expandCellBounds(featureBounds, limits.pad) : null;
    if (!selectedContext && window.GridWildRegions?.available() && window.GridWildOfflineMap.preferSaved()) {
      const near = here3dHeatBounds(renderBounds, null, hudFov);
      if (api.hereNeedsMetadata?.() && window.GridWildRegions.coverage?.(near) !== "missing")
        requestHereHeat(near, limits, true);
      else requestHereHeat(outer || near, outer ? limits : localHeatLimits);
    } else if (!selectedContext && api.preferOverviewLifeHeat?.()) {
      requestHereHeat(here3dHeatBounds(renderBounds, null, hudFov), limits, true);
    } else if (api.hereNeedsMetadata?.()) {
      cancelHereHeat();
    } else if (!selectedContext && window.GridWildHereLayers && !outer &&
        window.getGridWildCoarseHeatState?.().enabled) {
      // With a coarse 2D backdrop, there may be no fine records for the local
      // terrain. Use the existing tile reader only for the near footprint.
      requestHereHeat(here3dHeatBounds(renderBounds, null, hudFov), localHeatLimits);
    } else {
      requestHereHeat(outer, limits);
    }

    const source = window.GridWildOsmFeaturesLayer;
    if (!source) return;

    const requestFallbackIfEmpty = () => {
      if (!here3dHasVisibleOsmFeatures(source, featureTier, latLngBounds)) {
        requestHere3dFallbackOsmCoverage(source, latLngBounds, featureTier);
      }
    };

    if (source.fetchBasemapFeaturesForBounds) {
      // Only extend the tiled basemap. Keep fallback queries at the original size.
      const tileBounds = outer && (navigator.onLine !== false || window.GridWildRegions?.available()) && !document.hidden
        ? api.boundsToLatLngBounds(outer) : latLngBounds;
      const basemapRequest = source.fetchBasemapFeaturesForBounds(tileBounds, {
        coverageBounds: tileBounds,
        ignoreMinZoom: true,
        profile: featureTier.fetchProfile,
        reason: "here-3d",
        silent: true
      });

      Promise.resolve(basemapRequest)
        .then((loaded) => {
          if (loaded === true) return;
          requestFallbackIfEmpty();
        })
        .catch((err) => {
          console.warn("GridWild Here 3D local map coverage failed:", err);
          requestFallbackIfEmpty();
        });
      return;
    }

    if (featureTier.fetchProfile === "patch-view" && source.fetchParksForBounds) {
      if (here3dHasVisibleOsmFeatures(source, featureTier, latLngBounds)) return;
      source
        .fetchParksForBounds(latLngBounds, {
          broad: true,
          ignoreMinZoom: true,
          profile: "patch-view",
          silent: true
        })
        ?.catch?.((err) => console.warn("GridWild Here 3D OSM parks coverage failed:", err));
      return;
    }

    if (here3dHasVisibleOsmFeatures(source, featureTier, latLngBounds)) return;
    source
      .ensureDetailCoverage?.(latLngBounds, {
        bufferRatio: 0.22,
        coverageBufferRatio: 0.08,
        ignoreMinZoom: true,
        minIntervalMs: 2500,
        reason: "here-3d",
        silent: true
      })
      ?.catch?.((err) => console.warn("GridWild Here 3D OSM coverage failed:", err));
  }

  function centeredTaxaBounds(bounds, maxCells) {
    const count = cellCountForBounds(bounds);
    if (!bounds || count <= maxCells) return bounds;

    const width = bounds.maxIx - bounds.minIx + 1;
    const height = bounds.maxIy - bounds.minIy + 1;
    const aspect = Math.max(0.25, Math.min(4, width / Math.max(1, height)));
    let takeW = Math.max(1, Math.min(width, Math.floor(Math.sqrt(maxCells * aspect))));
    let takeH = Math.max(1, Math.min(height, Math.floor(maxCells / takeW)));

    while (takeW * takeH > maxCells && takeH > 1) takeH--;
    while (takeW * takeH > maxCells && takeW > 1) takeW--;

    const centerIx = Math.floor((bounds.minIx + bounds.maxIx) / 2);
    const centerIy = Math.floor((bounds.minIy + bounds.maxIy) / 2);
    let minIx = centerIx - Math.floor((takeW - 1) / 2);
    let minIy = centerIy - Math.floor((takeH - 1) / 2);
    minIx = Math.max(bounds.minIx, Math.min(minIx, bounds.maxIx - takeW + 1));
    minIy = Math.max(bounds.minIy, Math.min(minIy, bounds.maxIy - takeH + 1));

    return {
      minIx,
      maxIx: minIx + takeW - 1,
      minIy,
      maxIy: minIy + takeH - 1
    };
  }

  function representativeCells(cells = [], maxCells = MAX_SELECTION_TAXA_CELLS) {
    const normalized = (Array.isArray(cells) ? cells : [])
      .map((cell) => ({
        ...cell,
        ix: Math.floor(Number(cell?.ix)),
        iy: Math.floor(Number(cell?.iy))
      }))
      .filter((cell) => Number.isFinite(cell.ix) && Number.isFinite(cell.iy))
      .sort((a, b) => a.iy - b.iy || a.ix - b.ix);

    if (normalized.length <= maxCells) return normalized;
    if (maxCells <= 1) return normalized.slice(0, Math.max(0, maxCells));

    const out = [];
    const used = new Set();
    const step = (normalized.length - 1) / (maxCells - 1);

    for (let i = 0; i < maxCells; i++) {
      let index = Math.round(i * step);
      while (index < normalized.length && used.has(index)) index++;
      if (index >= normalized.length) {
        index = normalized.length - 1;
        while (index >= 0 && used.has(index)) index--;
      }
      if (index < 0 || used.has(index)) continue;
      used.add(index);
      out.push(normalized[index]);
    }

    return out;
  }

  function getTaxaBoundsForContext(bounds, selection) {
    const selectedCells = Array.isArray(selection?.cells) ? selection.cells : [];
    if (selectedCells.length) {
      const taxaCells = representativeCells(selectedCells, MAX_SELECTION_TAXA_CELLS);
      return {
        bounds: boundsForCells(taxaCells) || bounds,
        cells: taxaCells,
        capped: selectedCells.length > MAX_SELECTION_TAXA_CELLS,
        cellCount: selectedCells.length,
        taxaCellCount: taxaCells.length
      };
    }

    const maxCells = selection ? MAX_SELECTION_TAXA_CELLS : MAX_TAXA_CELLS;
    const count = cellCountForBounds(bounds);
    const taxaBounds = centeredTaxaBounds(bounds, maxCells);
    return {
      bounds: taxaBounds,
      capped: count > maxCells,
      cellCount: count,
      taxaCellCount: cellCountForBounds(taxaBounds)
    };
  }

  let refreshToken = 0;
  let herePanelOpen = false;
  const herePieState = {
    signature: null,
    record: null,
    observerDict: null,
    previewNote: "",
    tree: null,
    currentPath: "root",
    pathStack: []
  };

  function investigateButton() {
    return document.getElementById("gwHudInvestigateBtn");
  }

  // Minimize only the report. The immersive shortcut below also changes the HUD.
  function minimizeHerePanel() {
    if (!herePanelOpen || !window.GridWildInfoPuck?.minimize) return;
    setHerePanelOpen(false);
    window.GridWildInfoPuck.minimize({
      kind: "here",
      mark: "H",
      title: "Here",
      restore: () => setHerePanelOpen(true)
    });
  }

  function restoreHerePanelFrom3dPuck() {
    here3dPuckActive = false;
    setHereMap3dImmersed(false);
    setHerePanelOpen(true);
  }

  function dismissHerePanelFrom3dPuck() {
    if (here3dPuckSuppressDismiss) return;
    here3dPuckActive = false;
    setHerePanelOpen(false);
  }

  function showHere3dPuck() {
    if (!window.GridWildInfoPuck?.minimize) {
      here3dPuckActive = false;
      return false;
    }

    here3dPuckActive = true;
    window.GridWildInfoPuck.minimize({
      kind: "here-3d",
      mark: "3D",
      title: "Here 3D",
      restore: restoreHerePanelFrom3dPuck,
      onDismiss: dismissHerePanelFrom3dPuck
    });
    return true;
  }

  function hideHere3dPuck(options = {}) {
    const isHerePuck = window.GridWildInfoPuck?.currentKind?.() === "here-3d";
    here3dPuckActive = false;
    if (!isHerePuck || !window.GridWildInfoPuck?.dismiss) return;

    here3dPuckSuppressDismiss = options.suppressDismiss === true;
    window.GridWildInfoPuck.dismiss();
    here3dPuckSuppressDismiss = false;
  }

  function syncHereActivity() {
    if (herePaused()) {
      wakeUntil = 0;
      cancelWakeDataRefresh();
      window.GridWildHereRelief?.stop("hud");
      ++refreshToken;
      clearInterval(hereSkyRefreshTimer);
      hereSkyRefreshTimer = null;
      clearTimeout(scheduleRefresh.timer);
      clearTimeout(hereMapOnlyRefreshTimer);
      clearTimeout(hereMapMotionRefreshTimer);
      hereMapMotionRefreshTimer = null;
      clearTimeout(hereMap3dMotionSettleTimer);
      hereMap3dMotionUntil = 0;
      if (hereCameraFrame !== null) cancelAnimationFrame(hereCameraFrame);
      hereCameraFrame = null;
      // Drop only unsent samples. A new scene queues the current footprint on wake.
      clearTimeout(hereElevationTimer);
      hereElevationTimer = null;
      for (const key of hereElevationPending.keys()) hereElevationRequestedAt.delete(key);
      hereElevationPending.clear();
    } else if (hereSkyRefreshTimer === null) {
      hereSkyRefreshTimer = setInterval(() => {
        syncWeather(true);
        if (conservePower) scheduleHereMapOnlyRefresh(20);
        else if (here3dActive()) scheduleRefresh(20);
      }, HERE_SKY_REFRESH_MS);
    }
  }

  function syncHerePanelState() {
    syncHereActivity();
    const panel = ensurePanel();
    const btn = investigateButton();
    const minimizedToPuck = herePanelOpen && hereMap3dImmersed && here3dPuckActive;
    if (panel) panel.hidden = !herePanelOpen || minimizedToPuck;
    if (btn) {
      btn.classList.toggle("is-on", herePanelOpen);
      btn.setAttribute("aria-expanded", herePanelOpen && !minimizedToPuck ? "true" : "false");
      const label = minimizedToPuck
        ? "Close immersive Here view"
        : herePanelOpen
          ? "Close investigation"
          : "Investigate here";
      btn.setAttribute("aria-label", label);
      btn.title = label === "Investigate here" ? "Investigate" : label;
    }
    const view = document.getElementById("gwHudViewSwitch");
    if (view) {
      const destination = hereMap3dImmersed ? "2D" : "3D";
      view.textContent = destination;
      view.title = "Switch to " + destination + " map";
      view.setAttribute("aria-label", view.title);
      view.classList.toggle("is-on", hereMap3dImmersed);
    }
  }

  function toggleHudView() {
    // Either entry point can return straight to the map, even from the Here puck.
    const enter = !hereMap3dImmersed;
    herePanelOpen = false;
    setHereMap3dImmersed(enter, { standalone: enter, refresh: false });
    if (enter) scheduleHereMapOnlyRefresh(0);
    else releaseHereTerrain();
  }

  function loadVisibleSurveys() {
    if (!hereMap3dImmersed || !window.GridWildHereFeatures || navigator.onLine === false ||
        !window.GridWildSurveyLayer?.isSurveyViewEnabled() || !window.__gwState?.player ||
        window.__gwState.surveyDataLoaded) return;
    // Share the Field sheet's cached request. Offline walks can use the last rendered layer.
    window.ensureGridWildSurveyDataLoaded?.().catch(() => {});
  }

  function setHereMap3dImmersed(immersed, options = {}) {
    wakeUntil = 0;
    cancelWakeDataRefresh();
    leaveVistaCamera();
    standalone3d = immersed === true && options.standalone === true;
    const next = standalone3d || (immersed === true && herePanelOpen);
    if (next !== hereMap3dImmersed) window.GridWildSelectionTool?.cancelDraft?.();
    if (!next) {
      pannedSelection = null;
      fieldMapYaw = null;
      cancelHereHeat();
      navigation?.stop();
      interactions?.stop();
      moments?.stop();
      pauseWeather();
      stopWalkCamera();
      terrainScene = null;
      immersiveCamera = null;
      hereMap3dDrag = null;
      hereMap3dPointers.clear();
    }
    hereMap3dImmersed = next;
    window.syncGridWildCoarseHeatControls?.();
    if (next) {
      loadVisibleSurveys();
      // SVG fragment IDs are document-wide. A hidden inset can steal the
      // immersive sky gradient, tree symbols and road label paths.
      if (standalone3d || showHere3dPuck()) document.getElementById("gwHereMap")?.replaceChildren();
    } else {
      hideHere3dPuck({ suppressDismiss: true });
      syncHereImmersiveViewport();
    }
    syncHerePanelState();
    if (options.refresh !== false) scheduleRefresh(10);
  }

  let cameraInfo;
  function updateCameraInfo() {
    const view = immersiveCamera?.view;
    if (!window.gridWildCameraInfo?.() || !view || !hereMap3dImmersed) {
      cameraInfo?.remove();
      cameraInfo = null;
      return;
    }
    if (!cameraInfo) {
      cameraInfo = document.createElement("div");
      cameraInfo.id = "gwCameraInfo";
      document.body.append(cameraInfo);
    }
    const focusRatio = view.targetRatio ?? (immersiveCamera.world.detail.largeFrame ? 0.62 : 0.66);
    const text = [
      "Heading " + ((Math.round(view.headingDeg) % 360 + 360) % 360) + "° · Tilt " + view.pitchDeg.toFixed(1) + "°",
      "Zoom " + hereMap3dZoom.toFixed(2) + "× · Scene " + view.zoom.toFixed(2) + "×",
      "Base FOV " + view.fovDeg.toFixed(1) + "° · Focus " + Math.round(focusRatio * 100) + "%",
      (terrainRenderer ? "WebGL" : "SVG") + " · " + (["Standard", "Far", "Horizon"][window.GridWildRenderDistance?.level?.()] || "Standard")
    ].join("\n");
    if (cameraInfo.textContent !== text) cameraInfo.textContent = text;
  }
  window.addEventListener("gridwild:camerainfo", updateCameraInfo);

  function syncHereImmersiveViewport(bounds = null, selectedContext = null, cameraOnly = false) {
    const viewport = ensureImmersiveViewport();
    const active = Boolean(hereMap3dImmersed && bounds);
    viewport.hidden = !active;
    viewport.classList.toggle("is-3d", active);
    document.body.classList.toggle("gw-here-3d-immersed", active);

    if (!active) {
      cameraInfo?.remove();
      cameraInfo = null;
      window.GridWildOverviewMap?.hideHereView?.();
      discovery?.stop();
      presence?.stop();
      viewport.innerHTML = "";
      return;
    }

    if (pannedSelection && selectedContext === pannedSelection) {
      bounds = gridApi().centerAreaBounds(HERE_RADIUS_CELLS);
      selectedContext = null;
    }
    drawHereViewport3d(viewport, bounds, selectedContext, true, cameraOnly);
    updateCameraInfo();
    if (interactions && immersiveCamera) feedback?.draw(viewport, immersiveCamera);
  }

  function setHerePanelOpen(open, options = {}) {
    if (window.GridWildInfoPuck?.currentKind?.() === "here") window.GridWildInfoPuck.dismiss();
    if (open !== true && hereMap3dImmersed && !standalone3d) {
      setHereMap3dImmersed(false, { refresh: false });
    }
    herePanelOpen = open === true;
    if (!herePanelOpen && !hereMap3dImmersed) {
      cancelHereHeat();
      releaseHereTerrain();
    }
    syncHerePanelState();
    if (herePanelOpen && options.refresh !== false) {
      scheduleRefresh(10);
    }
  }

  function toggleHerePanel() {
    if (paintSession) return toast("Tap Done or Cancel to finish selecting squares");
    setHerePanelOpen(!herePanelOpen);
  }

  function rerenderPieOnly() {
    const chartEl = document.getElementById("gwHerePieChart");
    if (chartEl) chartEl.innerHTML = renderPie();
  }

  function rerenderTaxaListOnly() {
    const listEl = document.getElementById("gwHereTaxaList");
    if (listEl) listEl.innerHTML = renderContextLists(herePieState.previewNote || "");
  }

  function rerenderTaxaHud() {
    rerenderPieOnly();
    rerenderTaxaListOnly();
  }

  function setHereDownloadProgress(detail = {}) {
    if (detail.context !== "selection") return;

    const pct = Number.isFinite(Number(detail.pct))
      ? Math.max(0, Math.min(100, Number(detail.pct)))
      : Math.min(95, (Number(detail.page || 0) / 10) * 100);

    hereObservationDownload.progressPct = pct;
    hereObservationDownload.progressText =
      `Page ${detail.page || 0} - accepted ${detail.accepted || 0} - rejected ${detail.rejected || 0}` +
      (detail.duplicates ? ` - cached ${detail.duplicates}` : "");

    syncHereDownloadControl();
  }

  function syncHereDownloadControl(
    selection = window.GridWildSelectionTool?.getSelection?.() || null
  ) {
    const wrap = document.getElementById("gwHereObservationDownload");
    const btn = document.getElementById("gwHereObservationDownloadBtn");
    const progress = document.getElementById("gwHereObservationDownloadProgress");
    const progressText = document.getElementById("gwHereObservationDownloadProgressText");
    const progressBar = document.getElementById("gwHereObservationDownloadProgressBar");
    if (!wrap || !btn || !progress || !progressText || !progressBar) return;

    const hasSelection = !!selection?.bounds;
    wrap.classList.toggle("is-hidden", !hasSelection && !hereObservationDownload.busy);

    btn.disabled = !hasSelection || hereObservationDownload.busy;
    btn.textContent = hereObservationDownload.busy ? "Downloading..." : "Download My Observations";
    btn.title = hasSelection
      ? "Add your iNaturalist observations inside this selection to the local cache"
      : "Select cells first";

    progress.classList.toggle("is-active", hereObservationDownload.busy);
    progressText.textContent = hereObservationDownload.progressText || "Preparing download...";
    progressBar.style.width = `${Math.max(0, Math.min(100, hereObservationDownload.progressPct || 0))}%`;
  }

  function setHerePyriteProgress(detail = {}) {
    if (detail.context !== "selection") return;

    const pct = Number.isFinite(Number(detail.pct))
      ? Math.max(0, Math.min(100, Number(detail.pct)))
      : Math.min(95, (Number(detail.page || 0) / 10) * 100);

    herePyriteSeed.progressPct = pct;
    const stats =
      `Page ${detail.page || 0} - accepted ${detail.accepted || 0} - rejected ${detail.rejected || 0}` +
      (detail.duplicates ? ` - cached ${detail.duplicates}` : "");
    herePyriteSeed.progressText = detail.message ? `${stats} - ${detail.message}` : stats;

    syncHerePyriteControl();
  }

  function syncHerePyriteControl(
    selection = window.GridWildSelectionTool?.getSelection?.() || null
  ) {
    const wrap = document.getElementById("gwHerePyriteLake");
    const seedBtn = document.getElementById("gwHerePyriteSeedBtn");
    const toggleBtn = document.getElementById("gwHerePyriteToggleBtn");
    const clearBtn = document.getElementById("gwHerePyriteClearBtn");
    const progress = document.getElementById("gwHerePyriteProgress");
    const progressText = document.getElementById("gwHerePyriteProgressText");
    const progressBar = document.getElementById("gwHerePyriteProgressBar");
    const summaryEl = document.getElementById("gwHerePyriteSummary");
    if (
      !wrap ||
      !seedBtn ||
      !toggleBtn ||
      !clearBtn ||
      !progress ||
      !progressText ||
      !progressBar ||
      !summaryEl
    )
      return;

    const state = window.GridWildPyriteLake?.getState?.() || {
      enabled: false,
      hasData: false,
      summary: {}
    };
    const hasSelection = !!selection?.bounds;
    const hasData = state.hasData === true;
    const isEnabled = state.enabled === true && hasData;
    const s = state.summary || {};

    wrap.classList.toggle("is-hidden", !hasSelection && !herePyriteSeed.busy && !hasData);

    seedBtn.disabled =
      !hasSelection || herePyriteSeed.busy || !window.GridWildPyriteLake?.seedFromBounds;
    seedBtn.textContent = herePyriteSeed.busy ? "Seeding..." : "Seed Pyrite";
    seedBtn.title =
      "Add public iNaturalist observations inside this selection to the local pyrite lake";

    toggleBtn.disabled = !hasData || herePyriteSeed.busy;
    toggleBtn.textContent = isEnabled ? "On" : "Off";
    toggleBtn.title = isEnabled ? "Hide pyrite lake heat" : "Show pyrite lake heat";

    clearBtn.disabled = !hasData || herePyriteSeed.busy;
    clearBtn.textContent = "Clear";
    clearBtn.title = "Clear local pyrite lake data";

    progress.classList.toggle("is-active", herePyriteSeed.busy);
    progressText.textContent = herePyriteSeed.progressText || "Preparing seed...";
    progressBar.style.width = `${Math.max(0, Math.min(100, herePyriteSeed.progressPct || 0))}%`;

    summaryEl.textContent = hasData
      ? `Pyrite: ${compactStatNumber(s.observations)} obs - ${compactStatNumber(s.cells)} cells - ${isEnabled ? "on" : "off"}`
      : "Pyrite: 0 obs";
  }

  function latLngBoxForCellBounds(bounds) {
    const latLngBounds = gridApi()?.boundsToLatLngBounds?.(bounds);
    const sw = latLngBounds?.getSouthWest?.();
    const ne = latLngBounds?.getNorthEast?.();
    if (!sw || !ne) return null;

    return {
      swlat: sw.lat,
      swlng: sw.lng,
      nelat: ne.lat,
      nelng: ne.lng
    };
  }

  async function downloadSelectionObservations() {
    const selection = window.GridWildSelectionTool?.getSelection?.() || null;
    const bounds = selection?.bounds;
    if (!bounds) {
      toast("Select cells first");
      return;
    }

    if (!window.GridWildRecentINat?.downloadObservationsInBounds) {
      toast("Observation download is not loaded yet");
      return;
    }

    const latLngBox = latLngBoxForCellBounds(bounds);
    if (!latLngBox) {
      toast("Selection bounds are not available");
      return;
    }

    hereObservationDownload.busy = true;
    hereObservationDownload.progressPct = 0;
    hereObservationDownload.progressText = "Preparing download...";
    syncHereDownloadControl(selection);

    try {
      const result = await window.GridWildRecentINat.downloadObservationsInBounds(latLngBox, {
        username: window.__gwUser?.username || ""
      });
      hereObservationDownload.progressPct = 100;
      hereObservationDownload.progressText = `${result?.added || 0} added - ${result?.duplicates || 0} cached`;
      toast(`Cache updated: ${result?.added || 0} observations added`);
    } catch (err) {
      console.warn("Selection observation download failed:", err);
      toast(`Could not download observations: ${err.message}`);
    } finally {
      hereObservationDownload.busy = false;
      syncHereDownloadControl(window.GridWildSelectionTool?.getSelection?.() || null);
    }
  }

  async function seedSelectionPyriteLake() {
    const selection = window.GridWildSelectionTool?.getSelection?.() || null;
    const bounds = selection?.bounds;
    if (!bounds) {
      toast("Select cells first");
      return;
    }

    if (!window.GridWildPyriteLake?.seedFromBounds) {
      toast("Pyrite lake is not loaded yet");
      return;
    }

    const latLngBox = latLngBoxForCellBounds(bounds);
    if (!latLngBox) {
      toast("Selection bounds are not available");
      return;
    }

    herePyriteSeed.busy = true;
    herePyriteSeed.progressPct = 0;
    herePyriteSeed.progressText = "Preparing seed...";
    syncHerePyriteControl(selection);

    try {
      const result = await window.GridWildPyriteLake.seedFromBounds(latLngBox);
      herePyriteSeed.progressPct = 100;
      herePyriteSeed.progressText = result?.stoppedEarly
        ? `${result?.added || 0} added - stopped at page ${result.stoppedEarly.page}`
        : `${result?.added || 0} added - ${result?.duplicates || 0} cached`;
      toast(
        result?.stoppedEarly
          ? `Pyrite lake saved partial seed: ${result?.added || 0} observations added`
          : `Pyrite lake seeded: ${result?.added || 0} observations added`
      );
    } catch (err) {
      console.warn("Pyrite lake seed failed:", err);
      toast(`Could not seed pyrite lake: ${err.message}`);
    } finally {
      herePyriteSeed.busy = false;
      syncHerePyriteControl(window.GridWildSelectionTool?.getSelection?.() || null);
    }
  }

  async function togglePyriteLake() {
    if (!window.GridWildPyriteLake?.setEnabled) return;
    const state = window.GridWildPyriteLake.getState?.() || {};
    await window.GridWildPyriteLake.setEnabled(!(state.enabled === true));
    syncHerePyriteControl();
  }

  async function clearPyriteLake() {
    if (!window.GridWildPyriteLake?.clear) return;
    await window.GridWildPyriteLake.clear();
    herePyriteSeed.progressPct = 0;
    herePyriteSeed.progressText = "";
    syncHerePyriteControl();
    toast("Pyrite lake cleared");
  }

  function zoomPieTo(path) {
    const node = findPieNode(herePieState.tree, path);
    if (!node) return;

    if (!node.children?.length) {
      if (node.rank === "genus" && node.name && node.name !== "Unknown") {
        openHereGenusCodex(node.name);
      }
      return;
    }

    herePieState.pathStack = herePieState.pathStack || [];
    herePieState.pathStack.push(herePieState.currentPath || "root");
    herePieState.currentPath = path;
    rerenderTaxaHud();
  }

  function zoomPieBack() {
    if (herePieState.pathStack?.length) {
      herePieState.currentPath = herePieState.pathStack.pop();
    } else {
      herePieState.currentPath = "root";
    }
    rerenderTaxaHud();
  }

  function zoomPieHome() {
    herePieState.currentPath = "root";
    herePieState.pathStack = [];
    rerenderTaxaHud();
  }

  function setHereCodexOpeningGenus(genus) {
    const next = String(genus || "").trim();
    if (hereCodexOpeningGenus === next) return;
    hereCodexOpeningGenus = next;
    rerenderTaxaListOnly();
  }

  function clearHereCodexOpeningGenus(token) {
    if (token !== hereCodexOpeningToken) return;
    setHereCodexOpeningGenus("");
  }

  function ensureGenusCodexScript() {
    if (window.GridWildGenusCodex?.open) return Promise.resolve(window.GridWildGenusCodex);
    if (genusCodexScriptPromise) return genusCodexScriptPromise;

    genusCodexScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "js/gw-genus-codex.js";
      script.async = true;
      script.onload = () => resolve(window.GridWildGenusCodex || null);
      script.onerror = () => reject(new Error("Could not load genus codex"));
      document.head.appendChild(script);
    }).finally(() => {
      genusCodexScriptPromise = null;
    });

    return genusCodexScriptPromise;
  }

  function taxaPreview(area) {
    const notes = [];
    if (area?.capped) notes.push(`Preview · ${area.taxaCellCount} of ${area.cellCount} cells`);
    const coverage = window.GridWildRegions?.coverage?.(area?.bounds);
    if (coverage === "partial") notes.push("Partial offline coverage");
    if (coverage === "missing") notes.push("Outside saved genus coverage");
    return notes.join(" · ");
  }

  function hereGuideContext() {
    // A pie drill-down changes the visible taxa, not the geographic selection.
    const rows = herePieState.record?.genera || [];
    const area = herePieState.taxaContext;
    const preview = taxaPreview(area);
    return { rows, preview };
  }

  function readTaxa(api, context) {
    return context.cells && api.mergedGeneraRecordForCells
      ? api.mergedGeneraRecordForCells(context.cells, { applyFilters: true })
      : api.mergedGeneraRecordForBounds(context.bounds, { applyFilters: true });
  }

  // Me can be opened with Here closed. Read the current shape and filters
  // without opening the panel, rendering the map or fetching observer names.
  async function readGuideArea() {
    const view = currentHereMapContext();
    if (!view?.bounds) throw new Error("Map unavailable");
    const context = getTaxaBoundsForContext(view.bounds, view.selection);
    const record = await readTaxa(gridApi(), context);
    return {
      label: view.selection?.label || (view.selection ? "Map selection" : "Here · map center"),
      preview: taxaPreview(context),
      rows: record?.genera || []
    };
  }

  function openHereGenusCodex(genus, discover = false, context = null) {
    const clean = String(genus || "").trim();
    if (!clean || clean === "Unknown") return;

    // The independent 3D card can open before the Here pie or list has loaded.
    const token = context ? null : ++hereCodexOpeningToken;
    const { rows, preview } = context || hereGuideContext();
    if (!context) setHereCodexOpeningGenus(clean);

    const codexPromise =
      typeof window.GridWildGenusCodex?.open === "function"
        ? Promise.resolve(window.GridWildGenusCodex)
        : ensureGenusCodexScript();

    return codexPromise
      .then((codex) => {
        if (context?.current && !context.current()) return null;
        if (typeof codex?.open === "function") {
          return codex.open(discover ? null : clean, { rows, preview, discover, current: context?.current });
        } else {
          toast("Codex is still loading");
          return null;
        }
      })
      .catch((err) => {
        console.warn("Could not open genus codex:", err);
        toast("Codex is not available yet");
      })
      .finally(() => {
        if (!context) clearHereCodexOpeningGenus(token);
      });
  }

  function normalizeHere3dYaw(value) {
    const yaw = (((Number(value) || 0) % 360) + 360) % 360;
    return yaw > 180 ? yaw - 360 : yaw;
  }

  function markHere3dMotion(settleDelay = 220) {
    if (!here3dActive()) return;
    hereMap3dMotionUntil = Date.now() + Math.max(120, Number(settleDelay) || 220);
    clearTimeout(hereMap3dMotionSettleTimer);
    hereMap3dMotionSettleTimer = setTimeout(
      () => {
        hereMap3dMotionUntil = 0;
        scheduleHereMapOnlyRefresh(20);
      },
      Math.max(80, Number(settleDelay) || 220)
    );
  }

  function endHere3dMotion(delay = 120) {
    hereMap3dMotionUntil = 0;
    clearTimeout(hereMap3dMotionSettleTimer);
    hereMap3dMotionSettleTimer = null;
    scheduleHereMapOnlyRefresh(delay);
  }

  function here3dUsesLightweightMotion() {
    return Boolean(hereMap3dDrag) || Date.now() < hereMap3dMotionUntil;
  }

  function drawGestureFrame(now) {
    hereCameraFrame = null;
    if (herePaused() || paintSession) return;
    const pacer = motionPacer();
    if (pacer && !pacer.ready(now, true)) {
      hereCameraFrame = requestAnimationFrame(drawGestureFrame);
      return;
    }
    renderCameraMotion(pacer);
  }

  function setHere3dView(next = {}, frameTime) {
    if (Object.prototype.hasOwnProperty.call(next, "yaw")) {
      hereMap3dYawOffsetDeg = normalizeHere3dYaw(next.yaw);
    }
    if (Object.prototype.hasOwnProperty.call(next, "zoom")) {
      // A changed zoom releases the saved projection bounds, but the player
      // is still exploring the Vista until recentering or leaving 3D.
      hereMap3dZoom = clamp(next.zoom, HERE_3D_CAMERA.minZoom, HERE_3D_CAMERA.maxZoom);
      if (hereMap3dZoom >= HERE_3D_CAMERA.overviewStartZoom) hereOverviewAdjustment = null;
    }
    if (Object.prototype.hasOwnProperty.call(next, "pitch")) {
      const { minPitchDeg, maxPitchDeg } = HERE_3D_CAMERA;
      const tilt = hereOverviewTilt(hereMap3dZoom);
      const pitch = clamp(next.pitch, minPitchDeg, maxPitchDeg);
      if (tilt > 0) {
        hereOverviewAdjustment = { tilt, delta: pitch - hereMap3dPitchDeg - tilt };
      } else {
        hereMap3dPitchDeg = pitch;
      }
    }
    markHere3dMotion();
    // Draw the latest pose once per frame. A trailing debounce can starve
    // continuous drags, and camera-only changes don't alter map coverage.
    clearTimeout(hereMapOnlyRefreshTimer);
    if (hereCameraFrame !== null) return;
    // Paired pointers have already been coalesced into this browser frame.
    if (frameTime !== undefined && motionPacer()) drawGestureFrame(frameTime);
    else hereCameraFrame = requestAnimationFrame(drawGestureFrame);
  }

  function setHere3dYawOffset(value) {
    setHere3dView({ yaw: value });
  }

  function rotateHere3d(delta) {
    setHere3dYawOffset(hereMap3dYawOffsetDeg + (Number(delta) || 0));
  }

  function resetHere3dView() {
    setHere3dView({
      yaw: 0,
      pitch: HERE_3D_CAMERA.defaultPitchDeg,
      zoom: 1
    });
  }

  function here3dGestureMetrics() {
    const points = Array.from(hereMap3dPointers.values());
    if (!points.length) return null;

    if (points.length === 1) {
      const point = points[0];
      return {
        pointCount: 1,
        pointerId: point.pointerId,
        x: point.x,
        y: point.y,
        midX: point.x,
        midY: point.y,
        distance: 1
      };
    }

    const a = points[0];
    const b = points[1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return {
      pointCount: points.length,
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      distance: Math.max(1, Math.hypot(dx, dy))
    };
  }

  function hereLeafletMap() {
    return typeof map !== "undefined" ? map : window.map;
  }

  function beginHere3dGesture(mapEl) {
    const metrics = here3dGestureMetrics();
    if (!metrics) {
      hereMap3dDrag = null;
      return;
    }

    hereMap3dDrag = {
      mapEl,
      mode: metrics.pointCount >= 2 ? "pinch" : "rotate",
      pointerId: metrics.pointerId,
      startX: metrics.x,
      startY: metrics.y,
      startMidX: metrics.midX,
      startMidY: metrics.midY,
      startDistance: metrics.distance,
      view: walkSession?.view,
      startYaw: walkSession?.view?.headingDeg ?? hereMap3dYawOffsetDeg,
      startPitch: hereMap3dPitchDeg,
      startAdjustment: hereOverviewAdjustment,
      startZoom: hereMap3dZoom
    };
  }

  function applyHere3dDrag(drag, view, pitchDelta) {
    // Both touch points can move in one frame. Measure from the same starting
    // pose each time so temporary midpoint shifts don't accumulate as tilt.
    hereMap3dPitchDeg = drag.startPitch;
    hereOverviewAdjustment = drag.startAdjustment;
    if (pitchDelta) {
      const tilt = hereOverviewTilt(view.zoom ?? drag.startZoom);
      view.pitch = hereCameraPitch(tilt) + pitchDelta;
    }
    setHere3dView(view);
  }

  function here3dViewportForEvent(evt) {
    return evt.target.closest?.("#gwHereMap.is-3d, #gwHereImmersiveViewport.is-3d") || null;
  }

  function panHereWalk(drag, dx, dy, settle = false, frameTime) {
    const leafletMap = hereLeafletMap();
    const crs = leafletMap?.options?.crs;
    const origin = drag.view.walk?.focus || drag.selectionOrigin;
    if (!crs?.unproject || !origin) return;
    const now = performance.now();
    const pacer = motionPacer();
    const interval = pacer ? (pacer.limited ? 49 : 32) : 70;
    if (!settle && drag.panAt && now - drag.panAt < interval) return;
    drag.panAt = now;
    const delta = walkModule.pan(drag.view, drag.depth, dx, dy, drag.mapEl.clientWidth);
    const size = gridApi().gridSizeM;
    const center = crs.unproject(window.L.point((origin.ix + delta.ix) * size, (origin.iy + delta.iy) * size));
    leafletMap.setView(center, leafletMap.getZoom(), { animate: false });
    setHere3dView({}, frameTime);
  }

  function beginHereWalkPan(drag) {
    drag.intent = "pan";
    drag.depth = window.GridWildHereSvg.cameraDepth(immersiveCamera.renderBounds, drag.view.zoom);
    walkSession?.motion.look(drag.startYaw);
    hereLeafletMap()?.stop?.();
    window.disableLocationLock?.();
  }

  function moveHereMousePan(drag, evt, settle = false) {
    const dx = evt.clientX - drag.startX, dy = evt.clientY - drag.startY;
    if (!drag.intent) {
      if (!immersiveCamera || Math.hypot(dx, dy) < 4) return;
      window.GridWildHerePanel.beginFieldMapPan(drag.startYaw);
      beginHereWalkPan(drag);
    }
    panHereWalk(drag, dx, dy, settle);
  }

  function moveHereWalkPair(drag, settle = false, frameTime) {
    if (drag !== hereMap3dDrag || !walkSession) return;
    drag.pairFrame = null;
    const metrics = here3dGestureMetrics();
    if (!metrics || metrics.pointCount < 2) return;
    const dx = metrics.midX - drag.startMidX;
    const dy = metrics.midY - drag.startMidY;
    if (!drag.intent) {
      drag.intent = walkModule.gesture(dx, dy, metrics.distance - drag.startDistance);
      if (drag.intent === "pan") beginHereWalkPan(drag);
    }
    if (drag.intent === "zoom")
      setHere3dView({ zoom: drag.startZoom * metrics.distance / drag.startDistance }, frameTime);
    if (drag.intent === "pan") panHereWalk(drag, dx, dy, settle, frameTime);
  }

  function startHere3dDrag(evt) {
    if (!here3dActive()) return;
    const mapEl = here3dViewportForEvent(evt);
    if (!mapEl) return;
    const mousePan = evt.pointerType === "mouse" && hereMap3dImmersed && walkModule &&
      mapEl.id === "gwHereImmersiveViewport" && (evt.button === 2 || (evt.shiftKey && evt.button === 0));
    if (evt.pointerType === "mouse" && evt.button !== 0 && !mousePan) return;
    if (mousePan && (paintSession || !immersiveCamera || hereMap3dPointers.size)) return;
    if (evt.target.closest?.("button, input, label")) return;

    evt.preventDefault();
    hereMap3dPointers.set(evt.pointerId, {
      pointerId: evt.pointerId,
      x: evt.clientX,
      y: evt.clientY
    });
    mapEl.setPointerCapture?.(evt.pointerId);
    beginHere3dGesture(mapEl);
    if (mousePan) {
      // Keep the gesture chosen at pointer-down even if Shift is released early.
      interactions?.cancel();
      hereMap3dDrag.mode = "mouse-pan";
      hereMap3dDrag.view = immersiveCamera.view;
      hereMap3dDrag.startYaw = immersiveCamera.view.headingDeg;
      hereMap3dDrag.selectionOrigin = immersiveCamera.cameraCell;
    } else if (hereMap3dImmersed) interactions?.down(evt, hereMap3dPointers.size);
    markHere3dMotion();
  }

  function moveHere3dDrag(evt) {
    if (!hereMap3dDrag || !hereMap3dPointers.has(evt.pointerId)) return;
    evt.preventDefault();
    if (hereMap3dDrag.mode === "mouse-pan") return moveHereMousePan(hereMap3dDrag, evt);
    if (hereMap3dImmersed && interactions?.move(evt)) return;
    hereMap3dPointers.set(evt.pointerId, {
      pointerId: evt.pointerId,
      x: evt.clientX,
      y: evt.clientY
    });

    const metrics = here3dGestureMetrics();
    if (!metrics) return;

    if (hereMap3dDrag.mode === "pinch" && metrics.pointCount >= 2) {
      const zoomFactor = metrics.distance / Math.max(1, hereMap3dDrag.startDistance);
      const drag = hereMap3dDrag;
      if (walkSession && drag.view?.walk) {
        // Read both pointers after the browser has delivered this frame's moves.
        drag.pairFrame ??= requestAnimationFrame(now => moveHereWalkPair(drag, false, now));
        return;
      }
      const yaw = drag.startYaw + (metrics.midX - drag.startMidX) * HERE_3D_CAMERA.pinchYawDegPerPx;
      const pitchDelta = (metrics.midY - drag.startMidY) * HERE_3D_CAMERA.pinchPitchDegPerPx;
      applyHere3dDrag(drag, { yaw, zoom: drag.startZoom * zoomFactor }, pitchDelta);
      return;
    }

    if (hereMap3dDrag.mode === "pinch") {
      beginHere3dGesture(hereMap3dDrag.mapEl);
      return;
    }

    const yaw = hereMap3dDrag.startYaw +
      (metrics.x - hereMap3dDrag.startX) * HERE_3D_CAMERA.yawDragDegPerPx;
    if (walkSession) {
      walkSession.motion.look(yaw);
      hereMap3dDrag.orbit = true;
    }
    const pitchDelta = (metrics.y - hereMap3dDrag.startY) * HERE_3D_CAMERA.pitchDragDegPerPx;
    applyHere3dDrag(hereMap3dDrag, walkSession ? {} : { yaw }, pitchDelta);
  }

  function endHere3dDrag(evt) {
    if (!hereMap3dPointers.has(evt.pointerId)) return;
    if (hereMap3dDrag?.mode === "mouse-pan") {
      if (evt.type !== "pointercancel") moveHereMousePan(hereMap3dDrag, evt, true);
    } else if (hereMap3dImmersed) interactions?.up(evt);
    const mapEl = hereMap3dDrag?.mapEl || here3dViewportForEvent(evt);
    try {
      mapEl?.releasePointerCapture?.(evt.pointerId);
    } catch (err) {
      // Pointer capture may already be released by the browser.
    }

    const drag = hereMap3dDrag;
    if (walkSession && drag?.view?.walk && drag.mode === "pinch") {
      if (drag.pairFrame != null) cancelAnimationFrame(drag.pairFrame);
      if (evt.type !== "pointercancel") moveHereWalkPair(drag, true);
    }
    if (walkSession && drag?.orbit && window.__gwState?.lockToLocation)
      walkSession.motion.release(performance.now());
    hereMap3dPointers.delete(evt.pointerId);
    if (hereMap3dPointers.size) {
      beginHere3dGesture(mapEl);
      return;
    }

    hereMap3dDrag = null;
    endHere3dMotion(120);
  }

  function handleHere3dWheel(evt) {
    if (!here3dActive()) return;
    const mapEl = here3dViewportForEvent(evt);
    if (!mapEl) return;
    if (evt.target.closest?.("button, input, label")) return;

    evt.preventDefault();
    const factor = Math.exp(-Number(evt.deltaY || 0) * HERE_3D_CAMERA.wheelZoomPerPx);
    setHere3dView({ zoom: hereMap3dZoom * factor });
  }

  function bindHerePanelInteractions() {
    const panel = ensurePanel();
    if (!panel || panel.dataset.interactionsBound === "true") return;
    panel.dataset.interactionsBound = "true";

    panel.addEventListener("click", (evt) => {
      const downloadBtn = evt.target.closest?.("#gwHereObservationDownloadBtn");
      if (downloadBtn) {
        evt.preventDefault();
        evt.stopPropagation();
        if (!downloadBtn.disabled) downloadSelectionObservations();
        return;
      }

      const pyriteSeedBtn = evt.target.closest?.("#gwHerePyriteSeedBtn");
      if (pyriteSeedBtn) {
        evt.preventDefault();
        evt.stopPropagation();
        if (!pyriteSeedBtn.disabled) seedSelectionPyriteLake();
        return;
      }

      const pyriteToggleBtn = evt.target.closest?.("#gwHerePyriteToggleBtn");
      if (pyriteToggleBtn) {
        evt.preventDefault();
        evt.stopPropagation();
        if (!pyriteToggleBtn.disabled) togglePyriteLake();
        return;
      }

      const pyriteClearBtn = evt.target.closest?.("#gwHerePyriteClearBtn");
      if (pyriteClearBtn) {
        evt.preventDefault();
        evt.stopPropagation();
        if (!pyriteClearBtn.disabled) clearPyriteLake();
        return;
      }

      const home = evt.target.closest?.("#gwHerePieHome");
      if (home) {
        evt.preventDefault();
        evt.stopPropagation();
        zoomPieHome();
        return;
      }

      if (evt.target.closest?.(".gw-here-key")) {
        evt.preventDefault();
        evt.stopPropagation();
        window.GridWildClassroom.openKeyWindow(hereGuideContext());
        return;
      }
      if (evt.target.closest?.(".gw-here-discover")) {
        evt.preventDefault();
        evt.stopPropagation();
        openHereGenusCodex("*", true);
        return;
      }

      const taxonRow = evt.target.closest?.("[data-genus]");
      if (taxonRow) {
        evt.preventDefault();
        evt.stopPropagation();
        const genus = taxonRow.dataset.genus;
        openHereGenusCodex(genus);
        return;
      }

      const immerse3d = evt.target.closest?.("[data-here-3d-immerse]");
      if (immerse3d) {
        evt.preventDefault();
        evt.stopPropagation();
        setHereMap3dImmersed(!hereMap3dImmersed);
        return;
      }

      const rotate3d = evt.target.closest?.("[data-here-3d-rotate]");
      if (rotate3d) {
        evt.preventDefault();
        evt.stopPropagation();
        rotateHere3d(Number(rotate3d.getAttribute("data-here-3d-rotate")));
        return;
      }

      const reset3d = evt.target.closest?.("[data-here-3d-reset]");
      if (reset3d) {
        evt.preventDefault();
        evt.stopPropagation();
        resetHere3dView();
        return;
      }

      const slice = evt.target.closest?.("[data-pie-path]");
      if (slice) {
        evt.preventDefault();
        evt.stopPropagation();
        zoomPieTo(slice.dataset.piePath);
        return;
      }

      if (evt.target.closest?.("[data-pie-back]")) {
        evt.preventDefault();
        evt.stopPropagation();
        zoomPieBack();
        return;
      }

      if (evt.target.closest?.("#gwHerePieChart svg")) {
        evt.preventDefault();
        evt.stopPropagation();
        zoomPieBack();
      }
    });

    panel.addEventListener("change", (evt) => {
      const input = evt.target.closest?.("input[name='gwHereListView']");
      if (!input) return;

      const nextView = normalizeHereListView(input.value);
      if (nextView === hereListView) return;

      hereListView = nextView;
      rerenderTaxaListOnly();
    });

    panel.addEventListener("pointerdown", startHere3dDrag);
    panel.addEventListener("pointermove", moveHere3dDrag);
    panel.addEventListener("pointerup", endHere3dDrag);
    panel.addEventListener("pointercancel", endHere3dDrag);
    panel.addEventListener("wheel", handleHere3dWheel, { passive: false });
  }

  let hereMapMotionRefreshTimer = null;
  let hereMapMotionRefreshLastAt = 0;

  function currentHereMapContext() {
    const api = gridApi();
    if (!api) return null;
    const selection = window.GridWildSelectionTool?.getSelection?.() || null;
    const bounds = selection?.bounds || api.centerAreaBounds(HERE_RADIUS_CELLS);
    return { bounds, selection };
  }

  function renderHereMapOnlyForCurrentView(options = {}) {
    const api = gridApi();
    if (!api || herePaused() || !here3dActive() || paintSession) return;

    const mapEl = document.getElementById("gwHereMap");
    if (!mapEl) return;

    const context = currentHereMapContext();
    const bounds = context?.bounds;
    const selection = context?.selection || null;
    if (!bounds) return;

    if (options.motion !== true) requestHere3dOsmCoverage(bounds, selection);
    drawHereMaps(mapEl, bounds, selection, options.cameraOnly === true);
  }

  // Draw the local scene immediately on wake. The account snapshot, surveys
  // and niches arrive separately afterwards. Give them one fixed window to
  // share a rebuild, independent of GPS, gestures, navigation and tile events.
  function cancelWakeDataRefresh() {
    if (wakeDataTimer === null) return;
    clearTimeout(wakeDataTimer);
    wakeDataTimer = null;
  }

  function scheduleHereDataRefresh(delay) {
    if (herePaused()) return;
    if (!wakeUntil || performance.now() >= wakeUntil) {
      scheduleHereMapOnlyRefresh(delay);
      return;
    }
    if (wakeDataTimer !== null) return;
    wakeDataTimer = setTimeout(() => {
      wakeDataTimer = null;
      renderHereMapOnlyForCurrentView();
    }, 220);
  }

  function scheduleHereMapOnlyRefresh(delay = 10) {
    if (herePaused()) return;
    clearTimeout(hereMapOnlyRefreshTimer);
    hereMapOnlyRefreshTimer = setTimeout(
      () => {
        hereMapOnlyRefreshTimer = null;
        renderHereMapOnlyForCurrentView();
      },
      Math.max(0, Number(delay) || 0)
    );
  }

  function scheduleHereMapMotionRefresh() {
    if (herePaused() || !here3dActive()) return;
    if (!pannedSelection && window.GridWildSelectionTool?.getSelection?.()) return;
    if (walkSession && (window.__gwState?.lockToLocation || hereMap3dDrag?.intent === "pan")) return;

    markHere3dMotion(260);
    if (!hereMap3dImmersed) return;

    const now = Date.now();
    const waitMs = Math.max(0, 180 - (now - hereMapMotionRefreshLastAt));
    if (waitMs === 0) {
      clearTimeout(hereMapMotionRefreshTimer);
      hereMapMotionRefreshTimer = null;
      hereMapMotionRefreshLastAt = now;
      renderHereMapOnlyForCurrentView({ motion: true });
      return;
    }

    if (hereMapMotionRefreshTimer) return;
    hereMapMotionRefreshTimer = setTimeout(() => {
      hereMapMotionRefreshTimer = null;
      hereMapMotionRefreshLastAt = Date.now();
      renderHereMapOnlyForCurrentView({ motion: true });
    }, waitMs);
  }

  async function refresh() {
    if (herePaused()) return;
    const api = gridApi();
    if (!api || paintSession) return;

    // A full refresh already redraws the map with the latest data.
    if (conservePower) clearTimeout(hereMapOnlyRefreshTimer);
    ensurePanel();
    if (!herePanelOpen) {
      if (standalone3d) renderHereMapOnlyForCurrentView();
      return;
    }

    const token = ++refreshToken;
    const selection = window.GridWildSelectionTool?.getSelection?.() || null;
    const bounds = selection?.bounds || api.centerAreaBounds(HERE_RADIUS_CELLS);
    requestHere3dOsmCoverage(bounds, selection || null);
    const width = bounds.maxIx - bounds.minIx + 1;
    const height = bounds.maxIy - bounds.minIy + 1;
    const title = document.getElementById("gwHereTitle");
    const meta = document.getElementById("gwHereMeta");
    const mapEl = document.getElementById("gwHereMap");
    const pieChartEl = document.getElementById("gwHerePieChart");
    const taxaListEl = document.getElementById("gwHereTaxaList");
    const statsEl = document.getElementById("gwHereStats");
    const summary = summarizeCells(bounds, selection);
    const taxaContext = getTaxaBoundsForContext(bounds, selection);
    const taxaBounds = taxaContext.bounds;
    const filterSignature = api.activeFilterSignature?.() || "";
    const contextSignature = [
      selection?.signature || (selection ? "selection" : "here"),
      bounds.minIx,
      bounds.maxIx,
      bounds.minIy,
      bounds.maxIy,
      taxaBounds.minIx,
      taxaBounds.maxIx,
      taxaBounds.minIy,
      taxaBounds.maxIy,
      taxaContext.cells ? taxaContext.taxaCellCount : "bounds",
      filterSignature,
      taxaContext.capped ? "preview" : "full"
    ].join(":");

    if (title) title.textContent = selection?.label || (selection ? "Selection" : "Here");
    if (meta) {
      meta.textContent =
        selection?.cells?.length && selection.cells.length !== width * height
          ? `${selection.cells.length} cells`
          : `${width} x ${height}`;
    }
    if (mapEl) {
      drawHereMaps(mapEl, bounds, selection || null);
    }
    if (statsEl) {
      statsEl.innerHTML = renderHereStats(summary);
    }
    syncHereDownloadControl(selection);
    syncHerePyriteControl(selection);

    if (pieChartEl) {
      pieChartEl.innerHTML = `
        <svg viewBox="0 0 220 160" role="img" aria-label="Loading taxa">
          <text x="110" y="82" text-anchor="middle" font-size="11" font-weight="850" fill="rgba(239,230,211,0.64)">Reading taxa...</text>
        </svg>
      `;
    }
    if (taxaListEl) {
      taxaListEl.innerHTML = renderContextLists(
        "",
        `<div class="gw-here-taxa-heading">Reading taxa...</div>`
      );
    }

    const [record, observerDict] = await Promise.all([
      readTaxa(api, taxaContext),
      window.GridWildMeOverlayFilter?.isActive?.() ? null : api.loadObserverDictionary?.().catch(() => null)
    ]);
    if (token !== refreshToken || filterSignature !== (api.activeFilterSignature?.() || "")) return;
    herePieState.taxaContext = taxaContext;
    herePieState.observerDict = observerDict || null;
    herePieState.previewNote = taxaContext.capped
      ? `<div class="gw-here-taxa-heading">Taxa preview: ${taxaContext.taxaCellCount}/${taxaContext.cellCount} selected cells</div>`
      : "";
    if (window.GridWildRegions?.coverage?.(taxaBounds)) {
      const note = taxaPreview(taxaContext);
      herePieState.previewNote = note ? `<div class="gw-here-taxa-heading">${esc(note)}</div>` : "";
    }
    if (statsEl) {
      statsEl.innerHTML = renderHereStats(
        summarizeTaxaRecord(record, {
          ...summary,
          cells: taxaContext.taxaCellCount || summary.cells
        })
      );
    }
    if (herePieState.signature !== contextSignature) {
      resetPieState(record, contextSignature);
    } else {
      herePieState.record = record;
      herePieState.tree = makeTaxonomyTree(record);
      if (!findPieNode(herePieState.tree, herePieState.currentPath)) {
        herePieState.currentPath = "root";
        herePieState.pathStack = [];
      }
    }
    if (pieChartEl) pieChartEl.innerHTML = renderPie();
    if (taxaListEl) {
      taxaListEl.innerHTML = renderContextLists(herePieState.previewNote);
    }
  }

  function scheduleRefresh(delay = 90) {
    if (herePaused()) return;
    clearTimeout(scheduleRefresh.timer);
    scheduleRefresh.timer = setTimeout(refresh, delay);
  }

  function ensureSelectionLayer() {
    if (!window.map || !window.L) return null;
    if (!map.getPane("gwSelectionPane")) {
      map.createPane("gwSelectionPane");
      map.getPane("gwSelectionPane").style.zIndex = 735;
      map.getPane("gwSelectionPane").style.pointerEvents = "none";
    }

    if (!ensureSelectionLayer.layer) {
      ensureSelectionLayer.layer = L.layerGroup([], { pane: "gwSelectionPane" }).addTo(map);
    }

    return ensureSelectionLayer.layer;
  }

  function selectionTool() {
    let armed = false;
    let dragging = false;
    let startCell = null;
    let hoverCell = null;
    let selection = null;
    let draftRect = null;
    let finalRect = null;
    let activePointerId = null;
    let gestureState = null;

    function button() {
      return document.getElementById("gwHudSelectTool");
    }

    function mapContainer() {
      return map?.getContainer?.() || document.getElementById("map");
    }

    function isGestureEnabled(handler) {
      return typeof handler?.enabled === "function" ? handler.enabled() : true;
    }

    function setMapGesturesLocked(locked) {
      const container = mapContainer();
      if (locked) {
        if (!gestureState) {
          gestureState = {
            dragging: isGestureEnabled(map.dragging),
            touchZoom: isGestureEnabled(map.touchZoom),
            doubleClickZoom: isGestureEnabled(map.doubleClickZoom)
          };
        }
        map.dragging?.disable?.();
        map.touchZoom?.disable?.();
        map.doubleClickZoom?.disable?.();
        if (container) container.style.touchAction = "none";
        return;
      }

      if (gestureState?.dragging) map.dragging?.enable?.();
      if (gestureState?.touchZoom) map.touchZoom?.enable?.();
      if (gestureState?.doubleClickZoom) map.doubleClickZoom?.enable?.();
      gestureState = null;
      if (container) container.style.touchAction = "";
    }

    function syncButton() {
      const btn = button();
      if (!btn) return;
      btn.classList.toggle("is-armed", armed);
      btn.classList.toggle("has-selection", !!selection);
      btn.setAttribute("aria-pressed", armed || selection ? "true" : "false");
      btn.setAttribute(
        "aria-label",
        selection ? "Clear selection" : armed ? "Cancel cell selection" : "Select cells"
      );
      btn.title = selection ? "Clear selection" : armed ? "Cancel selection" : "Select cells";
      document.body.classList.toggle("gw-selection-active", armed);
    }

    function fireChange() {
      window.dispatchEvent(
        new CustomEvent("gridwild:selectionchange", {
          detail: { selection }
        })
      );
      if (selection) setHerePanelOpen(true);
      scheduleRefresh(10);
    }

    function drawRect(bounds, final = false) {
      const layer = ensureSelectionLayer();
      const api = gridApi();
      if (!layer || !api || !bounds) return null;
      const rect = L.rectangle(api.boundsToLatLngBounds(bounds), {
        pane: "gwSelectionPane",
        interactive: false,
        className: "gw-map-selection-rect",
        color: "#ffe7a3",
        weight: final ? 2.8 : 2,
        opacity: final ? 0.98 : 0.78,
        dashArray: final ? "8 5" : "4 5",
        fillColor: "#ffe7a3",
        fillOpacity: final ? 0.08 : 0.05
      });
      rect.addTo(layer);
      return rect;
    }

    function hydrateCells(rawCells = []) {
      const api = gridApi();
      const me = window.GridWildMeOverlayFilter;
      const personal = me?.isActive() && me.cellReader();
      const seen = new Set();
      return (Array.isArray(rawCells) ? rawCells : [])
        .map((cell) => ({
          ix: Math.floor(Number(cell?.ix)),
          iy: Math.floor(Number(cell?.iy))
        }))
        .filter((cell) => Number.isFinite(cell.ix) && Number.isFinite(cell.iy))
        .filter((cell) => {
          const key = `${cell.ix},${cell.iy}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((cell) => {
          const key = `${cell.ix},${cell.iy}`;
          const metrics = personal
            ? personal(cell.ix, cell.iy)
            : api?.metricsForCell?.(cell.ix, cell.iy) ||
            window.getGridWildRuntimeMetricsForCell?.(cell.ix, cell.iy) ||
            window.__richGridMetrics?.get?.(key) ||
            window.__staticGridCounts?.get?.(key) ||
            null;
          return {
            ...cell,
            key,
            metrics: metrics || null,
            style: metrics ? api?.metricsToFill?.(metrics) || null : null,
            bounds: api?.cellBounds?.(cell.ix, cell.iy) || null
          };
        });
    }

    function normalizedSelectionFromCells(rawCells = [], options = {}) {
      const cells = hydrateCells(rawCells);
      const bounds = options.bounds || boundsForCells(cells);
      if (!cells.length || !bounds) return null;
      const signatureParts = [
        options.source || "cells",
        options.label || "Selection",
        bounds.minIx,
        bounds.maxIx,
        bounds.minIy,
        bounds.maxIy,
        cells.length,
        cells.slice(0, 16).map(keyForCell).join("|")
      ];
      return {
        bounds,
        cells,
        cellKeys: new Set(cells.map(keyForCell).filter(Boolean)),
        rings: Array.isArray(options.rings) ? options.rings : [],
        label: options.label || "Selection",
        source: options.source || "cells",
        signature: options.signature || signatureParts.join(":")
      };
    }

    function drawSelectionShape(nextSelection) {
      const layer = ensureSelectionLayer();
      const api = gridApi();
      if (!layer || !api || !nextSelection?.bounds) return null;

      const rings = (Array.isArray(nextSelection.rings) ? nextSelection.rings : [])
        .map((ring) =>
          (Array.isArray(ring) ? ring : [])
            .map((point) => ({
              lat: Number(point?.lat ?? point?.[0]),
              lng: Number(point?.lng ?? point?.[1])
            }))
            .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng))
        )
        .filter((ring) => ring.length >= 3);

      if (rings.length && window.L) {
        const group = L.layerGroup([], { pane: "gwSelectionPane" }).addTo(layer);
        rings.forEach((ring) => {
          L.polygon(
            ring.map((point) => [point.lat, point.lng]),
            {
              pane: "gwSelectionPane",
              interactive: false,
              className: "gw-map-selection-rect",
              color: "#ffe7a3",
              weight: 2.8,
              opacity: 0.98,
              dashArray: "8 5",
              fillColor: "#ffe7a3",
              fillOpacity: 0.08
            }
          ).addTo(group);
        });
        return group;
      }

      const cells = Array.isArray(nextSelection.cells) ? nextSelection.cells : [];
      if (nextSelection.source === "paint" && window.L) {
        // Keep holes and disconnected strokes on return to 2D, with one Leaflet path.
        const polygons = cells.map(({ ix, iy }) => {
          const box = api.boundsToLatLngBounds({ minIx: ix, maxIx: ix, minIy: iy, maxIy: iy });
          return [[box.getSouthWest(), box.getSouthEast(), box.getNorthEast(), box.getNorthWest()]];
        });
        return L.polygon(polygons, {
          pane: "gwSelectionPane", interactive: false, className: "gw-map-selection-rect",
          color: "#ffe7a3", weight: 1.4, fillOpacity: 0.14
        }).addTo(layer);
      }

      if (nextSelection.source !== "lasso" && cells.length && cells.length <= 260 && window.L) {
        const group = L.layerGroup([], { pane: "gwSelectionPane" }).addTo(layer);
        cells.forEach((cell) => {
          L.rectangle(
            api.boundsToLatLngBounds({
              minIx: cell.ix,
              maxIx: cell.ix,
              minIy: cell.iy,
              maxIy: cell.iy
            }),
            {
              pane: "gwSelectionPane",
              interactive: false,
              className: "gw-map-selection-rect",
              color: "#ffe7a3",
              weight: 1.4,
              opacity: 0.76,
              dashArray: "4 4",
              fillColor: "#ffe7a3",
              fillOpacity: 0.06
            }
          ).addTo(group);
        });
        return group;
      }

      return drawRect(nextSelection.bounds, true);
    }

    function applySelection(nextSelection, options = {}) {
      const layer = ensureSelectionLayer();
      if (!layer || !nextSelection) return null;
      stopPainting();
      if (draftRect) {
        layer.removeLayer(draftRect);
        draftRect = null;
      }
      if (finalRect) layer.removeLayer(finalRect);
      finalRect = drawSelectionShape(nextSelection);
      selection = nextSelection;
      armed = false;
      dragging = false;
      startCell = null;
      hoverCell = null;
      activePointerId = null;
      setMapGesturesLocked(false);
      syncButton();
      fireChange();
      if (options.toast !== false)
        toast(options.toastMessage || `${selection.cells.length} cells selected`);
      return selection;
    }

    function redrawDraft() {
      const layer = ensureSelectionLayer();
      const api = gridApi();
      if (!layer || !api || !startCell || !hoverCell) return;
      if (draftRect) layer.removeLayer(draftRect);
      draftRect = drawRect(api.normalizeCellBounds(startCell, hoverCell), false);
    }

    function setFinal(bounds) {
      const nextSelection = normalizedSelectionFromCells(
        gridApi()?.cellsForBounds?.(bounds) || [],
        {
          bounds,
          label: "Selection",
          source: "lasso"
        }
      );
      applySelection(nextSelection);
    }

    function clearSelection() {
      stopPainting();
      const layer = ensureSelectionLayer();
      if (draftRect && layer) layer.removeLayer(draftRect);
      if (finalRect && layer) layer.removeLayer(finalRect);
      draftRect = null;
      finalRect = null;
      selection = null;
      dragging = false;
      startCell = null;
      hoverCell = null;
      armed = false;
      activePointerId = null;
      setMapGesturesLocked(false);
      syncButton();
      fireChange();
    }

    function stopPainting() {
      if (!paintSession) return;
      paintSession.stop();
      paintSession = null;
      scheduleRefresh(10);
    }

    function finishPainting(cells) {
      if (!cells?.length) return cancelArm();
      // An immersive Here puck normally exits 3D on restore. Keep the map open
      // and use the same report overlay as the direct tool-wheel entry.
      if (!standalone3d) {
        hideHere3dPuck({ suppressDismiss: true });
        standalone3d = true;
      }
      applySelection(normalizedSelectionFromCells(cells, { source: "paint" }));
    }

    function arm() {
      if (hereMap3dImmersed) {
        if (hereMap3dPointers.size) return;
        paintSession = window.GridWildHereSelection?.start(
          ensureImmersiveViewport(), interactions?.currentScene(), hudCards, MAX_SELECTION_TAXA_CELLS,
          finishPainting, feedback
        );
        if (!paintSession) return toast("3D selection unavailable. Try the 2D map.");
        moments?.stop();
        walkSession?.gait?.cancel();
        interactions.cancel();
        interactions.close(false);
        if (standalone3d && herePanelOpen) setHerePanelOpen(false);
        armed = true;
        syncButton();
        return;
      }
      armed = true;
      setMapGesturesLocked(true);
      syncButton();
      toast("Drag to select cells");
    }

    function cancelArm() {
      stopPainting();
      armed = false;
      dragging = false;
      startCell = null;
      hoverCell = null;
      if (draftRect) {
        ensureSelectionLayer()?.removeLayer(draftRect);
        draftRect = null;
      }
      activePointerId = null;
      setMapGesturesLocked(false);
      syncButton();
    }

    function toggleFromButton() {
      if (selection) {
        clearSelection();
        return;
      }

      if (armed) {
        cancelArm();
        return;
      }

      arm();
    }

    function onMouseDown(evt) {
      if (!armed || !evt?.latlng) return;
      evt.originalEvent?.preventDefault?.();
      evt.originalEvent?.stopPropagation?.();
      setMapGesturesLocked(true);
      dragging = true;
      startCell = gridApi().latLngToCell(evt.latlng);
      hoverCell = startCell;
      redrawDraft();
    }

    function onMouseMove(evt) {
      if (!armed || !dragging || !evt?.latlng) return;
      hoverCell = gridApi().latLngToCell(evt.latlng);
      redrawDraft();
    }

    function onMouseUp(evt) {
      if (!armed || !dragging) return;
      evt.originalEvent?.preventDefault?.();
      evt.originalEvent?.stopPropagation?.();
      hoverCell = evt?.latlng ? gridApi().latLngToCell(evt.latlng) : hoverCell;
      setFinal(gridApi().normalizeCellBounds(startCell, hoverCell));
    }

    function latLngForDomEvent(evt) {
      const source = evt?.changedTouches?.[0] || evt?.touches?.[0] || evt;
      if (
        !source ||
        !Number.isFinite(Number(source.clientX)) ||
        !Number.isFinite(Number(source.clientY))
      )
        return null;
      return map.mouseEventToLatLng(source);
    }

    function beginDomDrag(evt) {
      if (!armed || dragging) return;
      if (evt.pointerType === "mouse") return;
      const latlng = latLngForDomEvent(evt);
      if (!latlng) return;

      evt.preventDefault?.();
      evt.stopPropagation?.();
      activePointerId = Number.isFinite(evt.pointerId) ? evt.pointerId : "touch";
      if (Number.isFinite(evt.pointerId)) {
        mapContainer()?.setPointerCapture?.(evt.pointerId);
      }
      setMapGesturesLocked(true);
      dragging = true;
      startCell = gridApi().latLngToCell(latlng);
      hoverCell = startCell;
      redrawDraft();
    }

    function moveDomDrag(evt) {
      if (!armed || !dragging) return;
      if (Number.isFinite(evt.pointerId) && activePointerId !== evt.pointerId) return;
      const latlng = latLngForDomEvent(evt);
      if (!latlng) return;

      evt.preventDefault?.();
      evt.stopPropagation?.();
      hoverCell = gridApi().latLngToCell(latlng);
      redrawDraft();
    }

    function finishDomDrag(evt) {
      if (!armed || !dragging) return;
      if (Number.isFinite(evt.pointerId) && activePointerId !== evt.pointerId) return;
      const latlng = latLngForDomEvent(evt);

      evt.preventDefault?.();
      evt.stopPropagation?.();
      if (latlng) hoverCell = gridApi().latLngToCell(latlng);
      if (startCell && hoverCell) {
        setFinal(gridApi().normalizeCellBounds(startCell, hoverCell));
      } else {
        cancelArm();
      }
    }

    function bind() {
      const btn = button();
      if (!btn || btn.dataset.bound === "true") return;
      btn.dataset.bound = "true";
      btn.addEventListener("click", toggleFromButton);
      map.on("mousedown", onMouseDown);
      map.on("mousemove", onMouseMove);
      map.on("mouseup", onMouseUp);
      map.on("mouseout", onMouseUp);
      const container = mapContainer();
      if (container) {
        container.addEventListener("pointerdown", beginDomDrag);
        container.addEventListener("pointermove", moveDomDrag);
        container.addEventListener("pointerup", finishDomDrag);
        container.addEventListener("pointercancel", finishDomDrag);
        container.addEventListener("touchstart", beginDomDrag, { passive: false });
        container.addEventListener("touchmove", moveDomDrag, { passive: false });
        container.addEventListener("touchend", finishDomDrag, { passive: false });
        container.addEventListener("touchcancel", finishDomDrag, { passive: false });
      }
      syncButton();
    }

    return {
      bind,
      cancelDraft: () => { if (armed) cancelArm(); },
      clear: clearSelection,
      getSelection: () => selection,
      setSelectionFromCells: (cells, options = {}) =>
        applySelection(normalizedSelectionFromCells(cells, options), options)
    };
  }

  function init() {
    if (!window.map || !window.L) return;
    injectStyles();
    ensureButton();
    ensurePanel();
    ensureImmersiveViewport();
    bindHerePanelInteractions();
    syncHerePanelState();

    window.GridWildSelectionTool = window.GridWildSelectionTool || selectionTool();
    window.GridWildSelectionTool.bind();

    window.GridWildHerePanel = window.GridWildHerePanel || {
      beginFieldMapPan(yaw) {
        const selection = window.GridWildSelectionTool.getSelection();
        if (selection && !pannedSelection) {
          pannedSelection = selection;
          fieldMapYaw = yaw;
        }
        interactions?.close(false);
      },
      raiseLocationPatch: patch => discovery?.active() && interactions.raiseLocationPatch(patch),
      readGuideArea,
      surveyScene,
      getSurveyCamera,
      getVistaScene: () => immersiveCamera,
      getWeather: () => weather?.status(),
      weatherSummary: () => weather?.summary() ?? "Weather unavailable.",
      restoreVistaCamera(view) {
        if (paintSession) return false;
        const enter = view.mode === "3d";
        setHerePanelOpen(false, { refresh: false });
        stopWalkCamera();
        setHereMap3dImmersed(enter, { standalone: enter, refresh: false });
        if (enter) {
          beforeVista = { pitch: hereMap3dPitchDeg, zoom: hereMap3dZoom, adjustment: hereOverviewAdjustment };
          vistaFrame = view;
          pauseWeather();
          fieldMapYaw = view.bearing;
          hereMap3dZoom = view.cameraZoom;
          const tilt = hereOverviewTilt(view.cameraZoom);
          hereMap3dPitchDeg = view.basePitch ?? clamp(view.pitch - tilt, 16, 78);
          hereOverviewAdjustment = tilt ? { tilt, delta: view.pitch - hereMap3dPitchDeg - tilt } : null;
          terrainScene = immersiveCamera = null;
          scheduleHereMapOnlyRefresh(0);
        } else releaseHereTerrain();
        return true;
      },
      refresh,
      scheduleRefresh,
      open: () => setHerePanelOpen(true),
      close: () => setHerePanelOpen(false),
      toggle: toggleHerePanel,
      isOpen: () => herePanelOpen,
      setImmersed: (immersed) => setHereMap3dImmersed(immersed),
      isImmersed: () => hereMap3dImmersed,
      getWalkingFocus() {
        const point = hereMap3dImmersed && walkSession?.view?.walk?.focus;
        return point ? gridPointToLatLng(point.ix, point.iy) : null;
      }
    };

    const investigate = investigateButton();
    if (investigate && investigate.dataset.bound !== "true") {
      investigate.dataset.bound = "true";
      investigate.addEventListener("click", toggleHerePanel);
    }

    map.on("move zoom", scheduleHereMapMotionRefresh);
    map.on("moveend", () => {
      if (hereMap3dImmersed && window.GridWildHereLayers && window.__gwState?.godsEyeEnabled &&
          !window.__gwState.lockToLocation && !paintSession) window.markCenterMacroVisitedByGodsEye?.();
    });
    for (const event of ["gridwild:gpscirclechange", "gridwild:nichesparklechange",
      "gridwild:linesontopchange", "gridwild:coarsebinsizechange", "gridwild:unitschange"]) {
      window.addEventListener(event, () => {
        if (!hereMap3dImmersed || !window.GridWildHereLayers) return;
        if (event === "gridwild:unitschange") navigation?.invalidate();
        scheduleHereMapOnlyRefresh(20);
      });
    }
    map.on("moveend zoomend resize", (event) => {
      // GPS also pans the underlying Leaflet map. A move within the same cell
      // is already handled by the walk pose. Keep zoom, resize, new cells,
      // selections and independent data notifications on the full refresh path.
      if (optimizeCamera && event.type === "moveend" && walkSession?.view?.walk?.following &&
          window.__gwState?.lockToLocation && !window.GridWildSelectionTool?.getSelection?.()) {
        const center = gridApi()?.centerCell?.();
        const previous = terrainScene?.world.centerCell;
        if (center && previous && center.ix === previous.ix && center.iy === previous.iy) return;
        // The walking frame handles re-anchoring. Do not rebuild a second
        // time for Leaflet following GPS. Keep the Here report live when open.
        // A raw GPS pan can be ahead of the animated pose or have been
        // rejected for poor accuracy. Only the pose should move the mesh.
        const gpsPan = steadyGps && Date.now() < window.__gwState.programmaticAutoCenterUntil;
        if (bufferWalk && terrainRenderer && standalone3d && !herePanelOpen && !vistaFrame &&
            center && previous && (gpsPan ||
              walkModule.withinApron?.(previous.ix, previous.iy, center.ix, center.iy))) {
          if (gpsPan && walkSession.fix?.accuracyMeters > 40) return;
          requestHere3dOsmCoverage(gridApi().centerAreaBounds(HERE_RADIUS_CELLS), null);
          return;
        }
      }
      if (!window.GridWildSelectionTool?.getSelection?.()) scheduleRefresh();
      else scheduleRefresh(200);
    });
    window.addEventListener("gridwild:selectionchange", () => {
      pannedSelection = null;
      fieldMapYaw = null;
      scheduleRefresh(10);
    });
    if (navigation) {
      const refreshNavigation = () => {
        if (!here3dActive()) return;
        const targetChanged = navigation.invalidate();
        if (targetChanged || (hereMap3dImmersed && !walkSession)) scheduleHereMapOnlyRefresh();
        else if (walkSession) queueWalkFrame();
      };
      window.addEventListener("gwQuestNavigationChanged", refreshNavigation);
      window.addEventListener("offline", refreshNavigation);
      window.addEventListener("online", refreshNavigation);
    }
    window.addEventListener("gridwild:filterschange", () => {
      cancelHereHeat();
      scheduleRefresh(10);
    });
    const refreshRelief = (event) => {
      // Resume also wakes the survey preview. Here already requested the
      // current ground on visibilitychange. New tile deliveries still redraw.
      if (batchWake && event.detail?.resumed) return;
      if (!document.hidden && here3dActive() && !paintSession && !hereMap3dDrag)
        scheduleHereMapOnlyRefresh(20);
    };
    window.addEventListener("gwReliefReady", refreshRelief);
    window.addEventListener("gwReliefChange", refreshRelief);
    for (const name of ["gwWeatherChange", "gwSurveyDesignerVisibility", "online", "offline"])
      window.addEventListener(name, () => syncWeather(true));
    window.addEventListener("gwNatureMotionChange", () => {
      if (walkSession) {
        walkSession.breezeStart = null;
        scheduleHereMapOnlyRefresh();
      }
    });
    window.addEventListener("gridwild:renderdistance", () => {
      cancelHereHeat();
      if (hereMap3dImmersed) scheduleHereMapOnlyRefresh();
    });
    window.addEventListener("online", () => {
      if (here3dActive()) scheduleHereMapOnlyRefresh();
    });
    window.addEventListener("offline", cancelHereHeat);
    window.addEventListener("gridwild:heatchange", () => scheduleRefresh(10));
    window.addEventListener("gridwild:lenschange", () => {
      cancelHereHeat();
      if (herePanelOpen || standalone3d) scheduleRefresh(10);
    });
    window.addEventListener("gridwild:heatmetadata", () => {
      if ((herePanelOpen || standalone3d) && gridApi()?.hereNeedsMetadata?.()) {
        if (here3dActive()) scheduleHereMapOnlyRefresh(60);
        else scheduleRefresh(60);
      }
    });
    window.addEventListener("gridwild:patchviewchange", () => scheduleRefresh(10));
    window.addEventListener("gwPatchesChanged", () => scheduleRefresh(40));
    for (const event of ["gwBootstrapReady", "gridwild:surveyviewchange", "online"])
      window.addEventListener(event, loadVisibleSurveys);
    for (const event of ["gwSurveyGeometryChanged", "gwNicheGeometryChanged", "gwPathRibbonChanged"]) {
      window.addEventListener(event, () => {
        if (hereMap3dImmersed && window.GridWildHereFeatures) {
          // The niche layer also announces an empty result on reconnect.
          // Removing the last displayed niche still needs a redraw.
          if (batchWake && event === "gwNicheGeometryChanged" && immersiveCamera &&
              !immersiveCamera.world.niches?.length && !window.GridWildLocalNiches?.getNiches?.().length)
            return;
          if (event === "gwPathRibbonChanged") scheduleHereMapOnlyRefresh(30);
          else scheduleHereDataRefresh(30);
        }
      });
    }
    window.addEventListener("gwPatchPreviewsChanged", () => {
      if (hereMap3dImmersed && interactions) scheduleHereMapOnlyRefresh(30);
    });
    document.addEventListener("keydown", (event) => {
      if (!hereMap3dImmersed || event.key !== "Escape") return;
      if (paintSession) window.GridWildSelectionTool.cancelDraft();
      else interactions?.close();
    });
    for (const event of [
      "gwBootstrapReady",
      "gwBootstrapDetailsReady",
      "gwCharacterChanged",
      "gwEconomyChanged"
    ]) {
      window.addEventListener(event, () => {
        if (!here3dActive()) return;
        if (event === "gwBootstrapReady" || event === "gwBootstrapDetailsReady") scheduleHereDataRefresh(10);
        else scheduleHereMapOnlyRefresh();
      });
    }
    window.addEventListener("gwUserLocationUpdated", () => {
      if (herePaused() || paintSession) return;
      if (walkSession) {
        if (!conservePower || walkSession.locked !== window.__gwState?.lockToLocation ||
            updateWalkFix(walkSession, performance.now())) queueWalkFrame();
      } else if (here3dActive()) scheduleHereMapOnlyRefresh();
    });
    function walkHeading(value) {
      if (!walkSession) return;
      const changed = walkSession.motion.heading(value, performance.now(), reducedMotion?.matches);
      if (!optimizeCamera || changed !== false) queueWalkFrame();
    }
    window.addEventListener("gwHereHeading", (event) => walkHeading(event.detail));
    window.addEventListener("gwCompassReady", () => {
      if (walkSession) walkHeading(window.GridWildCompass?.getState?.()?.heading);
      else if (here3dActive()) scheduleHereMapOnlyRefresh();
    });
    document.getElementById("recenterFab")?.addEventListener("click", () => {
      leaveVistaCamera();
      if (!hereMap3dImmersed) return;
      const tool = window.GridWildSelectionTool;
      if (paintSession || tool.getSelection()) {
        if (standalone3d && herePanelOpen) setHerePanelOpen(false);
        interactions?.cancel();
        interactions?.close(false);
        tool.clear();
      }
      walkSession?.motion.recenter();
      scheduleHereMapOnlyRefresh();
    });
    document.addEventListener("visibilitychange", () => {
      syncHereActivity();
      if (document.hidden) {
        pauseWeather();
        cancelHereHeat();
        interactions?.cancel();
        feedback?.clear();
        if (vistaFrame && !window.__gwState?.lockToLocation && walkSession?.view)
          fieldMapYaw = walkSession.view.headingDeg;
        stopWalkCamera();
      } else if (here3dActive()) {
        if (batchWake && hereMap3dImmersed && !vistaFrame && !paintSession)
          wakeUntil = performance.now() + 1500;
        if (conservePower && herePanelOpen) scheduleRefresh(10);
        else scheduleHereMapOnlyRefresh();
      }
    });
    window.addEventListener("gwOsmFeaturesUpdated", () => scheduleRefresh(40));
    window.addEventListener("gwRecentINatUpdated", () => scheduleRefresh(80));
    window.addEventListener("gwRecentINatProgress", (evt) =>
      setHereDownloadProgress(evt.detail || {})
    );
    window.addEventListener("gwPyriteLakeUpdated", () => scheduleRefresh(40));
    window.addEventListener("gwPyriteLakeProgress", (evt) =>
      setHerePyriteProgress(evt.detail || {})
    );
    window.addEventListener("resize", () => {
      if (hereMap3dImmersed || terrainRenderer) scheduleRefresh(20);
    });
    document.addEventListener("change", (evt) => {
      if (hereMap3dImmersed && window.GridWildHereLayers && evt.target?.matches?.(
        "#toggleFog, #toggleFogSmoothing, #toggleGodsEye, #toggleSuperchunkHeat, #toggleOsmBuildings, #toggleLockLocation"
      )) {
        if (evt.target.id === "toggleGodsEye" && evt.target.checked)
          window.markCenterMacroVisitedByGodsEye?.();
        scheduleHereMapOnlyRefresh(20);
      }
      if (
        evt.target?.matches?.(
          "[data-iconic], #taxaChecklist input, #toggleHeat, #toggleHeatZThreshold, input[name='heatMetric'], #gwHeatZThresholdInput"
        )
      ) {
        scheduleRefresh(10);
      }
    });
    document.addEventListener("input", (evt) => {
      if (evt.target?.matches?.("#gwHeatZThresholdSlider, #gwHeatZThresholdInput")) {
        scheduleRefresh(10);
      }
    });
    document.addEventListener("click", (evt) => {
      if (evt.target?.closest?.("#gwHudHighContrastToggle, #gwHeatZThresholdDirectionBtn")) {
        scheduleRefresh(10);
      }
    });
    window.addEventListener("load", () => scheduleRefresh(250));
    scheduleRefresh(200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
