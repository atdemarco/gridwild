// Durable, account-scoped drafts. Photo bytes live in IndexedDB, never localStorage.
(function () {
  const LEGACY_KEY = "gw_draft_observations_v1";
  const DB_NAME = "gridwild-drafts";
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const stableJson = (value) =>
    JSON.stringify(value, (_key, item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, item[key]])
          )
        : item
    );
  let dbPromise,
    readyPromise,
    loadedOwner = null,
    cache = new Map(),
    receipts = new Map(),
    serial = Promise.resolve();
  const state = {
    loading: true,
    mode: "indexeddb",
    error: "",
    warning: "",
    persistent: false,
    guestDrafts: 0
  };
  const channel = window.BroadcastChannel ? new window.BroadcastChannel("gridwild-drafts") : null;

  function owner() {
    let account = window.GridWildAccount?.getAccount?.();
    if (!account) {
      try {
        account = JSON.parse(localStorage.getItem("gwAccount") || "null");
      } catch {}
    }
    return account?.playerId ? `player:${account.playerId}` : "device";
  }
  const key = (scope, id) => JSON.stringify([scope, id]);
  const notify = () => window.dispatchEvent(new CustomEvent("gwDraftStorageChanged"));
  function conflict() {
    const error = new Error(
      "This draft changed in another tab or device. Reopen it before saving; your working edits are still here."
    );
    error.draftStorageConflict = true;
    return error;
  }
  function assertOwner(scope) {
    if (scope !== owner())
      throw new Error("Account changed. Reopen the draft in its original account.");
  }
  function enqueue(work) {
    const next = serial.then(work);
    serial = next.catch(() => {});
    return next;
  }
  function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function done(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = tx.onerror = () =>
        reject(tx.error || new Error("Draft storage transaction failed."));
    });
  }
  function legacyRows() {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return [];
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.some((row) => !row || typeof row.id !== "string"))
      throw new Error(
        "Existing draft data could not be read. It has been left untouched in this browser."
      );
    return rows;
  }
  const legacyOwner = (draft) =>
    draft._storageOwner ||
    (draft.handoff?.gridwildPlayerId ? `player:${draft.handoff.gridwildPlayerId}` : "device");
  function photoBlob(dataUrl) {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([\s\S]*)$/i.exec(dataUrl || "");
    if (!match)
      throw new Error(
        "A draft photo could not be stored. Your existing draft has not been replaced."
      );
    const binary = atob(match[2]),
      bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: match[1] });
  }
  function blobDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () =>
        reject(reader.error || new Error("Could not read a saved draft photo."));
      reader.readAsDataURL(blob);
    });
  }
  async function photoHash(blob) {
    const bytes = new Uint8Array(
      await window.crypto.subtle.digest("SHA-256", await blob.arrayBuffer())
    );
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB is unavailable."));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        const drafts = db.createObjectStore("drafts", { keyPath: "key" });
        drafts.createIndex("owner", "owner");
        db.createObjectStore("photos", { keyPath: "key" }).createIndex("owner", "owner");
        db.createObjectStore("meta", { keyPath: "key" }).createIndex("owner", "owner");
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error("Close other GridWild tabs to finish opening draft storage."));
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
    });
    return dbPromise;
  }
  function encoded(draft, scope, revision) {
    const value = clone(draft),
      blobs = [];
    if (new Set((value.photos || []).map((photo) => photo.id)).size !== (value.photos || []).length)
      throw new Error("Draft photos have duplicate IDs. The existing saved copy has been kept.");
    delete value._storageRevision;
    delete value._storageOwner;
    value.photos = (value.photos || []).map((photo) => {
      const meta = { ...photo };
      delete meta.dataUrl;
      delete meta.serverPreviewDataUrl;
      if (photo.dataUrl) {
        const photoKey = key(scope, `${draft.id}/${photo.id}/${window.crypto.randomUUID()}`);
        blobs.push({ key: photoKey, owner: scope, blob: photoBlob(photo.dataUrl) });
        meta.blobKey = photoKey;
      }
      return meta;
    });
    return { record: { key: key(scope, draft.id), owner: scope, revision, draft: value }, blobs };
  }
  async function decoded(record, photos) {
    const draft = clone(record.draft);
    draft.photos = await Promise.all(
      (draft.photos || []).map(async (photo) => {
        const copy = { ...photo };
        delete copy.blobKey;
        if (photo.blobKey) {
          const blob = photos.get(photo.blobKey);
          if (
            !blob ||
            (!photo.serverPreview &&
              photo.contentSha256 &&
              (await photoHash(blob)) !== photo.contentSha256)
          ) {
            copy.dataUrl = copy.preview?.dataUrl || "";
            copy.serverPreview = true;
            copy.localPhotoMissing = true;
          } else copy.dataUrl = await blobDataUrl(blob);
        } else copy.dataUrl = "";
        return copy;
      })
    );
    return { ...draft, _storageRevision: record.revision, _storageOwner: record.owner };
  }
  async function migrate(db) {
    const rows = legacyRows();
    if (!rows.length) return;
    const entries = rows.map((row) => encoded(row, legacyOwner(row), 1));
    if (new Set(entries.map((entry) => entry.record.key)).size !== entries.length)
      throw new Error(
        "Older draft data contains duplicate IDs. Its original copy has been preserved for recovery."
      );
    const tx = db.transaction(["drafts", "photos", "meta"], "readwrite"),
      completion = done(tx);
    const drafts = tx.objectStore("drafts");
    let collision = false;
    let migrationError;
    for (const entry of entries) {
      const found = drafts.get(entry.record.key);
      found.onsuccess = () => {
        try {
          if (!found.result) {
            for (const blob of entry.blobs) tx.objectStore("photos").put(blob);
            drafts.put(entry.record);
          } else collision = true;
        } catch (error) {
          migrationError = error;
          tx.abort();
        }
      };
    }
    tx.objectStore("meta").put({ key: "legacy-migrated", at: new Date().toISOString() });
    try {
      await completion;
    } catch (error) {
      throw migrationError || error;
    }
    // Only remove the old copy after the whole import transaction commits.
    if (!collision) localStorage.removeItem(LEGACY_KEY);
    else
      state.warning =
        "An older browser-storage copy was preserved because some drafts already exist. Close older GridWild tabs before continuing.";
  }
  async function reload(scope) {
    if (state.mode === "legacy") {
      receipts = new Map(JSON.parse(localStorage.getItem(metaKey(scope, "receipts")) || "[]"));
      const rows = legacyRows();
      state.guestDrafts = rows.filter((row) => legacyOwner(row) === "device").length;
      if (scope === owner())
        cache = new Map(
          rows
            .filter((row) => legacyOwner(row) === scope)
            .map((row) => [
              row.id,
              { ...row, _storageOwner: scope, _storageRevision: row._storageRevision || 1 }
            ])
        );
      return;
    }
    const db = await openDb(),
      tx = db.transaction(["drafts", "photos", "meta"], "readonly"),
      completion = done(tx);
    const index = tx.objectStore("drafts").index("owner");
    const rowsPromise = request(index.getAll(scope)),
      guestPromise = request(index.count("device"));
    const photoPromise = request(tx.objectStore("photos").index("owner").getAll(scope));
    const links = request(tx.objectStore("meta").index("owner").getAll("receipts:" + scope));
    const [rows, guests, blobs, uploads] = await Promise.all([rowsPromise, guestPromise, photoPromise, links]);
    await completion;
    const photos = new Map(blobs.map((item) => [item.key, item.blob]));
    const drafts = await Promise.all(rows.map((row) => decoded(row, photos)));
    if (scope !== owner()) return;
    cache = new Map(drafts.map((draft) => [draft.id, draft]));
    receipts = new Map(uploads.map(row => [row.value.id, row.value]));
    state.guestDrafts = guests;
    state.photoRecoveryNeeded = drafts.reduce(
      (sum, draft) => sum + (draft.photos || []).filter((photo) => photo.localPhotoMissing).length,
      0
    );
  }
  function ready() {
    const scope = owner();
    if (readyPromise && scope === loadedOwner) return readyPromise;
    loadedOwner = scope;
    cache = new Map();
    receipts = new Map();
    state.loading = true;
    state.error = "";
    readyPromise = enqueue(async () => {
      try {
        if (state.mode !== "legacy") {
          try {
            await migrate(await openDb());
          } catch (error) {
            if (window.indexedDB) throw error;
            state.mode = "legacy";
          }
        }
        await reload(scope);
        try {
          state.persistent = (await window.navigator?.storage?.persisted?.()) || false;
        } catch {}
        if (scope === owner()) state.loading = false;
        notify();
      } catch (error) {
        state.error =
          error.message || "Draft storage could not be opened. Existing data has not been removed.";
        state.loading = false;
        notify();
        throw error;
      }
    });
    readyPromise.catch(() => {});
    return readyPromise;
  }
  function list() {
    if (loadedOwner !== owner()) return [];
    return [...cache.values()]
      .map(clone)
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  }
  // The map only needs the current owner's saved locations, never photo bytes.
  function photoLocation(id) {
    const draft = loadedOwner === owner() && cache.get(id);
    if (!draft?.photos?.length || !window.GridWildDraftObservations?.hasUsableLocation(draft.location))
      return null;
    return {lat:Number(draft.location.lat), lng:Number(draft.location.lng)};
  }
  function fieldLocations() {
    if (loadedOwner !== owner()) return [];
    const rows = [];
    for (const d of cache.values()) {
      if (d.status === "uploaded" || d.handoff?.status === "uploaded") continue;
      const note = d.metadata?.kind === "field_note" && !d.photos?.length;
      if (!note && !(d.photos?.length && window.GridWildDraftObservations?.hasUsableLocation(d.location))) continue;
      rows.push({ id: d.id, kind: note ? "note" : "draft", lat: d.location?.lat, lng: d.location?.lng,
        date: d.observedAt || d.createdAt, label: d.notes?.slice(0, 100) || d.suggestedId?.taxonName || "" });
    }
    return rows;
  }
  // Read completed receipts without cloning any photo data for the location HUD.
  function uploadedLocations() {
    if (loadedOwner !== owner()) return [];
    return [...cache.values()]
      .filter((draft) => draft.handoff?.status === "uploaded" && draft.handoff.inatObservationId)
      .map(({ handoff, location, observedAt }) => ({
        handoff: {
          inatObservationId: handoff.inatObservationId,
          gridwildPlayerId: handoff.gridwildPlayerId,
          inatUserId: handoff.inatUserId
        },
        location: { lat: location?.lat, lng: location?.lng },
        observedAt
      }));
  }
  function get(id) {
    return loadedOwner === owner() && cache.has(id) ? clone(cache.get(id)) : null;
  }
  async function put(draft) {
    const scope = owner();
    await ready();
    assertOwner(scope);
    if (draft._storageOwner && draft._storageOwner !== scope)
      throw new Error("This draft belongs to another account. Reopen it in that account.");
    return enqueue(async () => {
      assertOwner(scope);
      draft = clone(draft);
      for (const photo of draft.photos || []) {
        if (!photo.dataUrl || photo.serverPreview) continue;
        const prior = cache.get(draft.id)?.photos?.find((item) => item.id === photo.id);
        photo.contentSha256 =
          prior?.dataUrl === photo.dataUrl && prior.contentSha256
            ? prior.contentSha256
            : await photoHash(photoBlob(photo.dataUrl));
        if (photo.backup && photo.backup.sha256 !== photo.contentSha256) delete photo.backup;
      }
      assertOwner(scope);
      if (state.mode === "legacy") {
        const rows = legacyRows(),
          index = rows.findIndex((row) => row.id === draft.id && legacyOwner(row) === scope),
          existing = rows[index];
        if ((existing?._storageRevision || (existing ? 1 : 0)) !== (draft._storageRevision || 0))
          throw conflict();
        const saved = {
          ...clone(draft),
          _storageOwner: scope,
          _storageRevision: (existing?._storageRevision || 0) + 1
        };
        if (index < 0) rows.push(saved);
        else rows[index] = saved;
        localStorage.setItem(LEGACY_KEY, JSON.stringify(rows));
        cache.set(saved.id, saved);
        state.photoRecoveryNeeded = [...cache.values()].reduce(
          (sum, draft) =>
            sum + (draft.photos || []).filter((photo) => photo.localPhotoMissing).length,
          0
        );
        notify();
        return clone(saved);
      }
      const db = await openDb(),
        entry = encoded(draft, scope, (draft._storageRevision || 0) + 1);
      const tx = db.transaction(["drafts", "photos"], "readwrite"),
        completion = done(tx);
      let failure;
      const drafts = tx.objectStore("drafts"),
        found = drafts.get(entry.record.key);
      found.onsuccess = () => {
        try {
          const existing = found.result;
          if ((existing?.revision || 0) !== (draft._storageRevision || 0)) {
            failure = conflict();
            tx.abort();
            return;
          }
          const cached = cache.get(draft.id);
          for (const photo of entry.record.draft.photos) {
            const prior = (existing?.draft.photos || []).find((item) => item.id === photo.id);
            const priorData = cached?.photos?.find((item) => item.id === photo.id);
            const incoming = draft.photos?.find((item) => item.id === photo.id);
            if (prior?.blobKey && priorData?.dataUrl === incoming?.dataUrl)
              photo.blobKey = prior.blobKey;
          }
          const needed = new Set(entry.record.draft.photos.map((photo) => photo.blobKey));
          for (const photo of existing?.draft.photos || [])
            if (photo.blobKey && !needed.has(photo.blobKey))
              tx.objectStore("photos").delete(photo.blobKey);
          for (const blob of entry.blobs)
            if (needed.has(blob.key)) tx.objectStore("photos").put(blob);
          drafts.put(entry.record);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      try {
        await completion;
      } catch (error) {
        throw failure || error;
      }
      const saved = {
        ...clone(draft),
        _storageRevision: entry.record.revision,
        _storageOwner: scope
      };
      if (scope === owner()) {
        cache.set(saved.id, saved);
        state.photoRecoveryNeeded = [...cache.values()].reduce(
          (sum, draft) =>
            sum + (draft.photos || []).filter((photo) => photo.localPhotoMissing).length,
          0
        );
        notify();
      }
      channel?.postMessage({ owner: scope });
      return clone(saved);
    });
  }
  // A receipt is a link to an observation, never a recoverable draft. Keep
  // the existing location fallback for offline personal coverage on this device.
  function confirmedUpload(draft) {
    const h = draft?.handoff;
    const valid = value => /^[1-9]\d*$/.test(String(value ?? ""));
    return draft?.status === "uploaded" && h?.status === "uploaded" &&
      !!h.gridwildPlayerId && owner() === "player:" + h.gridwildPlayerId &&
      valid(h.inatUserId) && valid(h.inatObservationId) && !!Date.parse(h.uploadedAt) &&
      !draft.serverMirror?.conflict && !draft.localConflict &&
      (draft.photos || []).every(p => valid(h.uploadedPhotoIds?.[p.id])) &&
      Object.values(h.uploadedPhotoIds || {}).some(valid);
  }
  function uploadLink(draft) {
    const { gridwildPlayerId, inatUserId, inatObservationId, uploadedAt } = draft.handoff;
    const { lat, lng, accuracyMeters, source, recordedAt } = draft.location || {};
    return {
      id: draft.id, observedAt: draft.observedAt || draft.createdAt,
      handoff: { gridwildPlayerId, inatUserId, inatObservationId, uploadedAt },
      location: { lat, lng, accuracyMeters, source, recordedAt }
    };
  }
  async function remove(id, revision, retire = false, synced) {
    const scope = owner();
    await ready();
    assertOwner(scope);
    return enqueue(async () => {
      assertOwner(scope);
      let receipt;
      // Preserve the submitting phone's quest context locally when the job
      // and photo blobs retire. Only receipt.handoff goes to private backup.
      function attachField(jobs) {
        if (!receipt || synced) return;
        const job = jobs?.find(j => j.draftId === id && j.status === "completed");
        if (job?.field && job.playerId === receipt.handoff.gridwildPlayerId &&
            Number(job.inatUserId) === Number(receipt.handoff.inatUserId) &&
            String(job.observationId) === String(receipt.handoff.inatObservationId))
          receipt.field = job.field;
      }
      const check = draft => {
        if (synced) {
          if (synced.id !== id || "player:" + synced.gridwildPlayerId !== scope ||
              !/^[1-9]\d*$/.test(synced.inatObservationId) || !/^[1-9]\d*$/.test(synced.inatUserId) ||
              !Date.parse(synced.uploadedAt) || draft.handoff?.inatObservationId ||
              draft.serverMirror?.conflict || Date.parse(synced.clientUpdatedAt) !== Date.parse(draft.updatedAt))
            throw conflict();
          receipt = uploadLink({...draft, observedAt: synced.observedAt, handoff: synced});
          return;
        }
        if (!retire) return;
        if (!confirmedUpload(draft)) throw conflict();
        receipt = uploadLink(draft);
      };
      if (state.mode === "legacy") {
        const current = legacyRows().find(row => row.id === id && legacyOwner(row) === scope);
        if ((retire || synced) && (current?._storageRevision || 1) !== revision) throw conflict();
        check(current);
        const pending = JSON.parse(
          localStorage.getItem(metaKey(scope, "observation-outbox")) || "null"
        )?.jobs?.some((job) => job.draftId === id && (job.status !== "completed" || job.nativeBusy));
        if (pending)
          throw new Error("Remove this observation from the outbox before deleting its draft.");
        const outboxKey = metaKey(scope, "observation-outbox"),
          outbox = JSON.parse(localStorage.getItem(outboxKey) || "null");
        if (outbox) {
          attachField(outbox.jobs);
          outbox.jobs = outbox.jobs.filter((job) => job.draftId !== id);
          localStorage.setItem(outboxKey, JSON.stringify(outbox));
        }
        if (receipt) {
          localStorage.setItem(metaKey(scope, "receipts"), JSON.stringify([...new Map(receipts).set(id, receipt)]));
          if (!synced) localStorage.setItem(metaKey(scope, "delete:" + id), JSON.stringify({
            draftId: id, clientUpdatedAt: current.updatedAt, receipt: receipt.handoff, observedAt: receipt.observedAt
          }));
        }
        localStorage.setItem(LEGACY_KEY, JSON.stringify(
          legacyRows().filter((row) => !(row.id === id && legacyOwner(row) === scope))
        ));
      } else {
        const db = await openDb(),
          tx = db.transaction(["drafts", "photos", "meta"], "readwrite"),
          completion = done(tx);
        let failure;
        const req = tx.objectStore("drafts").get(key(scope, id));
        req.onsuccess = () => {
          const outbox = tx.objectStore("meta").get(metaKey(scope, "observation-outbox"));
          outbox.onsuccess = () => {
            try {
              if (
                outbox.result?.value?.jobs?.some(
                  (job) => job.draftId === id && (job.status !== "completed" || job.nativeBusy)
                )
              ) {
                failure = new Error(
                  "Remove this observation from the outbox before deleting its draft."
                );
                tx.abort();
                return;
              }
              const row = req.result;
              if (!row) return;
              if (revision !== undefined && row.revision !== revision) {
                failure = conflict();
                tx.abort();
                return;
              }
              check(row.draft);
              attachField(outbox.result?.value?.jobs);
              // Commit the link, backup cleanup request and removal of all local
              // photo blobs in the same transaction, including on cold-start cleanup.
              if (receipt) tx.objectStore("meta").put({
                key: "receipt:" + row.key, owner: "receipts:" + scope, value: receipt
              });
              if (outbox.result)
                tx.objectStore("meta").put({
                  ...outbox.result,
                  value: {
                    ...outbox.result.value,
                    jobs: outbox.result.value.jobs.filter((job) => job.draftId !== id)
                  }
                });
              if (!synced && (row.draft.editorSavedAt !== null || row.draft.handoff?.inatObservationId))
                tx.objectStore("meta").put({
                  key: `delete:${row.key}`,
                  owner: scope,
                  draftId: id,
                  remoteUpdatedAt: row.draft.serverMirror?.remoteUpdatedAt || null,
                  clientUpdatedAt: row.draft.updatedAt,
                  ...(receipt ? {receipt: receipt.handoff, observedAt: receipt.observedAt} : {}),
                  deletedAt: new Date().toISOString()
                });
              for (const photo of row.draft.photos || [])
                if (photo.blobKey) tx.objectStore("photos").delete(photo.blobKey);
              tx.objectStore("drafts").delete(row.key);
            } catch (error) {
              failure = error;
              tx.abort();
            }
          };
        };
        try {
          await completion;
        } catch (error) {
          throw failure || error;
        }
      }
      if (scope === owner()) {
        cache.delete(id);
        if (receipt) receipts.set(id, receipt);
      }
      window.dispatchEvent(
        new CustomEvent("gwDraftMetaChanged", { detail: { name: "observation-outbox" } })
      );
      notify();
      channel?.postMessage({ owner: scope });
    });
  }
  async function requestPersistence() {
    try {
      state.persistent = (await window.navigator?.storage?.persist?.()) || false;
    } catch {}
    notify();
    return state.persistent;
  }
  async function deletions() {
    await ready();
    if (state.mode === "legacy") return [...receipts.keys()].map(id =>
      JSON.parse(localStorage.getItem(metaKey(owner(), "delete:" + id)) || "null")
    ).filter(Boolean);
    const db = await openDb(),
      tx = db.transaction("meta", "readonly"),
      completion = done(tx);
    const rows = await request(tx.objectStore("meta").index("owner").getAll(owner()));
    await completion;
    return rows.filter((row) => row.key.startsWith("delete:"));
  }
  async function finishDeletion(id) {
    await ready();
    if (state.mode === "legacy") return localStorage.removeItem(metaKey(owner(), "delete:" + id));
    const db = await openDb(),
      tx = db.transaction("meta", "readwrite"),
      completion = done(tx);
    tx.objectStore("meta").delete(`delete:${key(owner(), id)}`);
    await completion;
  }
  const metaKey = (scope, name) => `state:${key(scope, name)}`;
  async function readMeta(name) {
    const scope = owner();
    await ready();
    assertOwner(scope);
    if (state.mode === "legacy")
      return JSON.parse(localStorage.getItem(metaKey(scope, name)) || "null");
    const db = await openDb(),
      tx = db.transaction("meta", "readonly"),
      completion = done(tx);
    const row = await request(tx.objectStore("meta").get(metaKey(scope, name)));
    await completion;
    assertOwner(scope);
    return row?.value || null;
  }
  async function changeMeta(name, update, expectedDraft) {
    const scope = owner();
    await ready();
    assertOwner(scope);
    return enqueue(async () => {
      assertOwner(scope);
      let value;
      if (state.mode === "legacy") {
        if (
          expectedDraft &&
          get(expectedDraft.id)?._storageRevision !== expectedDraft._storageRevision
        )
          throw conflict();
        value = update(JSON.parse(localStorage.getItem(metaKey(scope, name)) || "null"));
        localStorage.setItem(metaKey(scope, name), JSON.stringify(value));
      } else {
        const db = await openDb(),
          tx = db.transaction(["meta", "drafts"], "readwrite"),
          completion = done(tx);
        const meta = tx.objectStore("meta"),
          req = meta.get(metaKey(scope, name));
        let failure;
        req.onsuccess = () => {
          const commit = () => {
            try {
              assertOwner(scope);
              value = update(req.result?.value || null);
              meta.put({ key: metaKey(scope, name), owner: scope, value });
            } catch (error) {
              failure = error;
              tx.abort();
            }
          };
          if (expectedDraft) {
            const check = tx.objectStore("drafts").get(key(scope, expectedDraft.id));
            check.onsuccess = () => {
              if (!check.result || check.result.revision !== expectedDraft._storageRevision) {
                failure = conflict();
                tx.abort();
              } else commit();
            };
          } else commit();
        };
        try {
          await completion;
        } catch (error) {
          throw failure || error;
        }
      }
      assertOwner(scope);
      window.dispatchEvent(new CustomEvent("gwDraftMetaChanged", { detail: { name } }));
      channel?.postMessage({ owner: scope, meta: name });
      return clone(value);
    });
  }
  async function adoptGuestDrafts() {
    const scope = owner();
    await ready();
    if (scope === "device") return 0;
    let drafts;
    if (state.mode === "legacy")
      drafts = legacyRows().filter((row) => legacyOwner(row) === "device");
    else {
      const db = await openDb(),
        tx = db.transaction(["drafts", "photos"], "readonly"),
        completion = done(tx);
      const rows = await request(tx.objectStore("drafts").index("owner").getAll("device"));
      // A fresh transaction is needed after awaiting the first IndexedDB request.
      await completion;
      drafts = [];
      for (const row of rows) {
        const photoTx = db.transaction("photos", "readonly"),
          finished = done(photoTx);
        const blobs = await request(photoTx.objectStore("photos").getAll());
        await finished;
        drafts.push(await decoded(row, new Map(blobs.map((item) => [item.key, item.blob]))));
      }
    }
    let count = 0;
    for (const draft of drafts) {
      assertOwner(scope);
      if (cache.has(draft.id)) continue;
      const originalRevision = draft._storageRevision;
      delete draft._storageOwner;
      delete draft._storageRevision;
      await put(draft);
      // Keep the guest copy if anything prevents the account copy from committing.
      if (state.mode === "legacy")
        localStorage.setItem(
          LEGACY_KEY,
          JSON.stringify(
            legacyRows().filter((row) => !(row.id === draft.id && legacyOwner(row) === "device"))
          )
        );
      else {
        const db = await openDb(),
          tx = db.transaction(["drafts", "photos"], "readwrite"),
          finished = done(tx),
          req = tx.objectStore("drafts").get(key("device", draft.id));
        req.onsuccess = () => {
          const row = req.result;
          if (!row || row.revision !== originalRevision) return;
          for (const photo of row.draft.photos || [])
            if (photo.blobKey) tx.objectStore("photos").delete(photo.blobKey);
          tx.objectStore("drafts").delete(row.key);
        };
        await finished;
      }
      count++;
    }
    await reload(scope);
    notify();
    return count;
  }
  const refresh = () => {
    const scope = owner();
    if (scope !== loadedOwner) {
      ready().catch(() => {});
      return;
    }
    enqueue(() => reload(scope))
      .then(notify)
      .catch((error) => {
        state.error = error.message;
        notify();
      });
  };
  channel?.addEventListener("message", (event) => {
    if (event.data?.owner !== owner()) return;
    if (event.data.meta)
      window.dispatchEvent(
        new CustomEvent("gwDraftMetaChanged", { detail: { name: event.data.meta } })
      );
    else refresh();
  });
  window.addEventListener("gwAccountChanged", () => {
    activeReset();
    ready().catch(() => {});
  });
  function activeReset() {
    loadedOwner = null;
    cache = new Map();
    readyPromise = null;
  }
  window.addEventListener("focus", refresh);
  window.GridWildDraftStorage = {
    stableJson,
    ready,
    list,
    fieldLocations,
    photoLocation,
    uploadedLocations,
    confirmedUpload,
    uploadReceipts: () => loadedOwner === owner() ? [...receipts.values()] : [],
    hasUploadReceipt: id => loadedOwner === owner() && receipts.has(id),
    // Minimal fields for possible field matches. Never copy image data into the worker.
    fieldPhotos: () => loadedOwner !== owner() ? [] : [...cache.values()]
      .filter(d => d.editorSavedAt !== null && d.photos?.some(p => p.dataUrl && !p.serverPreview && !p.localPhotoMissing) &&
        !d.handoff?.inatObservationId && d.handoff?.status !== "uploaded" &&
        d.status !== "uploaded" && !d.serverMirror?.conflict && !receipts.has(d.id))
      .map(d => ({
        id: d.id, date: d.observedAt || d.createdAt, location: { ...d.location },
        suggestedId: { ...d.suggestedId }
      })),
    // Read-only display data. Share immutable image strings, never clone full originals.
    displayRows: () => loadedOwner !== owner() ? [] : [...cache.values()].map(d => ({
      id:d.id, createdAt:d.createdAt, observedAt:d.observedAt, editorSavedAt:d.editorSavedAt, status:d.status,
      localConflict:!!d.serverMirror?.conflict, handoff:{...d.handoff}, location:{...d.location}, primaryPhotoId:d.primaryPhotoId,
      photos:(d.photos || []).map(p => ({id:p.id, dataUrl:p.dataUrl}))
    })),
    get,
    put,
    remove,
    owner,
    adoptGuestDrafts,
    requestPersistence,
    blobDataUrl,
    photoBlob,
    deletions,
    finishDeletion,
    readMeta,
    changeMeta,
    getState: () => ({ ...state, owner: owner() }),
    retry: () => {
      readyPromise = null;
      return ready();
    }
  };
  ready().catch(() => {});
})();
