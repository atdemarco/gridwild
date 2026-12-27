// -----------------------------------------------------------------------------
// GridWild Field Map / overview inset
// -----------------------------------------------------------------------------

(function () {
  const OVERVIEW_ZOOM_OFFSET = 4;
  const MIN_OVERVIEW_ZOOM = 10;
  const MAX_OVERVIEW_ZOOM = 14;

  let overviewMap = null;
  let baseLayer = null;
  let baseLayerTimer = null;
  let viewportRect = null;
  let hereView = null;
  // Explicit jumps move the 3D browsing area without moving the GPS marker.
  // Ordinary pans still move the cone relative to this fixed area.
  let hereDestination = null;
  let patchLayer = null;
  let userDot = null;
  let userAccuracy = null;
  let draggingOverview = false;
  let mainInMotion = false;
  let expanded = false;
  let lastPatchSignature = "";

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  function injectStyles() {
    if (document.getElementById("gwOverviewMapStyles")) return;

    const style = document.createElement("style");
    style.id = "gwOverviewMapStyles";
    style.textContent = `
      .gw-overview-shell {
        position: absolute;
        right: 12px;
        bottom: calc(max(10px, env(safe-area-inset-bottom)) + 76px + 16px);
        width: 168px;
        height: 128px;
        z-index: 1320;
        border-radius: 18px;
        overflow: hidden;
        border: 2px solid rgba(215,183,116,0.62);
        background: rgba(20,17,15,0.96);
        box-shadow:
          0 14px 36px rgba(0,0,0,0.42),
          inset 0 1px 0 rgba(255,255,255,0.05);
      }

      .gw-overview-shell .leaflet-container,
      .gw-overview-shell .leaflet-map-pane,
      .gw-overview-shell .leaflet-pane {
        max-width: 100%;
        max-height: 100%;
      }

      .gw-overview-shell.is-expanded {
        position: fixed;
        left: 50%;
        top: 50%;
        right: auto;
        bottom: auto;
        width: min(820px, calc(100vw - 32px));
        height: min(640px, calc(100vh - 40px));
        z-index: 100020;
        transform: translate(-50%, -50%);
        border-radius: 20px;
        border: 2px solid rgba(215,183,116,0.82);
        background: rgba(20,17,15,0.98);
        box-shadow:
          0 28px 78px rgba(0,0,0,0.58),
          0 0 0 1px rgba(255,255,255,0.08) inset,
          0 0 34px rgba(215,183,116,0.18);
      }

      .gw-overview-title {
        position: absolute;
        left: 8px;
        top: 7px;
        z-index: 2;
        padding: 3px 7px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 950;
        letter-spacing: 0.07em;
        color: #f0d18a;
        background: rgba(20,17,15,0.78);
        border: 1px solid rgba(215,183,116,0.22);
        pointer-events: none;
        text-transform: uppercase;
      }

      .gw-overview-shell.is-expanded .gw-overview-title {
        left: 14px;
        top: 14px;
        font-size: 11px;
      }

      .gw-overview-minimize {
        display: none;
        position: absolute;
        right: 14px;
        top: 14px;
        z-index: 3;
        width: 34px;
        height: 34px;
        border-radius: 999px;
        border: 1px solid rgba(215,183,116,0.5);
        background: rgba(20,17,15,0.82);
        color: #f0d18a;
        font-size: 22px;
        line-height: 1;
        font-weight: 950;
        cursor: pointer;
        box-shadow: 0 8px 22px rgba(0,0,0,0.34);
      }

      .gw-overview-shell.is-expanded .gw-overview-minimize {
        display: grid;
        place-items: center;
      }

      #gwOverviewMap {
        position: absolute;
        inset: 0;
        display: block;
        width: 100%;
        height: 100%;
        background: #1c211d;
        overflow: hidden;
        border-radius: inherit;
        contain: layout paint;
        touch-action: none;
      }

      #gwOverviewMap .leaflet-control-container {
        display: none;
      }

      #gwOverviewMap .leaflet-map-pane,
      #gwOverviewMap .leaflet-tile-pane,
      #gwOverviewMap .leaflet-overlay-pane,
      #gwOverviewMap .leaflet-marker-pane {
        will-change: transform;
      }

      .gw-overview-viewport {
        position: absolute;
        z-index: 1;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        max-width: calc(100% + 8px);
        max-height: calc(100% + 8px);
        pointer-events: none;
        outline: 3px solid #3388ff;
        outline-offset: -1px;
        background: rgba(255,224,130,0.02);
        opacity: 0.95;
      }

      .gw-overview-patch {
        cursor: zoom-in;
        filter: drop-shadow(0 0 3px rgba(255,216,90,0.36));
      }

      .gw-overview-camera {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        z-index: 1;
        pointer-events: none;
      }
      .gw-overview-shell.has-camera:not(.is-expanded) .gw-overview-title {
        display: none;
      }
      .gw-overview-shell.has-camera #gwOverviewMap {
        cursor: grab;
        touch-action: none;
      }
      .gw-painting-3d .gw-overview-shell.has-camera #gwOverviewMap {
        cursor: default;
      }

      .gw-overview-patch-inat {
        filter: drop-shadow(0 0 3px rgba(125,223,255,0.38));
      }

      .gw-overview-patch-home {
        filter:
          drop-shadow(0 0 4px rgba(0,0,0,0.75))
          drop-shadow(0 0 6px rgba(255,255,255,0.26));
      }

      .gw-overview-user-dot {
        width: 12px;
        height: 12px;
        border-radius: 999px;
        background: #d8fff2;
        border: 2px solid #0b7a5d;
        box-shadow:
          0 0 0 2px rgba(216,255,242,0.34),
          0 0 12px rgba(216,255,242,0.65);
      }

      @media (max-width: 700px), (pointer: coarse) {
        .gw-overview-shell:not(.is-expanded) {
          box-sizing: border-box;
          width: var(--gw-inset-width);
          height: var(--gw-inset-height);
          border-radius: 13px;
          right: var(--gw-inset-right);
          bottom: var(--gw-inset-bottom);
        }

        .gw-overview-shell:not(.is-expanded) .gw-overview-title {
          left: 4px;
          top: 4px;
          padding: 1px 5px;
          font-size: 9px;
        }

        .gw-sheet.is-open ~ .gw-overview-shell {
          display: none;
        }

        .gw-sheet.is-open ~ .gw-overview-shell.is-expanded {
          display: block;
        }

        .gw-overview-shell.is-expanded {
          width: calc(100vw - 20px);
          height: min(76dvh, calc(100dvh - 96px));
          border-radius: 18px;
        }
      }
    `;

    document.head.appendChild(style);
  }

  function makeShell() {
    if (document.getElementById("gwOverviewShell")) return;

    const shell = document.createElement("div");
    shell.id = "gwOverviewShell";
    shell.className = "gw-overview-shell";
    shell.innerHTML = `
      <div class="gw-overview-title">Field Map</div>
      <button class="gw-overview-minimize" type="button" aria-label="Close expanded field map" title="Close">&times;</button>
      <div id="gwOverviewMap" aria-label="Field Map"></div>
    `;

    document.body.appendChild(shell);
    shell.addEventListener("click", (event) => {
      if (event.target.closest?.(".gw-overview-minimize")) {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
      }
    });
  }

  function handleOutsidePointerDown(event) {
    if (!expanded) return;
    const shell = document.getElementById("gwOverviewShell");
    if (!shell || shell.contains(event.target)) return;
    setExpanded(false);
  }

  function init() {
    if (!window.L || !window.map) return;
    if (overviewMap) return;

    injectStyles();
    makeShell();

    overviewMap = L.map("gwOverviewMap", {
      zoomControl: false,
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      tap: false,
      touchZoom: false,
      inertia: false,
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false
    });

    overviewMap.setView(map.getCenter(), getOverviewZoom(), { animate: false });
    refreshBaseLayer();

    patchLayer = L.layerGroup().addTo(overviewMap);

    // The maps share a center. Keep the viewport outside Leaflet's moving
    // SVG so long drags cannot clip its edges before the next moveend.
    viewportRect = L.DomUtil.create(
      "div",
      "gw-overview-viewport",
      document.getElementById("gwOverviewShell")
    );
    sizeViewportRect();

    // Leaflet suppresses clicks after a drag, unlike a click listener on the shell.
    overviewMap.on("click", () => {
      if (!expanded) setExpanded(true);
    });
    overviewMap.on("dragstart", beginOverviewDrag);
    overviewMap.on("drag", followOverviewDrag);
    overviewMap.on("dragend", endOverviewDrag);
    map.on("movestart", () => {
      mainInMotion = true;
    });
    map.on("moveend", () => {
      mainInMotion = false;
    });
    map.on("move zoom resize moveend zoomend", scheduleSync);
    overviewMap.on("moveend zoomend resize", scheduleBaseLayerRefresh);
    window.addEventListener("gridwild:basemapstatuschange", scheduleBaseLayerRefresh);
    window.addEventListener("gridwild:basemapchange", scheduleBaseLayerRefresh);
    window.addEventListener("gwPatchesChanged", () => renderPatchLayer(true));
    document.addEventListener("pointerdown", handleOutsidePointerDown, { capture: true });

    setTimeout(syncFromMainMap, 100);
  }

  function refreshBaseLayer() {
    if (!overviewMap) return;
    const nextLayer =
      window.createGridWildDefaultBaseLayer?.({
        targetMap: overviewMap,
        reportStatus: false,
        flavor: "light",
        keepBuffer: 8,
        updateWhenIdle: false,
        updateWhenZooming: false
      }) || L.layerGroup();
    if (
      baseLayer &&
      baseLayer.gridWildBasemapSource === nextLayer.gridWildBasemapSource &&
      baseLayer.gridWildBasemapUrl === nextLayer.gridWildBasemapUrl
    ) {
      return;
    }
    if (baseLayer) overviewMap.removeLayer(baseLayer);
    baseLayer = nextLayer;
    baseLayer.addTo(overviewMap);
  }

  function scheduleBaseLayerRefresh() {
    window.clearTimeout(baseLayerTimer);
    baseLayerTimer = window.setTimeout(refreshBaseLayer, 80);
  }

  function setExpanded(show) {
    expanded = show === true;
    document.getElementById("gwOverviewShell")?.classList.toggle("is-expanded", expanded);
    window.setTimeout(() => {
      overviewMap?.invalidateSize?.({ animate: false, pan: true });
      syncFromMainMap();
    }, 0);
  }

  function getOverviewZoom() {
    const mainZoom = Number(map.getZoom());
    if (!Number.isFinite(mainZoom)) return MAX_OVERVIEW_ZOOM;
    return clamp(mainZoom - OVERVIEW_ZOOM_OFFSET, MIN_OVERVIEW_ZOOM, MAX_OVERVIEW_ZOOM);
  }

  // Reuse the inset, basemap cache and drag lifecycle. Orbit and pitch changes
  // update the SVG alone and never ask Leaflet to redraw the basemap.
  function focusDestination(latlng) {
    // Restoring a Vista can precede the first immersive frame.
    if (!hereView && !window.GridWildHerePanel?.isImmersed?.()) return;
    hereDestination = L.latLng(latlng);
    // Move the inset and resolve its own regional tiles before the next
    // 3D frame. A jump can cross archives even at the same zoom.
    syncFromMainMap();
    if (overviewMap) {
      window.clearTimeout(baseLayerTimer);
      refreshBaseLayer();
    }
  }

  function showHereView(scene) {
    if (!overviewMap || !window.GridWildHereFieldMap) return;
    if (!hereView) {
      if (!hereDestination && !window.__gwState?.lockToLocation && (!userDot ||
          !overviewMap.getBounds().contains(userDot.getLatLng()))) {
        hereDestination = map.getCenter();
      }
      overviewMap.dragging.disable();
      viewportRect.hidden = true;
      hereView = window.GridWildHereFieldMap.create(overviewMap, {
        explorer: () => userDot?.getLatLng(),
        begin(yaw) {
          window.GridWildHerePanel?.beginFieldMapPan(yaw);
          beginOverviewDrag();
        },
        move: moveMainCenter,
        end: endOverviewDrag
      });
      syncFromMainMap();
    }
    hereView.update(scene);
  }

  function hideHereView() {
    if (!hereView) return;
    hereView.stop();
    hereView = null;
    hereDestination = null;
    viewportRect.hidden = false;
    overviewMap.dragging.enable();
    syncFromMainMap();
  }

  function sizeViewportRect() {
    const scale = overviewMap.getZoomScale(overviewMap.getZoom(), map.getZoom());
    const size = map.getSize();
    viewportRect.style.width = `${size.x * scale}px`;
    viewportRect.style.height = `${size.y * scale}px`;
  }

  // Match Leaflet's drag translation at the destination map's own zoom. Keep
  // fractional pixels here: one inset pixel can span many main-map pixels.
  function centerMapPane(target, center) {
    const layerPoint = target.project(center).subtract(target.getPixelOrigin());
    const position = target.getSize().divideBy(2).subtract(layerPoint);
    L.DomUtil.setPosition(target.getPane("mapPane"), position);
  }

  function beginOverviewDrag() {
    draggingOverview = true;
    window.disableLocationLock?.();
    if (mainInMotion) map.stop();
    map.fire("movestart");
  }

  function followOverviewDrag() {
    if (!draggingOverview) return;
    moveMainCenter(overviewMap.getCenter());
  }

  function moveMainCenter(center) {
    // panTo/setView would fire moveend and reload the HUD for every pointer move.
    centerMapPane(map, center);
    map.fire("move");
  }

  function endOverviewDrag() {
    if (!draggingOverview) return;
    draggingOverview = false;
    map.fire("moveend");
    if (hereView) scheduleSync();
  }

  function syncFromMainMap() {
    if (!overviewMap || draggingOverview) return;

    if (window.__gwState?.lockToLocation) hereDestination = null;
    const center = hereView ? (hereDestination || userDot?.getLatLng() || map.getCenter()) : map.getCenter();
    const zoom = getOverviewZoom();
    if (!hereView || overviewMap.getZoom() !== Math.round(zoom) || !overviewMap.getCenter().equals(center))
      overviewMap.setView(center, zoom, { animate: false });
    centerMapPane(overviewMap, center);
    if (hereView) hereView.draw();
    else sizeViewportRect();
    renderPatchLayer();
  }

  function isINatPatch(patch) {
    return (
      patch?.source === "inat_project" ||
      patch?.metadata?.imported_from === "inat_project" ||
      /iNaturalist/i.test(String(patch?.source_label || ""))
    );
  }

  function patchTheme(patch) {
    return isINatPatch(patch)
      ? {
          lineColor: "#7ddfff",
          fillColor: "#7ddfff",
          glowClass: "gw-overview-patch-inat"
        }
      : {
          lineColor: "#ffd85a",
          fillColor: "#ffd85a",
          glowClass: "gw-overview-patch-gold"
        };
  }

  function normalizedRing(ring = []) {
    return (Array.isArray(ring) ? ring : [])
      .map((point) => ({
        lat: Number(point?.lat),
        lng: Number(point?.lng)
      }))
      .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
  }

  function patchRings(patch) {
    const rings = Array.isArray(patch?.geometry?.rings) ? patch.geometry.rings : [];
    if (rings.length) return rings.map(normalizedRing).filter((ring) => ring.length >= 3);

    const boundary = normalizedRing(patch?.boundary || patch?.survey_geometry?.boundary || []);
    return boundary.length >= 3 ? [boundary] : [];
  }

  function patchSignature(patches = []) {
    return patches
      .map(
        (patch) =>
          `${patch?.id || ""}:${patch?.is_home_patch ? "home" : ""}:${patch?.updated_at || patch?.saved_at || ""}`
      )
      .sort()
      .join("|");
  }

  function focusPatchFromOverview(patchId) {
    setExpanded(false);
    window.GridWildPatches?.focusPatch?.(patchId, { select: true });
  }

  function renderPatchLayer(force = false) {
    if (!patchLayer || !window.GridWildPatches?.getPatches) return;

    const patches = window.GridWildPatches.getPatches() || [];
    const signature = patchSignature(patches);
    if (!force && signature === lastPatchSignature) return;
    lastPatchSignature = signature;
    patchLayer.clearLayers();

    patches.forEach((patch) => {
      if (!patch?.id) return;
      const theme = patchTheme(patch);
      const home = patch.is_home_patch === true;
      const style = {
        color: home ? "#050505" : theme.lineColor,
        weight: home ? 4 : 2.8,
        opacity: home ? 1 : 0.94,
        fillColor: theme.fillColor,
        fillOpacity: home ? 0.2 : 0.13,
        dashArray: home ? "" : "6 5",
        className: `gw-overview-patch ${theme.glowClass}${home ? " gw-overview-patch-home" : ""}`
      };

      patchRings(patch).forEach((ring) => {
        const polygon = L.polygon(
          ring.map((point) => [point.lat, point.lng]),
          {
            ...style,
            interactive: true,
            bubblingMouseEvents: false
          }
        ).addTo(patchLayer);

        polygon.on("click", (event) => {
          if (event?.originalEvent && window.L?.DomEvent?.stop) {
            L.DomEvent.stop(event.originalEvent);
          }
          if (!expanded) {
            setExpanded(true);
            return;
          }
          focusPatchFromOverview(patch.id);
        });
      });
    });
  }

  let raf = null;
  function scheduleSync() {
    if (draggingOverview || raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      syncFromMainMap();
    });
  }

  function updateUserLocation(lat, lng, accuracyMeters) {
    if (!overviewMap) return;

    const latlng = [lat, lng];
    if (hereView) scheduleSync();

    if (!userDot) {
      const icon = L.divIcon({
        className: "",
        html: `<div class="gw-overview-user-dot"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8]
      });

      userDot = L.marker(latlng, {
        icon,
        interactive: false
      }).addTo(overviewMap);
    } else {
      userDot.setLatLng(latlng);
    }

    if (!userAccuracy) {
      userAccuracy = L.circle(latlng, {
        radius: Math.max(Number(accuracyMeters) || 0, 5),
        stroke: true,
        weight: 1,
        opacity: 0.55,
        fill: true,
        fillOpacity: 0.08,
        interactive: false
      }).addTo(overviewMap);
    } else {
      userAccuracy.setLatLng(latlng);
      userAccuracy.setRadius(Math.max(Number(accuracyMeters) || 0, 5));
    }
  }

  window.GridWildOverviewMap = {
    init,
    focusDestination,
    showHereView,
    hideHereView,
    syncFromMainMap,
    updateUserLocation
  };

  document.addEventListener("DOMContentLoaded", init);
})();
