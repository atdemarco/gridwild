// Optional Android adapter. The party route, fog and quest systems remain the
// only destinations for location data. Never replay old positions as live GPS.
(function () {
  const bridge = window.Capacitor?.Plugins?.GridWildWalk;
  if (!bridge || !window.Capacitor.isNativePlatform?.()) return;
  const player = () => String(window.GridWildAPI?.getPlayerId?.() || "");
  const partyId = () => window.GridWildPartyLive?.getActivePartyId?.();
  const quest = () => window.GridWildQuestLayer?.getActiveQuest?.();
  const toast = text => window.showGridWildToast?.(text);
  const limit = 4 * 3600000;
  let active, offer, requestedParty, timer, sync, again, waitingForRoom;
  let owner = player();

  function controls(help) {
    return `<div class="gw-layer-option">
      <button class="gw-mini-btn" type="button" id="gwWalkToggle" style="flex:1;min-height:40px">
        ${active ? "Stop tracking" : "Start Walk"}
      </button>
      ${help("Background GPS", "Keep GPS on when the screen locks. A solo walk uses a private Field Party. Party routes sync in batches over Wi-Fi or mobile data, less often in Battery Saver. Offline points catch up when connected. A quest alone records visited squares. Stop here or from the Android notification. GPS lock only controls the camera.")}
    </div>${window.GridWildAlerts?.controls(help) || ""}${window.GridWildUploadOptions?.controls() || ""}`;
  }

  function render() {
    const button = document.getElementById("gwWalkToggle");
    if (button) button.textContent = active ? "Stop tracking" : "Start Walk";
  }

  async function recover() {
    const who = player();
    if (!who || document.hidden) return;
    let reached = false, changed = false;
    do {
      const data = await bridge.snapshot({owner:who});
      if (who !== player()) return;
      const old = active;
      active = data.active;
      render();
      if (active && !old) toast("Background GPS on");
      if (old && !active) toast("Background GPS stopped");
      const fixes = data.fixes;
      if (!fixes.length) break;
      const fog = window.GridWildFog;
      if (!fog?.flushSave) return;
      fog.batchUpdates(() => {
        for (const fix of fixes) {
          fog.markVisited(window.getCellKeyForLatLng(fix.lat,fix.lng),fix.time);
          if (!reached && fix.kind === "quest" && quest()?.id === fix.source)
            reached = window.GridWildQuestLayer.activeTargetStatus(fix.lat,fix.lng).inside;
        }
      });
      if (!fog.flushSave()) throw Error("Free up space to save the remaining GPS points.");
      changed = true;
      const points = fixes.filter(fix => fix.kind === "party" && fix.route !== "done");
      if (points.length) {
        const party = window.GridWildParty || await window.ensureGridWildPartyLoaded();
        if (who !== player()) return;
        waitingForRoom = !party.queueBackgroundRoute(who,points);
        if (waitingForRoom) break;
      }
      await bridge.confirm({owner:who,through:data.through});
      if (fixes.length < 200) break;
    } while (!document.hidden && who === player());
    if (changed) window.GridWildFogCanvas?.scheduleRender?.();
    if (reached && who === player()) toast("You passed through the quest area. Check Quest Status for evidence.");
    return !waitingForRoom && !document.hidden && who === player();
  }

  function refresh() {
    if (sync) { again = true; return sync; }
    sync = recover().catch(e => toast(e.message || "GPS points are waiting to sync.")).finally(() => {
      sync = null;
      if (again) { again = false; refresh(); }
    });
    return sync;
  }

  async function stop() {
    try { await bridge.stop(); }
    catch { toast("Use Stop tracking in the Android notification."); }
    await refresh();
  }

  function eligible({kind,source}) {
    if (kind === "party") return partyId() === source;
    const q = quest();
    return !!q && source === q.id && !q.pending &&
      !window.GridWildQuests.isIdentificationQuest(q) && q.__gwNormalizedTarget?.mode !== "anywhere";
  }

  function partyEnd() {
    const p = window.GridWildParty?.getActiveParty?.();
    if (!p || p.pending || p.mode !== "live" || p.endedAt || p.id !== partyId()) return 0;
    return Date.parse(p.startsAt) + Number(p.durationMinutes) * 60000;
  }

  async function ask(kind, source) {
    const tracking = {kind,source};
    if (offer || document.hidden || !eligible(tracking)) return;
    const who = player();
    const isParty = kind === "party";
    const until = isParty ? partyEnd() : Date.now()+limit;
    if (!who || !(until > Date.now())) return;
    const controller = new AbortController();
    offer = {kind,source,controller};
    try {
      await refresh();
      if (controller.signal.aborted || who !== player() || document.hidden) return;
      if (active && (active.kind === "party" || !isParty)) return;
      // Only offer background transfer when the server advertises it for this party.
      const party = window.__gwState?.party;
      const canSync = isParty && party?.id === source && party.route_batch === true &&
        !!window.GridWildAPI.getPlayerSessionToken?.();
      const showMarker = () => canSync && !!window.GridWildAPI.getSessionToken?.() &&
        !!window.GridWildPresence?.isPublishingVisible?.();
      const markerOffered = showMarker();
      const message = isParty
        ? "Record your precise route while GridWild is minimized or locked? " +
          (canSync ? "It syncs to this party in batches over Wi-Fi or mobile data" :
            "It syncs to this party when you return") +
          ", following the party’s sharing settings. " +
          (markerOffered ? "With HUD visibility on, only your active party sees your last background position on the map. " : "") +
          "Tracking checks for party changes at sync and on return. Four hours maximum."
        : "Keep GPS on when GridWild is minimized or locked? Visited squares update when you return. No route is shared. Tracking stops with this quest or after four hours.";
      const accepted = await window.GridWildQuests.openQuestConfirmDialog({
        title:isParty ? "Track this party walk?" : "Track this quest?",
        message:message+" Stop anytime from the Android notification.",
        confirmLabel:"Start Walk",cancelLabel:"Not now",signal:controller.signal
      });
      if (controller.signal.aborted || who !== player() || !eligible(tracking) ||
          document.hidden || Date.now() >= until) return;
      if (!accepted) {
        // Timers and visible-HUD arrivals work without starting a GPS service.
        window.GridWildAlerts?.request();
        return;
      }
      if (active) await stop();
      if (controller.signal.aborted || who !== player() || !eligible(tracking)) return;
      offer.starting = true;
      const options = {owner:who,kind,source,until};
      if (canSync) options.session = window.GridWildAPI.getPlayerSessionToken?.() || "";
      if (markerOffered && showMarker()) options.partyMarker = true;
      await bridge.start(options);
    } catch (e) { toast(e.message || "Couldn’t start GPS."); }
    finally { offer = null; }
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(async () => {
      timer = null;
      if (offer && !eligible(offer)) {
        offer.controller.abort();
        if (offer.starting) await stop();
      }
      if (active && !eligible(active)) await stop();
      if (!requestedParty || document.hidden) return;
      if (requestedParty.expires <= Date.now()) { requestedParty = null; return; }
      if (partyId() !== requestedParty.id || !(partyEnd() > Date.now())) return;
      const id = requestedParty.id;
      requestedParty = null;
      ask("party",id);
    },250);
  }

  // Called on a successful create/join only. Restores and polls never opt in.
  function partyAction(id) {
    if (!id) return;
    requestedParty = {id,expires:Date.now()+60000};
    if (!window.GridWildParty)
      window.ensureGridWildPartyLoaded().then(schedule).catch(() => toast("Open Party to try GPS again."));
    schedule();
  }

  async function toggle() {
    if (active) return stop();
    const party = window.GridWildParty || await window.ensureGridWildPartyLoaded();
    if (partyEnd() > Date.now()) return ask("party",partyId());
    if (quest() && eligible({kind:"quest",source:quest().id})) return ask("quest",quest().id);
    if (partyId()) return toast("Open the active party to check its status.");
    window.GridWildSheets.closeAll();
    party.openPartyCreateModal("live",{privateWalk:true});
  }

  async function finishParty(source, stopTracking = true) {
    const who = player();
    if (!who) return false;
    if (stopTracking) {
      if (requestedParty?.id === source) requestedParty = null;
      if (offer?.kind === "party" && offer.source === source) offer.controller.abort();
      await bridge.stop({ owner: who, source });
    }
    // A snapshot started before Stop may miss SQLite writes still in flight.
    // Read again after it settles, behind those writes on WalkStore's executor.
    while (sync) await sync;
    if (who !== player() || document.hidden) return false;
    waitingForRoom = false;
    return refresh();
  }

  window.GridWildWalk = { controls, partyAction, finishParty, queueDrained(){ if (waitingForRoom) refresh(); } };
  document.addEventListener("click", event => {
    if (event.target.closest("#gwWalkToggle")) toggle().catch(() => toast("Couldn’t open Field Party."));
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { refresh(); schedule(); }
  });
  window.addEventListener("gwQuestEmbarked", event => {
    const id = event.detail?.quest?.id;
    if (id) setTimeout(()=>ask("quest",id),450);
  });
  for (const event of ["gwActivePartyChanged","gwPartiesChanged","gwQuestFinished",
    "gwQuestNavigationChanged","gwQuestEvidenceChanged"]) {
    window.addEventListener(event, () => { if (requestedParty || active || offer) schedule(); });
  }
  window.addEventListener("gwAccountChanged", event => {
    if (owner === player() && !event.detail?.sessionInvalid) return;
    owner = player();
    requestedParty = null;
    offer?.controller.abort();
    active = null;
    render();
    stop();
  });
  // Reuse the normal wake/bootstrap read of player_state and the party roster.
  // An offline resume has no authoritative membership change.
  window.addEventListener("gwBootstrapReady", () => {
    owner = player();
    refresh().then(() => { if (active?.kind === "party") schedule(); });
  });
  window.addEventListener("gwHudVisibilityChanged", event => {
    if (!event.detail?.visible) bridge.hideMarker?.().catch(() => toast("Check your HUD visibility settings."));
  });
  bridge.addListener("changed", () => { if (!document.hidden) refresh(); });
  document.addEventListener("DOMContentLoaded",refresh);
})();
