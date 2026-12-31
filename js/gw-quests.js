// -----------------------------------------------------------------------------
// GridWild Quest recipes + quest list + quest status/creation modals
// -----------------------------------------------------------------------------

(function () {
  const STORAGE_KEY = "gw_quests_v1";
  const questOwner = () =>
    [window.GridWildAPI?.getPlayerId?.(), window.GridWildAPI?.getSessionToken?.()].join(":");

  const TAXON_FLAVORS = window.GridWildTaxonomy?.questTaxa || {};

  const OBJECTIVES = {
    any_observation: {
      label: "Make any observation",
      icon: "📷",
      summary: "Document any organism in the chosen arena."
    },
    new_square_taxon: {
      label: "New taxon for this square",
      icon: "✨",
      summary: "Find a taxon not yet represented in the current grid area."
    },
    underobserved: {
      label: "Under-observed life",
      icon: "🔎",
      summary: "Look for taxa that are likely nearby but poorly sampled."
    },
    revisit_fading: {
      label: "Revisit fading territory",
      icon: "🕯️",
      summary: "Refresh a surveyed cell before it fades back into fog."
    },
    leaderboard: {
      label: "Challenge local territory",
      icon: "🏴",
      summary: "Target a cell where another observer currently dominates."
    },
    identify_unknowns: {
      label: "Identify unknowns",
      icon: "ID",
      summary: "Add identifications to nearby iNaturalist observations that have no ID yet."
    },
    sample_niche: {
      label: "Sample a niche",
      icon: "N",
      summary: "Visit a named local ecological opportunity and make observations that validate it."
    }
  };

  const RANGE_LABELS = {
    here: "Here",
    "1min": "1 minute walk",
    "5min": "5 minute walk",
    "15min": "15 minute walk",
    anywhere: "Anywhere"
  };

  const TIMEFRAME_LABELS = {
    now: "Right now",
    today: "Today",
    week: "This week",
    weekend: "This weekend"
  };

  const TARGET_LOCATION_LABELS = {
    specific_square: "Specific square",
    area_3x3: "Area range: 3×3 squares",
    area_20x20: "Area range: 20×20 squares",
    target_set: "Target squares",
    patch_polygon: "Patch polygon",
    anywhere: "Anywhere"
  };

  const CAMPAIGNS = {
    none: {
      id: "none",
      name: "None",
      description: "No survey association. This is a standalone quest.",
      anatomy: ["Standalone quest", "No survey scoring", "No shared survey boundary"]
    },
    front_yard: {
      id: "front_yard",
      name: "My Front Yard",
      description: "A tiny personal biodiversity atlas for the immediate home territory.",
      anatomy: ["Permanent home survey", "Small location radius", "Good for daily phenology"]
    },
    georgetown_ark: {
      id: "georgetown_ark",
      name: "Georgetown Ark Project",
      description: "A campus-scale biodiversity rescue and discovery survey.",
      anatomy: [
        "Urban campus survey",
        "Student-friendly quests",
        "Restoration / stewardship framing"
      ]
    },
    wildsumaco: {
      id: "wildsumaco",
      name: "WildSumaco Research Station",
      description:
        "Persistent biomarathon for visitors documenting life across a tropical field station.",
      anatomy: [
        "Station boundary placeholder",
        "Visitor sampling routes",
        "Future KML / drawn polygon support"
      ]
    },
    weekend_bioblitz: {
      id: "weekend_bioblitz",
      name: "Weekend Bioblitz",
      description: "Short, time-boxed burst survey for rapid local biodiversity discovery.",
      anatomy: ["Temporary survey", "High activity window", "Good for group events"]
    }
  };

  const QUEST_LOCALE_CACHE_KEY = "gw_quest_locale_v1";

  let questLocale = loadCachedQuestLocale();
  let localeLookupController = null;
  let localeLookupTimer = null;

  function formatQuestCoord(value, axis) {
    const n = Math.abs(Number(value) || 0).toFixed(4);
    const suffix =
      axis === "lat" ? (Number(value) >= 0 ? "N" : "S") : Number(value) >= 0 ? "E" : "W";
    return `${n}${suffix}`;
  }

  function formatQuestCoords(lat, lng) {
    return `${formatQuestCoord(lat, "lat")}, ${formatQuestCoord(lng, "lng")}`;
  }

  function hashString(value) {
    let h = 2166136261;
    const s = String(value || "");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function seededRandom(seed) {
    let t = hashString(seed) || 1;
    return function () {
      t += 0x6d2b79f5;
      let r = t;
      r = Math.imul(r ^ (r >>> 15), r | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seededInt(rand, min, max) {
    return Math.floor(rand() * (max - min + 1)) + min;
  }

  function todayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function loadCachedQuestLocale() {
    try {
      const parsed = JSON.parse(localStorage.getItem(QUEST_LOCALE_CACHE_KEY) || "null");
      if (!parsed || typeof parsed !== "object") return null;
      if (!Number.isFinite(Number(parsed.lat)) || !Number.isFinite(Number(parsed.lng))) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function saveQuestLocale(locale) {
    questLocale = locale;
    window.__gwQuestLocale = locale;
    try {
      localStorage.setItem(QUEST_LOCALE_CACHE_KEY, JSON.stringify(locale));
    } catch {}
  }

  function compactLocaleName(name) {
    return (
      String(name || "")
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)[0] || ""
    );
  }

  function localeNameFromReverse(data) {
    const address = data?.address || {};
    return (
      address.neighbourhood ||
      address.suburb ||
      address.quarter ||
      address.city_district ||
      address.borough ||
      address.hamlet ||
      address.village ||
      address.town ||
      address.city ||
      address.municipality ||
      address.county ||
      compactLocaleName(data?.name) ||
      compactLocaleName(data?.display_name)
    );
  }

  function questReverseUrl(lat, lng) {
    const endpoint = String(
      window.GridWildExternalServices?.getOsmEndpoint?.("nominatimReverse") || ""
    ).trim();
    if (!endpoint) return "";

    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
      format: "jsonv2",
      zoom: "16",
      addressdetails: "1"
    });
    return `${endpoint}?${params.toString()}`;
  }

  function getGpsFix() {
    if (typeof lastFix !== "undefined" && lastFix) {
      const lat = Number(lastFix.latitude);
      const lng = Number(lastFix.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng, accuracy: Number(lastFix.accuracy) || null, source: "gps" };
      }
    }
    return null;
  }

  function getFallbackMapFix() {
    if (typeof map === "undefined" || !map?.getCenter) return null;
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng, accuracy: null, source: "map" };
  }

  function makeCoordinateLocale(fix, label = null) {
    const coordLabel = formatQuestCoords(fix.lat, fix.lng);
    const shortLabel =
      compactLocaleName(label) || compactLocaleName(questLocale?.shortLabel) || "your area";
    return {
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy || null,
      label: label || questLocale?.label || coordLabel,
      shortLabel,
      seedKey: `${shortLabel}|${Math.round(fix.lat * 1000)}|${Math.round(fix.lng * 1000)}`,
      source: fix.source || "gps",
      updatedAt: nowISO()
    };
  }

  function getQuestLocale() {
    const fix = getGpsFix() || getFallbackMapFix();
    if (!fix) {
      return (
        questLocale || {
          lat: 38.911325,
          lng: -77.076678,
          accuracy: null,
          label: "Current map area",
          shortLabel: "your area",
          seedKey: "your area",
          source: "fallback",
          updatedAt: nowISO()
        }
      );
    }

    const cachedClose = localeMatchesFix(fix);

    return cachedClose ? questLocale : makeCoordinateLocale(fix);
  }

  function localeMatchesFix(fix) {
    return !!(
      fix &&
      questLocale &&
      Number.isFinite(Number(questLocale.lat)) &&
      Number.isFinite(Number(questLocale.lng)) &&
      Math.abs(Number(questLocale.lat) - fix.lat) < 0.01 &&
      Math.abs(Number(questLocale.lng) - fix.lng) < 0.01
    );
  }

  function refreshDailyQuestSurfaces() {
    DAILY_QUESTS = generateDailyQuests();

    const dailyBody = document.getElementById("gwDailyQuestListBody");
    if (dailyBody) {
      dailyBody.innerHTML = renderDailyQuestsHtml();
    }
  }

  async function lookupQuestLocale(fix) {
    if (!fix) return;

    localeLookupController?.abort();
    localeLookupController = new AbortController();

    const provisional = makeCoordinateLocale(fix);
    saveQuestLocale(provisional);
    refreshDailyQuestSurfaces();

    try {
      const url = questReverseUrl(fix.lat, fix.lng);
      if (!url) return;

      const response = await fetch(url, {
        signal: localeLookupController.signal,
        headers: { Accept: "application/json" }
      });
      if (!response.ok) throw new Error(`Locale lookup failed (${response.status})`);

      const data = await response.json();
      const name = localeNameFromReverse(data);
      if (!name) return;

      const resolved = makeCoordinateLocale(fix, name);
      resolved.displayName = data?.display_name || name;
      saveQuestLocale(resolved);
      refreshDailyQuestSurfaces();
    } catch (err) {
      if (err.name !== "AbortError") {
        console.warn("GridWild quest locale lookup failed:", err);
      }
    }
  }

  function scheduleQuestLocaleRefresh(fix = getGpsFix()) {
    if (!fix) return;
    clearTimeout(localeLookupTimer);
    localeLookupTimer = setTimeout(() => lookupQuestLocale(fix), 400);
  }

  function cellTargetFromLatLng(lat, lng, mode = "specific_square") {
    const p = map.options.crs.project(L.latLng(lat, lng));
    const ix = Math.floor(p.x / GRID_SIZE_M);
    const iy = Math.floor(p.y / GRID_SIZE_M);

    const radiusCells = {
      specific_square: 0,
      area_3x3: 1,
      area_20x20: 10,
      anywhere: null
    }[mode];

    return {
      mode,
      lat,
      lng,
      ix,
      iy,
      cellKey: `${ix},${iy}`,
      radiusCells,
      label: TARGET_LOCATION_LABELS[mode] || mode
    };
  }

  function cellTargetFromIndices(ix, iy, mode = "specific_square") {
    const x = (ix + 0.5) * GRID_SIZE_M;
    const y = (iy + 0.5) * GRID_SIZE_M;
    const ll = map.options.crs.unproject(L.point(x, y));
    return cellTargetFromLatLng(ll.lat, ll.lng, mode);
  }

  function manualTarget(mode, range) {
    if (mode === "anywhere") return { mode, label: "Anywhere", radiusCells: null };
    const fix = getGpsFix() || getFallbackMapFix();
    if (!fix) throw new Error("Wait for the map to load or choose Anywhere.");
    const base = cellTargetFromLatLng(fix.lat, fix.lng, mode);
    const minutes = { "1min": 1, "5min": 5, "15min": 15 }[range] || 0;
    // Convert a straight-line walk estimate to Web Mercator cells. Keep the
    // bearing stable on retry and save only the target cell's center.
    const metersPerCell = GRID_SIZE_M * Math.cos(fix.lat * Math.PI / 180);
    const steps = minutes * 80 / metersPerCell;
    const bearing = seededRandom(`${todayKey()}|${base.cellKey}|${range}`)() * 2 * Math.PI;
    return cellTargetFromIndices(
      base.ix + Math.round(steps * Math.cos(bearing)),
      base.iy + Math.round(steps * Math.sin(bearing)),
      mode
    );
  }

  function targetOffsetForMode(mode) {
    if (mode === "specific_square") return 2;
    if (mode === "area_3x3") return 4;
    if (mode === "area_20x20") return 12;
    return 0;
  }

  function makeLocaleTarget(mode, salt = "") {
    if (mode === "anywhere") {
      return {
        mode: "anywhere",
        label: "Anywhere",
        radiusCells: null,
        placeName: getQuestLocale().shortLabel
      };
    }

    const locale = getQuestLocale();
    const base = cellTargetFromLatLng(locale.lat, locale.lng, mode);
    const rand = seededRandom(`${todayKey()}|${locale.seedKey}|${mode}|${salt}`);
    const maxOffset = targetOffsetForMode(mode);
    const dx = seededInt(rand, -maxOffset, maxOffset);
    const dy = seededInt(rand, -maxOffset, maxOffset);
    const target = cellTargetFromIndices(base.ix + dx, base.iy + dy, mode);

    return {
      ...target,
      placeName: locale.shortLabel,
      localeLabel: locale.label,
      localeSeed: locale.seedKey,
      source: locale.source
    };
  }

  function makeTodayQuestSeed(title, recipe, forcedTargetLocation) {
    const targetLocation = forcedTargetLocation || recipe.targetLocation || "area_3x3";
    const locale = getQuestLocale();
    const target = makeLocaleTarget(targetLocation, title);
    const titleTemplate = String(title || "");
    const titleText = titleTemplate.replaceAll("{locale}", locale.shortLabel);
    const fullRecipe = {
      range: targetLocation === "anywhere" ? "anywhere" : "here",
      iconicTaxon: recipe.iconicTaxon || "Any",
      objectiveType: recipe.objectiveType || "any_observation",
      difficulty: Number(recipe.difficulty || 1),
      timeframe: "today",
      evidence: recipe.evidence || "photo_gps20",
      surveyId: recipe.surveyId || "none",
      targetLocation,
      target,
      quantity: recipe.quantity || recipe.targetCount || 1
    };

    return {
      title: titleText,
      description: buildQuestDescription(fullRecipe, locale),
      recipe: fullRecipe
    };
  }

  function generateDailyQuests() {
    const locale = getQuestLocale();
    const extraModeRand = seededRandom(`${todayKey()}|${locale.seedKey}|extra-mode`);

    const required = [
      makeTodayQuestSeed(
        "Open-world wander: observe anything around {locale}",
        { iconicTaxon: "Any", objectiveType: "any_observation", difficulty: 1 },
        "anywhere"
      ),
      makeTodayQuestSeed(
        "Sort unknowns around {locale}",
        {
          iconicTaxon: "Any",
          objectiveType: "identify_unknowns",
          difficulty: 2,
          evidence: "identification",
          quantity: 3
        },
        "anywhere"
      ),
      makeTodayQuestSeed(
        "{locale} pinpoint survey",
        { iconicTaxon: "Plantae", objectiveType: "any_observation", difficulty: 2 },
        "specific_square"
      ),
      makeTodayQuestSeed(
        "{locale} 3x3 sweep",
        { iconicTaxon: "Insecta", objectiveType: "underobserved", difficulty: 3 },
        "area_3x3"
      )
    ];

    const fieldExtras = [
      makeTodayQuestSeed(
        "Find fungi, lichens, or decomposers in {locale}",
        { iconicTaxon: "Fungi", objectiveType: "underobserved", difficulty: 3 },
        "area_20x20"
      ),
      makeTodayQuestSeed(
        `Add one new taxon to ${locale.shortLabel}`,
        { iconicTaxon: "Any", objectiveType: "new_square_taxon", difficulty: 4 },
        ["specific_square", "area_3x3", "area_20x20", "anywhere"][seededInt(extraModeRand, 0, 3)]
      )
    ];

    const identifyExtras = [
      makeTodayQuestSeed(
        "Give one careful broad ID near {locale}",
        {
          iconicTaxon: "Any",
          objectiveType: "identify_unknowns",
          difficulty: 3,
          evidence: "identification",
          quantity: 1
        },
        "anywhere"
      ),
      makeTodayQuestSeed(
        "Coarse-sort five unknowns around {locale}",
        {
          iconicTaxon: "Any",
          objectiveType: "identify_unknowns",
          difficulty: 4,
          evidence: "identification",
          quantity: 5
        },
        "anywhere"
      )
    ];

    const identifyExtra = identifyExtras[seededInt(extraModeRand, 0, identifyExtras.length - 1)];

    return [...required, ...fieldExtras, identifyExtra];
  }

  let DAILY_QUESTS = generateDailyQuests();
  let sharedSurveyOpened = false;

  const DAILY_QUESTS_ORIGINAL = [
    {
      title: "Photograph one plant in the current area",
      recipe: {
        iconicTaxon: "Plantae",
        objectiveType: "any_observation",
        difficulty: 1,
        targetLocation: "area_3x3",
        timeframe: "today",
        surveyId: "none"
      }
    },
    {
      title: "Find an insect or spider near you",
      recipe: {
        iconicTaxon: "Insecta",
        objectiveType: "underobserved",
        difficulty: 2,
        targetLocation: "area_3x3",
        timeframe: "today",
        surveyId: "none"
      }
    },
    {
      title: "Refresh one fading fog cell",
      recipe: {
        iconicTaxon: "Any",
        objectiveType: "revisit_fading",
        difficulty: 2,
        targetLocation: "specific_square",
        timeframe: "today",
        surveyId: "none"
      }
    },
    {
      title: "Look for fungi, lichens, or decomposers",
      recipe: {
        iconicTaxon: "Fungi",
        objectiveType: "underobserved",
        difficulty: 3,
        targetLocation: "area_20x20",
        timeframe: "today",
        surveyId: "none"
      }
    },
    {
      title: "Add one new taxon to this neighborhood",
      recipe: {
        iconicTaxon: "Any",
        objectiveType: "new_square_taxon",
        difficulty: 4,
        targetLocation: "area_20x20",
        timeframe: "today",
        surveyId: "none"
      }
    }
  ];

  function loadQuests() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveQuests(quests) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(quests || []));
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function difficultyLabel(n) {
    n = Number(n) || 1;
    if (n <= 1) return "Easy";
    if (n === 2) return "Moderate";
    if (n === 3) return "Challenging";
    if (n === 4) return "Hard";
    return "Mythic";
  }

  function statusLabel(status) {
    const s = String(status || "paused").toLowerCase();

    if (s === "active") return "Active";
    if (s === "available") return "Available";
    if (s === "paused" || s === "draft") return "Paused";
    if (s === "stale" || s === "expired") return "Stale";
    if (s === "unavailable") return "Unavailable";
    if (s === "completed" || s === "complete") return "Completed";
    if (s === "archived") return "Archived";
    if (s === "abandoned") return "Abandoned";

    return "Paused";
  }

  function statusClass(status) {
    const s = String(status || "paused").toLowerCase();
    if (s === "complete") return "completed";
    if (s === "expired") return "stale";
    return s;
  }

  function estimateRewardXP(recipe) {
    const difficulty = Number(recipe.difficulty || 1);
    const rangeBonus =
      {
        here: 0,
        "1min": 5,
        "5min": 15,
        "15min": 30,
        anywhere: 10
      }[recipe.range] ?? 0;

    const objectiveBonus =
      {
        any_observation: 10,
        new_square_taxon: 35,
        underobserved: 45,
        revisit_fading: 30,
        leaderboard: 50,
        identify_unknowns: 40
      }[recipe.objectiveType] ?? 10;

    return Math.round(20 + difficulty * 20 + rangeBonus + objectiveBonus);
  }

  function buildQuestTitle(recipe) {
    const tax = TAXON_FLAVORS[recipe.iconicTaxon]?.label || "Life";
    const obj = OBJECTIVES[recipe.objectiveType]?.label || "Field quest";
    return `${obj}: ${tax}`;
  }

  function buildQuestDescription(recipe, locale = getQuestLocale()) {
    const target = recipe?.target || {};
    const objective = OBJECTIVES[recipe?.objectiveType]?.summary || "Document life in the field.";
    const place = target.placeName || locale.shortLabel || "your area";
    const quantity = Number(recipe?.quantity || recipe?.targetCount || 1);

    if (isIdentificationQuest(recipe)) {
      const count = Number.isFinite(quantity) && quantity > 1 ? quantity : 1;
      if ((recipe?.targetLocation || target.mode) === "patch_polygon") {
        return `Add ${count} identification${count === 1 ? "" : "s"} to unknown iNaturalist observations inside ${target.patchName || target.label || "this Patch"}.`;
      }
      return `Add ${count} identification${count === 1 ? "" : "s"} to currently unknown iNaturalist observations around ${place}.`;
    }

    if ((recipe?.targetLocation || target.mode) === "anywhere") {
      return `${objective} Seeded from your GPS locale near ${place}; any qualifying observation around this area counts.`;
    }

    if ((recipe?.targetLocation || target.mode) === "target_set") {
      const targetLabel = target.patchName || target.label || "the marked target squares";
      return `${objective} Observe in one marked target square for ${targetLabel}.`;
    }

    const scope = TARGET_LOCATION_LABELS[recipe?.targetLocation || target.mode] || "local target";
    return `${objective} Seeded from your GPS locale near ${place}; head for the ${scope.toLowerCase()} generated from this local grid.`;
  }

  function isArchivedQuest(q) {
    return (
      q?.archived === true ||
      q?.archived === "true" ||
      !!q?.archivedAt ||
      String(q?.status || "").toLowerCase() === "archived"
    );
  }

  function isAbandonedQuest(q) {
    return String(q?.status || "").toLowerCase() === "abandoned";
  }

  function normalizeDbQuest(q) {
    const playerQuest = q.player_quests?.[0] || null;
    const storedRecipe = q.recipe && typeof q.recipe === "object" ? q.recipe : {};

    const recipe = {
      range: storedRecipe.range || "anywhere",
      iconicTaxon: storedRecipe.iconicTaxon || "Any",
      objectiveType:
        storedRecipe.objectiveType ||
        (q.quest_type === "identify" ? "identify_unknowns" : "any_observation"),
      difficulty: Number(storedRecipe.difficulty || 1),
      timeframe: storedRecipe.timeframe || "today",
      evidence:
        storedRecipe.evidence === "research_grade"
          ? "observation"
          : storedRecipe.evidence || "photo_gps20",
      targetLocation: storedRecipe.targetLocation || storedRecipe.target?.mode || "anywhere",
      target: storedRecipe.target || null,
      surveyId: storedRecipe.surveyId || "none",
      surveyRules: storedRecipe.surveyRules,
      quantity: storedRecipe.quantity || storedRecipe.targetCount || 1
    };

    return {
      id: q.id,
      dbId: q.id,
      source: "db",
      issuanceSource: q.source,
      title: q.title || "Untitled Quest",
      createdAt: q.created_at || nowISO(),
      status: playerQuest?.status || q.status || "available",
      archived: false,
      archivedAt: null,
      startedAt: playerQuest?.accepted_at || q.accepted_at || null,
      completedAt: playerQuest?.completed_at || q.completed_at || null,
      pointValue: q.reward_wildpoints || 0,
      description: q.description || "",
      recipe
    };
  }

  function getDbQuests() {
    const quests = window.__gwState?.quests || [];
    return Array.isArray(quests) ? quests.map(normalizeDbQuest) : [];
  }

  function isPlayerTrackedQuest(q) {
    const status = String(q?.status || "").toLowerCase();
    if (status === "available" && q.issuanceSource === "manual" && q.recipe.surveyId === "none") return true;
    return !["", "available", "unavailable"].includes(status);
  }

  function isIdentificationQuest(questOrRecipe) {
    if (window.GridWildIdentify?.isIdentificationQuest) {
      return window.GridWildIdentify.isIdentificationQuest(questOrRecipe);
    }

    const r = questOrRecipe?.recipe || questOrRecipe || {};
    return (
      String(questOrRecipe?.quest_type || "").toLowerCase() === "identify" ||
      r.objectiveType === "identify_unknowns" ||
      r.evidence === "identification" ||
      r.evidenceType === "identification"
    );
  }

  function updateRuntimeQuestPlayerState(questId, playerQuest, patch = {}) {
    window.__gwState = window.__gwState || {};
    const nextStatus = playerQuest?.status || patch.status || null;

    window.__gwState.quests = (window.__gwState.quests || []).map((q) => {
      const isTarget = String(q.id) === String(questId);

      if (!isTarget) {
        const pq = q.player_quests?.[0] || null;
        const currentStatus = pq?.status || q.status;

        if (nextStatus === "active" && currentStatus === "active") {
          return {
            ...q,
            status: "paused",
            player_quests: pq ? [{ ...pq, status: "paused" }] : q.player_quests
          };
        }

        return q;
      }

      return {
        ...q,
        status: nextStatus || q.status,
        accepted_at: playerQuest?.accepted_at || patch.accepted_at || q.accepted_at || null,
        completed_at: playerQuest?.completed_at || patch.completed_at || q.completed_at || null,
        player_quests: playerQuest ? [playerQuest] : q.player_quests
      };
    });
  }

  function getVisibleQuests() {
    return getDbQuests().filter(
      (q) => isPlayerTrackedQuest(q) && !isArchivedQuest(q) && !isAbandonedQuest(q)
    );
  }

  async function acceptAndEmbarkQuest(quest, pending = null) {
    if (!quest) return null;
    const owner = questOwner();

    if (isIdentificationQuest(quest)) {
      const ok = await window.GridWildIdentify?.ensureLinkedAccount?.({
        reason: "accept",
        quest
      });
      if (!ok) return null;
    }

    if (quest.source === "db" || quest.dbId) {
      const questId = quest.dbId || quest.id;
      const accepted = await window.GridWildAPI.acceptQuest(questId);
      if (owner !== questOwner()) return null;
      await window.GridWildAPI.setActiveQuest(questId);
      if (owner !== questOwner()) return null;

      quest.status = "active";
      quest.startedAt = accepted.player_quest?.accepted_at || quest.startedAt || nowISO();

      window.__gwState = window.__gwState || {};
      window.__gwState.activeQuestId = questId;
      updateRuntimeQuestPlayerState(questId, accepted.player_quest, {
        status: "active",
        accepted_at: quest.startedAt
      });

      window.refreshQuestBadge?.();
      renderQuestListIntoPage();

      const keepStatus = pending && pendingStatus()?.dataset.pendingQuest === pending.id;
      if (window.GridWildQuestLayer) {
        window.GridWildQuestLayer.embark(quest);
      }
      if (keepStatus) openQuestStatus(questId);

      window.dispatchEvent(
        new CustomEvent("gwQuestEmbarked", {
          detail: { quest }
        })
      );

      return quest;
    }

    const activeQuest = embarkQuest(quest.id);

    window.dispatchEvent(
      new CustomEvent("gwQuestEmbarked", {
        detail: { quest: activeQuest || quest }
      })
    );

    return activeQuest || quest;
  }

  function getArchivedQuests() {
    return [
      ...getDbQuests().filter((q) => isArchivedQuest(q)),
      ...loadQuests().filter((q) => isArchivedQuest(q))
    ];
  }

  function embarkQuest(questId) {
    const quests = loadQuests();
    let activeQuest = null;

    quests.forEach((q) => {
      if (q.archived) return;

      if (q.id === questId) {
        q.status = "active";
        q.startedAt = q.startedAt || nowISO();
        activeQuest = q;
      } else if (q.status === "active") {
        q.status = "paused";
      }
    });

    saveQuests(quests);
    renderQuestListIntoPage();
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));
    window.refreshQuestBadge?.();

    if (activeQuest && window.GridWildQuestLayer) {
      window.GridWildQuestLayer.embark(activeQuest);
    }

    return activeQuest;
  }

  async function archiveQuest(questId) {
    const owner = questOwner();
    const dbQuest = getDbQuests().find((q) => String(q.id) === String(questId));

    if (dbQuest?.source === "db" || dbQuest?.dbId) {
      try {
        const result = await window.GridWildAPI.archiveQuest(dbQuest.dbId || dbQuest.id);
        if (owner !== questOwner()) return false;

        updateRuntimeQuestPlayerState(dbQuest.dbId || dbQuest.id, result.player_quest, {
          status: "archived"
        });

        if (String(window.__gwState?.activeQuestId || "") === String(dbQuest.dbId || dbQuest.id)) {
          await window.GridWildAPI.setActiveQuest(null);
          if (owner !== questOwner()) return false;
          window.__gwState.activeQuestId = null;
          window.GridWildQuestLayer?.clear?.();
        }

        renderQuestListIntoPage();
        window.refreshQuestBadge?.();
        window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));

        return true;
      } catch (err) {
        console.error("Archive quest failed:", err);
        alert(`Could not archive quest: ${err.message}`);
        return false;
      }
    }

    const quests = loadQuests();
    const q = quests.find((x) => x.id === questId);
    if (!q) return false;

    const wasActive = q.status === "active";

    q.archived = true;
    q.archivedAt = nowISO();

    // Archiving ends the current field action.
    if (wasActive) {
      q.status = "paused";
      if (window.GridWildQuestLayer?.clear) {
        window.GridWildQuestLayer.clear();
      }
      if (window.__gwState?.activeQuestId === q.id) {
        delete window.__gwState.activeQuestId;
        window.refreshQuestBadge?.();
      }
    }

    saveQuests(quests);
    renderQuestListIntoPage();
    window.refreshQuestBadge?.();
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));

    return true;
  }

  async function abandonQuest(questId) {
    const owner = questOwner();
    const dbQuest = getDbQuests().find((q) => String(q.id) === String(questId));

    if (dbQuest?.source === "db" || dbQuest?.dbId) {
      try {
        const id = dbQuest.dbId || dbQuest.id;
        const result = await window.GridWildAPI.abandonQuest(id);
        if (owner !== questOwner()) return false;

        updateRuntimeQuestPlayerState(id, result.player_quest, {
          status: "abandoned"
        });

        if (result.deactivated_quest) {
          window.__gwState.quests = (window.__gwState.quests || []).filter(
            (q) => String(q.id) !== String(id)
          );
        }

        if (String(window.__gwState?.activeQuestId || "") === String(id)) {
          window.__gwState.activeQuestId = null;
          window.GridWildQuestLayer?.clear?.();
        }

        renderQuestListIntoPage();
        window.refreshQuestBadge?.();
        window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));

        return true;
      } catch (err) {
        console.error("Abandon quest failed:", err);
        alert(`Could not abandon quest: ${err.message}`);
        return false;
      }
    }

    const quests = loadQuests();
    const q = quests.find((x) => x.id === questId);
    if (!q) return false;

    const next = quests.filter((x) => x.id !== questId);
    saveQuests(next);

    if (window.__gwState?.activeQuestId === questId) {
      window.__gwState.activeQuestId = null;
      window.GridWildQuestLayer?.clear?.();
    }

    renderQuestListIntoPage();
    window.refreshQuestBadge?.();
    window.dispatchEvent(new CustomEvent("gwQuestEvidenceChanged"));

    return true;
  }

  function getRuntimePartyIdForQuest(questId) {
    const id = String(questId || "");
    if (!id) return null;

    const activeParty = window.__gwState?.party;
    const activeLinked = (window.__gwState?.partyEvents || []).some(
      (e) => String(e?.payload?.quest_id || "") === id
    );

    if (activeParty?.id && activeLinked) return activeParty.id;

    const parties = window.GridWildParty?.getAllParties?.() || [];
    const party = parties.find((p) => String(p.linkedQuestId || "") === id);

    return party?.id || null;
  }

  async function hydratePartyForQuest(questId) {
    const runtimePartyId = getRuntimePartyIdForQuest(questId);
    if (runtimePartyId) return runtimePartyId;

    const result = await window.GridWildAPI?.getPartyForQuest?.(questId);
    if (!result?.party?.id) return null;

    window.__gwState = window.__gwState || {};
    const snapshot = {
      party: result.party,
      members: result.members || [],
      events: result.events || [],
      evidence: result.evidence || [],
      progress: result.progress || 0,
      route: []
    };

    try {
      const routeData = await window.GridWildAPI?.getPartyRoute?.(result.party.id);
      snapshot.route = routeData?.route || [];
    } catch (err) {
      console.warn("Could not load quest party route:", err);
    }

    window.GridWildParty?.rememberPartySnapshot?.(snapshot);

    if (!window.GridWildPartyLive?.getActivePartyId?.()) {
      window.__gwState.party = result.party;
      window.__gwState.partyMembers = snapshot.members;
      window.__gwState.partyEvents = snapshot.events;
      window.__gwState.partyEvidence = snapshot.evidence;
      window.__gwState.partyProgress = snapshot.progress;
      window.__gwState.partyRoute = snapshot.route;
      window.__gwState.partyRoutePartyId = result.party.id;
    }

    return result.party.id;
  }

  async function openQuestPartyRecap(questId) {
    try {
      const partyId = await hydratePartyForQuest(questId);

      if (!partyId) {
        alert("No party recap is linked to this quest yet.");
        return;
      }

      document.querySelectorAll(".gw-quest-modal-backdrop").forEach((el) => el.remove());

      window.GridWildParty?.openPartyRecap?.(partyId);
    } catch (err) {
      console.error("Could not open quest party recap:", err);
      alert(`Could not open party recap: ${err.message}`);
    }
  }

  async function updateCompletedQuestPartyButton(root, questId) {
    const btn = root.querySelector("#gwQuestPartyBtn");
    if (!btn) return;

    try {
      const partyId = await hydratePartyForQuest(questId);
      if (!partyId || !document.body.contains(root)) return;

      btn.disabled = false;
      btn.textContent = "View Party";
      btn.dataset.partyId = partyId;
    } catch (err) {
      console.warn("Could not find linked quest party:", err);
    }
  }

  function openQuestArchive() {
    injectStyles();

    document.querySelectorAll(".gw-quest-modal-backdrop").forEach((el) => el.remove());

    const archived = getArchivedQuests();

    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop";

    root.innerHTML = `
    <div class="gw-quest-modal">
      <div class="gw-quest-modal-title">Archive of Quests</div>
      <div class="gw-quest-modal-subtitle">
        Quests stored here are hidden from Current and Prior Quests.
      </div>

      ${
        archived.length
          ? `
            <div class="gw-list">
              ${archived
                .map((q) => {
                  const r = q.recipe || {};
                  return `
                  <div class="gw-rowline">
                    <span style="display:flex;align-items:center;gap:10px;min-width:0;">
                      <span class="gw-quest-icon">${esc(getFlavorIcon(q))}</span>
                      <span style="min-width:0;display:flex;flex-direction:column;line-height:1.18;">
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                          ${esc(q.title)}
                        </span>
                        <span class="gw-muted" style="font-size:11px;">
                          ${esc(RANGE_LABELS[r.range] || r.range)} · ${esc(TIMEFRAME_LABELS[r.timeframe] || r.timeframe)}
                        </span>
                      </span>
                    </span>

                    <span class="gw-quest-pill archived">Archived</span>
                  </div>
                `;
                })
                .join("")}
            </div>
          `
          : `<div class="gw-muted">No archived quests yet.</div>`
      }

      <div class="gw-quest-actions">
        <button class="gw-quest-btn secondary" id="gwQuestArchiveCloseBtn">Close</button>
      </div>
    </div>
  `;

    document.body.appendChild(root);

    root.addEventListener("click", (evt) => {
      if (evt.target === root) closeModal(root);
    });

    root.querySelector("#gwQuestArchiveCloseBtn").onclick = () => closeModal(root);

    root.querySelectorAll(".gw-rowline").forEach((row, idx) => {
      row.style.cursor = "pointer";
      row.addEventListener("click", () => {
        const quest = archived[idx];
        if (quest) openQuestStatus(quest.id);
      });
    });
  }

  function makeQuest(recipe) {
    const fullRecipe = {
      range: recipe.range || "here",
      iconicTaxon: recipe.iconicTaxon || "Any",
      objectiveType: recipe.objectiveType || "any_observation",
      difficulty: Number(recipe.difficulty || 1),
      timeframe: recipe.timeframe || "today",
      evidence: recipe.evidence || "photo_gps20",
      targetLocation: recipe.targetLocation || "area_3x3",
      target: recipe.target || null,
      surveyId: recipe.surveyId || "none",
      quantity: recipe.quantity || recipe.targetCount || 1
    };

    return {
      id: `quest_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      title: buildQuestTitle(fullRecipe),
      createdAt: nowISO(),
      status: "paused",
      startedAt: null,
      archived: false,
      archivedAt: null,
      completedAt: null,
      pointValue: estimateRewardXP(fullRecipe),
      description: recipe.description || buildQuestDescription(fullRecipe),
      recipe: fullRecipe
    };
  }

  function beginOptimisticQuest(quest) {
    if (!quest?.id) return null;

    quest.status = "active";
    quest.startedAt = quest.startedAt || nowISO();
    quest.pending = true;
    quest._optimistic = true;

    window.__gwState = window.__gwState || {};
    window.__gwState.activeQuestId = quest.id;
    window.refreshQuestBadge?.();

    if (window.GridWildQuestLayer) {
      window.GridWildQuestLayer.embark(quest);
    }

    window.dispatchEvent(
      new CustomEvent("gwQuestStartPending", {
        detail: { quest }
      })
    );

    return quest;
  }

  function clearOptimisticQuest(quest) {
    if (!quest?._optimistic) return;
    const status = pendingStatus();
    if (status?.dataset.pendingQuest === quest.id) status.remove();
    if (String(window.__gwState?.activeQuestId || "") !== String(quest.id || "")) return;

    window.__gwState.activeQuestId = null;
    window.GridWildQuestLayer?.clear?.();
    window.refreshQuestBadge?.();
    window.dispatchEvent(
      new CustomEvent("gwQuestStartPendingCleared", {
        detail: { quest }
      })
    );
  }

  async function startQuestFromRecipe(recipe, options = {}) {
    if (window.GridWildOfflineField?.disconnected()) {
      if (options.onError) options.onError("Reconnect to start a new quest.");
      else window.showGridWildToast?.("Reconnect to start a new quest.");
      return null;
    }
    const owner = questOwner();
    const title = options.title || buildQuestTitle(recipe);
    const source = options.source || "manual";
    const rewardXP = Number(options.rewardXP);

    const quest = makeQuest(recipe);
    quest.title = title;
    quest.source = source;
    quest.description =
      options.description ||
      recipe.description ||
      quest.description ||
      buildQuestDescription(quest.recipe);
    if (Number.isFinite(rewardXP) && rewardXP > 0) {
      quest.pointValue = Math.round(rewardXP);
    }

    const optimisticQuest =
      options.optimisticEmbark === true && options.autoEmbark === true ? quest : null;

    try {
      if (optimisticQuest) beginOptimisticQuest(optimisticQuest);
      const result = await window.GridWildAPI.createQuest({
        title: quest.title,
        description: quest.description,
        quest_type: isIdentificationQuest(quest) ? "identify" : "explore",
        recipe: quest.recipe,
        source
      });
      if (owner !== questOwner()) return null;

      const data = await window.GridWildAPI.getQuests();
      if (owner !== questOwner()) return null;
      if (!Array.isArray(data?.quests))
        throw new Error("Quest refresh returned no quest data. Your saved quest has been kept.");

      const dbQuest = result.quest;
      // The list may lag the create response. Keep the issued row available
      // for Quest Status and offline progress when the real ID replaces the preview.
      const rows = data.quests.some(row => String(row.id) === String(dbQuest.id))
        ? data.quests : [dbQuest, ...data.quests];
      window.__gwState = window.__gwState || {};
      window.__gwState.quests = rows;
      window.__gwState.questEvidence = rows.flatMap((q) => q.quest_evidence || []);

      const normalized = normalizeDbQuest(dbQuest);

      renderQuestListIntoPage();

      if (options.shouldContinue && !options.shouldContinue()) return null;
      if (options.autoEmbark === true) {
        if (!(await acceptAndEmbarkQuest(normalized, optimisticQuest))) {
          clearOptimisticQuest(optimisticQuest);
          return null;
        }
      } else if (options.openStatus !== false) {
        openQuestStatus(normalized.id);
      }

      window.dispatchEvent(
        new CustomEvent("gwQuestStarted", {
          detail: { quest: normalized }
        })
      );

      return normalized;
    } catch (err) {
      clearOptimisticQuest(optimisticQuest);
      console.error("DB quest create failed:", err);
      if (options.onError) options.onError(err.message);
      else if(recipe.surveyId && recipe.surveyId!=="none")window.showGridWildToast?.(err.message);
      else alert(`Could not create quest: ${err.message}`);
      return null;
    }
  }

  function getFlavorIcon(quest) {
    const recipe = quest?.recipe || {};
    const taxIcon = TAXON_FLAVORS[recipe.iconicTaxon]?.icon || "🌎";
    const objIcon = OBJECTIVES[recipe.objectiveType]?.icon || "🎯";
    return `${taxIcon}${objIcon}`;
  }

  function evidenceLabel(recipe = {}) {
    if (recipe.evidence === "identification" || isIdentificationQuest(recipe)) {
      const target = Number(recipe.quantity || recipe.targetCount || 1);
      const count = Number.isFinite(target) && target > 0 ? target : 1;
      return `${count} identification${count === 1 ? "" : "s"}`;
    }

    return recipe.evidence === "photo_gps20"
      ? "Photo + GPS <=20 m"
      : String(recipe.evidence || "Evidence");
  }

  function injectStyles() {
    if (document.getElementById("gwQuestStyles")) return;

    const style = document.createElement("style");
    style.id = "gwQuestStyles";
    style.textContent = `

    .gw-quest-row.is-completed-quest {
      opacity: 0.62;
      background: rgba(80,220,140,0.06);
      border-radius: 14px;
      padding-left: 8px;
      padding-right: 8px;
    }

    .gw-quest-row.is-completed-quest .gw-quest-row-title {
      text-decoration: line-through;
      text-decoration-thickness: 2px;
      text-decoration-color: rgba(158,230,189,0.55);
    }
      
     .gw-quest-btn.danger {
        background: rgba(170,55,45,0.30);
        color: #ffd8d2;
        border: 1px solid rgba(255,130,110,0.30);
      }

      .gw-quest-row {
        cursor: pointer;
      }

      .gw-quest-row:hover {
        background: rgba(240,209,138,0.06);
      }

      .gw-quest-icon {
        width: 44px;
        height: 34px;
        border-radius: 12px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        white-space: nowrap;
        line-height: 1;
        background: rgba(240,209,138,0.10);
        border: 1px solid rgba(240,209,138,0.20);
        flex: 0 0 auto;
      }

      .gw-quest-pill {
        display: inline-flex;
        align-items: center;
        border-radius: 999px;
        padding: 3px 7px;
        font-size: 10px;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        border: 1px solid rgba(240,209,138,0.22);
        color: rgba(240,209,138,0.95);
        background: rgba(240,209,138,0.08);
      }

      .gw-quest-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  width: 100%;
}

.gw-quest-row-main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.gw-quest-row-text {
  min-width: 0;
  margin-left: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.18;
  text-align: right;
}

.gw-quest-row-title,
.gw-quest-row-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gw-quest-row-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  white-space: nowrap;
}

