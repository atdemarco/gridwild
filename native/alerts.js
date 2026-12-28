// Native 3A. The web app never loads this adapter.
(function () {
  const alerts = window.Capacitor?.Plugins?.FieldAlerts;
  if (!alerts || !window.Capacitor.isNativePlatform?.()) return;
  const player = () => String(window.GridWildAPI?.getPlayerId?.() || "");
  const layer = () => window.GridWildQuestLayer;
  const toast = text => window.showGridWildToast?.(text);
  const log = () => console.warn("GridWild could not update field alerts.");
  let owner = "", enabled = false, ready = false, switching = false, questKey, target, sent, partyKey;
  let checking = false, opening = false, queuedTap = false, jobs = new Map();
  const social = window.GridWildPush?.(alerts, player, toast);
  const preferences = window.GridWildNotificationSettings(alerts, player, toast);

  function updatePermission(value) {
    enabled = !!value.enabled;
    social?.sync(enabled);
    const button = document.getElementById("gwAlertSettings");
    if (button) button.hidden = enabled;
  }

  async function request(explicit = false) {
    if (checking || document.hidden) return;
    if (enabled) return explicit ? alerts.settings() : undefined;
    if (!explicit && localStorage.getItem("gwNoticeAsked")) return;
    checking = true;
    try {
      localStorage.setItem("gwNoticeAsked","1");
      updatePermission(await alerts.permission());
      if (enabled) {
        syncParty();
        checkArrival();
      } else if (explicit) await alerts.settings();
    } finally { checking = false; }
  }

  function controls(help) {
    return `<div class="gw-layer-option">
      <button class="gw-mini-btn" type="button" id="gwNotificationOptions" style="flex:1;min-height:40px">
        Notification preferences
      </button>
      ${help("Field alerts","Android can alert you on arrival, near the end of a party, when GPS stops unexpectedly or when an upload needs attention. For screen-off arrivals, also start walk tracking.")}
    </div>
    <button class="gw-mini-btn" type="button" id="gwAlertSettings" style="min-height:40px" ${enabled ? "hidden" : ""}>Enable field alerts</button>
    ${social?.controls() || ""}`;
  }

  // Copy the normalized geographic target only when the active quest changes.
  function syncQuest() {
    if (!ready || switching || !owner || owner !== player()) return;
    const q = layer()?.getActiveQuest?.();
    const t = q?.__gwNormalizedTarget;
    const id = q?.id && !q.pending && t && t.mode !== "anywhere" &&
      !window.GridWildQuests?.isIdentificationQuest(q) ? String(q.id) : "";
    if (questKey === id && target === t) return;
    questKey = id;
    target = t;
    sent = null;
    const shape = !id ? null : t.mode === "target_set"
      ? {mode:t.mode, keys:t.cells.map(cell => cell.key)}
      : t.mode === "patch_polygon" ? {mode:t.mode, rings:t.rings}
      : {mode:t.mode,ix:t.ix,iy:t.iy,radiusCells:t.radiusCells};
    alerts.quest({owner,id,target:shape}).then(() => checkArrival()).catch(log);
  }

  function checkArrival() {
    const id = questKey;
    if (!enabled || !id || sent === id || owner !== player() || document.hidden) return;
    const fix = window.__gwLastUserLocation;
    if (!fix || !(Date.now()-Date.parse(fix.updatedAt) <= 15000) ||
        !(fix.accuracyMeters > 0 && fix.accuracyMeters <= 60)) return;
    const status = layer()?.activeTargetStatus(fix.lat,fix.lng);
    if (status?.inside && String(status.questId) === id) {
      sent = id;
      alerts.arrived({owner,id}).then(result => {
        if (!result.sent && sent === id) sent = null;
      }).catch(() => { if (sent === id) sent = null; });
    }
  }

  function syncParty(event) {
    if (!ready || switching || !owner || owner !== player()) return;
    const active = window.GridWildPartyLive?.getActivePartyId?.();
    const party = window.__gwState?.party;
    // Cold starts can be offline. Keep the saved alarm until an actual change.
    if (!active && !["gwActivePartyChanged","gwPartiesChanged","gwBootstrapReady"].includes(event?.type)) return;
    if (active && (party?.id !== active || party.pending || party._optimistic)) return;
    const id = active && party.status !== "ended" ? String(active) : "";
    const end = id ? Date.parse(party.starts_at || party.created_at) + Number(party.duration_minutes || 60)*60000 : 0;
    if (!Number.isFinite(end) || partyKey === id+":"+end) return;
    partyKey = id+":"+end;
    alerts.party({owner,id,end}).catch(log);
  }

  function partyFinished(id) {
    if (!switching && id && owner && owner === player()) alerts.party({owner,id,finished:true}).catch(log);
  }

  // Notify on a transition, never on initial hydration or temporary retries.
  function uploads() {
    if (!owner || owner !== player()) return;
    const next = new Map();
    for (const job of window.GridWildObservationOutbox?.getJobs() || []) {
      if (String(job.playerId) !== owner) continue;
      next.set(job.id,job);
      const prior = jobs.get(job.id);
      if (!job.nativeReady && prior && prior.status !== "needs_attention" && job.status === "needs_attention")
        alerts.upload({owner,id:job.draftId,failed:true}).catch(log);
    }
    for (const [key,job] of jobs) {
      if (job.status === "needs_attention" && next.get(key)?.status !== "needs_attention")
        alerts.upload({owner,id:job.draftId,failed:false}).catch(log);
    }
    jobs = next;
  }

  async function navigate({type,id}, who) {
    if (!id || who !== player()) return;
    const sheets = window.GridWildSheets;
    if (type === "inbox") {
      sheets.closeAll();
      await window.GridWildPlayerInteractions?.openInbox();
    } else if (type === "direct") {
      sheets.closeAll();
      window.GridWildPlayerInteractions?.openDirectChat(id);
    } else if (type === "survey") {
      sheets.open("quest");
      await window.ensureGridWildQuestDataLoaded?.();
      await window.ensureGridWildSurveyDataLoaded?.();
      if (who !== player() || sheets.getOpen() !== "quest") return;
      if (window.GridWildSurveyDesigner?.loadSurveys?.().some(row => row.id === id))
        window.GridWildQuests?.openSurveyInfo(id);
      else window.GridWildQuests?.openSurveyExplorer();
    } else if (type === "gps") {
      sheets.open("legend");
      document.getElementById("gwWalkToggle")?.scrollIntoView({block:"center"});
    } else if (type === "upload") {
      await window.GridWildDraftStorage?.ready?.();
      if (who !== player()) return;
      sheets.open("me");
      document.getElementById("gwOpenDrafts")?.click();
      const list = document.getElementById("gwDraftObservationsList");
      const draft = list?.querySelector('[data-draft-id="'+CSS.escape(id)+'"]');
      (draft || list)?.scrollIntoView({block:"center"});
    } else if (type === "quest") {
      sheets.open("quest");
      await window.ensureGridWildQuestDataLoaded?.().catch(() => {});
      if (who === player() && sheets.getOpen() === "quest") window.GridWildQuests?.openQuestStatus(id);
    } else if (type === "soon" || type === "ended" || type === "party_chat") {
      sheets.open("community");
      const party = await window.ensureGridWildPartyLoaded();
      if (who !== player()) return;
      if (!party.getAllParties().some(p => p.id === id) || type === "ended")
        await window.GridWildPartyLive.loadParty({forceHistory:true});
      if (who !== player() || sheets.getOpen() !== "community") return;
      const p = party.getAllParties().find(row => row.id === id);
      if (!p) return toast("Open Party when connected to see this walk.");
      if (type === "ended" || p.mode === "ended") party.openPartyRecap(id);
      else {
        party.openPartyCover(id);
        if (type === "party_chat") document.getElementById("gwPartyCoverChat")?.scrollIntoView({block:"center"});
      }
    }
  }

  async function openTap() {
    if (!ready || !owner || document.hidden || !window.GridWildSheets) return;
    if (opening) { queuedTap = true; return; }
    opening = true;
    const who = owner;
    try { await navigate(await alerts.take({owner:who}),who); }
    catch { toast("Couldn’t open that alert. Try again from the HUD."); }
    finally {
      opening = false;
      if (queuedTap) { queuedTap = false; openTap(); }
    }
  }

  async function account(event) {
    const who = player();
    if (!who && event?.type !== "gwAccountChanged") return;
    if (owner !== who) {
      switching = event?.type === "gwAccountChanged" || !!owner;
      owner = who;
      questKey = partyKey = target = sent = null;
      jobs.clear();
      ready = false;
    }
    if (event?.type === "gwBootstrapReady") switching = false;
    const settings = await alerts.account({owner:who});
    if (who !== player()) return;
    ready = true;
    updatePermission(settings);
    syncParty(event);
    syncQuest();
    checkArrival();
    uploads();
    openTap();
  }

  function acknowledge(read) {
    if (!read.owner || read.owner !== player()) return;
    alerts.acknowledge(read).catch(log);
  }
  window.GridWildAlerts = {controls,partyFinished,acknowledge,request:(explicit=false) => request(explicit).catch(log)};
  document.addEventListener("click",e => {
    if (e.target.closest("#gwNotificationOptions")) preferences.open().catch(log);
    if (e.target.closest("#gwAlertSettings")) request(true).catch(log);
  });
  for (const name of ["gwAccountChanged","gwBootstrapReady","DOMContentLoaded"])
    window.addEventListener(name,event => account(event).catch(log));
  for (const name of ["gwActivePartyChanged","gwPartiesChanged"]) window.addEventListener(name,syncParty);
  for (const name of ["gwQuestNavigationChanged","gwQuestEmbarked","gwQuestFinished","gwQuestContinuityChanged"])
    window.addEventListener(name,() => queueMicrotask(syncQuest));
  window.addEventListener("gwUserLocationUpdated",checkArrival);
  window.addEventListener("gwObservationOutboxChanged",uploads);
  alerts.addListener("opened",openTap);
  alerts.addListener("resumed",() => account().catch(log));
  document.addEventListener("visibilitychange",() => { if (!document.hidden) openTap(); });
})();
