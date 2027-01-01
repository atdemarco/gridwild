(function () {
  const api = window.GridWildPatches?.locationPatches;
  const locations = window.GridWildPatchLocation;
  if (!api || !locations || !window.GridWildGeofence) return;
  const membership = locations.create(api, window.GridWildGeofence.create());
  const setting = "gw_patch_banner_v1";
  let enabled = true;
  try {
    enabled = localStorage.getItem(setting) !== "0";
  } catch {
    /* Storage may be disabled. */
  }

  let point, selected, lastFixAt, personalRequest = 0;
  let dwellTimer,
    introTimer,
    mapTimer,
    statsTimer,
    communityRequest = 0;
  let expanded = false;
  const root = document.createElement("aside");
  root.id = "gwPatchBanner";
  root.hidden = true;
  root.setAttribute("aria-label", "Patches at your location");
  root.innerHTML = `
    <button type="button" class="gw-pb-toggle" aria-expanded="false" aria-controls="gwPatchBannerPanel">
      <svg class="gw-pb-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 18C1 5 15 7 21 3c0 12-4 18-13 16M3 22c3-6 9-9 13-13M10 15l1-5M10 15l5 1"/>
      </svg>
      <span class="gw-pb-title">
        <span class="gw-pb-kicker">Entering</span>
        <strong class="gw-pb-name" aria-live="polite"></strong>
        <span class="gw-pb-rail" aria-hidden="true"><span></span></span>
        <span class="gw-pb-count"></span>
      </span>
      <strong class="gw-pb-percent"></strong>
      <span class="gw-pb-more"></span>
      <svg class="gw-pb-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
    </button>
    <div id="gwPatchBannerPanel" hidden>
      <div class="gw-pb-source"></div>
      <div class="gw-pb-stats">
        <span>Your coverage <strong class="gw-pb-mine"></strong></span>
        <span>Community <strong class="gw-pb-community"></strong></span>
      </div>
      <p class="gw-pb-note"></p>
      <div class="gw-pb-actions">
        <button type="button" data-action="raise">Raise</button>
        <button type="button" data-action="details">Details</button>
      </div>
      <div class="gw-pb-switcher">
        <div class="gw-pb-heading">Patches here</div>
        <div class="gw-pb-options"></div>
      </div>
    </div>`;
  document.body.append(root);
  const find = (name) => root.querySelector(".gw-pb-" + name);
  const toggle = find("toggle");
  const panel = root.querySelector("#gwPatchBannerPanel");
  const { percent } = window.GridWildAtlasCoverage;
  const source = (patch) =>
    patch.source_label ||
    (patch.source === "inat_project"
      ? "iNaturalist project"
      : patch.source === "osm"
        ? "OpenStreetMap"
        : "GridWild patch");

  // Watch the actual HUD dimensions. The quest chip and party HUD mount on demand.
  const topItems =
    ".gw-topbar-left, .gw-topbar-right, #gwConnectionButton, .gw-active-quest-chip, #gwHereCards, .gw-player-inbox-pill";
  const bottomItems = "#gwActivePartyHud, .gw-bottomnav, #btnCamera";
  function position() {
    if (root.hidden) return;
    const center = window.innerWidth / 2;
    const half = Math.min(center - 12, 168);
    let top = 12,
      bottom = window.innerHeight;
    for (const el of document.querySelectorAll(topItems + ", " + bottomItems)) {
      const r = el.getBoundingClientRect();
      if (!r.height || r.right < center - half || r.left > center + half) continue;
      const aboveInset =
        el.id === "gwConnectionButton" && window.getComputedStyle(el).position === "fixed";
      if (aboveInset || el.matches(bottomItems)) bottom = Math.min(bottom, r.top);
      else top = Math.max(top, r.bottom + 8);
    }
    root.style.top = top + "px";
    root.style.maxHeight = Math.max(44, bottom - top - 10) + "px";
  }
  const resize = new ResizeObserver(position);
  function watchLayout() {
    resize.disconnect();
    for (const el of document.querySelectorAll(topItems + ", " + bottomItems)) resize.observe(el);
    position();
  }
  const mounts = new MutationObserver(watchLayout);
  window.addEventListener("resize", position);

  async function updatePersonal() {
    if (!selected) return;
    const request = ++personalRequest;
    const result = await window.GridWildAtlasCoverage.patch(selected);
    if (!result || request !== personalRequest || !selected) return;
    const { data, count, note } = result;
    find("percent").textContent = percent(data);
    find("mine").textContent = percent(data);
    find("count").textContent = count ? "You · " + count : "";
    find("rail").hidden = !data;
    root.style.setProperty("--pb-progress", (data?.percent || 0) * 100 + "%");
    root.style.setProperty("--pb-color", data ? api.completenessColor(data.percent) : "#c7bdab");
    find("note").textContent = note;
  }

  function clearPersonal() {
    personalRequest++;
    clearTimeout(statsTimer);
    find("percent").textContent = find("mine").textContent = "…";
    find("count").textContent = find("note").textContent = "";
    find("rail").hidden = true;
  }

  async function updateCommunity() {
    const request = ++communityRequest;
    if (!expanded || !selected) return;
    find("community").textContent = "Loading…";
    const value = await api.communityCoverage(selected).catch(() => null);
    if (request === communityRequest)
      find("community").textContent = value?.total ? percent(value) : "Unavailable";
  }

  function setExpanded(open) {
    clearTimeout(introTimer);
    expanded = open;
    root.classList.remove("is-entering");
    root.classList.toggle("is-open", open);
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    root.scrollTop = 0;
    updateCommunity();
  }

  function display(patch, announce) {
    const changed = selected?.geometry !== patch.geometry || selected?.id !== patch.id;
    selected = patch;
    if (root.hidden) {
      root.hidden = false;
      mounts.observe(document.body, { childList: true });
      watchLayout();
    }
    find("name").textContent = api.patchTitle(patch);
    find("source").textContent = source(patch);
    if (changed) {
      clearTimeout(introTimer);
      root.classList.remove("is-entering");
      clearPersonal();
      updatePersonal();
      updateCommunity();
    }
    if (announce && !expanded) {
      clearTimeout(introTimer);
      root.classList.add("is-entering");
      introTimer = setTimeout(() => root.classList.remove("is-entering"), 3000);
    }
  }

  function switcher(choices) {
    const more = find("more");
    more.hidden = find("switcher").hidden = choices.length < 2;
    more.textContent = choices.length > 1 ? "+" + (choices.length - 1) : "";
    const list = find("options");
    list.replaceChildren();
    for (const row of choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.classList.toggle("is-child", !!row.is_child_patch);
      button.textContent = api.patchTitle(row);
      const subtitle = document.createElement("small");
      subtitle.textContent = source(row);
      button.append(subtitle);
      button.setAttribute("aria-pressed", String(selected === row));
      button.addEventListener("click", () => {
        membership.select(row);
        for (const item of list.children)
          item.setAttribute("aria-pressed", String(item === button));
        display(row, false);
        root.scrollTop = 0;
      });
      list.append(button);
    }
  }

  function hide() {
    selected = null;
    clearPersonal();
    root.hidden = true;
    setExpanded(false);
    mounts.disconnect();
    resize.disconnect();
    find("options").replaceChildren();
  }

  function reset() {
    clearTimeout(dwellTimer);
    clearTimeout(mapTimer);
    clearTimeout(statsTimer);
    point = null;
    membership.reset();
    hide();
  }

  let localDirty = false;
  function check() {
    clearTimeout(dwellTimer);
    if (!enabled || !point || document.hidden) return;
    clearTimeout(mapTimer);
    const result = membership.update(point, Date.now(), localDirty);
    localDirty = false;
    if (Number.isFinite(result.nextCheckMs)) dwellTimer = setTimeout(check, result.nextCheckMs);
    if (!result.changed) return;
    if (!result.selected) return hide();
    display(result.selected, result.entering);
    switcher(result.choices);
  }

  function fix(data, time = Date.now()) {
    if (!enabled || !data || document.hidden || !Number.isFinite(time)) return;
    const lat = data.latitude ?? data.lat;
    const lng = data.longitude ?? data.lng;
    const accuracy = data.accuracy ?? data.accuracyMeters;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
      return;
    lastFixAt = time;
    point = { lat, lng, accuracy };
    check();
  }

  function resume() {
    const gps = window.__gwLastUserLocation;
    if (gps && Date.now() - Date.parse(gps.updatedAt) <= 60000) fix(gps, Date.parse(gps.updatedAt));
    else if (point && Date.now() - lastFixAt > 60000) reset();
  }

  function refreshStats(event) {
    if (!selected) return;
    // Preserve the current rail during a same-player refresh.
    if (event.detail?.reset) clearPersonal();
    clearTimeout(statsTimer);
    statsTimer = setTimeout(updatePersonal, 100);
  }

  function refreshBoundaries(event) {
    if (event.type !== "gwPatchPreviewsChanged") localDirty = true;
    if (!point || !enabled || document.hidden) return;
    clearTimeout(mapTimer);
    mapTimer = setTimeout(check, 220);
  }

  toggle.addEventListener("click", () => setExpanded(!expanded));
  panel.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const patch = selected;
      setExpanded(false);
      if (patch && button.dataset.action === "raise" &&
          window.GridWildHerePanel?.raiseLocationPatch?.(patch)) return;
      if (patch) api[button.dataset.action](patch);
    });
  });
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (expanded && !root.contains(event.target)) setExpanded(false);
    },
    { passive: true }
  );
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && expanded) {
      setExpanded(false);
      toggle.focus();
    }
  });
  window.addEventListener("gwUserLocationUpdated", (event) => fix(event.detail));
  for (const name of ["gwOsmFeaturesUpdated", "gwPatchesChanged", "gwPatchPreviewsChanged"])
    window.addEventListener(name, refreshBoundaries);
  window.addEventListener("gwAtlasCoverageChanged", refreshStats);
  window.addEventListener("gwAccountChanged", () => {
    reset();
    resume();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(dwellTimer);
    else resume();
  });
  window.GridWildPatchBanner = {
    isEnabled: () => enabled,
    setEnabled(value) {
      enabled = !!value;
      try {
        localStorage.setItem(setting, enabled ? "1" : "0");
      } catch {
        /* Keep this session's preference. */
      }
      if (enabled) resume();
      else reset();
    }
  };
  resume();
})();
