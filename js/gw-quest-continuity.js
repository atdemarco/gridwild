// Account-scoped, read-only recovery of the last confirmed active quest.
(function () {
  const storage = window.GridWildDraftStorage;
  if (!storage?.changeMeta) return;
  const KEY = "active-quest-v1";
  const writer = window.crypto.randomUUID();
  const copy = (value) => JSON.parse(JSON.stringify(value));
  let saved = null,
    loaded = false,
    scope = null,
    player = null,
    epoch = 0,
    revision = 0,
    writeSequence = 0,
    restorePromise = null,
    writing = 0,
    restoring = false;
  let knownActive,
    fresh = false,
    fingerprint = null;
  const state = {
    restored: false,
    ready: false,
    saving: false,
    error: "",
    conflict: false,
    confirmedAt: null
  };
  const currentPlayer = () => String(window.GridWildAPI?.getPlayerId?.() || "");
  const owns = () => scope === storage.owner() && player === currentPlayer();
  const idOf = (value) => String(value?.dbId || value?.id || "");
  const runtime = () => window.__gwState || (window.__gwState = {});
  const clean = (value) =>
    JSON.parse(
      JSON.stringify(value, (key, item) => {
        if (
          /token|secret|authorization|dataUrl|^__|cellKeySet/i.test(key) ||
          typeof item === "function"
        )
          return undefined;
        if (typeof item === "string" && /^data:image\//i.test(item)) return undefined;
        return item;
      })
    );
  const fields = (value, names) =>
    Object.fromEntries(
      names.filter((name) => value?.[name] !== undefined).map((name) => [name, clean(value[name])])
    );
  const verified = (row) =>
    ["verified", "counted"].includes(String(row.status).toLowerCase()) &&
    String(row.player_id) === currentPlayer() &&
    !row.mocked &&
    !row.payload?.mocked &&
    !row.pendingRealSubmit &&
    !row.payload?.pending_real_submit;
  const statusOf = (quest) =>
    String(quest?.player_quests?.[0]?.status || quest?.status || "").toLowerCase();
  function validTarget(recipe = {}) {
    const target = recipe.target,
      mode = recipe.targetLocation || target?.mode;
    const finite = (value) =>
      value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
    if (mode === "anywhere") return true;
    if (!target) return false;
    if (mode === "target_set")
      return (
        Array.isArray(target.cells) &&
        target.cells.length > 0 &&
        target.cells.every((cell) => finite(cell.ix) && finite(cell.iy))
      );
    if (mode === "patch_polygon")
      return (
        Array.isArray(target.rings) &&
        target.rings.length > 0 &&
        target.rings.every(
          (ring) =>
            Array.isArray(ring) &&
            ring.length >= 3 &&
            ring.every((point) => finite(point.lat ?? point[0]) && finite(point.lng ?? point[1]))
        )
      );
    return (finite(target.ix) && finite(target.iy)) || (finite(target.lat) && finite(target.lng));
  }
  function candidate() {
    const data = runtime(),
      id = String(data.activeQuestId || "");
    const raw = (data.quests || []).find((quest) => String(quest.id) === id);
    if (!id || !raw || statusOf(raw) !== "active") return null;
    if (
      raw.player_quests?.some((row) => row.player_id && String(row.player_id) !== currentPlayer())
    )
      throw Error("This quest belongs to another explorer. Reconnect to refresh quests.");
    const quest = fields(raw, [
      "id",
      "title",
      "description",
      "recipe",
      "quest_type",
      "status",
      "reward_wildpoints",
      "created_at",
      "accepted_at",
      "completed_at"
    ]);
    quest.player_quests = (raw.player_quests || []).map((row) =>
      fields(row, ["id", "player_id", "status", "accepted_at", "completed_at", "rewarded_at"])
    );
    if (!quest.recipe?.target) {
      const layer = window.GridWildQuestLayer?.getActiveQuest?.();
      if (idOf(layer) === id && layer.__gwNormalizedTarget)
        quest.recipe = { ...quest.recipe, target: clean(layer.__gwNormalizedTarget) };
    }
    if (!validTarget(quest.recipe))
      throw Error("This quest target is not ready for offline use. Reconnect before leaving.");
    const evidence = (data.questEvidence || raw.quest_evidence || [])
      .filter((row) => String(row.quest_id) === id && verified(row))
      .map((row) =>
        fields(row, [
          "id",
          "player_id",
          "quest_id",
          "obs_id",
          "source",
          "status",
          "claimed_at",
          "evidence_type",
          "target_type",
          "target_id",
          "external_id",
          "confidence",
          "verification_status",
          "payload"
        ])
      );
    quest.quest_evidence = evidence;
    return { quest, evidence, activeQuestId: id };
  }
  function updateUi() {
    window.dispatchEvent(new CustomEvent("gwQuestContinuityChanged"));
    document.querySelectorAll("[data-gw-quest-continuity]").forEach((element) => {
      element.innerHTML = notice(element.dataset.gwQuestContinuity);
    });
    document.querySelectorAll("[data-gw-quest-online]").forEach((button) => {
      if (button.dataset.gwQuestTerminal !== "true")
        button.disabled = isReadOnly(button.dataset.gwQuestOnline);
    });
    const badge = document.getElementById("gwActiveQuestSaved");
    if (badge) badge.textContent = hudLabel(runtime().activeQuestId);
    window.refreshQuestBadge?.();
  }
  function label(id) {
    if (!owns() || !id || String(runtime().activeQuestId || "") !== String(id)) return "";
    if (state.error) return `Offline quest: ${state.error}`;
    if (state.saving) return "Saving quest for offline use…";
    if (state.restored || navigator.onLine === false) {
      const when = state.confirmedAt ? new Date(state.confirmedAt).toLocaleString() : "";
      return `Saved quest · progress last confirmed${when ? " " + when : ""}. Reconnect to verify new evidence.`;
    }
    return state.ready ? "Quest saved for offline use." : "";
  }
  function notice(id) {
    const message = label(id);
    if (!message) return "";
    const escaped = message.replace(
      /[&<>"']/g,
      (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
    );
    return `<div class="gw-muted" role="status" style="font-size:11px;line-height:1.4;margin:6px 0;">${escaped}</div>`;
  }
  function hudLabel(id) {
    if (!owns() || !id) return "";
    const quest = window.GridWildQuests?.getVisibleQuests?.().find(
      (row) => idOf(row) === String(id)
    );
    // Field Actions draws the target before the server has assigned a quest ID.
    if (!quest) {
      const active = window.GridWildQuestLayer?.getActiveQuest?.();
      return active?._optimistic && idOf(active) === String(id) ? "Starting quest…" : "";
    }
    if (state.error) return "Offline quest copy needs attention";
    const progress = window.GridWildQuests?.isIdentificationQuest?.(quest)
      ? window.GridWildIdentify?.getQuestProgress?.(quest)
      : window.GridWildQuestEvidence?.getQuestProgress?.(quest);
    const count = progress
      ? `${progress.claimed}/${progress.target} ${progress.mode === "target_cells" ? "squares" : "evidence"} confirmed · `
      : "";
    return (
      count +
      (state.restored || navigator.onLine === false
        ? "saved copy"
        : state.saving
          ? "saving offline copy…"
          : state.ready
            ? "offline ready"
            : "")
    );
  }
  function isReadOnly(quest) {
    const id = typeof quest === "object" ? idOf(quest) : String(quest || "");
    return (
      navigator.onLine === false ||
      window.GridWildOfflineField?.disconnected() ||
      !window.GridWildOnline?.isReady?.() ||
      !owns() ||
      state.conflict ||
      (state.restored && id === String(runtime().activeQuestId || ""))
    );
  }
  async function capture(options = {}) {
    if (restoring || !loaded || !owns() || !player || (state.conflict && !options.confirmed))
      return false;
    if (
      runtime().activeQuestId &&
      !(runtime().quests || []).some(
        (quest) => String(quest.id) === String(runtime().activeQuestId)
      ) &&
      !options.clear
    )
      return false;
    let value;
    try {
      value = candidate();
    } catch (error) {
      state.error = error.message;
      state.ready = false;
      updateUi();
      return false;
    }
    if (!value && !saved?.quest && !options.clear) return false;
    const hash = storage.stableJson(value);
    if (hash === fingerprint && !options.confirmed) return true;
    fingerprint = hash;
    revision++;
    const sequence = ++writeSequence,
      version = epoch,
      owner = scope,
      playerId = player,
      base = saved?.version || null;
    const record = {
      schema: 1,
      playerId,
      ...(value || { quest: null, evidence: [], activeQuestId: null }),
      confirmedAt: options.confirmed || value?.quest ? new Date().toISOString() : state.confirmedAt,
      version: window.crypto.randomUUID(),
      writer,
      sequence
    };
    state.saving = true;
    state.ready = false;
    state.error = "";
    updateUi();
    writing++;
    try {
      let conflict = false;
      const result = await storage.changeMeta(KEY, (current) => {
        if (version !== epoch || sequence !== writeSequence || !owns() || owner !== scope)
          return current;
        if ((current?.version || null) !== base && current?.writer !== writer) {
          conflict = true;
          return current;
        }
        return record;
      });
      if (version !== epoch || sequence !== writeSequence || !owns()) return false;
      if (conflict) {
        saved = result;
        state.conflict = true;
        revision++;
        throw Error("The saved active quest changed in another tab. Reconnect to refresh it.");
      }
      saved = record;
      state.ready = !!record.quest;
      state.confirmedAt = record.confirmedAt;
      state.conflict = false;
      return true;
    } catch (error) {
      if (version === epoch && owns()) {
        state.error = error.message;
        fingerprint = null;
      }
      return false;
    } finally {
      writing--;
      if (version === epoch && sequence === writeSequence) {
        state.saving = false;
        updateUi();
      }
    }
  }
  function draw(focus = false) {
    const quest = window.GridWildQuests?.getVisibleQuests?.().find(
      (row) => idOf(row) === String(runtime().activeQuestId || "")
    );
    if (quest) window.GridWildQuestLayer?.embark?.(quest, { restore: true, focus });
    else window.GridWildQuestLayer?.clear?.();
    window.GridWildQuests?.renderQuestListIntoPage?.();
    updateUi();
  }
  async function restore() {
    if (restorePromise) return restorePromise;
    if (loaded && owns() && fresh) return false;
    const version = epoch;
    scope = storage.owner();
    player = currentPlayer();
    const entry = (async () => {
      await storage.ready();
      const record = await storage.readMeta(KEY);
      if (version !== epoch || !owns()) return false;
      loaded = true;
      saved = record;
      if (fresh) return false;
      if (!record?.quest) return false;
      if (
        record.schema !== 1 ||
        record.playerId !== player ||
        record.activeQuestId !== String(record.quest.id) ||
        !validTarget(record.quest.recipe)
      ) {
        if (record.playerId === player)
          throw Error("The saved quest could not be read. Its original copy was kept.");
        return false;
      }
      if (knownActive !== undefined && String(knownActive || "") !== record.activeQuestId) {
        fresh = true;
        capture({ confirmed: true, clear: true });
        return false;
      }
      if (statusOf(record.quest) !== "active") return false;
      restoring = true;
      const data = runtime();
      data.quests = [copy(record.quest)];
      data.questEvidence = copy(record.evidence || []).filter(verified);
      data.activeQuestId = record.activeQuestId;
      data.questDataLoaded = false;
      state.restored = true;
      state.ready = true;
      state.confirmedAt = record.confirmedAt;
      state.error = "";
      fingerprint = storage.stableJson({
        quest: record.quest,
        evidence: record.evidence,
        activeQuestId: record.activeQuestId
      });
      draw(true);
      return true;
    })()
      .catch((error) => {
        if (version === epoch && owns()) {
          state.error = error.message;
          updateUi();
        }
        return false;
      })
      .finally(() => {
        if (restorePromise === entry) {
          restoring = false;
          restorePromise = null;
        }
      });
    restorePromise = entry;
    return restorePromise;
  }
  function bootstrap(data) {
    if (String(data?.player?.id || "") !== currentPlayer()) return;
    if (!owns()) {
      epoch++;
      revision++;
      saved = null;
      loaded = false;
      scope = storage.owner();
      player = currentPlayer();
      restorePromise = null;
      fingerprint = null;
      fresh = false;
      state.restored = false;
      state.ready = false;
      if (!Array.isArray(data.quests)) {
        runtime().quests = [];
        runtime().questEvidence = [];
      }
      window.GridWildQuestLayer?.clear?.();
    }
    knownActive = data.state?.active_quest_id || null;
    if (!loaded)
      restore().then(() => {
        if (fresh && owns()) capture({ confirmed: true, clear: true });
      });
    if (Array.isArray(data.quests)) {
      reconcile();
      return;
    }
    if (!knownActive || (saved?.quest && saved.activeQuestId !== String(knownActive))) {
      fresh = true;
      state.restored = false;
      runtime().activeQuestId = knownActive;
      runtime().quests = [];
      runtime().questEvidence = [];
      window.GridWildQuestLayer?.clear?.();
      capture({ confirmed: true, clear: true });
      window.GridWildQuests?.refreshOpenQuestStatus?.();
      updateUi();
    } else if (saved?.quest) {
      state.restored = true;
      draw(false);
    }
  }
  function reconcile() {
    if (!owns()) return;
    // A quest-list response cannot contain the client-only ID while Start Quest
    // is pending. Let the save replace it or the failure handler clear it.
    const active = window.GridWildQuestLayer?.getActiveQuest?.();
    if (active?._optimistic && idOf(active) === String(runtime().activeQuestId)) return;
    fresh = true;
    if (!loaded)
      restore().then(() => {
        if (fresh && owns()) capture({ confirmed: true, clear: true });
      });
    knownActive = runtime().activeQuestId || null;
    const raw = (runtime().quests || []).find((quest) => String(quest.id) === String(knownActive));
    if (!raw || statusOf(raw) !== "active") {
      runtime().activeQuestId = null;
      knownActive = null;
    }
    state.restored = false;
    state.conflict = false;
    draw(false);
    window.GridWildQuests?.refreshOpenQuestStatus?.();
    capture({ confirmed: true, clear: true });
  }
  function finish(id) {
    if (!owns() || String(runtime().activeQuestId || saved?.activeQuestId || "") !== String(id))
      return;
    runtime().activeQuestId = null;
    knownActive = null;
    fresh = true;
    state.restored = false;
    window.GridWildQuestLayer?.clear?.();
    capture({ confirmed: true, clear: true });
    updateUi();
  }
  function resetOwner() {
    epoch++;
    revision++;
    writeSequence++;
    saved = null;
    loaded = false;
    scope = storage.owner();
    player = currentPlayer();
    knownActive = undefined;
    fresh = false;
    fingerprint = null;
    restorePromise = null;
    Object.assign(state, {
      restored: false,
      ready: false,
      saving: false,
      error: "",
      conflict: false,
      confirmedAt: null
    });
    const data = runtime();
    data.activeQuestId = null;
    data.quests = [];
    data.questEvidence = [];
    data.questDataLoaded = false;
    window.GridWildQuestLayer?.clear?.();
    document
      .querySelectorAll(".gw-quest-modal-backdrop,.gw-evidence-selector-backdrop")
      .forEach((element) => element.remove());
    window.GridWildQuests?.renderQuestListIntoPage?.();
    updateUi();
    restore();
  }
  function identificationClaims(quest) {
    if (!owns() || !state.restored || idOf(quest) !== saved?.activeQuestId) return null;
    return (runtime().questEvidence || [])
      .filter(
        (row) => verified(row) && ["identification"].includes(row.source || row.evidence_type)
      )
      .map((row) => ({
        id: row.id,
        playerId: row.player_id,
        questId: row.quest_id,
        observationId: String(row.obs_id),
        externalId: row.external_id,
        status: row.status,
        serverSynced: true,
        taxonId: row.payload?.taxon_id,
        taxonName: row.payload?.taxon_name,
        claimedAt: row.claimed_at
      }));
  }
  window.addEventListener("gwQuestEmbarked", () => {
    fresh = true;
    state.restored = false;
    capture({ confirmed: true });
  });
  window.addEventListener("gwQuestEvidenceChanged", () => capture());
  window.addEventListener("gwQuestFinished", (event) => finish(idOf(event.detail?.quest)));
  window.addEventListener("gwQuestDataReady", () => reconcile());
  window.addEventListener("gwConnectionChanged", updateUi);
  window.addEventListener("offline", updateUi);
  window.addEventListener("gwAccountChanged", resetOwner);
  window.addEventListener("storage", (event) => {
    if (["gwAccount", "gwPlayerId", "gwAccountSession"].includes(event.key) || event.key === null)
      resetOwner();
  });
  window.GridWildQuestContinuity = {
    restore,
    capture,
    bootstrap,
    reconcile,
    finish,
    isReadOnly,
    notice,
    label,
    hudLabel,
    identificationClaims,
    revision: () => revision,
    getState: () => ({
      ...state,
      playerId: owns() ? player : null,
      activeQuestId: owns() ? runtime().activeQuestId : null
    })
  };
  restore();
})();
