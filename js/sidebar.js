/* global GRIDWILD_INITIAL_MAP_LINK_VIEW, loadUIState */
// Sidebar UI wiring
(function () {
  // Iconic taxa options (iNat uses these names in obs.taxon.iconic_taxon_name)
  const TAXA_OPTIONS = [
    { key: "Insecta", label: "Insects" },
    { key: "Plantae", label: "Plants" },
    { key: "Fungi", label: "Fungi" },
    { key: "Mammalia", label: "Mammals" },
    { key: "Aves", label: "Birds" }
  ];

  function $(id) {
    return document.getElementById(id);
  }

  function readManualCoarseHeatEnabled() {
    const coarseToggle = $("toggleSuperchunkHeat");
    if (!coarseToggle) return window.__gwState?.coarseHeatEnabled === true;
    if (coarseToggle.dataset.gwAutoCoarse === "true") {
      return window.__gwState?.coarseHeatEnabled === true;
    }
    return coarseToggle.checked === true;
  }

  function getSelectedIconicTaxa() {
    const selected = [];
    for (const opt of TAXA_OPTIONS) {
      const cb = document.querySelector(`input[data-iconic="${opt.key}"]`);
      if (cb && cb.checked) selected.push(opt.key);
    }
    return selected;
  }

  // add state:
  function syncStateFromUI() {
    window.__gwFilters = window.__gwFilters || {};
    window.__gwState = window.__gwState || {};

    window.__gwFilters.showPoints = $("togglePoints")?.checked ?? false;
    window.__gwFilters.showHeat = $("toggleHeat")?.checked ?? true;
    window.__gwState.coarseHeatEnabled = readManualCoarseHeatEnabled();
    window.__gwState.coarseHeatBinSize = Math.max(
      2,
      Math.min(64, Math.round(Number(window.__gwState.coarseHeatBinSize) || 8))
    );
    window.__gwState.heatZThresholdEnabled =
      document.getElementById("toggleHeatZThreshold")?.checked ??
      window.__gwState.heatZThresholdEnabled ??
      false;
    window.__gwState.heatZThreshold = Math.max(
      -3,
      Math.min(3, Number(window.__gwState.heatZThreshold) || 0)
    );
    window.__gwState.heatZThresholdDirection =
      window.__gwState.heatZThresholdDirection === "below" ? "below" : "above";
    window.__gwState.heatMorphMinEnabled =
      document.getElementById("toggleHeatMorphMin")?.checked ??
      window.__gwState.heatMorphMinEnabled ??
      false;
    window.__gwState.heatMorphMinSize = Math.max(
      1,
      Math.min(999, Math.round(Number(window.__gwState.heatMorphMinSize) || 10))
    );

    window.__gwState.showOsmFeatures = $("toggleOsmBuildings")?.checked ?? true;
    window.__gwState.showOsmBuildings = window.__gwState.showOsmFeatures;
    window.__gwState.showSurveyView = $("toggleSurveyView")?.checked ?? true;
    window.__gwState.showPatchView = $("togglePatchView")?.checked ?? true;
    window.__gwState.smartQuestRouteEnabled = $("toggleSmartQuestRoute")?.checked ?? true;

    window.__gwState.heatMetric = getSelectedHeatMetric();
    window.__gwFilters.iconicTaxa = getSelectedIconicTaxa();
    window.__gwFilters.onlyMe = window.__gwFilters.onlyMe === true;
    window.__gwFilters.seasonal = window.__gwFilters.seasonal === true;
    window.__gwState.onlyMeFilterEnabled = window.__gwFilters.onlyMe;
    window.__gwState.seasonalityFilterEnabled = window.__gwFilters.seasonal;

    window.__gwState.showPoints = $("togglePoints")?.checked ?? true;
    window.__gwState.dynamicINatEnabled = $("toggleDynamicINat")?.checked ?? false;
    window.__gwState.showShimmer = $("toggleShimmer")?.checked ?? false;
    window.__gwState.showFog = $("toggleFog")?.checked ?? false;
    window.__gwState.highContrastLensEnabled = window.__gwState.highContrastLensEnabled === true;
    window.__gwState.metricUnitsEnabled = window.__gwState.metricUnitsEnabled === true;
    window.__gwState.showGpsCircle = window.__gwState.showGpsCircle === true;
    window.__gwState.showNicheSparkles = window.__gwState.showNicheSparkles === true;
    window.__gwState.fogSmoothingEnabled = $("toggleFogSmoothing")?.checked ?? true;
    window.__gwState.godsEyeEnabled = $("toggleGodsEye")?.checked ?? false;
    window.__gwState.lockToLocation = $("toggleLockLocation")?.checked ?? true;
    window.__gwState.verboseConsoleEnabled = $("toggleVerboseConsole")?.checked ?? false;

    updateLegendText();
    saveUIState();
    if (typeof paintLegendFromHeatFunction === "function") {
      paintLegendFromHeatFunction();
    }
    if (typeof window.syncGridWildCoarseHeatControls === "function") {
      window.syncGridWildCoarseHeatControls();
    }
  }

  function setQueryFromUI() {
    //this function is old- replaced by STATE
    window.__gwFilters = window.__gwFilters || {};
    window.__gwFilters.showPoints = $("togglePoints")?.checked ?? false;
    window.__gwFilters.showHeat = $("toggleHeat")?.checked ?? true;
    window.__gwFilters.iconicTaxa = getSelectedIconicTaxa(); // [] means “no filter”
  }

  function refreshINat() {
    if (typeof window.fetchINatObservationsNearCenter === "function") {
      window.fetchINatObservationsNearCenter();
    }
  }

  function applyHeatOverlayVisibility(visible, options = {}) {
    const enabled = visible === true;
    window.__gwFilters = window.__gwFilters || {};
    window.__gwFilters.showHeat = enabled;

    if (typeof window.setHeatVisible === "function" && options.loadHeatAssets !== false) {
      window.setHeatVisible(enabled);
    }

    const heatPane =
      typeof map !== "undefined" && map?.getPane ? map.getPane("gridHeatPane") : null;
    if (heatPane) {
      if (enabled) heatPane.style.removeProperty("display");
      else heatPane.style.setProperty("display", "none", "important");
    }

    const heatCanvas = document.getElementById("gwGridHeatCanvas");
    if (heatCanvas) {
      heatCanvas.style.setProperty("display", enabled ? "block" : "none", "important");
    }
  }

  window.applyGridWildHeatVisibility = applyHeatOverlayVisibility;

  // Build checklist UI
  function buildChecklist() {
    const host = $("taxaChecklist");
    if (!host) return;

    host.innerHTML = "";
    for (const opt of TAXA_OPTIONS) {
      const id = `taxa_${opt.key}`;
      const row = document.createElement("label");
      row.innerHTML = `
        <input type="checkbox" id="${id}" data-iconic="${opt.key}" />
        <span>${opt.label}</span>
      `;
      host.appendChild(row);
    }
  }

  // Apply layer visibility to Leaflet layers exposed by other modules
  function applyLayerVisibility(options = {}) {
    // Points
    if (window.iNatLayer) {
      const wantPoints = window.__gwFilters?.showPoints ?? false;
      if (wantPoints) {
        if (!map.hasLayer(window.iNatLayer)) window.iNatLayer.addTo(map);
      } else {
        if (map.hasLayer(window.iNatLayer)) map.removeLayer(window.iNatLayer);
      }
    }

    // Heat overlay (initgrid exposes window.setHeatVisible below)
    applyHeatOverlayVisibility(window.__gwFilters?.showHeat ?? true, {
      loadHeatAssets: options.loadHeatAssets
    });

    // Shimmer layer if applicable...
    if (typeof window.setShimmerVisible === "function") {
      window.setShimmerVisible(window.__gwState?.showShimmer ?? false);
    }

    window.GridWildSurveyLayer?.render?.();
  }

  document.addEventListener("DOMContentLoaded", () => {
    buildChecklist();

    // heamap radiobutton list
    document.querySelectorAll('input[name="heatMetric"]').forEach((el) => {
      el.addEventListener("change", () => {
        syncStateFromUI();
        if (typeof window.updateGrid === "function") {
          window.updateGrid();
        }
      });
    });

    // Sidebar collapse
    $("sidebarToggle")?.addEventListener("click", () => {
      $("sidebar")?.classList.toggle("gw-collapsed");
    });

    // Defaults
    // window.__gwFilters = { showPoints: false, showHeat: true, iconicTaxa: [] };
    window.__gwFilters = window.__gwFilters || {};
    applySavedUIState();
    syncStateFromUI();
    applyLayerVisibility({ loadHeatAssets: false });
    paintLegendFromHeatFunction();

    [
      "togglePoints",
      "toggleHeat",
      "toggleSuperchunkHeat",
      "toggleShimmer",
      "toggleDynamicINat",
      "toggleFog",
      "toggleFogSmoothing",
      "toggleGodsEye",
      "toggleLockLocation",
      "toggleVerboseConsole",
      "toggleOsmBuildings",
      "toggleSurveyView",
      "togglePatchView",
      "toggleSmartQuestRoute"
    ].forEach((id) => {
      $(id)?.addEventListener("change", () => {
        if (id === "toggleLockLocation") preserveLinkedViewLockPreference = false;
        syncStateFromUI();

        if (id === "toggleLockLocation") {
          if (window.__gwState.lockToLocation) {
            window.__gwState.suspendAutoCenterUntil = 0;
            window.__gwState.lockZoomMode = "close";
            window.__gwState.lockZoom = 19;
          } else {
            window.__gwState.suspendAutoCenterUntil = Number.POSITIVE_INFINITY;
            window.__gwState.lockZoomMode = "close";
            window.__gwState.lockZoom = 19;
          }

          if (typeof window.setLockButtonVisual === "function") {
            window.setLockButtonVisual();
          }

          if (typeof window.syncCompassTracking === "function") {
            window.syncCompassTracking({
              requestPermission: !!window.__gwState.lockToLocation
            });
          }
        }
        applyLayerVisibility();

        if (id === "toggleOsmBuildings") {
          window.GridWildOsmFeaturesLayer?.setFeatureVisible?.(
            "buildings",
            window.__gwState.showOsmBuildings
          );
        }

        if (id === "toggleSurveyView") {
          if (window.GridWildSurveyLayer?.setSurveyViewEnabled) {
            window.GridWildSurveyLayer.setSurveyViewEnabled(
              window.__gwState.showSurveyView === true
            );
          } else {
            window.GridWildSurveyLayer?.render?.();
            window.dispatchEvent(
              new CustomEvent("gridwild:surveyviewchange", {
                detail: { showSurveyView: window.__gwState.showSurveyView === true }
              })
            );
          }
        }

        if (id === "togglePatchView") {
          if (window.GridWildPatches?.setVisible) {
            window.GridWildPatches.setVisible(window.__gwState.showPatchView === true);
          } else {
            window.GridWildPatches?.render?.();
            window.dispatchEvent(
              new CustomEvent("gridwild:patchviewchange", {
                detail: { visible: window.__gwState.showPatchView === true }
              })
            );
          }
        }

        if (id === "toggleSmartQuestRoute") {
          window.GridWildQuestLayer?.setSmartQuestRouteEnabled?.(
            window.__gwState.smartQuestRouteEnabled === true
          );
        }

        if (id === "toggleDynamicINat" && window.__gwState.dynamicINatEnabled) {
          if (typeof window.maybeRefreshDynamicINat === "function") {
            window.maybeRefreshDynamicINat(true);
          }
        }

        if (
          (id === "toggleFog" || id === "toggleSuperchunkHeat") &&
          typeof window.updateGrid === "function"
        ) {
          window.updateGrid();
        }

        // show shimmer -- is this redundant wth the if statement right above here???
        if (id === "toggleFog" || id === "toggleFogSmoothing" || id === "toggleShimmer") {
          if (typeof window.updateGrid === "function") {
            window.updateGrid();
          }
        }
      });
    });

    $("toggleHeat")?.addEventListener("change", () => {
      syncStateFromUI();
      applyLayerVisibility({ loadHeatAssets: true });
    });

    // Any taxa change triggers refetch
    $("taxaChecklist")?.addEventListener("change", () => {
      syncStateFromUI();
      window.dispatchEvent(
        new CustomEvent("gridwild:filterschange", {
          detail: { iconicTaxa: window.__gwFilters?.iconicTaxa || [] }
        })
      );
      applyLayerVisibility();

      if (typeof window.updateGrid === "function") {
        window.updateGrid();
      }

      if (
        window.__gwState?.dynamicINatEnabled &&
        typeof window.maybeRefreshDynamicINat === "function"
      ) {
        window.maybeRefreshDynamicINat(true);
      }
    });
  });
})();

