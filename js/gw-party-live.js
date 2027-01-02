// -----------------------------------------------------------------------------
// GridWild Party Live Data Bridge
// -----------------------------------------------------------------------------

(function () {
  const PARTY_POLL_INTERVAL_MS = 15000;
  const NEARBY_PARTIES_REFRESH_MS = 30000;
  const PARTY_HISTORY_REFRESH_MS = 60000;
  const CLOSED_HISTORY_REFRESH_MS = 300000;
  const SOLO_ROUTE_REFRESH_MS = 60000;
  const PRIVATE_WALK_INTERVAL_MS = 60000;
  const LIVE_RECONCILE_MS = 120000;

  const OPEN_REUSE_MS = 2000;
  let pendingRefresh = null;
  let recentRefresh = null;
  let privateWalkCheck = null;
  let refreshVersion = 0;
  let lastNearbyPartiesLoadedAt = 0;
  let lastPartyHistoryLoadedAt = 0;
  let lastRouteLoadedAt = 0;
  let lastViewer;
  let routeRequest = 0;

  // Reconcile again after actual loss of connectivity. Quick camera returns
  // also bootstrap the account, but needn't reload every list each time.
  window.addEventListener("offline", () => {
    invalidateRefresh();
    lastNearbyPartiesLoadedAt = lastPartyHistoryLoadedAt = lastRouteLoadedAt = 0;
  });

  function invalidateRefresh() {
    pendingRefresh = recentRefresh = privateWalkCheck = null;
    refreshVersion++;
  }
  window.addEventListener("gwAccountChanged", () => {
    invalidateRefresh();
    window.GridWildRouteSync?.clear();
  });

  function getActivePartyId() {
    window.__gwState = window.__gwState || {};

    if ("activePartyId" in window.__gwState) {
      return window.__gwState.activePartyId || null;
    }

    return window.__gwState.party?.id || null;
  }

  function isOptimisticPartyId(id) {
    return String(id || "").startsWith("pending_party_");
  }

  // Route pages arrive in ID order. The GPS filter needs capture order even
  // when the full Party module is still loading at startup.
  function compareRoutePoints(a, b) {
    return (Date.parse(a.t || a.created_at || "") || 0) - (Date.parse(b.t || b.created_at || "") || 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }

  function playerId() {
    return window.GridWildAPI?.getPlayerId?.() || window.__gwState?.player?.id || null;
  }

  function playerDisplayName() {
    return window.__gwState?.player?.display_name || window.__gwUser?.username || "You";
  }

  function isOnlineGameplayReady() {
    return window.GridWildOnline?.isReady?.() === true || window.__gwState?.bootstrapReady === true;
  }

  function currentPartySnapshot() {
    return {
      party: window.__gwState?.party || null,
      members: window.__gwState?.partyMembers || [],
      events: window.__gwState?.partyEvents || [],
      evidence: window.__gwState?.partyEvidence || []
    };
  }

  function dispatchActivePartyChanged(id, extra = {}) {
    window.dispatchEvent(
      new CustomEvent("gwActivePartyChanged", {
        detail: { id: id || null, ...extra }
      })
    );
  }

  function lowerGuildSheetForPartyHud() {
    const guildSheet = document.getElementById("sheetCommunity");
    if (!guildSheet?.classList?.contains("is-open")) return;

    if (typeof window.GridWildSheets?.close === "function") {
      window.GridWildSheets.close("community");
      return;
    }

    guildSheet.classList.remove("is-open");
    document.getElementById("btnCommunity")?.classList?.remove("is-active");
    document.getElementById("gwBackdrop")?.classList?.remove("is-open");
  }

  function setActivePartyId(id, { synced = false, fromRefresh = false } = {}) {
    const previous = getActivePartyId();
    if (!fromRefresh) invalidateRefresh();
    if (!id || (previous && previous !== id)) window.GridWildRouteSync?.clear();
    window.__gwState = window.__gwState || {};
    window.__gwState.activePartyId = id || null;

    if (!id) {
      lastRouteLoadedAt = 0;
      routeRequest++;
      window.__gwState.party = null;
      window.__gwState.partyMembers = [];
      window.__gwState.partyEvents = [];
      window.__gwState.partyEvidence = [];
      window.__gwState.partyProgress = 0;
      window.__gwState.partyRoute = [];
      window.__gwState.partyRoutePartyId = null;
    }

    let sync;
    // A refresh describes this device's view. It must never clear a newer
    // party another device activated while this one was disconnected.
    if (!fromRefresh && !synced && isOnlineGameplayReady() &&
        (id || (previous && !isOptimisticPartyId(previous)))) {
      sync = window.GridWildAPI?.setActiveParty?.(id || null, previous).catch((err) => {
        if (!window.GridWildOnline?.isUnavailableError?.(err)) {
          console.warn("Could not sync active party state:", err);
        }
      });
    }

    dispatchActivePartyChanged(window.__gwState.activePartyId);
    return sync;
  }

  function applyOptimisticParty(form = {}) {
    invalidateRefresh();
    window.GridWildRouteSync?.clear();
    window.__gwState = window.__gwState || {};

    const id = `pending_party_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const now = new Date().toISOString();
    const name = form.title || form.name || "Field Party";
    const currentPlayerId = playerId();
    const currentPlayerName = playerDisplayName();
    const durationMinutes = Number(form.durationMinutes || 60);
    const target = Number(form.target || 10);
    const lat = Number(form.resolvedLocation?.lat);
    const lng = Number(form.resolvedLocation?.lng);
    const hasLocation = Number.isFinite(lat) && Number.isFinite(lng);

    const party = {
      id,
      name,
      title: name,
      status: "starting",
      visibility: form.visibility || "public",
      created_by: currentPlayerId,
      created_at: now,
      starts_at: now,
      duration_minutes: Number.isFinite(durationMinutes) ? durationMinutes : 60,
      target: Number.isFinite(target) ? target : 10,
      member_count: 1,
      linked_quest_id: form.linkedQuestId || null,
      linked_quest_title: form.linkedQuestTitle || "",
      location_mode: form.locationMode || "anywhere",
      location_user_id: form.locationUserId || null,
      location_label: form.locationLabel || form.resolvedLocation?.label || null,
      location_config: {
        locationMode: form.locationMode || "anywhere",
        locationUserId: form.locationUserId || null,
        location: form.location || null,
        resolvedLocation: form.resolvedLocation || null
      },
      lat: hasLocation ? lat : null,
      lng: hasLocation ? lng : null,
      pending: true,
      _optimistic: true
    };

    window.__gwState.activePartyId = id;
    window.__gwState.party = party;
    window.__gwState.partyMembers = [
      {
        id: `${id}_member_self`,
        party_id: id,
        player_id: currentPlayerId,
        role: "leader",
        joined_at: now,
        _optimistic: true,
        players: {
          id: currentPlayerId,
          display_name: currentPlayerName,
          wildpoints: window.__gwState?.player?.wildpoints || 0
        }
      }
    ];
    window.__gwState.partyEvents = [
      {
        id: `${id}_event_starting`,
        party_id: id,
        player_id: currentPlayerId,
        event_type: "party_created",
        payload: { optimistic: true },
        created_at: now,
        _optimistic: true
      }
    ];
    window.__gwState.partyEvidence = [];
    window.__gwState.partyProgress = 0;
    window.__gwState.partyRoute = hasLocation
      ? [
          {
            id: `${id}_route_start`,
            party_id: id,
            player_id: currentPlayerId,
            lat,
            lng,
            accuracy_meters: Number.isFinite(Number(form.resolvedLocation?.accuracyMeters))
              ? Number(form.resolvedLocation.accuracyMeters)
              : null,
            created_at: now,
            _optimistic: true
          }
        ]
      : [];
    window.__gwState.partyRoutePartyId = id;

    dispatchActivePartyChanged(id, { optimistic: true, party });
    window.dispatchEvent(new CustomEvent("gwPartiesChanged", { detail: { optimistic: true } }));
    window.GridWildParty?.scheduleActivePartyHudRender?.();
    window.GridWildParty?.refreshMapBeacon?.();
    refreshPartySheet();
    lowerGuildSheetForPartyHud();

    return { id, party };
  }

  function clearOptimisticParty(id) {
    if (!id || !isOptimisticPartyId(id)) return;
    if (String(getActivePartyId() || "") !== String(id)) return;

    window.__gwState = window.__gwState || {};
    window.__gwState.activePartyId = null;
    window.__gwState.party = null;
    window.__gwState.partyMembers = [];
    window.__gwState.partyEvents = [];
    window.__gwState.partyEvidence = [];
    window.__gwState.partyProgress = 0;
    window.__gwState.partyRoute = [];
    window.__gwState.partyRoutePartyId = null;

    dispatchActivePartyChanged(null, { optimisticCleared: true });
    window.dispatchEvent(
      new CustomEvent("gwPartiesChanged", { detail: { optimisticCleared: true } })
    );
    window.GridWildParty?.scheduleActivePartyHudRender?.();
    window.GridWildParty?.refreshMapBeacon?.();
    refreshPartySheet();
  }

  function promoteOptimisticParty(optimisticId, dbParty) {
    if (!optimisticId || !isOptimisticPartyId(optimisticId) || !dbParty?.id) return;
    if (String(getActivePartyId() || "") !== String(optimisticId)) return;

    window.__gwState = window.__gwState || {};
    const previousParty = window.__gwState.party || {};

    window.__gwState.party = {
      ...previousParty,
      ...dbParty,
      id: dbParty.id,
      name: dbParty.name || previousParty.name || previousParty.title || "Field Party",
      title: dbParty.name || previousParty.title || previousParty.name || "Field Party",
      location_config: dbParty.location_config || previousParty.location_config || null,
      location_mode: dbParty.location_mode || previousParty.location_mode || "anywhere",
      location_label: dbParty.location_label || previousParty.location_label || null,
      lat: dbParty.lat ?? previousParty.lat ?? null,
      lng: dbParty.lng ?? previousParty.lng ?? null,
      pending: false,
      _optimistic: false
    };

    window.__gwState.partyMembers = (window.__gwState.partyMembers || []).map((row) => ({
      ...row,
      party_id: dbParty.id,
      _optimistic: false
    }));
    window.__gwState.partyEvents = (window.__gwState.partyEvents || []).map((row) => ({
      ...row,
      party_id: dbParty.id,
      _optimistic: false
    }));
    window.__gwState.partyRoute = (window.__gwState.partyRoute || []).map((row) => ({
      ...row,
      party_id: dbParty.id,
      _optimistic: false
    }));
    window.__gwState.partyRoutePartyId = dbParty.id;
  }

  function refreshKey() {
    return [playerId(), getActivePartyId()].join(":");
  }

  function partyControlsOpen() {
    return coverPartyId || document.getElementById("sheetCommunity")?.classList?.contains("is-open");
  }

  // Only an authoritative roster can slow the HUD. Discard stale checks,
  // and return to normal timing for the last minute and while using Party.
  function privateWalkInterval(id = getActivePartyId()) {
    if (!id || !privateWalkCheck || id !== getActivePartyId() || privateWalkCheck.key !== refreshKey() ||
        partyControlsOpen()) return 0;
    const { party, partyMembers } = window.__gwState;
    if (party?.id !== id || party.status !== "active" || party.visibility !== "private" ||
        partyMembers?.length !== 1 || partyMembers[0].player_id !== playerId()) return 0;
    const now = Date.now();
    const age = now - privateWalkCheck.at;
    const refreshMs = window.GridWildLive?.healthy() ? LIVE_RECONCILE_MS : PRIVATE_WALK_INTERVAL_MS;
    if (age < 0 || age > refreshMs + PARTY_POLL_INTERVAL_MS) return 0;
    const duration = Number(party.duration_minutes) * 60000;
    const start = Date.parse(party.starts_at || party.created_at);
    if (start > now || (duration > 0 && start + duration <= now + PRIVATE_WALK_INTERVAL_MS)) return 0;
    return PRIVATE_WALK_INTERVAL_MS;
  }

  // On wake the bootstrap, sheet and poller can all ask for the same data.
  // Only passive opens reuse a completed request. Writes must see new data.
  async function loadParty(options = {}) {
    const key = refreshKey();
    const pending = pendingRefresh;
    const passive = options.passive || options.automatic;
    const forced = options.forceNearby || options.forceHistory || options.recapId || options.afterWrite;
    // A burst of saved finds needs one trailing read after the latest write.
    // Never join a mutation to a poll that may predate it.
    if (options.afterWrite && pending?.key === key && pending.options.afterWrite) {
      const version = refreshVersion;
      pending.trailing ??= pending.promise.then(() =>
        version === refreshVersion && key === refreshKey() ? loadParty(options) : null);
      return pending.trailing;
    }
    if (pending?.key === key && (passive || !pending.passive) &&
        !options.afterWrite && !options.recapId &&
        (!options.forceNearby || pending.options.forceNearby) &&
        (!options.forceHistory || pending.options.forceHistory)) {
      return pending.recap ? pending.promise.then(currentPartySnapshot) : pending.promise;
    }
    if (!forced && options.passive && recentRefresh?.key === key &&
        Date.now() - recentRefresh.at < OPEN_REUSE_MS) return currentPartySnapshot();
    if (!forced && options.automatic && !options.passive) {
      const interval = privateWalkInterval();
      // Use request start times. Small timer jitter shouldn't cost another tick.
      if (interval && Date.now() - privateWalkCheck.at < interval - 1000) return currentPartySnapshot();
    }

    const version = ++refreshVersion;
    recentRefresh = null;
    const promise = loadPartyNow(options, version).finally(() => {
      if (pendingRefresh?.promise === promise) pendingRefresh = null;
    });
    pendingRefresh = { key, promise, passive, options, recap: !!options.recapId };
    return promise;
  }

  async function loadPartyNow(options, version) {
    try {
      const activeId = getActivePartyId();
      if (isOptimisticPartyId(activeId)) {
        return currentPartySnapshot();
      }

      if (!isOnlineGameplayReady()) {
        return currentPartySnapshot();
      }

      const viewer = playerId();
      if (viewer !== lastViewer) {
        lastViewer = viewer;
        window.GridWildRouteSync?.clear();
        lastNearbyPartiesLoadedAt = lastPartyHistoryLoadedAt = lastRouteLoadedAt = 0;
        routeRequest++;
        window.__gwState.partyRoute = [];
        window.__gwState.partyRoutePartyId = null;
        window.__gwState.nearbyParties = [];
        window.__gwState.partyHistory = [];
        window.__gwState.partySnapshotsById = {};
      }
      const stale = () => version !== refreshVersion || viewer !== playerId();
      const now = Date.now();
      const quiet = options.automatic && !partyControlsOpen();
      const shouldRefreshNearby = options.forceNearby || !lastNearbyPartiesLoadedAt ||
        now - lastNearbyPartiesLoadedAt >= NEARBY_PARTIES_REFRESH_MS;
      const historyDue = options.forceHistory || !lastPartyHistoryLoadedAt ||
        now - lastPartyHistoryLoadedAt >= (quiet ? CLOSED_HISTORY_REFRESH_MS : PARTY_HISTORY_REFRESH_MS);
      const routeDue = !quiet || !activeId || (!options.passive && privateWalkInterval(activeId) > 0) ||
        window.__gwState.partyRoutePartyId !== activeId ||
        !lastRouteLoadedAt || now - lastRouteLoadedAt >= SOLO_ROUTE_REFRESH_MS;
      const routeAtStart = window.__gwState.partyRoute;
      const recapId = !activeId && options.recapId;
      const sync = !recapId && viewer ? window.GridWildRouteSync : null;
      const routeSync = sync?.request(viewer, activeId);
      let data;
      try {
        data = await window.GridWildAPI.getParty(recapId || activeId || null, {
          live: !recapId, nearby: shouldRefreshNearby, history: historyDue,
          route: recapId ? "recap" : routeDue ? "live" : "shared",
          ...(routeSync ? { route_sync: routeSync } : {})
        });
      } catch (err) {
        if (![403, 404].includes(err.status)) throw err;
        data = { party: null, members: [], events: [] };
        if (!stale() && !recapId && !activeId && !getActivePartyId())
          setActivePartyId(null, { fromRefresh: true });
      }
      if (stale()) return null;
      if (options.automatic && !window.GridWildPolling.active()) return currentPartySnapshot();
      let partyEndedDuringLoad = false;
      // A final recap is historical, even if a lagging server still says active.
      let party = recapId ? null : data?.party || null;

      const currentActiveId = getActivePartyId();
      if (activeId && String(currentActiveId || "") !== String(activeId)) {
        return data;
      }

      if (!activeId && currentActiveId) {
        return data;
      }

      // A public party remains readable after leaving. A stale active pointer
      // must never reactivate it without a membership.
      const left =
        party &&
        viewer &&
        Array.isArray(data.members) &&
        !data.members.some((m) => m.player_id === viewer && m.party_id === party.id);
      if ((activeId && !party) || party?.status === "ended" || left) {
        partyEndedDuringLoad = party?.status === "ended";
        if (partyEndedDuringLoad) window.GridWildAlerts?.partyFinished(party.id);
        if (activeId && coverPartyId === activeId) {
          document.getElementById("gwPartyCoverRoot")?.querySelector("[data-party-close]")?.click();
        }
        setActivePartyId(null, { fromRefresh: true });
        party = null;
      }

      window.__gwState = window.__gwState || {};
      const partyId = party?.id || null;
      const rowBelongsToParty = (row) =>
        partyId && String(row?.party_id || row?.partyId || "") === String(partyId);
      const scopedMembers = partyId ? (data.members || []).filter(rowBelongsToParty) : [];
      const scopedEvents = partyId ? (data.events || []).filter(rowBelongsToParty) : [];
      const scopedEvidence = partyId ? (data.evidence || []).filter(rowBelongsToParty) : [];

      window.__gwState.party = party;
      window.__gwState.partyMembers = scopedMembers;
      window.__gwState.partyEvents = scopedEvents;
      window.__gwState.partyEvidence = scopedEvidence;
      window.__gwState.partyProgress = scopedEvidence.filter(
        (row) => row?.status !== "excluded"
      ).length;

      const routeChanged = window.__gwState.partyRoutePartyId === partyId &&
        routeAtStart !== window.__gwState.partyRoute;
      if (!partyId || window.__gwState.partyRoutePartyId !== partyId) {
        window.GridWildRouteSync?.clear();
        window.__gwState.partyRoute = [];
        window.__gwState.partyRoutePartyId = partyId;
        lastRouteLoadedAt = 0;
        routeRequest++;
      }

      if (partyId && !getActivePartyId()) setActivePartyId(partyId, { fromRefresh: true });
      if (coverPartyId === partyId && partyId) window.GridWildParty?.refreshOpenCover?.(partyId);
      // The sole walker's points are already in the local route and outbox.
      // A join restores shared timing on this same refresh.
      const solo = viewer && scopedMembers.length === 1 && scopedMembers[0].player_id === viewer;
      privateWalkCheck = solo && party.status === "active" && party.visibility === "private" &&
        !isOptimisticPartyId(partyId) ? { key: refreshKey(), at: now } : null;
      if (partyId && (routeDue || !solo)) {
        const request = ++routeRequest;
        const bundled = Array.isArray(data.extras?.route);
        const previousRoute = window.__gwState.partyRoute;
        const current = () => request === routeRequest && !stale() && partyId === getActivePartyId();
        const canApply = () => current() && (!bundled || !routeChanged) &&
          previousRoute === window.__gwState.partyRoute;
        try {
          const routeData = bundled ? data.extras : await window.GridWildAPI.getPartyRoute(partyId, routeSync);
          const prepared = sync && canApply()
            ? await sync.prepare(viewer, partyId, routeData, previousRoute, canApply) : null;
          if (!current()) return data;
          // A write receipt replaces the array. Never roll back a confirmed
          // batch with a snapshot requested before that write completed.
          if (canApply()) {
            if (!prepared?.unchanged) {
              const rows = prepared?.rows ?? (routeData.route || []).filter(
                (row) => !row?.party_id || String(row.party_id) === String(partyId)
              );
              window.__gwState.partyRoute =
                window.GridWildParty?.mergeRouteRowsWithOutbox?.(rows, partyId) ?? rows.sort(compareRoutePoints);
              prepared?.commit(window.__gwState.partyRoute);
            }
            lastRouteLoadedAt = Date.now();
          } else {
            lastRouteLoadedAt = 0;
          }
        } catch (err) {
          console.warn("Could not load party route:", err);
          if (current()) {
            lastRouteLoadedAt = 0;
            if ([403, 404].includes(err.status)) {
              window.__gwState.partyRoute = [];
              sync?.clear();
            } else if (!err.status && !window.GridWildOnline?.isUnavailableError?.(err)) {
              // Reject a malformed page and re-establish a complete baseline.
              sync?.clear();
            }
          }
        }
      }

      if (stale() || partyId !== getActivePartyId()) return data;
      if (options.automatic && !window.GridWildPolling.active()) return data;
      if (shouldRefreshNearby || partyEndedDuringLoad || left) {
        try {
          const nearby = data.extras?.nearby ?? (await window.GridWildAPI.getNearbyParties()).parties;
          if (stale() || partyId !== getActivePartyId()) return data;
          window.__gwState.nearbyParties = nearby || [];
          lastNearbyPartiesLoadedAt = Date.now();
        } catch (err) {
          console.warn("Could not load nearby parties:", err);
          // Keep the last successful list during a transient network error.
        }
      }

      if (stale() || partyId !== getActivePartyId()) return data;
      if ((historyDue || partyEndedDuringLoad) && (!options.automatic || window.GridWildPolling.active()))
        try {
          const history = data.extras?.history ?? (await window.GridWildAPI?.getPartyHistory?.(25))?.parties;
          if (stale() || partyId !== getActivePartyId()) return data;
          window.__gwState.partyHistory = history || [];
          lastPartyHistoryLoadedAt = Date.now();
        } catch (err) {
          console.warn("Could not load party history:", err);
          window.__gwState.partyHistory = window.__gwState.partyHistory || [];
        }

      if (stale() || partyId !== getActivePartyId()) return data;
      recentRefresh = { key: refreshKey(), at: Date.now() };
      window.dispatchEvent(new CustomEvent("gwPartiesChanged"));

      return data;
    } catch (err) {
      if (version === refreshVersion) privateWalkCheck = null;
      if (
        !window.GridWildOnline?.isUnavailableError?.(err) &&
        !/GridWild login expired on this device/i.test(err?.message || "")
      ) {
        console.error("Failed to load party:", err);
      }
      return null;
    }
  }

  function renderPartyHtml() {
    const party = window.__gwState?.party;
    const members = window.__gwState?.partyMembers || [];

    if (!party) {
      return `
        <div class="gw-card">
          <div class="gw-card-title">Party</div>
          <div class="gw-muted">You are not in a party.</div>
          <button class="gw-mini-btn" id="gwCreatePartyBtn">
            Create Party
            </button>
            <div style="margin-top:10px;">
            <input
                id="gwJoinPartyInput"
                placeholder="Enter Party ID"
                style="width:100%;padding:6px;border-radius:6px;margin-bottom:6px;"
            />
            <button class="gw-mini-btn" id="gwJoinPartyBtn">
                Join Party
            </button>
            </div>

        </div>
      `;
    }

    return `
      <div class="gw-card">
        <div class="gw-card-title">${party.name}</div>
        <div class="gw-muted" style="font-size:12px;">
          Party ID: ${party.id}
        </div>
      </div>

      <div class="gw-card">
        <div class="gw-card-title">Members</div>
        <div class="gw-list">
          ${members
            .map(
              (m) => `
            <div class="gw-rowline">
              <span>${m.players?.display_name || "Unknown"}</span>
              <span class="gw-muted">
                ${m.role} · 🍃 ${m.players?.wildpoints ?? 0}
              </span>
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `;
  }

  function bindPartyControls() {
    const createBtn = document.getElementById("gwCreatePartyBtn");
    if (createBtn) {
      createBtn.onclick = async () => {
        try {
          const owner = playerId();
          const result = await window.GridWildAPI.createParty("Field Party", null, { activate: true });
          if (owner !== playerId()) return;

          if (result?.party?.id) {
            setActivePartyId(result.party.id, { synced: result.activated === true });
            lowerGuildSheetForPartyHud();
          }

          await loadParty();
          refreshPartySheet();
          window.GridWildParty?.refreshMapBeacon?.();
        } catch (err) {
          console.error("Could not create party:", err);
          alert(`Could not create party: ${err.message}`);
        }
      };
    }

    const copyBtn = document.getElementById("gwCopyPartyIdBtn");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const id = window.__gwState?.party?.id;
        if (!id) return;

        await navigator.clipboard.writeText(id);
        alert("Party ID copied");
      };
    }

    const joinBtn = document.getElementById("gwJoinPartyBtn");

    if (joinBtn) {
      joinBtn.onclick = async () => {
        const id = document.getElementById("gwJoinPartyInput").value.trim();
        if (!id) return;
        if (window.GridWildPartyInvites?.openLink(id)) return;

        try {
          await window.GridWildAPI.joinParty(id);

          setActivePartyId(id);

          await loadParty();
          refreshPartySheet();

          window.GridWildParty?.refreshMapBeacon?.();
        } catch (err) {
          alert("Could not join party");
          console.error(err);
        }
      };
    }
  }

  function refreshPartySheet() {
    const statusContainer = document.getElementById("gwPartyLiveStatus");
    const bodyContainer = document.getElementById("gwPartySheetBody");

    if (!bodyContainer) return;

    if (statusContainer) {
      statusContainer.innerHTML = renderPartyHtml();
      bindPartyControls();
    }

    // Render / refresh unified Party UI
    let wrapper = bodyContainer.querySelector("#gwLegacyPartyUI");

    const legacyHtml = window.GridWildParty?.renderSheetHtml?.();

    if (legacyHtml) {
      const selected = wrapper?.querySelector(".gw-party-tab.is-active")?.dataset.partyTab;
      if (!wrapper) {
        wrapper = document.createElement("div");
        wrapper.id = "gwLegacyPartyUI";
        bodyContainer.appendChild(wrapper);
      }

      wrapper.innerHTML = legacyHtml;
      window.GridWildParty?.bindSheetControls?.(wrapper);
      if (selected && selected !== "live")
        wrapper.querySelector(`[data-party-tab="${selected}"]`)?.click();
    }
  }

  async function createDbPartyFromLegacyForm(form = {}, options = {}) {
    const name = form.title || form.name || "Field Party";
    const owner = playerId();
    if (options.canActivate && !options.canActivate()) return null;
    const optimisticParty =
      options.optimistic === true ? applyOptimisticParty({ ...form, title: name }) : null;
    let dbParty = null;

    try {
      const result = await window.GridWildAPI.createParty(name, form.linkedQuestId || null, {
        activate: !options.canActivate,
        ...(options.walkStarterDraftId
          ? { walk_starter_draft_id: options.walkStarterDraftId }
          : {}),
        mode: form.mode || "live",
        visibility: form.visibility || "public",
        starts_at:
          form.mode === "scheduled" && form.startsAt ? new Date(form.startsAt).toISOString() : null,
        duration_minutes: Number(form.durationMinutes || 60),
        target: Number(form.target || 10),
        location_mode: form.locationMode || "anywhere",
        location_user_id: form.locationUserId || null,
        location_label: form.locationLabel || null,
        location: form.location || null,
        resolved_location: form.resolvedLocation || null,
        lat: form.resolvedLocation?.lat ?? null,
        lng: form.resolvedLocation?.lng ?? null
      });

      if (owner !== playerId()) {
        clearOptimisticParty(optimisticParty?.id);
        return null;
      }
      dbParty = result.party;

      if (dbParty?.id) {
        // A walk offer must never switch accounts or replace a party joined mid-request.
        if (options.canActivate && !options.canActivate()) return null;
        options.onCreated?.(dbParty);
        promoteOptimisticParty(optimisticParty?.id, dbParty);
        setActivePartyId(dbParty.id, { synced: result.activated === true });
        lowerGuildSheetForPartyHud();
      }

      await loadParty();

      refreshPartySheet();
      window.GridWildParty?.refreshMapBeacon?.();

      return dbParty;
    } catch (err) {
      if (!dbParty && optimisticParty?.id) {
        clearOptimisticParty(optimisticParty.id);
      }
      throw err;
    }
  }

  let cancelPartyPolling = null;
  let coverPartyId = null;

  // The sheet and cover use the same party snapshot and cadence.
  async function pollParty(onBootstrap = false, changed = false) {
    if (!window.GridWildPolling.active()) return;
    await loadParty({ automatic: true, passive: onBootstrap === true, afterWrite: changed });
    if (!window.GridWildPolling.active()) return;
    refreshPartySheet();
    if (coverPartyId && coverPartyId !== getActivePartyId())
      window.GridWildParty?.refreshOpenCover?.(coverPartyId);
  }

  function partyReconcileMs() {
    // Time passing alone doesn't generate a database event. Keep timer
    // transitions and an open public directory current without a global feed.
    const party = window.__gwState?.party;
    if (party?.status === "scheduled") return PARTY_POLL_INTERVAL_MS;
    const start = Date.parse(party?.starts_at || party?.created_at);
    const duration = Number(party?.duration_minutes) * 60000;
    if (duration > 0 && start + duration <= Date.now() + LIVE_RECONCILE_MS) return PARTY_POLL_INTERVAL_MS;
    return partyControlsOpen() ? NEARBY_PARTIES_REFRESH_MS : LIVE_RECONCILE_MS;
  }

  function startPartyPolling() {
    if (cancelPartyPolling || !isOnlineGameplayReady()) return;
    cancelPartyPolling = window.GridWildPolling.every(PARTY_POLL_INTERVAL_MS,
      changed => pollParty(false, changed),
      { live: { signals: ["party", "roster", "route"], reconcileMs: partyReconcileMs, gapMs: 3500 } });
  }

  function stopPartyPolling() {
    if (coverPartyId && document.getElementById("gwPartyCoverRoot")) return;
    cancelPartyPolling?.();
    cancelPartyPolling = null;
  }

  function startCoverPolling(partyId) {
    coverPartyId = partyId;
    startPartyPolling();
  }

  function stopCoverPolling() {
    coverPartyId = null;
  }

  window.addEventListener("gwBootstrapReady", () => {
    stopPartyPolling();
    startPartyPolling();
    pollParty(true);
  });

  window.GridWildPartyLive = {
    loadParty,
    compareRoutePoints,
    privateWalkInterval,
    refreshPartySheet,
    createDbPartyFromLegacyForm,
    applyOptimisticParty,
    clearOptimisticParty,
    startPartyPolling,
    stopPartyPolling,
    startCoverPolling,
    stopCoverPolling,
    getActivePartyId,
    setActivePartyId
  };
})();
