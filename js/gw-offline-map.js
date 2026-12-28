// Explicit, bounded downloads of GridWild's public vector basemap. No account data.
(function () {
  const DB = "gridwild-offline-map",
    MAX_BYTES = 32 * 1024 * 1024,
    MAX_TILES = 400;
  const state = {
    ready: false,
    downloading: false,
    completed: 0,
    total: 0,
    bytes: 0,
    error: "",
    persistent: false
  };
  let dbPromise,
    readyPromise,
    saved = null,
    keys = new Set(),
    job = null,
    previousMode;
  const channel = window.BroadcastChannel ? new window.BroadcastChannel(DB) : null;
  const request = (req) =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const done = (tx) =>
    new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = tx.onerror = () =>
        reject(tx.error || Error("Map storage failed. The previous area was kept."));
    });
  function open() {
    if (!dbPromise)
      dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(Error("Map storage is unavailable in this browser."));
        const req = window.indexedDB.open(DB, 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore("meta");
          req.result.createObjectStore("tiles");
        };
        req.onsuccess = () => {
          req.result.onversionchange = () => {
            req.result.close();
            dbPromise = null;
          };
          resolve(req.result);
        };
        req.onerror = () => {
          dbPromise = null;
          reject(req.error);
        };
        req.onblocked = () => reject(Error("Close other GridWild tabs and retry map storage."));
      });
    return dbPromise;
  }
  const tileKey = (z, x, y) => `${z}/${x}/${y}`;
  const contains = (outer, inner) =>
    outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];
  const validBounds = (b) =>
    Array.isArray(b) &&
    b.length === 4 &&
    b.every(Number.isFinite) &&
    b[0] >= -180 &&
    b[2] <= 180 &&
    b[1] >= -85 &&
    b[3] <= 85 &&
    b[0] < b[2] &&
    b[1] < b[3];
  function trustedUrl(value) {
    try {
      const url = new URL(value);
      return (
        url.origin === "https://assets.gridwild.com" &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        /^\/osm\/protomaps\/.+\.pmtiles$/.test(url.pathname)
      );
    } catch {
      return false;
    }
  }
  function area(center, points = [center], bufferMeters = 1000) {
    if (
      !points.length ||
      points.some((p) => !p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng))
    )
      throw Error("A reliable map location is needed first.");
    const south = Math.min(...points.map((p) => p.lat)),
      north = Math.max(...points.map((p) => p.lat));
    const west = Math.min(...points.map((p) => p.lng)),
      east = Math.max(...points.map((p) => p.lng));
    const dy = bufferMeters / 111320,
      dx = dy / Math.cos((((south + north) / 2) * Math.PI) / 180);
    const bbox = [west - dx, south - dy, east + dx, north + dy];
    if (!validBounds(bbox) || (east - west + 2 * dx) / dx * bufferMeters > 6000 || (north - south + 2 * dy) / dy * bufferMeters > 6000)
      throw Error("This quest covers a large area. Save around the map center instead.");
    return bbox;
  }
  function questPoints() {
    const quest = window.GridWildQuestLayer?.getActiveQuest?.(),
      target = quest?.__gwNormalizedTarget;
    if (!target || target.mode === "anywhere") return null;
    if (target.mode === "patch_polygon") return target.rings?.flat();
    const fromCell = (cell) => {
      if (Number.isFinite(cell.lat) && Number.isFinite(cell.lng))
        return { lat: cell.lat, lng: cell.lng };
      const x = (Number(cell.ix) + 0.5) * 6.096,
        y = (Number(cell.iy) + 0.5) * 6.096;
      return {
        lng: ((x / 6378137) * 180) / Math.PI,
        lat: ((2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180) / Math.PI
      };
    };
    if (target.mode === "target_set") return target.cells?.map(fromCell);
    const radius = Math.max(0, Number(target.radiusCells) || 0);
    if (Number.isFinite(target.ix) && Number.isFinite(target.iy))
      return [
        fromCell({ ix: target.ix - radius - 0.5, iy: target.iy - radius - 0.5 }),
        fromCell({ ix: target.ix + radius + 0.5, iy: target.iy + radius + 0.5 })
      ];
    return [{ lat: target.lat, lng: target.lng }];
  }
  function plan(bbox, minZoom, maxZoom, maxAllowed = 15) {
    if (
      !validBounds(bbox) ||
      !Number.isInteger(minZoom) ||
      !Number.isInteger(maxZoom) ||
      minZoom < 0 ||
      maxZoom > maxAllowed ||
      minZoom > maxZoom
    )
      throw Error("Unsupported offline map coverage.");
    const tiles = [];
    for (let z = minZoom; z <= maxZoom; z++) {
      const n = 2 ** z;
      const x = (lng) => Math.max(0, Math.min(n - 1, Math.floor(((lng + 180) / 360) * n)));
      const y = (lat) =>
        Math.max(
          0,
          Math.min(
            n - 1,
            Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n)
          )
        );
      for (let tx = x(bbox[0]); tx <= x(bbox[2]); tx++)
        for (let ty = y(bbox[3]); ty <= y(bbox[1]); ty++) {
          tiles.push({ z, x: tx, y: ty, key: tileKey(z, tx, ty) });
          if (tiles.length > MAX_TILES)
            throw Error("This map area is too large to save. Try a smaller area.");
        }
    }
    return tiles;
  }
  function selectSource(manifest, bbox) {
    const candidates = (manifest?.shards || [])
      .map((s) => ({
        ...s,
        bbox:
          s.bbox ||
          (s.bounds?.getWest
            ? [s.bounds.getWest(), s.bounds.getSouth(), s.bounds.getEast(), s.bounds.getNorth()]
            : null)
      }))
      .filter((s) => trustedUrl(s.url) && validBounds(s.bbox) && contains(s.bbox, bbox));
    candidates.sort(
      (a, b) =>
        Number(b.maxzoom) - Number(a.maxzoom) ||
        (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]) -
          (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1])
    );
    if (!candidates.length)
      throw Error(
        "GridWild has no downloadable basemap covering this whole area yet. Your previous saved map was kept."
      );
    return candidates[0];
  }
  const hash = async (data) =>
    [...new Uint8Array(await window.crypto.subtle.digest("SHA-256", data))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  const preferSaved = () =>
    navigator.onLine === false ||
    ["offline", "limited"].includes(window.GridWildConnectivity?.getState?.().status);
  function manifest() {
    if (!state.ready || !saved?.package) return null;
    const p = saved.package;
    return {
      shards: [
        {
          id: "offline-area",
          url: p.url,
          bbox: p.bbox.slice(),
          minzoom: p.minZoom,
          maxzoom: p.maxZoom
        }
      ]
    };
  }
  async function reload() {
    const db = await open(),
      tx = db.transaction(["meta", "tiles"], "readonly"),
      finished = done(tx);
    const [record, storedKeys] = await Promise.all([
      request(tx.objectStore("meta").get("current")),
      request(tx.objectStore("tiles").getAllKeys()),
      finished
    ]);
    saved = record || null;
    keys = new Set(storedKeys);
    const p = saved?.package;
    state.ready =
      !!p &&
      p.schema === 1 &&
      trustedUrl(p.url) &&
      validBounds(p.bbox) &&
      Number.isInteger(p.minZoom) &&
      Number.isInteger(p.maxZoom) &&
      p.minZoom >= 0 &&
      p.maxZoom <= 15 &&
      p.maxZoom >= p.minZoom &&
      Number.isFinite(p.bytes) &&
      p.bytes >= 0 &&
      p.bytes <= MAX_BYTES &&
      Array.isArray(p.tiles) &&
      p.tiles.length > 0 &&
      p.tiles.length <= MAX_TILES &&
      p.tiles.every((k) => keys.has(k));
    state.persistent = (await navigator.storage?.persisted?.().catch(() => false)) || false;
    if (p && !state.ready)
      state.error = "The saved map is incomplete. Connect and save the area again.";
    render();
    return state.ready;
  }
  function ready() {
    if (!readyPromise)
      readyPromise = reload().catch((error) => {
        state.error = error.message;
        render();
        return false;
      });
    return readyPromise;
  }
  async function readTile(url, z, x, y) {
    await ready();
    const selected = saved,
      p = selected?.package,
      key = tileKey(z, x, y);
    if (!p || p.url !== url || !keys.has(key)) return null;
    try {
      const db = await open(),
        tx = db.transaction(["meta", "tiles"], "readonly"),
        finished = done(tx);
      const [record, tile] = await Promise.all([
        request(tx.objectStore("meta").get("current")),
        request(tx.objectStore("tiles").get(key)),
        finished
      ]);
      if (record?.version !== selected.version || saved?.version !== selected.version) {
        await reload();
        return null;
      }
      if (
        !tile ||
        tile.packageId !== selected.version ||
        (tile.data === null
          ? tile.sha256 !== null
          : !tile.data || (await hash(tile.data)) !== tile.sha256)
      )
        throw Error("Saved map data could not be read. Connect and save this area again.");
      return { data: tile.data };
    } catch (error) {
      state.ready = false;
      state.error = error.message;
      render();
      return null;
    }
  }
  async function refreshMaps() {
    if (!window.GridWildOsmBasemap) return;
    await window.GridWildOsmBasemap.selectShard("offline-map-change");
    window.GridWildOsmBasemap.retry("offline-map-change");
  }
  function changed() {
    render();
    channel?.postMessage({ changed: true });
    window.dispatchEvent(new CustomEvent("gwOfflineMapChanged"));
    refreshMaps().catch(() => {});
  }
  async function commit(version, record, rows, signal) {
    const db = await open(),
      tx = db.transaction(["meta", "tiles"], "readwrite"),
      finished = done(tx),
      meta = tx.objectStore("meta");
    const req = meta.get("current");
    let conflict = false,
      writeError;
    const abort = () => {
      try {
        tx.abort();
      } catch {
        /* Already committed. */
      }
    };
    signal?.addEventListener("abort", abort, { once: true });
    req.onsuccess = () => {
      if (signal?.aborted) {
        abort();
        return;
      }
      if ((req.result?.version || null) !== version) {
        conflict = true;
        tx.abort();
        return;
      }
      try {
        tx.objectStore("tiles").clear();
        for (const [key, row] of rows) tx.objectStore("tiles").put(row, key);
        meta.put(record, "current");
      } catch (error) {
        writeError = error;
        abort();
      }
    };
    try {
      await finished;
    } catch (error) {
      if (conflict) {
        const error = Error(
          "The saved map changed in another tab. Retry to choose which area to keep."
        );
        error.mapConflict = true;
        throw error;
      }
      throw writeError || error;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }
  async function prepare(kind = "quest") {
    if (job) return false;
    const controller = new AbortController();
    job = controller;
    state.downloading = true;
    state.completed = 0;
    state.total = 0;
    state.bytes = 0;
    state.error = "";
    render();
    const deadline = window.setTimeout(
      () => controller.abort("The map download timed out. Retry on a stable connection."),
      180000
    );
    try {
      if (navigator.onLine === false) throw Error("Connect before downloading a map area.");
      await ready();
      const base = saved?.version || null;
      const points = kind === "quest" ? questPoints() : [window.map?.getCenter?.()];
      if (!points?.length)
        throw Error("This quest has no fixed target. Save around the map center instead.");
      const bbox = area(points[0], points);
      const source = selectSource(await window.GridWildOsmBasemap.loadManifest(), bbox);
      const archive = await window.GridWildOsmBasemap.downloadArchive(
        source.url,
        controller.signal
      );
      const header = await archive.getHeader();
      if (header.tileType !== 1) throw Error("This source is not a vector basemap.");
      const minZoom = Math.max(0, Number(source.minzoom) || 0, header.minZoom);
      const maxZoom = Math.min(15, Number(source.maxzoom), header.maxZoom);
      const tiles = plan(bbox, minZoom, maxZoom);
      state.total = tiles.length;
      render();
      const version = window.crypto.randomUUID(),
        rows = new Map();
      let next = 0,
        nonempty = 0;
      async function worker() {
        while (next < tiles.length) {
          controller.signal.throwIfAborted();
          const tile = tiles[next++],
            result = await archive.getZxy(tile.z, tile.x, tile.y, controller.signal);
          controller.signal.throwIfAborted();
          const data = result?.data || null;
          if (data?.byteLength) {
            state.bytes += data.byteLength;
            nonempty++;
          }
          if (state.bytes > MAX_BYTES)
            throw Error(
              "This area exceeds the 32 MB map limit. Your previous saved area was kept."
            );
          rows.set(tile.key, { packageId: version, data, sha256: data ? await hash(data) : null });
          state.completed++;
          render();
        }
      }
      const results = await Promise.allSettled(
        [worker(), worker(), worker()].map((work) =>
          work.catch((error) => {
            controller.abort(error);
            throw error;
          })
        )
      );
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      controller.signal.throwIfAborted();
      if (!nonempty)
        throw Error("No map tiles came back for this area. Your previous saved map was kept.");
      const estimate = await navigator.storage?.estimate?.().catch(() => null);
      if (estimate && estimate.quota - estimate.usage < state.bytes + 1024 * 1024)
        throw Error("Not enough device storage for this map. Your previous area was kept.");
      controller.signal.throwIfAborted();
      const record = {
        version,
        package: {
          schema: 1,
          url: source.url,
          bbox,
          minZoom,
          maxZoom,
          header,
          tiles: tiles.map((t) => t.key),
          bytes: state.bytes,
          savedAt: new Date().toISOString()
        }
      };
      await commit(base, record, rows, controller.signal);
      saved = record;
      keys = new Set(record.package.tiles);
      state.ready = true;
      navigator.storage
        ?.persist?.()
        .then((value) => {
          state.persistent = value;
          render();
        })
        .catch(() => {});
      changed();
      return true;
    } catch (error) {
      const aborted = controller.signal.aborted;
      controller.abort();
      if (error.mapConflict) await reload().catch(() => {});
      state.error = aborted
        ? String(
            controller.signal.reason?.message ||
              controller.signal.reason ||
              "Download canceled. Your previous saved map was kept."
          )
        : error.message;
      return false;
    } finally {
      window.clearTimeout(deadline);
      job = null;
      state.downloading = false;
      render();
    }
  }
  async function remove() {
    if (job) return false;
    await ready();
    try {
      await commit(
        saved?.version || null,
        { version: window.crypto.randomUUID(), package: null },
        []
      );
      await reload();
      state.error = "";
      changed();
      return true;
    } catch (error) {
      state.error = error.message;
      render();
      return false;
    }
  }
  const size = (bytes) =>
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  function render() {
    const message = document.getElementById("gwOfflineMapMessage");
    if (!message) return;
    const p = saved?.package,
      center = window.map?.getCenter?.();
    const inArea =
      p && center && contains(p.bbox, [center.lng, center.lat, center.lng, center.lat]);
    message.textContent = state.downloading
      ? `Downloading map: ${state.completed}/${state.total || "…"} tiles · ${size(state.bytes)}`
      : state.ready
        ? `Map ready on this device · ${size(p.bytes)} · saved ${new Date(p.savedAt).toLocaleString()}.${p.maxZoom < 15 ? " Regional detail only here." : ""}${center && !inArea ? " The map center is outside the saved area." : ""}${!state.persistent ? " Browsers may remove saved data when space is low." : ""}`
        : "No offline map ready. Save a small area before heading out.";
    document.getElementById("gwOfflineMapError").textContent = state.error;
    const progress = document.getElementById("gwOfflineMapProgress");
    progress.hidden = !state.downloading;
    progress.max = state.total || 1;
    progress.value = state.completed;
    for (const id of ["gwOfflineMapQuest", "gwOfflineMapCenter"])
      document.getElementById(id).disabled = state.downloading || navigator.onLine === false;
    document.getElementById("gwOfflineMapQuest").disabled ||= !questPoints()?.length;
    document.getElementById("gwOfflineMapCancel").hidden = !state.downloading;
    document.getElementById("gwOfflineMapRemove").hidden = !p;
    document.getElementById("gwOfflineMapRemove").disabled = state.downloading;
    document.getElementById("gwOfflineMapShow").hidden = !p;
  }
  document.getElementById("gwOfflineMapQuest")?.addEventListener("click", () => prepare("quest"));
  document.getElementById("gwOfflineMapCenter")?.addEventListener("click", () => prepare("center"));
  document
    .getElementById("gwOfflineMapCancel")
    ?.addEventListener("click", () =>
      job?.abort("Download canceled. Your previous saved map was kept.")
    );
  document.getElementById("gwOfflineMapRemove")?.addEventListener("click", remove);
  document.getElementById("gwOfflineMapShow")?.addEventListener("click", () => {
    const b = saved?.package?.bbox;
    if (b)
      window.map?.fitBounds([
        [b[1], b[0]],
        [b[3], b[2]]
      ]);
  });
  window.addEventListener("gwQuestContinuityChanged", render);
  window.addEventListener("gwQuestEmbarked", render);
  window.addEventListener("gwConnectionChanged", () => {
    render();
    const mode = preferSaved();
    if (mode !== previousMode) {
      previousMode = mode;
      refreshMaps().catch(() => {});
    }
  });
  window.addEventListener("offline", () => {
    job?.abort("Connection lost. Your previous saved map was kept.");
    refreshMaps().catch(() => {});
    render();
  });
  window.addEventListener("pagehide", () =>
    job?.abort("Download paused when GridWild closed. Retry to finish saving the area.")
  );
  channel?.addEventListener("message", () =>
    reload()
      .then(() => {
        render();
        refreshMaps().catch(() => {});
      })
      .catch(() => {})
  );
  window.GridWildOfflineMap = {
    ready,
    prepare,
    remove,
    readTile,
    readHeader: async (url) => {
      await ready();
      return state.ready && saved?.package?.url === url ? saved.package.header : null;
    },
    manifest,
    preferSaved,
    plan,
    area,
    questPoints,
    selectSource,
    trustedUrl,
    getState: () => ({
      ...state,
      area: saved?.package
        ? {
            bbox: saved.package.bbox.slice(),
            bytes: saved.package.bytes,
            savedAt: saved.package.savedAt,
            maxZoom: saved.package.maxZoom
          }
        : null
    })
  };
  let mapBound = false;
  function bindMap() {
    if (typeof window.map?.on !== "function" || mapBound) return;
    mapBound = true;
    window.map.on("moveend", render);
    render();
  }
  document.addEventListener("DOMContentLoaded", bindMap);
  ready().then(() => {
    bindMap();
    if (preferSaved()) refreshMaps().catch(() => {});
  });
})();