window.parseGridWildLatLng =
  window.parseGridWildLatLng ||
  function parseGridWildLatLng(text) {
    const nums = String(text)
      .trim()
      .match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 2) return null;

    const lat = Number(nums[0]);
    const lng = Number(nums[1]);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

    return { lat, lng };
  };

window.jumpToGridWildGps =
  window.jumpToGridWildGps ||
  function jumpToGridWildGps(lat, lng, options = {}) {
    const parsed = window.parseGridWildLatLng(`${lat},${lng}`);
    const status = options.statusEl || null;

    if (!parsed) {
      if (status) status.textContent = "Use format like 38.8895,-77.0353";
      return false;
    }

    if (window.__gwState) {
      window.__gwState.lockToLocation = false;
      window.__gwState.suspendAutoCenterUntil = Number.POSITIVE_INFINITY;
    }

    const destination = [parsed.lat, parsed.lng];
    window.GridWildOverviewMap?.focusDestination?.(destination);
    const zoom = Number.isFinite(options.zoom) ? options.zoom : Math.max(map.getZoom(), 18);
    map.setView(destination, zoom, { animate: options.animate !== false });

    const lockToggle = document.getElementById("toggleLockLocation");
    const lockClone = document.getElementById("toggleLockLocation_clone");

    if (lockToggle) lockToggle.checked = false;
    if (lockClone) lockClone.checked = false;

    if (typeof window.setLockButtonVisual === "function") {
      window.setLockButtonVisual();
    }

    if (typeof window.updateGrid === "function") {
      window.updateGrid();
    }

    if (typeof window.refreshGridWildMobileInfo === "function") {
      window.refreshGridWildMobileInfo();
    }

    if (status) {
      status.textContent = `Jumped to ${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)}`;
    }

    return true;
  };

