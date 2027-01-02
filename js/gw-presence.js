// -----------------------------------------------------------------------------
// GridWild Player Presence
// Publishes the current signed-in player's live HUD location and renders nearby
// visible players on the map.
// -----------------------------------------------------------------------------

(function () {
  const VISIBILITY_KEY = "gwPresenceVisibility";
  const PANE = "gw-player-presence-pane";
  const HEARTBEAT_INTERVAL_MS = 12000;
  const IDLE_HEARTBEAT_MS = 45000;
  const POLL_INTERVAL_MS = 15000;
  const EMPTY_INTERVAL_MS = 60000;
  const MIN_POLL_INTERVAL_MS = 8000;
  const ERROR_BACKOFF_MS = 30000;
  const MAX_POLL_RADIUS_M = 50000;

  let publishVisibility = localStorage.getItem(VISIBILITY_KEY) || "hidden";
  let lastLocation = null;
  let lastHeartbeatAt = 0;
  let lastPublished = null;
  let nextHeartbeatRetryAt = 0;
  let heartbeatInFlight = false;
  let lastPollAt = 0;
  let lastArea = null;
  let pollRequested = false;
  let nextPollRetryAt = 0;
  let pollInFlight = false;
  let cancelPolling = null;
  let authBlocked = false;
  let presenceLayer = null;
  let mapEventsBound = false;
  let stylesInjected = false;
  // Share the current map response in memory. Never let an in-flight poll
  // repopulate either map after sign-out, an account switch or a block.
  let generation = 0;
  let nearby = [];
  let viewerId = null;
  let walkExpiry;
  function currentMarker(row) {
    return !row.walk_party_id || (row.walk_party_id === window.GridWildPartyLive?.getActivePartyId?.() &&
      Date.parse(row.last_seen_at) + 240000 > Date.now());
  }
  function walkTime(row) {
    return row.walk_party_id ? new Date(row.last_seen_at).toLocaleTimeString([], {
      hour: "numeric", minute: "2-digit"
    }) : "";
  }
  function pruneMarkers() {
    if (!nearby.some(row => row.walk_party_id)) return;
    updateNearby(getNearby());
    renderLayer(nearby);
  }
  window.addEventListener("gwActivePartyChanged", pruneMarkers);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pruneMarkers(); });

  function getNearby() {
    return viewerId && viewerId === window.GridWildAPI?.getPlayerId?.() &&
      !authBlocked && isOnlineGameplayReady() && isSignedIn() ? nearby.filter(currentMarker) : [];
  }

  function updateNearby(rows) {
    clearTimeout(walkExpiry);
    nearby = rows.filter(currentMarker);
    const expires = Math.min(...nearby.filter(r => r.walk_party_id)
      .map(r => Date.parse(r.last_seen_at) + 240000));
    if (Number.isFinite(expires)) walkExpiry = setTimeout(pruneMarkers, Math.max(1, expires - Date.now()));
    viewerId = window.GridWildAPI?.getPlayerId?.();
    window.dispatchEvent(new CustomEvent("gwNearbyPresenceChanged"));
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function isSignedIn() {
    const session = window.GridWildAccount?.getSession?.();
    const expiresAt = Date.parse(session?.expiresAt || "");
    const sessionExpired = Number.isFinite(expiresAt) && expiresAt <= Date.now();

    return !!(
      !sessionExpired &&
      window.GridWildAccount?.isSignedIn?.() &&
      window.GridWildAPI?.getPlayerId?.() &&
      window.GridWildAPI?.getSessionToken?.()
    );
  }

  function isOnlineGameplayReady() {
    return window.GridWildOnline?.isReady?.() === true || window.__gwState?.bootstrapReady === true;
  }

  function shouldPublish() {
    return (
      !authBlocked && isOnlineGameplayReady() && isSignedIn() && publishVisibility === "visible"
    );
  }

  function isPublishingVisible() {
    return publishVisibility === "visible";
  }

  function getLastKnownLocation() {
    const loc = lastLocation || window.__gwLastUserLocation || null;
    const lat = Number(loc?.lat ?? loc?.latitude);
    const lng = Number(loc?.lng ?? loc?.longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
      lat,
      lng,
      accuracyMeters: Number(loc?.accuracyMeters ?? loc?.accuracy),
      updatedAt: loc?.updatedAt || new Date().toISOString()
    };
  }

  function normalizeLocationDetail(detail = {}) {
    const lat = Number(detail.latitude ?? detail.lat);
    const lng = Number(detail.longitude ?? detail.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return {
      lat,
      lng,
      accuracyMeters: Number(detail.accuracy ?? detail.accuracyMeters),
      updatedAt: new Date().toISOString()
    };
  }

  function currentHeading() {
    const heading = Number(window.GridWildCompass?.getState?.()?.heading);
    return Number.isFinite(heading) ? heading : null;
  }

  function injectStyles() {
    if (stylesInjected || document.getElementById("gwPresenceStyles")) {
      stylesInjected = true;
      return;
    }

    const style = document.createElement("style");
    style.id = "gwPresenceStyles";
    style.textContent = `
      .gw-presence-marker {
        width: 58px;
        height: 58px;
        pointer-events: auto;
      }

      .gw-presence-marker-wrap {
        position: relative;
        width: 58px;
        height: 58px;
        display: grid;
        place-items: center;
        transform: translateY(-2px);
      }

      .gw-presence-marker .gw-avatar {
        width: 44px;
        height: 44px;
        filter: drop-shadow(0 4px 10px rgba(0,0,0,0.42));
      }

      .gw-presence-marker.is-offline {
        opacity: 0.42;
      }

      .gw-presence-marker.is-online .gw-presence-pulse {
        position: absolute;
        inset: 5px;
        border-radius: 999px;
        border: 2px solid rgba(158,230,189,0.72);
        animation: gwPresencePulse 1.8s ease-out infinite;
      }

      .gw-presence-label {
        position: absolute;
        left: 50%;
        bottom: -5px;
        max-width: 92px;
        transform: translateX(-50%);
        border-radius: 999px;
        padding: 3px 7px;
        background: rgba(20,17,15,0.88);
        color: #fff7df;
        border: 1px solid rgba(240,209,138,0.32);
        font-size: 10px;
        font-weight: 900;
        line-height: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      @keyframes gwPresencePulse {
        from { opacity: 0.92; transform: scale(0.78); }
        to { opacity: 0; transform: scale(1.34); }
      }
    `;

    document.head.appendChild(style);
    stylesInjected = true;
  }

  function ensureLayer() {
    if (!window.map || !window.L) return null;

    if (!map.getPane(PANE)) {
      map.createPane(PANE);
      map.getPane(PANE).style.zIndex = 842;
      map.getPane(PANE).style.pointerEvents = "auto";
    }

    if (!presenceLayer) {
      presenceLayer = L.layerGroup([], { pane: PANE }).addTo(map);
    }

    return presenceLayer;
  }

  function equipmentItemsFromRow(row) {
    const catalog = window.GridWildStore?.getCatalog?.() || [];
    const out = {};

    ["title", "frame", "trail", "companion", "hat"].forEach((slot) => {
      const itemId = row?.[slot];
      out[slot] = itemId ? catalog.find((item) => item.id === itemId) || null : null;
    });

    return out;
  }

  function avatarStateForPresence(presence) {
    const player = presence?.player || {};

    return {
      character: {
        archetype: player.archetype || "naturalist",
        icon: player.icon || "",
        color: player.color || "fern"
      },
      equipped: equipmentItemsFromRow(presence?.equipment || {}),
      displayName: player.display_name || "Explorer",
      archetypeLabel: "Explorer",
      color: player.color || "fern",
      baseIcon: player.icon || ""
    };
  }

  function markerHtml(presence) {
    const name = presence?.player?.display_name || "Explorer";
    const status = presence?.status === "offline" ? "offline" : "online";
    const avatarHtml =
      window.GridWildAvatarRenderer?.renderHtml?.({
        state: avatarStateForPresence(presence)
      }) || `<div class="gw-avatar"><div class="gw-avatar-stage"></div></div>`;

    return `
      <div class="gw-presence-marker-wrap">
        ${status === "online" ? `<div class="gw-presence-pulse"></div>` : ""}
        ${avatarHtml}
        <div class="gw-presence-label">${presence.walk_party_id ? esc(walkTime(presence)) + " · " : ""}${esc(name)}</div>
      </div>
    `;
  }

  function tooltipText(presence) {
    const name = presence?.player?.display_name || "Explorer";
    const status = presence?.status === "offline" ? "signed off" : "online";
    return `${esc(name)}<br>${esc(presence.walk_party_id ? "Last update " + walkTime(presence) : status)}`;
  }

  function openPresencePlayer(presence) {
    window.GridWildAvatarInspection?.openPlayer?.(presence.player_id, {
      player: presence.player,
      equipment: presence.equipment,
      presence
    });
  }

  function stopPresenceDoubleClick(event) {
    const originalEvent = event?.originalEvent || event;

    originalEvent?.preventDefault?.();
    originalEvent?.stopPropagation?.();
    originalEvent?.stopImmediatePropagation?.();

    if (originalEvent) originalEvent._stopped = true;
    if (event && event !== originalEvent) event._stopped = true;
  }

  function bindPresenceMarkerDoubleClick(marker, presence) {
    marker.on("dblclick", (event) => {
      stopPresenceDoubleClick(event);
      openPresencePlayer(presence);
    });

    const markerElement = marker.getElement?.();
    markerElement?.addEventListener(
      "dblclick",
      (event) => {
        if (event.target.closest?.(".gw-chat-cues")) return;
        stopPresenceDoubleClick(event);
        openPresencePlayer(presence);
      },
      { capture: true }
    );
  }

  function syncChatCue(marker) {
    const el = marker.getElement?.();
    if (el && marker.chatSender)
      window.GridWildChatCues?.mount(el, [marker.chatSender], el.querySelector(".gw-chat-cues"));
  }
  window.addEventListener("gwChatCuesChanged", () => presenceLayer?.eachLayer(syncChatCue));

  function renderLayer(presences = []) {
    injectStyles();

    const layer = ensureLayer();
    if (!layer) return;

    layer.clearLayers();

    presences.forEach((presence) => {
      const lat = Number(presence?.lat);
      const lng = Number(presence?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const status = presence.status === "offline" ? "offline" : "online";
      const icon = L.divIcon({
        className: `gw-presence-marker is-${status}`,
        html: markerHtml(presence),
        iconSize: [58, 58],
        iconAnchor: [29, 50]
      });

      const marker = L.marker([lat, lng], {
        icon,
        pane: PANE,
        interactive: true,
        bubblingMouseEvents: false
      });

      marker.bindTooltip(tooltipText(presence), {
        direction: "top",
        offset: [0, -14],
        opacity: 0.96
      });

      marker.addTo(layer);
      if (status === "online" && presence.visibility === "visible") {
        marker.chatSender = { id: presence.player_id };
        syncChatCue(marker);
      }
      bindPresenceMarkerDoubleClick(marker, presence);
    });
  }

  function clearLayer() {
    generation++;
    lastArea = null;
    lastPublished = null;
    updateNearby([]);
    if (presenceLayer) presenceLayer.clearLayers();
  }

  function mapRadiusMeters() {
    if (!window.map?.getCenter || !window.map?.getBounds) return 5000;

    const center = map.getCenter();
    const bounds = map.getBounds();
    const edge = bounds.getNorthEast();
    const radius = center.distanceTo(edge) * 1.15;

    if (!Number.isFinite(radius)) return 5000;
    return Math.max(500, Math.min(MAX_POLL_RADIUS_M, Math.round(radius)));
  }

  function distanceMeters(a, b) {
    const north = (a.lat - b.lat) * 111320;
    const east = (a.lng - b.lng) * 111320 * Math.cos(a.lat * Math.PI / 180);
    return Math.hypot(north, east);
  }

  // Ignore tiny GPS-follow movements. Keep only the previous request area
  // in memory on this phone. The server doesn't need a viewport subscription.
  function sameArea(center, radius) {
    return lastArea && Math.abs(radius - lastArea.radius) < lastArea.radius * 0.25 &&
      distanceMeters(center, lastArea) < lastArea.radius * 0.25;
  }

  // Only suppress redundant visible-presence writes, never GPS samples.
  function unchangedPresence(loc, heading) {
    if (!lastPublished || !lastArea || nearby.length || window.__gwState?.partyMembers?.length > 1 ||
        distanceMeters(loc, lastPublished) >= 5) return false;
    if (Math.abs((loc.accuracyMeters || 0) - (lastPublished.accuracyMeters || 0)) >= 5) return false;
    const prior = lastPublished.heading;
    if (heading === null || prior === null) return heading === prior;
    return Math.abs(((heading - prior + 540) % 360) - 180) < 15;
  }

  function isUnauthorizedError(err) {
    if (Number(err?.status) === 401) return true;
    return /GridWild account session (?:is|required|expired|invalid)/i.test(err?.message || "");
  }

  function handleAuthError(err) {
    if (!isUnauthorizedError(err)) return false;
    if (!isSignedIn()) return true;

    const firstFailure = !authBlocked;
    authBlocked = true;
    nextHeartbeatRetryAt = Infinity;
    nextPollRetryAt = Infinity;
    stopPolling();
    clearLayer();

    if (firstFailure) {
      console.warn(
        "HUD presence paused because the GridWild account session is no longer valid. Log in again to resume."
      );
    }

    refreshSettingsStatus("GridWild session expired. Log in again to use HUD presence.");
    return true;
  }

  async function sendHeartbeat(options = {}) {
    if (!window.GridWildPolling.active()) return null;
    const force = !!options.force;
    if (!shouldPublish()) return null;

    const loc = getLastKnownLocation();
    if (!loc) {
      refreshSettingsStatus();
      return null;
    }

    const now = Date.now();
    if (now < nextHeartbeatRetryAt) return null;
    if (!force && now - lastHeartbeatAt < HEARTBEAT_INTERVAL_MS) return null;
    if (heartbeatInFlight && !force) return null;
    const heading = currentHeading();
    if (!force && now - lastHeartbeatAt < IDLE_HEARTBEAT_MS && unchangedPresence(loc, heading)) return null;

    heartbeatInFlight = true;

    try {
      const result = await window.GridWildAPI.upsertPlayerPresence({
        visibility: "visible",
        status: "online",
        lat: loc.lat,
        lng: loc.lng,
        accuracy_meters: Number.isFinite(loc.accuracyMeters) ? loc.accuracyMeters : null,
        heading
      });

      window.__gwState = window.__gwState || {};
      window.__gwState.playerPresence = result.presence || null;
      lastHeartbeatAt = Date.now();
      lastPublished = { ...loc, heading };
      nextHeartbeatRetryAt = 0;
      refreshSettingsStatus();
      return result.presence;
    } catch (err) {
      if (!handleAuthError(err)) {
        nextHeartbeatRetryAt = Date.now() + ERROR_BACKOFF_MS;
        console.warn("Could not sync player presence:", err);
        refreshSettingsStatus("Could not sync HUD presence.");
      }
      return null;
    } finally {
      heartbeatInFlight = false;
    }
  }

  async function markOffline(options = {}) {
    lastPublished = null;
    if (authBlocked || !isSignedIn()) return null;

    try {
      const result = await window.GridWildAPI.upsertPlayerPresence(
        {
          visibility: publishVisibility === "visible" ? "visible" : "hidden",
          status: "offline"
        },
        {
          keepalive: !!options.keepalive
        }
      );

      window.__gwState = window.__gwState || {};
      window.__gwState.playerPresence = result.presence || null;
      refreshSettingsStatus();
      return result.presence;
    } catch (err) {
      if (!handleAuthError(err)) {
        console.warn("Could not mark player presence offline:", err);
      }
      return null;
    }
  }

  async function pollNearby(options = {}) {
    if (!window.GridWildPolling.active()) return null;
    if (authBlocked || !isOnlineGameplayReady() || !isSignedIn()) {
      stopPolling();
      clearLayer();
      return null;
    }

    if (!window.map?.getCenter) return null;

    const now = Date.now();
    if (now < nextPollRetryAt) return null;
    const center = map.getCenter();
    const radius = mapRadiusMeters();
    if (!options.force) {
      if (now - lastPollAt < MIN_POLL_INTERVAL_MS) return null;
      if (sameArea(center, radius) && now - lastPollAt < (nearby.length ? POLL_INTERVAL_MS : EMPTY_INTERVAL_MS) - 500)
        return null;
    }
    if (pollInFlight) {
      if (options.force) pollRequested = true;
      return null;
    }
    const request = generation;
    const viewer = window.GridWildAPI.getPlayerId();
    pollInFlight = true;

    try {
      const data = await window.GridWildAPI.getNearbyPlayerPresence(center.lat, center.lng, {
        radius_m: radius
      });

      if (request !== generation || viewer !== window.GridWildAPI.getPlayerId() ||
          !isSignedIn() || !isOnlineGameplayReady()) return null;
      updateNearby(data.presences || []);
      renderLayer(nearby);
      lastPollAt = now;
      lastArea = { lat: center.lat, lng: center.lng, radius };
      nextPollRetryAt = 0;
      return data.presences || [];
    } catch (err) {
      if (request !== generation) return null;
      lastArea = null;
      updateNearby([]);
      if (!handleAuthError(err)) {
        nextPollRetryAt = Date.now() + ERROR_BACKOFF_MS;
        console.warn("Could not load nearby player presence:", err);
      }
      return null;
    } finally {
      pollInFlight = false;
      if (pollRequested) {
        pollRequested = false;
        pollNearby({ force: true });
      }
    }
  }

  function startPolling() {
    if (cancelPolling || authBlocked || !isOnlineGameplayReady() || !isSignedIn()) return;
    cancelPolling = window.GridWildPolling.every(POLL_INTERVAL_MS,
      changed => pollNearby({ force: changed }),
      { live: { signals: ["roster", "route", "access"], reconcileMs: POLL_INTERVAL_MS, gapMs: 5000 } });
    pollNearby({ force: true });
  }

  function stopPolling() {
    cancelPolling?.();
    cancelPolling = null;
  }

  function bindMapEvents() {
    if (mapEventsBound || !window.map?.on) return;
    mapEventsBound = true;

    map.on("moveend zoomend", () => {
      pollNearby();
    });
  }

  function statusText(extra = "") {
    if (extra) return extra;
    if (authBlocked) return "GridWild session expired. Log in again to use HUD presence.";
    if (!isOnlineGameplayReady()) return "Online HUD presence will start after GridWild connects.";
    if (!isSignedIn()) return "Sign in to share and see live HUD players.";
    if (publishVisibility !== "visible") return "You are hidden from other players' HUDs.";
    if (!getLastKnownLocation()) return "Visible once GridWild gets your location.";
    return "Visible on nearby signed-in players' HUDs.";
  }

  function refreshSettingsStatus(extra = "") {
    const toggle = document.getElementById("gwPresenceVisibilityToggle");
    if (toggle) toggle.checked = publishVisibility === "visible";

    const status = document.getElementById("gwPresenceStatusLine");
    if (status) status.textContent = statusText(extra);
  }

  async function setVisibility(visible) {
    publishVisibility = visible ? "visible" : "hidden";
    window.dispatchEvent(new CustomEvent("gwHudVisibilityChanged", { detail: { visible } }));
    localStorage.setItem(VISIBILITY_KEY, publishVisibility);
    refreshSettingsStatus();

    if (!isSignedIn()) return;

    if (publishVisibility === "visible") {
      await sendHeartbeat({ force: true });
    } else {
      await markOffline();
    }

    pollNearby({ force: true });
  }

  function bindSettings(root = document) {
    const toggle = root.querySelector("#gwPresenceVisibilityToggle");
    if (!toggle || toggle.dataset.bound === "true") {
      refreshSettingsStatus();
      return;
    }

    toggle.dataset.bound = "true";
    toggle.addEventListener("change", () => {
      setVisibility(toggle.checked);
    });

    refreshSettingsStatus();
  }

  function handleBootstrap(event) {
    pruneMarkers();
    const presence = event?.detail?.playerPresence || window.__gwState?.playerPresence || null;
    const stored = localStorage.getItem(VISIBILITY_KEY);

    if (!stored && presence?.visibility) {
      publishVisibility = presence.visibility === "visible" ? "visible" : "hidden";
      localStorage.setItem(VISIBILITY_KEY, publishVisibility);
    }

    bindMapEvents();
    stopPolling();
    startPolling();
    sendHeartbeat({ force: true });
    refreshSettingsStatus();
  }

  window.addEventListener("gwBootstrapReady", handleBootstrap);

  window.addEventListener("gwBootstrapUnavailable", () => {
    stopPolling();
    clearLayer();
    refreshSettingsStatus("Online HUD presence is unavailable while GridWild connects.");
  });

  window.addEventListener("gwAccountChanged", () => {
    clearLayer();
    authBlocked = false;
    nextHeartbeatRetryAt = 0;
    nextPollRetryAt = 0;
    lastPollAt = 0;

    if (!isSignedIn()) {
      stopPolling();
    } else {
      startPolling();
      sendHeartbeat({ force: true });
    }

    refreshSettingsStatus();
  });

  window.addEventListener("gwUserLocationUpdated", (event) => {
    const loc = normalizeLocationDetail(event.detail || {});
    if (loc) lastLocation = loc;
    sendHeartbeat();
  });

  window.addEventListener("pagehide", () => {
    if (publishVisibility === "visible") {
      markOffline({ keepalive: true });
    }
  });

  window.GridWildPresence = {
    walkTime,
    bindSettings,
    clearLayer,
    getNearby,
    openNearby(id) {
      const row = getNearby().find((item) => item.player_id === id);
      if (row) openPresencePlayer(row);
    },
    forgetPlayer(id) {
      generation++;
      updateNearby(getNearby().filter((item) => item.player_id !== id));
      renderLayer(nearby);
    },
    isPublishingVisible,
    markOffline,
    pollNearby,
    sendHeartbeat,
    setVisibility,
    startPolling,
    stopPolling
  };
})();
