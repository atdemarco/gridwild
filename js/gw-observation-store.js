// IndexedDB-backed cache for compact iNaturalist observation records.
(function (scope) {
  const DB_NAME = "gridwild-observations";
  const DB_VERSION = 4;
  const OBS_STORE = "observations";
  const ATLAS = "atlas";

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in scope)) {
        reject(new Error("IndexedDB is not available."));
        return;
      }

      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ATLAS)) db.createObjectStore(ATLAS);
        if (!db.objectStoreNames.contains(OBS_STORE)) {
          const store = db.createObjectStore(OBS_STORE, { keyPath: "id" });
          store.createIndex("username", "username", { unique: false });
          store.createIndex("observed_on", "observed_on", { unique: false });
        } else {
          const store = req.transaction.objectStore(OBS_STORE);
          if (!store.indexNames.contains("username")) {
            store.createIndex("username", "username", { unique: false });
          }
          if (!store.indexNames.contains("observed_on")) {
            store.createIndex("observed_on", "observed_on", { unique: false });
          }
        }
      };

      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close();
          dbPromise = null;
        };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error || new Error("Could not open observation cache."));
      req.onblocked = () =>
        reject(new Error("Observation cache upgrade is blocked by another tab."));
    });

    return dbPromise;
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Observation cache transaction failed."));
      tx.onabort = () => reject(tx.error || new Error("Observation cache transaction aborted."));
    });
  }

  async function putMany(observations, options = {}) {
    if (!Array.isArray(observations) || !observations.length) return 0;

    const db = await openDb();
    const tx = db.transaction(OBS_STORE, "readwrite");
    const store = tx.objectStore(OBS_STORE);

    let count = 0;
    for (const obs of observations) {
      if (!obs?.id) continue;
      store.put({
        ...obs,
        id: String(obs.id)
      });
      count++;
    }

    await txDone(tx);
    return count;
  }

  async function replaceForUser(username, observations) {
    const db = await openDb();
    const tx = db.transaction(OBS_STORE, "readwrite");
    const store = tx.objectStore(OBS_STORE);
    store.clear();
    for (const row of observations || []) store.put(row);
    await txDone(tx);
    return observations?.length || 0;
  }

  function read(store, key) {
    return new Promise((resolve, reject) => {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  // Read the previous, single-account store in bounded batches. Leave it
  // intact for recovery if conversion is interrupted.
  async function legacyPage(after) {
    const db = await openDb();
    const store = db.transaction(OBS_STORE).objectStore(OBS_STORE);
    const rows = store.getAll(
      after == null ? undefined : IDBKeyRange.lowerBound(after, true),
      5000
    );
    const count = store.count();
    await txDone(store.transaction);
    return { rows: rows.result, count: count.result };
  }

  async function rememberLegacyOwner(username, player) {
    const db = await openDb();
    const tx = db.transaction(ATLAS, "readwrite");
    const store = tx.objectStore(ATLAS);
    if (!(await read(store, "legacyOwner"))) store.put({ username, player }, "legacyOwner");
    await txDone(tx);
  }

  async function legacyFor(username, player) {
    const db = await openDb();
    const owner = await read(db.transaction(ATLAS).objectStore(ATLAS), "legacyOwner");
    if (owner?.username !== username || (owner.player && owner.player !== player)) return null;
    const { count } = await legacyPage();
    return count ? { after: null, done: 0, total: count } : null;
  }

  // Each player + iNat pair has its own summary, recent list and binary pages.
  async function readAtlas(owner, part = "summary") {
    const db = await openDb();
    return read(db.transaction(ATLAS).objectStore(ATLAS), [...owner, part]);
  }

  // Read a consistent snapshot one page at a time. Only numeric keys in
  // this owner's range are observation pages. Returning false cancels it.
  async function visitAtlasPages(owner, start, visit) {
    const db = await openDb();
    const store = db.transaction(ATLAS).objectStore(ATLAS);
    const summary = await read(store, [...owner, "summary"]);
    if (start(summary) === false) return;
    const range = IDBKeyRange.bound([...owner, 0], [...owner, Number.MAX_SAFE_INTEGER]);
    await new Promise((resolve, reject) => {
      const req = store.openCursor(range);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        try {
          const cursor = req.result;
          if (!cursor || visit(cursor.value) === false) return resolve();
          cursor.continue();
        } catch (err) {
          reject(err);
        }
      };
    });
  }

  async function updateAtlas(owner, { rows, removed, update, guard }) {
    const atlas = scope.GridWildPersonalAtlas;
    const pages = atlas.groupChanges(rows, removed);
    const db = await openDb();
    const tx = db.transaction(ATLAS, "readwrite");
    const store = tx.objectStore(ATLAS);
    const done = txDone(tx);
    try {
      const summaryKey = [...owner, "summary"];
      const recentKey = [...owner, "recent"];
      const previous = await read(store, summaryKey);
      const recent = pages.size || !previous ? (await read(store, recentKey)) || [] : null;
      let count = previous?.atlas_count || 0;
      for (const [number, changes] of pages) {
        const key = [...owner, number];
        const before = await read(store, key);
        const next = atlas.mergePage(before, changes);
        count += atlas.size(next) - atlas.size(before);
        if (atlas.size(next)) store.put(next, key);
        else if (before) store.delete(key);
      }
      guard();
      const { meta, observations } = update(previous, recent, count);
      // Edits can change the map even when the total and newest IDs stay the same.
      meta.atlas_revision = (previous?.atlas_revision || 0) + (pages.size ? 1 : 0);
      if (observations) store.put(observations, recentKey);
      store.put(meta, summaryKey);
      await done;
      return { meta, observations };
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already aborted */
      }
      await done.catch(() => {});
      throw error;
    }
  }

  function getAllFromSource(source, query = null) {
    return new Promise((resolve, reject) => {
      const req = query ? source.getAll(query) : source.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error || new Error("Could not read cached observations."));
    });
  }

  async function getAll(username = "") {
    const db = await openDb();
    const tx = db.transaction(OBS_STORE, "readonly");
    const store = tx.objectStore(OBS_STORE);
    const key = String(username || "");
    let rows = [];

    if (key) {
      if (store.indexNames.contains("username")) {
        rows = rows.concat(await getAllFromSource(store.index("username"), IDBKeyRange.only(key)));
      }
      if (!rows.length) {
        rows = await getAllFromSource(store);
      }
    } else {
      rows = await getAllFromSource(store);
    }

    await txDone(tx);
    const seen = new Set();
    return rows.filter((row) => {
      const id = String(row?.id || "");
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  async function clear(username = "") {
    const db = await openDb();
    const tx = db.transaction(OBS_STORE, "readwrite");
    const store = tx.objectStore(OBS_STORE);

    if (!username) {
      store.clear();
      await txDone(tx);
      return;
    }

    async function clearByIndex(indexName) {
      if (!store.indexNames.contains(indexName)) return;

      await new Promise((resolve, reject) => {
        const req = store.index(indexName).openCursor(IDBKeyRange.only(String(username)));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve();
            return;
          }
          cursor.delete();
          cursor.continue();
        };
        req.onerror = () => reject(req.error || new Error("Could not clear cached observations."));
      });
    }

    await clearByIndex("username");

    await txDone(tx);
  }

  scope.GridWildObservationStore = {
    legacyPage,
    legacyFor,
    rememberLegacyOwner,
    readAtlas,
    visitAtlasPages,
    updateAtlas,
    putMany,
    replaceForUser,
    getAll,
    clear
  };
})(typeof window === "undefined" ? globalThis : window);
