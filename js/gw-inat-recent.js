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
  const PAGE_DELAY_MS = 900;
  const MAX_PAGES = 30;
  const MORE_OBS_TARGET = 2000;
  const MORE_OBS_MAX_PAGES = 120;
  const BOUNDS_OBS_MAX_PAGES = 120;
  const PHOTO_CACHE_KEEP_COUNT = 120;
  const PHOTO_BACKFILL_BATCH_SIZE = 20;

  let recentObsCache = loadMetadata();
  let visibleCacheLogin = "";
  let storeReadyPromise = initObservationStore();
  const photoBackfillPending = new Map();

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isoDateDaysAgo(daysBack) {
    const d = new Date();
    d.setDate(d.getDate() - daysBack);
    return d.toISOString().slice(0, 10);
  }

  function emptyCache() {
    return { observations: [], refreshed_at: null };
  }

  // The observation store is shared by everyone using this browser. A cached
  // login can identify its contents, but must never select the active explorer.
  function currentCache() {
    const login = window.GridWildINatAuth?.getUsername?.();
    if (login) return recentObsCache.username === login ? recentObsCache : emptyCache();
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
      const rows = await window.GridWildObservationStore.getAll(cacheUser);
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
      const compactedRows = needsCompaction ? compactObservationPhotos(rows) : rows;

      if (needsCompaction && compactedRows.length) {
        await window.GridWildObservationStore.replaceForUser(cacheUser, compactedRows);
      }

      recentObsCache = {
        ...recentObsCache,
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

  async function persistObservations(observations, options = {}) {
    const username = options.username || recentObsCache.username || window.__gwUser?.username || "";
    const compacted = compactObservationPhotos(observations);
    const cache = recentObsCache;
    if (username && window.GridWildINatAuth?.getUsername?.() === username)
      cache.player_id = window.GridWildAPI.getPlayerId();

    if (window.GridWildObservationStore) {
      if (options.replace) {
        await window.GridWildObservationStore.replaceForUser(username, compacted);
      } else {
        await window.GridWildObservationStore.putMany(compacted, { username });
      }
    }

    if (cache !== recentObsCache) return;
    cache.observations = sortObservationsNewestFirst(compacted);
    saveMetadata();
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
      iconic_taxon_name: obs.icon || "Unknown",
      uri: id ? `https://www.inaturalist.org/observations/${encodeURIComponent(id)}` : null,
      photo_url: photoSquare,
      photo_square_url: photoSquare,
      photo_medium_url: null,
      quality_grade: null,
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
      ...(unpacked.surveyOrder ? {ord: unpacked.surveyOrder} : {}),
      d:
        String(
          unpacked.observed_on || unpacked.time_observed_at || unpacked.created_at || ""
        ).slice(0, 10) || null,
      t: unpacked.time_observed_at || null,
      sci: unpacked.scientific_name || "",
      com: unpacked.common_name || "",
      gen: unpacked.genus_name || "",
      ...(unpacked.taxon_rank ? { r: unpacked.taxon_rank } : {}),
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
    const observations = getRecentObservations();
    if (!hasOlderCachedPhotos(observations)) return;

    recentObsCache = {
      ...recentObsCache,
      compacted_at: new Date().toISOString(),
      observations: compactObservationPhotos(observations)
    };

    await persistObservations(recentObsCache.observations, {
      username: recentObsCache.username || window.__gwUser?.username || "",
      replace: true
    });
  }

  function getObservationCoords(obs) {
    const coords = obs?.geojson?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;

    const lng = Number(coords[0]);
    const lat = Number(coords[1]);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    return { lat, lng };
  }

  function isOpenObservation(obs) {
    const geoprivacy = obs?.geoprivacy || "open";
    const taxonGeoprivacy = obs?.taxon_geoprivacy || "open";

    if (obs?.obscured === true) return false;
    if (geoprivacy !== "open") return false;
    if (taxonGeoprivacy !== "open") return false;

    return true;
  }

  function isPreciseEnough(obs) {
    const acc = Number(obs?.positional_accuracy);
    return Number.isFinite(acc) && acc > 0 && acc <= MAX_ACCURACY_M;
  }

  function getGenusNameFromTaxon(taxon) {
    const sci = String(taxon?.name || "").trim();

    // iNat scientific names are usually:
    // Genus
    // Genus species
    // Genus species subspecies
    const m = sci.match(/^([A-Z][a-zA-Z-]+)(?:\s|$)/);
    return m ? m[1] : "";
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
    const coords = options.displayOnly && !isOpenObservation(obs) ? null : getObservationCoords(obs);
    if (!coords && !options.displayOnly) return null;

    const taxon = obs?.taxon || {};
    const scientificName = taxon.name || "";
    const commonName = taxon.preferred_common_name || "";
    const genusName = getGenusNameFromTaxon(taxon);

    const displayName = commonName || scientificName || "Unknown taxon";

    const photos = includePhotos ? getPhotoUrls(obs) : { square: null, medium: null };

    return {
      id: obs.id,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      accuracy: coords && obs.positional_accuracy != null ? Number(obs.positional_accuracy) : null,
      hasPhoto: Array.isArray(obs.photos) ? obs.photos.length > 0 : undefined,
      surveyOrder: window.GridWildSurveyRules?.orders.find(order =>
        window.GridWildSurveyRules.taxonMatches({taxon: order}, taxon)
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

  function observationSortTime(obs) {
    const raw = obs?.time_observed_at || obs?.observed_on || obs?.created_at || obs?.d || "";
    const t = raw ? new Date(raw).getTime() : 0;
    return Number.isFinite(t) ? t : 0;
  }

  function sortObservationsNewestFirst(observations) {
    return observations.slice().sort((a, b) => observationSortTime(b) - observationSortTime(a));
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

  function getOldestCachedObservedDay() {
    const dated = getRecentObservations()
      .map((obs) => obs?.observed_on || obs?.time_observed_at || obs?.created_at || "")
      .filter(Boolean)
      .map((raw) => String(raw).slice(0, 10))
      .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
      .sort();

    return dated[0] || null;
  }

  function mergeUniqueObservations(existing, additions) {
    const seen = new Set();
    const merged = [];

    for (const obs of [...existing, ...additions]) {
      const key = String(obs?.id || "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(obs);
    }

    return sortObservationsNewestFirst(merged);
  }

  async function fetchObservationBatch(ids, { fresh = false } = {}) {
    const cleaned = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
    if (!cleaned.length) return [];

    const url = new URL("https://api.inaturalist.org/v1/observations");
    url.searchParams.set("id", cleaned.join(","));
    url.searchParams.set("per_page", String(Math.min(200, cleaned.length)));

    const resp = await fetch(url.toString(), fresh ? { cache: "no-store", credentials: "omit" } : undefined);
    if (!resp.ok) {
      throw new Error(`iNaturalist observation request failed: HTTP ${resp.status}`);
    }

    const data = await resp.json();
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

    const rows = sortObservationsNewestFirst(currentCache().observations);

    let changed = 0;
    const merged = rows.map((row) => {
      const id = String(row?.id || "");
      const thumb = photoById.get(id);
      if (!id || !thumb || getSmallObservationPhotoUrl(row)) return row;

      changed++;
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

    if (options.persist !== false && window.GridWildObservationStore) {
      const username = recentObsCache.username || window.__gwUser?.username || "";
      await window.GridWildObservationStore.replaceForUser(
        username,
        compactObservationPhotos(merged)
      );
    }

    saveMetadata();

    publishCache();

    return changed;
  }

  async function ensureObservationPhotos(ids, options = {}) {
    await storeReadyPromise;

    const uniqueIds = [
      ...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))
    ];
    if (!uniqueIds.length) return { requested: 0, fetched: 0, updated: 0 };

    const obsById = new Map(getRecentObservations().map((obs) => [String(obs.id), obs]));
    const missingIds = uniqueIds.filter((id) => {
      const obs = obsById.get(id);
      return obs && !getSmallObservationPhotoUrl(obs);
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
      })();

      for (const id of batch) {
        photoBackfillPending.set(
          id,
          task.finally(() => {
            photoBackfillPending.delete(id);
          })
        );
      }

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

  async function refreshRecentObservations(username) {
    await storeReadyPromise;

    username = window.GridWildINatAuth.requireUsername(username);

    const d1 = isoDateDaysAgo(DAYS_BACK);

    const baseUrl = new URL("https://api.inaturalist.org/v1/observations");
    baseUrl.searchParams.set("user_login", username);
    baseUrl.searchParams.set("d1", d1);
    baseUrl.searchParams.set("order_by", "observed_on");
    baseUrl.searchParams.set("order", "desc");
    baseUrl.searchParams.set("geo", "true");
    baseUrl.searchParams.set("per_page", String(PER_PAGE));

    // iNat supports geoprivacy/taxon_geoprivacy search params, but we still
    // filter client-side because null/open handling can be subtle.
    baseUrl.searchParams.set("geoprivacy", "open");
    baseUrl.searchParams.set("taxon_geoprivacy", "open");

    const accepted = [];
    let fetched = 0;
    let rejected = 0;
    let totalResults = null;

    emitProgress({
      status: "starting",
      username,
      page: 0,
      fetched,
      accepted: 0,
      rejected,
      totalResults,
      pct: 0
    });

    for (let page = 1; page <= MAX_PAGES; page++) {
      const url = new URL(baseUrl.toString());
      url.searchParams.set("page", String(page));

      emitProgress({
        status: "fetching",
        username,
        page,
        fetched,
        accepted: accepted.length,
        rejected,
        totalResults,
        pct: totalResults ? Math.min(98, (fetched / totalResults) * 100) : null
      });

      const resp = await fetch(url.toString());
      if (!resp.ok) {
        throw new Error(`iNaturalist request failed: HTTP ${resp.status}`);
      }

      const data = await resp.json();
      const results = Array.isArray(data?.results) ? data.results : [];

      if (totalResults == null && Number.isFinite(Number(data?.total_results))) {
        totalResults = Number(data.total_results);
      }

      fetched += results.length;

      for (const obs of results) {
        const normalized = normalizeObs(obs);

        if (!normalized || !isOpenObservation(obs) || !isPreciseEnough(obs)) {
          rejected++;
          continue;
        }

        accepted.push(normalized);
      }

      emitProgress({
        status: "page_done",
        username,
        page,
        fetched,
        accepted: accepted.length,
        rejected,
        totalResults,
        pct: totalResults ? Math.min(98, (fetched / totalResults) * 100) : null
      });

      if (results.length < PER_PAGE) break;
      if (totalResults != null && fetched >= totalResults) break;

      await sleep(PAGE_DELAY_MS);
    }

    window.GridWildINatAuth.requireUsername(username);
    recentObsCache = {
      username,
      refreshed_at: new Date().toISOString(),
      days_back: DAYS_BACK,
      max_accuracy_m: MAX_ACCURACY_M,
      observations: []
    };

    await persistObservations(accepted, { username, replace: true });
    applyRecentObservationsToFog();

    emitProgress({
      status: "done",
      username,
      fetched,
      accepted: accepted.length,
      rejected,
      totalResults,
      pct: 100
    });

    publishCache();

    return recentObsCache;
  }

  async function getMoreObservations(username) {
    await storeReadyPromise;

    username = window.GridWildINatAuth.requireUsername(username);

    const existing = getRecentObservations();
    const existingIds = new Set(existing.map((obs) => String(obs?.id || "")).filter(Boolean));
    const d2 = getOldestCachedObservedDay();

    const baseUrl = new URL("https://api.inaturalist.org/v1/observations");
    baseUrl.searchParams.set("user_login", username);
    baseUrl.searchParams.set("order_by", "observed_on");
    baseUrl.searchParams.set("order", "desc");
    baseUrl.searchParams.set("geo", "true");
    baseUrl.searchParams.set("per_page", String(PER_PAGE));

    if (d2) {
      baseUrl.searchParams.set("d2", d2);
    }

    baseUrl.searchParams.set("geoprivacy", "open");
    baseUrl.searchParams.set("taxon_geoprivacy", "open");

    const additions = [];
    let fetched = 0;
    let rejected = 0;
    let duplicates = 0;
    let totalResults = null;

    emitProgress({
      status: "starting_more",
      username,
      page: 0,
      fetched,
      accepted: 0,
      rejected,
      duplicates,
      totalResults,
      pct: 0
    });

    for (let page = 1; page <= MORE_OBS_MAX_PAGES; page++) {
      const url = new URL(baseUrl.toString());
      url.searchParams.set("page", String(page));

      emitProgress({
        status: "fetching_more",
        username,
        page,
        fetched,
        accepted: additions.length,
        rejected,
        duplicates,
        totalResults,
        pct: Math.min(98, (additions.length / MORE_OBS_TARGET) * 100)
      });

      const resp = await fetch(url.toString());
      if (!resp.ok) {
        throw new Error(`iNaturalist request failed: HTTP ${resp.status}`);
      }

      const data = await resp.json();
      const results = Array.isArray(data?.results) ? data.results : [];

      if (totalResults == null && Number.isFinite(Number(data?.total_results))) {
        totalResults = Number(data.total_results);
      }

      fetched += results.length;

      for (const obs of results) {
        const id = String(obs?.id || "");

        if (!id || existingIds.has(id)) {
          duplicates++;
          continue;
        }

        const normalized = normalizeObs(obs, { includePhotos: false });
        if (!normalized || !isOpenObservation(obs) || !isPreciseEnough(obs)) {
          rejected++;
          continue;
        }

        existingIds.add(id);
        additions.push(normalized);

        if (additions.length >= MORE_OBS_TARGET) break;
      }

      emitProgress({
        status: "page_done_more",
        username,
        page,
        fetched,
        accepted: additions.length,
        rejected,
        duplicates,
        totalResults,
        pct: Math.min(98, (additions.length / MORE_OBS_TARGET) * 100)
      });

      if (additions.length >= MORE_OBS_TARGET) break;
      if (results.length < PER_PAGE) break;
      if (totalResults != null && fetched >= totalResults) break;

      await sleep(PAGE_DELAY_MS);
    }

    window.GridWildINatAuth.requireUsername(username);
    const previous = currentCache();
    recentObsCache = {
      ...previous,
      username,
      refreshed_at: previous.refreshed_at || new Date().toISOString(),
      expanded_at: new Date().toISOString(),
      days_back: previous.days_back || DAYS_BACK,
      max_accuracy_m: MAX_ACCURACY_M,
      observations: []
    };

    await persistObservations(mergeUniqueObservations(existing, additions), {
      username,
      replace: true
    });
    applyRecentObservationsToFog();

    emitProgress({
      status: "done",
      username,
      fetched,
      accepted: additions.length,
      rejected,
      duplicates,
      totalResults,
      pct: 100
    });

    publishCache();

    return {
      cache: recentObsCache,
      added: additions.length,
      retained: getRecentObservations().length,
      fetched,
      rejected,
      duplicates
    };
  }

  async function downloadObservationsInBounds(bounds, options = {}) {
    await storeReadyPromise;

    const box = normalizeLatLngBounds(bounds);
    if (!box) {
      throw new Error("Selection bounds are not available.");
    }

    const username = window.GridWildINatAuth.requireUsername(options.username);

    // A survey check pages through the same area search. Only open records
    // may enter the shared recent cache. Owner-only coordinates stay in memory.
    const survey = options.survey;
    const checked = new Map();
    const guard = () => {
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
        baseUrl.searchParams.set("d1",survey.rules.startDate);
        baseUrl.searchParams.set("d2",survey.rules.endDate);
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
      const resp = survey
        ? await window.GridWildINatAuth.apiFetch(url.toString(),{signal:survey.signal})
        : await fetch(url.toString());
      if (!resp.ok) {
        throw new Error(`iNaturalist request failed: HTTP ${resp.status}`);
      }

      const data = await resp.json();
      const results = Array.isArray(data?.results) ? data.results : [];

      guard();
      if (survey && !Array.isArray(data.results)) throw Error("Could not read iNaturalist history.");
      if (totalResults == null && Number.isFinite(Number(data?.total_results))) {
        totalResults = Number(data.total_results);
      }

      fetched += results.length;

      for (const obs of results) {
        const id = String(obs?.id || "");

        if (survey) {
          const own = window.GridWildQuestObservations.normalize(obs,{inatId: Number(survey.user.id)});
          if (!own || checked.has(id)) continue;
          // Never treat a randomized public location as the actual square.
          if (!isOpenObservation(obs) && !obs.private_geojson?.coordinates) own.lat = own.lng = null;
          checked.set(id,own);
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

      await sleep(PAGE_DELAY_MS);
    }

    guard();
    window.GridWildINatAuth.requireUsername(username);
    const previous = currentCache();
    recentObsCache = {
      ...previous,
      username,
      refreshed_at: previous.refreshed_at || new Date().toISOString(),
      selection_downloaded_at: new Date().toISOString(),
      max_accuracy_m: MAX_ACCURACY_M,
      observations: []
    };

    const merged = survey
      ? mergeUniqueObservations(additions,previous.observations.map(unpackObservationPayload).filter(o=>o && !checked.has(String(o.id))))
      : mergeUniqueObservations(existing, additions);
    await persistObservations(merged, {
      username,
      replace: true
    });
    guard();
    if (!survey) applyRecentObservationsToFog();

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

    publishCache();

    return {
      cache: recentObsCache,
      ...(survey ? {checked,partial: totalResults!=null && fetched < totalResults} : {}),
      added: additions.length,
      retained: getRecentObservations().length,
      fetched,
      rejected,
      duplicates
    };
  }

  window.GridWildRecentINat = {
    refreshRecentObservations,
    getMoreObservations,
    downloadObservationsInBounds,
    getRecentObservations,
    ensureObservationPhotos,
    fetchObservationPhotoBatch,
    fetchObservationBatch,
    isOpenObservation,
    // Displaying a confirmed upload must not relax the precision or privacy
    // criteria for fog, survey progress or map coverage.
    forDisplay: raw => normalizeObs(raw, { displayOnly: true }),
    applyRecentObservationsToFog,
    ready: () => storeReadyPromise.then(currentCache),
    getCache: currentCache
  };

  window.addEventListener("gwINatAuthChanged", async () => {
    await storeReadyPromise;
    if (!recentObsCache.username) return;
    const playerId = window.GridWildAPI?.getPlayerId?.();
    if (
      recentObsCache.username === window.GridWildINatAuth.getUsername() &&
      playerId &&
      recentObsCache.player_id !== playerId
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
