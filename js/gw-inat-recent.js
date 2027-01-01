// -----------------------------------------------------------------------------
// Recent iNaturalist observation sync for fog/documented cells.
// Pulls only recent public/open observations with positional accuracy <= 20m.
// -----------------------------------------------------------------------------

(function () {
  const STORAGE_KEY = "gw_recent_inat_obs_v2";
  const LEGACY_MIGRATION_MAX_CHARS = 4000000;

  const DAYS_BACK = 7;
  const MAX_ACCURACY_M = 20;
  const PER_PAGE = 100;
  const MAX_RECENT = 10000;
  const CHECKPOINT_PAGES = 5;
  const MAX_PAGES = 50;
  const MORE_OBS_TARGET = 2000;
  const MORE_OBS_MAX_PAGES = 50;
  const BOUNDS_OBS_MAX_PAGES = 120;
  const PHOTO_CACHE_KEEP_COUNT = 120;
  const PHOTO_BACKFILL_BATCH_SIZE = 20;

  let recentObsCache = loadMetadata();
  let visibleCacheLogin = "";
  let storeReadyPromise = initObservationStore();
  const photoBackfillPending = new Map();

  function emptyCache() {
    return { observations: [], refreshed_at: null };
  }

  // The observation store is shared by everyone using this browser. A cached
  // login can identify its contents, but must never select the active explorer.
  function currentCache() {
    const login = window.GridWildINatAuth?.getUsername?.();
    if (login) {
      if (recentObsCache.username !== login) return emptyCache();
      if (
        recentObsCache.player_id &&
        recentObsCache.player_id !== window.GridWildAPI?.getPlayerId?.()
      )
        return emptyCache();
      if (
        recentObsCache.inat_id &&
        (!recentObsCache.player_id ||
          recentObsCache.inat_id !== window.GridWildINatAuth.getUser()?.id)
      )
        return emptyCache();
      return recentObsCache;
    }
    if (
      window.navigator?.onLine === false &&
      recentObsCache.player_id &&
      recentObsCache.player_id === window.GridWildAPI?.getPlayerId?.() &&
      window.GridWildAPI.getSessionToken?.()
    )
      return recentObsCache;
    return emptyCache();
  }

  function publishCache() {
    const cache = currentCache();
    visibleCacheLogin = cache.username || "";
    window.dispatchEvent(new CustomEvent("gwRecentINatUpdated", { detail: cache }));
  }

  function stripObservationsFromMetadata(value) {
    const copy = value && typeof value === "object" ? { ...value } : {};
    delete copy.observations;
    return {
      ...emptyCache(),
      ...copy,
      observations: []
    };
  }

  function loadMetadata() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyCache();

      if (raw.length > LEGACY_MIGRATION_MAX_CHARS) {
        console.warn(
          "GridWild recent observation localStorage cache is large; skipping parse and moving to IndexedDB-only cache."
        );
        localStorage.removeItem(STORAGE_KEY);
        return emptyCache();
      }

      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object"
        ? stripObservationsFromMetadata(parsed)
        : emptyCache();
    } catch {
      return emptyCache();
    }
  }

  function saveMetadata() {
    const meta = stripObservationsFromMetadata(recentObsCache);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(meta));
    } catch (err) {
      if (!isQuotaError(err)) throw err;
      localStorage.removeItem(STORAGE_KEY);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stripObservationsFromMetadata(meta)));
    }
  }

  async function loadLegacyObservationsForMigration() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw || raw.length > LEGACY_MIGRATION_MAX_CHARS) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.observations)
        ? {
            meta: stripObservationsFromMetadata(parsed),
            observations: parsed.observations
          }
        : null;
    } catch {
      return null;
    }
  }

  async function initObservationStore() {
    if (!window.GridWildObservationStore) return recentObsCache;

    const username = recentObsCache.username || window.__gwUser?.username || "";

    try {
      if (recentObsCache.inat_id) {
        if (
          recentObsCache.player_id &&
          recentObsCache.player_id === window.GridWildAPI?.getPlayerId?.()
        ) {
          const owner = [recentObsCache.player_id, recentObsCache.inat_id];
          const stored = await window.GridWildObservationStore.readAtlas(owner);
          recentObsCache = stored
            ? {
                ...stored,
                observations:
                  (await window.GridWildObservationStore.readAtlas(owner, "recent")) || []
              }
            : emptyCache();
        }
        publishCache();
        return recentObsCache;
      }
      const legacy = await loadLegacyObservationsForMigration();
      if (legacy?.observations?.length) {
        const legacyUser = legacy.meta.username || username;
        const compacted = compactObservationPhotos(legacy.observations);
        await window.GridWildObservationStore.replaceForUser(legacyUser, compacted);
        recentObsCache = {
          ...legacy.meta,
          username: legacyUser,
          migrated_to_indexeddb_at: new Date().toISOString()
        };
        saveMetadata();
      }

      const cacheUser = recentObsCache.username || username;
      if (cacheUser && window.GridWildObservationStore.legacyPage)
        await window.GridWildObservationStore.rememberLegacyOwner(
          cacheUser,
          recentObsCache.player_id
        );
      const part = await window.GridWildObservationStore.legacyPage?.();
      const rows = part ? part.rows : await window.GridWildObservationStore.getAll(cacheUser);
      const needsCompaction = rows.some(
        (row) =>
          row?.username ||
          row?.uri ||
          row?.photo_url ||
          row?.photo_square_url ||
          row?.photo_medium_url ||
          row?.u ||
          !("acc" in row) ||
          !("d" in row) ||
          !("t" in row)
      );
      const owned = rows.filter((row) => !row.username || row.username === cacheUser);
      const compactedRows = needsCompaction ? compactObservationPhotos(owned) : owned;

      if (!part && needsCompaction && compactedRows.length) {
        await window.GridWildObservationStore.replaceForUser(cacheUser, compactedRows);
      }

      recentObsCache = {
        ...recentObsCache,
        ...(part && part.count > rows.length
          ? {
              migration: {
                after: rows.at(-1).id,
                done: rows.length,
                total: part.count
              }
            }
          : {}),
        observations: sortObservationsNewestFirst(compactedRows)
      };

      publishCache();

      return recentObsCache;
    } catch (err) {
      console.warn(
        "GridWild IndexedDB observation cache unavailable; using in-memory recent observations.",
        err
      );
      return recentObsCache;
    }
  }

  function isQuotaError(err) {
    return (
      err?.name === "QuotaExceededError" ||
      err?.code === 22 ||
      String(err?.message || "").includes("quota")
    );
  }

  function asSquarePhotoUrl(url) {
    const raw = String(url || "").trim();
    return raw ? raw.replace(/\/(small|medium|large|original)\./, "/square.") : null;
  }

  function getSmallObservationPhotoUrl(obs) {
    return asSquarePhotoUrl(
      obs?.ps ||
        obs?.photo_square_url ||
        obs?.photo_url ||
        obs?.photo_medium_url ||
        obs?.photos?.[0]?.url ||
        ""
    );
  }

  function unpackObservationPayload(obs) {
    if (!obs || typeof obs !== "object") return null;
    if (!("acc" in obs) && !("d" in obs) && !("sci" in obs) && !("icon" in obs)) {
      return obs;
    }

    const id = obs.id;
    const photoSquare = getSmallObservationPhotoUrl(obs);
    return {
      id,
      lat: obs.lat,
      lng: obs.lng,
      accuracy: obs.acc,
      hasPhoto: obs.hp ?? (photoSquare ? true : undefined),
      surveyOrder: obs.ord,
      observed_on: obs.d || null,
      time_observed_at: obs.t || null,
      observed_time_zone: null,
      taxon: obs.com || obs.sci || "Unknown taxon",
      common_name: obs.com || "",
      scientific_name: obs.sci || "",
      genus_name: obs.gen || "",
      taxon_rank: obs.r || "",
      taxon_id: obs.tid || null,
      captive: obs.captive === true,
      iconic_taxon_name: obs.icon || "Unknown",
      uri: id ? `https://www.inaturalist.org/observations/${encodeURIComponent(id)}` : null,
      photo_url: photoSquare,
      photo_square_url: photoSquare,
      photo_medium_url: null,
      quality_grade: obs.q || null,
      created_at: null
    };
  }

  function compactObservationPayload(obs, options = {}) {
    const unpacked = unpackObservationPayload(obs) || {};
    const compact = {
      id: String(unpacked.id || ""),
      lat: Number(unpacked.lat),
      lng: Number(unpacked.lng),
      acc: Number(unpacked.accuracy) || null,
      // Preserve evidence after the thumbnail is evicted. Missing legacy
      // metadata stays unknown until iNaturalist confirms it.
      hp: unpacked.hasPhoto ?? (getSmallObservationPhotoUrl(obs) ? true : undefined),
      ...(unpacked.surveyOrder ? { ord: unpacked.surveyOrder } : {}),
      d:
        String(
          unpacked.observed_on || unpacked.time_observed_at || unpacked.created_at || ""
        ).slice(0, 10) || null,
      t: unpacked.time_observed_at || null,
      sci: unpacked.scientific_name || "",
      com: unpacked.common_name || "",
      gen: unpacked.genus_name || "",
      ...(unpacked.taxon_rank ? { r: unpacked.taxon_rank } : {}),
      ...(unpacked.taxon_id ? { tid: unpacked.taxon_id } : {}),
      ...(unpacked.quality_grade ? { q: unpacked.quality_grade } : {}),
      ...(unpacked.captive ? { captive: true } : {}),
      icon: unpacked.iconic_taxon_name || "Unknown"
    };

    const photoSquare = options.includePhoto === false ? null : getSmallObservationPhotoUrl(obs);
    if (photoSquare) compact.ps = photoSquare;

    return compact;
  }

  function compactObservationPhotos(observations, keepCount = PHOTO_CACHE_KEEP_COUNT) {
    return sortObservationsNewestFirst(observations).map((obs, index) => {
      return compactObservationPayload(obs, {
        includePhoto: index < keepCount
      });
    });
  }

  function hasOlderCachedPhotos(observations) {
    return sortObservationsNewestFirst(observations)
      .slice(PHOTO_CACHE_KEEP_COUNT)
      .some((obs) => obs?.ps || obs?.photo_url || obs?.photo_square_url || obs?.photo_medium_url);
  }

  async function compactExistingPhotoCache() {
    if (recentObsCache.inat_id || recentObsCache.migration) return;
    const observations = getRecentObservations();
    if (!hasOlderCachedPhotos(observations)) return;

    recentObsCache = {
      ...recentObsCache,
      compacted_at: new Date().toISOString(),
      observations: compactObservationPhotos(observations)
    };

    await window.GridWildObservationStore?.replaceForUser(
      recentObsCache.username,
      recentObsCache.observations
    );
    saveMetadata();
  }

  function getObservationCoords(obs) {
    return window.GridWildPyriteCore.coordsForApiObs(obs);
  }

  function isOpenObservation(obs) {
    return window.GridWildPyriteCore.isOpenObservation(obs);
  }

  function isPreciseEnough(obs) {
    return window.GridWildPyriteCore.isPreciseEnough(obs, MAX_ACCURACY_M);
  }

  function getPhotoUrls(obs) {
    const url = obs?.photos?.[0]?.url || "";

    if (!url) {
      return {
        square: null,
        medium: null
      };
    }

    return {
      square: url,
      medium: url.replace(/square\./, "medium.")
    };
  }

  function normalizeObs(obs, options = {}) {
    const includePhotos = options.includePhotos !== false;
    const coords =
      options.displayOnly && !isOpenObservation(obs) ? null : getObservationCoords(obs);
    if (!coords && !options.displayOnly) return null;

    const taxon = obs?.taxon || {};
    const scientificName = taxon.name || "";
    const commonName = taxon.preferred_common_name || "";
    const genusName = window.GridWildPyriteCore.genusFromTaxon(taxon);

    const displayName = commonName || scientificName || "Unknown taxon";

    const photos = includePhotos ? getPhotoUrls(obs) : { square: null, medium: null };

    return {
      id: obs.id,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      accuracy: coords && obs.positional_accuracy != null ? Number(obs.positional_accuracy) : null,
      hasPhoto: Array.isArray(obs.photos) ? obs.photos.length > 0 : undefined,
      surveyOrder:
        window.GridWildSurveyRules?.orders.find((order) =>
          window.GridWildSurveyRules.taxonMatches({ taxon: order }, taxon)
        ) || (taxon.ancestor_ids?.length ? "other" : undefined),
      observed_on: obs.observed_on || obs.time_observed_at || null,
      time_observed_at: obs.time_observed_at || null,
      observed_time_zone: obs.observed_time_zone || null,

      // Display fields
      taxon: displayName,
      common_name: commonName,
      scientific_name: scientificName,

      // Codex lookup field
      genus_name: genusName,
      taxon_rank: taxon.rank || "",
      taxon_id: taxon.id || null,
      captive: obs.captive === true || obs.captive_cultivated === true,

      iconic_taxon_name: taxon.iconic_taxon_name || "Unknown",
      uri: obs.uri || null,

      // Photo fields for Wildlists / gallery cards
      photo_url: photos.square,
      photo_square_url: photos.square,
      photo_medium_url: photos.medium,

      // Extra display / filtering fields
      quality_grade: obs?.quality_grade || null,
      created_at: obs?.created_at || null
    };
  }

  function getRecentObservations() {
    return currentCache().observations.map(unpackObservationPayload).filter(Boolean);
  }

  function getRecentByIds(ids) {
    const wanted = new Set(ids.map(String));
    return currentCache().observations
      .filter((row) => wanted.has(String(row.id)))
      .map(unpackObservationPayload);
  }

  function observationSortTime(obs) {
    const raw =
      obs?.time_observed_at || obs?.t || obs?.observed_on || obs?.created_at || obs?.d || "";
    const t = raw ? new Date(raw).getTime() : 0;
    return Number.isFinite(t) ? t : 0;
  }

  function sortObservationsNewestFirst(observations) {
    // Parse dates once per record, instead of twice per sort comparison.
    return observations
      .map((row) => ({ row, time: observationSortTime(row) }))
      .sort((a, b) => b.time - a.time)
      .map((item) => item.row);
  }

  function normalizeLatLngBounds(bounds) {
    const sw =
      typeof bounds?.getSouthWest === "function"
        ? bounds.getSouthWest()
        : bounds?.sw || bounds?.southWest || bounds;
    const ne =
      typeof bounds?.getNorthEast === "function"
        ? bounds.getNorthEast()
        : bounds?.ne || bounds?.northEast || bounds;

    const swlat = Number(bounds?.swlat ?? bounds?.south ?? sw?.lat);
    const swlng = Number(bounds?.swlng ?? bounds?.west ?? sw?.lng ?? sw?.lon);
    const nelat = Number(bounds?.nelat ?? bounds?.north ?? ne?.lat);
    const nelng = Number(bounds?.nelng ?? bounds?.east ?? ne?.lng ?? ne?.lon);

    if (![swlat, swlng, nelat, nelng].every(Number.isFinite)) return null;

    return {
      swlat: Math.min(swlat, nelat),
      swlng: Math.min(swlng, nelng),
      nelat: Math.max(swlat, nelat),
      nelng: Math.max(swlng, nelng)
    };
  }

  function activeOwner(requested) {
    const auth = window.GridWildINatAuth;
    const username = auth.requireUsername(requested);
    const player = window.GridWildAPI.getPlayerId();
    const token = window.GridWildAPI.getSessionToken();
    const id = auth.getUser()?.id;
    if (!id || !player || !token) throw Error("Sign in to sync your observations.");
    const guard = () => {
      if (
        token !== window.GridWildAPI.getSessionToken() ||
        player !== window.GridWildAPI.getPlayerId() ||
        auth.getUser()?.id !== id ||
        auth.getUsername() !== username
      )
        throw Error("Your account changed. Try syncing again.");
    };
    return { player, id, username, guard, key: [player, id] };
  }

  // Apply deltas against the latest committed state (including another tab's
  // downloads). Save the checkpoint, warm list and affected pages together.
  async function commitChanges(who, rows, removed = [], patch = {}) {
    who.guard();
    rows = rows.filter((row) => window.GridWildPersonalAtlas.eligible(row));
    const result = await window.GridWildObservationStore.updateAtlas(who.key, {
      rows,
      removed,
      guard: who.guard,
      update(previous, stored, count) {
        const meta = {
          ...previous,
          ...patch,
          username: who.username,
          inat_id: who.id,
          player_id: who.player,
          max_accuracy_m: MAX_ACCURACY_M,
          atlas_count: count
        };
        let observations = null;
        if (stored) {
          const byId = new Map(stored.map((row) => [row.id, row]));
          for (const row of rows) byId.set(row.id, row);
          for (const id of removed) byId.delete(String(id));
          observations = sortObservationsNewestFirst([...byId.values()]).slice(0, MAX_RECENT);
          for (let i = PHOTO_CACHE_KEEP_COUNT; i < observations.length; i++)
            delete observations[i].ps;
        }
        return { meta, observations };
      }
    });
    who.guard();
    recentObsCache = {
      ...result.meta,
      observations: result.observations || currentCache().observations
    };
    saveMetadata();
    if (result.observations && !result.meta.migration) {
      applyRecentObservationsToFog();
      publishCache();
    }
    return recentObsCache;
  }

  let activation;
  async function activateAtlas(requested) {
    await storeReadyPromise;
    const who = activeOwner(requested);
    const existing = currentCache();
    if (!existing.migration && existing.inat_id === who.id && existing.player_id === who.player)
      return who;
    if (activation?.player === who.player && activation?.id === who.id) {
      await activation.ready;
      who.guard();
      return who;
    }
    const job = { ...who };
    activation = job;
    job.ready = (async () => {
      const store = window.GridWildObservationStore;
      const saved = await store.readAtlas(who.key);
      if (saved) {
        const observations = await store.readAtlas(who.key, "recent");
        who.guard();
        recentObsCache = { ...saved, username: who.username, observations: observations || [] };
        saveMetadata();
        publishCache();
        applyRecentObservationsToFog();
      } else {
        // Migrate only this verified account's pre-atlas public history.
        const legacy =
          !existing.inat_id &&
          existing.username === who.username &&
          (!existing.player_id || existing.player_id === who.player);
        // A different player may have signed in first after the upgrade.
        const deferred = legacy ? null : await store.legacyFor(who.username, who.player);
        await commitChanges(who, legacy ? existing.observations : [], [], {
          migration: legacy ? existing.migration : deferred
        });
      }
      if (!currentCache().migration) return;
      try {
        while (currentCache().migration) {
          who.guard();
          const { after, done, total } = currentCache().migration;
          atlasProgress(
            `Indexing ${done.toLocaleString()} of ${total.toLocaleString()} saved observations`,
            (100 * done) / total
          );
          const { rows } = await store.legacyPage(after);
          const next = done + rows.length;
          const owned = rows.filter((row) => !row.username || row.username === who.username);
          await commitChanges(
            who,
            owned.map((row) => compactObservationPayload(row)),
            [],
            {
              migration:
                rows.length && next < total ? { after: rows.at(-1).id, done: next, total } : null
            }
          );
        }
      } finally {
        atlasProgress("", 100, "done");
      }
    })();
    try {
      await job.ready;
    } finally {
      if (activation === job) activation = null;
    }
    return who;
  }

  async function fetchObservationBatch(ids, { fresh = false } = {}) {
    const cleaned = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
    if (!cleaned.length) return [];

    const url = new URL("https://api.inaturalist.org/v1/observations");
    url.searchParams.set("id", cleaned.join(","));
    url.searchParams.set("per_page", String(Math.min(200, cleaned.length)));

    const data = await window.GridWildPyriteCore.fetchInatPageJson(
      url,
      {},
      null,
      null,
      (target, opts) => fetch(target, fresh ? { ...opts, credentials: "omit" } : opts)
    );
    return Array.isArray(data?.results) ? data.results : [];
  }

  async function fetchObservationPhotoBatch(ids) {
    const results = await fetchObservationBatch(ids);
    const photoById = new Map();

    for (const obs of results) {
      const id = String(obs?.id || "");
      const thumb = getSmallObservationPhotoUrl(obs);
      if (id && thumb) photoById.set(id, thumb);
    }

    return photoById;
  }

  async function applyObservationPhotoBackfill(photoById, options = {}) {
    if (!(photoById instanceof Map) || !photoById.size) return 0;

    const cache = currentCache();
    const rows = cache.inat_id ? cache.observations : sortObservationsNewestFirst(cache.observations);

    let changed = 0;
    let evidenceChanged = false;
    const merged = rows.map((row) => {
      const id = String(row?.id || "");
      const thumb = photoById.get(id);
      if (!id || !thumb || getSmallObservationPhotoUrl(row)) return row;

      changed++;
      if (row.hp == null) evidenceChanged = true;
      return {
        ...compactObservationPayload(row, { includePhoto: true }),
        ps: thumb
      };
    });

    if (!changed) return 0;

    recentObsCache = {
      ...recentObsCache,
      observations: merged,
      photo_backfilled_at: new Date().toISOString()
    };

    if (!recentObsCache.inat_id && options.persist !== false && window.GridWildObservationStore) {
      const username = recentObsCache.username || window.__gwUser?.username || "";
      await window.GridWildObservationStore.replaceForUser(
        username,
        compactObservationPhotos(merged)
      );
    }

    saveMetadata();

    // Callers refresh the visible slots themselves. Fetching a URL for an
    // already known photo shouldn't rerun surveys, Activity or the map.
    if (evidenceChanged) publishCache();

    return changed;
  }

  async function ensureObservationPhotos(ids, options = {}) {
    await storeReadyPromise;

    const uniqueIds = [
      ...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))
    ];
    if (!uniqueIds.length || window.navigator?.onLine === false)
      return { requested: 0, fetched: 0, updated: 0 };

    const wanted = new Set(uniqueIds);
    const obsById = new Map();
    for (const row of currentCache().observations) {
      if (wanted.has(String(row.id))) obsById.set(String(row.id), row);
    }
    const missingIds = uniqueIds.filter((id) => {
      const obs = obsById.get(id);
      return obs && obs.hp !== false && !getSmallObservationPhotoUrl(obs);
    });

    if (!missingIds.length) {
      return { requested: uniqueIds.length, fetched: 0, updated: 0 };
    }

    const pending = missingIds.map((id) => photoBackfillPending.get(id)).filter(Boolean);
    const toFetch = missingIds.filter((id) => !photoBackfillPending.has(id));

    const fetchTasks = [];
    for (let i = 0; i < toFetch.length; i += PHOTO_BACKFILL_BATCH_SIZE) {
      const batch = toFetch.slice(i, i + PHOTO_BACKFILL_BATCH_SIZE);
      const task = (async () => {
        const photoById = await fetchObservationPhotoBatch(batch);
        return applyObservationPhotoBackfill(photoById, options);
      })().finally(() => {
        for (const id of batch) photoBackfillPending.delete(id);
      });

      for (const id of batch) photoBackfillPending.set(id, task);
      fetchTasks.push(task);
    }

    const settled = await Promise.allSettled([...pending, ...fetchTasks]);
    const updated = settled.reduce((sum, result) => {
      return sum + (result.status === "fulfilled" ? Number(result.value) || 0 : 0);
    }, 0);

    const failed = settled.find((result) => result.status === "rejected");
    if (failed && options.throwOnError) throw failed.reason;

    return {
      requested: uniqueIds.length,
      fetched: toFetch.length,
      updated
    };
  }

  function applyRecentObservationsToFog() {
    if (!window.GridWildFog || typeof window.getCellKeyForLatLng !== "function") {
      return;
    }

    const applyFogMarks = () => {
      window.GridWildFog.clearRecentINatObserved();

      for (const obs of getRecentObservations()) {
        const key = window.getCellKeyForLatLng(obs.lat, obs.lng);
        window.GridWildFog.markRecentINatObserved(key, {
          timestamp: obs.observed_on ? new Date(obs.observed_on).getTime() : Date.now(),
          obsCountIncrement: 1
        });
      }
    };

    if (typeof window.GridWildFog.batchUpdates === "function") {
      window.GridWildFog.batchUpdates(applyFogMarks);
    } else {
      applyFogMarks();
    }

    if (typeof window.updateGrid === "function") {
      window.updateGrid();
    }

    if (window.GridWildFogCanvas) {
      window.GridWildFogCanvas.scheduleRender();
    }
  }

  function emitProgress(detail) {
    window.dispatchEvent(new CustomEvent("gwRecentINatProgress", { detail }));
  }

  function atlasProgress(message, pct, status = "fetching") {
    const detail = { context: "atlas", message, pct, status };
    emitProgress(detail);
    return detail;
  }

  const pendingRefresh = new Map();
  async function refreshRecentObservations(username, { automatic = false } = {}) {
    const who = await activateAtlas(username);
    const key = JSON.stringify(who.key);
    if (pendingRefresh.has(key)) return pendingRefresh.get(key);
    const run = async () => {
      const previous = await window.GridWildObservationStore.readAtlas(who.key);
      who.guard();
      if (automatic && Date.now() - Date.parse(previous?.refreshed_at) < 3600000) {
        if (previous.refreshed_at !== currentCache().refreshed_at) {
          const observations = await window.GridWildObservationStore.readAtlas(who.key, "recent");
          who.guard();
          recentObsCache = { ...previous, observations: observations || [] };
          publishCache();
          applyRecentObservationsToFog();
        }
        return previous;
      }
      return syncChanges(who, previous);
    };
    const locks = window.navigator?.locks;
    const task = locks ? locks.request("gw-inat-sync-" + key, run) : run();
    pendingRefresh.set(key, task);
    try {
      return await task;
    } finally {
      pendingRefresh.delete(key);
      atlasProgress("", 100, "done");
    }
  }

  async function syncChanges(who, previous) {
    const core = window.GridWildPyriteCore;
    const started = previous?.continuation?.started || Date.now();
    // A small overlap handles delayed indexing. Advance only after a complete
    // successful run, using its START so edits made during paging are seen.
    const since =
      previous?.continuation?.since ||
      new Date(
        previous?.synced_at
          ? Date.parse(previous.synced_at) - 300000
          : started - DAYS_BACK * 86400000
      ).toISOString();
    let after = previous?.continuation?.after || 0;
    const guard = () => {
      who.guard();
      if (window.navigator?.onLine === false)
        throw Error("Sync paused until GridWild is open and online.");
    };
    const url = new URL("https://api.inaturalist.org/v1/observations");
    // Include changed observations even if their location is no longer open
    // so they can be removed. Never use owner-only coordinates.
    url.search = new URLSearchParams({
      user_id: String(who.id),
      updated_since: since,
      order_by: "id",
      order: "asc",
      per_page: String(core.perPage)
    });
    const rows = [],
      removed = new Set();
    let fetched = previous?.continuation?.fetched || 0,
      complete = false,
      expected;
    let progress = atlasProgress("Checking iNaturalist for changes…", 3);
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (after) url.searchParams.set("id_above", String(after));
      const data = await core.fetchInatPageJson(url, { ...progress, page }, emitProgress, guard);
      guard();
      if (!Array.isArray(data?.results)) throw Error("Could not read iNaturalist updates.");
      const before = after;
      for (const obs of data.results) {
        const id = Number(obs?.id);
        if (!Number.isSafeInteger(id) || id <= before || Number(obs.user?.id) !== Number(who.id))
          throw Error("Unexpected iNaturalist results. Try syncing again.");
        after = Math.max(id, after);
        if (isOpenObservation(obs) && isPreciseEnough(obs) && getObservationCoords(obs)) {
          rows.push(compactObservationPayload(normalizeObs(obs)));
        } else removed.add(String(id));
      }
      expected ??= fetched + (Number(data.total_results) || data.results.length);
      fetched += data.results.length;
      progress = atlasProgress(
        `Checked ${fetched.toLocaleString()} of ${Math.max(fetched, expected).toLocaleString()} updates`,
        Math.min(85, 5 + (80 * fetched) / Math.max(1, expected))
      );
      if (
        data.results.length < core.perPage ||
        Number(data.total_results) === data.results.length
      ) {
        complete = true;
        break;
      }
      if (page % CHECKPOINT_PAGES === 0 && page < MAX_PAGES) {
        await commitChanges(who, rows, removed, {
          continuation: { after, started, since, fetched }
        });
        rows.length = 0;
        removed.clear();
      }
    }

    let deletionLimit = false;
    if (currentCache().atlas_count && window.GridWildINatAuth.apiFetch) {
      guard();
      const deleted = new URL("https://api.inaturalist.org/v1/observations/deleted");
      deleted.searchParams.set("since", since);
      const body = await core.fetchInatPageJson(
        deleted,
        atlasProgress("Checking for removed observations…", 90),
        emitProgress,
        guard,
        window.GridWildINatAuth.apiFetch
      );
      const ids = Array.isArray(body) ? body : body?.results;
      if (!Array.isArray(ids)) throw Error("Could not read deleted observations.");
      deletionLimit = ids.length >= 500;
      for (const id of ids) {
        if (!/^[1-9]\d*$/.test(String(id))) throw Error("Unexpected deleted observation ID.");
        removed.add(String(id));
      }
    }
    guard();
    atlasProgress("Saving to your atlas…", 96);
    return commitChanges(who, rows, removed, {
      ...(complete ? { synced_at: new Date(started).toISOString() } : {}),
      refreshed_at: new Date().toISOString(),
      continuation: complete ? null : { after, started, since, fetched },
      deletionLimit,
      days_back: DAYS_BACK
    });
  }

  async function getMoreObservations(username) {
    const who = await activateAtlas(username);
    const core = window.GridWildPyriteCore;
    const previous = currentCache();
    const existingIds = new Set(previous.observations.map((row) => row.id));
    const url = new URL("https://api.inaturalist.org/v1/observations");
    url.search = new URLSearchParams({
      user_id: String(who.id),
      order_by: "id",
      order: "desc",
      geo: "true",
      per_page: String(core.perPage),
      geoprivacy: "open",
      taxon_geoprivacy: "open"
    });
    // Page by ID: an edit to an old sighting must never move the history
    // cursor, and a busy day's observations may span a batch boundary.
    let before = previous.history_before || null;
    let fetched = 0,
      rejected = 0,
      duplicates = 0,
      complete = false,
      accepted = 0;
    const rows = [];
    let progress = atlasProgress("Looking for older observations…", 3);
    try {
      for (let page = 1; page <= MORE_OBS_MAX_PAGES; page++) {
        if (before) url.searchParams.set("id_below", String(before));
        const data = await core.fetchInatPageJson(
          url,
          { ...progress, page },
          emitProgress,
          who.guard
        );
        who.guard();
        if (!Array.isArray(data?.results)) throw Error("Could not read older observations.");
        for (const obs of data.results) {
          const id = Number(obs.id);
          if (
            !Number.isSafeInteger(id) ||
            id <= 0 ||
            (before && id >= before) ||
            Number(obs.user?.id) !== Number(who.id)
          )
            throw Error("Unexpected iNaturalist results.");
          before = id;
          fetched++;
          if (existingIds.has(String(id))) {
            duplicates++;
            continue;
          }
          if (!isOpenObservation(obs) || !isPreciseEnough(obs) || !getObservationCoords(obs)) {
            rejected++;
            continue;
          }
          rows.push(compactObservationPayload(normalizeObs(obs, { includePhotos: false })));
          if (++accepted >= MORE_OBS_TARGET) break;
        }
        progress = atlasProgress(
          `${fetched.toLocaleString()} checked · ${accepted.toLocaleString()} qualifying`,
          3 + (90 * accepted) / MORE_OBS_TARGET
        );
        if (accepted >= MORE_OBS_TARGET) break;
        if (
          data.results.length < core.perPage ||
          Number(data.total_results) === data.results.length
        ) {
          complete = true;
          break;
        }
        if (page % CHECKPOINT_PAGES === 0) {
          await commitChanges(who, rows, [], { history_before: before });
          rows.length = 0;
        }
      }
      atlasProgress("Saving older observations…", 96);
      const cache = await commitChanges(who, rows, [], {
        expanded_at: new Date().toISOString(),
        history_before: before,
        history_complete: complete
      });
      return {
        cache,
        added: Math.max(0, cache.atlas_count - previous.atlas_count),
        retained: cache.atlas_count,
        fetched,
        rejected,
        duplicates,
        complete
      };
    } finally {
      atlasProgress("", 100, "done");
    }
  }

  async function downloadObservationsInBounds(bounds, options = {}) {
    await storeReadyPromise;

    const box = normalizeLatLngBounds(bounds);
    if (!box) {
      throw new Error("Selection bounds are not available.");
    }

    const who = await activateAtlas(options.username);
    const username = who.username;

    // A survey check pages through the same area search. Only open records
    // may enter the shared recent cache. Owner-only coordinates stay in memory.
    const survey = options.survey;
    const checked = new Map();
    const guard = () => {
      who.guard();
      if (survey && !survey.current()) throw Error("Survey check cancelled.");
    };
    guard();
    const existing = getRecentObservations();
    const existingIds = new Set(existing.map((obs) => String(obs?.id || "")).filter(Boolean));
    const additions = [];
    let fetched = 0;
    let rejected = 0;
    let duplicates = 0;
    let totalResults = null;

    const baseUrl = new URL("https://api.inaturalist.org/v1/observations");
    baseUrl.searchParams.set("user_login", username);
    baseUrl.searchParams.set("order_by", "observed_on");
    baseUrl.searchParams.set("order", "desc");
    baseUrl.searchParams.set("geo", "true");
    baseUrl.searchParams.set("per_page", String(PER_PAGE));
    baseUrl.searchParams.set("swlat", String(box.swlat));
    baseUrl.searchParams.set("swlng", String(box.swlng));
    baseUrl.searchParams.set("nelat", String(box.nelat));
    baseUrl.searchParams.set("nelng", String(box.nelng));
    if (survey) {
      baseUrl.searchParams.set("user_id", String(survey.user.id));
      baseUrl.searchParams.delete("user_login");
      if (survey.rules.startDate) {
        baseUrl.searchParams.set("d1", survey.rules.startDate);
        baseUrl.searchParams.set("d2", survey.rules.endDate);
      }
    } else {
      baseUrl.searchParams.set("geoprivacy", "open");
      baseUrl.searchParams.set("taxon_geoprivacy", "open");
    }

    emitProgress({
      status: "starting_bounds",
      context: survey ? "survey" : "selection",
      username,
      page: 0,
      fetched,
      accepted: 0,
      rejected,
      duplicates,
      totalResults,
      pct: 0
    });

    for (let page = 1; page <= BOUNDS_OBS_MAX_PAGES; page++) {
      const url = new URL(baseUrl.toString());
      url.searchParams.set("page", String(page));

      emitProgress({
        status: "fetching_bounds",
        context: survey ? "survey" : "selection",
        username,
        page,
        fetched,
        accepted: additions.length,
        rejected,
        duplicates,
        totalResults,
        pct: totalResults ? Math.min(98, (fetched / totalResults) * 100) : null
      });

      guard();
      const data = await window.GridWildPyriteCore.fetchInatPageJson(
        url,
        { page, context: survey ? "survey" : "selection" },
        emitProgress,
        guard,
        survey
          ? (target, options) =>
              window.GridWildINatAuth.apiFetch(target, {
                ...options,
                signal: survey.signal || options.signal
              })
          : fetch
      );
      const results = Array.isArray(data?.results) ? data.results : [];

      guard();
      if (survey && !Array.isArray(data.results))
        throw Error("Could not read iNaturalist history.");
      if (totalResults == null && Number.isFinite(Number(data?.total_results))) {
        totalResults = Number(data.total_results);
      }

      fetched += results.length;

      for (const obs of results) {
        const id = String(obs?.id || "");
        if (Number(obs?.user?.id) !== Number(who.id)) continue;

        if (survey) {
          const own = window.GridWildQuestObservations.normalize(obs, {
            inatId: Number(survey.user.id)
          });
          if (!own || checked.has(id)) continue;
          // Never treat a randomized public location as the actual square.
          if (!isOpenObservation(obs) && !obs.private_geojson?.coordinates)
            own.lat = own.lng = null;
          checked.set(id, own);
        }
        if (!id || (!survey && existingIds.has(id))) {
          duplicates++;
          continue;
        }

        const coords = getObservationCoords(obs);
        if (
          !coords ||
          coords.lat < box.swlat ||
          coords.lat > box.nelat ||
          coords.lng < box.swlng ||
          coords.lng > box.nelng
        ) {
          rejected++;
          continue;
        }

        const normalized = normalizeObs(obs);
        if (!normalized || !isOpenObservation(obs) || !isPreciseEnough(obs)) {
          rejected++;
          continue;
        }

        existingIds.add(id);
        additions.push(normalized);
      }

      emitProgress({
        status: "page_done_bounds",
        context: survey ? "survey" : "selection",
        username,
        page,
        fetched,
        accepted: additions.length,
        rejected,
        duplicates,
        totalResults,
        pct: totalResults ? Math.min(98, (fetched / totalResults) * 100) : null
      });

      survey?.progress(fetched, totalResults);
      if (results.length < PER_PAGE) break;
      if (totalResults != null && fetched >= totalResults) break;
    }

    guard();
    const rows = additions.map((obs) => compactObservationPayload(obs));
    const kept = new Set(rows.map((row) => row.id));
    await commitChanges(
      { ...who, guard },
      rows,
      [...checked.keys()].filter((id) => !kept.has(id)),
      {
        selection_downloaded_at: new Date().toISOString()
      }
    );
    guard();

    emitProgress({
      status: "done",
      context: survey ? "survey" : "selection",
      username,
      fetched,
      accepted: additions.length,
      rejected,
      duplicates,
      totalResults,
      pct: 100
    });

    return {
      cache: recentObsCache,
      ...(survey ? { checked, partial: totalResults != null && fetched < totalResults } : {}),
      added: additions.length,
      retained: getRecentObservations().length,
      fetched,
      rejected,
      duplicates
    };
  }

  window.GridWildRecentINat = {
    activateAtlas,
    refreshRecentObservations,
    getMoreObservations,
    downloadObservationsInBounds,
    getRecentObservations,
    getRecentByIds,
    expandCompact: unpackObservationPayload,
    ensureObservationPhotos,
    fetchObservationPhotoBatch,
    fetchObservationBatch,
    isOpenObservation,
    // Displaying a confirmed upload must not relax the precision or privacy
    // criteria for fog, survey progress or map coverage.
    forDisplay: (raw) => normalizeObs(raw, { displayOnly: true }),
    applyRecentObservationsToFog,
    ready: () => storeReadyPromise.then(currentCache),
    getCache: currentCache
  };

  window.addEventListener("gwINatAuthChanged", async () => {
    await storeReadyPromise;
    if (window.GridWildObservationStore?.readAtlas && window.GridWildINatAuth.getUser?.()) {
      try {
        await activateAtlas();
      } catch (error) {
        console.warn("Could not open the personal atlas.", error);
      }
    }
    if (!recentObsCache.username && !visibleCacheLogin) return;
    const playerId = window.GridWildAPI?.getPlayerId?.();
    if (
      !recentObsCache.inat_id &&
      recentObsCache.username === window.GridWildINatAuth.getUsername() &&
      playerId &&
      !recentObsCache.player_id
    ) {
      recentObsCache.player_id = playerId;
      saveMetadata();
    }
    if ((currentCache().username || "") === visibleCacheLogin) return;
    publishCache();
    applyRecentObservationsToFog();
  });

  window.addEventListener("gwINatDisconnected", () => {
    if (
      recentObsCache.player_id &&
      recentObsCache.player_id === window.GridWildAPI?.getPlayerId?.()
    ) {
      delete recentObsCache.player_id;
      saveMetadata();
    }
  });

  document.addEventListener("DOMContentLoaded", async () => {
    try {
      await storeReadyPromise;
      await compactExistingPhotoCache();
    } catch (err) {
      console.warn("Could not compact cached observation photos:", err);
    }

    setTimeout(applyRecentObservationsToFog, 250);
  });
})();
