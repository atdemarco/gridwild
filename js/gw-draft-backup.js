// Private account backup of committed drafts, with resumable, content-addressed photos.
(function () {
  const storage = window.GridWildDraftStorage;
  if (!storage) return;
  const drafts = () => window.GridWildDraftObservations;
  const clone = (value) => JSON.parse(JSON.stringify(value));
  let worker = null,
    timer = null,
    hydratedOwner = null;
  let hydration = null;
  const state = { running: false, error: "", lastSuccessAt: null, deletionConflicts: 0 };
  const notify = () => window.dispatchEvent(new CustomEvent("gwDraftBackupChanged"));
  const sameTime = (left, right) =>
    Number.isFinite(Date.parse(left || "")) && Date.parse(left) === Date.parse(right || "");
  const actor = () =>
    [
      storage.owner(),
      window.GridWildAPI?.getPlayerId?.(),
      window.GridWildAPI?.getSessionToken?.()
    ].join(":");
  const eligible = () =>
    storage.owner().startsWith("player:") &&
    window.GridWildAccount?.isSignedIn?.() &&
    !!window.GridWildAPI?.draftPhotoBackup;
  function assertActor(who) {
    if (who !== actor() || !eligible()) throw new Error("Account changed. Draft backup is paused.");
  }
  function backupStatus(draft) {
    if (!draft) return { label: "Loading drafts…", pending: false };
    if (storage.confirmedUpload?.(draft)) return { label: "Uploaded to iNaturalist", pending: false };
    if (draft.serverMirror?.conflict)
      return {
        label: "Account copy changed — keep both versions to resolve",
        conflict: true,
        pending: true
      };
    if (draft.editorSavedAt === null && !draft.handoff?.inatObservationId)
      return { label: "On this device · not yet saved", pending: false };
    if (!storage.owner().startsWith("player:"))
      return { label: "On this device · sign in for private backup", pending: false };
    if ((draft.photos || []).some((photo) => photo.serverPreview && !photo.backup))
      return {
        label: "Preview only · back up full photos from the original device",
        needsOriginal: true,
        pending: !sameTime(draft.serverMirror?.clientUpdatedAt, draft.updatedAt)
      };
    const photosReady = (draft.photos || []).every(
      (photo) => photo.backup?.sha256 && photo.contentSha256 === photo.backup.sha256
    );
    const complete = photosReady && sameTime(draft.serverMirror?.clientUpdatedAt, draft.updatedAt);
    return {
      label: complete
        ? (draft.photos || []).some((photo) => photo.serverPreview)
          ? "Backed up · full photos available from your account"
          : "Backed up to your account"
        : draft.serverMirror?.lastError
          ? "On this device · backup needs retry"
          : "On this device · waiting for account backup",
      pending: !complete,
      complete
    };
  }
  async function timedFetch(url, options = {}, asBlob = false) {
    const controller = new AbortController(),
      timeout = window.setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal }),
        body = await response.blob();
      if (!response.ok) {
        const error = new Error(
          "Photo transfer did not finish. Your saved draft has been kept; retry when connected."
        );
        error.status = response.status;
        throw error;
      }
      return asBlob ? body : null;
    } catch (error) {
      if (controller.signal.aborted)
        throw new Error(
          "Photo transfer timed out. Your saved draft has been kept; retry when connected."
        );
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }
  async function checksum(blob) {
    const bytes = new Uint8Array(
      await window.crypto.subtle.digest("SHA-256", await blob.arrayBuffer())
    );
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function photoContent(photo) {
    return [
      photo.id,
      photo.name,
      photo.kind,
      photo.sourcePhotoId,
      photo.role,
      photo.transforms,
      photo.dataUrl
    ];
  }
  function content(draft) {
    return storage.stableJson([
      draft.status,
      draft.editorSavedAt,
      draft.notes,
      draft.location,
      draft.observedAt,
      draft.primaryPhotoId,
      draft.suggestedId,
      draft.captiveCultivated,
      draft.handoff,
      (draft.photos || []).map(photoContent)
    ]);
  }
  async function saveSync(draft, who) {
    assertActor(who);
    return drafts().upsertDraft(draft, { preserveUpdatedAt: true, mirror: false });
  }
  function combine(local, remote, replace = false) {
    const localPhotos = new Map((local?.photos || []).map((photo) => [photo.id, photo]));
    const photos = (replace ? remote.photos || [] : local.photos || []).map((photo) => {
      const own = localPhotos.get(photo.id),
        cloud = (remote.photos || []).find((item) => item.id === photo.id);
      if (!cloud) return photo;
      if (
        own?.dataUrl &&
        !own.serverPreview &&
        (!own.contentSha256 || own.contentSha256 === cloud.contentSha256)
      )
        return {
          ...cloud,
          ...own,
          contentSha256: cloud.contentSha256 || own.contentSha256,
          backup: cloud.backup || own.backup,
          serverPreview: false
        };
      return replace
        ? cloud
        : {
            ...photo,
            contentSha256: cloud.contentSha256 || photo.contentSha256,
            backup: cloud.backup || photo.backup
          };
    });
    return {
      ...(replace ? remote : local),
      photos,
      _storageRevision: local?._storageRevision,
      _storageOwner: local?._storageOwner,
      serverMirror: { ...remote.serverMirror, lastError: null, conflict: false }
    };
  }
  let uploadCleanup = false;
  async function cloudRows(who) {
    const rows = new Map();
    let offset = 0;
    for (;;) {
      const result = await window.GridWildAPI.getDraftObservationMirrors({ offset });
      assertActor(who);
      uploadCleanup = result?.uploadCleanup === true;
      if (result?.unavailable)
        throw new Error("Account draft backup is unavailable. Your local drafts have been kept.");
      for (const draft of result?.drafts || []) rows.set(draft.id, draft);
      if (!result.hasMore) return [...rows.values()];
      if (!Number.isInteger(result.nextOffset) || result.nextOffset <= offset)
        throw new Error(
          "Account draft recovery could not advance to the next page. Existing drafts have been kept."
        );
      offset = result.nextOffset;
    }
  }
  async function applyCloud(remote, snapshot, who) {
    assertActor(who);
    const local = drafts().getDraft(remote.id);
    if (!local) return null;
    if (content(local) !== content(snapshot))
      return saveSync(
        { ...local, serverMirror: { ...remote.serverMirror, clientUpdatedAt: remote.updatedAt } },
        who
      );
    return saveSync(combine(local, remote), who);
  }
  async function processDeletions(rows, who) {
    state.deletionConflicts = 0;
    for (const tombstone of await storage.deletions()) {
      assertActor(who);
      // Older servers clear the trip link along with the draft. Leave this
      // request queued until the account endpoint supports upload receipts.
      if (tombstone.receipt && !uploadCleanup) continue;
      const remote = rows.find((row) => row.id === tombstone.draftId);
      if (
        remote &&
        Date.parse(remote.updatedAt || "") > Date.parse(tombstone.clientUpdatedAt || "")
      ) {
        state.error = "A deleted draft has a newer account copy. Its account copy has been kept.";
        state.deletionConflicts++;
        continue;
      }
      if (tombstone.receipt && remote?.handoff?.inatObservationId &&
          String(tombstone.receipt.inatObservationId) !== String(remote.handoff.inatObservationId)) {
        state.error = "An account copy has a different iNaturalist link. It has been kept.";
        state.deletionConflicts++;
        continue;
      }
      const result = await window.GridWildAPI.deleteDraftObservationMirror(
        tombstone.draftId,
        remote?.serverMirror?.remoteUpdatedAt || tombstone.remoteUpdatedAt,
        tombstone.receipt && { ...tombstone.receipt, observedAt: tombstone.observedAt }
      );
      if (result?.unavailable) throw new Error("Account draft cleanup is temporarily unavailable.");
      assertActor(who);
      await storage.finishDeletion(tombstone.draftId);
    }
  }
  async function hydrateRun(options = {}) {
    await storage.ready();
    if (!eligible()) return [];
    const who = actor();
    if (hydratedOwner === who && !options.force) return [];
    const rows = await cloudRows(who),
      deleted = new Set((await storage.deletions()).map((row) => row.draftId));
    for (const remote of rows) {
      // Until Android's receipts are reconciled, the reviewed local snapshot is authoritative.
      if (window.GridWildUploadOptions && window.GridWildObservationOutbox?.isPending(remote.id))
        continue;
      assertActor(who);
      if (deleted.has(remote.id) || native?.busy(remote.id)) continue;
      const local = drafts().getDraft(remote.id);
      if (!local) {
        await saveSync(remote, who);
        continue;
      }
      const acknowledged = sameTime(local.serverMirror?.clientUpdatedAt, local.updatedAt);
      if (acknowledged && Date.parse(remote.updatedAt || "") >= Date.parse(local.updatedAt || ""))
        await saveSync(combine(local, remote, true), who);
      else if (sameTime(local.updatedAt, remote.updatedAt))
        await saveSync(combine(local, remote), who);
      else if (remote.serverMirror?.remoteUpdatedAt !== local.serverMirror?.remoteUpdatedAt) {
        const comparable = (value) =>
          storage.stableJson([
            value.notes || "",
            value.location,
            value.observedAt,
            value.handoff,
            (value.photos || []).map((photo) => photo.id)
          ]);
        if (comparable(local) === comparable(remote))
          await saveSync({ ...local, serverMirror: remote.serverMirror }, who);
        else
          await saveSync(
            {
              ...local,
              serverMirror: {
                ...local.serverMirror,
                conflict: true,
                lastError: "A newer account copy exists. Keep both versions before backing up."
              }
            },
            who
          );
      }
    }
    const available = new Set(rows.map((row) => row.id));
    const missing = drafts().loadDrafts().filter(local =>
        !available.has(local.id) &&
        !native?.busy(local.id) &&
        !deleted.has(local.id) &&
        !storage.confirmedUpload?.(local) &&
        !window.GridWildObservationOutbox?.isPending(local.id) &&
        local.serverMirror?.remoteUpdatedAt &&
        !local.serverMirror?.conflict
    );
    for (let i = 0; i < missing.length; i += 30) {
      const batch = missing.slice(i, i + 30);
      const {receipts = []} = uploadCleanup ? await window.GridWildAPI.getDraftObservationMirrors({
        receipt_ids: batch.map(d => d.id)
      }) : {};
      assertActor(who);
      for (const local of batch) {
        const link = receipts.find(r => r.id === local.id);
        if (link && !local.handoff?.inatObservationId &&
            sameTime(local.updatedAt, local.serverMirror.clientUpdatedAt) &&
            sameTime(local.updatedAt, link.clientUpdatedAt) &&
            !window.GridWildEditorRecovery?.has(local.id)) {
          await drafts().deleteDraft(local.id, { synced: link, revision: local._storageRevision });
          continue;
        }
        await saveSync(
          {
            ...local,
            serverMirror: {
              ...local.serverMirror,
              conflict: true,
              lastError:
                "This draft is no longer in your account. Keep the device version as a separate draft to recover it."
            }
          },
          who
        );
      }
    }
    assertActor(who);
    hydratedOwner = who;
    return rows;
  }
  async function hydrate(options = {}) {
    await storage.ready();
    if (!eligible()) return [];
    const who = actor();
    if (hydration?.who === who) return hydration.promise;
    const entry = { who };
    entry.promise = hydrateRun(options).finally(() => {
      if (hydration === entry) hydration = null;
    });
    hydration = entry;
    return entry.promise;
  }
  async function makePayload(local, who) {
    const payload = await drafts().draftToMirrorPayload(local);
    assertActor(who);
    for (let i = 0; i < payload.photos.length; i++) {
      const photo = local.photos[i];
      payload.photos[i].contentSha256 =
        !photo.serverPreview && photo.dataUrl
          ? await checksum(storage.photoBlob(photo.dataUrl))
          : photo.contentSha256;
    }
    payload.serverMirror = local.serverMirror;
    assertActor(who);
    return payload;
  }
  async function syncOne(id, who) {
    let local = drafts().getDraft(id);
    if (!local || !backupStatus(local).pending || local.serverMirror?.conflict) return;
    const payload = await makePayload(local, who);
    let saved;
    try {
      saved = await window.GridWildAPI.upsertDraftObservationMirrors([payload]);
    } catch (error) {
      error.draftConflict = error.status === 409;
      throw error;
    }
    assertActor(who);
    if (saved?.unavailable || !saved?.drafts?.[0])
      throw new Error("Account backup did not confirm this draft. Your local copy has been kept.");
    local = await applyCloud(saved.drafts[0], local, who);
    if (!local) return;
    for (const photo of local.photos || []) {
      assertActor(who);
      const current = drafts().getDraft(id);
      if (!current) return;
      const full = current.photos.find((item) => item.id === photo.id);
      if (
        !full ||
        full.serverPreview ||
        !full.dataUrl ||
        full.backup?.sha256 === full.contentSha256
      )
        continue;
      const blob = storage.photoBlob(full.dataUrl),
        sha256 = await checksum(blob);
      const fields = {
        draft_id: id,
        photo_id: full.id,
        sha256,
        mime_type: blob.type === "image/jpg" ? "image/jpeg" : blob.type,
        byte_length: blob.size
      };
      const upload = await window.GridWildAPI.draftPhotoBackup({ ...fields, action: "prepare" });
      assertActor(who);
      if (!upload.uploaded) {
        try {
          await timedFetch(upload.uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": fields.mime_type, "x-upsert": "false" },
            body: blob
          });
        } catch (error) {
          if (![400, 409].includes(error.status)) throw error;
        }
      }
      assertActor(who);
      const completed = await window.GridWildAPI.draftPhotoBackup({
        ...fields,
        action: "complete"
      });
      assertActor(who);
      if (!completed.draft)
        throw new Error("Photo backup was not confirmed. Your local photo has been kept.");
      await applyCloud(completed.draft, current, who);
    }
  }
  async function sync({ automatic = false } = {}) {
    await storage.ready();
    if (native) return native.sync(!automatic);
    if (!eligible() || window.navigator?.onLine === false) return false;
    if (worker) return worker;
    const who = actor();
    const run = async () => {
      state.running = true;
      state.error = "";
      notify();
      try {
        const rows = await hydrate({ force: true });
        await processDeletions(rows, who);
        for (const draft of drafts().loadDrafts()) {
          assertActor(who);
          if (storage.confirmedUpload?.(draft)) continue;
          try {
            await syncOne(draft.id, who);
          } catch (error) {
            assertActor(who);
            const latest = drafts().getDraft(draft.id);
            if (latest)
              await saveSync(
                {
                  ...latest,
                  serverMirror: {
                    ...latest.serverMirror,
                    lastError: error.message,
                    conflict: error.draftConflict || latest.serverMirror?.conflict
                  }
                },
                who
              );
            state.error = error.message;
          }
        }
        state.lastSuccessAt = new Date().toISOString();
        return !state.error;
      } catch (error) {
        if (who === actor()) state.error = error.message;
        return false;
      } finally {
        state.running = false;
        notify();
        const pendingDeletions = who === actor()
          ? (await storage.deletions()).filter(row => uploadCleanup || !row.receipt).length : 0;
        if (
          who === actor() &&
          eligible() &&
          !document.hidden &&
          (pendingDeletions > state.deletionConflicts ||
            drafts()
              .loadDrafts()
              .some((draft) => backupStatus(draft).pending && !draft.serverMirror?.conflict))
        )
          schedule(state.error ? 30000 : 1400);
      }
    };
    const locks = window.navigator?.locks;
    worker = Promise.resolve(
      locks
        ? locks.request(
            `gridwild-draft-backup:${storage.owner()}`,
            { ifAvailable: true },
            (lock) => (lock ? run() : false)
          )
        : run()
    ).finally(() => {
      worker = null;
      if (who !== actor() && eligible()) schedule(0);
    });
    return worker;
  }
  function schedule(delay = 1400) {
    window.clearTimeout(timer);
    if (!eligible()) return;
    timer = window.setTimeout(() => {
      sync({ automatic: true }).catch((error) => {
        state.error = error.message;
        notify();
      });
    }, delay);
  }
  async function restore(id) {
    await storage.ready();
    const who = actor();
    let draft = drafts().getDraft(id);
    if (!draft) throw new Error("Draft not found.");
    if (!(draft.photos || []).some((photo) => photo.serverPreview)) return draft;
    assertActor(who);
    for (const photo of draft.photos || []) {
      if (!photo.serverPreview) continue;
      if (!photo.backup)
        throw new Error(
          "This account copy contains only a small preview. The upload-quality photo is still on the device where you captured it."
        );
      const result = await window.GridWildAPI.draftPhotoBackup({
        action: "download",
        draft_id: id,
        photo_id: photo.id
      });
      assertActor(who);
      const blob = await timedFetch(result.downloadUrl, {}, true);
      if (blob.size !== result.backup.byteLength || (await checksum(blob)) !== result.backup.sha256)
        throw new Error(
          "The downloaded photo did not pass its integrity check. Your existing draft has been kept; retry recovery."
        );
      assertActor(who);
      const latest = drafts().getDraft(id);
      if (!latest) throw new Error("This draft was deleted while its photo was downloading.");
      const current = latest.photos.find((item) => item.id === photo.id);
      if (!current || current.backup?.sha256 !== result.backup.sha256)
        throw new Error("This draft changed while restoring its photo. Reopen it to continue.");
      current.dataUrl = await storage.blobDataUrl(blob);
      current.serverPreview = false;
      delete current.localPhotoMissing;
      draft = await saveSync(latest, who);
    }
    return draft;
  }
  async function keepBoth(id) {
    await storage.ready();
    await restore(id);
    const who = actor(),
      local = drafts().getDraft(id),
      rows = await cloudRows(who),
      remote = rows.find((row) => row.id === id);
    if (!local) throw new Error("Refresh drafts before resolving this conflict.");
    const copy = clone(local);
    copy.id = `draft_recovered_${window.crypto.randomUUID()}`;
    copy.recoveredFromDraftId = id;
    delete copy._storageRevision;
    delete copy._storageOwner;
    delete copy.serverMirror;
    copy.photos.forEach((photo) => {
      delete photo.backup;
      delete photo.contentSha256;
    });
    await drafts().upsertDraft(copy);
    assertActor(who);
    const original = drafts().getDraft(id);
    if (remote)
      await saveSync(
        {
          ...remote,
          _storageRevision: original._storageRevision,
          _storageOwner: original._storageOwner
        },
        who
      );
    else await drafts().deleteDraft(id);
    schedule(0);
    return copy.id;
  }
  async function recoverChangedDeletions() {
    await storage.ready();
    const who = actor(),
      rows = await cloudRows(who);
    for (const tombstone of await storage.deletions()) {
      const remote = rows.find((row) => row.id === tombstone.draftId);
      if (
        !remote ||
        Date.parse(remote.updatedAt || "") <= Date.parse(tombstone.clientUpdatedAt || "")
      )
        continue;
      assertActor(who);
      await saveSync(remote, who);
      await storage.finishDeletion(tombstone.draftId);
    }
    state.deletionConflicts = 0;
    schedule(0);
  }
  const native = window.GridWildNativeBackups?.({
    actor, eligible, assertActor, drafts, storage, makePayload, backupStatus, applyCloud,
    saveSync, hydrate, processDeletions, notify, state, sameTime, schedule
  });
  window.addEventListener("gwAccountChanged", () => {
    hydratedOwner = null;
    state.error = "";
    state.deletionConflicts = 0;
    schedule();
  });
  ["online", "focus", "gwBootstrapReady", "gwConnectionRestored"].forEach((name) =>
    window.addEventListener(name, () => schedule(0))
  );
  window.GridWildDraftBackup = {
    sync,
    hydrate,
    restore,
    keepBoth,
    recoverChangedDeletions,
    schedule,
    native,
    status: native?.status || backupStatus,
    getState: () => ({ ...state })
  };
})();
