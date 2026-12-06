// -----------------------------------------------------------------------------
// GridWild Identify Service + Evidence Store
// Posts reviewed IDs to iNaturalist and keeps submission receipts for safe retries.
// -----------------------------------------------------------------------------

(function () {
  const CLAIM_STORAGE_KEY = "gw_identification_claims_v1";
  const SKIP_STORAGE_KEY = "gw_identification_skips_v1";
  const QUEUE_STORAGE_KEY = "gw_identification_queue_v1";
  const submissions = new Map();
  const claimRequests = new Map();
  let queueWorker = null;
  let queueMutation = Promise.resolve();
  let queueTimer = null;
  let lastQueueAttempt = 0;

  function currentPlayerId() {
    return window.GridWildAPI?.getPlayerId?.() || "";
  }

  function assertSameAccount(owner) {
    if (
      owner.playerId !== currentPlayerId() ||
      owner.sessionToken !== window.GridWildAPI?.getSessionToken?.() ||
      Number(owner.inatUserId) !== Number(window.GridWildINatAuth?.getUser?.()?.id)
    ) {
      throw new Error("GridWild account changed. Sign back in to continue this identification.");
    }
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function readArray(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeArray(key, rows) {
    localStorage.setItem(key, JSON.stringify(Array.isArray(rows) ? rows : []));
  }

  function questKey(quest) {
    return String(quest?.dbId || quest?.id || "");
  }

  function observationId(obs) {
    return String(obs?.id || obs?.observationId || "");
  }

  function loadClaims() {
    const playerId = currentPlayerId();
    return playerId
      ? readArray(CLAIM_STORAGE_KEY).filter((claim) => claim.playerId === playerId)
      : [];
  }

  function saveClaims(claims) {
    writeArray(CLAIM_STORAGE_KEY, claims);
    window.dispatchEvent(new CustomEvent("gwIdentificationClaimsChanged"));
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
  }

  function claimKey(claim) {
    return [claim?.playerId || "", claim?.questId || "", claim?.observationId || ""].join("::");
  }

  function sortClaims(claims) {
    return (claims || [])
      .slice()
      .sort((a, b) => String(b.claimedAt || "").localeCompare(String(a.claimedAt || "")));
  }

  function upsertLocalClaim(claim) {
    const key = claimKey(claim);
    const next = readArray(CLAIM_STORAGE_KEY).filter((row) => claimKey(row) !== key);
    saveClaims(sortClaims([claim, ...next]));
  }

  function normalizeServerClaim(row) {
    if (!row) return null;

    const observationIdValue = row.observation_id ?? row.observationId;
    const taxonIdValue = Number(row.taxon_id ?? row.taxonId);
    if (!observationIdValue || !Number.isFinite(taxonIdValue)) return null;

    const payload = row.payload && typeof row.payload === "object" ? row.payload : {};

    return {
      id:
        row.id || row.id === 0
          ? String(row.id)
          : row.localId || `ident_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      serverId: row.id ? String(row.id) : row.serverId || null,
      playerId: row.player_id || row.playerId || "",
      inatUserId: payload.inat_user_id || row.inatUserId || null,
      questId: row.quest_id ?? row.questId ?? null,
      observationId: String(observationIdValue),
      observationUri: row.observation_uri ?? row.observationUri ?? null,
      taxonId: taxonIdValue,
      taxonName: row.taxon_name ?? row.taxonName ?? "",
      taxonCommonName: row.taxon_common_name ?? row.taxonCommonName ?? "",
      confidence: row.confidence || "coarse",
      source: "identification",
      evidenceType: "identification",
      status: row.status || "claimed",
      mocked: Boolean(payload.mocked ?? row.mocked),
      pendingRealSubmit: Boolean(payload.pending_real_submit ?? row.pendingRealSubmit),
      externalId: row.external_identification_id ?? row.externalId ?? null,
      submittedAt: row.submitted_at ?? row.submittedAt ?? null,
      claimedAt: row.claimed_at ?? row.claimedAt ?? nowISO(),
      user: payload.user || row.user || window.GridWildINatAuth?.getUsername?.() || "",
      serverSynced: !!row.id
    };
  }

  function isClaimedStatus(status) {
    return ["verified", "counted"].includes(String(status || "").toLowerCase());
  }

  function mergeServerClaims(rows = []) {
    const normalized = (Array.isArray(rows) ? rows : []).map(normalizeServerClaim).filter(Boolean);
    if (!normalized.length) return loadClaims();

    const merged = new Map(readArray(CLAIM_STORAGE_KEY).map((claim) => [claimKey(claim), claim]));
    normalized.forEach((claim) => {
      const previous = merged.get(claimKey(claim)) || {};
      merged.set(claimKey(claim), {
        ...previous,
        ...claim,
        localId: previous.localId || previous.id || null
      });
    });

    const next = sortClaims([...merged.values()]);
    saveClaims(next);
    return next;
  }

  function mergeQuestEvidence(evidenceRow) {
    if (!evidenceRow?.quest_id || !evidenceRow?.obs_id) return;

    window.__gwState = window.__gwState || {};
    const rows = window.__gwState.questEvidence || [];
    const next = rows.filter(
      (row) =>
        !(
          String(row.quest_id) === String(evidenceRow.quest_id) &&
          String(row.obs_id) === String(evidenceRow.obs_id) &&
          String(row.source || row.evidence_type || "") === "identification"
        )
    );

    window.__gwState.questEvidence = [evidenceRow, ...next];
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
  }

  function loadSkips() {
    return readArray(SKIP_STORAGE_KEY);
  }

  function saveSkips(skips) {
    writeArray(SKIP_STORAGE_KEY, skips);
    window.dispatchEvent(new CustomEvent("gwIdentificationSkipsChanged"));
  }

  function getClaimedForQuest(quest) {
    const key = questKey(quest);
    if (!key) return [];

    return loadClaims()
      .filter(
        (claim) =>
          String(claim.questId || "") === key &&
          claim.serverSynced &&
          !claim.mocked &&
          claim.externalId &&
          isClaimedStatus(claim.status)
      )
      .sort((a, b) => String(b.claimedAt || "").localeCompare(String(a.claimedAt || "")));
  }

  function hasClaimForObservation(quest, obs) {
    const key = questKey(quest);
    const id = observationId(obs);
    if (!key || !id) return false;

    return loadClaims().some(
      (claim) =>
        String(claim.questId || "") === key &&
        String(claim.observationId || "") === id &&
        claim.serverSynced &&
        !claim.mocked &&
        claim.externalId &&
        isClaimedStatus(claim.status)
    );
  }

  function hasSkippedObservation(obs) {
    const id = observationId(obs);
    if (!id) return false;
    return loadSkips().some((skip) => String(skip.observationId || "") === id);
  }

  function skipObservation(obs, reason = "uncertain") {
    const id = observationId(obs);
    if (!id) return null;

    const skips = loadSkips().filter((skip) => String(skip.observationId || "") !== id);
    const skip = {
      observationId: id,
      observationUri: obs?.uri || obs?.observationUri || null,
      reason,
      skippedAt: nowISO()
    };

    saveSkips([skip, ...skips].slice(0, 500));
    return skip;
  }

  function clearSkip(obs) {
    const id = observationId(obs);
    if (!id) return;
    saveSkips(loadSkips().filter((skip) => String(skip.observationId || "") !== id));
  }

  function makeLocalClaim(input, submission) {
    const obs = input.observation || {};
    const taxon = input.taxon || {};
    const quest = input.quest || null;

    return {
      id: `ident_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      questId: quest ? questKey(quest) : null,
      playerId: submission.owner.playerId,
      inatUserId: submission.owner.inatUserId,
      observationId: observationId(obs),
      observationUri: obs.uri || null,
      taxonId: Number(taxon.id),
      taxonName: taxon.scientificName || taxon.name || taxon.label || "",
      taxonCommonName: taxon.label || taxon.preferred_common_name || "",
      confidence: input.confidence || "coarse",
      source: "identification",
      evidenceType: "identification",
      status: "submitted",
      mocked: !!submission.mocked,
      externalId: submission.externalId || null,
      submittedAt: submission.submittedAt || null,
      claimedAt: nowISO(),
      user: submission.user || window.GridWildINatAuth?.getUsername?.() || ""
    };
  }

  function serverClaimPayload(input, submission, claim) {
    const obs = input.observation || {};
    const taxon = input.taxon || {};

    return {
      quest_id: claim.questId || null,
      observation_id: claim.observationId,
      observation_uri: claim.observationUri || null,
      taxon_id: claim.taxonId,
      taxon_name: claim.taxonName,
      taxon_common_name: claim.taxonCommonName,
      confidence: claim.confidence || "coarse",
      source: "gridwild_identify",
      status: "claimed",
      external_identification_id: submission.externalId || null,
      submitted_at: submission.submittedAt || null,
      claimed_at: claim.claimedAt,
      payload: {
        user: claim.user,
        mocked: !!submission.mocked,
        pending_real_submit: !!submission.pendingRealSubmit,
        observation: {
          id: claim.observationId,
          uri: claim.observationUri || null,
          lat: obs.lat ?? null,
          lng: obs.lng ?? null,
          observed_on: obs.observedOn || obs.observed_on || null,
          place: obs.place || "",
          user: obs.user || ""
        },
        taxon: {
          id: claim.taxonId,
          name: claim.taxonName,
          common_name: claim.taxonCommonName,
          rank: taxon.rank || null
        },
        submission: {
          mocked: !!submission.mocked,
          pending_real_submit: !!submission.pendingRealSubmit,
          external_id: submission.externalId || null,
          submitted_at: submission.submittedAt || null
        }
      }
    };
  }

  async function inatResponse(response) {
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const detail = data?.error || data?.errors;
      const text =
        typeof detail === "string" ? detail : Array.isArray(detail) ? detail.flat().join("; ") : "";
      const error = new Error(
        text ||
          `iNaturalist request failed (HTTP ${response.status}). Retry to check whether the ID was received.`
      );
      error.status = response.status;
      throw error;
    }
    return Array.isArray(data) ? data[0] : data?.results?.[0] || data;
  }

  async function performSubmission(input, sessionToken) {
    const auth = window.GridWildINatAuth;
    const owner = input.owner || {
      playerId: currentPlayerId(),
      sessionToken,
      inatUserId: auth?.getUser?.()?.id
    };
    const connected = await auth?.refresh?.();
    if (!connected || !auth.apiFetch)
      throw new Error("Connect iNaturalist before submitting an identification.");
    assertSameAccount(owner);
    const obsId = observationId(input.observation);
    const taxonId = Number(input.taxon?.id);
    if (!/^[1-9][0-9]*$/.test(obsId) || !Number.isSafeInteger(taxonId) || taxonId <= 0)
      throw new Error("Choose a valid observation and taxon first.");

    // Recover a lost response or a pending quest claim before issuing another write.
    const observation = await inatResponse(
      await auth.apiFetch(`https://api.inaturalist.org/v1/observations/${obsId}`)
    );
    if (String(observation?.id) !== obsId)
      throw new Error("iNaturalist did not return the selected observation. Please try again.");
    assertSameAccount(owner);
    const existing = (observation?.identifications || []).find(
      (id) => Number(id.user?.id) === Number(owner.inatUserId) && id.current !== false
    );
    if (existing && Number(existing.taxon?.id) !== taxonId && !input.replaceExisting) {
      return {
        ok: false,
        needsReplacementConfirmation: true,
        existingTaxon:
          existing.taxon?.preferred_common_name || existing.taxon?.name || "your current ID",
        reason: "You already have a different identification on this observation."
      };
    }
    let identification = existing;
    const reused = !!existing && Number(existing.taxon?.id) === taxonId;
    if (!reused) {
      assertSameAccount(owner);
      identification = await inatResponse(
        await auth.apiFetch("https://api.inaturalist.org/v1/identifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identification: { observation_id: Number(obsId), taxon_id: taxonId }
          })
        })
      );
    }
    if (
      !identification?.id ||
      (identification.user?.id && Number(identification.user.id) !== Number(owner.inatUserId)) ||
      Number(identification.taxon?.id || identification.taxon_id) !== taxonId
    ) {
      throw new Error(
        "iNaturalist did not confirm this identification. Retry to check the observation before submitting again."
      );
    }
    return {
      ok: true,
      mocked: false,
      pendingRealSubmit: false,
      reused,
      externalId: String(identification.id),
      submittedAt: identification.created_at || identification.updated_at || nowISO(),
      owner,
      user: connected.user.login
    };
  }

  function submitIdentification(input = {}) {
    const sessionToken = window.GridWildAPI?.getSessionToken?.() || "";
    const key = [sessionToken, observationId(input.observation), input.taxon?.id].join(":");
    if (submissions.has(key)) return submissions.get(key);
    const operation = performSubmission(input, sessionToken).finally(() => submissions.delete(key));
    submissions.set(key, operation);
    return operation;
  }

  function claimIdentification(input = {}) {
    const key = [currentPlayerId(), questKey(input.quest), observationId(input.observation)].join(
      ":"
    );
    if (claimRequests.has(key)) return claimRequests.get(key);
    const operation = performClaim(input)
      .catch((error) => ({ ok: false, reason: error.message, status: error.status }))
      .finally(() => claimRequests.delete(key));
    claimRequests.set(key, operation);
    return operation;
  }

  async function performClaim(input = {}) {
    const obs = input.observation || null;
    const taxon = input.taxon || null;

    if (!observationId(obs)) {
      return { ok: false, reason: "Missing observation." };
    }

    if (!Number.isFinite(Number(taxon?.id))) {
      return { ok: false, reason: "Missing taxon." };
    }

    if (input.quest && hasClaimForObservation(input.quest, obs)) {
      return { ok: false, reason: "Already claimed for this quest." };
    }

    const submission = await submitIdentification(input);
    if (!submission?.ok) {
      return {
        ...submission,
        ok: false,
        reason: submission?.reason || "Identification submission failed."
      };
    }

    let claim = makeLocalClaim(input, submission);
    // A real iNat receipt survives failures in GridWild's evidence endpoint.
    upsertLocalClaim(claim);
    assertSameAccount(submission.owner);
    let serverResult = null;

    if (window.GridWildAPI?.claimIdentificationEvidence && window.GridWildAPI?.getPlayerId?.()) {
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          assertSameAccount(submission.owner);
          try {
            serverResult = await window.GridWildAPI.claimIdentificationEvidence(
              serverClaimPayload(input, submission, claim)
            );
            break;
          } catch (error) {
            if (
              attempt === 2 ||
              error.status !== 422 ||
              !/has not submitted that identification/i.test(error.message)
            )
              throw error;
            await new Promise((resolve) => window.setTimeout(resolve, 600 * (attempt + 1)));
          }
        }
        assertSameAccount(submission.owner);
        const serverClaim = normalizeServerClaim(serverResult?.claim);
        if (serverClaim) {
          claim = {
            ...claim,
            ...serverClaim,
            localId: claim.id,
            serverSynced: true
          };
        }
        mergeQuestEvidence(serverResult?.evidence);
      } catch (err) {
        console.warn("GridWild identification claim was not server-verified:", err);
        claim = {
          ...claim,
          serverSynced: false,
          syncError: err.message || "Server sync failed"
        };
        upsertLocalClaim(claim);
        if (input.quest)
          return {
            ok: false,
            submitted: true,
            claim,
            reason: `Your ID is on iNaturalist. Quest credit could not be confirmed yet: ${err.message}. Retry to claim credit without posting another ID.`
          };
      }
    }

    if (input.quest && !serverResult?.claim) {
      return {
        ok: false,
        reason: "Reward-bearing identification claims must be verified by iNaturalist."
      };
    }

    upsertLocalClaim(claim);
    clearSkip(obs);

    return {
      ok: true,
      claim,
      submission: {
        ...submission,
        serverSynced: !!serverResult?.claim
      }
    };
  }

  function queueOwner() {
    return { playerId: currentPlayerId(), inatUserId: window.GridWildINatAuth?.getUser?.()?.id };
  }

  function ownsJob(job, owner = queueOwner()) {
    return (
      !!owner.playerId &&
      !!owner.inatUserId &&
      job.playerId === owner.playerId &&
      Number(job.inatUserId) === Number(owner.inatUserId)
    );
  }

  function getQueue() {
    return readArray(QUEUE_STORAGE_KEY).filter((job) => ownsJob(job));
  }

  // Store mutations are short; a separate worker lock protects network writes across tabs.
  function mutateQueue(change) {
    const update = () => {
      const rows = readArray(QUEUE_STORAGE_KEY);
      const result = change(rows);
      writeArray(QUEUE_STORAGE_KEY, rows);
      window.dispatchEvent(new CustomEvent("gwIdentificationQueueChanged"));
      return result;
    };
    const locks = window.navigator?.locks;
    if (locks) return locks.request("gw-identify-queue-store", update);
    const operation = queueMutation.then(update);
    queueMutation = operation.catch(() => {});
    return operation;
  }

  function scheduleQueue(delay = 0) {
    window.clearTimeout(queueTimer);
    queueTimer = window.setTimeout(() => {
      queueTimer = null;
      if (!window.GridWildIdentify && document.readyState === "loading") return;
      processQueue().catch((error) => {
        console.warn("Identification queue paused:", error);
        window.dispatchEvent(
          new CustomEvent("gwIdentificationQueueChanged", {
            detail: {
              error: "Could not save the submission queue. Free browser storage, then retry."
            }
          })
        );
      });
    }, delay);
  }

  async function enqueueIdentification(input) {
    const owner = queueOwner();
    if (!owner.playerId || !owner.inatUserId || !window.GridWildINatAuth?.isConnected?.())
      throw new Error("Connect iNaturalist before queuing an identification.");
    const obsId = observationId(input.observation);
    if (
      !/^[1-9][0-9]*$/.test(obsId) ||
      !Number.isSafeInteger(Number(input.taxon?.id)) ||
      Number(input.taxon?.id) <= 0
    )
      throw new Error("Choose a valid observation and taxon first.");
    // Explicit fields keep session tokens and credentials out of persistent storage.
    const snapshot = JSON.parse(
      JSON.stringify({
        observation: input.observation,
        taxon: input.taxon,
        confidence: input.confidence,
        quest: input.quest || null
      })
    );
    const job = await mutateQueue((rows) => {
      const existing = rows.find(
        (row) => ownsJob(row, owner) && observationId(row.input.observation) === obsId
      );
      if (existing) return existing;
      const next = {
        id: `id_${Date.now()}_${Math.random().toString(16).slice(2)}`,
        ...owner,
        input: snapshot,
        status: "queued",
        queuedAt: nowISO(),
        error: ""
      };
      rows.push(next);
      return next;
    });
    scheduleQueue();
    return { ok: true, queued: true, job };
  }

  async function retryQueuedIdentification(id, replaceExisting = false) {
    await mutateQueue((rows) => {
      const job = rows.find((row) => row.id === id && ownsJob(row));
      if (!job || ["queued", "processing"].includes(job.status)) return;
      if (job.status === "needs_confirmation" && !replaceExisting) return;
      job.input.replaceExisting = replaceExisting;
      job.status = "queued";
      job.error = "";
      job.nextAttemptAt = 0;
    });
    scheduleQueue();
  }

  async function runQueue() {
    // A reload may have interrupted an in-flight request; preflight recovers its receipt.
    if (getQueue().some((job) => job.status === "processing"))
      await mutateQueue((rows) =>
        rows.forEach((job) => {
          if (ownsJob(job) && job.status === "processing") job.status = "queued";
        })
      );
    while (window.GridWildINatAuth?.isConnected?.() && window.navigator?.onLine !== false) {
      const job = getQueue().find((row) => row.status === "queued");
      if (!job) break;
      const delay = Math.max(
        (job.nextAttemptAt || 0) - Date.now(),
        1100 - (Date.now() - lastQueueAttempt)
      );
      if (delay > 0) {
        scheduleQueue(delay);
        break;
      }
      const owner = {
        ...queueOwner(),
        sessionToken: window.GridWildAPI?.getSessionToken?.() || ""
      };
      await mutateQueue((rows) => {
        const stored = rows.find((row) => row.id === job.id);
        if (stored) stored.status = "processing";
      });
      let result;
      let input;
      try {
        assertSameAccount(owner);
        input = { ...job.input, owner };
        const quest = input.quest;
        const completed = window.GridWildIdentify?.isQueuedQuestFinished?.(quest);
        lastQueueAttempt = Date.now();
        // A prior tab/reload may have already synced the claim before clearing the job.
        const existing =
          input.quest &&
          getClaimedForQuest(input.quest).find(
            (claim) => claim.observationId === observationId(input.observation)
          );
        // Keep the original quest for a saved receipt whose reward was interrupted.
        if (completed && !existing) input.quest = null;
        result = existing ? { ok: true, claim: existing } : await claimIdentification(input);
        assertSameAccount(owner);
        if (result.ok) await window.GridWildIdentify?.handleQueuedResult?.(input, result);
      } catch (error) {
        result = { ok: false, reason: error.message, status: error.status };
      }
      await mutateQueue((rows) => {
        const index = rows.findIndex((row) => row.id === job.id);
        if (index < 0) return;
        if (result.ok) {
          rows.splice(index, 1);
          return;
        }
        const stored = rows[index];
        stored.status = result.needsReplacementConfirmation ? "needs_confirmation" : "failed";
        stored.error = result.reason || "Submission failed. Retry when ready.";
        stored.existingTaxon = result.existingTaxon || "";
        if (result.status === 429) {
          stored.status = "queued";
          stored.nextAttemptAt = Date.now() + 60000;
          stored.error = "iNaturalist is busy. Retrying in a minute.";
        }
      });
      if (!ownsJob(job)) break;
    }
  }

  function processQueue() {
    if (queueWorker) return queueWorker;
    const locks = window.navigator?.locks;
    queueWorker = (
      locks
        ? locks.request("gw-identify-queue-worker", { ifAvailable: true }, (lock) =>
            lock ? runQueue() : undefined
          )
        : runQueue()
    ).finally(() => {
      queueWorker = null;
    });
    return queueWorker;
  }

  [
    "online",
    "focus",
    "DOMContentLoaded",
    "gwINatAuthChanged",
    "gwAccountChanged",
    "gwConnectionRestored"
  ].forEach((event) => window.addEventListener(event, () => scheduleQueue()));
  window.addEventListener("storage", (event) => {
    if (event.key !== QUEUE_STORAGE_KEY) return;
    window.dispatchEvent(new CustomEvent("gwIdentificationQueueChanged"));
    scheduleQueue();
  });
  // Auth's startup refresh wakes restored jobs once the connected identity is known.

  function getStats() {
    return {
      claims: loadClaims().length,
      skips: loadSkips().length
    };
  }

  window.GridWildIdentificationEvidence = {
    loadClaims,
    saveClaims,
    mergeServerClaims,
    loadSkips,
    saveSkips,
    skipObservation,
    clearSkip,
    hasSkippedObservation,
    hasClaimForObservation,
    getClaimedForQuest,
    getStats,
    questKey
  };

  window.GridWildIdentifyService = {
    submitIdentification,
    claimIdentification,
    enqueueIdentification,
    getQueue,
    processQueue,
    retryQueuedIdentification
  };
})();
