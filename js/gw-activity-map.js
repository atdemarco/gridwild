// A temporary Me heat filter. Never save a date, an hour or a personal
// observation to a Vista, to the community grid or to the GPS history.
(function () {
  let preview;
  function apply(filters, period) {
    Object.assign(window.__gwFilters, filters);
    const { onlyMe, showHeat, seasonal, iconicTaxa } = filters;
    Object.assign(window.__gwState, {
      onlyMeFilterEnabled: onlyMe,
      seasonalityFilterEnabled: seasonal
    });
    for (const el of document.querySelectorAll("input[data-iconic]"))
      el.checked = iconicTaxa.includes(el.dataset.iconic);
    for (const el of document.querySelectorAll("#toggleHeat, #toggleHeat_clone"))
      el.checked = showHeat;
    window.GridWildMeOverlayFilter.setActivity(period);
    window.GridWildCoarseHeatTileCache?.invalidate?.();
    window.applyGridWildHeatVisibility?.(showHeat, { loadHeatAssets: !onlyMe });
    window.dispatchEvent(new CustomEvent("gridwild:filterschange", { detail: filters }));
    window.updateGrid?.();
  }

  function settings() {
    const f = window.__gwFilters;
    return {
      onlyMe: !!f.onlyMe,
      showHeat: f.showHeat !== false,
      seasonal: !!f.seasonal,
      iconicTaxa: [...(f.iconicTaxa || [])]
    };
  }

  function clear(restore = true) {
    if (!preview) return;
    const { chip, original } = preview;
    preview = null;
    chip.remove();
    if (restore) apply(original, null);
    else window.GridWildMeOverlayFilter.setActivity(null);
  }

  function show(period, title, bounds) {
    const map = window.map;
    if (!map || !bounds || !window.jumpToGridWildGps) return false;
    const { west, south, east, north, x, y } = bounds;
    const { cellBounds } = window.GridWildGrid;
    const extent = window.L.latLngBounds(cellBounds(west, south).sw, cellBounds(east, north).ne);
    const zoom = Math.min(19, map.getBoundsZoom(extent, false, [92, 210]));
    const fits = !window.GridWildHerePanel?.isImmersed() && zoom > map.getMinZoom();
    // A 3D view or a very dispersed period should start somewhere with actual heat.
    const latest = cellBounds(x, y);
    const target = fits
      ? extent.getCenter()
      : window.L.latLngBounds(latest.sw, latest.ne).getCenter();
    const chip = document.createElement("div");
    chip.className = "gw-activity-chip";
    chip.innerHTML =
      '<button type="button" title="Return to Activity"></button><button type="button" aria-label="Clear Activity and restore layers">×</button>';
    chip.firstChild.textContent = "Me · " + title;
    chip.firstChild.onclick = () => window.GridWildObservationActivity.open();
    chip.lastChild.onclick = () => clear();
    const original = preview?.original || settings();
    preview?.chip.remove();
    const { player_id, inat_id, username } = window.GridWildRecentINat.getCache();
    preview = { original, chip, period: { ...period }, player_id, inat_id, username };
    document.body.append(chip);
    window.GridWildSheets?.closeAll?.();
    apply({ onlyMe: true, showHeat: true, seasonal: false, iconicTaxa: [] }, period);
    window.pauseGridWildFollow?.();
    window.jumpToGridWildGps(target.lat, target.lng, { zoom: fits ? zoom : 18, animate: false });
    return true;
  }

  window.addEventListener("gridwild:filterschange", () => {
    if (preview && !window.__gwFilters?.onlyMe) clear(false);
  });
  function checkOwner() {
    if (!preview) return;
    const cache = window.GridWildRecentINat.getCache();
    if (["player_id", "inat_id", "username"].some((k) => cache[k] !== preview[k])) clear();
  }
  for (const event of ["gwAccountChanged", "gwINatDisconnected"])
    window.addEventListener(event, () => clear());
  for (const event of ["gwINatAuthChanged", "gwRecentINatUpdated"])
    window.addEventListener(event, checkOwner);
  window.GridWildActivityMap = {
    show,
    clear,
    period: () => preview?.period,
    preferences: () => preview?.original
  };
})();
