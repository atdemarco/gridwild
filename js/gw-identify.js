// -----------------------------------------------------------------------------
// GridWild Identify
// Fast, game-like identification deck for nearby iNaturalist unknowns.
// -----------------------------------------------------------------------------

(function () {
  function isClaimedStatus(status) {
    return ["claimed", "submitted", "verified", "counted"].includes(
      String(status || "").toLowerCase()
    );
  }

  const DEFAULT_RADIUS_KM = 25;
  const SEARCH_RADII_KM = [25, 50, 100, 200];
  const MAX_SEARCH_REQUESTS = 4;
  const DEFAULT_PER_PAGE = 30;
  const MUTED_CHILD_TAXON_SHARE = 0.1;
  const CONFIDENCE_LEVELS = [
    { key: "coarse", label: "Coarse" },
    { key: "likely", label: "Likely" },
    { key: "careful", label: "Careful" }
  ];

  const KINGDOMS = [
    {
      key: "Animalia",
      id: 1,
      label: "Animals",
      scientificName: "Animalia",
      cue: "fur, feathers, shells, legs",
      className: "animal"
    },
    {
      key: "Plantae",
      id: 47126,
      label: "Plants",
      scientificName: "Plantae",
      cue: "leaves, flowers, mosses",
      className: "plant"
    },
    {
      key: "Fungi",
      id: 47170,
      label: "Fungi",
      scientificName: "Fungi",
      cue: "mushrooms, molds, lichens",
      className: "fungi"
    },
    {
      key: "Protozoa",
      id: 47686,
      label: "Protozoans",
      scientificName: "Protozoa",
      cue: "single-celled eukaryotes",
      className: "protozoa",
      showTopLevel: false
    },
    {
      key: "Chromista",
      id: 48222,
      label: "Chromists",
      scientificName: "Chromista",
      cue: "algae, kelp, diatoms",
      className: "chromista",
      showTopLevel: false
    }
  ];
  const TOP_LEVEL_KINGDOMS = KINGDOMS.filter((taxon) => taxon.showTopLevel !== false);

  const deck = {
    observations: [],
    index: 0,
    selectedTaxon: null,
    childTaxa: [],
    childParentId: null,
    childLoading: false,
    showMutedChildTaxa: false,
    loading: false,
    submitting: false,
    error: "",
    toast: "",
    queueError: "",
    lastFetchAt: null,
    radiusKm: DEFAULT_RADIUS_KM,
    searchFix: null,
    selectedConfidence: "coarse",
    actionCount: 0,
    sourceKey: "",
    page: 0,
    hasMore: false,
    searchQuery: "",
    searchResults: [],
    optionsOpen: false
  };

  let activeModal = null;
  let activeQuest = null;
  let accountGatePromise = null;
  const embeddedMounts = new Set();
  let fetchSequence = 0;
  let searchSequence = 0;
  let searchTimer = null;
  const photoBindings = new Map();
  let photoView = { key: "", transform: null };
  let photoRenderDeferred = false;

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function compactDate(value) {
    if (!value) return "unknown date";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
    return d.toLocaleDateString();
  }

  function formatNum(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString() : "0";
  }

  function loadClaims() {
    return window.GridWildIdentificationEvidence?.loadClaims?.() || [];
  }

  function saveClaims(claims) {
    window.GridWildIdentificationEvidence?.saveClaims?.(claims);
  }

  function loadSkips() {
    return window.GridWildIdentificationEvidence?.loadSkips?.() || [];
  }

  function skipObservation(obs, reason = "uncertain") {
    return window.GridWildIdentificationEvidence?.skipObservation?.(obs, reason) || null;
  }

  function questKey(quest) {
    return String(quest?.dbId || quest?.id || "");
  }

  function isIdentificationQuest(questOrRecipe) {
    const r = questOrRecipe?.recipe || questOrRecipe || {};
    return (
      String(questOrRecipe?.quest_type || "").toLowerCase() === "identify" ||
      r.objectiveType === "identify_unknowns" ||
      r.evidence === "identification" ||
      r.evidenceType === "identification"
    );
  }

  function getClaimedForQuest(quest) {
    const saved = window.GridWildQuestContinuity?.identificationClaims?.(quest);
    if (saved) return saved;
    return window.GridWildIdentificationEvidence?.getClaimedForQuest?.(quest) || [];
  }

  function getQuestProgress(quest) {
    const target = Number(
      quest?.recipe?.quantity || quest?.recipe?.targetCount || quest?.targetCount || 1
    );
    return {
      claimed: getClaimedForQuest(quest).length,
      target: Number.isFinite(target) && target > 0 ? target : 1
    };
  }

  function isLinkedAccount() {
    return !!window.GridWildINatAuth?.isConnected?.();
  }

  function linkedAccountLabel() {
    if (!isLinkedAccount()) return "Not linked";
    const user = window.GridWildINatAuth?.getUsername?.() || "iNaturalist";
    return `Connected: @${user}`;
  }

  function getGpsFix() {
    if (typeof lastFix !== "undefined" && lastFix) {
      const lat = Number(lastFix.latitude);
      const lng = Number(lastFix.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng, source: "gps" };
      }
    }

    if (typeof map !== "undefined" && map?.getCenter) {
      const c = map.getCenter();
      if (Number.isFinite(Number(c?.lat)) && Number.isFinite(Number(c?.lng))) {
        return { lat: Number(c.lat), lng: Number(c.lng), source: "map" };
      }
    }

    const locale = window.__gwQuestLocale || null;
    if (Number.isFinite(Number(locale?.lat)) && Number.isFinite(Number(locale?.lng))) {
      return { lat: Number(locale.lat), lng: Number(locale.lng), source: "locale" };
    }

    return { lat: 38.911325, lng: -77.076678, source: "fallback" };
  }

  function getPhotoUrl(obs) {
    const photo = obs?.photos?.[0] || {};
    return (
      photo.medium_url ||
      photo.large_url ||
      photo.url?.replace(/square\./, "medium.") ||
      photo.url ||
      ""
    );
  }

  function normalizeUnknownObservation(obs) {
    if (!obs || !obs.id) return null;

    const coords = obs.geojson?.coordinates || [];
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);

    return {
      id: String(obs.id),
      uri: obs.uri || `https://www.inaturalist.org/observations/${encodeURIComponent(obs.id)}`,
      photoUrl: getPhotoUrl(obs),
      observedOn: obs.observed_on || obs.time_observed_at || obs.created_at || null,
      createdAt: obs.created_at || null,
      place: obs.place_guess || "",
      user: obs.user?.login || "",
      description: obs.description || "",
      taxon: obs.taxon || null,
      userId: obs.user?.id || null,
      identifications: obs.identifications || [],
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null
    };
  }

  function patchPolygonTargetForQuest(quest) {
    const target = quest?.recipe?.target || null;
    const mode = quest?.recipe?.targetLocation || target?.mode || "";
    if (mode !== "patch_polygon" || !Array.isArray(target?.rings) || !target.rings.length)
      return null;
    return target;
  }

  function pointInRing(point, ring = []) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const pi = ring[i];
      const pj = ring[j];
      const intersects =
        pi.lat > point.lat !== pj.lat > point.lat &&
        point.lng <
          ((pj.lng - pi.lng) * (point.lat - pi.lat)) / (pj.lat - pi.lat || 1e-12) + pi.lng;
      if (intersects) inside = !inside;
    }
    return inside;
  }

  function pointInRings(point, rings = []) {
    return rings.some((ring) => pointInRing(point, ring));
  }

  function unknownMatchesQuestSource(obs, quest) {
    const target = patchPolygonTargetForQuest(quest);
    if (!target) return true;
    if (!Number.isFinite(Number(obs?.lat)) || !Number.isFinite(Number(obs?.lng))) return false;
    return pointInRings({ lat: Number(obs.lat), lng: Number(obs.lng) }, target.rings);
  }

  function sourceKeyForQuest(quest, options = {}) {
    const recipe = quest?.recipe || quest || {};
    const filterKey = JSON.stringify([
      window.GridWildAPI?.getPlayerId?.() || "",
      recipe.iconicTaxon || "Any",
      recipe.target?.taxonId || "",
      recipe.target?.observationIds || []
    ]);
    const target = patchPolygonTargetForQuest(quest);
    if (target) {
      return `patch:${target.patchId || ""}:${target.generatedAt || ""}:${target.rings.map((ring) => ring.length).join(".")}:${filterKey}`;
    }
    const fix = options.fix || getGpsFix();
    return `nearby:${Number(fix.lat).toFixed(5)},${Number(fix.lng).toFixed(5)}:${options.radiusKm || deck.radiusKm || DEFAULT_RADIUS_KM}:${filterKey}`;
  }

  function shouldFetchForQuest(quest, options = {}) {
    return !deck.observations.length || deck.sourceKey !== sourceKeyForQuest(quest, options);
  }

  function canExpandUnknownSearch(quest) {
    const recipe = quest?.recipe || quest || {};
    const location = recipe.targetLocation || recipe.target?.mode || "anywhere";
    return location === "anywhere" && !recipe.target?.observationIds?.length;
  }

  function nextSearchRadius(radius = deck.radiusKm) {
    return SEARCH_RADII_KM.find((step) => step > radius) || null;
  }

  function buildUnknownsUrl(options = {}) {
    const quest = options.quest === undefined ? activeQuest : options.quest;
    const recipe = quest?.recipe || quest || {};
    const target = patchPolygonTargetForQuest(quest);
    const fix =
      target && Number.isFinite(Number(target.lat)) && Number.isFinite(Number(target.lng))
        ? { lat: Number(target.lat), lng: Number(target.lng), source: "patch" }
        : options.fix || getGpsFix();
    const url = new URL("https://api.inaturalist.org/v1/observations");

    url.searchParams.set("identified", "false");
    url.searchParams.set("photos", "true");
    url.searchParams.set("geo", "true");
    url.searchParams.set("quality_grade", "needs_id");
    url.searchParams.set("captive", "false");
    url.searchParams.set("order_by", "created_at");
    url.searchParams.set("order", "desc");
    url.searchParams.set("per_page", String(options.perPage || DEFAULT_PER_PAGE));
    url.searchParams.set("page", String(options.page || 1));
    url.searchParams.set("lat", String(fix.lat));
    url.searchParams.set("lng", String(fix.lng));
    const radiusKm = target
      ? Math.max(0.2, Math.min(200, Number(target.radiusMeters || 0) / 1000 || DEFAULT_RADIUS_KM))
      : options.radiusKm || deck.radiusKm || DEFAULT_RADIUS_KM;
    url.searchParams.set("radius", String(radiusKm));
    url.searchParams.set("geoprivacy", "open");
    url.searchParams.set("taxon_geoprivacy", "open");
    if (recipe.iconicTaxon && recipe.iconicTaxon !== "Any") {
      url.searchParams.set("iconic_taxa", recipe.iconicTaxon);
    } else if (!recipe.target?.taxonId) {
      url.searchParams.set("iconic_taxa", "unknown");
    }
    if (recipe.target?.taxonId) {
      url.searchParams.set("taxon_id", String(recipe.target.taxonId));
    }
    if (recipe.target?.observationIds?.length)
      url.searchParams.set("id", recipe.target.observationIds.join(","));

    return url;
  }

  async function fetchUnknownObservations(options = {}) {
    if (deck.submitting) return deck.observations;
    const quest = options.quest === undefined ? activeQuest : options.quest;
    const fix = options.fix || (options.nextPage ? deck.searchFix : null) || getGpsFix();
    const requestedRadius = Number(options.radiusKm || deck.radiusKm || DEFAULT_RADIUS_KM);
    let radiusKm = Number.isFinite(requestedRadius)
      ? Math.max(0.2, Math.min(200, requestedRadius))
      : DEFAULT_RADIUS_KM;
    const startingRadius = radiusKm;
    const sourceKey = sourceKeyForQuest(quest, { ...options, fix, radiusKm });
    const sequence = ++fetchSequence;
    let page = options.nextPage && deck.sourceKey === sourceKey ? deck.page + 1 : 1;
    deck.loading = true;
    deck.error = "";
    deck.toast = "";
    rerenderActiveModal();
    rerenderQuestSheetPanel();

    try {
      for (let attempt = 0; attempt < MAX_SEARCH_REQUESTS; attempt++) {
        const url = buildUnknownsUrl({ ...options, quest, fix, radiusKm, page });
        const resp = await fetch(url.toString());
        if (!resp.ok) throw new Error(`iNaturalist unknowns request failed: HTTP ${resp.status}`);

        const data = await resp.json();
        if (sequence !== fetchSequence) return deck.observations;
        const results = Array.isArray(data?.results) ? data.results : [];
        const userId = window.GridWildINatAuth?.getUser?.()?.id;
        const handled = new Set(
          loadClaims()
            .filter(
              (claim) => !claim.mocked && claim.externalId && (claim.serverSynced || !claim.questId)
            )
            .map((claim) => String(claim.observationId))
        );
        const skipped = new Set(loadSkips().map((row) => String(row.observationId)));
        const queued = new Set(
          (window.GridWildIdentifyService?.getQueue?.() || []).map((job) =>
            String(job.input.observation.id)
          )
        );
        deck.observations = results
          .map(normalizeUnknownObservation)
          .filter(Boolean)
          .filter((obs) => unknownMatchesQuestSource(obs, quest))
          .filter((obs) => !handled.has(obs.id) && !skipped.has(obs.id) && !queued.has(obs.id))
          .filter(
            (obs) =>
              !userId ||
              !obs.identifications.some(
                (id) => Number(id.user?.id) === Number(userId) && id.current !== false
              )
          );
        deck.page = page;
        deck.hasMore =
          page * (options.perPage || DEFAULT_PER_PAGE) < Number(data.total_results || 0);
        deck.index = 0;
        deck.optionsOpen = false;
        deck.selectedTaxon = null;
        deck.childTaxa = [];
        deck.childParentId = null;
        deck.showMutedChildTaxa = false;
        deck.lastFetchAt = nowISO();
        deck.actionCount = 0;
        deck.searchFix = fix;
        if (!patchPolygonTargetForQuest(quest)) deck.radiusKm = radiusKm;
        deck.sourceKey = sourceKeyForQuest(quest, { ...options, fix, radiusKm });

        if (deck.observations.length || attempt + 1 === MAX_SEARCH_REQUESTS) break;
        if (deck.hasMore) {
          page++;
          continue;
        }
        const wider = canExpandUnknownSearch(quest) && nextSearchRadius(radiusKm);
        if (!wider) break;
        radiusKm = wider;
        page = 1;
      }

      if (!deck.observations.length) {
        const target = patchPolygonTargetForQuest(quest);
        deck.toast = deck.hasMore
          ? "More pages are available. Load more unknowns to continue."
          : target
            ? `No unknowns came back inside ${target.patchName || "this Patch"}.`
            : !canExpandUnknownSearch(quest)
              ? "No unreviewed unknowns found for this quest's assigned area or observations."
              : `No unreviewed unknowns found within ${deck.radiusKm} km.`;
      } else if (radiusKm > startingRadius) {
        deck.toast = `Search widened to ${radiusKm} km to find more unknowns.`;
      }
    } catch (err) {
      if (sequence !== fetchSequence) return deck.observations;
      console.warn("Could not load unknown observations:", err);
      deck.error = err.message || "Could not load nearby unknowns.";
    } finally {
      if (sequence === fetchSequence) {
        deck.loading = false;
        rerenderActiveModal();
        rerenderQuestSheetPanel();
      }
    }

    return deck.observations;
  }

  function emptyUnknownsHtml(quest) {
    const target = patchPolygonTargetForQuest(quest);
    const wider = canExpandUnknownSearch(quest) && nextSearchRadius();
    const message = deck.hasMore
      ? "More unknowns may be available on later pages."
      : target
        ? `No unreviewed unknowns found inside ${target.patchName || "this Patch"}.`
        : !canExpandUnknownSearch(quest)
          ? "No unreviewed unknowns found for this quest's assigned area or observations."
          : `No unreviewed unknowns found within ${deck.radiusKm} km.`;
    const action = deck.hasMore
      ? `<button class="gw-identify-foot-btn" type="button" data-gw-identify-next-page>Load more unknowns</button>`
      : wider
        ? `<button class="gw-identify-foot-btn" type="button" data-gw-identify-expand>Search within ${wider} km</button>`
        : `<button class="gw-identify-foot-btn" type="button" data-gw-identify-refresh>Search again</button>`;
    return `<div class="gw-identify-empty gw-identify-search-empty"><span>${esc(message)}</span>${action}</div>`;
  }

  function currentObservation() {
    if (!deck.observations.length) return null;
    const safeIndex =
      ((deck.index % deck.observations.length) + deck.observations.length) %
      deck.observations.length;
    return deck.observations[safeIndex] || null;
  }

  function selectedTaxonId() {
    return String(deck.selectedTaxon?.id || "");
  }

  function selectTaxon(taxon) {
    deck.optionsOpen = false;
    if (deck.submitting) return;
    window.clearTimeout(searchTimer);
    searchSequence++;
    deck.searchQuery = "";
    deck.searchResults = [];
    deck.childLoading = false;
    deck.selectedTaxon = {
      key: taxon.key || taxon.name || String(taxon.id),
      id: Number(taxon.id),
      label: taxon.label || taxon.preferred_common_name || taxon.name || "Selected taxon",
      scientificName: taxon.scientificName || taxon.name || taxon.label || "Selected taxon",
      defaultPhoto:
        taxon.defaultPhoto ||
        taxon.default_photo?.square_url ||
        taxon.default_photo?.medium_url ||
        "",
      className: taxon.className || ""
    };
    deck.toast = "";

    if (deck.childParentId !== deck.selectedTaxon.id) {
      deck.childTaxa = [];
      deck.childParentId = null;
      deck.showMutedChildTaxa = false;
    }

    rerenderActiveModal();
  }

  function advanceDeck(quest = activeQuest) {
    deck.optionsOpen = false;
    window.clearTimeout(searchTimer);
    searchSequence++;
    deck.searchQuery = "";
    deck.searchResults = [];
    if (deck.observations.length) {
      deck.observations.splice(deck.index, 1);
      if (deck.index >= deck.observations.length) deck.index = 0;
    }
    deck.selectedTaxon = null;
    deck.childTaxa = [];
    deck.childParentId = null;
    deck.showMutedChildTaxa = false;
    deck.toast = "";
    deck.actionCount += 1;
    rerenderActiveModal();
    if (!deck.observations.length) {
      if (deck.hasMore) fetchUnknownObservations({ quest, nextPage: true });
      else {
        const radiusKm = canExpandUnknownSearch(quest) && nextSearchRadius();
        if (radiusKm)
          fetchUnknownObservations({ quest, radiusKm, fix: deck.searchFix || getGpsFix() });
      }
    }
  }

  function skipCurrentObservation(reason = "uncertain", quest = activeQuest) {
    if (deck.submitting || deck.loading || !currentObservation()) return;
    const obs = currentObservation();
    if (obs) {
      skipObservation(obs, reason);
    }
    advanceDeck(quest);
    deck.toast = "Skipped for now.";
    rerenderActiveModal();
    rerenderQuestSheetPanel();
  }

  function childTaxaUrl(parentId) {
    const url = new URL("https://api.inaturalist.org/v1/taxa");
    url.searchParams.set("parent_id", String(parentId));
    url.searchParams.set("is_active", "true");
    url.searchParams.set("per_page", "12");
    url.searchParams.set("order", "desc");
    url.searchParams.set("order_by", "observations_count");
    return url;
  }

  async function loadChildTaxa() {
    if (deck.submitting) return [];
    const parent = deck.selectedTaxon;
    if (!parent?.id) {
      deck.toast = "Pick a kingdom first.";
      rerenderActiveModal();
      return [];
    }

    deck.optionsOpen = true;
    deck.childLoading = true;
    deck.toast = "";
    rerenderActiveModal();

    try {
      const resp = await fetch(childTaxaUrl(parent.id).toString());
      if (!resp.ok) throw new Error(`Taxonomy request failed: HTTP ${resp.status}`);

      const data = await resp.json();
      if (deck.selectedTaxon?.id !== parent.id) return [];
      const rows = Array.isArray(data?.results) ? data.results : [];
      deck.childTaxa = rows
        .map((t) => ({
          key: String(t.id || t.name || ""),
          id: Number(t.id),
          label: t.preferred_common_name || t.name || "Unnamed taxon",
          scientificName: t.name || "",
          rank: t.rank || "",
          observationsCount: Number(t.observations_count || 0),
          defaultPhoto: t.default_photo?.square_url || t.default_photo?.medium_url || ""
        }))
        .filter((t) => Number.isFinite(t.id) && t.id > 0);
      deck.childParentId = parent.id;
      deck.showMutedChildTaxa = false;

      if (!deck.childTaxa.length) {
        deck.toast = "No immediate children loaded for that taxon.";
      }
    } catch (err) {
      console.warn("Could not load child taxa:", err);
      deck.toast = err.message || "Could not load taxonomy children.";
    } finally {
      deck.childLoading = false;
      rerenderActiveModal();
    }

    return deck.childTaxa;
  }

  function claimExists(claims, quest, obs) {
    return (
      window.GridWildIdentificationEvidence?.hasClaimForObservation?.(quest, obs) ||
      claims.some(
        (claim) =>
          String(claim.questId || "") === questKey(quest) &&
          String(claim.observationId || "") === String(obs?.id || "") &&
          isClaimedStatus(claim.status)
      )
    );
  }

  async function completeQuestIfReady(quest) {
    if (!quest || !(quest.source === "db" || quest.dbId)) return false;
    const owner = window.GridWildAPI.getPlayerId();
    const session = window.GridWildAPI.getSessionToken();
    const progress = getQuestProgress(quest);
    if (progress.claimed < progress.target) return false;

    try {
      const result = await window.GridWildAPI?.completeQuest?.(quest.dbId || quest.id);
      if (!result) return false;
      if (
        owner !== window.GridWildAPI.getPlayerId() ||
        session !== window.GridWildAPI.getSessionToken()
      )
        return false;

      window.__gwState = window.__gwState || {};
      window.__gwState.player = result.player || window.__gwState.player;
      if (String(window.__gwState.activeQuestId || "") === String(quest.dbId || quest.id)) {
        window.__gwState.activeQuestId = null;
      }

      quest.status = "completed";
      quest.completedAt = result.player_quest?.completed_at || nowISO();
      const questId = questKey(quest);
      const stored = (window.__gwState.quests || []).find((row) => String(row.id) === questId);
      if (stored) {
        const playerId = window.GridWildAPI.getPlayerId();
        stored.player_quests = [
          {
            ...(result.player_quest || {}),
            player_id: playerId,
            quest_id: questId,
            status: "completed",
            completed_at: quest.completedAt
          },
          ...(stored.player_quests || []).filter((row) => row.player_id !== playerId)
        ];
      }
      if (questKey(activeQuest) === questId) activeQuest = null;
      embeddedMounts.forEach((mount) => {
        if (questKey(mount.__gwIdentifyQuest) === questId) mount.__gwIdentifyQuest = null;
      });

      window.GridWildPlayerUI?.refreshPlayerUI?.();
      window.GridWildQuestLayer?.completeQuest?.(quest, result.already_rewarded);
      window.GridWildQuests?.renderQuestListIntoPage?.();
      window.refreshQuestBadge?.();
      deck.toast = result.already_rewarded
        ? "Quest already completed."
        : `Quest complete: +${formatNum(result.reward || 0)} Wildpoints`;
      return true;
    } catch (err) {
      console.warn("Could not complete identification quest:", err);
      deck.toast = err.message || "Could not complete quest.";
      return false;
    }
  }

  async function submitIdentificationClaim(quest = activeQuest) {
    if (["completed", "complete"].includes(quest?.status)) quest = null;
    if (deck.submitting)
      return { ok: false, reason: "An identification is already being submitted." };
    const obs = currentObservation();
    if (!obs) {
      deck.toast = "Load unknown observations first.";
      rerenderActiveModal();
      return { ok: false, reason: deck.toast };
    }

    if (!deck.selectedTaxon?.id) {
      deck.toast = "Pick an ID before submitting.";
      rerenderActiveModal();
      return { ok: false, reason: deck.toast };
    }

    const input = {
      observation: obs,
      taxon: { ...deck.selectedTaxon },
      confidence: deck.selectedConfidence,
      quest
    };
    const playerId = window.GridWildAPI?.getPlayerId?.();
    const sessionToken = window.GridWildAPI?.getSessionToken?.();
    const sameAccount = () =>
      playerId === window.GridWildAPI?.getPlayerId?.() &&
      sessionToken === window.GridWildAPI?.getSessionToken?.();
    deck.submitting = true;
    deck.toast = "Saving to submission queue…";
    rerenderActiveModal();
    try {
      if (!isLinkedAccount() && !(await ensureLinkedAccount({ reason: "submit" }))) {
        deck.toast = "Connect iNaturalist to submit.";
        return { ok: false, reason: deck.toast };
      }
      if (!sameAccount())
        return { ok: false, reason: "Account changed. Please choose the identification again." };
      if (quest && claimExists(loadClaims(), quest, obs)) {
        deck.toast = "Already credited for this quest.";
        await completeQuestIfReady(quest);
        return { ok: false, reason: deck.toast };
      }
      const queued = await window.GridWildIdentifyService.enqueueIdentification(input);
      if (!sameAccount()) return queued;
      deck.submitting = false;
      if (currentObservation()?.id === obs.id) advanceDeck(quest);
      deck.toast = `Queued: ${input.taxon.label || input.taxon.name}. Submitting in the background.`;
      return queued;
    } catch (error) {
      deck.toast = error.message || "Identification could not be submitted.";
      return { ok: false, reason: deck.toast };
    } finally {
      deck.submitting = false;
      rerenderActiveModal();
      rerenderQuestSheetPanel();
    }
  }

  async function retryQuestCredit(claimId) {
    if (deck.submitting) return;
    const claim = loadClaims().find((row) => row.id === claimId);
    if (!claim?.questId) return;
    const quest = findQuestById(claim.questId);
    if (!quest) {
      deck.toast = "Load the quest in your quest list, then retry its credit.";
      rerenderActiveModal();
      return;
    }
    try {
      const service = window.GridWildIdentifyService;
      const pending = service
        .getQueue()
        .find((job) => String(job.input.observation.id) === String(claim.observationId));
      if (pending) {
        await service.retryQueuedIdentification(pending.id);
        return;
      }
      await service.enqueueIdentification({
        observation: { id: claim.observationId, uri: claim.observationUri },
        taxon: { id: claim.taxonId, name: claim.taxonName, label: claim.taxonCommonName },
        confidence: claim.confidence,
        quest
      });
      deck.toast = "Quest credit queued for retry.";
    } catch (error) {
      deck.toast = error.message;
    } finally {
      rerenderActiveModal();
      rerenderQuestSheetPanel();
    }
  }

  function findQuestById(id) {
    const key = String(id || "");
    if (!key) return null;
    const visible = window.GridWildQuests?.getVisibleQuests?.() || [];
    const local = window.GridWildQuests?.loadQuests?.() || [];
    return (
      [...visible, ...local].find((q) => String(q.id) === key || String(q.dbId || "") === key) ||
      null
    );
  }

  function isQueuedQuestFinished(quest) {
    if (!quest) return false;
    const current = findQuestById(questKey(quest));
    const stored = (window.__gwState?.quests || []).find(
      (row) => String(row.id) === questKey(quest)
    );
    const player = window.GridWildAPI?.getPlayerId?.();
    return (
      ["complete", "completed"].includes((current || quest).status) ||
      stored?.player_quests?.some(
        (row) => row.player_id === player && row.status === "completed"
      ) ||
      getQuestProgress(quest).claimed >= getQuestProgress(quest).target
    );
  }

  async function handleQueuedResult(input, result) {
    const owner = input.owner;
    const sameAccount = () =>
      owner.playerId === window.GridWildAPI?.getPlayerId?.() &&
      owner.sessionToken === window.GridWildAPI?.getSessionToken?.() &&
      Number(owner.inatUserId) === Number(window.GridWildINatAuth?.getUser?.()?.id);
    if (!sameAccount()) return;
    window.dispatchEvent(
      new CustomEvent("gwIdentificationClaimed", {
        detail: { claim: result.claim, quest: input.quest, observation: input.observation }
      })
    );
    // The worker awaits reward processing before it takes another job from this quest.
    const awaitingReward =
      input.quest && getQuestProgress(input.quest).claimed >= getQuestProgress(input.quest).target;
    const completed = await completeQuestIfReady(input.quest);
    if (!sameAccount()) return;
    if (!completed && !awaitingReward)
      deck.toast = `Submitted to iNaturalist: ${result.claim.taxonCommonName || result.claim.taxonName}.`;
    rerenderActiveModal();
    rerenderQuestSheetPanel();
  }

  function queueSummary() {
    const jobs = window.GridWildIdentifyService?.getQueue?.() || [];
    return {
      jobs,
      pending: jobs.filter((job) => ["queued", "processing"].includes(job.status)).length,
      failed: jobs.filter((job) => !["queued", "processing"].includes(job.status)).length
    };
  }

  function queuePanelHtml() {
    const { jobs } = queueSummary();
    if (!jobs.length) return "";
    return `<div class="gw-identify-queue" aria-label="Submission queue"><b>Submission queue</b>
      <p class="gw-muted">Keep GridWild open while queued IDs submit. Saved IDs resume when you return with the same account.</p>
      ${jobs
        .map(
          (job) => `<div class="gw-identify-queue-item">
        <a href="https://www.inaturalist.org/observations/${esc(job.input.observation.id)}" target="_blank" rel="noopener">Observation ${esc(job.input.observation.id)}</a>
        <span>${esc(job.input.taxon.label || job.input.taxon.name)} · ${esc(job.status === "processing" ? "Submitting…" : job.status === "queued" ? "Queued" : "Needs attention")}</span>
        ${job.error ? `<span>${esc(job.error)}</span>` : ""}
        ${!["queued", "processing"].includes(job.status) ? `<button class="gw-identify-foot-btn" type="button" data-gw-identify-retry-job="${esc(job.id)}">${job.status === "needs_confirmation" ? "Review replacement" : "Retry submission / credit"}</button>` : ""}
      </div>`
        )
        .join("")}</div>`;
  }

  async function retryQueueJob(id) {
    const job = window.GridWildIdentifyService.getQueue().find((row) => row.id === id);
    if (!job) return;
    const replacing = job.status === "needs_confirmation";
    if (
      replacing &&
      !confirm(
        `Replace your existing iNaturalist ID (${job.existingTaxon}) with ${job.input.taxon.label || job.input.taxon.name}?`
      )
    )
      return;
    try {
      await window.GridWildIdentifyService.retryQueuedIdentification(id, replacing);
    } catch (error) {
      deck.toast = error.message || "Could not save the retry. Please try again.";
      rerenderActiveModal();
    }
  }

  function observationImageHtml(obs) {
    if (obs?.photoUrl) {
      return `<img class="gw-identify-photo" src="${esc(obs.photoUrl)}" alt="Unknown iNaturalist observation" loading="lazy" decoding="async" draggable="false">`;
    }

    return `
      <div class="gw-identify-photo-placeholder" aria-hidden="true">
        <span>?</span>
      </div>
    `;
  }

  function currentPhotoKey() {
    const obs = currentObservation();
    return obs?.photoUrl ? `${obs.id}:${obs.photoUrl}` : "";
  }

  function destroyPhotoBinding(root) {
    photoBindings.get(root)?.controller.destroy();
    photoBindings.delete(root);
  }

  function bindPhotoGestures(root) {
    destroyPhotoBinding(root);
    const frame = root.querySelector(".gw-identify-photo-wrap");
    const img = root.querySelector(".gw-identify-photo");
    const gestures = window.GridWildPhotoGestures;
    if (!frame || !img || !gestures) return;
    const key = currentPhotoKey();
    if (photoView.key !== key) photoView = { key, transform: gestures.neutral() };
    const paint = () => {
      const t = photoView.transform;
      img.style.transform = `translate(${t.panX * 100}%,${t.panY * 100}%) rotate(${t.rotation}deg) scale(${t.zoom})`;
    };
    paint();
    const controller = gestures.bind(frame, {
      getTransform: () => photoView.transform,
      setTransform: (next) => {
        if (currentPhotoKey() === key) {
          photoView.transform = next;
          paint();
        }
      },
      isEnabled: () => !deck.loading && !deck.submitting && currentPhotoKey() === key,
      onInteractionChange: (active) => {
        if (
          !active &&
          photoRenderDeferred &&
          ![...photoBindings.values()].some((binding) => binding.controller.isActive())
        )
          rerenderActiveModal();
      }
    });
    photoBindings.set(root, { key, frame, controller });
  }

  function kingdomButtonHtml(taxon) {
    const selected = selectedTaxonId() === String(taxon.id);
    return `
      <button
        class="gw-identify-kingdom ${esc(taxon.className)} ${selected ? "is-selected" : ""}"
        type="button"
        data-gw-identify-taxon="${esc(taxon.key)}"
      >
        <span class="gw-identify-kingdom-mark" aria-hidden="true">${esc(taxon.label.slice(0, 1))}</span>
        <span class="gw-identify-kingdom-main">${esc(taxon.label)}</span>
        <span class="gw-identify-kingdom-sub">${esc(taxon.cue)}</span>
      </button>
    `;
  }

  function splitChildTaxaByShare() {
    const total = deck.childTaxa.reduce(
      (sum, taxon) => sum + Math.max(0, Number(taxon.observationsCount) || 0),
      0
    );

    if (total <= 0) {
      return { common: deck.childTaxa, muted: [], total };
    }

    return deck.childTaxa.reduce(
      (groups, taxon) => {
        const count = Math.max(0, Number(taxon.observationsCount) || 0);
        const bucket = count / total < MUTED_CHILD_TAXON_SHARE ? groups.muted : groups.common;
        bucket.push(taxon);
        return groups;
      },
      { common: [], muted: [], total }
    );
  }

  function childTaxonButtonHtml(taxon, options = {}) {
    const muted = options.muted === true;
    const rank = taxon.rank || taxon.scientificName || "";

    return `
      <button
        class="gw-identify-child ${muted ? "is-muted" : ""}"
        type="button"
        data-gw-identify-child="${esc(taxon.id)}"
      >
        ${
          taxon.defaultPhoto
            ? `<img src="${esc(taxon.defaultPhoto)}" alt="" loading="lazy" decoding="async">`
            : `<span class="gw-identify-child-fallback" aria-hidden="true">${esc(taxon.label.slice(0, 1))}</span>`
        }
        <span>
          <b>${esc(taxon.label)}</b>
          <small>${formatNum(taxon.observationsCount)} obs${rank ? ` - ${esc(rank)}` : ""}</small>
        </span>
      </button>
    `;
  }

  function childTaxaHtml() {
    const selected = deck.selectedTaxon;

    if (!selected?.id) {
      return `
        <div class="gw-identify-key-empty">
          <b>More Specific</b>
          <span>No taxon selected.</span>
        </div>
      `;
    }

    if (deck.childLoading) {
      return `
        <div class="gw-identify-key-empty">
          <b>${esc(selected.label)}</b>
          <span>Loading taxonomy...</span>
        </div>
      `;
    }

    if (!deck.childTaxa.length) {
      return `
        <div class="gw-identify-key-empty">
          <b>${esc(selected.label)}</b>
          <span>Use More Specific to load visual children.</span>
          <a href="https://www.inaturalist.org/taxa/${esc(selected.id)}" target="_blank" rel="noopener">Open taxonomy</a>
        </div>
      `;
    }

    const split = splitChildTaxaByShare();
    const hasMuted = split.muted.length > 0;

    return `
      <div class="gw-identify-key-head">
        <span>
          <b>${esc(selected.label)}</b>
          <small>${esc(selected.scientificName || "")}</small>
        </span>
        <a href="https://www.inaturalist.org/taxa/${esc(selected.id)}" target="_blank" rel="noopener">Open iNat</a>
      </div>

      <div class="gw-identify-child-grid">
        ${split.common.map((taxon) => childTaxonButtonHtml(taxon)).join("")}
        ${
          hasMuted
            ? `
          <button
            class="gw-identify-child-more"
            type="button"
            data-gw-identify-toggle-muted
            aria-expanded="${deck.showMutedChildTaxa ? "true" : "false"}"
          >
            ${deck.showMutedChildTaxa ? "Less" : "More..."}
          </button>
          ${
            deck.showMutedChildTaxa
              ? `
            <div class="gw-identify-child-muted-list">
              ${split.muted.map((taxon) => childTaxonButtonHtml(taxon, { muted: true })).join("")}
            </div>
          `
              : ""
          }
        `
            : ""
        }
      </div>
    `;
  }

  function confidenceButtonHtml(level) {
    const selected = deck.selectedConfidence === level.key;
    return `
      <button
        class="gw-identify-confidence ${selected ? "is-selected" : ""}"
        type="button"
        data-gw-identify-confidence="${esc(level.key)}"
      >
        ${esc(level.label)}
      </button>
    `;
  }

  function searchResultsHtml() {
    return deck.searchResults
      .map(
        (taxon) =>
          `<button class="gw-identify-child" type="button" data-gw-identify-search-taxon="${taxon.id}"><span><b>${esc(taxon.preferred_common_name || taxon.name)}</b><small>${esc(taxon.name)} · ${esc(taxon.rank || "")}</small></span></button>`
      )
      .join("");
  }

  function bindSearchResults(root) {
    root.querySelectorAll("[data-gw-identify-search-taxon]").forEach((button) => {
      button.onclick = () => {
        const taxon = deck.searchResults.find(
          (row) => String(row.id) === button.dataset.gwIdentifySearchTaxon
        );
        if (taxon) selectTaxon(taxon);
      };
    });
  }

  async function searchTaxa(query) {
    const sequence = ++searchSequence;
    const clean = String(query || "")
      .trim()
      .slice(0, 120);
    deck.searchQuery = clean;
    deck.searchResults = [];
    let message = clean.length < 2 ? "" : "Searching taxa…";
    function paint() {
      document.querySelectorAll("[data-gw-identify-search-results]").forEach((element) => {
        element.innerHTML = message
          ? `<div class="gw-muted">${esc(message)}</div>`
          : searchResultsHtml();
        bindSearchResults(element);
      });
    }
    paint();
    if (clean.length < 2) return [];
    try {
      const url = new URL("https://api.inaturalist.org/v1/taxa/autocomplete");
      url.searchParams.set("q", clean);
      url.searchParams.set("is_active", "true");
      url.searchParams.set("per_page", "8");
      const response = await fetch(url.toString());
      if (!response.ok) throw new Error("Could not search iNaturalist taxa. Try again.");
      const data = await response.json();
      if (sequence !== searchSequence) return [];
      deck.searchResults = (data.results || []).filter(
        (taxon) => Number.isSafeInteger(taxon.id) && taxon.id > 0
      );
      message = deck.searchResults.length ? "" : "No matching taxa found.";
    } catch (error) {
      if (sequence !== searchSequence) return [];
      message = error.message;
    }
    paint();
    return deck.searchResults;
  }

  function renderIdentifyBody(quest = activeQuest, options = {}) {
    const embedded = options.embedded === true;
    const obs = currentObservation();
    const progress = quest && isIdentificationQuest(quest) ? getQuestProgress(quest) : null;
    const skipped = obs && window.GridWildIdentificationEvidence?.hasSkippedObservation?.(obs);
    const queue = queueSummary();

    return `
      <div class="gw-identify-head">
        <div>
          <div class="gw-identify-kicker">iNaturalist Identify</div>
          <div class="gw-identify-title">${quest ? esc(quest.title || "Identify Quest") : "Identify Unknowns"}</div>
          <div class="gw-identify-sub">
            ${progress ? `${progress.claimed} / ${progress.target} IDs credited` : `${formatNum(deck.observations.length)} nearby unknowns`}
            <span>${esc(linkedAccountLabel())}</span>
          </div>
        </div>
        ${embedded ? "" : `<button class="gw-identify-close" type="button" aria-label="Close Identify">x</button>`}
      </div>

      <div class="gw-identify-workbench ${deck.loading ? "is-loading" : ""} ${deck.optionsOpen ? "options-open" : ""}">
        <section class="gw-identify-stage">
          ${
            deck.loading
              ? `<div class="gw-identify-empty">Loading nearby unknowns...</div>`
              : deck.error
                ? `<div class="gw-identify-empty">${esc(deck.error)}</div>`
                : obs
                  ? `
                    <div class="gw-identify-photo-wrap" tabindex="0" role="group" aria-label="Observation photo. Drag to pan, pinch to zoom, twist to rotate. Keyboard: arrows to pan, plus or minus to zoom, brackets to rotate, zero to reset.">
                      ${observationImageHtml(obs)}
                    </div>
                    <div class="gw-identify-obs-meta">
                      <span class="gw-identify-meta-detail">Unknown observation</span>
                      ${obs.taxon ? `<span class="gw-identify-meta-detail">Current ID: ${esc(obs.taxon.preferred_common_name || obs.taxon.name)}</span>` : ""}
                      ${skipped ? `<span class="gw-identify-meta-detail">Previously skipped</span>` : ""}
                      <span>${esc(compactDate(obs.observedOn || obs.createdAt))}</span>
                      ${obs.user ? `<span>@${esc(obs.user)}</span>` : ""}
                      ${obs.place ? `<span class="gw-identify-meta-detail">${esc(obs.place)}</span>` : ""}
                      <a href="${esc(obs.uri)}" target="_blank" rel="noopener">Open observation</a>
                    </div>
                  `
                  : emptyUnknownsHtml(quest)
          }
        </section>

        <section class="gw-identify-controls">
          <div class="gw-identify-kingdom-grid">
            ${TOP_LEVEL_KINGDOMS.map(kingdomButtonHtml).join("")}
          </div>

          <div class="gw-identify-actions">
            <button class="gw-identify-action secondary" type="button" data-gw-identify-skip ${deck.submitting || deck.loading || !obs ? "disabled" : ""}>Skip</button>
            <button class="gw-identify-action primary" type="button" data-gw-identify-submit ${deck.submitting || deck.loading || !deck.selectedTaxon || !obs ? "disabled" : ""}>${deck.submitting ? "Saving…" : "Submit to iNaturalist"}</button>
          </div>

          <div class="gw-identify-selection" role="status">${deck.selectedTaxon ? `Selected: <b>${esc(deck.selectedTaxon.label)}</b>` : "Choose a group or search for an ID."}</div>
          <div class="gw-identify-guidance gw-muted">Submit an ID you can support, or choose Skip. ${quest ? "Qualifying submissions earn quest credit immediately; no Research Grade wait." : "Your ID will be posted under your connected iNaturalist account."}</div>
          <button class="gw-identify-options-toggle gw-identify-action secondary" type="button" data-gw-identify-options aria-expanded="${deck.optionsOpen}">${deck.optionsOpen ? "Back to photo" : "Search & more options"}</button>

          <div class="gw-identify-toast" role="status" aria-live="polite"><span>${esc(deck.queueError || (queue.failed ? `${queue.failed} submission${queue.failed === 1 ? "" : "s"} need attention.` : queue.pending ? `${queue.pending} queued / submitting in background.` : deck.toast))}</span>${queue.jobs.length ? `<button type="button" class="gw-identify-queue-link" data-gw-identify-review>Review</button>` : ""}</div>
        </section>

        <section class="gw-identify-options-pane" aria-label="Identification options">
          ${queuePanelHtml()}
          <label class="gw-identify-search-label">Search for an identification
            <input type="search" data-gw-identify-taxon-search value="${esc(deck.searchQuery)}" placeholder="Common or scientific name" autocomplete="off" ${deck.submitting ? "disabled" : ""}>
          </label>
          <div class="gw-identify-child-grid" data-gw-identify-search-results>${searchResultsHtml()}</div>
          <button class="gw-identify-action secondary" type="button" data-gw-identify-more ${deck.submitting || !deck.selectedTaxon ? "disabled" : ""}>More Specific</button>
          <aside class="gw-identify-key-pane">
          ${childTaxaHtml()}
          </aside>

      <div class="gw-identify-foot">
        <button class="gw-identify-foot-btn" type="button" data-gw-identify-refresh ${deck.submitting || deck.loading ? "disabled" : ""}>
          Refresh Unknowns
        </button>
        ${deck.hasMore ? `<button class="gw-identify-foot-btn" type="button" data-gw-identify-next-page ${deck.submitting || deck.loading ? "disabled" : ""}>Load more unknowns</button>` : ""}
        ${
          embedded
            ? ""
            : `
          <button class="gw-identify-foot-btn" type="button" data-gw-duo-classroom-open onclick="event.preventDefault(); event.stopPropagation(); window.GridWildDuoClassroom && window.GridWildDuoClassroom.open(); return false;">
            Duo Classroom
          </button>
          <button class="gw-identify-foot-btn" type="button" data-gw-classloop-open onclick="event.preventDefault(); event.stopPropagation(); window.GridWildClassroomLoop && window.GridWildClassroomLoop.open(); return false;">
            Classroom
          </button>
          <button class="gw-identify-foot-btn" type="button" data-gw-classroom-open onclick="event.preventDefault(); event.stopPropagation(); window.GridWildClassroom && window.GridWildClassroom.open(); return false;">
            Old Classroom
          </button>
        `
        }
      </div>
        </section>
      </div>
    `;
  }

  function bindIdentifyModal(root, quest, options = {}) {
    bindPhotoGestures(root);
    root.querySelector("[data-gw-identify-review]")?.addEventListener("click", () => {
      deck.optionsOpen = true;
      rerenderActiveModal();
      root.querySelector(".gw-identify-queue")?.scrollIntoView({ block: "nearest" });
    });
    root
      .querySelectorAll("[data-gw-identify-retry-job]")
      .forEach((button) =>
        button.addEventListener("click", () => retryQueueJob(button.dataset.gwIdentifyRetryJob))
      );
    root.querySelector("[data-gw-identify-options]")?.addEventListener("click", () => {
      deck.optionsOpen = !deck.optionsOpen;
      rerenderActiveModal();
      root.querySelector("[data-gw-identify-options]")?.focus();
    });
    root.querySelector("[data-gw-identify-taxon-search]")?.addEventListener("input", (event) => {
      const query = event.target.value;
      deck.searchQuery = query;
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => searchTaxa(query), 300);
    });
    bindSearchResults(root);
    root.querySelectorAll("[data-gw-identify-next-page]").forEach((button) =>
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        fetchUnknownObservations({ quest, nextPage: true });
      })
    );
    root.querySelector("[data-gw-identify-expand]")?.addEventListener("click", (event) => {
      event.stopPropagation();
      const radiusKm = nextSearchRadius();
      if (canExpandUnknownSearch(quest) && radiusKm)
        fetchUnknownObservations({ quest, radiusKm, fix: deck.searchFix || getGpsFix() });
    });
    if (options.embedded !== true) {
      const close = () => {
        destroyPhotoBinding(root);
        root.remove();
        if (activeModal === root) activeModal = null;
      };
      root.querySelector(".gw-identify-close")?.addEventListener("click", close);
      root.onclick = (evt) => {
        if (evt.target === root) close();
      };
    }

    root.querySelectorAll("[data-gw-identify-taxon]").forEach((btn) => {
      btn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        const taxon = KINGDOMS.find((k) => k.key === btn.dataset.gwIdentifyTaxon);
        if (taxon) selectTaxon(taxon);
      });
    });

    root.querySelectorAll("[data-gw-identify-child]").forEach((btn) => {
      btn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        const taxon = deck.childTaxa.find(
          (t) => String(t.id) === String(btn.dataset.gwIdentifyChild)
        );
        if (taxon) selectTaxon(taxon);
      });
    });

    root.querySelector("[data-gw-identify-toggle-muted]")?.addEventListener("click", (evt) => {
      evt.stopPropagation();
      deck.showMutedChildTaxa = !deck.showMutedChildTaxa;
      rerenderActiveModal();
    });

    root.querySelectorAll("[data-gw-identify-confidence]").forEach((btn) => {
      btn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        deck.selectedConfidence = btn.dataset.gwIdentifyConfidence || "coarse";
        rerenderActiveModal();
      });
    });

    root.querySelector("[data-gw-identify-skip]")?.addEventListener("click", (evt) => {
      evt.stopPropagation();
      skipCurrentObservation("uncertain", quest);
    });

    root.querySelector("[data-gw-identify-submit]")?.addEventListener("click", (evt) => {
      evt.stopPropagation();
      submitIdentificationClaim(quest);
    });

    root.querySelector("[data-gw-identify-more]")?.addEventListener("click", (evt) => {
      evt.stopPropagation();
      loadChildTaxa();
    });

    root.querySelectorAll("[data-gw-identify-refresh]").forEach((button) =>
      button.addEventListener("click", (evt) => {
        evt.stopPropagation();
        fetchUnknownObservations({ quest });
      })
    );
  }

  function rerenderEmbeddedPanes() {
    embeddedMounts.forEach((mount) => {
      if (!mount?.isConnected) {
        destroyPhotoBinding(mount);
        embeddedMounts.delete(mount);
        return;
      }
      const quest = mount.__gwIdentifyQuest || null;
      destroyPhotoBinding(mount);
      mount.innerHTML = renderIdentifyBody(quest, { embedded: true });
      bindIdentifyModal(mount, quest, { embedded: true });
    });
  }

  function rerenderActiveModal() {
    for (const [root, binding] of photoBindings)
      if (!binding.frame.isConnected) destroyPhotoBinding(root);
    // Let an in-progress pinch finish before a background upload replaces its DOM.
    if (
      !deck.loading &&
      [...photoBindings.values()].some(
        (binding) => binding.key === currentPhotoKey() && binding.controller.isActive()
      )
    ) {
      photoRenderDeferred = true;
      return;
    }
    photoRenderDeferred = false;
    const search = document.activeElement?.matches?.("[data-gw-identify-taxon-search]")
      ? document.activeElement
      : null;
    const searchRoot = search?.closest(".gw-identify-modal, .gw-identify-embed-mount");
    const selection = search ? [search.selectionStart, search.selectionEnd] : null;
    if (activeModal?.isConnected) {
      const card = activeModal.querySelector(".gw-identify-modal");
      if (card) {
        destroyPhotoBinding(activeModal);
        card.innerHTML = renderIdentifyBody(activeQuest);
        bindIdentifyModal(activeModal, activeQuest);
      }
    }
    rerenderEmbeddedPanes();
    if (searchRoot && selection) {
      const replacement = searchRoot.querySelector("[data-gw-identify-taxon-search]");
      replacement?.focus({ preventScroll: true });
      // Search inputs do not support setSelectionRange in every browser.
      if (selection[0] !== null) replacement?.setSelectionRange?.(...selection);
    }
  }

  function mountEmbeddedPane(target, options = {}) {
    const mount = typeof target === "string" ? document.querySelector(target) : target;
    if (!mount) return null;

    injectStyles();
    mount.__gwIdentifyQuest = options.quest || null;
    mount.classList.add("gw-identify-embed-mount");
    embeddedMounts.add(mount);
    mount.innerHTML = renderIdentifyBody(mount.__gwIdentifyQuest, { embedded: true });
    bindIdentifyModal(mount, mount.__gwIdentifyQuest, { embedded: true });

    if (options.fetch !== false && shouldFetchForQuest(mount.__gwIdentifyQuest)) {
      fetchUnknownObservations({ quest: mount.__gwIdentifyQuest });
    }

    return {
      destroy() {
        destroyPhotoBinding(mount);
        embeddedMounts.delete(mount);
        mount.innerHTML = "";
      }
    };
  }

  function openIdentifyDialog(quest = null) {
    if (deck.submitting) return;
    deck.optionsOpen = false;
    activeQuest = quest || null;
    document.querySelectorAll(".gw-identify-backdrop").forEach((el) => {
      destroyPhotoBinding(el);
      el.remove();
    });

    const root = document.createElement("div");
    root.className = "gw-identify-backdrop";
    root.innerHTML = `
      <div class="gw-identify-modal">
        ${renderIdentifyBody(activeQuest)}
      </div>
    `;

    activeModal = root;
    document.body.appendChild(root);
    bindIdentifyModal(root, activeQuest);

    if (shouldFetchForQuest(activeQuest)) {
      fetchUnknownObservations({ quest: activeQuest });
    }
  }

  function renderQuestSheetPanel() {
    const claims = loadClaims().filter((claim) => !claim.mocked && claim.externalId);
    const pending = claims.filter((claim) => claim.questId && !claim.serverSynced);
    const skips = loadSkips();
    const linked = isLinkedAccount();
    const count = deck.observations.length;
    const latest = claims[0];

    return `
      <div class="gw-card gw-identify-sheet-card" id="gwIdentifySheetPanel">
        <div class="gw-identify-sheet-head">
          <div>
            <div class="gw-card-title">Identify Unknowns</div>
            <div class="gw-identify-sheet-sub">
              ${count ? `${formatNum(count)} nearby unknowns loaded` : "Nearby unknowns ready to load"}
            </div>
          </div>
          <span class="gw-identify-account-pill ${linked ? "is-linked" : ""}">
            ${esc(linked ? "Linked" : "Needs iNat")}
          </span>
        </div>

        <div class="gw-identify-sheet-stats">
          <span>
            <b>${formatNum(claims.length)}</b>
            <small>IDs submitted</small>
          </span>
          <span>
            <b>${formatNum(skips.length)}</b>
            <small>Skipped</small>
          </span>
          <span>
            <b>${deck.lastFetchAt ? compactDate(deck.lastFetchAt) : "--"}</b>
            <small>Loaded</small>
          </span>
        </div>

        ${
          latest
            ? `
          <div class="gw-identify-latest">
            Last ID: ${esc(latest.taxonCommonName || latest.taxonName || "taxon")}
          </div>
        `
            : ""
        }

        <div class="gw-identify-sheet-actions">
          <button class="gw-mini-btn" type="button" data-gw-identify-open>
            Open Identify
          </button>
          <button class="gw-mini-btn" type="button" data-gw-duo-classroom-open onclick="event.preventDefault(); event.stopPropagation(); window.GridWildDuoClassroom && window.GridWildDuoClassroom.open(); return false;">
            Duo Classroom
          </button>
          <button class="gw-mini-btn" type="button" data-gw-classloop-open onclick="event.preventDefault(); event.stopPropagation(); window.GridWildClassroomLoop && window.GridWildClassroomLoop.open(); return false;">
            Classroom
          </button>
          <button class="gw-mini-btn" type="button" data-gw-classroom-open onclick="event.preventDefault(); event.stopPropagation(); window.GridWildClassroom && window.GridWildClassroom.open(); return false;">
            Old Classroom
          </button>
        </div>
        ${
          pending.length
            ? `<div class="gw-identify-latest" role="status">${pending.length} submitted ID(s) awaiting quest credit.${pending
                .slice(0, 3)
                .map(
                  (claim) =>
                    `<div><button class="gw-mini-btn" type="button" data-gw-identify-retry-claim="${esc(claim.id)}" ${deck.submitting ? "disabled" : ""}>Retry credit: ${esc(claim.taxonCommonName || claim.taxonName)}</button></div>`
                )
                .join("")}</div>`
            : ""
        }
      </div>
    `;
  }

  function rerenderQuestSheetPanel() {
    const panel = document.getElementById("gwIdentifySheetPanel");
    if (!panel) return;
    panel.outerHTML = renderQuestSheetPanel();
  }

  function renderQuestEvidencePanel(quest) {
    const progress = getQuestProgress(quest);
    const claims = getClaimedForQuest(quest);

    return `
      <div class="gw-identify-evidence-panel" id="gwIdentifyEvidencePanel">
        <div class="gw-identify-evidence-head">
          <div>
            <div class="gw-identify-evidence-title">Identification Evidence</div>
            <div class="gw-muted" style="font-size:11px;">
              ${progress.claimed} / ${progress.target} IDs credited · no Research Grade wait
            </div>
          </div>
          <button
            class="gw-quest-btn secondary"
            type="button"
            data-gw-identify-open
            data-quest-id="${esc(questKey(quest))}"
          >
            Open Identify
          </button>
        </div>

        <div class="gw-quest-progressbar">
          <div style="width:${Math.min(100, (100 * progress.claimed) / Math.max(1, progress.target))}%;"></div>
        </div>

        ${
          claims.length
            ? `<div class="gw-list" style="margin-top:10px;">
                ${claims
                  .slice(0, 6)
                  .map(
                    (claim) => `
                  <div class="gw-rowline">
                    <span style="min-width:0;">
                      <span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                        ${esc(claim.taxonCommonName || claim.taxonName || "Identification")}
                      </span>
                      <span class="gw-muted" style="font-size:11px;">
                        Obs ${esc(claim.observationId)} - ${esc(compactDate(claim.claimedAt))}
                      </span>
                    </span>
                    <span class="gw-evidence-badge claimed">ID</span>
                  </div>
                `
                  )
                  .join("")}
              </div>`
            : `<div class="gw-muted" style="font-size:12px;margin-top:10px;">No identification claims yet.</div>`
        }
      </div>
    `;
  }

  function openAccountGateDialog(resolve, options = {}) {
    document.querySelectorAll(".gw-identify-account-backdrop").forEach((el) => el.remove());

    const root = document.createElement("div");
    root.className = "gw-identify-account-backdrop";
    root.innerHTML = `
      <div class="gw-identify-account-modal">
        <div class="gw-identify-kicker">iNaturalist Account</div>
        <div class="gw-identify-title">Account link required</div>
        <div class="gw-identify-account-copy">
          Identification quests need an iNaturalist account before they can be accepted or completed.
        </div>
        <div class="gw-identify-account-actions">
          <a class="gw-identify-foot-btn" href="https://www.inaturalist.org/signup" target="_blank" rel="noopener">Create</a>
          <button class="gw-identify-action primary" type="button" data-gw-identify-connect>Connect iNaturalist</button>
          <button class="gw-identify-action secondary" type="button" data-gw-identify-cancel-link>Cancel</button>
        </div>
      </div>
    `;

    const finish = (value) => {
      root.remove();
      accountGatePromise = null;
      resolve(value);
      rerenderActiveModal();
      rerenderQuestSheetPanel();
    };

    root.querySelector("[data-gw-identify-connect]")?.addEventListener("click", async () => {
      try {
        await window.GridWildINatAuth.connect();
      } catch (error) {
        alert(error.message);
      }
    });

    root
      .querySelector("[data-gw-identify-cancel-link]")
      ?.addEventListener("click", () => finish(false));
    root.addEventListener("click", (evt) => {
      if (evt.target === root) finish(false);
    });

    document.body.appendChild(root);

    if (options.reason === "accept") {
      root.querySelector("[data-gw-identify-connect]")?.focus();
    }
  }

  async function ensureLinkedAccount(options = {}) {
    try {
      await window.GridWildINatAuth?.refresh?.();
    } catch (error) {
      if (error.status !== 401) throw error;
    }
    if (isLinkedAccount()) return Promise.resolve(true);
    if (accountGatePromise) return accountGatePromise;

    accountGatePromise = new Promise((resolve) => {
      openAccountGateDialog(resolve, options);
    });

    return accountGatePromise;
  }

  function injectStyles() {
    if (document.getElementById("gwIdentifyStyles")) return;

    const style = document.createElement("style");
    style.id = "gwIdentifyStyles";
    style.textContent = `
      .gw-identify-search-label { display:block; font-size:12px; margin-bottom:10px; }
      .gw-identify-search-label input { display:block; box-sizing:border-box; width:100%; padding:9px; margin-top:5px; border-radius:8px; border:1px solid rgba(215,183,116,0.4); background:rgba(0,0,0,0.2); color:inherit; }
      .gw-identify-action:disabled, .gw-identify-foot-btn:disabled { opacity:0.5; cursor:default; }
      .gw-identify-sheet-card,
      .gw-identify-evidence-panel {
        border-color: rgba(118, 231, 191, 0.28);
        background:
          linear-gradient(180deg, rgba(18, 42, 38, 0.78), rgba(29, 24, 20, 0.72));
      }

      .gw-identify-sheet-head,
      .gw-identify-evidence-head,
      .gw-identify-head,
      .gw-identify-foot,
      .gw-identify-account-actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .gw-identify-sheet-sub,
      .gw-identify-sub {
        margin-top: 3px;
        color: rgba(239,230,211,0.68);
        font-size: 12px;
      }

      .gw-identify-sub {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }

      .gw-identify-account-pill {
        display: inline-flex;
        align-items: center;
        min-height: 24px;
        padding: 3px 8px;
        border-radius: 999px;
        color: #ffd8d2;
        background: rgba(170,55,45,0.20);
        border: 1px solid rgba(255,130,110,0.30);
        font-size: 10px;
        font-weight: 950;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        white-space: nowrap;
      }

      .gw-identify-account-pill.is-linked {
        color: #9ee6bd;
        background: rgba(80,220,140,0.10);
        border-color: rgba(80,220,140,0.28);
      }

      .gw-identify-sheet-stats {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        margin: 12px 0 10px;
      }

      .gw-identify-sheet-stats span {
        min-width: 0;
        padding: 9px;
        border-radius: 8px;
        border: 1px solid rgba(240,209,138,0.16);
        background: rgba(255,255,255,0.06);
      }

      .gw-identify-sheet-stats b,
      .gw-identify-sheet-stats small {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-identify-sheet-stats b {
        color: #f0d18a;
        font-size: 14px;
      }

      .gw-identify-sheet-stats small,
      .gw-identify-latest {
        color: rgba(239,230,211,0.62);
        font-size: 11px;
      }

      .gw-identify-sheet-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }

      .gw-identify-backdrop,
      .gw-identify-account-backdrop {
        position: fixed;
        inset: 0;
        z-index: 99998;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 14px;
        background: rgba(8, 12, 10, 0.72);
        box-sizing: border-box;
      }

      .gw-identify-modal,
      .gw-identify-account-modal {
        width: min(1120px, 96vw);
        max-height: 92vh;
        overflow: hidden;
        color: #efe6d3;
        border-radius: 20px;
        border: 1px solid rgba(118, 231, 191, 0.42);
        background:
          radial-gradient(circle at 10% 0%, rgba(118,231,191,0.13), transparent 34%),
          linear-gradient(180deg, rgba(34,38,31,0.99), rgba(15,18,16,0.99));
        box-shadow: 0 24px 80px rgba(0,0,0,0.6);
        box-sizing: border-box;
      }

      .gw-identify-modal {
        position: relative;
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        gap: 12px;
        height: min(760px, 92vh);
        padding: 14px;
      }

      .gw-identify-embed-mount {
        min-height: 560px;
        height: 100%;
        color: #efe6d3;
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        gap: 12px;
      }

      .gw-identify-account-modal {
        width: min(520px, 94vw);
        padding: 18px;
      }

      .gw-identify-kicker {
        color: #9ff0ce;
        font-size: 10px;
        font-weight: 950;
        letter-spacing: 0.14em;
        text-transform: uppercase;
      }

      .gw-identify-title {
        margin-top: 3px;
        color: #f0d18a;
        font-size: 20px;
        font-weight: 950;
        line-height: 1.12;
      }

      .gw-identify-close {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        border: 1px solid rgba(215,183,116,0.35);
        color: #f0d18a;
        background: rgba(255,255,255,0.06);
        font-size: 17px;
        font-weight: 900;
        cursor: pointer;
      }

      .gw-identify-workbench {
        position: relative;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(0, 1.05fr) minmax(260px, 0.95fr) minmax(250px, 0.72fr);
        gap: 12px;
      }

      .gw-identify-stage,
      .gw-identify-controls,
      .gw-identify-key-pane {
        min-height: 0;
        overflow: hidden;
        border: 1px solid rgba(215,183,116,0.18);
        border-radius: 14px;
        background: rgba(0,0,0,0.16);
      }

      .gw-identify-stage {
        display: grid;
        grid-template-rows: minmax(0, 1fr) auto;
      }

      .gw-identify-photo-wrap {
        min-height: 0;
        overflow: hidden;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
        cursor: grab;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0,0,0,0.2);
      }

      .gw-identify-photo {
        pointer-events: none;
        transform-origin: center;
        will-change: transform;
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
      }

      .gw-identify-photo-placeholder,
      .gw-identify-empty {
        min-height: 260px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: rgba(239,230,211,0.68);
        font-size: 13px;
        text-align: center;
        padding: 18px;
      }

      .gw-identify-photo-placeholder span {
        width: 82px;
        height: 82px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: #f0d18a;
        border: 2px solid rgba(240,209,138,0.28);
        font-size: 46px;
        font-weight: 950;
      }

      .gw-identify-search-empty { flex-direction: column; gap: 14px; }

      .gw-identify-obs-meta {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        align-items: center;
        padding: 10px;
        color: rgba(239,230,211,0.72);
        font-size: 11px;
      }

      .gw-identify-obs-meta span,
      .gw-identify-obs-meta a {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-identify-obs-meta a,
      .gw-identify-key-head a,
      .gw-identify-key-empty a {
        color: #9ff0ce;
        text-decoration: none;
        font-weight: 900;
      }

      .gw-identify-controls {
        display: grid;
        grid-template-rows: none;
        grid-auto-rows: max-content;
        align-content: start;
        overflow-y: auto;
        gap: 10px;
        padding: 10px;
      }

      .gw-identify-options-pane {
        min-height: 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
        overflow-y: auto;
        padding: 10px;
        border: 1px solid rgba(215,183,116,0.18);
        border-radius: 14px;
        background: #17201a;
      }

      .gw-identify-options-toggle { display: none; }
      .gw-identify-selection, .gw-identify-guidance { font-size: 12px; }

      .gw-identify-kingdom-grid {
        min-height: 0;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .gw-identify-kingdom {
        min-width: 0;
        min-height: 86px;
        display: grid;
        grid-template-columns: 44px minmax(0, 1fr);
        grid-template-rows: auto auto;
        align-items: center;
        column-gap: 8px;
        padding: 10px;
        border-radius: 8px;
        border: 2px solid rgba(255,255,255,0.10);
        color: #10251d;
        cursor: pointer;
        text-align: left;
        box-shadow: inset 0 -12px 0 rgba(0,0,0,0.06);
      }

      .gw-identify-kingdom.animal { background: #f7c66f; }
      .gw-identify-kingdom.plant { background: #8ee09d; }
      .gw-identify-kingdom.fungi { background: #d7b0ff; }
      .gw-identify-kingdom.protozoa { background: #8fd7ff; }
      .gw-identify-kingdom.chromista { background: #ffb38f; }

      .gw-identify-kingdom.is-selected {
        border-color: #fff6d5;
        box-shadow:
          0 0 0 3px rgba(255,246,213,0.24),
          inset 0 -12px 0 rgba(0,0,0,0.06);
      }

      .gw-identify-kingdom-mark {
        grid-row: 1 / span 2;
        width: 42px;
        height: 42px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: rgba(255,255,255,0.55);
        color: rgba(0,0,0,0.58);
        font-size: 22px;
        font-weight: 950;
      }

      .gw-identify-kingdom-main,
      .gw-identify-kingdom-sub {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .gw-identify-kingdom-main {
        font-size: 16px;
        font-weight: 950;
        white-space: nowrap;
      }

      .gw-identify-kingdom-sub {
        color: rgba(0,0,0,0.68);
        font-size: 11px;
        line-height: 1.2;
      }

      .gw-identify-actions {
        display: grid;
        grid-template-columns: 0.75fr 1.5fr;
        gap: 8px;
      }

      .gw-identify-confidence-row {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }

      .gw-identify-confidence {
        min-width: 0;
        min-height: 30px;
        border-radius: 8px;
        border: 1px solid rgba(215,183,116,0.22);
        color: rgba(239,230,211,0.74);
        background: rgba(255,255,255,0.06);
        font-size: 11px;
        font-weight: 950;
        cursor: pointer;
      }

      .gw-identify-confidence.is-selected {
        color: #10251d;
        background: #9ff0ce;
        border-color: rgba(255,255,255,0.48);
      }

      .gw-identify-action,
      .gw-identify-foot-btn {
        min-height: 38px;
        border-radius: 8px;
        border: 1px solid rgba(215,183,116,0.28);
        padding: 8px 10px;
        font-size: 12px;
        font-weight: 950;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
      }

      .gw-identify-action.primary {
        color: #10251d;
        background: linear-gradient(180deg, #ffe082, #d7b774);
      }

      .gw-identify-action.secondary,
      .gw-identify-foot-btn {
        color: #f0d18a;
        background: rgba(255,255,255,0.07);
      }

      .gw-identify-toast {
        height: 48px;
        min-height: 48px;
        box-sizing: border-box;
        overflow-y: auto;
        display: flex;
        gap: 8px;
        align-items: center;
        padding: 7px 9px;
        border-radius: 8px;
        color: #9ff0ce;
        background: rgba(118,231,191,0.10);
        border: 1px solid rgba(118,231,191,0.22);
        font-size: 12px;
        font-weight: 850;
      }

      .gw-identify-toast > span { flex: 1; min-width: 0; }
      .gw-identify-queue-link { flex: 0 0 auto; color: inherit; border: 1px solid currentColor; border-radius: 6px; background: transparent; padding: 4px 6px; cursor: pointer; }
      .gw-identify-queue-item { display: grid; gap: 6px; padding: 10px 0; border-bottom: 1px solid #ffffff26; font-size: 12px; }

      .gw-identify-key-pane {
        flex: 1 0 auto;
        padding: 0;
        border: 0;
        background: none;
        overflow: visible;
      }

      .gw-identify-key-empty {
        min-height: 100%;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 6px;
        color: rgba(239,230,211,0.62);
        font-size: 12px;
      }

      .gw-identify-key-empty b,
      .gw-identify-key-head b {
        color: #f0d18a;
        font-size: 13px;
      }

      .gw-identify-key-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
      }

      .gw-identify-key-head span,
      .gw-identify-key-head small {
        display: block;
        min-width: 0;
      }

      .gw-identify-key-head small {
        margin-top: 2px;
        color: rgba(239,230,211,0.58);
        font-size: 11px;
      }

      .gw-identify-child-grid {
        display: grid;
        gap: 8px;
      }

      .gw-identify-child-muted-list {
        display: grid;
        gap: 6px;
      }

      .gw-identify-child {
        min-width: 0;
        display: grid;
        grid-template-columns: 52px minmax(0, 1fr);
        gap: 8px;
        align-items: center;
        min-height: 62px;
        padding: 7px;
        border-radius: 8px;
        border: 1px solid rgba(215,183,116,0.18);
        color: #efe6d3;
        background: rgba(255,255,255,0.06);
        text-align: left;
        cursor: pointer;
      }

      .gw-identify-child.is-muted {
        grid-template-columns: 38px minmax(0, 1fr);
        min-height: 48px;
        padding: 5px 7px;
        color: rgba(239,230,211,0.58);
        background: rgba(255,255,255,0.035);
        border-color: rgba(215,183,116,0.12);
      }

      .gw-identify-child img,
      .gw-identify-child-fallback {
        width: 52px;
        height: 52px;
        border-radius: 8px;
        object-fit: cover;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: rgba(240,209,138,0.12);
        color: #f0d18a;
        font-weight: 950;
      }

      .gw-identify-child.is-muted img,
      .gw-identify-child.is-muted .gw-identify-child-fallback {
        width: 38px;
        height: 38px;
        border-radius: 7px;
        opacity: 0.68;
        filter: saturate(0.7);
      }

      .gw-identify-child b,
      .gw-identify-child small {
        display: block;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-identify-child b {
        font-size: 12px;
      }

      .gw-identify-child small {
        color: rgba(239,230,211,0.58);
        font-size: 11px;
        margin-top: 2px;
      }

      .gw-identify-child.is-muted b {
        color: rgba(239,230,211,0.68);
        font-size: 11px;
      }

      .gw-identify-child.is-muted small {
        color: rgba(239,230,211,0.44);
        font-size: 10px;
      }

      .gw-identify-child-more {
        min-width: 0;
        min-height: 34px;
        border-radius: 8px;
        border: 1px solid rgba(215,183,116,0.20);
        color: rgba(240,209,138,0.88);
        background: rgba(255,255,255,0.055);
        font-size: 12px;
        font-weight: 950;
        cursor: pointer;
      }

      .gw-identify-foot {
        flex-wrap: wrap;
        justify-content: flex-start;
        padding-top: 2px;
      }

      .gw-identify-evidence-panel {
        margin-top: 14px;
        padding: 12px;
        border-radius: 18px;
        border: 1px solid rgba(118,231,191,0.24);
      }

      .gw-identify-evidence-title {
        color: #9ff0ce;
        font-size: 13px;
        font-weight: 950;
      }

      .gw-identify-account-copy {
        margin: 10px 0 14px;
        color: rgba(239,230,211,0.72);
        font-size: 13px;
        line-height: 1.35;
      }

      .gw-identify-account-label {
        display: grid;
        gap: 6px;
        color: rgba(239,230,211,0.74);
        font-size: 12px;
        font-weight: 900;
      }

      .gw-identify-account-label input {
        width: 100%;
        box-sizing: border-box;
        border-radius: 10px;
        border: 1px solid rgba(215,183,116,0.28);
        background: rgba(255,255,255,0.08);
        color: #efe6d3;
        padding: 10px 11px;
        font: inherit;
      }

      .gw-identify-account-actions {
        flex-wrap: wrap;
        margin-top: 14px;
      }

      @media (max-width: 920px) {
        .gw-identify-backdrop {
          align-items: stretch;
          justify-content: center;
          padding: 10px;
        }

        .gw-identify-modal {
          width: min(620px, 100%);
          display: flex;
          flex-direction: column;
          height: calc(100vh - 20px);
          height: calc(100dvh - 20px);
          max-height: calc(100vh - 20px);
          max-height: calc(100dvh - 20px);
          gap: 8px;
        }

        .gw-identify-embed-mount {
          min-height: 0;
          height: min(720px, calc(100dvh - 120px));
          gap: 8px;
        }

        .gw-identify-head,
        .gw-identify-foot {
          flex: 0 0 auto;
        }

        .gw-identify-workbench {
          flex: 1 1 auto;
          min-height: 0;
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          grid-template-rows: minmax(0, 1fr) auto;
          gap: 8px;
          overflow: hidden;
        }

        .gw-identify-stage {
          grid-area: 1 / 1;
          min-height: 0;
          grid-template-rows: minmax(0, 1fr) auto;
        }

        .gw-identify-photo-wrap {
          min-height: 0;
          overflow: hidden;
        }

        .gw-identify-photo-placeholder,
        .gw-identify-empty {
          min-height: 0;
        }

        .gw-identify-empty { grid-row: 1 / -1; }

        .gw-identify-obs-meta {
          flex-wrap: nowrap;
          gap: 8px;
          padding: 6px 8px;
        }

        .gw-identify-obs-meta .gw-identify-meta-detail { display: none; }
        .gw-identify-obs-meta a { flex-shrink: 0; margin-left: auto; }

        .gw-identify-options-pane {
          display: none;
          grid-area: 1 / 1;
          z-index: 1;
          overscroll-behavior: contain;
        }

        .gw-identify-workbench.options-open .gw-identify-options-pane { display: flex; }

        .gw-identify-options-toggle {
          display: inline-flex;
          min-height: 36px;
          padding: 6px 8px;
        }

        .gw-identify-controls {
          grid-area: 2 / 1;
          gap: 6px;
          padding: 8px;
          overflow: visible;
        }

        .gw-identify-kingdom-grid {
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 6px;
        }

        .gw-identify-kingdom {
          min-height: 48px;
          display: flex;
          justify-content: center;
          padding: 8px 4px;
          text-align: center;
          box-shadow: none;
        }

        .gw-identify-kingdom-mark,
        .gw-identify-kingdom-sub,
        .gw-identify-guidance { display: none; }

        .gw-identify-kingdom-main { font-size: 14px; }
        .gw-identify-actions { gap: 6px; }
        .gw-identify-actions .gw-identify-action { min-height: 44px; }

        .gw-identify-selection {
          order: -1;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 11px;
          line-height: 16px;
        }

        .gw-identify-toast {
          height: 42px;
          min-height: 42px;
          max-height: 48px;
          overflow-y: auto;
          box-sizing: border-box;
          padding: 5px 8px;
          font-size: 11px;
          flex-shrink: 0;
        }
      }

      @media (max-width: 520px) {
        .gw-identify-backdrop {
          padding: 0;
        }

        .gw-identify-modal {
          width: 100vw;
          height: 100vh;
          height: 100dvh;
          max-height: 100vh;
          max-height: 100dvh;
          min-height: 0;
          border-radius: 0;
          border-left: 0;
          border-right: 0;
          padding: max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));
        }

        .gw-identify-foot,
        .gw-identify-evidence-head {
          align-items: stretch;
          flex-direction: column;
        }

        .gw-identify-head {
          align-items: flex-start;
          padding-right: 42px;
          box-sizing: border-box;
        }

        .gw-identify-title {
          font-size: 18px;
          max-height: 40px;
          overflow: hidden;
        }

        .gw-identify-kicker { display: none; }
        .gw-identify-sub { font-size: 11px; gap: 4px 8px; }

        .gw-identify-close {
          position: absolute;
          top: 10px;
          right: 10px;
          width: 34px;
          height: 34px;
        }

        .gw-identify-sheet-stats {
          gap: 6px;
        }

        .gw-identify-sheet-stats span { padding: 8px 6px; }
        .gw-identify-sheet-stats small { font-size: 10px; }
      }

      @media (min-width: 521px) and (max-width: 920px) and (max-height: 500px) {
        .gw-identify-workbench {
          grid-template-columns: minmax(0, 1fr) minmax(250px, 0.8fr);
          grid-template-rows: minmax(0, 1fr);
        }

        .gw-identify-controls {
          grid-area: 1 / 2;
          align-self: end;
        }
      }
    `;

    document.head.appendChild(style);
  }

  document.addEventListener("click", (evt) => {
    const retryButton = evt.target.closest("[data-gw-identify-retry-claim]");
    if (retryButton) {
      evt.preventDefault();
      evt.stopPropagation();
      retryQuestCredit(retryButton.dataset.gwIdentifyRetryClaim);
      return;
    }
    const openBtn = evt.target.closest("[data-gw-identify-open]");
    if (openBtn) {
      evt.preventDefault();
      evt.stopPropagation();
      openIdentifyDialog(findQuestById(openBtn.dataset.questId));
      return;
    }

    const refreshBtn = evt.target.closest("[data-gw-identify-refresh]");
    if (refreshBtn) {
      evt.preventDefault();
      evt.stopPropagation();
      fetchUnknownObservations();
      return;
    }
  });

  document.addEventListener("keydown", (evt) => {
    if (!activeModal?.isConnected) return;
    if (document.querySelector(".gw-identify-account-backdrop")) return;
    if (evt.target?.matches?.("input, textarea, select")) return;

    const key = String(evt.key || "");
    const idx = Number(key) - 1;

    if (idx >= 0 && idx < TOP_LEVEL_KINGDOMS.length) {
      evt.preventDefault();
      selectTaxon(TOP_LEVEL_KINGDOMS[idx]);
      return;
    }

    if (key === "Enter") {
      evt.preventDefault();
      submitIdentificationClaim(activeQuest);
      return;
    }

    if (key === " " || key === "ArrowRight") {
      evt.preventDefault();
      skipCurrentObservation();
      return;
    }

    if (key.toLowerCase() === "m") {
      evt.preventDefault();
      loadChildTaxa();
    }
  });

  window.addEventListener("gwINatAuthChanged", () => {
    rerenderActiveModal();
    rerenderQuestSheetPanel();
  });

  window.addEventListener("gwAccountChanged", () => {
    activeQuest = null;
    fetchSequence++;
    searchSequence++;
    window.clearTimeout(searchTimer);
    deck.observations = [];
    deck.sourceKey = "";
    photoView = { key: "", transform: null };
    deck.searchFix = null;
    deck.radiusKm = DEFAULT_RADIUS_KM;
    deck.loading = false;
    deck.optionsOpen = false;
    deck.selectedTaxon = null;
    deck.toast = "";
    deck.searchQuery = "";
    deck.searchResults = [];
    embeddedMounts.forEach((mount) => {
      mount.__gwIdentifyQuest = null;
    });
    rerenderActiveModal();
    rerenderQuestSheetPanel();
  });

  window.addEventListener("gwIdentificationSkipsChanged", () => {
    rerenderActiveModal();
    rerenderQuestSheetPanel();
  });

  window.addEventListener("gwIdentificationClaimsChanged", () => {
    rerenderActiveModal();
    rerenderQuestSheetPanel();
  });

  window.addEventListener("gwIdentificationQueueChanged", (event) => {
    deck.queueError = event.detail?.error || "";
    rerenderActiveModal();
    rerenderQuestSheetPanel();
  });

  injectStyles();

  window.GridWildIdentify = {
    KINGDOMS,
    TOP_LEVEL_KINGDOMS,
    CONFIDENCE_LEVELS,
    fetchUnknownObservations,
    searchTaxa,
    selectTaxon,
    openIdentifyDialog,
    mountEmbeddedPane,
    ensureLinkedAccount,
    submitIdentificationClaim,
    handleQueuedResult,
    isQueuedQuestFinished,
    renderQuestSheetPanel,
    renderQuestEvidencePanel,
    getClaimedForQuest,
    getQuestProgress,
    isIdentificationQuest,
    getDeck: () => ({ ...deck }),
    loadClaims
  };
})();
