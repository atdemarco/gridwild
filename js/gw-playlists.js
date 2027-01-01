// js/gw-playlists.js
// -----------------------------------------------------------------------------
// GridWild Wildlists / Playlists
// Shareable galleries built from iNaturalist observations.
// -----------------------------------------------------------------------------

(function () {
  const STORAGE_KEY = "gw_playlists_v1";

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function uid(prefix = "wildlist") {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function ensureStyles() {
    if (document.getElementById("gwPlaylistStyles")) return;

    const style = document.createElement("style");
    style.id = "gwPlaylistStyles";
    style.textContent = `
    .gw-playlist-backdrop {
      position: fixed;
      inset: 0;
      z-index: 99998;
      background: rgba(8,12,10,0.72);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
      box-sizing: border-box;
    }

    .gw-playlist-modal {
      width: min(760px, 96vw);
      max-height: 92vh;
      overflow: auto;
      border-radius: 24px;
      background: linear-gradient(180deg, rgba(47,40,33,0.99), rgba(20,17,15,0.99));
      color: #efe6d3;
      border: 2px solid rgba(215,183,116,0.58);
      box-shadow: 0 24px 80px rgba(0,0,0,0.55);
      padding: 14px;
      box-sizing: border-box;
    }

    .gw-playlist-modal .gw-muted {
      color: rgba(239,230,211,0.68);
    }

    .gw-playlist-empty-dialog {
      width: min(420px, 94vw);
      overflow: auto;
    }

    .gw-wildlist-choices {
      max-height: 32dvh;
      overflow: auto;
      text-align: left;
      margin-top: 10px;
    }

    .gw-wildlist-choices > * {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 0;
      border-bottom: 1px solid #ffffff26;
      overflow-wrap: anywhere;
    }

    .gw-wildlist-choices input {
      width: 20px;
      height: 20px;
      flex: none;
      accent-color: #f0d18a;
    }

    .gw-wildlist-choices span {
      flex: 1;
      min-width: 0;
    }

    .gw-playlist-empty-mark {
      width: 54px;
      height: 54px;
      border-radius: 18px;
      display: grid;
      place-items: center;
      margin-bottom: 12px;
      color: #f0d18a;
      font-size: 27px;
      font-weight: 950;
      background:
        radial-gradient(circle at 28% 22%, rgba(240,209,138,0.35), transparent 32px),
        linear-gradient(135deg, rgba(79,116,67,0.78), rgba(37,55,35,0.96));
      border: 1px solid rgba(240,209,138,0.42);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.14), 0 12px 34px rgba(0,0,0,0.28);
    }

    .gw-playlist-empty-title {
      font-size: 22px;
      font-weight: 950;
      color: #f0d18a;
      line-height: 1.1;
    }

    .gw-playlist-empty-copy {
      margin-top: 8px;
      color: rgba(239,230,211,0.78);
      font-size: 13px;
      line-height: 1.45;
    }

    .gw-playlist-dialog-actions {
      display: flex;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 18px;
    }

    .gw-playlist-dialog-status {
      min-height: 16px;
      margin-top: 10px;
      color: rgba(239,230,211,0.70);
      font-size: 12px;
      line-height: 1.35;
    }

    .gw-playlist-recipe-status {
      margin-top: 12px;
      padding: 10px 12px;
      border-radius: 14px;
      border: 1px solid rgba(215,183,116,0.22);
      background: rgba(0,0,0,0.18);
      color: rgba(239,230,211,0.78);
      font-size: 12px;
      line-height: 1.4;
    }

    .gw-playlist-primary-btn {
      border-color: rgba(240,209,138,0.42);
      background: linear-gradient(180deg, #f0d18a, #b8893e);
      color: #201510;
      box-shadow: 0 8px 22px rgba(0,0,0,0.20);
    }

    .gw-wildlist-library-modal {
      width: min(760px, 96vw);
    }

    .gw-wildlist-library-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 12px;
    }

    .gw-wildlist-library-title {
      color: #f0d18a;
      font-size: 22px;
      font-weight: 950;
      line-height: 1.1;
    }

    .gw-wildlist-library-sub {
      margin-top: 4px;
      color: rgba(239,230,211,0.68);
      font-size: 12px;
      line-height: 1.35;
    }

    .gw-wildlist-library-list {
      display: grid;
      gap: 10px;
    }

    .gw-wildlist-library-item {
      border: 1px solid rgba(215,183,116,0.20);
      border-radius: 16px;
      background:
        linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.035)),
        radial-gradient(circle at 12% 0%, rgba(119,161,87,0.16), transparent 38%);
      padding: 10px;
    }

    .gw-wildlist-library-top {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 10px;
      align-items: start;
    }

    .gw-wildlist-library-name {
      color: #f4e8cf;
      font-size: 14px;
      font-weight: 950;
      line-height: 1.2;
      overflow-wrap: anywhere;
    }

    .gw-wildlist-library-meta {
      margin-top: 3px;
      color: rgba(239,230,211,0.62);
      font-size: 11px;
      line-height: 1.3;
    }

    .gw-wildlist-library-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 6px;
    }

    .gw-wildlist-library-actions .gw-mini-btn {
      padding: 7px 9px;
      font-size: 11px;
      white-space: nowrap;
    }

    .gw-wildlist-picker {
      width: min(420px, 94vw);
      max-height: 90dvh;
      padding: 0;
      overscroll-behavior: contain;
    }

    .gw-wildlist-picker::backdrop {
      background: rgba(8,12,10,0.76);
    }

    .gw-wildlist-picker form {
      display: flex;
      flex-direction: column;
      max-height: calc(90dvh - 4px);
      box-sizing: border-box;
      padding: 16px;
    }

    .gw-wildlist-picker .gw-wildlist-library-sub {
      overflow-wrap: anywhere;
      margin-bottom: 14px;
    }

    .gw-wildlist-options {
      display: grid;
      gap: 8px;
      max-height: 48dvh;
      min-height: 64px;
      overflow-y: auto;
      overscroll-behavior: contain;
    }

    .gw-wildlist-picker :focus-visible {
      outline: 2px solid #f0d18a;
      outline-offset: -2px;
      border-radius: 12px;
    }

    .gw-wildlist-options button {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 10px;
      text-align: left;
      color: #f0d18a;
      cursor: pointer;
      font: inherit;
    }

    .gw-wildlist-options button:is(:hover, :focus-visible):enabled {
      border-color: #f0d18a;
    }

    .gw-wildlist-options button:disabled {
      cursor: default;
      font-size: 12px;
      color: #a6d69c;
    }

    .gw-wildlist-picker .gw-mini-btn,
    .gw-wildlist-picker .gw-custom-wildlist-field input {
      min-height: 44px;
    }

    .gw-wildlist-picker .gw-custom-wildlist-field input {
      font-size: 16px;
    }

    .gw-wildlist-picker .gw-playlist-dialog-status:empty {
      display: none;
    }

    .gw-custom-wildlist-filter-bank {
      margin-top: 10px;
      padding: 10px;
      border: 1px solid rgba(215,183,116,0.20);
      border-radius: 16px;
      background: rgba(255,255,255,0.045);
      display: grid;
      gap: 8px;
    }

    .gw-custom-wildlist-filter-row {
      display: grid;
      grid-template-columns: minmax(0, 1.35fr) minmax(128px, .8fr) minmax(128px, .8fr) auto;
      gap: 8px;
      align-items: end;
    }

    .gw-custom-wildlist-field {
      display: grid;
      gap: 4px;
      min-width: 0;
    }

    .gw-custom-wildlist-field span {
      color: rgba(239,230,211,0.68);
      font-size: 10px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0;
    }

    .gw-custom-wildlist-field input,
    .gw-custom-wildlist-field select {
      width: 100%;
      min-height: 36px;
      box-sizing: border-box;
      border-radius: 12px;
      border: 1px solid rgba(215,183,116,0.26);
      background: rgba(0,0,0,0.20);
      color: #efe6d3;
      padding: 8px 10px;
      font: inherit;
      font-size: 13px;
    }

    .gw-custom-wildlist-filter-reset {
      min-height: 36px;
      white-space: nowrap;
    }

    @media (max-width: 560px) {
      .gw-wildlist-library-head {
        align-items: stretch;
      }

      .gw-wildlist-library-top {
        grid-template-columns: 1fr;
      }

      .gw-wildlist-library-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        justify-content: stretch;
      }

      .gw-wildlist-library-actions .gw-mini-btn {
        width: 100%;
      }

      .gw-custom-wildlist-filter-row {
        grid-template-columns: 1fr 1fr;
      }

      .gw-custom-wildlist-field:first-child {
        grid-column: 1 / -1;
      }

      .gw-custom-wildlist-filter-reset {
        width: 100%;
      }
    }
  `;
    document.head.appendChild(style);
  }

  function storedLists() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function visibleList(list) {
    const owner = list?.source;
    if (owner?.type !== "atlas") return true;
    const cache = window.GridWildRecentINat?.getCache?.();
    return !!cache?.username && cache.username === owner.login &&
      cache.player_id === owner.player && cache.inat_id === owner.inat;
  }

  function loadAll() {
    return storedLists().filter(visibleList);
  }

  function saveAll(playlists) {
    // Updating one player's library must retain other players' Atlas lists.
    const others = storedLists().filter(list => !visibleList(list));
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...playlists, ...others]));
  }

  function getRecentObs() {
    return window.GridWildTripFinds?.recent() || window.GridWildRecentINat?.getRecentObservations?.() || [];
  }

  function showPlaylistToast(message) {
    if (typeof window.showGridWildToast === "function") {
      window.showGridWildToast(message);
      return;
    }

    console.log("GridWild Wildlist:", message);
  }

  function getObsThumbUrl(obs) {
    return obs?.photo_square_url || obs?.photo_url || obs?.photo_medium_url || "";
  }

  function refreshWildlistPhotoSlots(root = document) {
    const latest = new Map(getRecentObs().map((obs) => [String(obs.id), obs]));

    root.querySelectorAll("[data-wildlist-photo-slot]").forEach((slot) => {
      const obs = latest.get(String(slot.dataset.obsId || ""));
      const img = getObsThumbUrl(obs);
      if (!img || slot.querySelector("img")) return;

      slot.innerHTML = `<img src="${esc(img)}" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;">`;
    });
  }

  function requestWildlistThumbnails(ids, root = document) {
    const ensure = window.GridWildRecentINat?.ensureObservationPhotos;
    if (typeof ensure !== "function") return Promise.resolve();

    const cleaned = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
    if (!cleaned.length) return Promise.resolve();

    return ensure(cleaned)
      .then(() => refreshWildlistPhotoSlots(root))
      .catch((err) => console.warn("Could not fetch Wildlist thumbnails:", err));
  }

  function observeWildlistThumbnails(root = document) {
    const latest = new Map(getRecentObs().map((obs) => [String(obs.id), obs]));
    const slots = Array.from(root.querySelectorAll("[data-wildlist-photo-slot]")).filter((slot) => {
      const id = String(slot.dataset.obsId || "");
      return id && !getObsThumbUrl(latest.get(id));
    });

    if (!slots.length) return;

    if (!("IntersectionObserver" in window)) {
      requestWildlistThumbnails(
        slots.slice(0, 24).map((slot) => slot.dataset.obsId),
        root
      );
      return;
    }

    const queued = new Set();
    let timer = null;
    const flush = () => {
      timer = null;
      const ids = [...queued];
      queued.clear();
      requestWildlistThumbnails(ids, root);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = entry.target.dataset.obsId;
          if (id) queued.add(id);
          observer.unobserve(entry.target);
        });

        if (queued.size && !timer) timer = setTimeout(flush, 80);
      },
      {
        root: root.querySelector(".gw-playlist-modal") || null,
        rootMargin: "220px"
      }
    );

    slots.forEach((slot) => observer.observe(slot));
  }

  function openThemedDialog(options = {}) {
    ensureStyles();

    const modal = document.createElement("div");
    modal.className = ["gw-playlist-backdrop", options.backdropClass || ""]
      .filter(Boolean)
      .join(" ");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");

    const bodyLines = Array.isArray(options.body) ? options.body : [options.body || ""];
    const primaryLabel = options.primaryLabel || "OK";
    const secondaryLabel = options.secondaryLabel || "";

    modal.innerHTML = `
      <div class="gw-playlist-modal gw-playlist-empty-dialog">
        <div class="gw-playlist-empty-mark">${esc(options.mark || "*")}</div>
        <div class="gw-playlist-empty-title">${esc(options.title || "Wildlist")}</div>
        <div class="gw-playlist-empty-copy">
          ${bodyLines.map((line) => `<div>${esc(line)}</div>`).join("")}
        </div>
        <div class="gw-playlist-dialog-status" data-dialog-status></div>
        <div class="gw-playlist-dialog-actions">
          ${
            secondaryLabel
              ? `<button class="gw-mini-btn" type="button" data-dialog-secondary>${esc(secondaryLabel)}</button>`
              : ""
          }
          <button class="gw-mini-btn gw-playlist-primary-btn" type="button" data-dialog-primary>
            ${esc(primaryLabel)}
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const primary = modal.querySelector("[data-dialog-primary]");
    const secondary = modal.querySelector("[data-dialog-secondary]");
    const status = modal.querySelector("[data-dialog-status]");
    const close = () => modal.remove();
    const setStatus = (message) => {
      if (status) status.textContent = message || "";
    };

    secondary?.addEventListener("click", () => {
      options.onSecondary?.();
      close();
    });

    primary?.addEventListener("click", async () => {
      if (!options.onPrimary) {
        close();
        return;
      }

      const oldText = primary.textContent;
      primary.disabled = true;
      if (secondary) secondary.disabled = true;
      if (options.primaryBusyLabel) primary.textContent = options.primaryBusyLabel;

      try {
        const shouldClose = await options.onPrimary({ close, setStatus });
        if (shouldClose !== false) close();
      } catch (err) {
        console.warn("GridWild Wildlist dialog action failed:", err);
        setStatus(options.errorMessage || "Could not finish that action. Try again in a moment.");
        primary.disabled = false;
        if (secondary) secondary.disabled = false;
        primary.textContent = oldText;
      }
    });

    modal.addEventListener("click", (evt) => {
      if (evt.target === modal && options.closeOnBackdrop !== false) close();
    });

    return modal;
  }

  function openThemedNotice(title, body) {
    return openThemedDialog({
      title,
      body,
      primaryLabel: "OK"
    });
  }

  function openRecentObservationSyncPrompt(options = {}) {
    if (document.querySelector(".gw-playlist-sync-prompt")) return null;

    return openThemedDialog({
      backdropClass: "gw-playlist-sync-prompt",
      title: "No local observations yet",
      body: [
        "Sync your iNaturalist observations to use observation recipes.",
        "Or cancel and keep browsing Wildlist recipes."
      ],
      primaryLabel: "Sync Local Observations",
      secondaryLabel: "Cancel",
      primaryBusyLabel: "Syncing...",
      async onPrimary({ setStatus }) {
        const refresh = window.GridWildRecentINat?.refreshRecentObservations;
        if (typeof refresh !== "function") {
          setStatus("Observation sync is still loading.");
          return false;
        }

        setStatus("Syncing local observations...");
        await refresh();
        window.refreshGridWildMePanel?.();
        options.onSynced?.(getRecentObs());
        showPlaylistToast("Local observations synced.");
        return true;
      },
      errorMessage: "Could not sync observations right now."
    });
  }

  const WILDLIST_RECIPES = [
    {
      id: "custom",
      title: "Custom Wildlist",
      subtitle: "Choose observations manually.",
      icon: "🧺"
    },
    {
      id: "today",
      title: "Today’s Observations",
      subtitle: "Everything observed today.",
      icon: "☀️"
    },
    {
      id: "week",
      title: "This Week’s Observations",
      subtitle: "Recent field activity from the last 7 days.",
      icon: "📅"
    },
    {
      id: "mysteries",
      title: "My Mysteries",
      subtitle: "Unknowns and observations needing identity work.",
      icon: "❓"
    },
    {
      id: "leafhoppers",
      title: "My Leafhoppers",
      subtitle: "Leafhopper-ish observations from recent activity.",
      icon: "🪲"
    },
    {
      id: "party_recent",
      title: "Recent Party",
      subtitle: "Build from recent party effort, route, and contributors.",
      icon: "👣"
    }
  ];

  const OBSERVATION_RECIPE_IDS = new Set(["today", "week", "mysteries", "leafhoppers"]);

  function compactObs(o) {
    return {
      id: o.id,
      taxon: o.taxon || "",
      common_name: o.common_name || "",
      scientific_name: o.scientific_name || "",
      observed_on: o.observed_on || null,
      photo_url: o.photo_square_url || o.photo_url || null,
      photo_square_url: o.photo_square_url || o.photo_url || null,
      photo_medium_url: o.photo_square_url || o.photo_url || o.photo_medium_url || null,
      iconic_taxon_name: o.iconic_taxon_name || "Unknown",
      genus_name: o.genus_name || "",
      uri: o.uri || null,
      source: o.source || null,
      inat_observation_id: o.inat_observation_id || null,
      player_id: o.player_id || null,
      source_observation_id: o.source_observation_id || null,
      party_id: o.party_id || null,
      party_title: o.party_title || "",
      cell_key: o.cell_key || o.cellKey || "",
      time_observed_at: o.time_observed_at || null,
      lat: o.lat != null && Number.isFinite(Number(o.lat)) ? Number(o.lat) : null,
      lng: o.lng != null && Number.isFinite(Number(o.lng)) ? Number(o.lng) : null,
      accuracy: Number.isFinite(Number(o.accuracy)) ? Number(o.accuracy) : null,
      place_guess: o.place_guess || ""
    };
  }

  function getWildlistObsName(o) {
    return o?.taxon || o?.common_name || o?.scientific_name || "Unknown taxon";
  }

  function getWildlistObsTime(o) {
    const raw = o?.time_observed_at || o?.observed_on || o?.created_at || "";
    const t = raw ? new Date(raw).getTime() : 0;
    return Number.isFinite(t) ? t : 0;
  }

  function getWildlistKingdom(o) {
    const raw = String(o?.iconic_taxon_name || "").trim();
    const key = raw.toLowerCase();

    if (!key || key === "unknown") return "Unknown";
    if (key === "plantae") return "Plants";
    if (key === "fungi") return "Fungi";
    if (key === "protozoa") return "Protozoa";
    if (key === "chromista") return "Chromista";

    if (
      [
        "animalia",
        "actinopterygii",
        "amphibia",
        "arachnida",
        "aves",
        "insecta",
        "mammalia",
        "mollusca",
        "reptilia"
      ].includes(key)
    ) {
      return "Animals";
    }

    return raw;
  }

  function getWildlistSearchText(o) {
    return [
      getWildlistObsName(o),
      o?.common_name,
      o?.scientific_name,
      o?.genus_name,
      o?.iconic_taxon_name,
      getWildlistKingdom(o),
      o?.observed_on
    ]
      .join(" ")
      .toLowerCase();
  }

  function getWildlistKingdomOptions(obs) {
    const preferredOrder = ["Animals", "Plants", "Fungi", "Protozoa", "Chromista", "Unknown"];
    const found = new Set((obs || []).map(getWildlistKingdom).filter(Boolean));

    return [
      ...preferredOrder.filter((name) => found.has(name)),
      ...[...found]
        .filter((name) => !preferredOrder.includes(name))
        .sort((a, b) => a.localeCompare(b))
    ];
  }

  function renderCustomWildlistFilterBank(obs) {
    const kingdoms = getWildlistKingdomOptions(obs);

    return `
      <div class="gw-custom-wildlist-filter-bank" id="gwCustomWildlistFilterBank">
        <div class="gw-custom-wildlist-filter-row">
          <label class="gw-custom-wildlist-field">
            <span>Find</span>
            <input id="gwCustomWildlistSearch" type="search" placeholder="Taxon, genus, date">
          </label>

          <label class="gw-custom-wildlist-field">
            <span>Kingdom</span>
            <select id="gwCustomWildlistKingdom">
              <option value="">All</option>
              ${kingdoms.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("")}
            </select>
          </label>

          <label class="gw-custom-wildlist-field">
            <span>Sort</span>
            <select id="gwCustomWildlistSort">
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="taxon">Taxon A-Z</option>
            </select>
          </label>

          <button class="gw-mini-btn gw-custom-wildlist-filter-reset" id="gwCustomWildlistFilterReset" type="button">
            Reset
          </button>
        </div>
      </div>
    `;
  }

  function initCustomWildlistFilterBank(modal, updateCount) {
    const bank = modal.querySelector("#gwCustomWildlistFilterBank");
    const grid = modal.querySelector("#gwCustomWildlistGrid");
    if (!bank || !grid) return;

    const search = bank.querySelector("#gwCustomWildlistSearch");
    const kingdom = bank.querySelector("#gwCustomWildlistKingdom");
    const sort = bank.querySelector("#gwCustomWildlistSort");
    const reset = bank.querySelector("#gwCustomWildlistFilterReset");

    const tiles = Array.from(grid.querySelectorAll(".gw-custom-wildlist-tile"));

    function apply() {
      const q = String(search?.value || "")
        .trim()
        .toLowerCase();
      const selectedKingdom = String(kingdom?.value || "");
      const sortMode = String(sort?.value || "newest");

      const ordered = tiles.slice().sort((a, b) => {
        if (sortMode === "oldest") {
          return Number(a.dataset.wildlistTime || 0) - Number(b.dataset.wildlistTime || 0);
        }

        if (sortMode === "taxon") {
          return String(a.dataset.wildlistName || "").localeCompare(
            String(b.dataset.wildlistName || "")
          );
        }

        return Number(b.dataset.wildlistTime || 0) - Number(a.dataset.wildlistTime || 0);
      });

      ordered.forEach((tile) => {
        const matchesKingdom = !selectedKingdom || tile.dataset.wildlistKingdom === selectedKingdom;
        const matchesSearch = !q || String(tile.dataset.wildlistSearch || "").includes(q);
        tile.style.display = matchesKingdom && matchesSearch ? "block" : "none";
        grid.appendChild(tile);
      });

      updateCount();
    }

    search?.addEventListener("input", apply);
    kingdom?.addEventListener("change", apply);
    sort?.addEventListener("change", apply);
    reset?.addEventListener("click", () => {
      if (search) search.value = "";
      if (kingdom) kingdom.value = "";
      if (sort) sort.value = "newest";
      apply();
      search?.focus();
    });

    apply();
  }

  function savePlaylist(playlist) {
    const all = loadAll();
    const now = new Date().toISOString();

    const full = {
      id: playlist.id || uid(),
      title: playlist.title || "Untitled Wildlist",
      description: playlist.description || "",
      mode: playlist.mode || "custom",
      template: playlist.template || null,
      observationIds: playlist.observationIds || [],
      snapshotObservations: playlist.snapshotObservations || [],
      visibility: "local",
      coverObsId: playlist.coverObsId || null,
      source: playlist.source || null,
      sourceParty: playlist.sourceParty || null,
      createdAt: playlist.createdAt || now,
      updatedAt: now
    };

    const idx = all.findIndex((p) => p.id === full.id);
    if (idx >= 0) all[idx] = full;
    else all.unshift(full);

    saveAll(all);
    return full;
  }

  function getById(id) {
    return loadAll().find((p) => p.id === id) || null;
  }

  function deleteById(id) {
    saveAll(loadAll().filter((p) => p.id !== id));
  }

  function localDateKey(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return "";

    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function observationDateKey(obs) {
    const raw = obs?.observed_on || obs?.time_observed_at || obs?.created_at || "";
    if (!raw) return "";

    const text = String(raw);
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
      return text.slice(0, 10);
    }

    return localDateKey(new Date(text));
  }

  function observationDate(obs) {
    const key = observationDateKey(obs);
    if (!key) return null;

    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function filterToday(obs) {
    const today = localDateKey();
    return obs.filter((o) => observationDateKey(o) === today);
  }

  function filterThisWeek(obs) {
    const now = new Date();
    const cutoff = new Date();
    cutoff.setDate(now.getDate() - 7);

    return obs.filter((o) => {
      const d = observationDate(o);
      return d && !Number.isNaN(d.getTime()) && d >= cutoff;
    });
  }

  function filterMysteries(obs) {
    return obs.filter((o) => {
      const sci = String(o.scientific_name || "").trim();
      const common = String(o.common_name || "").trim();
      const iconic = String(o.iconic_taxon_name || "").trim();

      return (
        !sci ||
        sci.toLowerCase() === "unknown" ||
        iconic.toLowerCase() === "unknown" ||
        (!common && !sci)
      );
    });
  }

  function filterLeafhoppers(obs) {
    return obs.filter((o) => {
      const hay = [o.taxon, o.common_name, o.scientific_name].join(" ").toLowerCase();

      return (
        hay.includes("leafhopper") || hay.includes("cicadellidae") || hay.includes("hemiptera")
      );
    });
  }

  function buildTemplatePlaylist(template) {
    const obs = getRecentObs();

    let title = "New Wildlist";
    let selected = [];

    if (template === "today") {
      title = "Today's Observations";
      selected = filterToday(obs);
    } else if (template === "week") {
      title = "This Week's Observations";
      selected = filterThisWeek(obs);
    } else if (template === "mysteries") {
      title = "My Mysteries";
      selected = filterMysteries(obs);
    } else if (template === "leafhoppers") {
      title = "My Leafhoppers";
      selected = filterLeafhoppers(obs);
    }

    return savePlaylist({
      title,
      description: "",
      mode: "template",
      template,
      observationIds: selected.map((o) => o.id),
      snapshotObservations: selected.map(compactObs)
    });
  }

  function applyRecipeFilters(selected, filters = {}) {
    let out = Array.isArray(selected) ? selected.slice() : [];

    const taxonFilter = String(filters.taxonFilter || "")
      .trim()
      .toLowerCase();
    if (taxonFilter) {
      out = out.filter((o) => {
        const hay = [o.taxon, o.common_name, o.scientific_name, o.iconic_taxon_name, o.genus_name]
          .join(" ")
          .toLowerCase();

        return hay.includes(taxonFilter);
      });
    }

    if (filters.photosOnly) {
      out = out.filter((o) => o.photo_medium_url || o.photo_square_url || o.photo_url);
    }

    const maxObs = Number(filters.maxObs || 60);
    if (Number.isFinite(maxObs) && maxObs > 0) {
      out = out.slice(0, maxObs);
    }

    return out;
  }

  function buildTemplatePlaylistWithFilters(template, filters = {}) {
    const obs = getRecentObs();

    let title = "New Wildlist";
    let selected = [];

    if (template === "today") {
      title = "Today’s Observations";
      selected = filterToday(obs);
    } else if (template === "week") {
      title = "This Week’s Observations";
      selected = filterThisWeek(obs);
    } else if (template === "mysteries") {
      title = "My Mysteries";
      selected = filterMysteries(obs);
    } else if (template === "leafhoppers") {
      title = "My Leafhoppers";
      selected = filterLeafhoppers(obs);
    }

    selected = applyRecipeFilters(selected, filters);

    if (!selected.length) {
      return null;
    }

    return savePlaylist({
      title,
      description: "",
      mode: "template",
      template,
      observationIds: selected.map((o) => o.id),
      snapshotObservations: selected.map(compactObs)
    });
  }

  function partySortTime(p) {
    const raw = p?.endedAt || p?.completedAt || p?.startsAt || p?.createdAt || "";
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : 0;
  }

  function partyEvidenceToObservation(row, report, index) {
    const party = report?.party || {};
    const draftId = String(row?.draftId || row?.draft_id || "").trim();
    const inatMatch = draftId.match(/^inat:(\d+)$/i);
    const observedAt =
      row?.observedAt || row?.countedAt || row?.createdAt ||
      party.endedAt ||
      party.completedAt ||
      party.startsAt ||
      report?.exportedAt ||
      "";
    const observedDate = String(observedAt || "").slice(0, 10);
    const taxon = row?.taxon || "Party observation";

    return {
      id: draftId ? `party:${party.id}:${draftId}` : `party:${party.id}:evidence:${index + 1}`,
      source: "party",
      player_id: row?.playerId || null,
      inat_observation_id: row?.inatObservationId || inatMatch?.[1] || null,
      source_observation_id: draftId || null,
      party_id: party.id || null,
      party_title: party.title || "",
      taxon,
      common_name: "",
      scientific_name: taxon,
      iconic_taxon_name: row?.iconicTaxon || row?.iconic_taxon || "Unknown",
      observed_on: /^\d{4}-\d{2}-\d{2}/.test(observedDate) ? observedDate : null,
      time_observed_at: observedAt || null,
      uri: inatMatch ? `https://www.inaturalist.org/observations/${inatMatch[1]}` : null,
      lat: row?.lat != null && Number.isFinite(Number(row?.lat)) ? Number(row.lat) : null,
      lng: row?.lng != null && Number.isFinite(Number(row?.lng)) ? Number(row.lng) : null,
      cell_key: row?.cellKey || row?.cell_key || "",
      place_guess: party.locationLabel || ""
    };
  }

  function partyWildlistDescription(report, count) {
    const party = report?.party || {};
    const parts = [
      party.durationLabel ? `${party.durationLabel} party` : "Party effort",
      Number.isFinite(Number(party.routeDistanceMeters))
        ? `${Math.round(Number(party.routeDistanceMeters))} m route`
        : "",
      `${count} counted observation${count === 1 ? "" : "s"}`
    ].filter(Boolean);

    return parts.join(" - ");
  }

  function savePartyWildlistFromReport(report, options = {}) {
    const party = report?.party || {};
    let selected = (report?.evidence || [])
      .map((row, index) => partyEvidenceToObservation(row, report, index))
      .filter(Boolean);

    selected = applyRecipeFilters(selected, options.filters || {});

    if (!selected.length) {
      openThemedNotice(
        "No party observations available",
        "This party does not have counted observations that match the current filters."
      );
      return null;
    }

    return createFromObservations(selected, {
      title: options.title || `${party.title || "Party"} Wildlist`,
      description: options.description || partyWildlistDescription(report, selected.length),
      mode: "party",
      template: "party_recent",
      source: "party",
      sourceParty: {
        id: party.id || null,
        title: party.title || "",
        startsAt: party.startsAt || null,
        endedAt: party.endedAt || null,
        durationLabel: party.durationLabel || "",
        routeDistanceMeters: party.routeDistanceMeters || 0
      },
      open: options.open
    });
  }

  async function getPartyReportForWildlist(partyId, options = {}) {
    const partyApi = window.GridWildParty;
    if (!partyApi?.makePartyReportPayload || !partyId) return null;

    let report = partyApi.makePartyReportPayload(partyId);
    const shouldHydrate = options.force === true || !report || !(report.evidence || []).length;
    if (shouldHydrate && typeof partyApi.hydratePartySnapshot === "function") {
      try {
        await partyApi.hydratePartySnapshot(partyId, { force: shouldHydrate });
        report = partyApi.makePartyReportPayload(partyId);
      } catch (err) {
        console.warn("Could not hydrate party for Wildlist:", err);
      }
    }

    return report;
  }

  async function createFromParty(partyId, options = {}) {
    const report = await getPartyReportForWildlist(partyId, { force: options.force === true });
    if (!report) {
      openThemedNotice("Party unavailable", "GridWild could not load that party right now.");
      return null;
    }

    return savePartyWildlistFromReport(report, options);
  }

  async function openRecentPartyWildlist(options = {}) {
    if (!options || typeof options !== "object" || Array.isArray(options)) options = {};

    const partyApi = window.GridWildParty;
    if (!partyApi?.getAllParties) {
      openThemedNotice(
        "Party tools are loading",
        "Try again once the Party panel has finished loading."
      );
      return null;
    }

    let parties = partyApi
      .getAllParties()
      .filter((p) => p?.id)
      .sort((a, b) => partySortTime(b) - partySortTime(a));

    if (!parties.length && window.GridWildPartyLive?.loadParty) {
      try {
        await window.GridWildPartyLive.loadParty({ forceHistory: true, forceNearby: true });
        parties = partyApi
          .getAllParties()
          .filter((p) => p?.id)
          .sort((a, b) => partySortTime(b) - partySortTime(a));
      } catch (err) {
        console.warn("Could not refresh parties for Wildlist:", err);
      }
    }

    if (!parties.length) {
      openThemedNotice(
        "No recent party found",
        "Start or join a party, then count observations to build a Party Wildlist."
      );
      return null;
    }

    const activeId = partyApi.getActivePartyId?.();
    const ordered = parties.slice(0, 8).sort((a, b) => {
      if (a.id === activeId) return -1;
      if (b.id === activeId) return 1;

      const aCount = Number(partyApi.countEvidenceForParty?.(a.id) || 0);
      const bCount = Number(partyApi.countEvidenceForParty?.(b.id) || 0);
      if (aCount !== bCount) return bCount - aCount;

      return partySortTime(b) - partySortTime(a);
    });

    for (const party of ordered) {
      const report = await getPartyReportForWildlist(party.id);
      if ((report?.evidence || []).length) {
        return savePartyWildlistFromReport(report, options);
      }
    }

    openThemedNotice(
      "No party observations available",
      "Recent parties are visible, but none have counted observations for a Wildlist yet."
    );
    return null;
  }

  function openPartyWildlistPlaceholder() {
    return openRecentPartyWildlist();
  }

  function renderSummary() {
    const el = document.getElementById("gwWildlistsSummary");
    if (!el) return;

    const all = loadAll();

    if (!all.length) {
      el.innerHTML = `<div class="gw-muted" style="font-size:12px;">No Wildlists yet.</div>`;
      return;
    }

    el.innerHTML = `
      <div class="gw-list">
        ${all
          .slice(0, 3)
          .map(
            (p) => `
          <div class="gw-rowline">
            <span style="min-width:0;">
              <span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                ${esc(p.title)}
              </span>
              <span class="gw-muted" style="font-size:11px;">
                ${(p.snapshotObservations || []).length} observations
              </span>
            </span>
            <button class="gw-mini-btn gw-open-wildlist-btn" data-id="${esc(p.id)}">Open</button>
          </div>
        `
          )
          .join("")}
      </div>
    `;

    el.querySelectorAll(".gw-open-wildlist-btn").forEach((btn) => {
      btn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();

        const id = btn.dataset.id;
        console.log("Opening Wildlist:", id);

        openViewer(id);
      });
    });
  }

  function openCustomBuilder(options = {}) {
    ensureStyles();

    const editingPlaylistId = options.editingPlaylistId || null;
    const preselectedIds = new Set((options.selectedIds || []).map(String));
    const recent = getRecentObs();
    // Keep selected snapshots in the editor even after they age out of Recent.
    const selected = new Map((options.snapshots || []).map(o => [String(o.id), o]));
    for (const row of recent)
      if (preselectedIds.has(String(row.id))) selected.set(String(row.id), row);
    const obs = [...selected.values(), ...recent.filter(o => !selected.has(String(o.id)))];
    const builderObs = obs.slice(0, Math.max(120, selected.size));

    if (!obs.length) {
      openRecentObservationSyncPrompt({
        onSynced: () => openCustomBuilder(options)
      });
      return;
    }

    const modal = document.createElement("div");
    modal.className = "gw-playlist-backdrop";

    modal.innerHTML = `
    <div class="gw-playlist-modal">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">
        <div>
          <div style="font-size:22px;font-weight:950;color:#f0d18a;">Create Custom Wildlist</div>
          <div class="gw-muted" style="font-size:12px;margin-top:3px;">
            Choose observations to include in a shareable gallery.
          </div>
        </div>
        <button class="gw-mini-btn" id="gwCustomWildlistCloseBtn">Close</button>
      </div>

      <div style="display:grid;gap:8px;margin-top:12px;">
        <input id="gwCustomWildlistTitle" value="${esc(options.title || "Custom Wildlist")}" style="
          width:100%;
          box-sizing:border-box;
          padding:10px;
          border-radius:12px;
          border:1px solid rgba(215,183,116,0.28);
          background:rgba(255,255,255,0.06);
          color:#efe6d3;
          font-weight:800;
        ">

        <textarea id="gwCustomWildlistDescription" rows="3" placeholder="Description..." style="
          width:100%;
          box-sizing:border-box;
          padding:10px;
          border-radius:12px;
          border:1px solid rgba(215,183,116,0.28);
          background:rgba(255,255,255,0.06);
          color:#efe6d3;
          resize:vertical;
        ">${esc(options.description || "")}</textarea>
      </div>

      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
        <button class="gw-mini-btn" id="gwSelectAllWildlistObsBtn">Select All</button>
        <button class="gw-mini-btn" id="gwClearWildlistObsBtn">Clear</button>
        <button class="gw-mini-btn" id="gwSaveCustomWildlistBtn">Save Wildlist</button>
      </div>

      ${renderCustomWildlistFilterBank(builderObs)}

      <div id="gwCustomWildlistCount" class="gw-muted" style="font-size:12px;margin-top:10px;">
        0 selected
      </div>

      <div id="gwCustomWildlistGrid" style="
        display:grid;
        grid-template-columns:repeat(auto-fill, minmax(150px, 1fr));
        gap:10px;
        margin-top:12px;
      ">
        ${builderObs
          .map((o) => {
            const img = getObsThumbUrl(o);
            const name = getWildlistObsName(o);
            const kingdom = getWildlistKingdom(o);
            const searchText = getWildlistSearchText(o);
            const sortName = name.toLowerCase();
            const sortTime = getWildlistObsTime(o);

            return `
            <label
              class="gw-card gw-custom-wildlist-tile"
              data-obs-id="${esc(o.id)}"
              data-wildlist-kingdom="${esc(kingdom)}"
              data-wildlist-search="${esc(searchText)}"
              data-wildlist-name="${esc(sortName)}"
              data-wildlist-time="${esc(sortTime)}"
              style="
              margin:0;
              padding:8px;
              cursor:pointer;
              display:block;
            ">
                <input
                type="checkbox"
                class="gwCustomWildlistObsCheck"
                value="${esc(o.id)}"
                ${preselectedIds.has(String(o.id)) ? "checked" : ""}
                style="margin-bottom:6px;"
                >

              <div style="
                aspect-ratio:1/1;
                border-radius:12px;
                overflow:hidden;
                background:rgba(0,0,0,0.22);
                display:flex;
                align-items:center;
                justify-content:center;
                margin-bottom:8px;
              " data-wildlist-photo-slot data-obs-id="${esc(o.id)}">
                ${
                  img
                    ? `<img src="${esc(img)}" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover;">`
                    : `<span class="gw-muted">No photo</span>`
                }
              </div>

              <div style="font-weight:900;font-size:12px;line-height:1.2;">
                ${esc(name)}
              </div>

              <div class="gw-muted" style="font-size:10px;margin-top:3px;">
                ${esc(o.observed_on || "unknown date")}
              </div>
            </label>
          `;
          })
          .join("")}
      </div>

      ${
        obs.length > builderObs.length
          ? `
        <div class="gw-muted" style="font-size:11px;margin-top:10px;">
          Showing ${builderObs.length} observations, including current selections.
        </div>
      `
          : ""
      }
    </div>
  `;

    document.body.appendChild(modal);
    observeWildlistThumbnails(modal);

    const checks = Array.from(modal.querySelectorAll(".gwCustomWildlistObsCheck"));
    const countEl = modal.querySelector("#gwCustomWildlistCount");
    const tiles = Array.from(modal.querySelectorAll(".gw-custom-wildlist-tile"));

    function updateCount() {
      const n = checks.filter((c) => c.checked).length;
      const shown = tiles.filter((tile) => tile.style.display !== "none").length;
      countEl.textContent = `${n} selected - ${shown} shown`;
    }

    function getShownChecks() {
      return checks.filter((c) => c.closest(".gw-custom-wildlist-tile")?.style.display !== "none");
    }

    checks.forEach((c) => c.addEventListener("change", updateCount));
    initCustomWildlistFilterBank(modal, updateCount);

    modal.querySelector("#gwSelectAllWildlistObsBtn").onclick = () => {
      getShownChecks().forEach((c) => (c.checked = true));
      updateCount();
    };

    modal.querySelector("#gwClearWildlistObsBtn").onclick = () => {
      checks.forEach((c) => (c.checked = false));
      updateCount();
    };

    modal.querySelector("#gwCustomWildlistCloseBtn").onclick = () => modal.remove();

    modal.querySelector("#gwSaveCustomWildlistBtn").onclick = () => {
      const selectedIds = checks.filter((c) => c.checked).map((c) => String(c.value));

      if (!selectedIds.length) {
        alert("Choose at least one observation.");
        return;
      }

      const latestById = new Map(getRecentObs().map((o) => [String(o.id), o]));
      const initialById = new Map(obs.map((o) => [String(o.id), o]));
      const selected = selectedIds
        .map((id) => latestById.get(String(id)) || initialById.get(String(id)))
        .filter(Boolean)
        .map(compactObs);

      const title =
        modal.querySelector("#gwCustomWildlistTitle")?.value?.trim() || "Custom Wildlist";

      const description = modal.querySelector("#gwCustomWildlistDescription")?.value?.trim() || "";

      const playlist = savePlaylist({
        id: editingPlaylistId || undefined,
        source: options.source,
        title,
        description,
        mode: "custom",
        template: null,
        observationIds: selected.map((o) => o.id),
        snapshotObservations: selected
      });

      modal.remove();
      renderSummary();
      openViewer(playlist.id);
    };

    modal.onclick = (evt) => {
      if (evt.target === modal) modal.remove();
    };

    updateCount();
  }

  function openCustomBuilderFromPlaylist(playlistId) {
    const playlist = getById(playlistId);

    if (!playlist) {
      alert("Wildlist not found.");
      return;
    }

    openCustomBuilder({
      editingPlaylistId: playlist.id,
      title: playlist.title,
      description: playlist.description,
      source: playlist.source,
      snapshots: playlist.snapshotObservations,
      selectedIds: playlist.observationIds || []
    });
  }

  function updateRecipeObservationStatus(modal, message) {
    const status = modal?.querySelector?.("#gwRecipeObservationStatus");
    if (!status) return;

    const count = getRecentObs().length;
    status.style.display = "block";
    status.textContent =
      message ||
      (count
        ? `${count} local observation${count === 1 ? "" : "s"} available for recipes.`
        : "No observations available yet. Sync local observations to use observation recipes.");
  }

  function openCreateMenu() {
    ensureStyles();

    const obs = getRecentObs();

    const modal = document.createElement("div");
    modal.className = "gw-playlist-backdrop";

    modal.innerHTML = `
    <div class="gw-playlist-modal">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">
        <div>
          <div style="font-size:22px;font-weight:950;color:#f0d18a;">
            Create Wildlist
          </div>
          <div class="gw-muted" style="font-size:12px;margin-top:3px;">
            Choose a recipe, then optionally filter what goes into it.
          </div>
        </div>

        <button class="gw-mini-btn" id="gwRecipeCloseBtn">Close</button>
      </div>

      <div class="gw-card" style="margin-top:12px;">
        <div class="gw-card-title">Basic filters</div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <label class="gw-muted" style="font-size:11px;">
            Taxon contains
            <input id="gwRecipeTaxonFilter" placeholder="e.g. moss, bird, fern" style="
              width:100%;
              box-sizing:border-box;
              margin-top:4px;
              padding:8px;
              border-radius:10px;
              border:1px solid rgba(215,183,116,0.25);
              background:rgba(255,255,255,0.06);
              color:#efe6d3;
            ">
          </label>

          <label class="gw-muted" style="font-size:11px;">
            Max observations
            <input id="gwRecipeMaxObs" type="number" value="60" min="1" max="200" style="
              width:100%;
              box-sizing:border-box;
              margin-top:4px;
              padding:8px;
              border-radius:10px;
              border:1px solid rgba(215,183,116,0.25);
              background:rgba(255,255,255,0.06);
              color:#efe6d3;
            ">
          </label>
        </div>

        <label class="gw-toggleline" style="margin-top:10px;">
          <input type="checkbox" id="gwRecipePhotosOnly">
          <span>Only include observations with photos</span>
        </label>
      </div>

      <div
        class="gw-playlist-recipe-status"
        id="gwRecipeObservationStatus"
        style="${obs.length ? "display:none;" : ""}"
      >
        No observations available yet. Sync local observations to use observation recipes.
      </div>

      <div style="
        display:grid;
        grid-template-columns:repeat(auto-fit, minmax(190px, 1fr));
        gap:10px;
        margin-top:12px;
      ">
        ${WILDLIST_RECIPES.map(
          (r) => `
          <button
            class="gw-card gw-recipe-btn"
            data-recipe-id="${esc(r.id)}"
            style="
              margin:0;
              text-align:left;
              cursor:pointer;
              min-height:118px;
            "
          >
            <div style="font-size:26px;margin-bottom:8px;">${esc(r.icon)}</div>
            <div style="font-weight:950;color:#f0d18a;font-size:14px;">
              ${esc(r.title)}
            </div>
            <div class="gw-muted" style="font-size:11px;line-height:1.35;margin-top:5px;">
              ${esc(r.subtitle)}
            </div>
          </button>
        `
        ).join("")}
      </div>
    </div>
  `;

    document.body.appendChild(modal);

    modal.querySelector("#gwRecipeCloseBtn").onclick = () => modal.remove();

    modal.querySelectorAll(".gw-recipe-btn").forEach((btn) => {
      btn.onclick = async () => {
        const recipeId = btn.dataset.recipeId;

        const taxonFilter = modal.querySelector("#gwRecipeTaxonFilter")?.value?.trim() || "";
        const photosOnly = !!modal.querySelector("#gwRecipePhotosOnly")?.checked;
        const maxObs = Number(modal.querySelector("#gwRecipeMaxObs")?.value || 60);
        const filters = {
          taxonFilter,
          photosOnly,
          maxObs
        };

        btn.disabled = true;

        try {
          if (recipeId === "custom") {
            if (!getRecentObs().length) {
              updateRecipeObservationStatus(modal);
              openRecentObservationSyncPrompt({
                onSynced: () => updateRecipeObservationStatus(modal)
              });
              return;
            }

            modal.remove();
            openCustomBuilder();
            return;
          }

          if (recipeId === "party_recent") {
            modal.remove();
            await openRecentPartyWildlist({ filters });
            return;
          }

          if (OBSERVATION_RECIPE_IDS.has(recipeId) && !getRecentObs().length) {
            updateRecipeObservationStatus(modal);
            openRecentObservationSyncPrompt({
              onSynced: () => updateRecipeObservationStatus(modal)
            });
            return;
          }

          const playlist = buildTemplatePlaylistWithFilters(recipeId, filters);
          if (!playlist) {
            updateRecipeObservationStatus(
              modal,
              "No observations matched that recipe and filter combination."
            );
            return;
          }

          modal.remove();
          renderSummary();
          openViewer(playlist.id);
        } finally {
          if (modal.isConnected) btn.disabled = false;
        }
      };
    });

    modal.onclick = (evt) => {
      if (evt.target === modal) modal.remove();
    };

    if (!obs.length) {
      setTimeout(() => {
        openRecentObservationSyncPrompt({
          onSynced: () => updateRecipeObservationStatus(modal)
        });
      }, 100);
    }
  }

  function openLibrary() {
    ensureStyles();

    const all = loadAll();

    if (!all.length) {
      openEmptyLibraryDialog();
      return;
    }

    const modal = document.createElement("div");
    modal.className = "gw-playlist-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "gwWildlistLibraryTitle");

    modal.innerHTML = `
      <div class="gw-playlist-modal gw-wildlist-library-modal">
        <div class="gw-wildlist-library-head">
          <div>
            <div class="gw-wildlist-library-title" id="gwWildlistLibraryTitle">My Wildlists</div>
            <div class="gw-wildlist-library-sub">
              Saved on this device. Share selected public finds by link.
            </div>
          </div>
          <button class="gw-mini-btn" id="gwWildlistLibraryCloseBtn" type="button">Close</button>
        </div>

        <button class="gw-mini-btn" id="gwWildlistLinksBtn" type="button">Manage shared links</button>
        <div class="gw-wildlist-library-list">
          ${all.map((p) => renderLibraryItem(p)).join("")}
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const close = () => modal.remove();

    modal.querySelector("#gwWildlistLibraryCloseBtn").onclick = close;
    modal.querySelector("#gwWildlistLinksBtn").onclick = manageLinks;

    modal.querySelectorAll(".gw-wildlist-library-open").forEach((btn) => {
      btn.onclick = (evt) => {
        evt.preventDefault();
        const id = btn.dataset.playlistId;
        close();
        openViewer(id);
      };
    });

    modal.querySelectorAll(".gw-wildlist-library-share").forEach((btn) => {
      btn.onclick = (evt) => {
        evt.preventDefault();
        sharePlaylist(getById(btn.dataset.playlistId));
      };
    });

    modal.onclick = (evt) => {
      if (evt.target === modal) close();
    };

    modal.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") close();
    });
  }

  function renderLibraryItem(playlist) {
    const observations = playlist.snapshotObservations || [];
    const stats = getPlaylistStats(observations);
    const updated = playlist.updatedAt ? new Date(playlist.updatedAt) : null;
    const updatedLabel =
      updated && !Number.isNaN(updated.getTime())
        ? updated.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })
        : "unknown update";

    return `
      <section class="gw-wildlist-library-item" data-playlist-id="${esc(playlist.id)}">
        <div class="gw-wildlist-library-top">
          <div>
            <div class="gw-wildlist-library-name">${esc(playlist.title || "Untitled Wildlist")}</div>
            <div class="gw-wildlist-library-meta">
              ${observations.length.toLocaleString()} observations · ${stats.nTaxa.toLocaleString()} taxa · updated ${esc(updatedLabel)}
            </div>
          </div>

          <div class="gw-wildlist-library-actions">
            <button class="gw-mini-btn gw-wildlist-library-open" type="button" data-playlist-id="${esc(playlist.id)}">Open</button>
            <button class="gw-mini-btn gw-wildlist-library-share" type="button" data-playlist-id="${esc(playlist.id)}">Share</button>
          </div>
        </div>

      </section>
    `;
  }

  function openEmptyLibraryDialog() {
    ensureStyles();

    const modal = document.createElement("div");
    modal.className = "gw-playlist-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "gwEmptyWildlistsTitle");

    modal.innerHTML = `
      <div class="gw-playlist-modal gw-playlist-empty-dialog">
        <div class="gw-playlist-empty-mark" aria-hidden="true">W</div>
        <div class="gw-playlist-empty-title" id="gwEmptyWildlistsTitle">
          No Wildlists yet
        </div>
        <div class="gw-playlist-empty-copy">
          Create a Wildlist to save a collection on this device.
        </div>
        <div class="gw-playlist-dialog-actions">
          <button class="gw-mini-btn" id="gwEmptyWildlistsCloseBtn" type="button">Close</button>
          <button class="gw-mini-btn" id="gwWildlistLinksBtn" type="button">Manage shared links</button>
          <button class="gw-mini-btn gw-playlist-primary-btn" id="gwEmptyWildlistsCreateBtn" type="button">Create Wildlist</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const close = () => modal.remove();

    modal.querySelector("#gwEmptyWildlistsCloseBtn").onclick = close;
    modal.querySelector("#gwWildlistLinksBtn").onclick = manageLinks;
    modal.querySelector("#gwEmptyWildlistsCreateBtn").onclick = () => {
      close();
      openCreateMenu();
    };

    modal.onclick = (evt) => {
      if (evt.target === modal) close();
    };

    modal.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") close();
    });

    modal.querySelector("#gwEmptyWildlistsCreateBtn")?.focus();
  }

  function canShare() {
    if (!window.GridWildAPI?.getSessionToken?.()) {
      openThemedNotice("Sign in to share", "Wildlists stay on this device. Sign in to GridWild to create or manage links.");
      return false;
    }
    if (navigator.onLine === false) {
      openThemedNotice("You’re offline", "Reconnect to create or manage Wildlist links.");
      return false;
    }
    return true;
  }

  async function copyLink(token) {
    const link = window.GridWildLinks.create("wildlist", token);
    if (!window.GridWildLinks.parse(link)) throw new Error("No Wildlist link returned.");
    try {
      await navigator.clipboard.writeText(link);
      showPlaylistToast("Wildlist link copied.");
    } catch {
      prompt("Copy this Wildlist link", link);
    }
  }

  function publishedId(o) {
    const local = o.source === "party" || o.source === "draft" || o.draftId || o.source_observation_id;
    const id = o.inatObservationId || o.inat_observation_id || (!local && o.id);
    return /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(Number(id)) ? Number(id) : null;
  }

  // Recheck privacy on every open. Do not join public rows to the viewer's
  // cache, which may contain private locations and local draft images.
  async function publicFinds(ids) {
    const api = window.GridWildRecentINat;
    const byId = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      const rows = await api.fetchObservationBatch(batch, { fresh: true });
      for (const raw of rows) {
        if (!batch.includes(raw?.id) || !api.isOpenObservation(raw)) continue;
        const row = api.forDisplay(raw);
        row.uri = "https://www.inaturalist.org/observations/" + raw.id;
        byId.set(raw.id, row);
      }
    }
    return ids.map(id => byId.get(id)).filter(Boolean);
  }

  async function sharePlaylist(playlist) {
    if (!playlist || !canShare()) return;
    const rows = window.GridWildTripFinds.resolve(playlist.snapshotObservations || []);
    const ids = [...new Set(rows.map(publishedId).filter(Boolean))];
    const modal = openThemedDialog({
      title: "Share a Wildlist", mark: "↗",
      body: "Checking public iNaturalist observations…",
      primaryLabel: "Create and copy link",
      primaryBusyLabel: "Creating…",
      secondaryLabel: "Cancel",
      errorMessage: "Sharing is unavailable. Your Wildlist is still saved on this device.",
      onPrimary: async () => {
        const title = modal.querySelector("#gwWildlistPublicTitle").value.trim();
        const selected = [...modal.querySelectorAll("input:checked")].map(el => Number(el.value));
        copy.inert = true;
        try {
          const { token } = await window.GridWildAPI.wildlists("share", { title, ids: selected });
          if (modal.isConnected) await copyLink(token);
        } finally {
          copy.inert = false;
        }
      }
    });
    const create = modal.querySelector("[data-dialog-primary]");
    const copy = modal.querySelector(".gw-playlist-empty-copy");
    create.disabled = true;
    try {
      const finds = await publicFinds(ids);
      if (!modal.isConnected) return;
      if (!finds.length) {
        copy.textContent = "No public finds to share. Drafts, private or obscured observations and missing records are excluded.";
        return;
      }
      copy.innerHTML = `
        <label class="gw-custom-wildlist-field"><span>Public title</span>
          <input id="gwWildlistPublicTitle" maxlength="120" style="font-size:16px;margin-bottom:10px"
            value="${esc(playlist.title.slice(0, 120))}">
        </label>
        Anyone with the link can see this title and the selected public finds, including public locations.
        Edits and local deletion won’t change the link. Revoke it in My Wildlists → Manage shared links.
        <div class="gw-wildlist-choices">
          ${finds.map((o, i) => `
            <label><input type="checkbox" value="${o.id}" ${i < 200 ? "checked" : ""}>
            ${o.photo_square_url ? `<img src="${esc(o.photo_square_url)}" width="40" height="40" alt="" loading="lazy">` : ""}
            <span>${esc(getWildlistObsName(o))} · #${o.id}${o.observed_on ? " · " + esc(o.observed_on) : ""}</span></label>`).join("")}
        </div>`;
      const update = () => {
        const count = copy.querySelectorAll("input:checked").length;
        const excluded = rows.length - finds.length;
        modal.querySelector("[data-dialog-status]").textContent =
          `${count} selected${finds.length > 200 ? " (maximum 200)" : ""}` +
          (excluded ? ` · ${excluded} duplicate, private, unpublished or unavailable` : "");
        create.disabled = !copy.querySelector("#gwWildlistPublicTitle")?.value.trim() || !count || count > 200;
      };
      copy.oninput = update;
      update();
    } catch {
      copy.textContent = "Couldn’t verify public observations. Check your connection and try again.";
    }
  }

  async function manageLinks() {
    if (!canShare()) return;
    const modal = openThemedDialog({
      title: "Shared Wildlist links", body: "Loading links…", primaryLabel: "Done"
    });
    const copy = modal.querySelector(".gw-playlist-empty-copy");
    const status = modal.querySelector("[data-dialog-status]");
    try {
      const { links } = await window.GridWildAPI.wildlists("mine");
      if (!modal.isConnected) return;
      copy.textContent = links.length ? "Revoking a link stops future opens on every device." : "No active links.";
      const list = document.createElement("div");
      list.className = "gw-wildlist-choices";
      for (const link of links) {
        const row = document.createElement("div");
        row.innerHTML = `<span>${esc(link.title)} · ${esc(link.count)}<br>
          ${esc(new Date(link.createdAt).toLocaleString())}</span>
          <button class="gw-mini-btn" type="button">Copy</button>
          <button class="gw-mini-btn" type="button">Revoke</button>`;
        const [copyButton, revoke] = row.querySelectorAll("button");
        copyButton.onclick = () => copyLink(link.token);
        revoke.onclick = async () => {
          if (!confirm(`Stop sharing “${link.title}” through this link?`)) return;
          revoke.disabled = true;
          try {
            await window.GridWildAPI.wildlists("revoke", { token: link.token });
            row.remove();
            status.textContent = "Link revoked.";
            if (!list.childElementCount) copy.textContent = "No active links.";
          } catch {
            status.textContent = "Couldn’t revoke this link. Try again.";
            revoke.disabled = false;
          }
        };
        list.appendChild(row);
      }
      copy.appendChild(list);
    } catch {
      copy.textContent = "Couldn’t load your links. Check your connection and try again.";
    }
  }

  function getPlaylistCoverObs(observations, playlist = {}) {
    if (playlist.coverObsId) {
      const chosen = observations.find((o) => String(o.id) === String(playlist.coverObsId));
      if (chosen) return chosen;
    }

    return (
      observations.find((o) => o.photo_medium_url || o.photo_square_url || o.photo_url) ||
      observations[0] ||
      null
    );
  }

  function getPlaylistStats(observations) {
    const taxa = new Set();
    const dates = [];

    for (const o of observations || []) {
      const name = o.scientific_name || o.taxon || o.common_name;
      if (name) taxa.add(name);

      const raw = o.observed_on || o.created_at;
      const d = raw ? new Date(raw) : null;
      if (d && !Number.isNaN(d.getTime())) dates.push(d);
    }

    dates.sort((a, b) => a - b);

    const fmt = (d) =>
      d.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric"
      });

    let dateRange = "Unknown dates";
    if (dates.length === 1) {
      dateRange = fmt(dates[0]);
    } else if (dates.length > 1) {
      dateRange = `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}`;
    }

    return {
      nObs: observations.length,
      nTaxa: taxa.size,
      dateRange
    };
  }

  function initWildlistMiniMap(host, observations) {
    if (!host || !window.L) return;

    const cleanPointName = (value) => {
      const label = String(value || "").trim();
      if (!label || /^(unknown|unknown taxon|unknown organism)$/i.test(label)) {
        return "Observation needing ID";
      }
      return label;
    };

    const pts = observations
      .filter((o) => window.GridWildTripFinds.located(o) && !(o.source === "party" && !Number(o.lat) && !Number(o.lng)))
      .map((o) => ({
        lat: Number(o.lat),
        lng: Number(o.lng),
        name: cleanPointName(o.taxon || o.common_name || o.scientific_name)
      }));

    if (!pts.length) {
      host.innerHTML = `
      <div class="gw-muted" style="padding:12px;font-size:12px;">
        No mapped coordinates available for this Wildlist yet.
      </div>
    `;
      return;
    }

    host.innerHTML = "";

    const miniMap = L.map(host, {
      zoomControl: false,
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      tap: true
    });

    (
      window.createGridWildDefaultBaseLayer?.({ flavor: "light" }) ||
      window.createStreetBaseLayer?.() ||
      L.layerGroup()
    ).addTo(miniMap);

    const group = L.featureGroup();

    pts.forEach((p) => {
      L.circleMarker([p.lat, p.lng], {
        radius: 5,
        stroke: true,
        weight: 1,
        color: "#201711",
        fillColor: "#f0d18a",
        fillOpacity: 0.85
      })
        .bindPopup(esc(p.name))
        .addTo(group);
    });

    group.addTo(miniMap);

    const bounds = group.getBounds();
    miniMap.fitBounds(bounds.pad(0.25), {
      maxZoom: 18
    });

    // Draw approximate GridWild cells if helper exists
    if (typeof window.getCellKeyForLatLng === "function") {
      const seen = new Set();

      pts.forEach((p) => {
        const key = window.getCellKeyForLatLng(p.lat, p.lng);
        if (!key || seen.has(key)) return;
        seen.add(key);

        // Placeholder cell marker for now: circle around occupied grid cell.
        L.circle([p.lat, p.lng], {
          radius: 10,
          weight: 1,
          fillOpacity: 0.08
        }).addTo(miniMap);
      });
    }

    setTimeout(() => miniMap.invalidateSize(), 100);
  }

  window.addEventListener("gwAccountChanged", () => {
    document.querySelectorAll(".gw-playlist-backdrop").forEach(el => el.remove());
  });

  function openViewer(playlistId, shared = null) {
    ensureStyles();
    const playlist = shared || getById(playlistId);
    if (!playlist) {
      alert("Wildlist not found.");
      return;
    }

    const observations = shared ? shared.snapshotObservations :
      window.GridWildTripFinds.resolve(playlist.snapshotObservations || []);
    const coverObs = getPlaylistCoverObs(observations, playlist);
    const coverImg =
      coverObs?.photo_medium_url || coverObs?.photo_square_url || coverObs?.photo_url || "";
    const stats = getPlaylistStats(observations);

    const modal = document.createElement("div");
    modal.className = "gw-playlist-backdrop";
    modal.innerHTML = `
      <div class="gw-playlist-modal">
        <div style="
  position:relative;
  border-radius:20px;
  overflow:hidden;
  min-height:190px;
  background:rgba(0,0,0,0.35);
  margin-bottom:12px;
">
  ${
    coverImg
      ? `
    <img src="${esc(coverImg)}" style="
      position:absolute;
      inset:0;
      width:100%;
      height:100%;
      object-fit:cover;
      filter:saturate(1.08) contrast(1.03);
    ">
  `
      : ""
  }

  <div style="
    position:absolute;
    inset:0;
    background:
      linear-gradient(180deg, rgba(0,0,0,0.10), rgba(0,0,0,0.72)),
      radial-gradient(circle at 20% 10%, rgba(240,209,138,0.18), transparent 38%);
  "></div>

  <div style="
    position:relative;
    z-index:1;
    padding:16px;
    min-height:190px;
    box-sizing:border-box;
    display:flex;
    flex-direction:column;
    justify-content:space-between;
  ">
    <div style="display:flex;justify-content:flex-end;">
      <button class="gw-mini-btn" id="gwWildlistCloseBtn">Close</button>
    </div>

    <div>
      <div style="
        font-size:26px;
        line-height:1.05;
        font-weight:950;
        color:#ffe7a3;
        text-shadow:0 2px 12px rgba(0,0,0,0.85);
      ">
        ${esc(playlist.title)}
      </div>

      <div style="
        margin-top:6px;
        font-size:12px;
        font-weight:800;
        color:rgba(255,239,201,0.90);
        text-shadow:0 1px 8px rgba(0,0,0,0.8);
      ">
        ${shared ? "Shared Wildlist · Read only" : "Saved on this device"}
      </div>
    </div>
  </div>
</div>

<div class="gw-card" style="margin-bottom:12px;">
  <div class="gw-kpi-grid">
    <div class="gw-kpi">
      <div class="gw-kpi-k">Observations</div>
      <div class="gw-kpi-v">${stats.nObs.toLocaleString()}</div>
    </div>

    <div class="gw-kpi">
      <div class="gw-kpi-k">Taxa</div>
      <div class="gw-kpi-v">${stats.nTaxa.toLocaleString()}</div>
    </div>
  </div>


    <div class="gw-card" style="margin-bottom:12px;">
    <div class="gw-card-title">Observation Map</div>

    <div
        id="gwWildlistMiniMap"
        style="
        height:220px;
        border-radius:16px;
        overflow:hidden;
        border:1px solid rgba(215,183,116,0.18);
        background:rgba(0,0,0,0.22);
        "
    ></div>

    <div class="gw-muted" style="font-size:11px;margin-top:8px;">
        Observation points and approximate occupied GridWild cells.
    </div>
    </div>

  <div class="gw-muted" style="font-size:12px;margin-top:10px;">
    ${esc(stats.dateRange)}
  </div>
</div>

        ${
          playlist.description
            ? `
          <div class="gw-muted" style="font-size:13px;line-height:1.4;margin-top:8px;">
            ${esc(playlist.description)}
          </div>
        `
            : ""
        }

        ${shared ? "" : `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:12px;">
        <button class="gw-mini-btn" id="gwWildlistCopyLinkBtn">Share</button>
        <button class="gw-mini-btn" id="gwWildlistEditBtn">Edit</button>
        <button class="gw-mini-btn" id="gwWildlistDeleteBtn">Delete</button>
        </div>`}

        <div style="
          display:grid;
          grid-template-columns:repeat(auto-fill, minmax(135px, 1fr));
          gap:10px;
          margin-top:14px;
        ">
          ${observations.map((o, i) => renderObsTile(o, playlist.id, i, !!shared)).join("")}
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    setTimeout(() => {
      if (!modal.isConnected) return;
      initWildlistMiniMap(modal.querySelector("#gwWildlistMiniMap"), observations);
      if (shared) return;
      window.GridWildTripFinds.hydrate(observations, (i, url) => {
        const box = modal.querySelectorAll('.gw-wildlist-slide-tile')[i]?.firstElementChild;
        if (!box) return;
        const img = new Image(); img.src = url; img.style.cssText = 'width:100%;height:100%;object-fit:cover';
        box.replaceChildren(img);
      }, () => modal.isConnected);
    }, 80);

    modal.querySelectorAll(".gw-wildlist-slide-tile").forEach((tile) => {
      tile.onclick = (evt) => {
        evt.preventDefault();
        evt.stopPropagation();

        const i = Number(tile.dataset.index || 0);
        openSlideshow(playlist.id, i, shared);
      };
    });

    modal.querySelectorAll(".gw-set-cover-btn").forEach((btn) => {
      btn.onclick = (evt) => {
        evt.preventDefault();
        evt.stopPropagation();

        const updated = {
          ...playlist,
          coverObsId: btn.dataset.obsId
        };

        savePlaylist(updated);
        modal.remove();
        openViewer(playlist.id);
      };
    });

    modal.querySelector("#gwWildlistCloseBtn").onclick = () => modal.remove();

    modal.onclick = (evt) => {
      if (evt.target === modal) modal.remove();
    };
    if (shared) return;

    modal.querySelector("#gwWildlistCopyLinkBtn").onclick = () => sharePlaylist(playlist);

    modal.querySelector("#gwWildlistDeleteBtn").onclick = () => {
      if (!confirm(`Delete "${playlist.title}" from this device? Shared links stay active until revoked in Manage shared links.`)) return;
      deleteById(playlist.id);
      modal.remove();
      renderSummary();
    };

    modal.querySelector("#gwWildlistEditBtn").onclick = () => {
      modal.remove();
      openCustomBuilderFromPlaylist(playlist.id);
    };

  }

  function openSlideshow(playlistId, startIndex = 0, shared = null) {
    ensureStyles();

    const playlist = shared || getById(playlistId);
    if (!playlist) return;

    const observations = shared ? shared.snapshotObservations :
      window.GridWildTripFinds.resolve(playlist.snapshotObservations || []);
    if (!observations.length) return;

    let idx = Math.max(0, Math.min(startIndex, observations.length - 1));

    const modal = document.createElement("div");
    modal.className = "gw-playlist-backdrop";

    function render() {
      const o = observations[idx];
      const img = o.photo_medium_url || o.photo_square_url || o.photo_url || "";
      const name = o.taxon || o.common_name || o.scientific_name || "Unknown taxon";
      const sci = o.scientific_name || "";

      modal.innerHTML = `
      <div class="gw-playlist-modal" style="width:min(720px,96vw);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <button class="gw-mini-btn" id="gwSlidePrevBtn">‹ Prev</button>
          <div class="gw-muted" style="font-size:12px;text-align:center;">
            ${idx + 1} / ${observations.length}
          </div>
          <button class="gw-mini-btn" id="gwSlideNextBtn">Next ›</button>
        </div>

        <div style="
          margin-top:12px;
          border-radius:18px;
          overflow:hidden;
          background:rgba(0,0,0,0.35);
          min-height:280px;
          display:flex;
          align-items:center;
          justify-content:center;
        ">
          ${
            img
              ? `<img src="${esc(img)}" style="width:100%;max-height:62vh;object-fit:contain;">`
              : `<div class="gw-muted">No photo</div>`
          }
        </div>

        <div style="margin-top:12px;">
          <div style="font-size:20px;font-weight:950;color:#f0d18a;line-height:1.15;">
            ${esc(name)}
          </div>

          ${
            sci
              ? `
            <div class="gw-muted" style="font-size:13px;margin-top:3px;">
              <i>${esc(sci)}</i>
            </div>
          `
              : ""
          }

          <div class="gw-muted" style="font-size:12px;margin-top:6px;">
            ${esc(o.observed_on || "unknown date")}
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px;">
          ${
            o.uri
              ? `
            <a class="gw-mini-btn" href="${esc(o.uri)}" target="_blank" rel="noopener noreferrer" style="text-align:center;text-decoration:none;">
              Open iNaturalist
            </a>
          `
              : `<button class="gw-mini-btn" disabled>Open iNaturalist</button>`
          }

          <button class="gw-mini-btn" id="gwSlideCloseBtn">Close</button>
        </div>
      </div>
    `;

      modal.querySelector("#gwSlidePrevBtn").onclick = () => {
        idx = (idx - 1 + observations.length) % observations.length;
        render();
      };

      modal.querySelector("#gwSlideNextBtn").onclick = () => {
        idx = (idx + 1) % observations.length;
        render();
      };

      modal.querySelector("#gwSlideCloseBtn").onclick = () => modal.remove();
    }

    modal.onclick = (evt) => {
      if (evt.target === modal) modal.remove();
    };

    document.body.appendChild(modal);
    render();
    if (!shared) window.GridWildTripFinds.hydrate(observations, (i,url) => {
      observations[i].photo_medium_url = url;
      if (i === idx) render();
    }, () => modal.isConnected);

    window.addEventListener("keydown", function onKey(e) {
      if (!document.body.contains(modal)) {
        window.removeEventListener("keydown", onKey);
        return;
      }

      if (e.key === "ArrowLeft") {
        idx = (idx - 1 + observations.length) % observations.length;
        render();
      }

      if (e.key === "ArrowRight") {
        idx = (idx + 1) % observations.length;
        render();
      }

      if (e.key === "Escape") {
        modal.remove();
        window.removeEventListener("keydown", onKey);
      }
    });
  }

  function renderObsTile(o, playlistId = "", index = 0, readOnly = false) {
    const img = o.photo_medium_url || o.photo_square_url || o.photo_url || "";
    const name = o.taxon || o.common_name || o.scientific_name || "Unknown taxon";

    return `
    <div
      class="gw-card gw-wildlist-slide-tile"
      data-playlist-id="${esc(playlistId)}"
      data-index="${esc(index)}"
      style="margin:0;padding:8px;text-align:left;cursor:pointer;border-radius:16px;"
    >
      <div style="
        aspect-ratio:1/1;
        border-radius:12px;
        overflow:hidden;
        background:rgba(0,0,0,0.22);
        display:flex;
        align-items:center;
        justify-content:center;
        margin-bottom:8px;
      ">
        ${
          img
            ? `<img src="${esc(img)}" style="width:100%;height:100%;object-fit:cover;">`
            : `<span class="gw-muted">No photo</span>`
        }
      </div>

      <div style="font-weight:900;font-size:12px;line-height:1.2;color:#efe6d3;">
        ${esc(name)}
      </div>

      <div class="gw-muted" style="font-size:10px;margin-top:3px;">
        ${esc(o.observed_on || "unknown date")}
      </div>

      ${readOnly ? "" : `<button
        class="gw-mini-btn gw-set-cover-btn"
        type="button"
        data-obs-id="${esc(o.id)}"
        style="margin-top:7px;width:100%;padding:6px 7px;font-size:10px;"
      >
        Set Cover
      </button>`}
    </div>
  `;
  }

  async function openLink(token) {
    const modal = openThemedDialog({
      title: "Shared Wildlist", body: "Checking public observations…", primaryLabel: "Close"
    });
    const copy = modal.querySelector(".gw-playlist-empty-copy");
    try {
      const { title, ids } = await window.GridWildAPI.wildlists("get", { token });
      if (!modal.isConnected) return;
      const finds = await publicFinds(ids);
      if (!modal.isConnected) return;
      if (!finds.length) {
        copy.textContent = "None of these observations are currently public.";
        return;
      }
      modal.remove();
      openViewer(token, {
        id: token, title, snapshotObservations: finds,
        description: finds.length < ids.length ? "Some finds are no longer public or available." : ""
      });
    } catch (err) {
      copy.textContent = err.status === 404
        ? "This Wildlist link is unavailable or has been revoked."
        : "Couldn’t load this Wildlist. Check your connection and try again.";
    }
  }

  let handledLink = false;
  function handlePlaylistFromUrl() {
    if (handledLink) return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("wildlist");
    if (token) {
      handledLink = true;
      const start = () => openLink(token);
      if (window.__gwState?.bootstrapReady) start();
      else window.addEventListener("gwBootstrapReady", start, { once: true });
      return;
    }
    const id = params.get("gw_playlist");
    if (!id) return;

    handledLink = true;
    setTimeout(() => {
      if (getById(id)) openViewer(id);
      else openThemedNotice("Device-only Wildlist", "This older link works on the original device. Ask the owner for a new shared link.");
    }, 300);
  }

  function addObservationToWildlist(obsId) {
    const obs = getRecentObs().find((o) => String(o.id) === String(obsId));

    if (!obs) {
      showPlaylistToast("Observation not found in recent cache.");
      return;
    }

    const all = loadAll();
    const contains = (list) =>
      list.observationIds?.some((id) => String(id) === String(obs.id)) ||
      list.snapshotObservations?.some((entry) => String(entry.id) === String(obs.id));

    function add(list) {
      const saved = savePlaylist({
        ...list,
        observationIds: [...(list.observationIds || []), obs.id],
        snapshotObservations: [...(list.snapshotObservations || []), compactObs(obs)]
      });

      renderSummary();
      return saved;
    }

    const errorMessage = "Couldn’t save this Wildlist. Check your device storage and try again.";
    if (!all.length) {
      // Preserve the one-tap first Wildlist.
      try {
        const saved = add({ title: "Custom Wildlist" });
        showPlaylistToast(`Added to new Wildlist: ${saved.title}`);
      } catch {
        openThemedNotice("Wildlist not saved", errorMessage);
      }
      return;
    }

    ensureStyles();
    const dialog = document.createElement("dialog");
    dialog.className = "gw-playlist-modal gw-wildlist-picker";
    dialog.setAttribute("aria-labelledby", "gwWildlistPickerTitle");
    dialog.innerHTML = `
      <form>
        <div class="gw-wildlist-library-title" id="gwWildlistPickerTitle">Add to Wildlist</div>
        <div class="gw-wildlist-library-sub">
          ${esc([getWildlistObsName(obs), obs.observed_on].filter(Boolean).join(" · "))}
        </div>
        <div class="gw-wildlist-options">
          ${all.map((list, index) => {
            const added = contains(list);
            const count = list.snapshotObservations?.length ?? list.observationIds?.length ?? 0;
            return `
              <button type="button" class="gw-wildlist-library-item" data-list-index="${index}" ${added ? "disabled" : ""}>
                <span>
                  <span class="gw-wildlist-library-name">${esc(list.title)}</span><br>
                  <span class="gw-wildlist-library-meta">${count.toLocaleString()} observation${count === 1 ? "" : "s"}</span>
                </span>
                ${added ? "<span>✓ Already added</span>" : '<span aria-hidden="true">＋</span>'}
              </button>`;
          }).join("")}
        </div>
        <div hidden data-new-list>
          <label class="gw-custom-wildlist-field">
            <span>Wildlist title</span>
            <input name="listTitle" placeholder="Custom Wildlist" autocomplete="off">
          </label>
        </div>
        <div class="gw-playlist-dialog-status" role="status"></div>
        <div class="gw-playlist-dialog-actions">
          <button class="gw-mini-btn" type="button" data-cancel>Cancel</button>
          <button class="gw-mini-btn gw-playlist-primary-btn" type="submit">New Wildlist</button>
        </div>
      </form>
    `;

    const form = dialog.querySelector("form");
    const newList = form.querySelector("[data-new-list]");
    const status = form.querySelector('[role="status"]');
    function finish(list) {
      try {
        const saved = add(list);
        dialog.close();
        showPlaylistToast(`Added to ${saved.title}.`);
      } catch {
        status.textContent = errorMessage;
      }
    }

    form.querySelectorAll("[data-list-index]").forEach((button) => {
      button.onclick = () => {
        // A second tab may have changed the list while the picker was open.
        const list = getById(all[button.dataset.listIndex].id);
        if (!list || contains(list)) {
          button.disabled = true;
          status.textContent = list ? "Already in this Wildlist." : "This Wildlist no longer exists.";
          return;
        }
        finish(list);
      };
    });
    form.onsubmit = (event) => {
      event.preventDefault();
      const title = form.elements.listTitle;
      if (newList.hidden) {
        form.querySelector(".gw-wildlist-options").remove();
        form.querySelector("#gwWildlistPickerTitle").textContent = "New Wildlist";
        status.textContent = "";
        newList.hidden = false;
        form.querySelector('[type="submit"]').textContent = "Create & add";
        title.focus();
        return;
      }
      finish({ title: title.value.trim() || "Custom Wildlist" });
    };
    form.querySelector("[data-cancel]").onclick = () => dialog.close();
    dialog.onclick = (event) => {
      if (event.target === dialog) dialog.close();
    };
    dialog.onclose = () => dialog.remove();
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function createFromObservations(observations, options = {}) {
    const selected = Array.isArray(observations) ? observations.filter(Boolean) : [];

    if (!selected.length) {
      alert("No observations selected for this Wildlist.");
      return null;
    }

    const playlist = savePlaylist({
      title: options.title || "Activity Wildlist",
      description: options.description || "",
      mode: options.mode || "activity",
      template: options.template || null,
      observationIds: selected.map((o) => o.id),
      snapshotObservations: selected.map(compactObs),
      source: options.source || null,
      sourceParty: options.sourceParty || null,
      coverObsId:
        options.coverObsId ||
        selected.find((o) => o.photo_medium_url || o.photo_square_url || o.photo_url)?.id ||
        null
    });

    renderSummary();

    if (options.open !== false) {
      openViewer(playlist.id);
    }

    return playlist;
  }

  function bindButtons(root = document) {
    root.querySelector("#gwCreateWildlistBtn")?.addEventListener("click", openCreateMenu);
    root.querySelector("#gwOpenWildlistsBtn")?.addEventListener("click", openLibrary);
  }

  window.GridWildPlaylists = {
    loadAll,
    savePlaylist,
    getById,
    deleteById,
    renderSummary,
    bindButtons,
    handlePlaylistFromUrl,
    openLink,
    openViewer,
    openCreateMenu,
    openLibrary,
    buildTemplatePlaylist,
    openCustomBuilder,
    openCustomBuilderFromPlaylist,
    addObservationToWildlist,
    createFromObservations,
    createFromParty,
    openSlideshow,
    buildTemplatePlaylistWithFilters,
    openRecentPartyWildlist,
    openPartyWildlistPlaceholder
  };
})();
