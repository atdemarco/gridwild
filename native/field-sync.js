// Foreground reconciliation of completed Android submissions. WorkManager owns
// all upload retries. This module can read receipts but cannot enqueue photos.
(function () {
  const store = window.GridWildDraftStorage;
  const outbox = window.GridWildObservationOutbox;
  const auth = window.GridWildINatAuth;
  const evidence = window.GridWildQuestEvidence;
  const offline = window.GridWildOfflineField;
  const player = () => offline.hasPlayer() ? window.GridWildAPI.getPlayerId() : "";
  const session = () => window.GridWildAPI.getSessionToken();
  const linked = () => Number(auth.getUser()?.id || outbox.linkedUser());
  const key = user => "field-results-v1:" + user;
  const identity = () => player() && linked() ? player() + "/" + linked() : "";
  let owner = "", version = 0, results = {}, timer, retryTimer, running = false;
  let again = false, failed = false, retryUsed = false, questReadAt = 0;

  function active() {
    const id = window.__gwState?.activeQuestId;
    if (!id) return null;
    const quest = window.GridWildQuests.getVisibleQuests().find(q =>
      q.dbId === id && q.status === "active" && !q._optimistic);
    if (!quest || quest.recipe.evidence === "identification" ||
        quest.recipe.objectiveType === "identify_unknowns") return null;
    return quest;
  }
  function submission() {
    const quest = active();
    return { quest: quest?.dbId || null, started: quest?.startedAt || null };
  }
  function records() {
    if (!owner || owner !== identity()) return [];
    return Object.values(results).map(row => row.record).filter(Boolean);
  }
  function publish() {
    window.dispatchEvent(new Event("gwQuestObservationsUpdated"));
    window.GridWildQuests?.refreshOpenQuestStatus?.();
  }

  const panel = document.createElement("div");
  panel.id = "gwFieldSyncAttention";
  panel.hidden = true;
  panel.innerHTML = '<p role="status"></p><button class="gw-mini-btn" type="button">Retry field sync</button>';
  document.getElementById("gwOfflineMessage")?.after(panel);
  const retry = panel.querySelector("button");
  function attention(message = "") {
    if (message && panel.hidden) window.showGridWildToast?.(message + " Tap the connection pill to retry.");
    panel.hidden = !message;
    panel.querySelector("p").textContent = message;
    retry.disabled = false;
  }
  retry.onclick = async () => {
    retry.disabled = true;
    const epoch = version;
    try {
      // Re-read server state first in case a claim succeeded but its reply was lost.
      if (await window.GridWildConnectivity.check("retry") && epoch === version) schedule(0);
    } finally { retry.disabled = false; }
  };

  function collect(user) {
    const pending = new Map();
    const add = (id, who, account, field) => {
      id = String(id);
      if (field && who === player() && Number(account) === user &&
          /^[1-9]\d*$/.test(id) && !results[id]) pending.set(id, field);
    };
    // Cleanup atomically transfers the context from the job to its receipt.
    for (const job of outbox.getJobs())
      if (job.status === "completed") add(job.observationId, job.playerId, job.inatUserId, job.field);
    for (const { handoff: h, field } of store.uploadReceipts())
      add(h.inatObservationId, h.gridwildPlayerId, h.inatUserId, field);
    return pending;
  }
  function localRecord(obs, raw) {
    // Do not persist private coordinates, URLs or image data in the results index.
    if (raw.obscured || [raw.geoprivacy,raw.taxon_geoprivacy].some(v => v && v !== "open") ||
        !raw.geojson?.coordinates || !obs.hasPhoto) return null;
    if (raw.private_geojson) obs = window.GridWildQuestObservations.normalize(
      { ...raw, private_geojson: null }, { inatId: Number(raw.user.id) });
    const { id, lat, lng, accuracy, observed_on, observedDate, iconic_taxon_name,
      taxonName, taxonId, ancestorIds, ancestors, hasPhoto, source, taxon } = obs;
    return { id, lat, lng, accuracy, observed_on, observedDate, iconic_taxon_name,
      taxonName, taxonId, ancestorIds, ancestors, hasPhoto, source, taxon };
  }
  const connected = () => !document.hidden && !offline.disconnected() &&
    window.__gwState?.bootstrapReady && window.GridWildConnectivity.getState().status === "online";
  async function sync() {
    const user = linked(), token = session(), epoch = version, scope = identity();
    if (!scope) return;
    const current = () => version === epoch && scope === identity() && token === session();
    await store.ready();
    if (!current()) return;
    if (owner !== scope) {
      const data = await store.readMeta(key(user));
      if (!current()) return;
      results = data || {};
      owner = scope;
      if (Object.keys(results).length) publish();
    }
    if (!connected()) return;
    const pending = collect(user);
    if (!pending.size) {
      failed = retryUsed = false;
      return attention();
    }
    const online = () => current() && connected() && Number(auth.getUser()?.id) === user;
    if (!online()) {
      await auth.refresh();
      if (!current() || !connected()) return;
      if (!online()) throw Error("link");
    }
    const hasQuest = [...pending.values()].some(f => f.quest && f.quest === window.__gwState.activeQuestId);
    // Share the normal wake refresh. On a long-running foreground session
    // check once per batch in case a second phone paused the original quest.
    if (hasQuest && (!window.__gwState.questDataLoaded || Date.now() - questReadAt > 10000)) {
      await window.ensureGridWildQuestDataLoaded({ force: true });
      if (!online()) return;
      if (!window.__gwState.questDataLoaded) throw Error("quest");
    }
    const ids = [...pending.keys()];
    let missing = false, claimFailed = false;
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const response = await auth.apiFetch("https://api.inaturalist.org/v1/observations/" + batch.join(","));
      if (!response.ok) throw Error("read");
      const body = await response.json();
      if (!online()) return;
      const byId = new Map((body.results || []).map(raw => [String(raw.id), raw]));
      const additions = {}, found = [];
      for (const id of batch) {
        if (!online()) return;
        const raw = byId.get(id);
        const obs = window.GridWildQuestObservations.normalize(raw, { inatId: user });
        if (!obs?.hasPhoto) { missing = true; continue; }
        const field = pending.get(id);
        const quest = active();
        if (field.quest && field.quest === window.__gwState.activeQuestId) {
          if (claimFailed || !quest || window.GridWildQuestContinuity.isReadOnly(quest)) {
            claimFailed = true;
            continue;
          }
          const sameQuest = q => q?.dbId === field.quest && (q.startedAt === field.started ||
            Date.parse(q.startedAt) === Date.parse(field.started));
          if (sameQuest(quest)) {
            const stillActive = () => online() && sameQuest(active()) &&
              !window.GridWildQuestContinuity.isReadOnly(quest);
            const outcome = await evidence.claimSubmitted(quest, obs, stillActive);
            if (!online()) return;
            if (outcome === "retry") { claimFailed = true; continue; }
          }
        }
        found.push(raw);
        additions[id] = { record: localRecord(obs, raw) };
      }
      if (!current()) return;
      if (found.length) {
        const saved = await store.changeMeta(key(user), previous =>
          current() ? { ...previous, ...additions } : previous);
        if (!current()) return;
        results = saved;
        window.GridWildTripFinds?.acceptUploads?.(found);
        publish();
      }
    }
    if (claimFailed) throw Error("quest");
    if (missing) {
      if (retryUsed) throw Error("read");
      retryUsed = true;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => schedule(0), 15000);
      return;
    }
    clearTimeout(retryTimer);
    retryUsed = failed = false;
    attention();
  }
  function schedule(delay = 800) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (running) { again = true; return; }
      running = true;
      const epoch = version;
      try { await sync(); }
      catch (err) {
        if (epoch !== version || !connected()) return;
        failed = true;
        questReadAt = 0;
        attention(err.message === "link" ? "Reconnect iNaturalist in Me to check submitted photos." :
          err.message === "quest" ? "Some quest evidence still needs verification." :
          "Couldn’t check all submitted photos. Your uploads are safe.");
      } finally {
        running = false;
        if (again) { again = false; if (!failed) schedule(); }
      }
    }, delay);
  }
  function reset() {
    version++;
    clearTimeout(timer);
    clearTimeout(retryTimer);
    owner = "";
    questReadAt = 0;
    results = {};
    retryUsed = failed = again = false;
    attention();
  }
  window.GridWildFieldSync = {
    submission, records,
    uploaded(detail) {
      if (!outbox.getJob(detail?.draftId)?.field) return false;
      schedule();
      return true;
    }
  };
  window.addEventListener("gwAccountChanged", () => { reset(); schedule(); });
  window.addEventListener("gwINatDisconnected", reset);
  window.addEventListener("gwINatAuthChanged", () => {
    if (owner && owner !== identity()) reset();
    if (auth.getUser()) schedule();
  });
  window.addEventListener("gwConnectionRestored", () => schedule());
  window.addEventListener("gwQuestDataReady", () => { questReadAt = Date.now(); });
  window.addEventListener("gwObservationOutboxChanged", () => {
    if (identity() !== owner) schedule();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) schedule(); });
  schedule();
})();
