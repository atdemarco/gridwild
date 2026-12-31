// Android only. Private field data lives beside the player's drafts, never in
// shared offline regions. Restoring this snapshot cannot mark gameplay online.
(function () {
  const store = window.GridWildDraftStorage;
  const key = "joined-surveys-v1";
  const state = () => window.__gwState || (window.__gwState = {});
  function player() {
    const id = window.GridWildAPI.getPlayerId();
    return id && window.GridWildAPI.getSessionToken() && store.owner() === "player:" + id ? id : null;
  }
  const disconnected = () => navigator.onLine === false ||
    ["offline", "limited", "signin"].includes(window.GridWildConnectivity?.getState().status);
  let revision = 0, savedAt = 0, restored = false, warning = "", saving = false;
  let loading = Promise.resolve(), snapshotOwner;
  const readOnly = () => restored || disconnected();
  const preview = new Map();
  function update(root = document) {
    const locked = readOnly();
    const when = savedAt ? new Date(savedAt).toLocaleString() : "";
    const label = warning || (saving ? "Saving joined surveys…" :
      when ? "Joined surveys saved on this phone · " + when :
      locked ? "No joined surveys saved yet. Open GridWild online first." : "");
    for (const node of root.querySelectorAll("[data-field-status]")) {
      node.textContent = [label, locked && "Reconnect to change membership or generate quests. Show and Hide are temporary."].filter(Boolean).join(" ");
      node.hidden = !node.textContent;
    }
    for (const button of root.querySelectorAll(".gwSurveyJoinBtn,#gwSurveyInfoJoin,#gwSurveyGenerate,#gwSurveyInfoDelete,#gwSurveyInfoEdit,#gwSurveyInfoShare")) {
      button.disabled = locked;
    }
    const generate = root.querySelector("#gwGenerateQuestBtn");
    if (generate) generate.disabled = disconnected();
  }

  // Only persist confirmed memberships and the fields used by the HUD and rules.
  function snapshot(id) {
    const data = state();
    const members = new Map((data.playerSurveys || [])
      .filter(row => row.joined === true && row.player_id === id)
      .map(row => [row.survey_id, !!row.visible]));
    const surveys = [], playerSurveys = [];
    for (const row of data.surveys || []) {
      const s = row.survey_json || row;
      if (!s.id || !members.has(s.id) || (row.id && row.id !== s.id)) continue;
      const { name, description, geometries, targetTaxon, timeRange, startDate, endDate } = s;
      surveys.push({
        id: s.id, owner_player_id: row.owner_player_id, public_mode: row.public_mode,
        updated_at: row.updated_at || s.updatedAt,
        survey_json: { id: s.id, name, description, geometries, targetTaxon, timeRange, startDate, endDate }
      });
      playerSurveys.push({ player_id: id, survey_id: s.id, joined: true, visible: members.get(s.id) });
    }
    return { player: id, savedAt: Date.now(), surveys, playerSurveys };
  }
  async function save(event) {
    const id = player();
    if (!id || event.detail?.offline || event.detail?.preview) return;
    if (event.type === "gwSurveyDataReady") {
      restored = false;
      state().offlineSurveyChecked = true;
      snapshotOwner = id;
      preview.clear();
    }
    if (restored) return;
    if (!state().surveyDataLoaded) {
      // A link can confirm a join before the directory has finished loading.
      // Fetch the full membership list instead of overwriting it with one row.
      await Promise.resolve();
      if (id !== player()) return;
      window.ensureGridWildSurveyDataLoaded().catch(() => {
        if (id === player()) {
          warning = "Open Explore Surveys online to finish saving membership changes.";
          update();
        }
      });
      return;
    }
    const seq = ++revision;
    saving = true;
    warning = "";
    update();
    try {
      const data = snapshot(id);
      await store.changeMeta(key, old => seq === revision && id === player() ? data : old);
      if (seq === revision) savedAt = data.surveys.length ? data.savedAt : 0;
    } catch {
      if (seq === revision) warning = "Couldn’t save joined surveys. Check phone storage and refresh online.";
    } finally {
      if (seq === revision) {
        saving = false;
        update();
      }
    }
  }
  async function restore() {
    const id = player(), seq = ++revision;
    snapshotOwner = null;
    savedAt = 0;
    warning = "";
    saving = restored = false;
    preview.clear();
    if (!id) return;
    try {
      const data = await store.readMeta(key);
      if (seq !== revision || id !== player() || state().surveyDataLoaded ||
          data?.player !== id || !data.surveys?.length || !Array.isArray(data.playerSurveys)) return;
      savedAt = data.savedAt;
      snapshotOwner = id;
      restored = true;
      Object.assign(state(), { surveys: data.surveys, playerSurveys: data.playerSurveys });
      window.dispatchEvent(new CustomEvent("gwSurveyDataReady", {
        detail: { offline: true, surveys: data.surveys }
      }));
    } catch {
      if (seq === revision) warning = "Couldn’t read saved surveys. Reconnect to refresh.";
    } finally {
      update();
    }
  }
  function localChange(id, patch) {
    if (typeof patch.visible !== "boolean" || patch.joined !== undefined ||
        !window.GridWildSurveyLayer.isJoined(id)) {
      window.showGridWildToast?.("Reconnect to change survey membership.");
      return false;
    }
    preview.set(id, patch.visible);
    window.dispatchEvent(new CustomEvent("gwSurveyStateChanged", { detail: { preview: true } }));
    return true;
  }

  // No image bytes, notes, or iNaturalist IDs. Never enter the claim pipeline.
  function photos() {
    if (!player()) return [];
    const items = [];
    for (const { id, location, date, suggestedId: taxon } of store.fieldPhotos()) {
      const time = new Date(date);
      if (!date || !Number.isFinite(time.getTime()) ||
          !window.GridWildDraftObservations.hasUsableLocation(location)) continue;
      const pad = n => String(n).padStart(2, "0");
      items.push({
        id, source: "local_photo", hasPhoto: true, observed_on: date,
        observedDate: [time.getFullYear(), pad(time.getMonth()+1), pad(time.getDate())].join("-"),
        lat: Number(location.lat), lng: Number(location.lng), accuracy: Number(location.accuracyMeters),
        iconic_taxon_name: taxon.iconicTaxon || taxon.kingdom, taxonName: taxon.taxonName,
        taxonId: taxon.taxonId
      });
    }
    return items;
  }
  function questPreview(quest, qualifies) {
    if (String(quest.dbId || quest.id) !== String(state().activeQuestId) ||
        window.GridWildIdentify?.isIdentificationQuest?.(quest)) return "";
    const evidence = window.GridWildQuestEvidence;
    const unique = evidence.isTargetSetUniqueProgressQuest(quest);
    const seen = unique && evidence.getClaimedTargetCellKeys(quest);
    const times = [];
    for (const photo of photos()) {
      if (!qualifies(photo, quest)) continue;
      if (unique) {
        const cell = evidence.targetCellKeyForObservation(photo);
        if (seen.has(cell)) continue;
        seen.add(cell);
      }
      times.push(new Date(photo.observed_on).toLocaleString([], {dateStyle:"medium", timeStyle:"short"}));
    }
    if (!times.length) return "";
    const unit = unique ? "square" : "draft";
    return '<details style="color:#f4d693;font-size:13px;margin:8px 0"><summary>Possible evidence · ' +
      times.length + " " + unit + (times.length === 1 ? "" : "s") +
      ' awaiting verification</summary>Submit saved photos to iNaturalist and check evidence online for credit.<br>' +
      times.join("<br>") + "</details>";
  }
  function refreshDrafts() {
    const root = document.querySelector("[data-field-evidence]");
    if (root) {
      const quest = window.GridWildQuests.getVisibleQuests().find(q => String(q.id) === root.dataset.fieldEvidence);
      root.innerHTML = quest ? window.GridWildQuestEvidence.previewDrafts(quest) : "";
    }
    window.GridWildSurveyProgress?.invalidate?.();
  }
  window.GridWildOfflineField = {
    disconnected, readOnly, photos, questPreview, update, localChange,
    hasPlayer: () => !!player(),
    ownsSnapshot: id => !!id && snapshotOwner === id && id === player(),
    visibility: id => preview.get(id), ready: () => loading,
    notice: '<div data-field-status class="gw-muted" role="status" hidden></div>'
  };
  window.addEventListener("gwSurveyDataReady", save, true);
  window.addEventListener("gwSurveyStateChanged", save);
  window.addEventListener("gwDraftStorageChanged", refreshDrafts);
  for (const event of ["gwConnectionChanged", "offline", "online"])
    window.addEventListener(event, () => update());
  window.addEventListener("gwBootstrapReady", () => {
    if (!player()) return;
    if (state().surveyDataLoaded) {
      window.dispatchEvent(new CustomEvent("gwSurveyDataReady", { detail: { surveys: state().surveys } }));
    } else if (!state().offlineSurveyChecked || restored || state().playerSurveys?.some(s => s.joined)) {
      window.ensureGridWildSurveyDataLoaded().catch(() => {});
    }
  });
  function reset() {
    state().offlineSurveyChecked = false;
    loading = restore();
  }
  window.addEventListener("gwAccountChanged", reset);
  window.addEventListener("storage", e => {
    if (!e.key || ["gwAccount","gwPlayerId"].includes(e.key)) reset();
  });
  reset();
})();