window.initJumpToGpsControl = function initJumpToGpsControl() {
  const input = document.getElementById("gwJumpGpsInput");
  const btn = document.getElementById("gwJumpToGpsBtn");
  const status = document.getElementById("gwJumpGpsStatus");

  if (!input || !btn || btn.dataset.gwJumpBound === "1") return;
  btn.dataset.gwJumpBound = "1";

  function jumpNow() {
    const parsed = window.parseGridWildLatLng(input.value);
    window.jumpToGridWildGps(parsed?.lat, parsed?.lng, { statusEl: status });
  }

  btn.addEventListener("click", jumpNow);

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") jumpNow();
  });
};

function getSelectedHeatMetric() {
  const selected = document.querySelector('input[name="heatMetric"]:checked');
  return selected?.value || "count";
}

function getSelectedBaseMap() {
  if (window.GridWildBaseMaps?.getBaseMap) {
    return window.GridWildBaseMaps.getBaseMap();
  }
  return window.__gwState?.baseMap === "terrain" ? "terrain" : "street";
}

// Opening a shared location temporarily turns follow off for this view only.
let preserveLinkedViewLockPreference = !!GRIDWILD_INITIAL_MAP_LINK_VIEW;
// Move to a shared view without overwriting the user's next-start preference.
window.pauseGridWildFollow = function () {
  preserveLinkedViewLockPreference = true;
  window.__gwState.lockToLocation = false;
  window.__gwState.suspendAutoCenterUntil = Number.POSITIVE_INFINITY;
  for (const id of ["toggleLockLocation", "toggleLockLocation_clone"]) {
    const cb = document.getElementById(id);
    if (cb) cb.checked = false;
  }
  window.setLockButtonVisual?.();
};

