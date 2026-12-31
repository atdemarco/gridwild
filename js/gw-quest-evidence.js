// -----------------------------------------------------------------------------
// GridWild Quest Evidence
// Manual/assisted linking of recent observations to open quests.
// -----------------------------------------------------------------------------

(function () {
  const QUEST_STORAGE_KEY = "gw_quests_v1";
  const LINK_STORAGE_KEY = "gw_quest_evidence_links_v1";
  const MAX_GPS_ACCURACY_M = 20;
  const pendingClaims = new Set();
  const claimErrors = new Map();
  let questRefreshSequence = 0;
  const currentOwner = () =>
    [
      window.GridWildAPI?.getPlayerId?.(),
      window.GridWildAPI?.getSessionToken?.(),
      window.GridWildINatAuth?.getUser?.()?.id
    ].join(":");
  const notify = (message) => window.showGridWildToast?.(message);

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function loadQuests() {
    try {
      const raw = localStorage.getItem(QUEST_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function loadLinks() {
    try {
      const raw = localStorage.getItem(LINK_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveLinks(links) {
    localStorage.setItem(LINK_STORAGE_KEY, JSON.stringify(links || {}));
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
  }

  function openQuests() {
    const byId = new Map();
    const runtime = window.GridWildQuests?.getVisibleQuests?.() || [];
    const local = loadQuests();

    [...runtime, ...local].forEach((q) => {
      if (!q) return;
      const status = String(q.status || "").toLowerCase();
      if (q.archived || q.archivedAt || status === "completed" || status === "complete") return;
      byId.set(String(q.dbId || q.id), q);
    });

    return Array.from(byId.values());
  }

  function getChannelForQuest(quest) {
    const r = quest?.recipe || {};
    if (quest?.source === "today") return "daily";
    if (r.surveyId && r.surveyId !== "none") return "survey";
    return "codex";
  }

  function obsId(obs) {
    return String(obs?.id || "");
  }

  const CLAIMED_STATUSES = new Set(["claimed", "submitted", "verified", "counted"]);

  function isClaimedStatus(status) {
    return CLAIMED_STATUSES.has(String(status || "").toLowerCase());
  }

  function isOwnEvidence(row) {
    return !row.player_id || String(row.player_id) === String(window.GridWildAPI?.getPlayerId?.());
  }

  function getAllEvidenceObservations() {
    // Reward evidence must exist on iNaturalist before the server can verify it.
    return (
      window.GridWildQuestObservations?.getObservations?.() ||
      window.GridWildRecentINat?.getRecentObservations?.() ||
      []
    );
  }

  function syncQuestStateFromData(data) {
    if (!Array.isArray(data?.quests)) return;

    window.__gwState = window.__gwState || {};
    window.__gwState.quests = data.quests || [];
    window.__gwState.questEvidence = (data.quests || []).flatMap((q) => q.quest_evidence || []);
    window.GridWildQuestContinuity?.reconcile?.();

    window.GridWildQuests?.renderQuestListIntoPage?.();
    window.refreshQuestBadge?.();
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
  }

  function refreshQuestStateFromApi() {
    const owner = currentOwner();
    const cacheRevision = window.GridWildQuestContinuity?.revision?.();
    const sequence = ++questRefreshSequence;
    return window.GridWildAPI?.getQuests?.()
      .then((data) => {
        if (
          owner === currentOwner() &&
          sequence === questRefreshSequence &&
          cacheRevision === window.GridWildQuestContinuity?.revision?.()
        )
          syncQuestStateFromData(data);
        return data;
      })
      .catch((err) => {
        console.warn("Could not refresh quests after evidence change:", err);
        return null;
      });
  }

  function addOptimisticEvidence(quest, obs) {
    const dbQuestId = quest?.dbId || quest?.id;
    const id = obsId(obs);
    if (!dbQuestId || !id) return;
    const targetCellKey = targetCellKeyForObservation(obs);

    window.__gwState = window.__gwState || {};
    const evidence = window.__gwState.questEvidence || [];
    const already = evidence.some(
      (e) =>
        String(e.quest_id) === String(dbQuestId) &&
        String(e.obs_id) === id &&
        isClaimedStatus(e.status)
    );

    if (!already) {
      window.__gwState.questEvidence = [
        ...evidence,
        {
          quest_id: dbQuestId,
          obs_id: id,
          source: obs.source || "observation",
          status: "pending_verification",
          player_id: window.GridWildAPI?.getPlayerId?.(),
          claimed_at: new Date().toISOString(),
          payload: {
            lat: Number.isFinite(Number(obs?.lat)) ? Number(obs.lat) : null,
            lng: Number.isFinite(Number(obs?.lng)) ? Number(obs.lng) : null,
            target_cell_key: targetCellKey || null
          }
        }
      ];
      window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
    }
  }

  function removeOptimisticEvidence(quest, obs) {
    const dbQuestId = quest?.dbId || quest?.id;
    const id = obsId(obs);
    if (!dbQuestId || !id || !window.__gwState?.questEvidence) return;

    window.__gwState.questEvidence = window.__gwState.questEvidence.filter(
      (e) =>
        !(
          String(e.quest_id) === String(dbQuestId) &&
          String(e.obs_id) === id &&
          e.status === "pending_verification"
        )
    );
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
  }

  function isTaxonMatch(obs, quest) {
    const rules=quest?.recipe?.surveyRules;
    if(rules && window.GridWildSurveyRules.orders.includes(rules.taxon))
      return window.GridWildSurveyRules.taxonMatches(rules,{name:obs?.taxonName,id:obs?.taxonId,ancestors:obs?.ancestors,ancestor_ids:obs?.ancestorIds});
    const want = quest?.recipe?.iconicTaxon || "Any";
    if (want === "Any") return true;
    return String(obs?.iconic_taxon_name || "") === want;
  }

  function isEvidenceMatch(obs, quest) {
    const ev = quest?.recipe?.evidence || "";
    if (["photo", "photo_gps20"].includes(ev) && obs?.hasPhoto === false) return false;
    if (ev !== "photo_gps20") return true;

    if (obs?.source === "draft" && !(obs?._draft?.photos || []).length) {
      return false;
    }

    const acc = Number(obs?.accuracy);
    return Number.isFinite(acc) && acc > 0 && acc <= MAX_GPS_ACCURACY_M;
  }

  function isTimeMatch(obs, quest) {
    if(quest?.recipe?.surveyRules && !window.GridWildSurveyRules.dateMatches(quest.recipe.surveyRules,obs?.observedDate||obs?.observed_on))return false;
    const timeframe = quest?.recipe?.timeframe || "today";
    const d = obs?.observed_on ? new Date(obs.observed_on) : null;
    if (!d || Number.isNaN(d.getTime())) return false;

    const now = new Date();
    const ageMs = now.getTime() - d.getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    if (ageMs < -6 * 60 * 60 * 1000) return false;
    if (timeframe === "now") return ageMs <= 6 * 60 * 60 * 1000;
    if (timeframe === "today") return ageMs <= 1.5 * dayMs;
    if (timeframe === "week") return ageMs <= 8 * dayMs;
    if (timeframe === "weekend") return ageMs <= 4 * dayMs;

    return true;
  }

  function isLocationMatch(obs, quest) {
    const target = quest?.recipe?.target || null;
    const mode = quest?.recipe?.targetLocation || target?.mode || "anywhere";

    if (mode === "anywhere") return true;
    if (
      !target ||
      obs?.lat == null ||
      obs?.lng == null ||
      !Number.isFinite(Number(obs.lat)) ||
      !Number.isFinite(Number(obs.lng))
    )
      return false;
    if (mode === "patch_polygon") {
      return (target.rings || []).some((ring) => {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[i],
            b = ring[j];
          if (
            a.lat > obs.lat !== b.lat > obs.lat &&
            obs.lng < ((b.lng - a.lng) * (obs.lat - a.lat)) / (b.lat - a.lat) + a.lng
          )
            inside = !inside;
        }
        return inside;
      });
    }
    if (
      mode !== "target_set" &&
      target.lat != null &&
      target.lng != null &&
      Number.isFinite(Number(target.radiusMeters))
    ) {
      const rad = (value) => (value * Math.PI) / 180;
      const a =
        Math.sin(rad(obs.lat - target.lat) / 2) ** 2 +
        Math.cos(rad(obs.lat)) *
          Math.cos(rad(target.lat)) *
          Math.sin(rad(obs.lng - target.lng) / 2) ** 2;
      return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, a))) <= Number(target.radiusMeters);
    }
    const key = cellKeyFromLatLng(obs.lat, obs.lng);
    const [ix, iy] = key.split(",").map(Number);

    if (!Number.isFinite(ix) || !Number.isFinite(iy)) return false;
    if (mode === "target_set") {
      const cells = Array.isArray(target.cells) ? target.cells : [];
      return cells.some((cell) => `${Number(cell?.ix)},${Number(cell?.iy)}` === key);
    }
    if (
      target.ix == null ||
      target.iy == null ||
      !Number.isFinite(Number(target.ix)) ||
      !Number.isFinite(Number(target.iy))
    )
      return false;

    const radius = Number(target.radiusCells ?? 0);
    return Math.abs(ix - Number(target.ix)) <= radius && Math.abs(iy - Number(target.iy)) <= radius;
  }

  function targetSetCells(quest) {
    const target = quest?.recipe?.target || {};
    const cells = Array.isArray(target.cells) ? target.cells : [];
    return cells
      .map((cell) => {
        const ix = Number(cell?.ix);
        const iy = Number(cell?.iy);
        const key = String(cell?.key || `${ix},${iy}`);
        if (!Number.isFinite(ix) || !Number.isFinite(iy) || key.includes("NaN")) return null;
        return { ix: Math.floor(ix), iy: Math.floor(iy), key };
      })
      .filter(Boolean);
  }

  function isTargetSetUniqueProgressQuest(quest) {
    const target = quest?.recipe?.target || {};
    const mode = quest?.recipe?.targetLocation || target?.mode || "anywhere";
    if (mode !== "target_set" || !targetSetCells(quest).length) return false;

    const kind = String(target.kind || "");
    return target.requiresUniqueCellProgress === true || kind.includes("grid_fill");
  }

  function targetSetCellKeySet(quest) {
    return new Set(targetSetCells(quest).map((cell) => cell.key));
  }

  function cellKeyFromLatLng(lat, lng) {
    if (lat == null || lng == null || lat === "" || lng === "") return "";
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return "";

    if (typeof window.getCellKeyForLatLng === "function") {
      return window.getCellKeyForLatLng(latNum, lngNum);
    }

    const cell = window.GridWildGrid?.latLngToCell?.([latNum, lngNum]);
    const ix = Number(cell?.ix);
    const iy = Number(cell?.iy);
    if (!Number.isFinite(ix) || !Number.isFinite(iy)) return "";
    return `${Math.floor(ix)},${Math.floor(iy)}`;
  }

  function targetCellKeyForObservation(obs) {
    const direct = String(
      obs?.location?.cellKey || obs?.target_cell_key || obs?.targetCellKey || ""
    );
    if (direct) return direct;
    return cellKeyFromLatLng(obs?.lat, obs?.lng);
  }

  function evidenceTargetCellKey(evidence, obsById = null) {
    const payload =
      evidence?.payload && typeof evidence.payload === "object" ? evidence.payload : {};
    const direct = String(payload.target_cell_key || payload.targetCellKey || "");
    if (direct) return direct;

    const fromPayload = cellKeyFromLatLng(payload.lat, payload.lng);
    if (fromPayload) return fromPayload;

    const obs = obsById?.get?.(String(evidence?.obs_id));
    return obs ? targetCellKeyForObservation(obs) : "";
  }

  function qualifies(obs, quest) {
    return (
      !obs?.evidencePending &&
      isTaxonMatch(obs, quest) &&
      isEvidenceMatch(obs, quest) &&
      isTimeMatch(obs, quest) &&
      isLocationMatch(obs, quest)
    );
  }

  function criterionDetails(obs, quest) {
    const accuracy = Number(obs?.accuracy);
    const hasPhoto =
      obs?.hasPhoto !== false &&
      (obs?.source !== "draft" || (obs?._draft?.photos || []).length > 0);
    const needsPreciseGps = (quest?.recipe?.evidence || "") === "photo_gps20";

    return {
      taxon: {
        ok: isTaxonMatch(obs, quest),
        label:
          quest?.recipe?.iconicTaxon === "Any" ? "Any" : `${obs?.iconic_taxon_name || "Unknown"}`
      },
      gps: {
        ok: isEvidenceMatch(obs, quest),
        label: needsPreciseGps
          ? `${hasPhoto ? "Photo" : "No photo"} · ±${Number.isFinite(accuracy) && accuracy > 0 ? Math.round(accuracy) : "?"}m`
          : quest?.recipe?.evidence === "photo"
            ? hasPhoto
              ? "Photo"
              : "No photo"
            : "Not required"
      },
      time: {
        ok: isTimeMatch(obs, quest),
        label: obs?.observed_on ? new Date(obs.observed_on).toLocaleDateString() : "Unknown"
      },
      location: {
        ok: isLocationMatch(obs, quest),
        label:
          quest?.recipe?.targetLocation === "anywhere"
            ? "Anywhere"
            : quest?.recipe?.targetLocation === "target_set"
              ? obs?.lat && obs?.lng
                ? "Target square check"
                : "No GPS"
              : obs?.lat && obs?.lng
                ? "In range check"
                : "No GPS"
      }
    };
  }

  function getEvidenceRowsForQuest(quest) {
    return getAllEvidenceObservations()
      .map((obs) => {
        const checks = criterionDetails(obs, quest);
        const ok = !obs.evidencePending && Object.values(checks).every((check) => check.ok);
        const channel = getChannelForQuest(quest);
        const lockedTo = claimedQuestForObservationChannel(obs, channel);
        const already = isObservationClaimedForQuest(obs, quest);
        const targetCellClaimed =
          ok &&
          !already &&
          isTargetSetUniqueProgressQuest(quest) &&
          getClaimedTargetCellKeys(quest).has(targetCellKeyForObservation(obs));

        return {
          obs,
          checks,
          ok,
          already,
          pending: pendingClaims.has(`${currentOwner()}:${quest.dbId || quest.id}:${obsId(obs)}`),
          error: claimErrors.get(`${currentOwner()}:${quest.dbId || quest.id}:${obsId(obs)}`) || "",
          blocked: (!!lockedTo && lockedTo !== quest.id) || targetCellClaimed,
          blockedLabel: targetCellClaimed ? "Cell credited" : "Used"
        };
      })
      .sort((a, b) => {
        if (a.ok !== b.ok) return a.ok ? -1 : 1;
        return String(b.obs?.observed_on || "").localeCompare(String(a.obs?.observed_on || ""));
      });
  }

  function getObservationQuestMatches(obs) {
    return openQuests().filter((q) => qualifies(obs, q));
  }

  function getCandidatesForQuest(quest) {
    return getAllEvidenceObservations().filter((o) => qualifies(o, quest));
  }

  function claimedQuestForObservationChannel(obs, channel) {
    const id = obsId(obs);
    const evidence = window.__gwState?.questEvidence || [];
    const quests = window.GridWildQuests?.getVisibleQuests?.() || [];

    for (const e of evidence) {
      if (!isOwnEvidence(e) || String(e.obs_id) !== id || !isClaimedStatus(e.status)) continue;

      const q = quests.find((x) => String(x.dbId || x.id) === String(e.quest_id));

      if (!q) continue;

      if (getChannelForQuest(q) === channel) {
        return q.id;
      }
    }

    return null;
  }

  function isObservationClaimedForQuest(obs, quest) {
    const id = obsId(obs);

    const dbEvidence = window.__gwState?.questEvidence || [];
    const dbQuestId = quest.dbId || quest.id;

    if (
      dbEvidence.some(
        (e) =>
          String(e.quest_id) === String(dbQuestId) &&
          String(e.obs_id) === String(id) &&
          isOwnEvidence(e) &&
          isClaimedStatus(e.status)
      )
    ) {
      return true;
    }

    return false;
  }

  function claimObservationForQuest(obs, quest, options = {}) {
    if (window.GridWildQuestContinuity?.isReadOnly?.(quest))
      return {
        ok: false,
        reason:
          "Reconnect to refresh this quest before verifying evidence. Saved progress is still available."
      };
    if (!obs || !quest) return { ok: false, reason: "Missing observation or quest." };
    if (!qualifies(obs, quest)) return { ok: false, reason: "Observation does not qualify." };

    if (isTargetSetUniqueProgressQuest(quest) && !isObservationClaimedForQuest(obs, quest)) {
      const key = targetCellKeyForObservation(obs);
      if (!key || !targetSetCellKeySet(quest).has(key)) {
        return { ok: false, reason: "Observation is not in a target square." };
      }
      if (getClaimedTargetCellKeys(quest).has(key)) {
        return { ok: false, reason: "That target square already has credit." };
      }
    }

    const channel = getChannelForQuest(quest);
    const already = claimedQuestForObservationChannel(obs, channel);

    if (already && already !== quest.id) {
      return {
        ok: false,
        reason: `Already claimed for another ${channel} quest.`
      };
    }

    const id = obsId(obs);
    const owner = currentOwner();
    const requestKey = `${owner}:${quest.dbId || quest.id}:${id}`;
    if (pendingClaims.has(requestKey))
      return { ok: false, pending: true, reason: "This observation is being verified." };
    if (!window.GridWildAPI?.claimQuestEvidence)
      return { ok: false, reason: "Sign in to verify quest evidence." };
    pendingClaims.add(requestKey);
    claimErrors.delete(requestKey);
    addOptimisticEvidence(quest, obs);

    const verification = Promise.resolve()
      .then(() => {
        if (owner !== currentOwner()) throw new Error("Account changed before verification.");
        if (options.stillActive && !options.stillActive()) throw new Error("Quest changed.");
        return window.GridWildAPI.claimQuestEvidence(
          quest.dbId || quest.id,
          id,
          obs.source || "observation"
        );
      })
      .then((result) => {
        if (owner !== currentOwner()) return;
        const evidence = result?.evidence;
        if (
          !evidence ||
          String(evidence.player_id) !== String(window.GridWildAPI.getPlayerId()) ||
          String(evidence.obs_id) !== id ||
          String(evidence.quest_id) !== String(quest.dbId || quest.id) ||
          !["verified", "counted"].includes(evidence.status)
        )
          throw new Error("The server did not verify this observation.");
        window.__gwState = window.__gwState || {};
        window.__gwState.questEvidence = [
          ...(window.__gwState.questEvidence || []).filter(
            (e) => !(String(e.quest_id) === String(evidence.quest_id) && String(e.obs_id) === id)
          ),
          evidence
        ];
        window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
        if (!options.deferRefresh) return refreshQuestStateFromApi();
      })
      .then(() => {
        if (owner === currentOwner() && options.autoComplete !== false) completeQuestIfReady(quest);
        return owner === currentOwner() && isObservationClaimedForQuest(obs, quest);
      })
      .catch((err) => {
        if (owner !== currentOwner()) return;
        removeOptimisticEvidence(quest, obs);
        claimErrors.set(requestKey, err.message || "Verification failed. Please try again.");
        console.warn("Could not sync quest evidence claim:", err);
        if (options.notifyError !== false) {
          notify(`Could not verify quest evidence: ${err?.message || "Unknown error"}`);
        }
      })
      .finally(() => {
        pendingClaims.delete(requestKey);
        if (owner === currentOwner())
          window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
      });

    return {
      ok: true,
      pending: true,
      verification,
      link: {
        questId: quest.id,
        obsId: id,
        channel,
        status: "claimed",
        claimedAt: new Date().toISOString(),
        dbBacked: true
      }
    };
  }

  // Only receipts selected by the Android outbox reach this path. Keep
  // historical/manual candidates separate and let the server decide credit.
  async function claimSubmitted(quest, obs, stillActive) {
    if (!stillActive() || !obs.hasPhoto || !qualifies(obs, quest)) return "skip";
    if (!isObservationClaimedForQuest(obs, quest)) {
      const progress = getQuestProgress(quest);
      if (progress.claimed >= progress.target ||
          claimedQuestForObservationChannel(obs, getChannelForQuest(quest)) ||
          getClaimedTargetCellKeys(quest).has(targetCellKeyForObservation(obs))) return "skip";
      const result = claimObservationForQuest(obs, quest, {
        notifyError: false, autoComplete: false, deferRefresh: true, stillActive
      });
      if (!result.ok || !(await result.verification)) return "retry";
    }
    if (!stillActive()) return "retry";
    const { claimed, target } = getQuestProgress(quest);
    if (claimed >= target && !(await completeQuestIfReady(quest))) return "retry";
    return "verified";
  }

  function autoClaimForQuest(quest) {
    const candidates = getCandidatesForQuest(quest);
    let claimed = 0;
    const uniqueTargetCells = isTargetSetUniqueProgressQuest(quest);
    const pendingCellKeys = uniqueTargetCells
      ? new Set(Array.from(getClaimedTargetCellKeys(quest)))
      : null;

    for (const obs of candidates) {
      if (uniqueTargetCells) {
        const key = targetCellKeyForObservation(obs);
        if (!key || pendingCellKeys.has(key)) continue;
      }

      const result = claimObservationForQuest(obs, quest, { notifyError: false });
      if (result.ok) {
        claimed += 1;
        if (uniqueTargetCells) pendingCellKeys.add(targetCellKeyForObservation(obs));
      }
    }

    return claimed;
  }

  function getActiveQuest() {
    const activeId = window.__gwState?.activeQuestId;
    if (!activeId) return null;

    return (
      openQuests().find(
        (q) => String(q.dbId || q.id) === String(activeId) || String(q.id) === String(activeId)
      ) || null
    );
  }

  function autoClaimDraftsForActiveQuest() {
    const quest = getActiveQuest();
    if (!quest) return 0;

    const candidates = getAllEvidenceObservations().filter(
      (o) => o.source === "draft" && qualifies(o, quest)
    );

    let claimed = 0;
    for (const obs of candidates) {
      if (isObservationClaimedForQuest(obs, quest)) continue;
      if (
        isTargetSetUniqueProgressQuest(quest) &&
        getClaimedTargetCellKeys(quest).has(targetCellKeyForObservation(obs))
      ) {
        continue;
      }

      const result = claimObservationForQuest(obs, quest, { notifyError: false });
      if (result.ok) claimed += 1;
    }

    return claimed;
  }

  function getClaimedForQuest(quest) {
    const dbQuestId = quest.dbId || quest.id;
    const evidence = window.__gwState?.questEvidence || [];
    const obs = getAllEvidenceObservations();
    const byId = new Map(obs.map((o) => [obsId(o), o]));

    return evidence
      .filter(
        (e) =>
          String(e.quest_id) === String(dbQuestId) && isClaimedStatus(e.status) && isOwnEvidence(e)
      )
      .map(
        (e) =>
          byId.get(String(e.obs_id)) ||
          (["verified", "counted"].includes(e.status)
            ? {
                id: String(e.obs_id),
                source: e.source,
                lat: e.payload?.lat ?? null,
                lng: e.payload?.lng ?? null,
                taxon: e.payload?.taxon_name || "Verified observation"
              }
            : null)
      )
      .filter(Boolean);
  }

  function getClaimedTargetCellKeys(quest) {
    if (!isTargetSetUniqueProgressQuest(quest)) return new Set();

    // Grid-fill quests advance by unique credited target squares, not raw evidence count.
    const dbQuestId = quest.dbId || quest.id;
    const targetKeys = targetSetCellKeySet(quest);
    const evidence = window.__gwState?.questEvidence || [];
    const obs = getAllEvidenceObservations();
    const byId = new Map(obs.map((o) => [obsId(o), o]));
    const claimed = new Set();

    evidence
      .filter(
        (e) =>
          String(e.quest_id) === String(dbQuestId) && isClaimedStatus(e.status) && isOwnEvidence(e)
      )
      .forEach((e) => {
        const key = evidenceTargetCellKey(e, byId);
        if (targetKeys.has(key)) claimed.add(key);
      });

    return claimed;
  }

  function getQuestProgress(quest) {
    if (isTargetSetUniqueProgressQuest(quest)) {
      const target = targetSetCells(quest).length;
      const claimedCellKeys = getClaimedTargetCellKeys(quest);
      return {
        claimed: claimedCellKeys.size,
        target: Math.max(1, target),
        mode: "target_cells",
        unit: "target squares",
        claimedCellKeys: Array.from(claimedCellKeys)
      };
    }

    const claimed = getClaimedForQuest(quest).length;
    const target = Number(quest?.recipe?.quantity || quest?.targetCount || 1);
    return {
      claimed,
      target: Number.isFinite(target) && target > 0 ? target : 1,
      mode: "evidence",
      unit: "evidence linked"
    };
  }

  function progressUnitLabel(progress) {
    return progress?.mode === "target_cells" ? "target squares complete" : "evidence linked";
  }

  function criterionCell(check) {
    return `
      <td class="${check.ok ? "is-hit" : "is-miss"}">
        <span>${check.ok ? "Hit" : "Miss"}</span>
        <small>${esc(check.label)}</small>
      </td>
    `;
  }

  function evidenceObsName(obs) {
    return obs?.taxon || obs?.common_name || obs?.scientific_name || "Unknown observation";
  }

  function evidenceRowKey(row) {
    const obs = row?.obs || {};
    return [
      obs.source || "observation",
      obsId(obs) || "missing-id",
      obs.observed_on || "",
      obs.lat ?? "",
      obs.lng ?? ""
    ].join("::");
  }

  function renderEvidenceSelectorBody(quest) {
    const rows = getEvidenceRowsForQuest(quest);
    const sync = window.GridWildQuestObservations?.getState?.() || {};
    const user = window.GridWildINatAuth?.getUser?.();
    const progress = getQuestProgress(quest);
    const completeReady = progress.claimed >= progress.target;

    return `
      <div class="gw-evidence-selector-head">
        <div>
          <div class="gw-evidence-selector-kicker">Quest Evidence</div>
          <div class="gw-evidence-selector-title">${esc(quest?.title || "Active Quest")}</div>
          <div class="gw-evidence-selector-sub">${progress.claimed} / ${progress.target} ${esc(progressUnitLabel(progress))}</div>
        </div>
        <button class="gw-evidence-selector-close" type="button" aria-label="Close evidence selector">×</button>
      </div>

      <div class="gw-quest-progressbar">
        <div style="width:${Math.min(100, (100 * progress.claimed) / Math.max(1, progress.target))}%;"></div>
      </div>

      <div class="gw-evidence-sync">
        <div role="status">${esc(sync.loading ? "Checking your observations on iNaturalist…" : sync.error || (user ? `@${user.login} · ${rows.length} observations loaded. Each row shows the quest's checks.` : "Connect iNaturalist to load your observations."))}</div>
        <div class="gw-evidence-sync-actions"><button type="button" class="gw-mini-btn" data-evidence-refresh ${sync.loading ? "disabled" : ""}>Refresh observations</button>${sync.hasMore ? `<button type="button" class="gw-mini-btn" data-evidence-more ${sync.loading ? "disabled" : ""}>Load older</button>` : ""}${user?.id ? `<a href="https://www.inaturalist.org/observations?user_id=${encodeURIComponent(user.id)}&order_by=created_at&order=desc" target="_blank" rel="noopener">View your iNaturalist uploads</a>` : ""}</div>
      </div>

      <div class="gw-evidence-selector-listbox" role="listbox" aria-label="Possible quest evidence">
        <div class="gw-evidence-selector-table-wrap">
          <table class="gw-evidence-selector-table">
            <thead>
              <tr>
                <th>Observation</th>
                <th>Taxon</th>
                <th>GPS/Photo</th>
                <th>Time</th>
                <th>Place</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${
                rows.length
                  ? rows
                      .map(
                        (row, index) => `
                <tr class="${row.already ? "is-linked" : row.ok ? "is-qualified" : "is-unqualified"}">
                  <td>
                    <b>${esc(evidenceObsName(row.obs))}</b>
                    <small><a href="https://www.inaturalist.org/observations/${encodeURIComponent(obsId(row.obs))}" target="_blank" rel="noopener">iNaturalist #${esc(obsId(row.obs))}</a></small>
                    <small>${row.obs.source === "draft" ? "Draft" : "Observation"} · ${esc(row.obs.iconic_taxon_name || "Unknown")} · ${esc(row.obs.observed_on || "unknown date")}</small>
                  </td>
                  ${criterionCell(row.checks.taxon)}
                  ${criterionCell(row.checks.gps)}
                  ${criterionCell(row.checks.time)}
                  ${criterionCell(row.checks.location)}
                  <td>
                    ${
                      row.obs.evidencePending
                        ? `<span class="gw-evidence-badge blocked">Check iNaturalist details</span>`
                        : row.pending
                          ? `<span class="gw-evidence-badge blocked">Verifying…</span>`
                          : row.already
                            ? `<span class="gw-evidence-badge claimed">Linked</span>`
                            : row.blocked
                              ? `<span class="gw-evidence-badge blocked">${esc(row.blockedLabel || "Used")}</span>`
                              : row.ok
                                ? `${row.error ? `<small>${esc(row.error)}</small>` : ""}<button class="gw-mini-btn gw-evidence-selector-claim" type="button" data-evidence-key="${esc(evidenceRowKey(row))}">${row.error ? "Retry claim" : "Claim"}</button>`
                                : `<span class="gw-evidence-badge blocked">Not enough</span>`
                    }
                  </td>
                </tr>
              `
                      )
                      .join("")
                  : `
                <tr>
                  <td colspan="6">
                    <div class="gw-evidence-selector-empty">${sync.loading ? "Loading your observations…" : "No iNaturalist observations are loaded yet. Try Refresh observations above."}</div>
                  </td>
                </tr>
              `
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="gw-evidence-selector-actions">
        <button class="gw-quest-btn secondary gw-evidence-selector-dismiss" type="button">
          ${completeReady ? "Close" : "Not enough evidence"}
        </button>
        <button class="gw-quest-btn primary gw-evidence-selector-complete" type="button" ${completeReady ? "" : "disabled"}>
          Complete Quest
        </button>
      </div>
    `;
  }

  function bindEvidenceSelector(root, quest) {
    const close = () => root.remove();
    const refresh = () => {
      const scroller = root.querySelector(".gw-evidence-selector-table-wrap");
      const scrollTop = scroller?.scrollTop || 0;
      const scrollLeft = scroller?.scrollLeft || 0;

      root.querySelector(".gw-evidence-selector-card").innerHTML =
        renderEvidenceSelectorBody(quest);
      bindEvidenceSelector(root, quest);

      const nextScroller = root.querySelector(".gw-evidence-selector-table-wrap");
      if (nextScroller) {
        nextScroller.scrollTop = scrollTop;
        nextScroller.scrollLeft = scrollLeft;
      }
    };
    root.__gwEvidenceRefresh = refresh;
    root
      .querySelector("[data-evidence-refresh]")
      ?.addEventListener("click", () => window.GridWildQuestObservations?.refresh?.());
    root
      .querySelector("[data-evidence-more]")
      ?.addEventListener("click", () =>
        window.GridWildQuestObservations?.refresh?.({ nextPage: true })
      );

    root.querySelector(".gw-evidence-selector-close")?.addEventListener("click", close);
    root.querySelector(".gw-evidence-selector-dismiss")?.addEventListener("click", close);
    root.onclick = (evt) => {
      if (evt.target === root) close();
    };

    root.querySelectorAll(".gw-evidence-selector-claim").forEach((btn) => {
      btn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        const rows = getEvidenceRowsForQuest(quest);
        const row = rows.find(
          (candidate) => evidenceRowKey(candidate) === String(btn.dataset.evidenceKey)
        );
        const obs = row?.obs || null;
        const result = claimObservationForQuest(obs, quest, { autoComplete: false });

        if (!result.ok) {
          notify(result.reason || "Could not claim this observation.");
          return;
        }

        if (!result.pending) animateEvidenceClaim(btn);
        refresh();
      });
    });

    root.querySelector(".gw-evidence-selector-complete")?.addEventListener("click", async (evt) => {
      evt.stopPropagation();
      const ok = await completeQuestIfReady(quest);
      if (ok) close();
      else refresh();
    });
  }

  function openEvidenceSelector(quest) {
    if (!quest) return;
    if (window.GridWildOfflineField && (window.GridWildOfflineField.disconnected() ||
        window.GridWildQuestContinuity?.isReadOnly?.(quest))) {
      return window.GridWildQuests.openQuestStatus(quest.id);
    }

    document.querySelectorAll(".gw-evidence-selector-backdrop").forEach((el) => el.remove());

    const root = document.createElement("div");
    root.className = "gw-evidence-selector-backdrop";
    root.innerHTML = `
      <div class="gw-evidence-selector-card">
        ${renderEvidenceSelectorBody(quest)}
      </div>
    `;

    document.body.appendChild(root);
    bindEvidenceSelector(root, quest);
    window.GridWildQuestObservations?.refresh?.();
  }

  function refreshOpenSelectors() {
    document
      .querySelectorAll(".gw-evidence-selector-backdrop")
      .forEach((root) => root.__gwEvidenceRefresh?.());
  }

  const completingQuestIds = new Set();

  async function completeQuestIfReady(quest) {
    if (window.GridWildQuestContinuity?.isReadOnly?.(quest)) return false;
    if (!quest || !(quest.source === "db" || quest.dbId)) return false;

    const progress = getQuestProgress(quest);
    const owner = currentOwner();
    if (progress.claimed < progress.target) return false;

    const questId = quest.dbId || quest.id;
    if (completingQuestIds.has(String(questId))) return false;

    completingQuestIds.add(String(questId));

    try {
      const result = await window.GridWildAPI?.completeQuest?.(questId);
      if (!result || owner !== currentOwner()) return false;

      window.__gwState = window.__gwState || {};
      window.__gwState.player = result.player || window.__gwState.player;
      if (String(window.__gwState.activeQuestId || "") === String(questId)) {
        window.__gwState.activeQuestId = null;
      }

      quest.status = "completed";
      quest.completedAt = result.player_quest?.completed_at || new Date().toISOString();

      window.GridWildPlayerUI?.refreshPlayerUI?.();
      window.GridWildQuestLayer?.completeQuest?.(quest, result.already_rewarded);
      await refreshQuestStateFromApi();

      return true;
    } catch (err) {
      console.warn("Could not auto-complete quest:", err);
      return false;
    } finally {
      completingQuestIds.delete(String(questId));
    }
  }

  function renderRecentObservationBadge(obs) {
    const matches = getObservationQuestMatches(obs);

    const id = obsId(obs);
    const evidence = window.__gwState?.questEvidence || [];

    const claimed = evidence.some((e) => String(e.obs_id) === id && isClaimedStatus(e.status));
    if (claimed) {
      return `<span class="gw-evidence-badge claimed" title="Already linked to a quest">🔗</span>`;
    }

    if (!matches.length) return "";

    return `
      <span class="gw-evidence-badge candidate" title="Qualifies for ${matches.length} open quest${matches.length === 1 ? "" : "s"}">
        ⚡${matches.length > 1 ? matches.length : ""}
      </span>
    `;
  }

  function previewDrafts(quest) {
    return window.GridWildOfflineField?.questPreview(quest, qualifies) || "";
  }
  function renderQuestEvidencePanel(quest) {
    const progress = getQuestProgress(quest);
    const candidates = getCandidatesForQuest(quest);
    const channel = getChannelForQuest(quest);

    return `
      <div class="gw-quest-evidence-panel" id="gwQuestEvidencePanel" data-quest-id="${esc(quest.id)}">
        <div class="gw-quest-evidence-head">
          <div>
            <div class="gw-quest-evidence-title">Evidence</div>
            <div class="gw-muted" style="font-size:11px;">
              ${progress.claimed} / ${progress.target} ${esc(progressUnitLabel(progress))} · ${esc(channel)} credit channel
            </div>
          </div>

          <button class="gw-quest-btn secondary gw-auto-claim-btn" data-gw-quest-online="${esc(quest.id)}" ${window.GridWildQuestContinuity?.isReadOnly?.(quest) ? "disabled" : ""} type="button">
            Auto Claim Candidates
          </button>
        </div>

        <div class="gw-quest-progressbar">
          <div style="width:${Math.min(100, (100 * progress.claimed) / Math.max(1, progress.target))}%;"></div>
        </div>

        ${window.GridWildOfflineField ? `<div data-field-evidence="${esc(quest.id)}">${previewDrafts(quest)}</div>` : ""}
        <div class="gw-quest-evidence-subtitle">
          Relevant Finds (${candidates.length})
        </div>

        ${
          candidates.length
            ? `<div class="gw-list">
                ${candidates
                  .slice(0, 20)
                  .map((o) => {
                    const already = isObservationClaimedForQuest(o, quest);
                    const lockedTo = claimedQuestForObservationChannel(o, channel);
                    const targetCellClaimed =
                      !already &&
                      isTargetSetUniqueProgressQuest(quest) &&
                      getClaimedTargetCellKeys(quest).has(targetCellKeyForObservation(o));
                    const blocked = (lockedTo && lockedTo !== quest.id) || targetCellClaimed;
                    const blockedLabel = targetCellClaimed ? "Cell credited" : "Used";

                    return `
                    <div class="gw-rowline gw-evidence-row" data-obs-id="${esc(obsId(o))}">
                      <span style="min-width:0;">
                        <span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                          ${esc(o.taxon || o.common_name || o.scientific_name || "Unknown taxon")}
                        </span>
                        <span class="gw-muted" style="font-size:11px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                          ${o.source === "draft" ? "Draft · " : ""}${esc(o.iconic_taxon_name || "Unknown")} · ${esc(o.observed_on || "unknown date")} · ±${Math.round(Number(o.accuracy) || 0)}m
                        </span>
                      </span>

                      ${
                        already
                          ? `<span class="gw-evidence-badge claimed">Linked</span>`
                          : blocked
                            ? `<span class="gw-evidence-badge blocked">${esc(blockedLabel)}</span>`
                            : `<button class="gw-mini-btn gw-claim-evidence-btn" type="button" data-gw-quest-online="${esc(quest.id)}" ${window.GridWildQuestContinuity?.isReadOnly?.(quest) ? "disabled" : ""} data-obs-id="${esc(obsId(o))}">Claim</button>`
                      }
                    </div>
                  `;
                  })
                  .join("")}
              </div>`
            : `<div class="gw-muted" style="font-size:12px;">No matching recent observations yet.</div>`
        }
      </div>
    `;
  }

  function animateEvidenceClaim(fromEl) {
    if (!fromEl) return;

    const from = fromEl.getBoundingClientRect();
    const toEl = document.querySelector(".gw-quest-modal-title") || document.body;
    const to = toEl.getBoundingClientRect();

    const ghost = document.createElement("div");
    ghost.className = "gw-evidence-claim-ghost";
    ghost.textContent = "📎 Evidence logged!";
    ghost.style.left = `${from.left + from.width / 2}px`;
    ghost.style.top = `${from.top + from.height / 2}px`;

    document.body.appendChild(ghost);

    requestAnimationFrame(() => {
      ghost.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(0.72)`;
      ghost.style.opacity = "0";
    });

    setTimeout(() => ghost.remove(), 720);
  }

  function bindQuestEvidencePanel(root, quest) {
    const panel = root.querySelector("#gwQuestEvidencePanel");
    if (!panel) return;

    function refreshPanel() {
      panel.outerHTML = renderQuestEvidencePanel(quest);
      bindQuestEvidencePanel(root, quest);
    }

    panel.querySelectorAll(".gw-claim-evidence-btn").forEach((btn) => {
      btn.addEventListener("click", (evt) => {
        evt.stopPropagation();

        const obs = getAllEvidenceObservations().find(
          (o) => obsId(o) === String(btn.dataset.obsId)
        );

        const result = claimObservationForQuest(obs, quest);
        if (!result.ok) {
          notify(result.reason || "Could not claim this observation.");
          return;
        }

        if (!result.pending) animateEvidenceClaim(btn);
        refreshPanel();
      });
    });

    panel.querySelector(".gw-auto-claim-btn")?.addEventListener("click", (evt) => {
      evt.stopPropagation();
      const n = autoClaimForQuest(quest);
      animateEvidenceClaim(evt.currentTarget);
      refreshPanel();
      if (!n) notify("No additional eligible observations could be claimed.");
    });
  }

  function injectStyles() {
    if (document.getElementById("gwQuestEvidenceStyles")) return;

    const style = document.createElement("style");
    style.id = "gwQuestEvidenceStyles";
    style.textContent = `
      .gw-evidence-badge {
        display:inline-flex;
        align-items:center;
        justify-content:center;
        min-width:24px;
        min-height:22px;
        padding:3px 7px;
        border-radius:999px;
        font-size:11px;
        font-weight:950;
        white-space:nowrap;
        border:1px solid rgba(240,209,138,0.24);
      }

      .gw-evidence-badge.candidate {
        color:#1f271d;
        background:linear-gradient(180deg,#ffe082,#d7b774);
        box-shadow:0 0 10px rgba(255,224,130,0.24);
      }

      .gw-evidence-badge.claimed {
        color:#9ee6bd;
        background:rgba(80,220,140,0.10);
        border-color:rgba(80,220,140,0.28);
      }

      .gw-evidence-badge.blocked {
        color:rgba(239,230,211,0.58);
        background:rgba(255,255,255,0.06);
      }

      .gw-quest-evidence-panel {
        margin-top:14px;
        padding:12px;
        border-radius:18px;
        background:rgba(255,255,255,0.06);
        border:1px solid rgba(215,183,116,0.22);
      }

      .gw-quest-evidence-head {
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:10px;
      }

      .gw-quest-evidence-title {
        font-size:13px;
        font-weight:950;
        color:#f0d18a;
      }

      .gw-quest-evidence-subtitle {
        margin:10px 0 7px;
        font-size:11px;
        font-weight:950;
        letter-spacing:0.08em;
        text-transform:uppercase;
        color:rgba(240,209,138,0.82);
      }

      .gw-quest-progressbar {
        margin-top:10px;
        height:10px;
        overflow:hidden;
        border-radius:999px;
        background:rgba(0,0,0,0.24);
        border:1px solid rgba(215,183,116,0.14);
      }

      .gw-quest-progressbar > div {
        height:100%;
        border-radius:999px;
        background:linear-gradient(90deg, rgba(118,231,191,0.9), rgba(255,224,130,0.95));
        transition:width 180ms ease;
      }

      .gw-evidence-claim-ghost {
        position:fixed;
        z-index:100000;
        pointer-events:none;
        transform:translate(0,0) scale(1);
        transition:transform 700ms cubic-bezier(.2,.85,.2,1), opacity 700ms ease;
        padding:8px 10px;
        border-radius:999px;
        background:#ffe082;
        color:#1f271d;
        font-size:12px;
        font-weight:950;
        box-shadow:0 12px 30px rgba(0,0,0,0.32);
      }

      .gw-evidence-selector-backdrop {
        position:fixed;
        inset:0;
        z-index:99996;
        display:flex;
        align-items:center;
        justify-content:center;
        padding:14px;
        background:rgba(8,12,10,0.68);
        box-sizing:border-box;
      }

      .gw-evidence-selector-card {
        width:min(980px, 96vw);
        height:min(620px, 88vh);
        overflow:hidden;
        display:grid;
        grid-template-rows:auto auto auto minmax(0, 1fr) auto;
        gap:12px;
        border-radius:20px;
        padding:14px;
        color:#efe6d3;
        background:
          radial-gradient(circle at 12% 0%, rgba(118,231,191,0.14), transparent 38%),
          linear-gradient(180deg, rgba(47,40,33,0.99), rgba(20,17,15,0.99));
        border:1px solid rgba(215,183,116,0.52);
        box-shadow:0 24px 80px rgba(0,0,0,0.58);
        box-sizing:border-box;
      }

      .gw-evidence-selector-head,
      .gw-evidence-selector-actions {
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:10px;
      }

      .gw-evidence-sync { font-size:12px; color:#efe6d3c2; }
      .gw-evidence-sync-actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-top:6px; }
      .gw-evidence-sync a { color:#9ff0ce; }
      .gw-evidence-selector-table a { color:#9ff0ce; }
      .gw-evidence-selector-table td:last-child, .gw-evidence-selector-table th:last-child { position:sticky; right:0; z-index:1; background:#201c17; white-space:normal; }
      .gw-evidence-selector-table td:last-child small { white-space:normal; overflow:visible; }
      .gw-evidence-selector-table th:last-child { z-index:3; }

      .gw-evidence-selector-kicker {
        font-size:10px;
        font-weight:950;
        letter-spacing:0.14em;
        text-transform:uppercase;
        color:#9ff0ce;
      }

      .gw-evidence-selector-title {
        margin-top:3px;
        font-size:18px;
        font-weight:950;
        color:#f0d18a;
      }

      .gw-evidence-selector-sub {
        margin-top:3px;
        font-size:12px;
        color:rgba(239,230,211,0.68);
      }

      .gw-evidence-selector-close {
        width:34px;
        height:34px;
        border:1px solid rgba(215,183,116,0.35);
        border-radius:10px;
        color:#f0d18a;
        background:rgba(255,255,255,0.06);
        font-size:22px;
        line-height:1;
        cursor:pointer;
      }

      .gw-evidence-selector-listbox {
        min-height:0;
        overflow:hidden;
        border-radius:14px;
        border:1px solid rgba(215,183,116,0.22);
        background:rgba(0,0,0,0.12);
      }

      .gw-evidence-selector-table-wrap {
        width:100%;
        height:100%;
        overflow:auto;
      }

      .gw-evidence-selector-table {
        width:100%;
        min-width:780px;
        border-collapse:collapse;
        font-size:12px;
      }

      .gw-evidence-selector-table th,
      .gw-evidence-selector-table td {
        padding:9px 10px;
        border-bottom:1px solid rgba(215,183,116,0.14);
        text-align:left;
        vertical-align:middle;
      }

      .gw-evidence-selector-table th {
        position:sticky;
        top:0;
        z-index:2;
        background:rgba(31,26,22,0.98);
        color:rgba(240,209,138,0.9);
        font-size:10px;
        font-weight:950;
        letter-spacing:0.08em;
        text-transform:uppercase;
      }

      .gw-evidence-selector-table td b,
      .gw-evidence-selector-table td small {
        display:block;
        max-width:230px;
        overflow:hidden;
        text-overflow:ellipsis;
        white-space:nowrap;
      }

      .gw-evidence-selector-table td small {
        margin-top:3px;
        color:rgba(239,230,211,0.62);
      }

      .gw-evidence-selector-table td.is-hit > span {
        color:#9ff0ce;
        font-weight:950;
      }

      .gw-evidence-selector-table td.is-miss > span {
        color:#ffb7a8;
        font-weight:950;
      }

      .gw-evidence-selector-table tr.is-linked {
        background:rgba(118,231,191,0.08);
      }

      .gw-evidence-selector-table tr.is-qualified {
        background:rgba(255,224,130,0.05);
      }

      .gw-evidence-selector-empty {
        padding:14px;
        color:rgba(239,230,211,0.62);
      }

      .gw-evidence-selector-actions {
        margin-top:0;
        padding-top:12px;
        border-top:1px solid rgba(215,183,116,0.18);
        background:linear-gradient(180deg, rgba(20,17,15,0), rgba(20,17,15,0.86));
      }

      .gw-evidence-selector-complete:disabled {
        cursor:not-allowed;
        opacity:0.45;
        filter:saturate(0.5);
      }

      @media (max-width: 720px) {
        .gw-evidence-selector-card {
          height:min(600px, 92vh);
          padding:12px;
        }

        .gw-evidence-selector-head,
        .gw-evidence-selector-actions {
          align-items:stretch;
        }

        .gw-evidence-selector-actions {
          flex-direction:column;
        }

        .gw-evidence-selector-actions .gw-quest-btn {
          width:100%;
        }
      }
    `;

    document.head.appendChild(style);
  }

  injectStyles();

  window.addEventListener("gwDraftObservationsChanged", () => {
    autoClaimDraftsForActiveQuest();
    refreshOpenSelectors();
  });

  ["gwQuestObservationsUpdated", "gwRecentINatUpdated", "gwQuestEvidenceChanged"].forEach((event) =>
    window.addEventListener(event, refreshOpenSelectors)
  );
  window.addEventListener("gwINatAuthChanged", () => {
    refreshOpenSelectors();
    if (document.querySelector(".gw-evidence-selector-backdrop"))
      window.GridWildQuestObservations?.refresh?.();
  });

  window.addEventListener("gwQuestEmbarked", () => {
    autoClaimDraftsForActiveQuest();
  });

  window.addEventListener("gwAccountChanged", () => {
    questRefreshSequence++;
    pendingClaims.clear();
    claimErrors.clear();
    document.querySelectorAll(".gw-evidence-selector-backdrop").forEach((root) => root.remove());
  });

  window.GridWildQuestEvidence = {
    claimSubmitted,
    previewDrafts,
    getCandidatesForQuest,
    getEvidenceRowsForQuest,
    getObservationQuestMatches,
    claimObservationForQuest,
    autoClaimForQuest,
    autoClaimDraftsForActiveQuest,
    getClaimedForQuest,
    getClaimedTargetCellKeys,
    getQuestProgress,
    isTargetSetUniqueProgressQuest,
    targetCellKeyForObservation,
    openEvidenceSelector,
    renderRecentObservationBadge,
    renderQuestEvidencePanel,
    bindQuestEvidencePanel,
    animateEvidenceClaim
  };
})();
