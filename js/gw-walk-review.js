// Personal walk results. These values never enter the party report or replay payload.
/* global module */
(function () {
  const observationId = value => /^[1-9]\d*$/.test(String(value)) ? String(value) : "";

  function summarize({ player, inat, start, end, rows, drafts, receipts, records, evidence, questId, target }) {
    const during = value => {
      const time = Date.parse(value);
      return time >= start && time <= end;
    };
    const mine = rows?.filter(row => player && row.playerId === player);
    const included = new Set(mine?.map(row => row.draftId).filter(Boolean));
    const belongs = row => mine ? included.has(row.id) : during(row.observedAt || row.createdAt);
    const ids = new Set();
    const uploaded = new Set();
    const genera = new Set();
    const add = value => {
      const id = observationId(value);
      if (id) ids.add(id);
    };
    const partyFinds = new Set();
    for (const row of mine || []) {
      const id = observationId(row.inatObservationId) || /^inat:([1-9]\d*)$/.exec(row.draftId)?.[1];
      partyFinds.add(id ? "inat:" + id : row.draftId || row);
      if (id) {
        add(id);
        if (row.draftId) uploaded.add(row.draftId);
      }
    }
    for (const row of receipts) {
      if (!belongs(row) || !player || row.handoff?.gridwildPlayerId !== player) continue;
      uploaded.add(row.id);
      if (!inat || String(inat) === String(row.handoff.inatUserId)) add(row.handoff.inatObservationId);
    }
    let pending = 0, pendingPhotos = 0;
    for (const draft of drafts) {
      if (!belongs(draft) || draft.editorSavedAt === null || !draft.photos?.length) continue;
      const h = draft.handoff || {};
      if (h.gridwildPlayerId && h.gridwildPlayerId !== player) continue;
      if (uploaded.has(draft.id)) continue;
      if (h.status === "uploaded" && draft.status === "uploaded" && !draft.localConflict) {
        if (!inat || String(inat) === String(h.inatUserId)) add(h.inatObservationId);
      } else {
        pending++;
        pendingPhotos += draft.photos.length;
      }
    }
    // Never attach a same-day observation to a walk without a time or explicit link.
    for (const o of records) {
      if (o.evidencePending || o.source === "draft" || o.source === "local_photo") continue;
      const time = o.time_observed_at || o.observed_on;
      if (!mine && /[T ]\d\d:\d\d/.test(time) && during(time)) add(o.id);
      if (!ids.has(String(o.id))) continue;
      const name = o.genus_name || /^([A-Z][a-z]+) [a-z-]+/.exec(o.taxonName || "")?.[1];
      if (name && (!o.taxon_rank || ["genus","species","subspecies","variety","form","hybrid"].includes(o.taxon_rank)))
        genera.add(name);
    }
    const claimed = new Set(), squares = new Set();
    for (const row of evidence) {
      // The quest created specifically for this walk survives cache eviction.
      // For general quests and party reports require the underlying find as well.
      const dedicated = !mine && target && questId && row.quest_id === questId;
      const p = row.payload || {};
      if (!player || row.player_id !== player || !observationId(row.obs_id) ||
          (!dedicated && !ids.has(String(row.obs_id))) ||
          (questId && row.quest_id !== questId) || row.source === "identification" ||
          (row.verification_status && row.verification_status !== "verified") ||
          (inat && p.inat_user_id && String(p.inat_user_id) !== String(inat)) ||
          !["verified", "counted"].includes(row.status) || row.mocked || p.mocked ||
          row.pendingRealSubmit || p.pending_real_submit) continue;
      claimed.add(String(row.obs_id));
      if (p.target_cell_key) squares.add(p.target_cell_key);
    }
    return { ids: [...ids], pending, pendingPhotos, genera: [...genera],
      claims: claimed.size, squares: squares.size, counted: mine ? partyFinds.size : undefined };
  }

  if (typeof window === "undefined") {
    module.exports = { summarize };
    return;
  }

  const number = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const player = () => window.GridWildAPI.getPlayerId();
  const owner = () => [player(), window.GridWildDraftStorage?.owner()].join("/");
  const watchers = new Set();

  function mount(host, walk) {
    const original = owner();
    let worker, timer;
    function stop() {
      clearTimeout(timer);
      worker?.terminate();
      watchers.delete(schedule);
      host.replaceChildren();
    }
    function schedule() {
      if (!host.isConnected || owner() !== original) return stop();
      worker?.terminate();
      worker = null;
      clearTimeout(timer);
      timer = setTimeout(render, 80);
    }
    function render() {
      if (!host.isConnected || owner() !== original) return stop();
      worker?.terminate();
      const records = window.GridWildSurveyProgress.coverageRecords();
      const drafts = window.GridWildDraftStorage;
      const result = summarize({
        ...walk, end: walk.end || Math.min(Date.now(), walk.until || Infinity), player: player(),
        inat: window.GridWildINatAuth?.getUser?.()?.id, records,
        rows: walk.partyRows?.(),
        drafts: drafts?.displayRows() || [], receipts: drafts?.uploadReceipts() || [],
        evidence: window.__gwState?.questEvidence || []
      });
      const { ids, pending, pendingPhotos, claims, squares, counted, genera } = result;
      const lines = [];
      if (counted != null) lines.push(`${number(counted, "find")} counted for your party.`);
      if (pending) lines.push(`${number(pendingPhotos, "photo")} saved in ${number(pending, "draft")} awaiting upload.`);
      if (ids.length) lines.push(`${number(ids.length, "observation")} on iNaturalist.`);
      if (walk.target) lines.push(`${squares} of ${number(walk.target, "target square")} verified.`);
      else if (claims) lines.push(`${number(claims, "quest observation")} verified${squares ? " across " + number(squares, "square") : ""}.`);
      if (!lines.length) lines.push(walk.end ? "No finds in your saved records for this walk." :
        "No saved finds yet. Save a photo to remember what you spotted.");
      const lessons = window.GridWildFieldCourses.track.lessons;
      const genus = [walk.genus, ...genera].find(g => lessons.some(l => l.pair.genera.includes(g)));
      const lesson = lessons.find(l => l.pair.genera.includes(genus));
      host.innerHTML = `
        <section class="gw-walk-results">
          <div class="gw-walk-label">Only you · ${walk.partyRows ? "Your contribution" : "Your walk"}</div>
          <h3></h3><ul>${lines.map(line => `<li>${line}</li>`).join("")}</ul>
          <p data-walk-coverage hidden></p>
          <button class="gw-mini-btn" type="button" data-walk-next></button>
        </section>`;
      const title = host.querySelector("h3");
      const focus = window.GridWildGenusAccounts[walk.genus]?.common?.toLowerCase() || walk.genus;
      if (walk.genus && genera.includes(walk.genus)) title.textContent = `You found ${focus}!`;
      else if (walk.genus) title.textContent = (walk.end ? "Your field clue · " : "Looking for ") + focus;
      else if (walk.target && squares === walk.target) title.textContent = "Every target covered!";
      else title.textContent = "What you recorded";
      const next = host.querySelector("[data-walk-next]");
      next.textContent = lesson ? "Practice " + lesson.title + " ›" : "Find nearby squares ›";
      next.onclick = () => {
        walk.leave();
        if (lesson) window.GridWildDuoClassroom.open({lessonId: lesson.id});
        else window.GridWildWalkGoals.open({ plan: true });
      };

      if (!ids.length) return;
      const surveys = (window.GridWildSurveyDesigner?.loadSurveys?.() || [])
        .filter(s => window.GridWildSurveyLayer?.isJoined(s.id))
        .map(({name, geometries, timeRange, startDate, endDate, targetTaxon}) =>
          ({name, geometries, timeRange, startDate, endDate, targetTaxon}));
      if (!surveys.length) return;
      const note = host.querySelector("[data-walk-coverage]");
      note.hidden = false;
      note.textContent = "Checking your saved survey history…";
      const finish = (result) => {
        if (!note.isConnected || owner() !== original) return;
        worker?.terminate();
        if (!result) note.textContent = "Survey coverage unavailable. Reopen this report to retry.";
        else note.textContent = `${number(result.sampled, "survey square")} confirmed · ` +
          (result.partial ? "Partial history. Older Atlas records are unavailable."
            : `${result.added} new in your saved history.`);
      };
      try {
        const task = (worker = new Worker("js/gw-survey-coverage.js"));
        task.onmessage = ({data}) => { if (task === worker) finish(data.result); };
        task.onerror = () => { if (task === worker) finish(null); };
        task.postMessage({
          ...window.GridWildSurveyProgress.workerInput(records),
          walk: {surveys, ids, start: walk.start}
        });
      } catch {
        finish(null);
      }
    }
    watchers.add(schedule);
    render();
    return stop;
  }

  for (const event of ["gwQuestDataReady", "gwQuestEvidenceChanged", "gwDraftStorageChanged",
    "gwQuestObservationsUpdated", "gwRecentINatUpdated", "gwSurveyDataReady", "gwSurveyStateChanged",
    "gwINatAuthChanged", "gwINatDisconnected", "gwAccountChanged", "gwPartyEvidenceChanged", "storage"])
    window.addEventListener(event, () => watchers.forEach(refresh => refresh()));
  window.GridWildWalkReview = { mount };
})();
