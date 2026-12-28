// -----------------------------------------------------------------------------
// GridWild Party Live Data Bridge
// -----------------------------------------------------------------------------

(function () {
  const PARTY_POLL_INTERVAL_MS = 15000;
  const NEARBY_PARTIES_REFRESH_MS = 30000;
  const PARTY_HISTORY_REFRESH_MS = 60000;
  const CLOSED_HISTORY_REFRESH_MS = 300000;
  const SOLO_ROUTE_REFRESH_MS = 60000;

  let loadPartyInFlight = null;
  let loadPartyInFlightKey = null;
  let lastNearbyPartiesLoadedAt = 0;
  let lastPartyHistoryLoadedAt = 0;
  let lastRouteLoadedAt = 0;
  let lastViewer;
  let routeRequest = 0;

  // Reconcile again after actual loss of connectivity. Quick camera returns
  // also bootstrap the account, but needn't reload every list each time.
  window.addEventListener("offline", () => {
    lastNearbyPartiesLoadedAt = lastPartyHistoryLoadedAt = lastRouteLoadedAt = 0;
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

  function setActivePartyId(id) {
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
    if (isOnlineGameplayReady()) {
      sync = window.GridWildAPI?.setActiveParty?.(id || null).catch((err) => {
        if (!window.GridWildOnline?.isUnavailableError?.(err)) {
          console.warn("Could not sync active party state:", err);
        }
      });
    }

    dispatchActivePartyChanged(window.__gwState.activePartyId);
    return sync;
  }

  function applyOptimisticParty(form = {}) {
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

  async function loadParty(options = {}) {
    const loadKey = [playerId(), getActivePartyId(), !!options.forceNearby,
      !!options.forceHistory, !!options.automatic].join(":");

    if (loadPartyInFlight && loadPartyInFlightKey === loadKey) {
      return loadPartyInFlight;
    }

    const promise = loadPartyNow(options).finally(() => {
      if (loadPartyInFlight === promise) {
        loadPartyInFlight = null;
        loadPartyInFlightKey = null;
      }
    });

    loadPartyInFlight = promise;
    loadPartyInFlightKey = loadKey;

    return loadPartyInFlight;
  }

  async function loadPartyNow(options = {}) {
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
        lastNearbyPartiesLoadedAt = lastPartyHistoryLoadedAt = lastRouteLoadedAt = 0;
        routeRequest++;
        window.__gwState.partyRoute = [];
        window.__gwState.partyRoutePartyId = null;
        window.__gwState.nearbyParties = [];
        window.__gwState.partyHistory = [];
      }
      let data;
      try {
        data = await window.GridWildAPI.getParty(activeId || null);
      } catch (err) {
        if (![403, 404].includes(err.status)) throw err;
        data = { party: null, members: [], events: [] };
        if (!activeId && viewer === playerId() && !getActivePartyId()) setActivePartyId(null);
      }
      if (viewer !== playerId()) return null;
      if (options.automatic && !window.GridWildPolling.active()) return currentPartySnapshot();
      const now = Date.now();
      const listsVisible = document.getElementById("sheetCommunity")?.classList?.contains("is-open");
      const quiet = options.automatic && !listsVisible && !coverPartyId;
      const shouldRefreshNearby =
        options.forceNearby ||
        !lastNearbyPartiesLoadedAt ||
        now - lastNearbyPartiesLoadedAt >= NEARBY_PARTIES_REFRESH_MS;
      let partyEndedDuringLoad = false;
      let party = data?.party || null;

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
        setActivePartyId(null);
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

      if (!partyId || window.__gwState.partyRoutePartyId !== partyId) {
        window.__gwState.partyRoute = [];
        window.__gwState.partyRoutePartyId = partyId;
        lastRouteLoadedAt = 0;
        routeRequest++;
      }

      if (partyId && !getActivePartyId()) setActivePartyId(partyId);
      if (coverPartyId === partyId && partyId) window.GridWildParty?.refreshOpenCover?.(partyId);
      // The sole walker's points are already in the local route and outbox.
      // Membership is still checked every poll, so a join takes effect immediately.
      const solo = viewer && scopedMembers.length === 1 && scopedMembers[0].player_id === viewer;
      if (partyId && (!quiet || !solo || !lastRouteLoadedAt ||
          now - lastRouteLoadedAt >= SOLO_ROUTE_REFRESH_MS)) {
        const request = ++routeRequest;
        const previousRoute = window.__gwState.partyRoute;
        try {
          const routeData = await window.GridWildAPI.getPartyRoute(partyId);
          if (request !== routeRequest || viewer !== playerId() || partyId !== getActivePartyId()) return data;
          // A write receipt replaces the array. Never roll back a confirmed
          // batch with a snapshot requested before that write completed.
          if (previousRoute === window.__gwState.partyRoute) {
            const rows = (routeData.route || []).filter(
              (row) => !row?.party_id || String(row.party_id) === String(partyId)
            );
            window.__gwState.partyRoute =
              window.GridWildParty?.mergeRouteRowsWithOutbox?.(rows, partyId) ?? rows;
            lastRouteLoadedAt = Date.now();
          } else {
            lastRouteLoadedAt = 0;
          }
        } catch (err) {
          console.warn("Could not load party route:", err);
          if (request === routeRequest) {
            lastRouteLoadedAt = 0;
            if ([403, 404].includes(err.status)) window.__gwState.partyRoute = [];
          }
        }
      }

      if (viewer !== playerId() || partyId !== getActivePartyId()) return data;
      if (options.automatic && !window.GridWildPolling.active()) return data;
      if (shouldRefreshNearby || partyEndedDuringLoad || left) {
        try {
          const nearby = await window.GridWildAPI.getNearbyParties();
          if (viewer !== playerId() || partyId !== getActivePartyId()) return data;
          window.__gwState.nearbyParties = nearby.parties || [];
          lastNearbyPartiesLoadedAt = Date.now();
        } catch (err) {
          console.warn("Could not load nearby parties:", err);
          // Keep the last successful list during a transient network error.
        }
      }

      const shouldRefreshHistory =
        options.forceHistory ||
        partyEndedDuringLoad ||
        !lastPartyHistoryLoadedAt ||
        now - lastPartyHistoryLoadedAt >= (quiet ? CLOSED_HISTORY_REFRESH_MS : PARTY_HISTORY_REFRESH_MS);

      if (shouldRefreshHistory && (!options.automatic || window.GridWildPolling.active()))
        try {
          const history = await window.GridWildAPI?.getPartyHistory?.(25);
          if (viewer !== playerId() || partyId !== getActivePartyId()) return data;
          window.__gwState.partyHistory = history?.parties || [];
          lastPartyHistoryLoadedAt = Date.now();
        } catch (err) {
          console.warn("Could not load party history:", err);
          window.__gwState.partyHistory = window.__gwState.partyHistory || [];
        }

      window.dispatchEvent(new CustomEvent("gwPartiesChanged"));

      return data;
    } catch (err) {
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
          const result = await window.GridWildAPI.createParty("Field Party");

          if (result?.party?.id) {
            setActivePartyId(result.party.id);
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
    if (options.canActivate && !options.canActivate()) return null;
    const optimisticParty =
      options.optimistic === true ? applyOptimisticParty({ ...form, title: name }) : null;
    let dbParty = null;

    try {
      const result = await window.GridWildAPI.createParty(name, form.linkedQuestId || null, {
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

      dbParty = result.party;

      if (dbParty?.id) {
        // A walk offer must never switch accounts or replace a party joined mid-request.
        if (options.canActivate && !options.canActivate()) return null;
        options.onCreated?.(dbParty);
        promoteOptimisticParty(optimisticParty?.id, dbParty);
        setActivePartyId(dbParty.id);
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
  async function pollParty() {
    if (!window.GridWildPolling.active()) return;
    await loadParty({ automatic: true });
    if (!window.GridWildPolling.active()) return;
    refreshPartySheet();
    if (coverPartyId && coverPartyId !== getActivePartyId())
      window.GridWildParty?.refreshOpenCover?.(coverPartyId);
  }

  function startPartyPolling() {
    if (cancelPartyPolling || !isOnlineGameplayReady()) return;
    cancelPartyPolling = window.GridWildPolling.every(PARTY_POLL_INTERVAL_MS, pollParty);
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
    pollParty();
  });

  window.GridWildPartyLive = {
    loadParty,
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
