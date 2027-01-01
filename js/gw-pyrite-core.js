// Shared by public Pyrite seeds and the private Personal Atlas. No shared records or state.
(function () {
  const REQUEST_TIMEOUT_MS = 25000;
  const MAX_PAGE_RETRIES = 2;
  const RETRY_DELAY_MS = 1800;
  const REQUEST_GAP_MS = 1250;
  const NEXT_KEY = "gw_inat_observation_read_after";
  let nextRead = 0;
  let queue = Promise.resolve();

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function coordsForApiObs(obs) {
    const coords = obs?.geojson?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;

    if (coords[0] == null || coords[1] == null || coords[0] === "" || coords[1] === "") return null;
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  }

  function isOpenObservation(obs) {
    const geoprivacy = obs?.geoprivacy || "open";
    const taxonGeoprivacy = obs?.taxon_geoprivacy || "open";
    if (obs?.obscured === true || obs?.coordinates_obscured === true) return false;
    if (geoprivacy !== "open") return false;
    if (taxonGeoprivacy !== "open") return false;
    return true;
  }

  function isPreciseEnough(obs, maxAccuracyM) {
    const acc = Number(obs?.positional_accuracy);
    return Number.isFinite(acc) && acc > 0 && acc <= maxAccuracyM;
  }

  function genusFromTaxon(taxon) {
    const sci = String(taxon?.name || "").trim();
    const m = sci.match(/^([A-Z][a-zA-Z-]+)(?:\s|$)/);
    return m ? m[1] : "";
  }

  function observedDate(obs) {
    const raw = obs?.observed_on || obs?.time_observed_at || obs?.created_at || "";
    const text = String(raw || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  }

  function cellForObservation(obs) {
    const api = window.GridWildGrid;
    if (!api?.latLngToCell) return null;
    const cell = api.latLngToCell([obs.lat, obs.lng]);
    return Number.isFinite(cell?.ix) && Number.isFinite(cell?.iy) ? cell : null;
  }

  function dateIsoFromMs(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return null;
    return new Date(ms).toISOString().slice(0, 10);
  }

  function entropy(values) {
    const total = values.reduce((sum, value) => sum + (Number(value) || 0), 0);
    if (!total) return 0;
    return values.reduce((h, value) => {
      const p = (Number(value) || 0) / total;
      return p > 0 ? h - p * Math.log2(p) : h;
    }, 0);
  }

  // The public seed and personal heat use the same lens calculations,
  // but their source records, observers and lifetimes stay separate.
  function heatMetrics({
    count,
    genusSet,
    observers,
    captive,
    iconicCounts,
    monthTotals,
    latestMs,
    medianMs,
    source
  }) {
    const peak = Math.max(...monthTotals);
    const total = monthTotals.reduce((sum, value) => sum + value, 0);
    const dominant = Object.entries(iconicCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "Unknown";

    return {
      count,
      species: genusSet.size,
      genera: genusSet.size,
      observers,
      n_captive: captive,
      iconic_counts: iconicCounts,
      dominant_iconic: dominant,
      iconic_n: Object.keys(iconicCounts).length,
      month_totals: monthTotals,
      peak_month: monthTotals.indexOf(peak) + 1,
      seasonal_strength: total ? peak / total : 0,
      month_entropy: entropy(monthTotals),
      last_observed: dateIsoFromMs(latestMs),
      median_last10_observed: dateIsoFromMs(medianMs),
      last_observed_ms: latestMs,
      median_last10_observed_ms: medianMs,
      nActiveSquares: count > 0 ? 1 : 0,
      activity_score: Math.log1p(count) * (1 + genusSet.size * 0.05),
      source
    };
  }

  function formatFetchError(err) {
    if (err?.name === "AbortError") return "request timed out";
    return err?.message || String(err || "request failed");
  }

  function isRetryableFetchError(err) {
    if (err?.name === "AbortError") return true;
    const message = String(err?.message || "");
    return /HTTP (429|5\d\d)/.test(message);
  }

  function retryAfterMs(headers) {
    const raw = headers?.get?.("retry-after");
    if (!raw) return 60000;
    const seconds = Number(raw);
    if (Number.isFinite(seconds)) return Math.max(1000, seconds * 1000);
    const at = Date.parse(raw);
    return Number.isFinite(at) ? Math.max(1000, at - Date.now()) : 60000;
  }

  async function fetchJsonWithTimeout(url, request) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const resp = await request(url.toString(), {
        signal: controller.signal,
        cache: "no-store"
      });
      if (resp.status === 429 || (resp.status === 503 && resp.headers?.get("retry-after"))) {
        throw Object.assign(new Error("iNaturalist is busy. Try syncing again later."), {
          cooldown: retryAfterMs(resp.headers)
        });
      }
      if (!resp.ok) throw new Error(`iNaturalist request failed: HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      window.clearTimeout(timer);
    }
  }

  // Serialize history, survey, thumbnail and Pyrite page requests. A Web
  // Lock coordinates same-origin tabs. Never hold the lock during backoff.
  async function readPage(url, onWait, guard, request, foreground) {
    async function takeSlot() {
      if (foreground && document.hidden) return { paused: true };
      try {
        nextRead = Math.max(nextRead, Number(localStorage.getItem(NEXT_KEY)) || 0);
      } catch {}
      const wait = nextRead - Date.now();
      if (wait > 0) return { wait };
      guard?.();
      nextRead = Date.now() + REQUEST_GAP_MS;
      try {
        return { data: await fetchJsonWithTimeout(url, request) };
      } catch (error) {
        if (error.cooldown) nextRead = Math.max(nextRead, Date.now() + error.cooldown);
        throw error;
      } finally {
        try {
          localStorage.setItem(NEXT_KEY, String(nextRead));
        } catch {}
      }
    }
    while (true) {
      if (foreground && document.hidden) {
        await new Promise((resolve) =>
          document.addEventListener("visibilitychange", resolve, { once: true })
        );
        continue;
      }
      const locks = window.navigator?.locks;
      const slot = queue.then(() => (locks ? locks.request(NEXT_KEY, takeSlot) : takeSlot()));
      queue = slot.catch(() => {});
      const result = await slot;
      if (result.paused) continue;
      if (!result.wait) return result.data;
      if (result.wait > REQUEST_GAP_MS) onWait?.(result.wait);
      await sleep(Math.min(result.wait, 60000));
    }
  }

  async function fetchInatPageJson(url, progress = {}, onRetry, guard, request = fetch) {
    let lastErr = null;
    const onWait = (ms) =>
      onRetry?.({
        ...progress,
        status: "retrying",
        message: "iNaturalist requested a pause. Retrying in " + Math.ceil(ms / 1000) + " s."
      });

    for (let attempt = 1; attempt <= MAX_PAGE_RETRIES + 1; attempt++) {
      guard?.();
      try {
        return await readPage(url, onWait, guard, request, progress.context === "atlas");
      } catch (err) {
        lastErr = err;
        const canRetry =
          attempt <= MAX_PAGE_RETRIES && (err.cooldown || isRetryableFetchError(err));
        if (!canRetry) break;
        if (err.cooldown) {
          onWait(err.cooldown);
          continue;
        }

        onRetry?.({
          ...progress,
          status: "retrying",
          attempt,
          maxAttempts: MAX_PAGE_RETRIES + 1,
          message: `iNaturalist page ${progress.page || "?"} ${formatFetchError(err)}; retrying`
        });
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }

    throw lastErr || new Error("iNaturalist request failed.");
  }

  window.GridWildPyriteCore = Object.freeze({
    coordsForApiObs,
    isOpenObservation,
    isPreciseEnough,
    genusFromTaxon,
    observedDate,
    cellForObservation,
    dateIsoFromMs,
    heatMetrics,
    formatFetchError,
    fetchInatPageJson,
    retryAfterMs,
    perPage: 200
  });
})();
