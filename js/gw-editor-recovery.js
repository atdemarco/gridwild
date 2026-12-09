// Local working copies are separate from saved drafts, backups and upload consent.
(function () {
  const DB = "gridwild-editor-recovery",
    clone = (value) => JSON.parse(JSON.stringify(value));
  const storage = () => window.GridWildDraftStorage;
  const owner = () => storage()?.owner?.() || "device";
  const key = (scope, id) => JSON.stringify([scope, id]);
  let dbPromise,
    loadedOwner,
    summaries = new Map(),
    loading;
  const channel = window.BroadcastChannel ? new window.BroadcastChannel(DB) : null;
  const notify = () => window.dispatchEvent(new CustomEvent("gwEditorRecoveryChanged"));
  const request = (req) =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const done = (tx) =>
    new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = tx.onerror = () =>
        reject(
          tx.error || Error("Recovery could not be stored. The previous recovery copy was kept.")
        );
    });
  function assertOwner(scope) {
    if (scope !== owner())
      throw Error("Account changed. Recovery stays with its original account.");
  }
  function openDb() {
    if (!dbPromise)
      dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB)
          return reject(
            Error("Local recovery storage is unavailable. Save the draft before closing.")
          );
        const req = window.indexedDB.open(DB, 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore("copies", { keyPath: "key" }).createIndex("owner", "owner");
          req.result.createObjectStore("photos", { keyPath: "key" });
        };
        req.onerror = () => {
          dbPromise = null;
          reject(req.error);
        };
        req.onblocked = () => {
          dbPromise = null;
          reject(Error("Close other GridWild tabs and retry recovery storage."));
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
  const digest = async (data) =>
    [...new Uint8Array(await window.crypto.subtle.digest("SHA-256", data))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  const hash = (text) => digest(new window.TextEncoder().encode(text));
  const clean = (value) =>
    JSON.parse(
      JSON.stringify(value, (name, item) =>
        /token|secret|authorization|jwt|signedUrl|downloadUrl|uploadUrl/i.test(name)
          ? undefined
          : item
      )
    );
  const applied = (row) =>
    !!row?.writer &&
    !!row?.draftId &&
    (window.GridWildDraftObservations?.loadDrafts?.() || []).some(
      (draft) =>
        (draft.id === row.draftId || draft.recoveredFromDraftId === row.draftId) &&
        draft._editorRecoveryApplied === row.writer
    );
  async function load() {
    const scope = owner();
    if (loading?.owner === scope) return loading.promise;
    if (loadedOwner !== scope) {
      loadedOwner = scope;
      summaries = new Map();
    }
    const promise = (async () => {
      await window.GridWildDraftObservations?.ready?.();
      assertOwner(scope);
      const db = await openDb(),
        tx = db.transaction("copies", "readonly");
      const [rows] = await Promise.all([
        request(tx.objectStore("copies").index("owner").getAll(scope)),
        done(tx)
      ]);
      assertOwner(scope);
      summaries = new Map(
        rows
          .filter((row) => {
            const draft = window.GridWildDraftObservations?.getDraft?.(row.draftId);
            return draft && !applied(row);
          })
          .map((row) => [
            row.draftId,
            { draftId: row.draftId, at: row.at, version: row.version, writer: row.writer }
          ])
      );
      notify();
    })().finally(() => {
      if (loading?.promise === promise) loading = null;
    });
    loading = { owner: scope, promise };
    return promise;
  }
  async function read(id) {
    const scope = owner(),
      db = await openDb();
    assertOwner(scope);
    const tx = db.transaction(["copies", "photos"], "readonly"),
      finished = done(tx);
    const found = tx.objectStore("copies").get(key(scope, id));
    const result = new Promise((resolve, reject) => {
      found.onerror = () => reject(found.error);
      found.onsuccess = () => {
        try {
          const record = found.result;
          if (!record || applied(record)) {
            resolve(null);
            return;
          }
          if (!Array.isArray(record.snapshot?.working?.photos))
            throw Error("The recovery copy could not be read. Its original data was kept.");
          const blobs = (record.snapshot?.working?.photos || []).map((photo) =>
            request(tx.objectStore("photos").get(photo.recoveryBlobKey))
          );
          Promise.all(blobs).then((photos) => resolve({ record, photos }), reject);
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    });
    const [entry] = await Promise.all([result, finished]);
    assertOwner(scope);
    if (!entry) return null;
    const { record, photos } = entry;
    if (
      record.schema !== 1 ||
      record.owner !== scope ||
      record.draftId !== id ||
      record.snapshot?.working?.id !== id
    )
      throw Error("The recovery copy could not be read. Its original data was kept.");
    const snapshot = clone(record.snapshot);
    snapshot.working.photos = await Promise.all(
      snapshot.working.photos.map(async (photo, index) => {
        const copy = { ...photo },
          blob = photos[index]?.blob;
        if (!blob || (await digest(await blob.arrayBuffer())) !== photo.recoverySha256)
          throw Error(
            "A recovery photo is missing or damaged. The recovery copy and saved draft were kept."
          );
        copy.dataUrl = await storage().blobDataUrl(blob);
        delete copy.recoveryBlobKey;
        delete copy.recoverySha256;
        return copy;
      })
    );
    assertOwner(scope);
    return { ...record, snapshot };
  }
  async function write(id, snapshot, baseHash, writer, expectedVersion, expectedOwner) {
    const scope = expectedOwner;
    assertOwner(scope);
    if (!window.GridWildDraftObservations?.getDraft?.(id))
      throw Error("The draft was removed. Its working recovery has not replaced another draft.");
    const value = clean(snapshot),
      blobs = [];
    value.working.photos = await Promise.all(
      value.working.photos.map(async (photo) => {
        if (!photo.dataUrl)
          throw Error("A photo is not available for recovery. Save or restore its original first.");
        const blob = storage().photoBlob(photo.dataUrl),
          sha = await digest(await blob.arrayBuffer());
        const photoKey = key(scope, `${id}/${sha}`),
          metadata = { ...photo, recoveryBlobKey: photoKey, recoverySha256: sha };
        delete metadata.dataUrl;
        delete metadata.serverPreviewDataUrl;
        if (metadata.preview) {
          metadata.preview = { ...metadata.preview };
          delete metadata.preview.dataUrl;
        }
        blobs.push({ key: photoKey, owner: scope, blob });
        return metadata;
      })
    );
    assertOwner(scope);
    const db = await openDb(),
      tx = db.transaction(["copies", "photos"], "readwrite"),
      finished = done(tx);
    const copies = tx.objectStore("copies"),
      found = copies.get(key(scope, id));
    const record = {
      key: key(scope, id),
      owner: scope,
      draftId: id,
      schema: 1,
      writer,
      version: window.crypto.randomUUID(),
      at: new Date().toISOString(),
      baseHash,
      snapshot: value
    };
    let failure;
    found.onsuccess = () => {
      try {
        assertOwner(scope);
        if (
          (found.result?.version || null) !== (expectedVersion || null) &&
          !applied(found.result || {})
        )
          throw Error(
            "Recovery changed in another tab. Save your draft or keep this tab open; the other recovery was kept."
          );
        const needed = new Set(blobs.map((photo) => photo.key));
        for (const photo of found.result?.snapshot?.working?.photos || [])
          if (!needed.has(photo.recoveryBlobKey))
            tx.objectStore("photos").delete(photo.recoveryBlobKey);
        for (const photo of blobs) {
          const req = tx.objectStore("photos").get(photo.key);
          req.onsuccess = () => {
            try {
              if (!req.result) tx.objectStore("photos").put(photo);
            } catch (error) {
              failure = error;
              tx.abort();
            }
          };
        }
        copies.put(record);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    try {
      await finished;
    } catch (error) {
      throw failure || error;
    }
    assertOwner(scope);
    loadedOwner = scope;
    summaries.set(id, { draftId: id, at: record.at, writer, version: record.version });
    notify();
    channel?.postMessage({ owner: scope });
    return record.version;
  }
  async function clear(id, writer, expectedOwner = owner(), expectedVersion) {
    const scope = expectedOwner;
    assertOwner(scope);
    const db = await openDb(),
      tx = db.transaction(["copies", "photos"], "readwrite"),
      finished = done(tx);
    const copies = tx.objectStore("copies"),
      found = copies.get(key(scope, id));
    let removed = false,
      failure;
    found.onsuccess = () => {
      try {
        assertOwner(scope);
        const row = found.result;
        if (
          !row ||
          (writer ? row.writer !== writer : !!window.GridWildDraftObservations?.getDraft?.(id)) ||
          (expectedVersion && row.version !== expectedVersion)
        )
          return;
        for (const photo of row.snapshot.working.photos)
          tx.objectStore("photos").delete(photo.recoveryBlobKey);
        copies.delete(row.key);
        removed = true;
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    try {
      await finished;
    } catch (error) {
      throw failure || error;
    }
    assertOwner(scope);
    if (removed) summaries.delete(id);
    notify();
    channel?.postMessage({ owner: scope });
    return removed;
  }
  window.GridWildEditorRecovery = {
    load,
    read,
    write,
    clear,
    hash,
    forgetDeleted: (id) => clear(id, null),
    has: (id) => loadedOwner === owner() && summaries.has(id),
    summary: (id) => (loadedOwner === owner() ? summaries.get(id) : null)
  };
  window.addEventListener("gwAccountChanged", () => {
    loadedOwner = null;
    summaries = new Map();
    notify();
    load().catch(() => {});
  });
  window.addEventListener("gwDraftObservationsChanged", () => load().catch(() => {}));
  window.addEventListener("storage", (event) => {
    if (event.key === null || ["gwAccount", "gwPlayerId"].includes(event.key)) {
      loadedOwner = null;
      summaries = new Map();
      notify();
      load().catch(() => {});
    }
  });
  channel?.addEventListener("message", (event) => {
    if (event.data?.owner === owner()) load().catch(() => {});
  });
  load().catch(() => {});
})();