function saveUIState() {
  const byId = (id) => document.getElementById(id);
  const readCoarseHeatEnabled = () => {
    const coarseToggle = byId("toggleSuperchunkHeat");
    if (!coarseToggle) return window.__gwState?.coarseHeatEnabled === true;
    if (coarseToggle.dataset.gwAutoCoarse === "true") {
      return window.__gwState?.coarseHeatEnabled === true;
    }
    return coarseToggle.checked === true;
  };

  const state = {
    showPoints: byId("togglePoints")?.checked ?? false,
    showHeat: byId("toggleHeat")?.checked ?? true,
    coarseHeatEnabled: readCoarseHeatEnabled(),
    coarseHeatBinSize: window.__gwState?.coarseHeatBinSize ?? 8,
    heatZThresholdEnabled:
      byId("toggleHeatZThreshold")?.checked ?? window.__gwState?.heatZThresholdEnabled ?? false,
    heatZThreshold: window.__gwState?.heatZThreshold ?? 0,
    heatZThresholdDirection:
      window.__gwState?.heatZThresholdDirection === "below" ? "below" : "above",
    heatMorphMinEnabled:
      byId("toggleHeatMorphMin")?.checked ?? window.__gwState?.heatMorphMinEnabled ?? false,
    heatMorphMinSize: Math.max(
      1,
      Math.min(999, Math.round(Number(window.__gwState?.heatMorphMinSize) || 10))
    ),
    dynamicINatEnabled: byId("toggleDynamicINat")?.checked ?? false,
    showShimmer: byId("toggleShimmer")?.checked ?? false,
    showFog: byId("toggleFog")?.checked ?? false,
    highContrastLensEnabled: window.__gwState?.highContrastLensEnabled === true,
    hapticsEnabled: window.__gwState?.hapticsEnabled !== false,
    metricUnitsEnabled: window.__gwState?.metricUnitsEnabled === true,
    showGpsCircle: window.__gwState?.showGpsCircle === true,
    dayNightMode: window.GridWildMapMode?.getMode?.() || window.__gwState?.dayNightMode || "day",
    showNicheSparkles: window.__gwState?.showNicheSparkles === true,
    fogSmoothingEnabled: byId("toggleFogSmoothing")?.checked ?? true,
    godsEyeEnabled: byId("toggleGodsEye")?.checked ?? false,
    lockToLocation: preserveLinkedViewLockPreference
      ? loadUIState().lockToLocation ?? true
      : byId("toggleLockLocation")?.checked ?? true,
    verboseConsoleEnabled: byId("toggleVerboseConsole")?.checked ?? false,
    heatMetric: getSelectedHeatMetric(),
    baseMap: getSelectedBaseMap(),
    onlyMeFilterEnabled: window.__gwFilters?.onlyMe === true,
    seasonalityFilterEnabled: window.__gwFilters?.seasonal === true,
    osmLinesOnTop: window.__gwState?.osmLinesOnTop !== false,
    showOsmBuildings: byId("toggleOsmBuildings")?.checked ?? true,
    showSurveyView: byId("toggleSurveyView")?.checked ?? true,
    showPatchView: byId("togglePatchView")?.checked ?? true,
    smartQuestRouteEnabled: byId("toggleSmartQuestRoute")?.checked ?? true
  };

  const prior = window.GridWildActivityMap?.preferences();
  if (prior) {
    state.onlyMeFilterEnabled = prior.onlyMe;
    state.seasonalityFilterEnabled = prior.seasonal;
    state.showHeat = prior.showHeat;
  }
  localStorage.setItem("gw_ui_state", JSON.stringify(state));
}

