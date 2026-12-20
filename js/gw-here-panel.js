(function () {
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

  const HERE_MAP_3D_STORAGE_KEY = "gw_here_map_3d_enabled";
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
  const HERE_3D_QUEST_TARGET_MAX_CELLS = 420;
  const HERE_3D_QUEST_TARGET_MAX_REGIONS = 24;
  const HERE_LIST_VIEWS = [
    { id: "common", label: "Common Taxa" },
    { id: "rare", label: "Rare Taxa" },
    { id: "observers", label: "Top Observers" }
  ];
  let hereMap3dEnabled = localStorage.getItem(HERE_MAP_3D_STORAGE_KEY) === "true";
  let hereMap3dExpanded = false;
  let hereMap3dImmersed = false;
  let hereMap3dYawOffsetDeg = 0;
  let hereMap3dPitchDeg = 48;
  let hereMap3dZoom = 1;
  let hereMap3dDrag = null;
  let hereMap3dMotionUntil = 0;
  let hereMap3dMotionSettleTimer = null;
  let here3dPuckActive = false;
  let here3dPuckSuppressDismiss = false;
  let hereInsetPanDrag = null;
  const hereInsetPointers = new Map();
  const hereMap3dPointers = new Map();
  let hereMapOnlyRefreshTimer = null;
  let hereCameraFrame = null;
  let hereListView = "common";
  let genusCodexScriptPromise = null;
  let hereCodexOpeningGenus = "";
  let hereCodexOpeningToken = 0;
  let hereElevationCacheLoaded = false;
  let hereElevationFetchInFlight = false;
  let hereElevationFetchQueued = false;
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
  const hereFeatureRings = new WeakMap();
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
    minZoom: 0.55,
    maxZoom: 2.65,
    minEffectiveZoom: 0.22,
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
  const HERE_3D_PATCH_MAX_LABELS = 5;
  const HERE_3D_PATCH_MAX_RING_POINTS = 140;
  const HERE_3D_ROAD_MAX_LABELS = 8;
  const HERE_3D_PLACE_MAX_LABELS = 10;
  const HERE_3D_HABITAT_MAX_FEATURES = 42;
  const HERE_3D_WATER_MAX_FEATURES = 48;
  const HERE_3D_BUILDING_MAX_FEATURES = 96;
  const HERE_3D_BUILDING_MAX_POINTS = 34;
  const HERE_3D_BARRIER_MAX_EDGES = 160;
  const HERE_3D_GROUND_DETAIL_MAX_MARKS = 180;
  const HERE_3D_GROUND_MAX_QUADS = 720;
  const HERE_3D_TREE_MAX_SPRITES = 104;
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
      showBuildings: false,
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
      buildingScale: 0,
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
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 8px;
      }

      .gw-here-title {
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

      .gw-here-map {
        position: relative;
        width: 100%;
        aspect-ratio: 1 / 0.72;
        overflow: hidden;
        border: 1px solid rgba(240,209,138,0.26);
        border-radius: 6px;
        background: rgba(8, 10, 9, 0.56);
      }

      .gw-here-immersive-viewport {
        position: fixed;
        inset: 0;
        z-index: 1188;
        overflow: hidden;
        pointer-events: auto;
        background:
          radial-gradient(circle at 50% 18%, rgba(240,209,138,0.12), transparent 42%),
          linear-gradient(180deg, rgba(12,18,17,0.98), rgba(5,7,7,0.99));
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

      body.gw-here-3d-immersed .gw-map-scale-hatch {
        opacity: 0;
      }

      .gw-here-map.is-immersed-inset {
        background:
          radial-gradient(circle at 50% 50%, rgba(240,209,138,0.08), transparent 54%),
          rgba(8, 10, 9, 0.62);
        touch-action: none;
        cursor: grab;
      }

      .gw-here-map.is-immersed-inset:active {
        cursor: grabbing;
      }

      .gw-here-hud-mirror {
        position: absolute;
        inset: 0;
        overflow: hidden;
        background:
          radial-gradient(circle at 50% 46%, rgba(118,231,191,0.08), transparent 48%),
          linear-gradient(180deg, rgba(9,12,10,0.92), rgba(4,6,6,0.98));
      }

      .gw-here-hud-mirror-map {
        position: absolute;
        inset: 0;
        z-index: 1;
      }

      .gw-here-hud-mirror-map svg {
        display: block;
        width: 100%;
        height: 100%;
      }

      .gw-here-hud-mirror::after {
        content: "";
        position: absolute;
        inset: 0;
        z-index: 2;
        pointer-events: none;
        background:
          linear-gradient(180deg, rgba(255,255,255,0.06), transparent 24%),
          radial-gradient(circle at 50% 50%, transparent 55%, rgba(0,0,0,0.28) 100%);
        box-shadow:
          inset 0 0 0 1px rgba(255,231,163,0.08),
          inset 0 0 22px rgba(0,0,0,0.30);
      }

      .gw-here-hud-mirror-reticle {
        position: absolute;
        left: 50%;
        top: 50%;
        z-index: 4;
        width: 28px;
        height: 28px;
        margin: -14px 0 0 -14px;
        border: 1px solid rgba(255,231,163,0.42);
        border-radius: 999px;
        pointer-events: none;
        opacity: 0.86;
      }

      .gw-here-hud-mirror-reticle::before,
      .gw-here-hud-mirror-reticle::after {
        content: "";
        position: absolute;
        background: rgba(255,231,163,0.46);
      }

      .gw-here-hud-mirror-reticle::before {
        left: 50%;
        top: -5px;
        bottom: -5px;
        width: 1px;
      }

      .gw-here-hud-mirror-reticle::after {
        top: 50%;
        left: -5px;
        right: -5px;
        height: 1px;
      }

      .gw-here-map-toggle {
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
        color: rgba(239,230,211,0.72);
        box-shadow: 0 5px 12px rgba(0,0,0,0.28);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }

      .gw-here-map-toggle input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }

      .gw-here-map-toggle-mark {
        width: 11px;
        height: 7px;
        border-left: 2px solid currentColor;
        border-bottom: 2px solid currentColor;
        transform: rotate(-45deg) translate(1px, -1px);
        opacity: 0.28;
      }

      .gw-here-map-toggle input:checked + .gw-here-map-toggle-mark {
        color: #f0d18a;
        opacity: 1;
      }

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

      .gw-here-map.is-expanded {
        position: fixed;
        top: max(72px, calc(env(safe-area-inset-top) + 72px));
        right: 14px;
        width: min(680px, calc(100vw - 28px));
        height: min(520px, calc(100vh - 138px));
        aspect-ratio: auto;
        z-index: 1580;
        border-color: rgba(240,209,138,0.58);
        box-shadow:
          0 24px 90px rgba(0,0,0,0.62),
          inset 0 1px 0 rgba(255,255,255,0.08),
          0 0 0 1px rgba(255,231,163,0.10);
      }

      .gw-here-map-expand {
        position: absolute;
        top: 31px;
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
        font-size: 14px;
        font-weight: 950;
        line-height: 1;
      }

      .gw-here-map.is-expanded .gw-here-map-expand {
        font-size: 16px;
      }

      .gw-here-map-immerse {
        position: absolute;
        top: 57px;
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

      .gw-here-map.is-immersed-inset .gw-here-map-immerse {
        top: 31px;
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
      </div>
      <div class="gw-here-map" id="gwHereMap"></div>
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
    document.body.appendChild(viewport);
    viewport.addEventListener("pointerdown", startHere3dDrag);
    viewport.addEventListener("pointermove", moveHere3dDrag);
    viewport.addEventListener("pointerup", endHere3dDrag);
    viewport.addEventListener("pointercancel", endHere3dDrag);
    viewport.addEventListener("wheel", handleHere3dWheel, { passive: false });
    return viewport;
  }

  function hereInsetShows3d() {
    return hereMap3dEnabled && !hereMap3dImmersed;
  }

  function hereUsesLarge3dFrame() {
    return hereMap3dExpanded || hereMap3dImmersed;
  }

  function syncHereMapClasses(mapEl) {
    if (!mapEl) return;
    const insetShows3d = hereInsetShows3d();
    mapEl.classList.toggle("is-3d", insetShows3d);
    mapEl.classList.toggle("is-expanded", insetShows3d && hereMap3dExpanded);
    mapEl.classList.toggle("is-immersed-inset", hereMap3dEnabled && hereMap3dImmersed);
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

  function miniMapPointsForFeature(feature, bounds, cellSize, maxPoints = 90) {
    const api = gridApi();
    const gridSizeM = Number(api?.gridSizeM) || 1;
    const points = (Array.isArray(feature?.points) ? feature.points : [])
      .map((point) => latLngToGridPoint(point, gridSizeM))
      .filter(Boolean);

    if (points.length < 2) return null;
    if (!boundsOverlap(gridBoundsForPoints(points), bounds, 2.5)) return null;

    const stride = Math.max(1, Math.ceil(points.length / maxPoints));
    const sampled = points.filter(
      (_, index) => index % stride === 0 || index === points.length - 1
    );
    return sampled.map((point) => ({
      x: (point.ix - bounds.minIx) * cellSize,
      y: (bounds.maxIy + 1 - point.iy) * cellSize
    }));
  }

  function miniMapPointsAttr(points = []) {
    return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  }

  function renderMiniMapPolygon(feature, bounds, cellSize, attrs) {
    const points = miniMapPointsForFeature(feature, bounds, cellSize);
    if (!points || points.length < 3) return "";
    return `<polygon points="${miniMapPointsAttr(points)}" ${attrs}></polygon>`;
  }

  function renderMiniMapPolyline(feature, bounds, cellSize, attrs) {
    const points = miniMapPointsForFeature(feature, bounds, cellSize);
    if (!points || points.length < 2) return "";
    return `<polyline points="${miniMapPointsAttr(points)}" fill="none" ${attrs}></polyline>`;
  }

  function pushMiniMapFeatureLayer(target, featureList, maxRendered, renderFeature) {
    let rendered = 0;
    for (const feature of Array.isArray(featureList) ? featureList : []) {
      const markup = renderFeature(feature);
      if (!markup) continue;
      target.push(markup);
      rendered += 1;
      if (rendered >= maxRendered) return;
    }
  }

  function renderMiniMapOsm(bounds, cellSize) {
    const features = window.GridWildOsmFeaturesLayer?.getFeatures?.({ includeDetail: true }) || {};
    const showParks = window.__gwState?.showOsmParks ?? true;
    const showWater = window.__gwState?.showOsmWater ?? true;
    const showRoads = window.__gwState?.showOsmRoads ?? true;
    const showTrails = window.__gwState?.showOsmTrails ?? true;
    const showBuildings = window.__gwState?.showOsmBuildings ?? true;
    const context = [];
    const buildings = [];

    if (showParks) {
      pushMiniMapFeatureLayer(context, features.parks, 36, (feature) =>
        renderMiniMapPolygon(
          feature,
          bounds,
          cellSize,
          'fill="rgba(78,92,74,0.20)" stroke="rgba(172,213,139,0.28)" stroke-width="1.1" stroke-linejoin="round"'
        )
      );
    }

    if (showWater) {
      pushMiniMapFeatureLayer(context, features.water, 42, (feature) =>
        feature.closed
          ? renderMiniMapPolygon(
              feature,
              bounds,
              cellSize,
              'fill="rgba(72,108,138,0.28)" stroke="rgba(139,209,232,0.34)" stroke-width="1.2" stroke-linejoin="round"'
            )
          : renderMiniMapPolyline(
              feature,
              bounds,
              cellSize,
              'stroke="rgba(109,183,218,0.48)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"'
            )
      );
    }

    if (showRoads) {
      pushMiniMapFeatureLayer(context, features.roads, 80, (feature) =>
        renderMiniMapPolyline(
          feature,
          bounds,
          cellSize,
          'stroke="rgba(82,74,68,0.42)" stroke-width="2.0" stroke-linecap="round" stroke-linejoin="round"'
        )
      );
    }

    if (showTrails) {
      pushMiniMapFeatureLayer(context, features.trails, 80, (feature) =>
        renderMiniMapPolyline(
          feature,
          bounds,
          cellSize,
          'stroke="rgba(194,176,135,0.56)" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"'
        )
      );
    }

    if (showBuildings) {
      pushMiniMapFeatureLayer(buildings, features.buildings, 90, (feature) =>
        renderMiniMapPolygon(
          feature,
          bounds,
          cellSize,
          'fill="rgba(92,82,68,0.46)" stroke="rgba(229,206,166,0.30)" stroke-width="1.0" stroke-linejoin="round"'
        )
      );
    }

    return {
      context: context.join(""),
      buildings: buildings.join("")
    };
  }

  function renderMiniMap(bounds, selectedContext) {
    const api = gridApi();
    if (!api) return "";

    const cells = api.cellsForBounds(bounds);
    const heatStats = buildHereHeatZStats(cells);
    const widthCells = bounds.maxIx - bounds.minIx + 1;
    const heightCells = bounds.maxIy - bounds.minIy + 1;
    const cell = 12;
    const gap = 0.8;
    const w = widthCells * cell;
    const h = heightCells * cell;
    const selected = selectionBounds(selectedContext);
    const selectedKeys = selectionKeySet(selectedContext);
    const userCell = api.currentUserCell?.();
    const centerCell = api.centerCell?.();
    const osm = renderMiniMapOsm(bounds, cell);

    const rects = cells
      .map((item) => {
        const selectedCell = isCellSelected(item, selected, selectedKeys);
        const x = (item.ix - bounds.minIx) * cell;
        const y = (bounds.maxIy - item.iy) * cell;
        const style = hereHeatStyleForCell(item, heatStats);
        const fill = style.fillColor || "rgba(239,230,211,0.12)";
        const alpha =
          Math.max(
            style.heatVisible ? 0.16 : 0.04,
            Math.min(0.9, Number(style.fillOpacity || 0.18))
          ) * (selectedKeys && !selectedCell ? 0.38 : 1);
        const stroke = selectedCell ? ` stroke="#ffe7a3" stroke-width="1.25"` : "";
        return `<rect x="${x + gap / 2}" y="${y + gap / 2}" width="${cell - gap}" height="${cell - gap}" rx="1.2" fill="${fill}" opacity="${alpha}"${stroke}></rect>`;
      })
      .join("");

    const selectionRect = selected
      ? (() => {
          const x = (selected.minIx - bounds.minIx) * cell;
          const y = (bounds.maxIy - selected.maxIy) * cell;
          const rw = (selected.maxIx - selected.minIx + 1) * cell;
          const rh = (selected.maxIy - selected.minIy + 1) * cell;
          return `<rect class="gw-selection-rect" x="${x + 1.2}" y="${y + 1.2}" width="${Math.max(0, rw - 2.4)}" height="${Math.max(0, rh - 2.4)}" rx="2.2"></rect>`;
        })()
      : "";

    function markerFor(cellInfo, cls, label, color) {
      if (!cellInfo) return "";
      if (
        cellInfo.ix < bounds.minIx ||
        cellInfo.ix > bounds.maxIx ||
        cellInfo.iy < bounds.minIy ||
        cellInfo.iy > bounds.maxIy
      )
        return "";

      const x = (cellInfo.ix - bounds.minIx + 0.5) * cell;
      const y = (bounds.maxIy - cellInfo.iy + 0.5) * cell;
      return `
        <g class="${cls}">
          <circle cx="${x}" cy="${y}" r="4.3" fill="${color}" stroke="rgba(20,17,15,0.9)" stroke-width="1.3"></circle>
          <text x="${x}" y="${y + 2.8}" text-anchor="middle" font-size="6.4" font-weight="950" fill="rgba(20,17,15,0.96)">${label}</text>
        </g>
      `;
    }

    return `
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Here minimap">
        <rect x="0" y="0" width="${w}" height="${h}" fill="rgba(7,9,8,0.58)"></rect>
        ${osm.context}
        ${rects}
        ${osm.buildings}
        ${selectionRect}
        ${markerFor(centerCell, "gw-here-center", "+", "#f0d18a")}
        ${markerFor(userCell, "gw-here-avatar", "A", "#98e6c4")}
      </svg>
    `;
  }

  function hudMirrorBounds(bounds, selectedContext) {
    if (selectedContext) return bounds;
    const hudFov = here3dHudFovState(null);
    return hudFov.expanded ? squareBoundsAround(bounds, hudFov.spanCells) : bounds;
  }

  function renderHudMirror(bounds, selectedContext) {
    const mirrorBounds = hudMirrorBounds(bounds, selectedContext);

    return `
      <div class="gw-here-hud-mirror" aria-label="Top-down map thumbnail">
        <div class="gw-here-hud-mirror-map">${renderMiniMap(mirrorBounds, selectedContext)}</div>
        <div class="gw-here-hud-mirror-reticle" aria-hidden="true"></div>
      </div>
    `;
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

  function stableHash(value) {
    const text = String(value || "");
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
  }

  function activeQuestTarget() {
    return window.GridWildQuestLayer?.getActiveQuest?.()?.__gwNormalizedTarget || null;
  }

  function overlappingNiches(bounds) {
    const niches = window.GridWildLocalNiches?.getNiches?.() || [];
    return niches
      .map((niche) => ({
        niche,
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

    return (window.GridWildPatches?.getPatches?.() || [])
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

  function highwayClass(tags = {}) {
    const highway = String(tags.highway || "").toLowerCase();
    if (["motorway", "trunk", "primary", "secondary"].includes(highway)) return "major";
    if (["tertiary", "residential", "unclassified", "living_street", "road"].includes(highway))
      return "street";
    if (["path", "footway", "cycleway", "bridleway", "track"].includes(highway)) return "trail";
    return "service";
  }

  function osmLinearFeatureName(tags = {}) {
    return osmFeatureName(tags);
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

  function osmHabitatTheme(tags = {}) {
    const cls = osmLanduseClass(tags);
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

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || 0));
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

  function signedAngleDeg(fromDeg, toDeg) {
    return ((normalizeDeg(toDeg) - normalizeDeg(fromDeg) + 540) % 360) - 180;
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
      phase,
      theme: hereSkyTheme(phase, sun.altitudeDeg),
      sun,
      moon,
      moonPhase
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

  function renderHereSkyStars(width, height, opacity) {
    const alpha = clamp(opacity, 0, 1);
    if (alpha <= 0.02) return "";

    const count = Math.round(18 + alpha * 30);
    const stars = [];
    for (let i = 0; i < count; i++) {
      const hx = stableHash(`sky-star-x:${i}`);
      const hy = stableHash(`sky-star-y:${i}`);
      const hr = stableHash(`sky-star-r:${i}`);
      const x = ((hx % 1000) / 1000) * width;
      const y = 5 + ((hy % 1000) / 1000) * height * 0.36;
      const r = 0.22 + ((hr % 100) / 100) * 0.55;
      stars.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="rgba(245,241,219,${(alpha * (0.38 + (hr % 40) / 120)).toFixed(3)})"></circle>`
      );
    }
    return `<g data-layer="sky-stars">${stars.join("")}</g>`;
  }

  function renderHereSky(width, height, headingDeg) {
    const state = hereCelestialState();
    const theme = state.theme;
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
            <stop offset="0.55" stop-color="${theme.mid}"></stop>
            <stop offset="1" stop-color="${theme.horizon}"></stop>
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
        <path d="M0 ${height * 0.34} C${(width * 0.25).toFixed(1)} ${height * 0.2} ${(width * 0.68).toFixed(1)} ${height * 0.2} ${width} ${height * 0.34} L${width} 0 L0 0 Z" fill="${theme.ground}"></path>
      `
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
    if (hereElevationFetchQueued) return;
    hereElevationFetchQueued = true;
    setTimeout(
      () => {
        hereElevationFetchQueued = false;
        flushHereElevationQueue();
      },
      Math.max(0, Number(delayMs) || 0)
    );
  }

  function flushHereElevationQueue() {
    if (hereElevationFetchInFlight || !hereElevationPending.size) return;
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

    if (!hereElevationPending.size || hereElevationFetchQueued) return;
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

    const cos = Math.cos(headingRad);
    const sin = Math.sin(headingRad);
    const largeFrame = hereUsesLarge3dFrame();
    const ringDistances = largeFrame ? [90, 220, 520, 1100] : [110, 300, 700];
    const sampleCounts = largeFrame ? [9, 11, 13, 15] : [7, 9, 11];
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
        const sample = addHereElevationSample(samples, origin.ix + dx, origin.iy + dy);
        bandSamples.push(sample);
      }

      ridgeBands.push({
        ringIndex,
        distanceCells: forward,
        samples: bandSamples
      });
    });

    return { samples, ridgeBands };
  }

  function buildHereElevationModel(bounds, headingRad, cameraCell, centerCell) {
    const origin = cameraCell ||
      centerCell || {
        ix: (bounds.minIx + bounds.maxIx) / 2,
        iy: (bounds.minIy + bounds.maxIy) / 2
      };
    const { samples, ridgeBands } = collectHereElevationSamples(bounds, headingRad, origin);
    queueHereElevationSamples(samples);

    const originM = getHereElevationMeters(origin.ix + 0.5, origin.iy + 0.5);
    const localElevations = [
      [origin.ix + 0.5, origin.iy + 0.5],
      [(bounds.minIx + bounds.maxIx + 1) / 2, (bounds.minIy + bounds.maxIy + 1) / 2],
      [bounds.minIx + 0.5, bounds.minIy + 0.5],
      [bounds.maxIx + 0.5, bounds.maxIy + 0.5],
      [bounds.minIx + 0.5, bounds.maxIy + 0.5],
      [bounds.maxIx + 0.5, bounds.minIy + 0.5]
    ]
      .map((point) => getHereElevationMeters(point[0], point[1]))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    const baseM = Number.isFinite(originM)
      ? originM
      : localElevations.length
        ? localElevations[Math.floor(localElevations.length / 2)]
        : null;

    // Adjacent vertices share a 24-cell DEM sample. Keep this lookup local
    // to the frame so newly downloaded elevations are used on the next draw.
    const columns = new Map();
    function metersAt(ix, iy) {
      const x = Math.round(ix / HERE_ELEVATION_SAMPLE_CELLS);
      const y = Math.round(iy / HERE_ELEVATION_SAMPLE_CELLS);
      let column = columns.get(x);
      if (!column) {
        column = new Map();
        columns.set(x, column);
      }
      if (!column.has(y)) column.set(y, getHereElevationMeters(ix, iy));
      return column.get(y);
    }

    function zAt(ix, iy) {
      if (!Number.isFinite(baseM)) return 0;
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

  function renderHereViewport3d(bounds, selectedContext, options = {}) {
    const api = gridApi();
    if (!api) return "";

    const immersive = options.immersive === true;
    const largeFeatureFrame = immersive || hereUsesLarge3dFrame();
    const hudFov = here3dHudFovState(selectedContext);
    const baseFeatureTier = here3dFeatureTierFor(hudFov);
    const featureTier = here3dFrameFeatureTier(baseFeatureTier, {
      largeFrame: largeFeatureFrame
    });
    const patchLabelLimit = largeFeatureFrame ? 8 : HERE_3D_PATCH_MAX_LABELS;
    const roadLabelLimit = largeFeatureFrame ? 12 : HERE_3D_ROAD_MAX_LABELS;
    const placeLabelLimit = largeFeatureFrame ? 16 : HERE_3D_PLACE_MAX_LABELS;
    const lightweightMotion = options.lightweightMotion === true || here3dUsesLightweightMotion();
    const renderBounds = here3dRenderBoundsFor(bounds, selectedContext, hudFov);
    const cells = api.cellsForBounds(renderBounds, { includeBounds: false });
    const selectedBounds = selectionBounds(selectedContext);
    const selectedKeys = selectionKeySet(selectedContext);
    const { w, h } = here3dFrameSize(immersive);
    const gridSizeM = Number(api.gridSizeM) || 1;
    const renderLatLngBounds = api.boundsToLatLngBounds?.(renderBounds) || null;
    const featureRenderBounds = here3dFeatureBoundsFor(renderBounds, featureTier, {
      largeFrame: largeFeatureFrame
    });
    const featureLatLngBounds =
      api.boundsToLatLngBounds?.(featureRenderBounds) || renderLatLngBounds;
    const widthCells = renderBounds.maxIx - renderBounds.minIx + 1;
    const heightCells = renderBounds.maxIy - renderBounds.minIy + 1;
    const userCell = api.currentUserCell?.();
    const centerCell = api.centerCell?.();
    const cameraCell = orbitTargetCell();
    const heading = Number(window.GridWildCompass?.getState?.()?.heading);
    const headingDeg = (Number.isFinite(heading) ? heading : 0) + hereMap3dYawOffsetDeg;
    const headingRad = (headingDeg * Math.PI) / 180;
    const sky = renderHereSky(w, h, headingDeg);
    const pitchDeg = clamp(
      hereMap3dPitchDeg,
      HERE_3D_CAMERA.minPitchDeg,
      HERE_3D_CAMERA.maxPitchDeg
    );
    const pitchRad = (pitchDeg * Math.PI) / 180;
    const fovRad = (HERE_3D_CAMERA.fovDeg * Math.PI) / 180;
    const targetScreenY = h * (hereUsesLarge3dFrame() ? 0.62 : 0.66);
    const manualZoom = clamp(hereMap3dZoom, HERE_3D_CAMERA.minZoom, HERE_3D_CAMERA.maxZoom);
    const zoom = clamp(
      manualZoom / hudFov.scale,
      HERE_3D_CAMERA.minEffectiveZoom,
      HERE_3D_CAMERA.maxZoom
    );
    const focal = ((w * 0.5) / Math.tan(fovRad / 2)) * zoom;
    const cameraDepth =
      5.8 + Math.max(widthCells, heightCells) * 0.04 + Math.max(0, 1 - zoom) * 1.35;

    function inBounds(cellInfo) {
      return (
        cellInfo &&
        cellInfo.ix >= renderBounds.minIx &&
        cellInfo.ix <= renderBounds.maxIx &&
        cellInfo.iy >= renderBounds.minIy &&
        cellInfo.iy <= renderBounds.maxIy
      );
    }

    function orbitTargetCell() {
      if (selectedContext) {
        return {
          ix: (bounds.minIx + bounds.maxIx) / 2,
          iy: (bounds.minIy + bounds.maxIy) / 2
        };
      }

      if (inBounds(centerCell)) return centerCell;
      if (inBounds(userCell)) return userCell;
      return {
        ix: (bounds.minIx + bounds.maxIx) / 2,
        iy: (bounds.minIy + bounds.maxIy) / 2
      };
    }

    const elevationModel = buildHereElevationModel(
      renderBounds,
      headingRad,
      cameraCell,
      centerCell
    );

    const sinHeading = Math.sin(headingRad);
    const cosHeading = Math.cos(headingRad);
    const sinPitch = Math.sin(pitchRad);
    const cosPitch = Math.cos(pitchRad);

    function worldToCamera(ix, iy, z = 0) {
      const dx = ix - cameraCell.ix;
      const dy = iy - cameraCell.iy;
      const right = dx * cosHeading - dy * sinHeading;
      const forward = dx * sinHeading + dy * cosHeading;
      const depth = cameraDepth + forward * cosPitch * 0.62 - z * sinPitch * 0.5;
      const lift = forward * sinPitch + z * cosPitch;
      return {
        right,
        forward,
        lift,
        depth: Math.max(1.15, depth)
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

    function cellPolygon(ix, iy, z = 0, inset = 0.04) {
      const a = inset;
      const b = 1 - inset;
      return [
        project(ix + a, iy + a, z),
        project(ix + b, iy + a, z),
        project(ix + b, iy + b, z),
        project(ix + a, iy + b, z)
      ];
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

    function distanceFromCamera(ix, iy) {
      const origin = cameraCell || {
        ix: (renderBounds.minIx + renderBounds.maxIx) / 2,
        iy: (renderBounds.minIy + renderBounds.maxIy) / 2
      };
      return Math.hypot(ix - (origin.ix + 0.5), iy - (origin.iy + 0.5));
    }

    function questCellKey(ix, iy) {
      return `${Math.floor(Number(ix))},${Math.floor(Number(iy))}`;
    }

    function questTargetCellsFor3d(target) {
      if (!target || target.mode === "anywhere") return [];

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
          ix < renderBounds.minIx ||
          ix > renderBounds.maxIx ||
          iy < renderBounds.minIy ||
          iy > renderBounds.maxIy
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
      const width = hereUsesLarge3dFrame() ? 2.2 : 1.55;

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

    function renderQuestTarget3d(target) {
      const targetCells = questTargetCellsFor3d(target);
      if (!targetCells.length) return "";

      const regions = contiguousQuestTargetRegions(targetCells);
      if (!regions.length) return "";

      const primary = regions[0];
      const tether = renderQuestTargetTether(primary);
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

      const baseZ = terrainZAt(primary.cx, primary.cy, 0.34);
      const beamHeight = clamp(5.2 + Math.sqrt(primary.cells.length) * 0.55, 6.4, 14.5);
      const base = project(primary.cx, primary.cy, baseZ);
      const top = project(primary.cx, primary.cy, terrainZAt(primary.cx, primary.cy, beamHeight));
      const haloR = clamp(
        Math.sqrt(primary.cells.length) * 1.3 + 5,
        7,
        hereUsesLarge3dFrame() ? 24 : 16
      );
      const label =
        primary.cells.length === 1
          ? "1 target cell"
          : `${primary.cells.length} connected target cells`;

      const beacon = isVisibleLine([base, top])
        ? `
          <g data-layer="quest-target-beacon" aria-label="${esc(label)}">
            <path d="M${top.x.toFixed(1)} ${top.y.toFixed(1)} L${base.x.toFixed(1)} ${base.y.toFixed(1)}" stroke="url(#gwHereQuestBeam)" stroke-width="${(hereUsesLarge3dFrame() ? 16 : 10).toFixed(1)}" stroke-linecap="round" opacity="0.86"></path>
            <path d="M${top.x.toFixed(1)} ${top.y.toFixed(1)} L${base.x.toFixed(1)} ${base.y.toFixed(1)}" stroke="rgba(255,190,176,0.72)" stroke-width="${(hereUsesLarge3dFrame() ? 2.4 : 1.6).toFixed(1)}" stroke-linecap="round">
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

    function isSlimCell(cell) {
      if (!hudFov.expanded) return false;
      const detailRadius = hereUsesLarge3dFrame()
        ? HERE_3D_CAMERA.expandedDetailRadiusCells
        : HERE_3D_CAMERA.detailRadiusCells;
      return distanceFromCamera(Number(cell?.ix) + 0.5, Number(cell?.iy) + 0.5) > detailRadius;
    }

    function isSlimPoint(ix, iy) {
      if (!hudFov.expanded) return false;
      const detailRadius = hereUsesLarge3dFrame()
        ? HERE_3D_CAMERA.expandedLinearDetailRadiusCells
        : HERE_3D_CAMERA.linearDetailRadiusCells;
      return distanceFromCamera(ix, iy) > detailRadius;
    }

    function cull3dDetailCell(cell) {
      return !hereUsesLarge3dFrame() && isSlimCell(cell);
    }

    function cull3dDetailPoint(ix, iy) {
      return !hereUsesLarge3dFrame() && isSlimPoint(ix, iy);
    }

    // Painter order depends on horizontal distance along the camera heading
    // alone. Compute it once per cell, preserving row order for ties.
    const sorted = cells
      .map((item) => ({ item, forward: worldToCamera(item.ix + 0.5, item.iy + 0.5).forward }))
      .sort((a, b) => a.forward - b.forward)
      .map((row) => row.item);

    const heatStats = buildHereHeatZStats(cells);
    const maxCount = Math.max(...sorted.map((item) => Number(item.metrics?.count) || 0), 1);
    const osmByKey = new Map();
    if (!lightweightMotion && featureTier.includeCellPriors) {
      for (const item of sorted) {
        if (cull3dDetailCell(item)) continue;
        const prior = window.GridWildOsmPriorsLayer?.getCell?.(item.ix, item.iy) || null;
        if (prior) osmByKey.set(item.key, prior.osm || null);
      }
    }
    const patchRows = visiblePatch3dRows(featureRenderBounds, {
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
        stableHold: hereUsesLarge3dFrame()
      }
    );
    const roadLabelCandidates = [];

    function renderRaisedOsmLines() {
      if (!featureTier.showLinear) return "";

      const groups = [];

      if ((window.__gwState?.showOsmRoads ?? true) !== false) {
        groups.push({ kind: "road", features: osmFeatures.roads || [] });
      }
      if (featureTier.showTrails && (window.__gwState?.showOsmTrails ?? true) !== false) {
        groups.push({ kind: "trail", features: osmFeatures.trails || [] });
      }

      const segments = [];
      const maxFeatures = featureTier.maxLinearFeatures;
      const maxSegments = featureTier.maxLinearSegments;
      let drawnSegments = 0;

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
        for (const feature of group.features || []) {
          if (usedFeatures >= maxFeatures) break;
          if (drawnSegments >= maxSegments) break;
          if (
            featureLatLngBounds &&
            !here3dFeatureOverlapsLatLngBounds(feature, featureLatLngBounds)
          ) {
            continue;
          }

          const labelName = osmLinearFeatureName(feature.tags);
          const points = (feature.points || [])
            .map((point) => latLngToGridPoint(point, gridSizeM))
            .filter(Boolean);
          if (points.length < 2) continue;

          const cls = group.kind === "trail" ? "trail" : highwayClass(feature.tags);
          const lift = cls === "trail" ? 0.33 : cls === "major" ? 0.52 : 0.43;
          const width =
            cls === "major" ? 2.7 : cls === "street" ? 2.1 : cls === "trail" ? 1.35 : 1.75;
          const stroke = cls === "trail" ? "rgba(212,177,112,0.78)" : "rgba(108,96,86,0.86)";
          const core = cls === "trail" ? "rgba(255,231,163,0.72)" : "rgba(239,222,194,0.50)";
          const isBridge = osmFlag(feature.tags?.bridge);
          const isTunnel = osmFlag(feature.tags?.tunnel);
          const crossingGlow =
            isBridge || osmFlag(feature.tags?.ford) || osmFlag(feature.tags?.crossing);
          const lineCap = feature.clipped_to_tile ? "butt" : "round";
          const shadowCap = "butt";
          const groundParts = [];
          const raisedParts = [];
          let depthSum = 0;
          let depthCount = 0;
          let drewFeature = false;
          for (let i = 1; i < points.length; i++) {
            if (drawnSegments >= maxSegments) break;
            const clipped = clipSegmentToCellBounds(points[i - 1], points[i], featureRenderBounds);
            if (!clipped) continue;
            if (
              cull3dDetailPoint(
                (clipped.a.ix + clipped.b.ix) / 2,
                (clipped.a.iy + clipped.b.iy) / 2
              )
            )
              continue;

            const groundA = project(
              clipped.a.ix,
              clipped.a.iy,
              terrainZAt(clipped.a.ix, clipped.a.iy, 0.04)
            );
            const groundB = project(
              clipped.b.ix,
              clipped.b.iy,
              terrainZAt(clipped.b.ix, clipped.b.iy, 0.04)
            );
            const raisedA = project(
              clipped.a.ix,
              clipped.a.iy,
              terrainZAt(clipped.a.ix, clipped.a.iy, lift)
            );
            const raisedB = project(
              clipped.b.ix,
              clipped.b.iy,
              terrainZAt(clipped.b.ix, clipped.b.iy, lift)
            );
            if (!isVisibleLine([groundA, groundB, raisedA, raisedB])) continue;

            const screenLength = Math.hypot(raisedB.x - raisedA.x, raisedB.y - raisedA.y);

            if (
              featureTier.showRoadLabels &&
              labelName &&
              screenLength >= Math.max(24, Math.min(58, labelName.length * 2.4))
            ) {
              roadLabelCandidates.push({
                key: feature.id || `${group.kind}:${labelName}`,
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

            appendLinePart(groundParts, groundA, groundB);
            appendLinePart(raisedParts, raisedA, raisedB);
            depthSum += (raisedA.forward + raisedB.forward) / 2;
            depthCount += 1;
            drawnSegments += 1;
            drewFeature = true;
          }

          if (drewFeature && raisedParts.length) {
            const dGround = groundParts.map(linePartPath).filter(Boolean).join(" ");
            const dRaised = raisedParts.map(linePartPath).filter(Boolean).join(" ");
            const shadowJoin = "bevel";
            const lineJoin = "round";
            segments.push({
              depth: depthSum / Math.max(1, depthCount),
              markup: `
                <g data-layer="osm-${cls}">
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

      return segments
        .sort((a, b) => a.depth - b.depth)
        .map((segment) => segment.markup)
        .join("");
    }

    function featureGridPoints(feature, maxPoints = 96) {
      const raw = Array.isArray(feature?.points) ? feature.points : [];
      if (!raw.length) return [];
      const stride = Math.max(1, Math.ceil(raw.length / maxPoints));
      return raw
        .filter((_, index) => index % stride === 0 || index === raw.length - 1)
        .map((point) => latLngToGridPoint(point, gridSizeM))
        .filter(Boolean);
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
      const maxDim = Math.max(widthCells, heightCells);
      const step = Math.max(2, Math.ceil(maxDim / 28));
      const pad = step;
      const startIx = Math.floor((renderBounds.minIx - pad) / step) * step;
      const endIx = Math.ceil((renderBounds.maxIx + 1 + pad) / step) * step;
      const startIy = Math.floor((renderBounds.minIy - pad) / step) * step;
      const endIy = Math.ceil((renderBounds.maxIy + 1 + pad) / step) * step;
      const rows = [];

      for (let iy = startIy; iy < endIy; iy += step) {
        for (let ix = startIx; ix < endIx; ix += step) {
          if (rows.length >= HERE_3D_GROUND_MAX_QUADS) break;
          const cx = ix + step / 2;
          const cy = iy + step / 2;
          const lift = -0.16;
          const poly = [
            project(ix, iy, terrainZAt(ix, iy, lift)),
            project(ix + step, iy, terrainZAt(ix + step, iy, lift)),
            project(ix + step, iy + step, terrainZAt(ix + step, iy + step, lift)),
            project(ix, iy + step, terrainZAt(ix, iy + step, lift))
          ];
          if (!isVisiblePoly(poly)) continue;

          const avgZ =
            (terrainZAt(ix, iy) +
              terrainZAt(ix + step, iy) +
              terrainZAt(ix + step, iy + step) +
              terrainZAt(ix, iy + step)) /
            4;
          const dist = distanceFromCamera(cx, cy);
          const near = clamp(1 - dist / Math.max(12, maxDim * 0.62), 0, 1);
          const alpha = 0.28 + near * 0.14;
          const fill =
            avgZ > 0.38
              ? `rgba(92,106,70,${alpha.toFixed(3)})`
              : avgZ < -0.26
                ? `rgba(54,91,92,${(alpha * 0.92).toFixed(3)})`
                : `rgba(61,91,67,${alpha.toFixed(3)})`;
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

    function featureGridRing(feature) {
      const raw = Array.isArray(feature?.points) ? feature.points : [];
      const cached = hereFeatureRings.get(raw);
      if (cached?.gridSizeM === gridSizeM) return cached;
      const ring = [];
      for (const point of raw) {
        const gridPoint = latLngToGridPoint(point, gridSizeM);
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
      const geometry = { gridSizeM, ring, bounds: gridBoundsForPoints(ring) };
      hereFeatureRings.set(raw, geometry);
      return geometry;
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

    function buildingWallFill(a, b, winding) {
      const dx = b.ix - a.ix;
      const dy = b.iy - a.iy;
      const len = Math.max(1e-6, Math.hypot(dx, dy));
      const nx = winding >= 0 ? dy / len : -dy / len;
      const ny = winding >= 0 ? -dx / len : dx / len;
      const lightX = Math.cos(headingRad - Math.PI * 0.62);
      const lightY = Math.sin(headingRad - Math.PI * 0.62);
      const light = clamp((nx * lightX + ny * lightY + 1) / 2, 0, 1);
      const r = Math.round(82 + light * 38);
      const g = Math.round(58 + light * 30);
      const bChannel = Math.round(42 + light * 24);
      return `rgba(${r},${g},${bChannel},${(0.58 + light * 0.14).toFixed(2)})`;
    }

    function renderBuildingExtrusions() {
      if (!featureTier.showBuildings) return "";
      if ((window.__gwState?.showOsmBuildings ?? true) === false) return "";

      const maxRendered = hereUsesLarge3dFrame()
        ? Math.round(HERE_3D_BUILDING_MAX_FEATURES * 1.35 * featureTier.buildingScale)
        : Math.round(HERE_3D_BUILDING_MAX_FEATURES * featureTier.buildingScale);
      const maxPoints = hereUsesLarge3dFrame()
        ? Math.round(HERE_3D_BUILDING_MAX_POINTS * 1.35)
        : HERE_3D_BUILDING_MAX_POINTS;
      const rows = [];

      // Conservative geographic rejection before projecting every vertex.
      // Keep the exact padded grid test below for boundary-crossing footprints.
      const nearby = api.boundsToLatLngBounds?.(expandCellBounds(featureRenderBounds, 2));
      for (const feature of Array.isArray(osmFeatures.buildings) ? osmFeatures.buildings : []) {
        if (nearby && !here3dFeatureOverlapsLatLngBounds(feature, nearby)) continue;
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

        const lift = buildingFootprintLift(rawRing, areaCells);
        const base = ring.map((point) => terrainPoint(point, 0.025));
        const top = ring.map((point) => terrainPoint(point, lift));
        if (!isVisiblePoly(base.concat(top))) continue;

        const winding = Math.sign(areaSigned) || 1;
        const walls = [];
        for (let i = 0; i < ring.length; i++) {
          const j = (i + 1) % ring.length;
          if (Math.hypot(ring[i].ix - ring[j].ix, ring[i].iy - ring[j].iy) < 1e-4) continue;
          const wall = [top[i], top[j], base[j], base[i]];
          if (!isVisiblePoly(wall)) continue;
          walls.push({
            depth: (top[i].forward + top[j].forward + base[j].forward + base[i].forward) / 4,
            markup: `<polygon points="${pointsAttr(wall)}" fill="${buildingWallFill(ring[i], ring[j], winding)}" stroke="rgba(45,35,27,0.18)" stroke-width="0.22" stroke-linejoin="round"></polygon>`
          });
        }

        const name = osmFeatureName(feature.tags) || "OSM building";
        rows.push({
          depth: worldToCamera(center.ix, center.iy, terrainZAt(center.ix, center.iy, lift))
            .forward,
          markup: `
            <g data-layer="buildings" aria-label="${esc(name)}">
              <polygon points="${pointsAttr(base)}" fill="rgba(0,0,0,0.14)"></polygon>
              ${walls
                .sort((a, b) => a.depth - b.depth)
                .map((wall) => wall.markup)
                .join("")}
              <polygon points="${pointsAttr(top)}" fill="rgba(154,112,76,0.78)" stroke="rgba(255,226,181,0.42)" stroke-width="0.45" stroke-linejoin="round"></polygon>
            </g>
          `
        });

        if (rows.length >= maxRendered) break;
      }

      return rows
        .sort((a, b) => a.depth - b.depth)
        .map((row) => row.markup)
        .join("");
    }

    function renderHabitatPolygons() {
      if ((window.__gwState?.showOsmParks ?? true) === false) return "";

      return (osmFeatures.parks || [])
        .map((feature) => {
          const points = featureGridPoints(feature, featureTier.maxHabitatPoints);
          if (
            points.length < 2 ||
            !boundsOverlap(gridBoundsForPoints(points), featureRenderBounds, 1.5)
          )
            return null;
          return { feature, points };
        })
        .filter(Boolean)
        .sort((a, b) => {
          const ca = centerForGridPoints(a.points);
          const cb = centerForGridPoints(b.points);
          return (
            distanceFromCamera(ca?.ix || 0, ca?.iy || 0) -
            distanceFromCamera(cb?.ix || 0, cb?.iy || 0)
          );
        })
        .slice(0, featureTier.maxHabitatFeatures)
        .map(({ feature, points }) => {
          const theme = osmHabitatTheme(feature.tags);
          const isTreeRow = feature.tags?.natural === "tree_row";
          if (feature.closed && points.length >= 3) {
            const poly = featurePolygonPoints(points, 0.035);
            if (!isVisiblePoly(poly)) return "";
            return `
              <g data-layer="osm-habitat">
                <polygon points="${pointsAttr(poly)}" fill="${theme.fill}" stroke="${theme.stroke}" stroke-width="0.55" stroke-linejoin="round"></polygon>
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
            <g data-layer="osm-habitat-line">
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
      if ((window.__gwState?.showOsmWater ?? true) === false) return "";

      return (osmFeatures.water || [])
        .map((feature) => {
          const points = featureGridPoints(feature, featureTier.maxWaterPoints);
          if (
            points.length < 2 ||
            !boundsOverlap(gridBoundsForPoints(points), featureRenderBounds, 1.6)
          )
            return null;
          return { feature, points };
        })
        .filter(Boolean)
        .sort((a, b) => {
          const ca = centerForGridPoints(a.points);
          const cb = centerForGridPoints(b.points);
          return (
            distanceFromCamera(ca?.ix || 0, ca?.iy || 0) -
            distanceFromCamera(cb?.ix || 0, cb?.iy || 0)
          );
        })
        .slice(0, featureTier.maxWaterFeatures)
        .map(({ feature, points }) => {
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
            <g data-layer="osm-water">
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
      if (!featureTier.showBarriers) return "";
      if ((window.__gwState?.showOsmRoads ?? true) === false) return "";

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
        const barrier = osmByKey.get(item.key)?.barrierBetweenNeighbors;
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

      const marks = [];
      for (const item of sorted) {
        if (marks.length >= HERE_3D_GROUND_DETAIL_MAX_MARKS) break;
        if (cull3dDetailCell(item)) continue;
        const osm = osmByKey.get(item.key);
        const cls = osm?.landuseClass;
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
        if (hash % (hudFov.expanded ? 5 : 4) !== 0) continue;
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

    function treeHabitatClass(tags = {}) {
      const cls = osmLanduseClass(tags);
      if (["wood", "park", "cemetery", "scrub"].includes(cls)) return cls;
      if (tags.natural === "tree_row" || tags.landcover === "trees") return "wood";
      return "";
    }

    function treeSpriteAt(ix, iy, cls, seed) {
      const p = project(ix, iy, terrainZAt(ix, iy, cls === "scrub" ? 0.52 : 0.7));
      if (p.x < -22 || p.x > w + 22 || p.y < -24 || p.y > h + 22) return null;

      const scaleFactor = cls === "scrub" ? 0.125 : cls === "cemetery" ? 0.145 : 0.17;
      const r = clamp(p.scale * scaleFactor, cls === "scrub" ? 1.7 : 2.1, 6.1);
      const lean = (((seed >> 4) % 9) - 4) * r * 0.035;
      const palette =
        cls === "scrub"
          ? {
              trunk: "rgba(100,74,42,0.58)",
              fill: "rgba(117,166,84,0.64)",
              stroke: "rgba(210,231,166,0.17)"
            }
          : cls === "cemetery"
            ? {
                trunk: "rgba(88,72,48,0.62)",
                fill: "rgba(105,157,92,0.66)",
                stroke: "rgba(222,230,190,0.18)"
              }
            : {
                trunk: "rgba(91,66,38,0.72)",
                fill: cls === "park" ? "rgba(100,177,100,0.68)" : "rgba(78,160,94,0.74)",
                stroke: "rgba(199,235,167,0.2)"
              };
      const x = p.x;
      const y = p.y;

      return {
        depth: p.forward,
        markup: `
          <g data-layer="tree">
            <line x1="${x.toFixed(1)}" y1="${(y + r * 1.18).toFixed(1)}" x2="${(x + lean).toFixed(1)}" y2="${(y + r * 0.12).toFixed(1)}" stroke="${palette.trunk}" stroke-width="${Math.max(0.6, r * 0.25).toFixed(2)}" stroke-linecap="round"></line>
            <polygon points="${(x + lean).toFixed(1)},${(y - r).toFixed(1)} ${(x + r * 1.12).toFixed(1)},${(y - r * 0.02).toFixed(1)} ${(x + r * 0.42).toFixed(1)},${(y + r * 0.98).toFixed(1)} ${(x - r * 0.54).toFixed(1)},${(y + r * 0.84).toFixed(1)} ${(x - r * 1.12).toFixed(1)},${(y - r * 0.08).toFixed(1)}" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="0.4" stroke-linejoin="round"></polygon>
          </g>
        `
      };
    }

    function renderTreeSprites() {
      if (!featureTier.showTrees) return "";

      const maxTrees = hereUsesLarge3dFrame()
        ? Math.round(HERE_3D_TREE_MAX_SPRITES * 1.35)
        : HERE_3D_TREE_MAX_SPRITES;
      const cap = Math.round(
        (hudFov.expanded ? maxTrees * 0.82 : maxTrees) * featureTier.treeScale
      );
      const rows = [];
      const seen = new Set();
      const featureRows = [];

      for (const feature of Array.isArray(osmFeatures.parks) ? osmFeatures.parks : []) {
        const cls = treeHabitatClass(feature.tags);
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
          ring: downsampleRing(rawRing, hereUsesLarge3dFrame() ? 180 : 120),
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

      featureRows
        .sort((a, b) => b.score - a.score)
        .slice(0, hereUsesLarge3dFrame() ? 54 : 28)
        .forEach((row) => {
          if (rows.length >= cap) return;
          const step =
            row.cls === "wood"
              ? hudFov.expanded
                ? 3
                : 2
              : row.cls === "park" || row.cls === "cemetery"
                ? hudFov.expanded
                  ? 4
                  : 3
                : hudFov.expanded
                  ? 5
                  : 4;
          const perFeatureMax = clamp(Math.ceil(Math.sqrt(row.areaCells) * 0.9), 2, 26);
          let made = 0;
          const startIx = Math.floor(row.bounds.minIx / step) * step + 0.5;
          const startIy = Math.floor(row.bounds.minIy / step) * step + 0.5;

          for (let iy = startIy; iy <= row.bounds.maxIy; iy += step) {
            for (let ix = startIx; ix <= row.bounds.maxIx; ix += step) {
              if (rows.length >= cap || made >= perFeatureMax) break;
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
              if (seen.has(dupeKey)) continue;
              const sprite = treeSpriteAt(x, y, row.cls, seed);
              if (!sprite) continue;
              seen.add(dupeKey);
              rows.push(sprite);
              made += 1;
            }
            if (rows.length >= cap || made >= perFeatureMax) break;
          }
        });

      for (const item of sorted) {
        if (rows.length >= cap) break;
        if (cull3dDetailCell(item)) continue;
        const osm = osmByKey.get(item.key);
        const cls = ["wood", "park", "cemetery", "scrub"].includes(osm?.landuseClass)
          ? osm.landuseClass
          : "";
        if (!cls) continue;
        const seed = stableHash(item.key);
        if (seed % 3 === 0) continue;
        const dupeKey = `${item.ix},${item.iy}`;
        if (seen.has(dupeKey)) continue;
        const sprite = treeSpriteAt(item.ix + 0.5, item.iy + 0.5, cls, seed);
        if (!sprite) continue;
        seen.add(dupeKey);
        rows.push(sprite);
      }

      if (!rows.length) return "";
      return `
        <g data-layer="trees">
          ${rows
            .sort((a, b) => a.depth - b.depth)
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

      function addCandidate(feature, kind, priority) {
        const name = osmFeatureName(feature.tags);
        if (!name) return;
        const key = name.toLowerCase();
        if (seen.has(key)) return;
        const points = featureGridPoints(feature, kind === "place" ? 2 : 80);
        const candidateBounds = gridBoundsForPoints(points);
        if (!points.length || !boundsOverlap(candidateBounds, featureRenderBounds, 1.4)) return;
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
        if (!center || cull3dDetailPoint(center.ix, center.iy)) return;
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

      function addVisibleNamedCandidates(features, kind, priority, maxCandidates, options = {}) {
        let added = 0;
        for (const feature of features || []) {
          if (added >= maxCandidates) break;
          if (options.namedOnly && !osmFeatureName(feature.tags)) continue;
          if (
            featureLatLngBounds &&
            !here3dFeatureOverlapsLatLngBounds(feature, featureLatLngBounds)
          ) {
            continue;
          }

          const before = candidates.length;
          addCandidate(feature, kind, priority);
          if (candidates.length > before) added++;
        }
      }

      addVisibleNamedCandidates(osmFeatures.places, "place", 32, 30);
      addVisibleNamedCandidates(osmFeatures.water, "water", 24, 18, { namedOnly: true });
      addVisibleNamedCandidates(osmFeatures.parks, "habitat", 22, 22, { namedOnly: true });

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
            <g data-layer="osm-road-label" aria-label="${esc(candidate.name)}">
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

      const gridSizeM = Number(api.gridSizeM) || 1;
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
        .map((row) => {
          const theme = patch3dTheme(row.patch);
          const home = row.patch?.is_home_patch === true;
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
          const glowWidth = home ? 5.6 : 4.4;
          const lineWidth = home ? 1.6 : 1.15;
          const dash = home ? "" : ` stroke-dasharray="3.5 2.8"`;

          return `
            <g data-layer="patch-outline" aria-label="${esc(patchTitle(row.patch))}">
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
      const title = patchTitle(row.patch);
      const stats = patch3dStatsText(row.patch);
      const theme = patch3dTheme(row.patch);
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
        <g data-layer="patch-label" aria-label="${esc(`${title} ${stats}`)}">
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
            distanceFromCamera(a.center.ix, a.center.iy) -
            distanceFromCamera(b.center.ix, b.center.iy)
        )
        .slice(0, patchLabelLimit)
        .map(renderPatchLabel)
        .join("");
    }

    const terrain = sorted
      .map((item) => {
        const poly = terrainCellPolygon(item.ix, item.iy);
        if (!isVisiblePoly(poly)) return "";
        const slim = isSlimCell(item);
        const count = Number(item.metrics?.count) || 0;
        const style = hereHeatStyleForCell(item, heatStats);
        const osm = osmByKey.get(item.key);
        const fill = style.fillColor || "rgba(239,230,211,0.14)";
        const alpha = Math.max(
          style.heatVisible ? 0.18 : 0.06,
          Math.min(0.92, Number(style.fillOpacity || 0.2))
        );
        const selected = isCellSelected(item, selectedBounds, selectedKeys);
        const fog = fogInfoForCell(item.key);
        const fogAlpha =
          fog && (fog.state === "unknown" || fog.state === "expired")
            ? 0.34
            : fog?.state === "surveyed"
              ? 0.12
              : 0;
        const landTint = slim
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
        const elevationM = !slim && elevationModel.hasElevation
          ? elevationModel.metersAt(item.ix + 0.5, item.iy + 0.5)
          : null;
        const elevationDeltaM =
          Number.isFinite(elevationM) && Number.isFinite(elevationModel.baseM)
            ? elevationM - elevationModel.baseM
            : 0;
        const elevationTint = slim
          ? ""
          : elevationDeltaM > 25
            ? `<polygon points="${pointsAttr(poly)}" fill="rgba(255,232,176,${clamp(elevationDeltaM / 1800, 0, 0.14).toFixed(3)})"></polygon>`
            : elevationDeltaM < -18
              ? `<polygon points="${pointsAttr(poly)}" fill="rgba(48,96,126,${clamp(Math.abs(elevationDeltaM) / 900, 0, 0.12).toFixed(3)})"></polygon>`
              : "";

        return `
        <g data-layer="terrain">
          <polygon points="${pointsAttr(poly)}" fill="${colorWithAlpha(fill, alpha)}" stroke="${selected ? "#ffe7a3" : "rgba(255,255,255,0.14)"}" stroke-width="${selected ? 1.2 : 0.35}"></polygon>
          ${elevationTint}
          ${landTint ? `<polygon points="${pointsAttr(poly)}" fill="${landTint}"></polygon>` : ""}
          ${!slim && style.heatVisible && count > 0 ? `<polygon points="${pointsAttr(terrainCellPolygon(item.ix, item.iy, 0.04, Math.sqrt(count / maxCount) * 0.18))}" fill="rgba(255,255,255,0.05)"></polygon>` : ""}
          ${fogAlpha ? `<polygon points="${pointsAttr(poly)}" fill="rgba(9,12,14,${fogAlpha})"></polygon>` : ""}
        </g>
      `;
      })
      .join("");

    const groundSurface = renderGroundSurface();
    const elevationRidges = renderElevationRidges();
    const habitatPolygons = renderHabitatPolygons();
    const waterFeatures = renderWaterFeatures();
    const groundDetails = lightweightMotion ? "" : renderGroundDetails();
    const barrierEdges = lightweightMotion ? "" : renderBarrierEdges();
    const patchOutlines = renderPatchOutlines();
    const osmLines = renderRaisedOsmLines();
    const roadLabels = renderRoadLabels();
    const placeLabels = renderPlaceLabels();
    const buildings = renderBuildingExtrusions();
    const trees = renderTreeSprites();

    const niches = lightweightMotion
      ? ""
      : overlappingNiches(renderBounds)
          .slice(0, 4)
          .map((entry, index) => {
            const polys = entry.cells
              .slice(0, 90)
              .map((cell) => {
                if (isSlimCell(cell)) return "";
                const poly = terrainCellPolygon(cell.ix, cell.iy, 0.02, 0.72 + index * 0.12);
                if (!isVisiblePoly(poly)) return "";
                return `<polygon points="${pointsAttr(poly)}" fill="rgba(118,231,191,0.13)" stroke="rgba(118,231,191,0.38)" stroke-width="0.5"></polygon>`;
              })
              .join("");
            return `<g data-layer="niches">${polys}</g>`;
          })
          .join("");
    const patchLabels = featureTier.showPatchLabels ? renderPatchLabels() : "";

    const questTarget = activeQuestTarget();
    const questMarker = questTarget ? renderQuestTarget3d(questTarget) : "";

    const userAvatar = inBounds(userCell)
      ? (() => {
          const ux = userCell.ix + 0.5;
          const uy = userCell.iy + 0.5;
          const ground = project(ux, uy, terrainZAt(ux, uy, 0.02));
          const size = hereUsesLarge3dFrame() ? 20 : 18;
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

    const centerMarker = inBounds(centerCell)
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
          ${sky.defs}
          <radialGradient id="gwHereViewportVignette" cx="50%" cy="54%" r="66%">
            <stop offset="58%" stop-color="rgba(6,8,8,0)"></stop>
            <stop offset="100%" stop-color="rgba(6,8,8,0.82)"></stop>
          </radialGradient>
          <linearGradient id="gwHereQuestBeam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="rgba(224,86,78,0)"></stop>
            <stop offset="0.18" stop-color="rgba(210,68,66,0.18)"></stop>
            <stop offset="0.42" stop-color="rgba(255,176,160,0.62)"></stop>
            <stop offset="1" stop-color="rgba(158,42,45,0.08)"></stop>
          </linearGradient>
        </defs>
        ${sky.markup}
        ${elevationRidges}
        ${groundSurface}
        ${terrain}
        ${habitatPolygons}
        ${waterFeatures}
        ${groundDetails}
        ${barrierEdges}
        ${patchOutlines}
        ${osmLines}
        ${niches}
        ${buildings}
        ${trees}
        ${roadLabels}
        ${placeLabels}
        ${patchLabels}
        ${questMarker}
        ${centerMarker}
        ${userAvatar}
        <rect x="0" y="0" width="${w}" height="${h}" fill="url(#gwHereViewportVignette)"></rect>
        ${elevationModel.hasElevation ? `<text x="${w - 4}" y="${h - 4}" text-anchor="end" font-size="5.2" fill="rgba(239,230,211,0.34)">Copernicus DEM</text>` : ""}
        <path d="M0 0 H${w} V${h} H0 Z" fill="none" stroke="rgba(240,209,138,0.15)" stroke-width="1"></path>
      </svg>
    `;
  }

  function renderMapModeToggle() {
    const checked = hereMap3dEnabled ? "checked" : "";
    const label = hereMap3dEnabled ? "Show 2D Original map" : "Show 3D viewport";
    const title = hereMap3dEnabled ? "3D viewport" : "2D Original";
    return `
      <label class="gw-here-map-toggle" title="${title}" aria-label="${label}">
        <input id="gwHereMap3dToggle" type="checkbox" ${checked}>
        <span class="gw-here-map-toggle-mark" aria-hidden="true"></span>
      </label>
    `;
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
    if (!hereMap3dEnabled) return "";
    const expandButton = hereMap3dImmersed
      ? ""
      : `<button class="gw-here-map-expand" type="button" data-here-3d-expand aria-label="${hereMap3dExpanded ? "Shrink 3D viewport" : "Expand 3D viewport"}" title="${hereMap3dExpanded ? "Shrink 3D viewport" : "Expand 3D viewport"}">${hereMap3dExpanded ? "−" : "+"}</button>`;
    const immersionLabel = hereMap3dImmersed ? "Restore top-down HUD" : "Immerse 3D viewport";
    return `
      ${expandButton}
      <button class="gw-here-map-immerse${hereMap3dImmersed ? " is-on" : ""}" type="button" data-here-3d-immerse aria-pressed="${hereMap3dImmersed ? "true" : "false"}" aria-label="${immersionLabel}" title="${immersionLabel}">${renderImmersionIcon()}</button>
      <div class="gw-here-3d-controls" aria-label="3D view rotation controls">
        <button class="gw-here-3d-control" type="button" data-here-3d-rotate="-22.5" aria-label="Rotate view left" title="Rotate left">‹</button>
        <button class="gw-here-3d-control" type="button" data-here-3d-reset aria-label="Reset 3D rotation" title="Reset rotation">•</button>
        <button class="gw-here-3d-control" type="button" data-here-3d-rotate="22.5" aria-label="Rotate view right" title="Rotate right">›</button>
      </div>
    `;
  }

  function renderHereMap(bounds, selectedContext) {
    const view = hereInsetShows3d()
      ? renderHereViewport3d(bounds, selectedContext)
      : hereMap3dImmersed
        ? renderHudMirror(bounds, selectedContext)
        : renderMiniMap(bounds, selectedContext);
    return `${view}${renderMapModeToggle()}${renderHere3dControls()}`;
  }

  function drawHereMaps(mapEl, bounds, selection) {
    // The 3D puck hides the whole panel. Keep its last inset until it reopens,
    // but still draw the mirror if immersion is used without a puck.
    if (!hereMap3dImmersed || !mapEl.closest("[hidden]")) {
      syncHereMapClasses(mapEl);
      mapEl.innerHTML = renderHereMap(bounds, selection);
    }
    syncHereImmersiveViewport(bounds, selection);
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

  function requestHere3dOsmCoverage(bounds, selectedContext = null) {
    if (!herePanelOpen || !hereMap3dEnabled) return;
    const api = gridApi();
    const hudFov = here3dHudFovState(selectedContext);
    const baseFeatureTier = here3dFeatureTierFor(hudFov);
    const featureTier = here3dFrameFeatureTier(baseFeatureTier, {
      largeFrame: hereMap3dImmersed || hereMap3dExpanded
    });
    const renderBounds = here3dRenderBoundsFor(bounds, selectedContext, hudFov);
    if (!api || !renderBounds) return;
    if (cellCountForBounds(renderBounds) > baseFeatureTier.maxOsmCells) return;

    const featureBounds = here3dFeatureBoundsFor(renderBounds, featureTier, {
      largeFrame: hereMap3dImmersed || hereMap3dExpanded
    });
    const latLngBounds = api.boundsToLatLngBounds?.(featureBounds);
    if (!latLngBounds?.isValid?.()) return;

    const source = window.GridWildOsmFeaturesLayer;
    if (!source) return;

    const requestFallbackIfEmpty = () => {
      if (!here3dHasVisibleOsmFeatures(source, featureTier, latLngBounds)) {
        requestHere3dFallbackOsmCoverage(source, latLngBounds, featureTier);
      }
    };

    if (source.fetchBasemapFeaturesForBounds) {
      const basemapRequest = source.fetchBasemapFeaturesForBounds(latLngBounds, {
        coverageBounds: latLngBounds,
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

  function syncHerePanelState() {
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
    if (!herePanelOpen) syncHereImmersiveViewport();
  }

  function setHereMap3dImmersed(immersed, options = {}) {
    const next = immersed === true && hereMap3dEnabled;
    if (next) hereMap3dExpanded = false;
    if (!next) {
      hereMap3dDrag = null;
      hereInsetPanDrag = null;
      hereInsetPointers.clear();
      hereMap3dPointers.clear();
    }
    hereMap3dImmersed = next;
    if (next) showHere3dPuck();
    else {
      hideHere3dPuck({ suppressDismiss: true });
      syncHereImmersiveViewport();
    }
    syncHerePanelState();
    if (options.refresh !== false) scheduleRefresh(10);
  }

  function syncHereImmersiveViewport(bounds = null, selectedContext = null) {
    const viewport = ensureImmersiveViewport();
    const active = Boolean(herePanelOpen && hereMap3dEnabled && hereMap3dImmersed && bounds);
    viewport.hidden = !active;
    viewport.classList.toggle("is-3d", active);
    document.body.classList.toggle("gw-here-3d-immersed", active);

    if (!active) {
      viewport.innerHTML = "";
      return;
    }

    viewport.innerHTML = renderHereViewport3d(bounds, selectedContext, { immersive: true });
  }

  function setHerePanelOpen(open, options = {}) {
    if (open !== true && hereMap3dImmersed) {
      setHereMap3dImmersed(false, { refresh: false });
    }
    herePanelOpen = open === true;
    syncHerePanelState();
    if (herePanelOpen && options.refresh !== false) {
      scheduleRefresh(10);
    }
  }

  function toggleHerePanel() {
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

  function hereGuideContext() {
    // A pie drill-down changes the visible taxa, not the geographic selection.
    const rows = herePieState.record?.genera || [];
    const area = herePieState.taxaContext;
    const preview = area?.capped ? `Preview · ${area.taxaCellCount} of ${area.cellCount} cells` : "";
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
      preview: context.capped ? "Preview · " + context.taxaCellCount + " of " + context.cellCount + " cells" : "",
      rows: record?.genera || []
    };
  }

  function openHereGenusCodex(genus, discover = false) {
    const clean = String(genus || "").trim();
    if (!clean || clean === "Unknown") return;

    const token = ++hereCodexOpeningToken;
    const { rows, preview } = hereGuideContext();
    setHereCodexOpeningGenus(clean);

    const codexPromise =
      typeof window.GridWildGenusCodex?.open === "function"
        ? Promise.resolve(window.GridWildGenusCodex)
        : ensureGenusCodexScript();

    codexPromise
      .then((codex) => {
        if (typeof codex?.open === "function") {
          return codex.open(discover ? null : clean, { rows, preview, discover });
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
        clearHereCodexOpeningGenus(token);
      });
  }

  function normalizeHere3dYaw(value) {
    const yaw = (((Number(value) || 0) % 360) + 360) % 360;
    return yaw > 180 ? yaw - 360 : yaw;
  }

  function markHere3dMotion(settleDelay = 220) {
    if (!hereMap3dEnabled) return;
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

  function setHere3dView(next = {}) {
    if (Object.prototype.hasOwnProperty.call(next, "yaw")) {
      hereMap3dYawOffsetDeg = normalizeHere3dYaw(next.yaw);
    }
    if (Object.prototype.hasOwnProperty.call(next, "pitch")) {
      hereMap3dPitchDeg = clamp(next.pitch, HERE_3D_CAMERA.minPitchDeg, HERE_3D_CAMERA.maxPitchDeg);
    }
    if (Object.prototype.hasOwnProperty.call(next, "zoom")) {
      hereMap3dZoom = clamp(next.zoom, HERE_3D_CAMERA.minZoom, HERE_3D_CAMERA.maxZoom);
    }
    markHere3dMotion();
    // Draw the latest pose once per frame. A trailing debounce can starve
    // continuous drags, and camera-only changes don't alter map coverage.
    clearTimeout(hereMapOnlyRefreshTimer);
    if (hereCameraFrame !== null) return;
    hereCameraFrame = requestAnimationFrame(() => {
      hereCameraFrame = null;
      renderHereMapOnlyForCurrentView({ motion: true });
    });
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

  function hereInsetPanViewportForEvent(evt) {
    return evt.target.closest?.("#gwHereMap.is-immersed-inset") || null;
  }

  function hereLeafletMap() {
    return typeof map !== "undefined" ? map : window.map;
  }

  function panMainMapFromInsetDelta(dx, dy, mapEl) {
    const leafletMap = hereLeafletMap();
    if (!leafletMap?.panBy) return;

    const rect = mapEl?.getBoundingClientRect?.();
    const size = leafletMap.getSize?.();
    const scaleX =
      Math.max(1, Number(size?.x) || window.innerWidth || 1) / Math.max(1, rect?.width || 1);
    const scaleY =
      Math.max(1, Number(size?.y) || window.innerHeight || 1) / Math.max(1, rect?.height || 1);

    leafletMap.panBy([-(Number(dx) || 0) * scaleX, -(Number(dy) || 0) * scaleY], {
      animate: false
    });
    scheduleHereMapMotionRefresh();
  }

  function snapMainMapZoomLevel(zoom) {
    const leafletMap = hereLeafletMap();
    const minZoom = Number(leafletMap?.getMinZoom?.());
    const maxZoom = Number(leafletMap?.getMaxZoom?.());
    const snap = Number(leafletMap?.options?.zoomSnap);
    let next = Number(zoom);
    if (!Number.isFinite(next)) next = Number(leafletMap?.getZoom?.()) || 0;

    if (Number.isFinite(minZoom)) next = Math.max(minZoom, next);
    if (Number.isFinite(maxZoom)) next = Math.min(maxZoom, next);
    if (Number.isFinite(snap) && snap > 0) {
      next = Math.round(next / snap) * snap;
    }
    return next;
  }

  function setMainMapZoomFromInset(zoom, delay = 10) {
    const leafletMap = hereLeafletMap();
    if (!leafletMap?.setZoom) return;
    const nextZoom = snapMainMapZoomLevel(zoom);
    if (!Number.isFinite(nextZoom)) return;
    if (Math.abs(nextZoom - (Number(leafletMap.getZoom?.()) || 0)) < 0.001) return;

    leafletMap.setZoom(nextZoom, { animate: false });
    scheduleHereMapMotionRefresh();
    scheduleRefresh(delay);
  }

  function hereInsetGestureMetrics() {
    const points = Array.from(hereInsetPointers.values());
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

  function beginHereInsetGesture(mapEl) {
    const metrics = hereInsetGestureMetrics();
    if (!metrics) {
      hereInsetPanDrag = null;
      return;
    }

    hereInsetPanDrag = {
      mapEl,
      mode: metrics.pointCount >= 2 ? "pinch" : "pan",
      pointerId: metrics.pointerId,
      x: metrics.x,
      y: metrics.y,
      startDistance: metrics.distance,
      startZoom: Number(hereLeafletMap()?.getZoom?.()) || 0,
      lastMidX: metrics.midX,
      lastMidY: metrics.midY
    };
  }

  function startHereInsetPan(evt) {
    if (!hereMap3dImmersed) return;
    if (evt.pointerType === "mouse" && evt.button !== 0) return;
    const mapEl = hereInsetPanViewportForEvent(evt);
    if (!mapEl) return;
    if (evt.target.closest?.("button, input, label")) return;

    evt.preventDefault();
    evt.stopPropagation();
    hereInsetPointers.set(evt.pointerId, {
      pointerId: evt.pointerId,
      x: evt.clientX,
      y: evt.clientY
    });
    mapEl.setPointerCapture?.(evt.pointerId);
    beginHereInsetGesture(mapEl);
  }

  function moveHereInsetPan(evt) {
    if (!hereInsetPanDrag || !hereInsetPointers.has(evt.pointerId)) return;
    evt.preventDefault();
    evt.stopPropagation();

    hereInsetPointers.set(evt.pointerId, {
      pointerId: evt.pointerId,
      x: evt.clientX,
      y: evt.clientY
    });

    const metrics = hereInsetGestureMetrics();
    if (!metrics) return;

    if (hereInsetPanDrag.mode === "pinch" && metrics.pointCount >= 2) {
      const zoomDelta = Math.log2(metrics.distance / Math.max(1, hereInsetPanDrag.startDistance));
      setMainMapZoomFromInset(hereInsetPanDrag.startZoom + zoomDelta, 0);
      panMainMapFromInsetDelta(
        metrics.midX - hereInsetPanDrag.lastMidX,
        metrics.midY - hereInsetPanDrag.lastMidY,
        hereInsetPanDrag.mapEl
      );
      hereInsetPanDrag.lastMidX = metrics.midX;
      hereInsetPanDrag.lastMidY = metrics.midY;
      return;
    }

    if (hereInsetPanDrag.mode === "pinch" || metrics.pointCount >= 2) {
      beginHereInsetGesture(hereInsetPanDrag.mapEl);
      return;
    }

    const dx = metrics.x - hereInsetPanDrag.x;
    const dy = metrics.y - hereInsetPanDrag.y;
    hereInsetPanDrag.x = metrics.x;
    hereInsetPanDrag.y = metrics.y;
    panMainMapFromInsetDelta(dx, dy, hereInsetPanDrag.mapEl);
  }

  function endHereInsetPan(evt) {
    if (!hereInsetPointers.has(evt.pointerId)) return;
    const mapEl = hereInsetPanDrag?.mapEl || hereInsetPanViewportForEvent(evt);
    try {
      mapEl?.releasePointerCapture?.(evt.pointerId);
    } catch (err) {
      // Pointer capture may already be released by the browser.
    }

    hereInsetPointers.delete(evt.pointerId);
    if (hereInsetPointers.size) {
      beginHereInsetGesture(mapEl);
      return;
    }

    hereInsetPanDrag = null;
    scheduleRefresh(80);
  }

  function handleHereInsetWheel(evt) {
    if (!hereMap3dImmersed) return;
    const mapEl = hereInsetPanViewportForEvent(evt);
    if (!mapEl) return;
    if (evt.target.closest?.("button, input, label")) return;

    evt.preventDefault();
    evt.stopPropagation();

    let deltaY = Number(evt.deltaY || 0);
    if (evt.deltaMode === 1) deltaY *= 16;
    if (evt.deltaMode === 2) deltaY *= window.innerHeight || 720;

    const leafletMap = hereLeafletMap();
    const wheelPxPerZoomLevel = Math.max(1, Number(leafletMap?.options?.wheelPxPerZoomLevel) || 60);
    const currentZoom = Number(leafletMap?.getZoom?.()) || 0;
    setMainMapZoomFromInset(currentZoom - deltaY / wheelPxPerZoomLevel, 0);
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
      startYaw: hereMap3dYawOffsetDeg,
      startPitch: hereMap3dPitchDeg,
      startZoom: hereMap3dZoom
    };
  }

  function here3dViewportForEvent(evt) {
    return evt.target.closest?.("#gwHereMap.is-3d, #gwHereImmersiveViewport.is-3d") || null;
  }

  function startHere3dDrag(evt) {
    if (!hereMap3dEnabled) return;
    if (evt.pointerType === "mouse" && evt.button !== 0) return;
    const mapEl = here3dViewportForEvent(evt);
    if (!mapEl) return;
    if (evt.target.closest?.("button, input, label")) return;

    evt.preventDefault();
    hereMap3dPointers.set(evt.pointerId, {
      pointerId: evt.pointerId,
      x: evt.clientX,
      y: evt.clientY
    });
    mapEl.setPointerCapture?.(evt.pointerId);
    beginHere3dGesture(mapEl);
    markHere3dMotion();
  }

  function moveHere3dDrag(evt) {
    if (!hereMap3dDrag || !hereMap3dPointers.has(evt.pointerId)) return;
    evt.preventDefault();
    hereMap3dPointers.set(evt.pointerId, {
      pointerId: evt.pointerId,
      x: evt.clientX,
      y: evt.clientY
    });

    const metrics = here3dGestureMetrics();
    if (!metrics) return;

    if (hereMap3dDrag.mode === "pinch" && metrics.pointCount >= 2) {
      const zoomFactor = metrics.distance / Math.max(1, hereMap3dDrag.startDistance);
      setHere3dView({
        yaw:
          hereMap3dDrag.startYaw +
          (metrics.midX - hereMap3dDrag.startMidX) * HERE_3D_CAMERA.pinchYawDegPerPx,
        pitch:
          hereMap3dDrag.startPitch +
          (metrics.midY - hereMap3dDrag.startMidY) * HERE_3D_CAMERA.pinchPitchDegPerPx,
        zoom: hereMap3dDrag.startZoom * zoomFactor
      });
      return;
    }

    if (hereMap3dDrag.mode === "pinch") {
      beginHere3dGesture(hereMap3dDrag.mapEl);
      return;
    }

    setHere3dView({
      yaw:
        hereMap3dDrag.startYaw +
        (metrics.x - hereMap3dDrag.startX) * HERE_3D_CAMERA.yawDragDegPerPx,
      pitch:
        hereMap3dDrag.startPitch +
        (metrics.y - hereMap3dDrag.startY) * HERE_3D_CAMERA.pitchDragDegPerPx
    });
  }

  function endHere3dDrag(evt) {
    if (!hereMap3dPointers.has(evt.pointerId)) return;
    const mapEl = hereMap3dDrag?.mapEl || here3dViewportForEvent(evt);
    try {
      mapEl?.releasePointerCapture?.(evt.pointerId);
    } catch (err) {
      // Pointer capture may already be released by the browser.
    }

    hereMap3dPointers.delete(evt.pointerId);
    if (hereMap3dPointers.size) {
      beginHere3dGesture(mapEl);
      return;
    }

    hereMap3dDrag = null;
    endHere3dMotion(120);
  }

  function handleHere3dWheel(evt) {
    if (!hereMap3dEnabled) return;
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

      const mapModeToggle = evt.target.closest?.("#gwHereMap3dToggle");
      if (mapModeToggle) {
        evt.stopPropagation();
        hereMap3dEnabled = mapModeToggle.checked === true;
        if (!hereMap3dEnabled) {
          hereMap3dExpanded = false;
          setHereMap3dImmersed(false, { refresh: false });
        }
        localStorage.setItem(HERE_MAP_3D_STORAGE_KEY, hereMap3dEnabled ? "true" : "false");
        scheduleRefresh(10);
        return;
      }

      const expand3d = evt.target.closest?.("[data-here-3d-expand]");
      if (expand3d) {
        evt.preventDefault();
        evt.stopPropagation();
        hereMap3dExpanded = !hereMap3dExpanded;
        scheduleRefresh(10);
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
    panel.addEventListener("pointerdown", startHereInsetPan);
    panel.addEventListener("pointermove", moveHereInsetPan);
    panel.addEventListener("pointerup", endHereInsetPan);
    panel.addEventListener("pointercancel", endHereInsetPan);
    panel.addEventListener("wheel", handleHereInsetWheel, { passive: false });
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
    if (!api || !herePanelOpen || !hereMap3dEnabled) return;

    const mapEl = document.getElementById("gwHereMap");
    if (!mapEl) return;

    const context = currentHereMapContext();
    const bounds = context?.bounds;
    const selection = context?.selection || null;
    if (!bounds) return;

    if (options.motion !== true) requestHere3dOsmCoverage(bounds, selection);
    drawHereMaps(mapEl, bounds, selection);
  }

  function scheduleHereMapOnlyRefresh(delay = 10) {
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
    if (!herePanelOpen || !hereMap3dEnabled) return;
    if (window.GridWildSelectionTool?.getSelection?.()) return;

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
    const api = gridApi();
    if (!api) return;

    ensurePanel();
    if (!herePanelOpen) return;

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
      api.loadObserverDictionary?.().catch(() => null)
    ]);
    if (token !== refreshToken) return;
    herePieState.taxaContext = taxaContext;
    herePieState.observerDict = observerDict || null;
    herePieState.previewNote = taxaContext.capped
      ? `<div class="gw-here-taxa-heading">Taxa preview: ${taxaContext.taxaCellCount}/${taxaContext.cellCount} selected cells</div>`
      : "";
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
          const metrics =
            api?.metricsForCell?.(cell.ix, cell.iy) ||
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

    function arm() {
      armed = true;
      if (selection) clearSelection();
      armed = true;
      setMapGesturesLocked(true);
      syncButton();
      toast("Drag to select cells");
    }

    function cancelArm() {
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
      readGuideArea,
      refresh,
      scheduleRefresh,
      open: () => setHerePanelOpen(true),
      close: () => setHerePanelOpen(false),
      toggle: toggleHerePanel,
      isOpen: () => herePanelOpen,
      setImmersed: (immersed) => setHereMap3dImmersed(immersed),
      isImmersed: () => hereMap3dImmersed
    };

    const investigate = investigateButton();
    if (investigate && investigate.dataset.bound !== "true") {
      investigate.dataset.bound = "true";
      investigate.addEventListener("click", toggleHerePanel);
    }

    map.on("move zoom", scheduleHereMapMotionRefresh);
    map.on("moveend zoomend resize", () => {
      if (!window.GridWildSelectionTool?.getSelection?.()) scheduleRefresh();
      else scheduleRefresh(200);
    });
    window.addEventListener("gridwild:selectionchange", () => scheduleRefresh(10));
    window.addEventListener("gridwild:filterschange", () => scheduleRefresh(10));
    window.addEventListener("gridwild:heatchange", () => scheduleRefresh(10));
    window.addEventListener("gridwild:patchviewchange", () => scheduleRefresh(10));
    window.addEventListener("gwPatchesChanged", () => scheduleRefresh(40));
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
      if (hereMap3dImmersed) scheduleRefresh(20);
    });
    if (!hereSkyRefreshTimer) {
      hereSkyRefreshTimer = setInterval(() => {
        if (herePanelOpen && hereMap3dEnabled) scheduleRefresh(20);
      }, HERE_SKY_REFRESH_MS);
    }
    document.addEventListener("change", (evt) => {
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
