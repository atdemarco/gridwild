// Private, account-scoped evidence candidates. This deliberately does not use
// the public/20m fog-cache filters: failed quest criteria must remain visible.
(function () {
  let observations = new Map();
  let cacheOwner = "";
  let pending = null;
  let generation = 0;
  let state = { loading: false, error: "", page: 0, hasMore: false };
  const owner = () => ({
    playerId: window.GridWildAPI?.getPlayerId?.() || "",
    session: window.GridWildAPI?.getSessionToken?.() || "",
    inatId: Number(window.GridWildINatAuth?.getUser?.()?.id),
    login: window.GridWildINatAuth?.getUser?.()?.login || ""
  });
  const key = (who) => JSON.stringify([who.playerId, who.session, who.inatId]);
  const sameOwner = (who) => key(who) === key(owner());
  const emit = () => window.dispatchEvent(new CustomEvent("gwQuestObservationsUpdated"));

  function uploadedDrafts(who, coverage = false) {
    if (!who.playerId || !who.inatId) return [];
    const drafts = coverage
      ? window.GridWildDraftStorage?.uploadedLocations?.()
      : window.GridWildDraftObservations?.loadDrafts?.();
    const links = window.GridWildDraftStorage?.uploadReceipts?.() || [];
    const owned = [...(drafts || []), ...links].filter(
      (d) =>
        /^[1-9][0-9]*$/.test(String(d.handoff?.inatObservationId || "")) &&
        d.handoff.gridwildPlayerId === who.playerId &&
        Number(d.handoff.inatUserId) === who.inatId
    );
    if (coverage) return owned;
    return owned
      .sort((a, b) =>
        String(b.handoff.uploadedAt || b.updatedAt || "").localeCompare(
          String(a.handoff.uploadedAt || a.updatedAt || "")
        )
      )
      .slice(0, 100);
  }

  function getObservations({ coverage = false, compact = false } = {}) {
    const who = owner(),
      merged = new Map();
    const recent = window.GridWildRecentINat;
    // Patch and Path queries only need point locations and small labels.
    // Evidence and survey consumers still receive expanded observation objects.
    const recentRows = () =>
      (coverage && compact && recent?.getCache?.()?.observations) ||
      recent?.getRecentObservations?.() || [];
    for (const obs of window.GridWildFieldSync?.records() || []) merged.set(String(obs.id), obs);
    // The recent store also validates the player for offline use without a live token.
    if (!who.playerId || !who.inatId) {
      if (!coverage) return [];
      for (const obs of recentRows()) merged.set(String(obs.id), obs);
      return [...merged.values()];
    }
    for (const draft of uploadedDrafts(who, coverage)) {
      const id = String(draft.handoff.inatObservationId);
      if (merged.has(id)) continue;
      merged.set(id, {
        id,
        source: "inat_observation",
        taxon: "Uploaded observation",
        iconic_taxon_name: "Unknown",
        observed_on: draft.observedAt || draft.createdAt,
        lat: draft.location?.lat ?? null,
        lng: draft.location?.lng ?? null,
        accuracy: draft.location?.accuracyMeters ?? null,
        uri: `https://www.inaturalist.org/observations/${id}`,
        evidencePending: true,
        hasPhoto: null
      });
    }
    if (
      who.login &&
      String(recent?.getCache?.()?.username || "").toLowerCase() === who.login.toLowerCase()
    ) {
      for (const obs of recentRows()) merged.set(String(obs.id), obs);
    }
    if (cacheOwner === key(who)) for (const [id, obs] of observations) merged.set(id, obs);
    return [...merged.values()];
  }

  function normalize(raw, who) {
    if (!raw?.id || Number(raw.user?.id) !== who.inatId) return null;
    const coordinates = (raw.private_geojson || raw.geojson)?.coordinates;
    const coordinate = (value) =>
      value == null || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null;
    const taxon = raw.taxon || {};
    return {
      id: String(raw.id),
      source: "inat_observation",
      taxon:
        taxon.preferred_common_name || taxon.name || raw.species_guess || "Unknown observation",
      iconic_taxon_name: taxon.iconic_taxon_name || "Unknown",
      observedDate:raw.observed_on,
      taxonName:taxon.name,
      taxonId:taxon.id,
      ancestorIds:taxon.ancestor_ids,
      ancestors:taxon.ancestors?.map(({name,id})=>({name,id})),
      lat: coordinate(coordinates?.[1]),
      lng: coordinate(coordinates?.[0]),
      accuracy: coordinate(raw.positional_accuracy),
      obscuredLocation: !raw.private_geojson?.coordinates && (raw.obscured === true ||
        [raw.geoprivacy,raw.taxon_geoprivacy].some(v=>v && v!=="open")),
      observed_on: raw.time_observed_at || raw.observed_on_string || raw.observed_on || null,
      uri: raw.uri || `https://www.inaturalist.org/observations/${raw.id}`,
      hasPhoto: Array.isArray(raw.photos) && raw.photos.length > 0,
      evidencePending: false
    };
  }

  async function read(url) {
    const response = await window.GridWildINatAuth.apiFetch(url);
    const data = await response.json();
    if (!response.ok)
      throw new Error(data?.error || `iNaturalist request failed (HTTP ${response.status}).`);
    return data;
  }

  function refresh(options = {}) {
    if (pending) return pending;
    const request = ++generation,
      started = owner();
    state = { ...state, loading: true, error: "" };
    const operation = Promise.resolve().then(async () => {
      try {
        const connection = await window.GridWildINatAuth?.refresh?.();
        const who = owner();
        if (
          request !== generation ||
          started.playerId !== who.playerId ||
          started.session !== who.session
        )
          return [];
        if (!connection || !who.playerId || !who.inatId)
          throw new Error("Connect iNaturalist to check your observations.");
        const page = options.nextPage && cacheOwner === key(who) ? state.page + 1 : 1;
        const next = page > 1 ? new Map(observations) : new Map();
        const url = new URL("https://api.inaturalist.org/v1/observations");
        url.searchParams.set("user_id", String(who.inatId));
        url.searchParams.set("per_page", "100");
        url.searchParams.set("page", String(page));
        url.searchParams.set("order_by", "created_at");
        url.searchParams.set("order", "desc");
        let searchError = null,
          data = null;
        try {
          data = await read(url.toString());
        } catch (error) {
          searchError = error;
        }
        if (request !== generation || !sameOwner(who)) return [];
        const uploadIds = new Set(uploadedDrafts(who).map(d => String(d.handoff.inatObservationId)));
        const uploaded = [];
        function collect(raw) {
          const obs = normalize(raw, who);
          if (!obs) return;
          next.set(obs.id, obs);
          if (uploadIds.has(obs.id)) uploaded.push(raw);
        }
        for (const raw of data?.results || []) collect(raw);
        // Receipt IDs recover uploads even before they appear in the recent search index.
        const missing = [...uploadIds].filter((id) => !next.has(id));
        for (let i = 0; i < missing.length; i += 50) {
          try {
            const details = await read(
              `https://api.inaturalist.org/v1/observations/${missing.slice(i, i + 50).join(",")}`
            );
            if (request !== generation || !sameOwner(who)) return [];
            for (const raw of details?.results || []) collect(raw);
          } catch (error) {
            searchError ||= error;
          }
        }
        if (request !== generation || !sameOwner(who)) return [];
        cacheOwner = key(who);
        observations = next;
        window.GridWildTripFinds?.acceptUploads?.(uploaded);
        state = {
          loading: false,
          error: searchError
            ? `Could not check all observations: ${searchError.message} Your uploaded observation links remain available below.`
            : missing.some((id) => !next.has(id))
              ? "Some uploads are still being processed by iNaturalist. Refresh to check them again."
              : "",
          page,
          hasMore: !!data && page * 100 < Number(data.total_results || 0)
        };
        return getObservations();
      } catch (error) {
        if (request === generation) state = { ...state, error: error.message };
        return [];
      } finally {
        if (request === generation) {
          state.loading = false;
          pending = null;
          emit();
        }
      }
    });
    pending = operation;
    emit();
    return operation;
  }

  window.addEventListener("gwAccountChanged", () => {
    generation++;
    pending = null;
    observations = new Map();
    cacheOwner = "";
    state = { loading: false, error: "", page: 0, hasMore: false };
    emit();
  });
  window.addEventListener("gwINatObservationUploaded", event => {
    if (window.GridWildFieldSync?.uploaded(event.detail)) return;
    emit();
    refresh();
  });
  window.GridWildQuestObservations = { getObservations, refresh, getState: () => ({ ...state }), normalize };
})();