.gw-quest-row-controls .gw-mini-btn {
  padding: 6px 7px;
  font-size: 10px;
  border-radius: 10px;
}

.gw-quest-status-stack {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
}

.gw-quest-difficulty {
  font-size: 10px;
}

@media (max-width: 420px) {
  .gw-quest-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    padding-top: 8px;
    padding-bottom: 8px;
  }

  .gw-quest-icon {
    width: 38px;
  }

  .gw-quest-row-main {
    min-width: 0;
  }

  .gw-quest-row-text {
    min-width: 0;
  }

  .gw-quest-row-title {
    font-size: 12px;
  }

  .gw-quest-row-sub {
    display: none;
  }

  .gw-quest-row-controls {
    gap: 4px;
  }

  .gw-quest-row-controls .gw-mini-btn {
    padding: 4px 6px;
    font-size: 9px;
    border-radius: 999px;
  }

  .gw-quest-pill {
    font-size: 9px;
    padding: 3px 5px;
  }

  .gw-quest-pill {
    font-size: 10px;
    padding: 4px 6px;
  }
}

      .gw-quest-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 99996;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 18px;
        box-sizing: border-box;
        background: rgba(9, 12, 10, 0.76);
      }

      .gw-quest-modal {
        width: min(470px, 96vw);
        max-height: min(760px, 92vh);
        overflow: auto;
        border-radius: 24px;
        padding: 16px;
        box-sizing: border-box;
        color: #efe6d3;
        background:
          linear-gradient(180deg, rgba(47,40,33,0.98), rgba(23,19,16,0.99));
        border: 2px solid rgba(215,183,116,0.58);
        box-shadow: 0 24px 80px rgba(0,0,0,0.56);
      }

      .gw-quest-modal-title {
        color: #f0d18a;
        font-size: 20px;
        font-weight: 950;
        margin-bottom: 6px;
      }

      .gw-quest-modal-subtitle {
        color: rgba(239,230,211,0.68);
        font-size: 12px;
        line-height: 1.35;
        margin-bottom: 14px;
      }

      .gw-quest-form {
        display: grid;
        gap: 12px;
      }

      .gw-quest-field label {
        display: block;
        color: #d7b774;
        font-size: 11px;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        margin-bottom: 5px;
      }

      .gw-quest-field select,
      .gw-quest-field input[type="range"] {
        width: 100%;
      }

      .gw-quest-field select {
        border-radius: 12px;
        padding: 10px;
        border: 1px solid rgba(215,183,116,0.30);
        background: rgba(20,17,15,0.88);
        color: #efe6d3;
        font-weight: 750;
      }

      .gw-quest-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-top: 14px;
      }

      .gw-quest-btn {
        border: 0;
        border-radius: 999px;
        padding: 13px 14px;
        font-size: 14px;
        font-weight: 900;
        cursor: pointer;
      }

      .gw-quest-btn.primary {
        background: #ffe082;
        color: #21301f;
      }

      .gw-quest-btn.secondary {
        background: rgba(255,255,255,0.10);
        color: #efe6d3;
        border: 1px solid rgba(255,255,255,0.14);
      }

      .gw-quest-status-grid {
        display: grid;
        gap: 8px;
        margin-top: 12px;
      }

      .gw-quest-status-line {
        display: flex;
        justify-content: space-between;
        gap: 14px;
        border-bottom: 1px solid rgba(215,183,116,0.12);
        padding: 8px 0;
        font-size: 13px;
      }

      .gw-quest-status-line span:first-child {
        color: rgba(239,230,211,0.62);
      }

      .gw-quest-status-line span:last-child {
        font-weight: 850;
        text-align: right;
      }

    .gw-quest-actions.three {
    grid-template-columns: 1fr 1.15fr 1fr;
    }

    .gw-quest-actions-four {
      grid-template-columns: 1fr 1fr;
    }

    .gw-quest-actions-four .gw-quest-btn {
      font-size: 12px;
      padding: 11px 10px;
    }

    .gw-quest-btn.primary#gwQuestEmbarkBtn {
    background: linear-gradient(180deg, #ffe082, #d7b774);
    color: #1f271d;
    box-shadow:
        0 0 0 2px rgba(255,224,130,0.16),
        0 8px 22px rgba(0,0,0,0.28);
    }

    .gw-quest-row.is-active-quest {
    background:
        radial-gradient(circle at 0% 50%, rgba(255,224,130,0.18), transparent 42%),
        rgba(255,224,130,0.08);
    border-radius: 14px;
    padding-left: 8px;
    padding-right: 8px;
    box-shadow: inset 0 0 0 1px rgba(255,224,130,0.22);
    }

    .gw-quest-pill.active {
    color: #1f271d;
    background: linear-gradient(180deg, #ffe082, #d7b774);
    border-color: rgba(255,224,130,0.78);
    box-shadow: 0 0 12px rgba(255,224,130,0.28);
    }

    .gw-quest-pill.paused {
    color: rgba(239,230,211,0.82);
    background: rgba(255,255,255,0.07);
    }

    .gw-quest-pill.stale {
    color: #f6b36b;
    background: rgba(246,179,107,0.10);
    border-color: rgba(246,179,107,0.28);
    }

    .gw-quest-pill.unavailable {
    color: #cfc7b6;
    background: rgba(255,255,255,0.05);
    border-color: rgba(255,255,255,0.12);
    }

    .gw-quest-pill.completed {
    color: #9ee6bd;
    background: rgba(80,220,140,0.10);
    border-color: rgba(80,220,140,0.26);
    }

    .gw-quest-pill.archived {
    color: #cfc7b6;
    background: rgba(255,255,255,0.06);
    border-color: rgba(255,255,255,0.16);
    }

    .gw-quest-archive-btn {
    font-size: 10px;
    padding: 6px 8px;
    border-radius: 999px;
    opacity: 0.82;
    }

    .gw-quest-confirm-backdrop {
      z-index: 100000;
      background: rgba(9, 12, 10, 0.82);
    }

    .gw-quest-confirm-modal {
      width: min(430px, 94vw);
    }

    .gw-quest-confirm-modal:has(.gw-quest-confirm-choice) .gw-quest-modal-subtitle {
      font-size: 14px;
      line-height: 1.45;
      color: #e3d9c7;
    }

    .gw-quest-confirm-choice {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      font-size: 14px;
      cursor: pointer;
    }

    .gw-quest-confirm-choice input {
      width: 20px;
      height: 20px;
      margin: 0;
      accent-color: #ffe082;
    }

    .gw-quest-confirm-name {
      margin-top: 10px;
      padding: 10px 12px;
      border-radius: 14px;
      color: #f4e8cf;
      background: rgba(255,255,255,0.06);
      border: 1px solid rgba(215,183,116,0.14);
      font-size: 13px;
      font-weight: 850;
      line-height: 1.35;
    }
    `;

    document.head.appendChild(style);
  }

  function closeModal(root) {
    root?.remove();
  }

  function openQuestConfirmDialog({
    title = "Confirm",
    message = "",
    subject = "",
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    checkboxLabel = "",
    signal,
    danger = false
  } = {}) {
    injectStyles();

    return new Promise((resolve) => {
      const root = document.createElement("div");
      root.className = "gw-quest-modal-backdrop gw-quest-confirm-backdrop";
      root.setAttribute("role", "dialog");
      root.setAttribute("aria-modal", "true");
      root.setAttribute("aria-labelledby", "gwQuestConfirmTitle");

      root.innerHTML = `
        <div class="gw-quest-modal gw-quest-confirm-modal">
          <div class="gw-quest-modal-title" id="gwQuestConfirmTitle">${esc(title)}</div>
          <div class="gw-quest-modal-subtitle" id="gwQuestConfirmMessage">${esc(message)}</div>
          ${subject ? `<div class="gw-quest-confirm-name">${esc(subject)}</div>` : ""}
          ${checkboxLabel ? `<label class="gw-quest-confirm-choice"><input type="checkbox">${esc(checkboxLabel)}</label>` : ""}
          <div class="gw-quest-actions">
            <button class="gw-quest-btn secondary" id="gwQuestConfirmCancelBtn" type="button">${esc(cancelLabel)}</button>
            <button class="gw-quest-btn ${danger ? "danger" : "primary"}" id="gwQuestConfirmOkBtn" type="button">${esc(confirmLabel)}</button>
          </div>
        </div>
      `;

      root.setAttribute("aria-describedby", "gwQuestConfirmMessage");
      const checkbox = root.querySelector("input");
      const previousFocus = document.activeElement;
      const abort = () => finish(false);
      const finish = (value) => {
        signal?.removeEventListener("abort", abort);
        root.remove();
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
        resolve(checkbox ? { confirmed: value, checked: checkbox.checked } : value);
      };

      if (signal?.aborted) return abort();
      signal?.addEventListener("abort", abort, { once: true });
      document.body.appendChild(root);

      root.querySelector("#gwQuestConfirmCancelBtn").onclick = () => finish(false);
      root.querySelector("#gwQuestConfirmOkBtn").onclick = () => finish(true);
      root.addEventListener("click", (evt) => {
        if (evt.target === root) finish(false);
      });
      root.addEventListener("keydown", (evt) => {
        if (evt.key === "Escape") finish(false);
        if (evt.key === "Tab") {
          const controls = root.querySelectorAll("input, button");
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (evt.shiftKey ? evt.target === first : evt.target === last) {
            evt.preventDefault();
            (evt.shiftKey ? last : first).focus();
          }
        }
      });

      root.querySelector("#gwQuestConfirmCancelBtn")?.focus();
    });
  }

  const pendingStatus = () => document.querySelector(".gw-quest-modal-backdrop[data-pending-quest]");
  window.addEventListener("gwAccountChanged", () => pendingStatus()?.remove());

  function openPendingStatus(quest) {
    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop";
    root.dataset.pendingQuest = quest.id;
    root.innerHTML = `
      <div class="gw-quest-modal" role="dialog" aria-modal="true" aria-labelledby="gwStartingQuest">
        <div class="gw-quest-modal-title" id="gwStartingQuest">${esc(quest.title)}</div>
        <div class="gw-quest-modal-subtitle">${esc(quest.description)}</div>
        <p role="status">Starting quest… You can claim evidence once it’s saved.</p>
        <button class="gw-quest-btn secondary" id="gwQuestCloseBtn">Close</button>
      </div>`;
    root.onclick = event => {
      if (event.target === root || event.target.id === "gwQuestCloseBtn") closeModal(root);
    };
    document.body.appendChild(root);
    root.querySelector("button").focus();
  }

  function openQuestStatus(questId) {
    document.querySelectorAll(".gw-quest-modal-backdrop").forEach((el) => el.remove());

    injectStyles();

    const active = window.GridWildQuestLayer?.getActiveQuest?.();
    if (active?._optimistic && active.id === questId) return openPendingStatus(active);

    const quest =
      getVisibleQuests().find((q) => q.id === questId) ||
      getDbQuests().find((q) => q.id === questId) ||
      getArchivedQuests().find((q) => q.id === questId) ||
      loadQuests().find((q) => q.id === questId);

    if (!quest) return;

    const r = quest.recipe || {};
    const obj = OBJECTIVES[r.objectiveType] || OBJECTIVES.any_observation;
    const tax = TAXON_FLAVORS[r.iconicTaxon] || TAXON_FLAVORS.Any;
    const isCompletedQuest = ["completed", "complete"].includes(
      String(quest.status || "").toLowerCase()
    );
    const isArchived = isArchivedQuest(quest);
    const isActiveQuest = String(quest.status || "").toLowerCase() === "active";

    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop";
    root.dataset.questStatusId = String(quest.id);

    root.innerHTML = `
      <div class="gw-quest-modal">
        <div class="gw-quest-modal-title">${esc(getFlavorIcon(quest))} ${esc(quest.title)}</div>
        <div data-gw-quest-continuity="${esc(quest.id)}">${window.GridWildQuestContinuity?.notice?.(quest.id) || ""}</div>
        <div class="gw-quest-modal-subtitle">
          ${esc(quest.description || obj.summary)}
        </div>

        <div class="gw-quest-status-grid">
          <div class="gw-quest-status-line">
            <span>Status</span>
            <span>${esc(statusLabel(quest.status))}</span>
          </div>

          <div class="gw-quest-status-line">
            <span>Difficulty</span>
            <span>${esc(difficultyLabel(r.difficulty))}</span>
          </div>

          <div class="gw-quest-status-line">
            <span>Target flavor</span>
            <span>${esc(tax.icon)} ${esc(r.surveyRules?.taxon || tax.label)}</span>
          </div>

          <div class="gw-quest-status-line">
            <span>Arena</span>
            <span>${esc(r.surveyRules ? "Survey square" : RANGE_LABELS[r.range] || r.range)}</span>
          </div>

          <div class="gw-quest-status-line">
            <span>Timeframe</span>
            <span>${esc(r.surveyRules ? (r.surveyRules.startDate ? r.surveyRules.startDate+" – "+r.surveyRules.endDate : "Ongoing") : TIMEFRAME_LABELS[r.timeframe] || r.timeframe)}</span>
          </div>

          <div class="gw-quest-status-line">
            <span>Evidence</span>
            <span>${esc(evidenceLabel(r))}</span>
          </div>

          <div class="gw-quest-status-line">
            <span>Reward</span>
            <span>${esc(quest.pointValue)} Wildpoints</span>
          </div>
        </div>

        ${
          isIdentificationQuest(quest) && window.GridWildIdentify
            ? window.GridWildIdentify.renderQuestEvidencePanel(quest)
            : window.GridWildQuestEvidence
              ? window.GridWildQuestEvidence.renderQuestEvidencePanel(quest)
              : `
              <div class="gw-quest-modal-subtitle" style="margin-top:14px;">
                Evidence matching is not loaded yet.
              </div>
            `
        }

      <div class="gw-quest-actions gw-quest-actions-four">
      <button class="gw-quest-btn secondary" id="gwQuestCloseBtn">Close</button>
      ${
        isCompletedQuest
          ? `
        <button class="gw-quest-btn primary" id="gwQuestArchiveBtn" data-gw-quest-online="${esc(quest.id)}" ${window.GridWildQuestContinuity?.isReadOnly?.(quest) ? "disabled" : ""}>Archive</button>
      `
          : isArchived
            ? `
        <button class="gw-quest-btn secondary" type="button" disabled>Archived</button>
      `
            : isActiveQuest
              ? `
        <button class="gw-quest-btn danger" id="gwQuestAbandonBtn" data-gw-quest-online="${esc(quest.id)}" ${window.GridWildQuestContinuity?.isReadOnly?.(quest) ? "disabled" : ""}>Abandon</button>
      `
              : `
        <button class="gw-quest-btn primary" id="gwQuestEmbarkBtn" data-gw-quest-online="${esc(quest.id)}" ${window.GridWildQuestContinuity?.isReadOnly?.(quest) ? "disabled" : ""}>Embark!</button>
      `
      }
      <button class="gw-quest-btn secondary" id="gwQuestPartyBtn" data-gw-quest-online="${esc(quest.id)}" data-gw-quest-terminal="${isCompletedQuest || isArchived}" ${isCompletedQuest || isArchived || window.GridWildQuestContinuity?.isReadOnly?.(quest) ? "disabled" : ""}>Start Party</button>
      <button class="gw-quest-btn secondary" id="gwQuestCompleteBtn" data-gw-quest-online="${esc(quest.id)}" data-gw-quest-terminal="${isCompletedQuest || isArchived}" ${isCompletedQuest || isArchived || window.GridWildQuestContinuity?.isReadOnly?.(quest) ? "disabled" : ""}>
        ${isCompletedQuest ? "Completed" : isArchived ? "Archived" : "Mark Complete"}
      </button>
      </div>
    `;

    document.body.appendChild(root);
    if (!isIdentificationQuest(quest)) {
      window.GridWildQuestEvidence?.bindQuestEvidencePanel?.(root, quest);
    }

    root.addEventListener("click", (evt) => {
      if (evt.target === root) closeModal(root);
    });

    root.querySelector("#gwQuestCloseBtn").onclick = () => {
      document.querySelectorAll(".gw-quest-modal-backdrop").forEach((el) => el.remove());
    };

    if (isCompletedQuest) {
      updateCompletedQuestPartyButton(root, quest.dbId || quest.id);
    }

    root.querySelector("#gwQuestArchiveBtn")?.addEventListener("click", async () => {
      const ok = await archiveQuest(quest.dbId || quest.id);
      if (ok) {
        closeModal(root);
        openQuestArchive();
      }
    });

    root.querySelector("#gwQuestAbandonBtn")?.addEventListener("click", async () => {
      const ok = await openQuestConfirmDialog({
        title: "Abandon Quest?",
        message: "This quest will disappear from your quest list.",
        subject: quest.title || "Untitled Quest",
        confirmLabel: "Abandon",
        cancelLabel: "Keep Quest",
        danger: true
      });
      if (!ok) return;

      const abandoned = await abandonQuest(quest.dbId || quest.id);
      if (abandoned) closeModal(root);
    });

    root.querySelector("#gwQuestEmbarkBtn")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const acceptedQuest = await acceptAndEmbarkQuest(quest);
        if (acceptedQuest) closeModal(root);
      } catch (err) {
        console.error("Accept quest failed:", err);
        alert(`Could not accept quest: ${err.message}`);
      } finally {
        button.disabled = false;
      }
    });

    root.querySelector("#gwQuestPartyBtn")?.addEventListener("click", async (evt) => {
      if (isCompletedQuest) {
        evt.preventDefault();
        await openQuestPartyRecap(quest.dbId || quest.id);
        return;
      }

      if (!window.GridWildParty?.createPartyFromQuest) {
        alert("Party system is not loaded.");
        return;
      }

      try {
        if (isIdentificationQuest(quest)) {
          const ok = await window.GridWildIdentify?.ensureLinkedAccount?.({
            reason: "accept",
            quest
          });
          if (!ok) return;
        }

        if (quest.source === "db" || quest.dbId) {
          const questId = quest.dbId || quest.id;
          const accepted = await window.GridWildAPI.acceptQuest(questId);
          await window.GridWildAPI.setActiveQuest(questId);

          quest.status = "active";

          quest.startedAt = accepted.player_quest?.accepted_at || quest.startedAt || nowISO();

          window.__gwState = window.__gwState || {};
          window.__gwState.activeQuestId = questId;
          updateRuntimeQuestPlayerState(questId, accepted.player_quest, {
            status: "active",
            accepted_at: quest.startedAt
          });

          window.GridWildParty.createPartyFromQuest(quest);

          closeModal(root);
          renderQuestListIntoPage();
          window.refreshQuestBadge?.();

          if (window.GridWildQuestLayer) {
            window.GridWildQuestLayer.embark(quest);
          }

          return;
        }

        alert("This old local quest cannot start an online party.");
      } catch (err) {
        console.error("Could not start quest party:", err);
        alert(`Could not start quest party: ${err.message}`);
      }
    });

    root.querySelector("#gwQuestCompleteBtn").onclick = async () => {
      const owner = questOwner();
      try {
        if (isIdentificationQuest(quest)) {
          const linked = await window.GridWildIdentify?.ensureLinkedAccount?.({
            reason: "submit",
            quest
          });
          if (!linked) return;

          const progress = window.GridWildIdentify?.getQuestProgress?.(quest) || {
            claimed: 0,
            target: 1
          };
          if (progress.claimed < progress.target) {
            alert(
              `This identification quest needs ${progress.target - progress.claimed} more ID claim${progress.target - progress.claimed === 1 ? "" : "s"}.`
            );
            return;
          }
        } else if (window.GridWildQuestEvidence?.getQuestProgress) {
          const progress = window.GridWildQuestEvidence.getQuestProgress(quest);
          if (progress.claimed < progress.target) {
            const remaining = progress.target - progress.claimed;
            const unit =
              progress.mode === "target_cells"
                ? `target square${remaining === 1 ? "" : "s"}`
                : `evidence claim${remaining === 1 ? "" : "s"}`;
            alert(`This quest needs ${remaining} more ${unit}.`);
            return;
          }
        }

        if (quest.source === "db" || quest.dbId) {
          const result = await window.GridWildAPI.completeQuest(quest.dbId || quest.id);
          if (owner !== questOwner()) return;

          window.__gwState = window.__gwState || {};
          window.__gwState.player = result.player;
          updateRuntimeQuestPlayerState(quest.dbId || quest.id, result.player_quest, {
            status: "completed",
            completed_at: result.player_quest?.completed_at || new Date().toISOString()
          });
          quest.status = "completed";
          quest.completedAt = new Date().toISOString();
          // The continuity listener handles this same event for automatic claims.
          window.dispatchEvent(new CustomEvent("gwQuestFinished", {
            detail: { quest, alreadyRewarded: result.already_rewarded }
          }));
          window.GridWildPlayerUI?.refreshPlayerUI?.();

          window.refreshQuestBadge?.();
          closeModal(root);
          renderQuestListIntoPage();

          alert(
            result.already_rewarded
              ? "Quest already completed."
              : `Quest complete! +${result.reward} 🍃`
          );

          return;
        }

        alert("This old local quest cannot be completed online.");
      } catch (err) {
        console.error("Complete quest failed:", err);
        alert(`Could not complete quest: ${err.message}`);
      }
    };
  }

  function openQuestRecipeCreator() {
    injectStyles();

    const savedSurveys = window.GridWildSurveyDesigner?.loadSurveys?.() || [];

    const allSurveyOptions = [CAMPAIGNS.none, ...savedSurveys];

    const surveyRadiosHtml = allSurveyOptions
      .map(
        (c) => `
  <div class="gw-rowline">
    <label style="display:flex;align-items:center;gap:8px;margin:0;">
      <input
        type="radio"
        name="gwQuestSurvey"
        value="${esc(c.id)}"
        ${c.id === "none" ? "checked" : ""}
      >
      <span>${esc(c.name || "Untitled Survey")}</span>
    </label>

    <button
      class="gw-mini-btn gwSurveyInfoBtn"
      data-survey-id="${esc(c.id)}"
      type="button"
    >
      Info
    </button>
  </div>
`
      )
      .join("");

    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop gw-survey-recipe";

    root.innerHTML = `
      <div class="gw-quest-modal">
        <div class="gw-quest-modal-title">Generate Quest</div>
        <div class="gw-quest-modal-subtitle">
          Choose a saved survey to generate a field quest using its own rules, or build a standalone quest.
        </div>

        <div class="gw-quest-form">

        <div class="gw-quest-field">
            <label>Quest target location</label>
            <select id="gwQuestTargetLocation">
            <option value="specific_square">Specific square</option>
            <option value="area_3x3" selected>Area range: 3×3 squares</option>
            <option value="area_20x20">Area range: 20×20 squares</option>
            <option value="anywhere">Anywhere</option>
            </select>
        </div>

          <div class="gw-quest-field">
            <label>Range / arena</label>
            <select id="gwQuestRange">
              <option value="here">Here</option>
              <option value="1min">1 minute walk</option>
              <option value="5min">5 minute walk</option>
              <option value="15min">15 minute walk</option>
              <option value="anywhere">Anywhere</option>
            </select>
            <small>Walks estimate straight-line distance from your GPS position or the map center. Check access before heading out.</small>
          </div>

          <div class="gw-quest-field">
            <label>Target taxon flavor</label>
            <select id="gwQuestTaxon">
              <option value="Any">Any life 🌎</option>
              <option value="Insecta">Insects 🐛</option>
              <option value="Plantae">Plants 🌿</option>
              <option value="Fungi">Fungi 🍄</option>
              <option value="Aves">Birds 🐦</option>
              <option value="Mammalia">Mammals 🦝</option>
            </select>
          </div>

          <div class="gw-quest-field">
            <label>Objective</label>
            <select id="gwQuestObjective">
              <option value="any_observation">Make any observation</option>
              <option value="new_square_taxon">New taxon for this square</option>
              <option value="underobserved">Under-observed life</option>
              <option value="revisit_fading">Revisit fading territory</option>
              <option value="identify_unknowns">Identify unknowns</option>
            </select>
            <small id="gwQuestObjectiveNote" hidden>Use this as a field prompt. Credit checks the observation, place, time and taxon.</small>
          </div>

          <div class="gw-quest-field">
            <label>Quantity</label>
            <input id="gwQuestQuantity" type="number" min="1" max="5" step="1" value="1" required />
          </div>

          <div class="gw-quest-field">
            <label>Difficulty: <span id="gwQuestDifficultyLabel">Easy</span></label>
            <input id="gwQuestDifficulty" type="range" min="1" max="5" step="1" value="1" />
          </div>

          <div class="gw-quest-field">
            <label>Timeframe</label>
            <select id="gwQuestTimeframe">
              <option value="now">Right now</option>
              <option value="today" selected>Today</option>
              <option value="week">This week</option>
              <option value="weekend">This weekend</option>
            </select>
          </div>

          <div class="gw-quest-field">
            <label>Evidence requirement</label>
            <select id="gwQuestEvidence">
              <option value="photo_gps20">Photo + GPS ≤20 m</option>
              <option value="photo">Photo only</option>
              <option value="observation">Observation only</option>
              <option value="identification" disabled>Identification claim</option>
            </select>
          </div>
          <small>Standalone quests are for practice and award no Wildpoints.</small>
        </div>

        <div class="gw-quest-field">
        <label>Survey</label>
        <p id="gwSurveyRecipeNote" class="gw-quest-modal-subtitle" hidden></p>
        <div id="gwQuestSurveyRadios">
            ${surveyRadiosHtml}
        </div>
        </div>

        <p class="gw-quest-modal-subtitle" id="gwQuestCreateError" role="alert" hidden></p>
        <div class="gw-quest-actions">
          <button class="gw-quest-btn secondary" id="gwQuestCancelBtn">Cancel</button>
          <button class="gw-quest-btn primary" id="gwQuestCreateBtn">Create Quest</button>
        </div>
      </div>
    `;

    document.body.appendChild(root);

    const diff = root.querySelector("#gwQuestDifficulty");
    const chosen=()=>savedSurveys.find(c=>c.id===root.querySelector('input[name="gwQuestSurvey"]:checked')?.value);
    const note=root.querySelector("#gwSurveyRecipeNote");
    root.querySelector("#gwQuestSurveyRadios").onchange=()=>{
      const survey=chosen();
      root.querySelector(".gw-quest-form").style.display=survey?"none":"";
      note.hidden=!survey;
      note.textContent=survey?surveySummary(survey):"";
    };
    for(const btn of root.querySelectorAll(".gwSurveyInfoBtn"))btn.onclick=()=>openSurveyInfo(btn.dataset.surveyId);
    const diffLabel = root.querySelector("#gwQuestDifficultyLabel");

    diff.addEventListener("input", () => {
      diffLabel.textContent = difficultyLabel(diff.value);
    });

    const objective = root.querySelector("#gwQuestObjective");
    const evidence = root.querySelector("#gwQuestEvidence");
    const quantity = root.querySelector("#gwQuestQuantity");
    const location = root.querySelector("#gwQuestTargetLocation");
    const range = root.querySelector("#gwQuestRange");
    const create = root.querySelector("#gwQuestCreateBtn");
    const error = root.querySelector("#gwQuestCreateError");
    const showError = message => {
      error.textContent = message;
      error.hidden = false;
    };

    range.onchange = () => {
      if (range.value === "anywhere") location.value = "anywhere";
      else if (location.value === "anywhere") location.value = "area_3x3";
    };
    location.onchange = () => {
      if (location.value === "anywhere") range.value = "anywhere";
      else if (range.value === "anywhere") range.value = "here";
    };
    objective.addEventListener("change", () => {
      const identify = objective.value === "identify_unknowns";
      root.querySelector("#gwQuestObjectiveNote").hidden = identify || objective.value === "any_observation";
      location.disabled = range.disabled = evidence.disabled = identify;
      if (identify) {
        location.value = range.value = "anywhere";
        evidence.value = "identification";
        if (Number(quantity.value) < 3) quantity.value = "3";
      } else if (evidence.value === "identification") {
        evidence.value = "photo_gps20";
      }
    });

    root.addEventListener("click", (evt) => {
      if (evt.target === root) closeModal(root);
    });

    root.querySelector("#gwQuestCancelBtn").onclick = () => closeModal(root);

    create.onclick = async () => {
      if (chosen()) return generateSurveyQuest(chosen(), create);
      if (!quantity.reportValidity()) return;
      if (navigator.onLine === false) return showError("Reconnect to create a quest.");
      const anywhere = range.value === "anywhere" || location.value === "anywhere";
      const recipe = {
        range: anywhere ? "anywhere" : range.value,
        targetLocation: anywhere ? "anywhere" : location.value,
        surveyId: "none",
        iconicTaxon: root.querySelector("#gwQuestTaxon").value,
        objectiveType: root.querySelector("#gwQuestObjective").value,
        difficulty: Number(root.querySelector("#gwQuestDifficulty").value),
        timeframe: root.querySelector("#gwQuestTimeframe").value,
        evidence: root.querySelector("#gwQuestEvidence").value,
        quantity: Number(root.querySelector("#gwQuestQuantity").value || 1)
      };

      create.disabled = true;
      create.textContent = "Creating…";
      error.hidden = true;
      try {
        recipe.target = manualTarget(recipe.targetLocation, recipe.range);
        const description = isIdentificationQuest(recipe)
          ? `Identify ${recipe.quantity} unknown iNaturalist observation${recipe.quantity === 1 ? "" : "s"}.`
          : `${OBJECTIVES[recipe.objectiveType].summary} ${anywhere ? "Any location counts." : "Observe inside the marked target."}`;
        await startQuestFromRecipe(recipe, {
          source: "manual", description,
          shouldContinue: () => root.isConnected,
          onError: showError
        });
      } catch (err) {
        showError(err.message);
      } finally {
        create.disabled = false;
        create.textContent = "Create Quest";
      }
    };
  }

  function refreshOpenQuestStatus() {
    const root = document.querySelector(".gw-quest-modal-backdrop[data-quest-status-id]");
    if (!root) return;
    if (document.querySelector(".gw-quest-modal-backdrop:not([data-quest-status-id])")) return;
    const id = root.dataset.questStatusId,
      modal = root.querySelector(".gw-quest-modal"),
      scroll = modal?.scrollTop || 0;
    const focused = document.activeElement?.id;
    if (!getDbQuests().some((quest) => String(quest.id) === id)) {
      root.remove();
      return;
    }
    openQuestStatus(id);
    const next = document.querySelector(
      ".gw-quest-modal-backdrop[data-quest-status-id] .gw-quest-modal"
    );
    if (next) next.scrollTop = scroll;
    if (focused) document.getElementById(focused)?.focus?.({ preventScroll: true });
  }
  function renderQuestListHtml() {
    const quests = getVisibleQuests();
    const beginner = window.GridWildOnboarding?.beginnerDeferred?.() &&
      !getDbQuests().some(q => q.issuanceSource === "onboarding" && isPlayerTrackedQuest(q))
      ? '<button class="gw-mini-btn" id="gwResumeBeginnerQuest" type="button">Try the Beginner Quest</button>'
      : "";

    if (!quests.length) {
      return `
        ${beginner || '<div class="gw-muted">None yet.</div>'}
        <button class="gw-mini-btn gw-quest-archive-open-btn" type="button" style="margin-top:10px;width:100%;">
            View Archive
        </button>
        `;
    }

    return `
        ${beginner}
        <div data-gw-quest-continuity="${esc(window.__gwState?.activeQuestId || "")}">${window.GridWildQuestContinuity?.notice?.(window.__gwState?.activeQuestId) || ""}</div>
        <div class="gw-list">
        ${quests
          .map((q) => {
            const r = q.recipe || {};
            const sClass = statusClass(q.status);

            return `
              <div class="gw-rowline gw-quest-row ${q.status === "active" ? "is-active-quest" : ""} ${q.status === "completed" ? "is-completed-quest" : ""}"
                data-quest-id="${esc(q.id)}">
                <span class="gw-quest-row-main">
                    <span class="gw-quest-icon">${esc(getFlavorIcon(q))}</span>

                    <span class="gw-quest-row-controls">
                        <span class="gw-quest-status-stack">
                        <span class="gw-quest-pill ${esc(sClass)}">${esc(statusLabel(q.status))}</span>
                        <span class="gw-muted gw-quest-difficulty">${esc(difficultyLabel(r.difficulty))}</span>
                        </span>
                        ${
                          ["completed", "complete"].includes(String(q.status || "").toLowerCase())
                            ? `
                          <button
                            class="gw-mini-btn gw-quest-row-archive-btn"
                            data-quest-id="${esc(q.id)}"
                            type="button"
                          >
                            Archive
                          </button>
                        `
                            : ""
                        }
                    </span>

                    <span class="gw-quest-row-text">
                    <span class="gw-quest-row-title">${esc(q.title)}</span>
                      <span class="gw-muted gw-quest-row-sub">
                        ${
                          q.description
                            ? esc(q.description)
                            : `${esc(RANGE_LABELS[r.range] || r.range)} · ${esc(TIMEFRAME_LABELS[r.timeframe] || r.timeframe)}`
                        }
                      </span>
                    </span>
                </span>
                </div>
            `;
          })
          .join("")}
        </div>
        <button class="gw-mini-btn gw-quest-archive-open-btn" type="button" style="margin-top:10px;width:100%;">
            View Archive
        </button>
    `;
  }

  function bindQuestSheetControls(root = document) {
    injectStyles();
    window.GridWildOfflineField?.update(root);

    if (root.dataset.questSheetBound === "true") return;
    root.dataset.questSheetBound = "true";

    root.addEventListener("click", (evt) => {
      if (evt.target.closest("#gwResumeBeginnerQuest")) {
        evt.stopPropagation();
        window.GridWildOnboarding?.showBeginnerQuest();
        return;
      }
      const generateBtn = evt.target.closest("#gwGenerateQuestBtn");
      if (generateBtn && root.contains(generateBtn)) {
        Promise.resolve(window.ensureGridWildSurveyDataLoaded?.()).catch(()=>{}).then(openQuestRecipeCreator);
        return;
      }

      const surveysBtn = evt.target.closest("#gwExploreSurveysBtn");
      if (surveysBtn && root.contains(surveysBtn)) {
        Promise.resolve(window.ensureGridWildSurveyDataLoaded?.()).catch(()=>{}).then(openSurveyExplorer);
        return;
      }

      const rowArchiveBtn = evt.target.closest(".gw-quest-row-archive-btn");
      if (rowArchiveBtn && root.contains(rowArchiveBtn)) {
        evt.preventDefault();
        evt.stopPropagation();
        archiveQuest(rowArchiveBtn.dataset.questId);
        return;
      }

      const archiveOpenBtn = evt.target.closest(".gw-quest-archive-open-btn");
      if (archiveOpenBtn && root.contains(archiveOpenBtn)) {
        openQuestArchive();
        return;
      }

      const questRow = evt.target.closest(".gw-quest-row");
      if (questRow && root.contains(questRow)) {
        openQuestStatus(questRow.dataset.questId);
        return;
      }

      const dailyRow = evt.target.closest(".gw-daily-quest-row");
      if (dailyRow && root.contains(dailyRow)) {
        const idx = Number(dailyRow.dataset.dailyQuestIndex);
        const daily = DAILY_QUESTS[idx];
        if (daily) {
          startQuestFromRecipe(daily.recipe, {
            title: daily.title,
            description: daily.description,
            source: "today"
          });
        }
      }
    });
  }

  function renderQuestListIntoPage() {
    const el = document.getElementById("gwQuestListBody");
    if (!el) return;

    el.innerHTML = renderQuestListHtml();

    // Only bind controls inside the newly replaced quest-list body.
    bindQuestSheetControls(el);
  }

  function renderDailyQuestsHtml() {
    const locale = getQuestLocale();
    const fix = getGpsFix();
    if (fix && !localeMatchesFix(fix)) {
      scheduleQuestLocaleRefresh(fix);
    }

    return `
    <div class="gw-muted" style="font-size:11px;margin-bottom:8px;">
      Seeded from ${esc(locale.source === "gps" ? "your GPS locale" : "the current map area")}: ${esc(locale.shortLabel)}
    </div>
    <div class="gw-list">
      ${DAILY_QUESTS.map((q, idx) => {
        const r = q.recipe || {};
        const t = r.target || {};
        const quantityText = isIdentificationQuest(r) ? ` - ${Number(r.quantity || 1)} IDs` : "";
        const targetText =
          r.targetLocation === "anywhere"
            ? "Anywhere"
            : `${TARGET_LOCATION_LABELS[r.targetLocation]} · ${t.placeName || t.cellKey || "test target"}`;

        return `
          <div class="gw-rowline gw-daily-quest-row" data-daily-quest-index="${idx}" style="cursor:pointer;">
            <span>
              <span>${esc(q.title)}</span>
              <span class="gw-muted" style="display:block;font-size:11px;">
                ${esc(targetText)} · ${esc(difficultyLabel(r.difficulty))}${esc(quantityText)}
              </span>
              ${
                q.description
                  ? `
                <span class="gw-muted" style="display:block;font-size:10.5px;margin-top:3px;">
                  ${esc(q.description)}
                </span>
              `
                  : ""
              }
            </span>
            <span class="gw-quest-icon">${esc(TAXON_FLAVORS[r.iconicTaxon]?.icon || "🌎")}</span>
          </div>
        `;
      }).join("")}
    </div>
  `;
  }

  function surveySummary(c){
    const dates=c.timeRange && c.timeRange!=="permanent" ?
      (c.startDate&&c.endDate?c.startDate+" – "+c.endDate:"Dates required"):"Ongoing";
    return (c.targetTaxon==="Any"?"Any life":c.targetTaxon||"Any life")+" · "+dates+" · One square · Photo with GPS ≤20 m · 0 Wildpoints";
  }
  async function generateSurveyQuest(c,button){
    button.disabled=true;
    try{
      await startQuestFromRecipe({surveyId:c.id,targetLocation:"specific_square",timeframe:"permanent",evidence:"photo_gps20"},
        {title:"Survey · "+c.name,source:"manual"});
    }finally{button.disabled=false}
  }

  function getSurveyById(surveyId) {
    const saved = window.GridWildSurveyDesigner?.loadSurveys?.() || [];
    return saved.find((c) => c.id === surveyId) || CAMPAIGNS[surveyId] || null;
  }

  function isSavedSurvey(surveyId) {
    const saved = window.GridWildSurveyDesigner?.loadSurveys?.() || [];
    return saved.some((c) => c.id === surveyId);
  }

  function currentPlayerId() {
    return window.GridWildAPI?.getPlayerId?.() || window.__gwState?.player?.id || null;
  }

  function isOwnedSurvey(c) {
    const ownerId = c?.owner_player_id || c?._dbRow?.owner_player_id || null;

    // Local fallback surveys have no DB owner metadata, so treat them as editable by
    // this client. DB-backed rows are owner-gated.
    if (!ownerId && isSavedSurvey(c?.id)) return true;

    return !!ownerId && ownerId === currentPlayerId();
  }

  function surveyVisibilityLabel(c) {
    if (CAMPAIGNS[c?.id]) return "Campaign";
    if (isOwnedSurvey(c)) return "Mine";

    const mode = c?.public_mode || c?.publicMode || c?._dbRow?.public_mode || "private";
    if (mode === "public") return "Public";
    if (mode === "unlisted") return "Unlisted";
    return "Private";
  }

  function surveyPublicMode(c) {
    return c?.public_mode || c?.publicMode || c?._dbRow?.public_mode || "private";
  }

  function canShareSurvey(c) {
    return isOwnedSurvey(c) && ["public", "unlisted"].includes(surveyPublicMode(c));
  }

  function surveyShareUrl(surveyId) {
    return window.GridWildLinks.create("survey", surveyId);
  }

  async function copySurveyShareLink(surveyId) {
    const url = surveyShareUrl(surveyId);

    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(url);
      window.showGridWildToast?.("Survey link copied.");
    } catch {
      prompt("Survey link", url);
    }
  }

  function addSurveyRowToRuntime(row) {
    if (!row?.id) return;

    window.__gwState = window.__gwState || {};
    window.__gwState.surveys = [
      row,
      ...(window.__gwState.surveys || []).filter((s) => s.id !== row.id)
    ];
  }

  async function openLinkedSurveyFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const surveyId = params.get("survey");
    if (!surveyId) return;
    if (sharedSurveyOpened) return;

    sharedSurveyOpened=true;
    if (!(await openLinkedSurvey(surveyId))) sharedSurveyOpened=false;
  }

  async function openLinkedSurvey(surveyId) {
    const owner=currentPlayerId();
    try {
      await window.ensureGridWildSurveyDataLoaded?.();
      if(currentPlayerId()!==owner)return;
      const result = await window.GridWildAPI?.getSurveyById?.(surveyId);
      if (currentPlayerId()!==owner) return false;
      if (result?.survey?.id !== surveyId) throw new Error("Survey unavailable");

      addSurveyRowToRuntime(result.survey);
      window.GridWildSurveyLayer?.render?.();
      openSurveyInfo(surveyId);
      return true;
    } catch (err) {
      console.warn("Could not load shared survey:", err);
      window.showGridWildToast?.("That survey link is not available.");
      return false;
    }
  }

  function openSurveyInfo(surveyId) {
    injectStyles();

    const c = getSurveyById(surveyId);
    if (!c) return;

    const saved = isSavedSurvey(surveyId);
    const owned = isOwnedSurvey(c);
    const visibilityLabel = surveyVisibilityLabel(c);
    const shareable = canShareSurvey(c);
    const g = c.geometries || {};

    const anatomy =
      Array.isArray(c.anatomy) && c.anatomy.length
        ? c.anatomy
        : [
            `Boundary: ${g.boundary?.length ? "yes" : "none"}`,
            `Paths: ${(g.paths || []).length}`,
            `Exclusions: ${(g.exclusions || []).length}`,
            `Dense zones: ${(g.denseZones || []).length}`,
            `Assets: ${(g.assets || []).length}`
          ];

    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop";

    root.innerHTML = `
    <div class="gw-quest-modal">
      <div class="gw-quest-modal-title">${esc(c.name || "Untitled Survey")}</div>
      ${window.GridWildOfflineField?.notice || ""}
      <div class="gw-quest-modal-subtitle">
        ${esc(c.description || "No description yet.")}
        <span class="gw-quest-pill" style="margin-left:6px;">${esc(visibilityLabel)}</span>
      </div>

      ${saved?`<div data-survey-progress="${esc(surveyId)}"></div><details><summary>Survey anatomy</summary>`:""}
      <div class="gw-quest-status-grid">
        ${anatomy
          .map(
            (x) => `
          <div class="gw-quest-status-line">
            <span>Survey anatomy</span>
            <span>${esc(x)}</span>
          </div>
        `
          )
          .join("")}
      </div>

      ${saved?`</details><div class="gw-quest-modal-subtitle">${esc(surveySummary(c))}</div>
        <div class="gw-quest-actions">
          <button class="gw-quest-btn secondary" id="gwSurveyInfoJoin">${window.GridWildSurveyLayer.isJoined(surveyId)?"Leave":"Join"}</button>
          <button class="gw-quest-btn primary" id="gwSurveyGenerate">Generate quest</button>
        </div>`:""}
      <div class="gw-quest-actions ${shareable ? "gw-quest-actions-four" : owned ? "three" : ""}">
        <button class="gw-quest-btn secondary" id="gwSurveyInfoClose">Close</button>

        ${
          owned
            ? `
          <button class="gw-quest-btn danger" id="gwSurveyInfoDelete">Delete</button>
          <button class="gw-quest-btn primary" id="gwSurveyInfoEdit">Edit</button>
        `
            : ""
        }

        ${
          shareable
            ? `
          <button class="gw-quest-btn secondary" id="gwSurveyInfoShare">Share</button>
          ${window.GridWildAndroidLinks ? '<button class="gw-quest-btn secondary" id="gwSurveyInfoCopy">Copy link</button>' : ""}
        `
            : ""
        }
      </div>
    </div>
  `;

    document.body.appendChild(root);

    root.onclick = (evt) => {
      if (evt.target === root) root.remove();
    };

    root.classList.add("gw-survey-info");
    window.GridWildOfflineField?.update(root);
    window.GridWildSurveyProgress?.refresh();
    root.querySelector("#gwSurveyInfoClose").onclick = () => root.remove();
    root.querySelector("#gwSurveyGenerate")?.addEventListener("click",e=>generateSurveyQuest(c,e.currentTarget));
    root.querySelector("#gwSurveyInfoJoin")?.addEventListener("click",async e=>{
      const button=e.currentTarget;
      const layer=window.GridWildSurveyLayer;
      button.disabled=true;
      await (layer.isJoined(surveyId)?layer.leave(surveyId):layer.join(surveyId));
      button.textContent=layer.isJoined(surveyId)?"Leave":"Join";
      button.disabled=!!window.GridWildOfflineField?.readOnly();
    });

    root.querySelector("#gwSurveyInfoShare")?.addEventListener("click", () => {
      if (window.GridWildAndroidLinks)
        return window.GridWildAndroidLinks.share({ title: "GridWild survey", text: c.name, url: surveyShareUrl(surveyId) });
      copySurveyShareLink(surveyId);
    });
    root.querySelector("#gwSurveyInfoCopy")?.addEventListener("click", () => copySurveyShareLink(surveyId));

    root.querySelector("#gwSurveyInfoEdit")?.addEventListener("click", () => {
      document.querySelectorAll(".gw-quest-modal-backdrop").forEach((el) => el.remove());

      window.GridWildSurveyDesigner?.openExisting?.(surveyId);
    });

    root.querySelector("#gwSurveyInfoDelete")?.addEventListener("click", async () => {
      const ok=await openQuestConfirmDialog({title:"Delete survey?",subject:c.name,message:"This removes the survey for all participants. This cannot be undone.",confirmLabel:"Delete survey",danger:true});
      if (!ok) return;

      window.GridWildSurveyDesigner?.deleteSurvey?.(surveyId).then((ok) => {
        if (!ok) return;

        root.remove();

        if (typeof openSurveyExplorer === "function") {
          openSurveyExplorer();
        }
      });
    });
  }

  function openSurveyExplorer() {
    injectStyles();

    const drafts = window.GridWildSurveyDrafts;
    const local = drafts?.list() || [];
    const savedSurveys = window.GridWildSurveyDesigner?.loadSurveys?.() || [];
    const surveyRows = savedSurveys;

    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop";

    root.innerHTML = `
    <div class="gw-quest-modal">
      <div class="gw-quest-modal-title">Survey Explorer</div>
      ${window.GridWildOfflineField?.notice || ""}
      <div class="gw-quest-modal-subtitle">
        Join surveys to enable their field geometry on the HUD map. Only joined surveys can be shown.
      </div>

      ${
        local.length
          ? `<section aria-label="Local survey drafts">
        <h3>On this device</h3>
        <div class="gw-quest-modal-subtitle">These edits haven’t synced. Open a draft to review or retry.</div>
        ${local
          .map(
            ({ draft }, i) => `
          <div class="gw-rowline">
            <span style="min-width:0;overflow-wrap:anywhere">${esc(draft.name || "Untitled Survey")}</span>
            <button type="button" class="gw-mini-btn" data-survey-resume="${i}">Open draft</button>
            <button type="button" class="gw-mini-btn" data-survey-discard="${i}">Discard</button>
          </div>`
          )
          .join("")}
      </section>`
          : ""
      }
      <div class="gw-list">
        ${surveyRows
          .map((c) => {
            const joined = window.GridWildSurveyLayer?.isJoined?.(c.id) || false;
            const visible = window.GridWildSurveyLayer?.isVisible?.(c.id) || false;
            const hasSavedGeometry = savedSurveys.some((x) => x.id === c.id);
            const visibilityLabel = surveyVisibilityLabel(c);

            return `
            <div class="gw-rowline gwSurveyExplorerRow" data-survey-id="${esc(c.id)}" style="cursor:pointer;">
              <span style="min-width:0;">
                <span>${esc(c.name || "Untitled Survey")}</span>
                <span class="gw-muted" style="display:block;font-size:11px;overflow:hidden;text-overflow:ellipsis;">
                  ${esc(c.description || "No description yet.")}
                </span>
                <span data-survey-summary="${esc(c.id)}"></span>
              </span>

              <span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end;">
                <span class="gw-quest-pill">${esc(visibilityLabel)}</span>

                <button
                  class="gw-mini-btn gwSurveyJoinBtn"
                  data-survey-id="${esc(c.id)}"
                  type="button"
                >
                  ${joined ? "Leave" : "Join"}
                </button>

                <button
                  class="gw-mini-btn gwSurveyVisibilityBtn"
                  data-survey-id="${esc(c.id)}"
                  type="button"
                  ${joined && hasSavedGeometry ? "" : "disabled"}
                  title="${joined ? "Show or hide this survey on the HUD map" : "Join survey first"}"
                >
                  ${visible ? "Hide" : "Show"}
                </button>

                <span class="gw-quest-pill">View</span>
              </span>
            </div>
          `;
          })
          .join("")}
      </div>

      <div class="gw-quest-actions">
        <button class="gw-quest-btn secondary" id="gwSurveyExplorerClose">Close</button>
        <button class="gw-quest-btn primary" id="gwNewSurveyBtn">New Survey</button>
      </div>
    </div>
  `;

    document.body.appendChild(root);

    root.onclick = (evt) => {
      if (evt.target === root) root.remove();
    };

    root.classList.add("gw-survey-explorer");
    window.GridWildOfflineField?.update(root);
    window.GridWildSurveyProgress?.refresh();
    root.querySelector("#gwSurveyExplorerClose").onclick = () => root.remove();
    root.querySelectorAll("[data-survey-resume]").forEach((btn) => {
      btn.onclick = () => {
        const item = local[btn.dataset.surveyResume];
        root.remove();
        if (drafts.owner() === item.owner) window.GridWildSurveyDesigner.openLocal(item.draft.id);
      };
    });
    root.querySelectorAll("[data-survey-discard]").forEach((btn) => {
      btn.onclick = async () => {
        const item = local[btn.dataset.surveyDiscard];
        if (
          !(await openQuestConfirmDialog({
            title: "Discard local survey draft?",
            subject: item.draft.name,
            message:
              "This removes only the edits on this device. Any saved survey on GridWild stays unchanged.",
            confirmLabel: "Discard draft",
            cancelLabel: "Keep draft",
            danger: true
          }))
        )
          return;
        if (!root.isConnected || drafts.owner() !== item.owner) return;
        drafts.discard(item);
        root.remove();
        openSurveyExplorer();
      };
    });

    root.querySelector("#gwNewSurveyBtn").onclick = () => {
      root.remove();
      openNewSurveyConfigurator();
    };

    root.querySelectorAll(".gwSurveyExplorerRow").forEach((row) => {
      row.onclick = () => {
        root.remove();
        openSurveyInfo(row.dataset.surveyId);
      };
    });

    for(const button of root.querySelectorAll(".gwSurveyJoinBtn,.gwSurveyVisibilityBtn")){
      button.onclick=async evt=>{
        evt.stopPropagation();
        const id=button.dataset.surveyId;
        const api=window.GridWildSurveyLayer;
        const method=button.classList.contains("gwSurveyJoinBtn")
          ? api.isJoined(id)?"leave":"join"
          : api.isVisible(id)?"hide":"show";
        button.disabled=true;
        await api[method](id);
        if(!root.isConnected)return;
        root.remove();
        openSurveyExplorer();
      };
    }
  }

  function closeSurveyExplorer() {
    document.querySelectorAll(".gw-survey-explorer,.gw-survey-info,.gw-survey-recipe").forEach((el) => el.remove());
  }
  window.addEventListener("gwAccountChanged", closeSurveyExplorer);
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key === "gwPlayerId" || event.key === "gwAccount")
      closeSurveyExplorer();
  });

  function openNewSurveyConfigurator() {
    if (window.GridWildSurveyDesigner?.open) {
      window.GridWildSurveyDesigner.open();
      return;
    }

    alert("Survey Designer module is not loaded. Check js/gw-survey-designer.js in index.html.");
  }

  window.GridWildQuests = {
    loadQuests,
    saveQuests,
    renderQuestListHtml,
    renderQuestListIntoPage,
    renderDailyQuestsHtml,
    startQuestFromRecipe,
    generateDailyQuests,
    openSurveyExplorer,
    openSurveyInfo,
    openLinkedSurveyFromUrl,
    openLinkedSurvey,
    openNewSurveyConfigurator,
    bindQuestSheetControls,
    openQuestStatus,
    refreshOpenQuestStatus,
    openQuestConfirmDialog,
    openQuestRecipeCreator,
    embarkQuest,
    acceptAndEmbarkQuest,
    archiveQuest,
    abandonQuest,
    openQuestArchive,
    getVisibleQuests,
    getArchivedQuests,
    isArchivedQuest,
    isIdentificationQuest,

    constants: {
      TAXON_FLAVORS,
      OBJECTIVES,
      RANGE_LABELS,
      TIMEFRAME_LABELS
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    injectStyles();
    scheduleQuestLocaleRefresh(getGpsFix());
  });

  window.addEventListener("gwUserLocationUpdated", (evt) => {
    const d = evt.detail || {};
    const lat = Number(d.latitude);
    const lng = Number(d.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    scheduleQuestLocaleRefresh({
      lat,
      lng,
      accuracy: Number(d.accuracy) || null,
      source: "gps"
    });
  });

  window.addEventListener("gwBootstrapReady", openLinkedSurveyFromUrl);
  window.addEventListener("gwQuestContinuityChanged", renderQuestListIntoPage);
})();