function applySavedUIState() {
  const byId = (id) => document.getElementById(id);
  const s = loadUIState();

  if (byId("togglePoints")) byId("togglePoints").checked = s.showPoints ?? false;
  if (byId("toggleHeat")) byId("toggleHeat").checked = s.showHeat ?? true;
  if (byId("toggleSuperchunkHeat"))
    byId("toggleSuperchunkHeat").checked = s.coarseHeatEnabled ?? s.superchunkHeatEnabled ?? false;
  window.__gwState = window.__gwState || {};
  const savedBaseMap = s.baseMap ?? localStorage.getItem("gridwildBaseMap");
  window.__gwState.baseMap = savedBaseMap === "terrain" ? "terrain" : "street";
  window.GridWildBaseMaps?.setBaseMap?.(window.__gwState.baseMap, { persist: false });
  const savedCoarseBinSize = s.coarseHeatBinSize ?? localStorage.getItem("gwCoarseHeatBinSize");
  window.__gwState.coarseHeatBinSize = Math.max(
    2,
    Math.min(64, Math.round(Number(savedCoarseBinSize) || 8))
  );
  window.__gwState.heatZThresholdEnabled = s.heatZThresholdEnabled ?? false;
  window.__gwState.heatZThreshold = Math.max(-3, Math.min(3, Number(s.heatZThreshold) || 0));
  window.__gwState.heatZThresholdDirection =
    s.heatZThresholdDirection === "below" ? "below" : "above";
  window.__gwState.heatMorphMinEnabled = s.heatMorphMinEnabled ?? false;
  window.__gwState.heatMorphMinSize = Math.max(
    1,
    Math.min(999, Math.round(Number(s.heatMorphMinSize) || 10))
  );
  if (byId("toggleHeatZThreshold"))
    byId("toggleHeatZThreshold").checked = window.__gwState.heatZThresholdEnabled;
  if (byId("gwHeatZThresholdInput"))
    byId("gwHeatZThresholdInput").value = window.__gwState.heatZThreshold.toFixed(1);
  if (byId("gwHeatZThresholdSlider"))
    byId("gwHeatZThresholdSlider").value = String(window.__gwState.heatZThreshold);
  if (byId("gwHeatZThresholdDirectionBtn")) {
    const isBelow = window.__gwState.heatZThresholdDirection === "below";
    byId("gwHeatZThresholdDirectionBtn").innerHTML = isBelow ? "&le;" : "&ge;";
    byId("gwHeatZThresholdDirectionBtn").setAttribute(
      "aria-label",
      isBelow ? "Show heat cells below cutoff" : "Show heat cells above cutoff"
    );
    byId("gwHeatZThresholdDirectionBtn").title = isBelow
      ? "Show values below cutoff"
      : "Show values above cutoff";
  }
  if (byId("toggleHeatMorphMin"))
    byId("toggleHeatMorphMin").checked = window.__gwState.heatMorphMinEnabled;
  if (byId("gwHeatMorphMinSizeInput"))
    byId("gwHeatMorphMinSizeInput").value = String(window.__gwState.heatMorphMinSize);
  if (byId("toggleDynamicINat")) byId("toggleDynamicINat").checked = s.dynamicINatEnabled ?? false;
  if (byId("toggleShimmer")) byId("toggleShimmer").checked = s.showShimmer ?? false;
  if (byId("toggleFog")) byId("toggleFog").checked = s.showFog ?? false;
  window.__gwState.highContrastLensEnabled = s.highContrastLensEnabled ?? true;
  window.__gwState.hapticsEnabled = s.hapticsEnabled ?? true;
  window.__gwState.metricUnitsEnabled = s.metricUnitsEnabled === true;
  window.__gwState.showGpsCircle = s.showGpsCircle === true;
  window.__gwState.dayNightMode = s.dayNightMode === "night" ? "night" : "day";
  window.GridWildMapMode?.setMode?.(window.__gwState.dayNightMode, { persist: false });
  window.__gwState.showNicheSparkles = s.showNicheSparkles === true;
  if (byId("toggleGodsEye")) byId("toggleGodsEye").checked = s.godsEyeEnabled ?? false;
  if (byId("toggleLockLocation"))
    byId("toggleLockLocation").checked = window.__gwState.lockToLocation;
  if (byId("toggleVerboseConsole"))
    byId("toggleVerboseConsole").checked = s.verboseConsoleEnabled ?? false;
  if (byId("toggleFogSmoothing"))
    byId("toggleFogSmoothing").checked = s.fogSmoothingEnabled ?? false;
  window.__gwState.osmLinesOnTop = s.osmLinesOnTop !== false;
  if (byId("toggleOsmBuildings")) byId("toggleOsmBuildings").checked = s.showOsmBuildings ?? true;
  if (byId("toggleSurveyView")) byId("toggleSurveyView").checked = s.showSurveyView ?? true;
  if (byId("togglePatchView")) byId("togglePatchView").checked = s.showPatchView ?? true;
  if (byId("toggleSmartQuestRoute"))
    byId("toggleSmartQuestRoute").checked = s.smartQuestRouteEnabled ?? true;
  window.__gwState.showSurveyView = s.showSurveyView ?? true;
  window.__gwState.showPatchView = s.showPatchView ?? true;
  window.__gwState.smartQuestRouteEnabled = s.smartQuestRouteEnabled ?? true;
  window.__gwState.verboseConsoleEnabled = s.verboseConsoleEnabled === true;
  window.__gwFilters = window.__gwFilters || {};
  window.__gwFilters.onlyMe = s.onlyMeFilterEnabled === true;
  window.__gwFilters.seasonal = s.seasonalityFilterEnabled === true;
  window.__gwState.onlyMeFilterEnabled = window.__gwFilters.onlyMe;
  window.__gwState.seasonalityFilterEnabled = window.__gwFilters.seasonal;

  const metric = s.heatMetric ?? "count";
  const radio = document.querySelector(`input[name="heatMetric"][value="${metric}"]`);
  if (radio) radio.checked = true;
}

function updateLegendText() {
  const foot = document.getElementById("gwLegendFoot");
  const subtitle = document.querySelector(".gw-legend-subtitle");

  if (!foot || !subtitle) return;

  const lens = window.__gwState?.activeLens || "classic";

  const copy = window.GWLegendCopy?.[lens] || window.GWLegendCopy?.classic;

  if (!copy) return;

  subtitle.hidden = false;
  foot.hidden = false;

  subtitle.textContent = copy.subtitle || "";

  foot.innerHTML = (copy.lines || []).map((line) => `<div>${line}</div>`).join("");
}

function updateLegendTextOLD() {
  const foot = document.getElementById("gwLegendFoot");
  const subtitle = document.querySelector(".gw-legend-subtitle");
  if (!foot || !subtitle) return;

  const useLog = window.__gwState?.logHeat ?? true;
  const showSmallText =
    typeof window.shouldShowSmallText === "function" ? window.shouldShowSmallText() : true;

  subtitle.hidden = !showSmallText;
  foot.hidden = !showSmallText;

  subtitle.textContent = "Hue = observers • vividness = species • opacity = observations";

  foot.textContent = useLog
    ? "More opaque = more observations (log-scaled)"
    : "More opaque = more observations";
}

// programmatically update the map color legend
function paintLegendFromHeatFunction() {
  if (typeof window.metricsToFill !== "function") return;

  if (window.GridWildOsmPriorsLayer?.isOsmPriorLens?.(window.__gwState?.activeLens)) {
    window.GridWildHudLegend?.refresh?.();
    window.GridWildHudCompactLegend?.refresh?.();
    return;
  }

  const dull = document.querySelector(".chip-dull");
  const mid = document.querySelector(".chip-mid");
  const vivid = document.querySelector(".chip-vivid");

  const faint = document.querySelector(".chip-faint");
  const medium = document.querySelector(".chip-medium");
  const opaque = document.querySelector(".chip-opaque");

  const huebar = document.querySelector(".gw-huebar");
  const lens = window.__gwState?.activeLens;
  const scaleLabel = lens === "richness" ? "Biodiversity" : lens === "breadth" ? "Life groups" : "";
  const categorical = window.GridWildLifeLegend?.paint(huebar, {
    lens,
    labels: true
  });
  const hueHeading = huebar?.previousElementSibling;
  if (hueHeading) {
    hueHeading.dataset.defaultLabel ||= hueHeading.textContent;
    hueHeading.textContent = categorical
      ? window.__gwState?.activeLens === "seasonalpulse"
        ? "Peak month"
        : "Life group"
      : scaleLabel || hueHeading.dataset.defaultLabel;
  }

  const lowObsr = window.metricsToFill({ count: 10, species: 8, observers: 1 });
  const midObsr = window.metricsToFill({ count: 10, species: 8, observers: 3 });
  const highObsr = window.metricsToFill({ count: 10, species: 8, observers: 6 });

  if (scaleLabel && huebar && window.GridWildHudLegend) {
    const legend = window.GridWildHudLegend;
    huebar.style.background = legend.gradient(legend.sampleStyles(lens));
  } else if (!categorical && huebar && lowObsr && midObsr && highObsr) {
    huebar.style.background = `linear-gradient(
      to right,
      ${lowObsr.fillColor},
      ${midObsr.fillColor},
      ${highObsr.fillColor}
    )`;
  }

  const dullStyle = window.metricsToFill({ count: 10, species: 2, observers: 3 });
  const midStyle = window.metricsToFill({ count: 10, species: 7, observers: 3 });
  const vividStyle = window.metricsToFill({ count: 10, species: 15, observers: 3 });

  if (dull && dullStyle) dull.style.background = dullStyle.fillColor;
  if (mid && midStyle) mid.style.background = midStyle.fillColor;
  if (vivid && vividStyle) vivid.style.background = vividStyle.fillColor;

  if (faint) {
    const s = window.metricsToFill({ count: 1, species: 8, observers: 3 });
    if (s) {
      faint.style.background = s.fillColor;
      faint.style.opacity = s.fillOpacity;
    }
  }

  if (medium) {
    const s = window.metricsToFill({ count: 8, species: 8, observers: 3 });
    if (s) {
      medium.style.background = s.fillColor;
      medium.style.opacity = s.fillOpacity;
    }
  }

  if (opaque) {
    const s = window.metricsToFill({ count: 30, species: 8, observers: 3 });
    if (s) {
      opaque.style.background = s.fillColor;
      opaque.style.opacity = s.fillOpacity;
    }
  }
}
