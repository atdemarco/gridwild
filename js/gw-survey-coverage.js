// Runs off the HUD render thread. Only square indices and counts leave the worker.
/* global module, importScripts, require */
(function () {
  const node = typeof module !== "undefined" && module.exports;
  if (!node) importScripts("gw-survey-rules.js", "gw-survey-grid.js");
  const rules = node ? require("./gw-survey-rules") : globalThis.GridWildSurveyRules;
  const grid = node ? require("./gw-survey-grid") : globalThis.GridWildSurveyGrid;

  function indexHistory(records, localOnly = false) {
    const byId = new Map();
    for (const obs of records) {
      if (!obs?.id || obs.evidencePending || obs.source === "draft") continue;
      if ((obs.source === "local_photo") !== localOnly) continue;
      byId.set(String(obs.id), obs);
    }
    const cells = new Map();
    for (const obs of byId.values()) {
      if (
        obs.obscuredLocation ||
        !Number.isFinite(obs.lat) ||
        !Number.isFinite(obs.lng) ||
        Math.abs(obs.lat) > 85.051129 ||
        Math.abs(obs.lng) > 180 ||
        !(obs.accuracy > 0 && obs.accuracy <= 20) ||
        obs.hasPhoto === false
      )
        continue;
      const [x, y] = grid.project(obs);
      const key = grid.key(Math.floor(x), Math.floor(y));
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(obs);
    }
    return cells;
  }

  // null means a photo or taxonomy check is still needed.
  function match(filter, obs) {
    if (!rules.dateMatches(filter, obs.observedDate || obs.observed_on)) return false;
    const taxon = {
      name: obs.taxonName || obs.scientific_name,
      id: obs.taxonId,
      iconic_taxon_name: obs.iconic_taxon_name,
      ancestor_ids: obs.ancestorIds,
      ancestors: obs.ancestors
    };
    if (!rules.taxonMatches(filter, taxon) && obs.surveyOrder !== filter.taxon) {
      if (rules.orders.includes(filter.taxon) && taxon.iconic_taxon_name === "Insecta" &&
          !obs.surveyOrder && !obs.ancestorIds?.length && !obs.ancestors?.length) return null;
      return false;
    }
    return (obs.hasPhoto || obs.photo_square_url || obs.photo_url) ? true : null;
  }

  function walkCoverage(surveys, history, ids, start) {
    const trip = new Set(ids.map(String));
    const visited = [...history].filter(([, rows]) => rows.some(o => trip.has(String(o.id))));
    const confirmed = new Set(), prior = new Set();
    if (visited.length) for (const survey of surveys) {
      const filter = rules.validate(survey);
      const { eligible } = grid.prepare(survey.geometries);
      for (const [key, rows] of visited) {
        if (!eligible.has(key)) continue;
        for (const obs of rows) {
          const valid = match(filter, obs);
          if (trip.has(String(obs.id))) {
            if (valid) confirmed.add(key);
          } else if (valid !== false) {
            const time = Date.parse(obs.time_observed_at || obs.observed_on);
            if (!Number.isFinite(time) || time <= start) prior.add(key);
          }
        }
      }
    }
    return { sampled: confirmed.size, added: [...confirmed].filter(key => !prior.has(key)).length };
  }

  function compute(survey, history, detail = true, photos = null) {
    const filter = rules.validate(survey);
    const g = survey.geometries;
    const groups = { assets: [], paths: [], denseZones: [] };
    const counts = new Map();
    let missing = 0;
    function matches(records, confirmed) {
      let n = 0;
      for (const obs of records) {
        const valid = match(filter, obs);
        if (valid) n++;
        else if (confirmed && valid === null) missing++;
      }
      return n;
    }
    function at(key) {
      if (!counts.has(key)) counts.set(key, matches(history.get(key) || [], true));
      return counts.get(key);
    }
    const { eligible } = grid.prepare(g, (group, index, footprint) => {
      if (!detail) return;
      let sampled = 0,
        observations = 0;
      for (const key of footprint) {
        const count = at(key);
        if (count) sampled++;
        observations += count;
      }
      groups[group].push({ total: footprint.size, sampled, observations });
    });
    let observations = 0,
      sampled = 0;
    const bounds = { minIx: Infinity, maxIx: -Infinity, minIy: Infinity, maxIy: -Infinity };
    const hits = [];
    const possible = new Set();
    let drafts = 0;
    if (photos?.size) {
      for (const [key, rows] of photos) {
        if (!eligible.has(key)) continue;
        const n = matches(rows, false);
        drafts += n;
        if (n && !at(key)) possible.add(key);
      }
    }
    for (const key of eligible) {
      const count = at(key);
      if (count) {
        observations += count;
        sampled++;
      }
      if (!detail) continue;
      const [x, y] = key.split(",").map(Number);
      bounds.minIx = Math.min(bounds.minIx, x);
      bounds.maxIx = Math.max(bounds.maxIx, x);
      bounds.minIy = Math.min(bounds.minIy, y);
      bounds.maxIy = Math.max(bounds.maxIy, y);
      if (count) hits.push([x, y]);
    }
    const summary = { total: eligible.size, observations, sampled, missing };
    if (drafts) Object.assign(summary, { drafts, possible: possible.size });
    if (!detail) return summary;
    // Bound the preview independently of the survey's geographic extent.
    const width = bounds.maxIx - bounds.minIx + 1,
      height = bounds.maxIy - bounds.minIy + 1;
    const stride = Math.max(1, Math.ceil(width / 600), Math.ceil(height / 300));
    const w = Math.ceil(width / stride),
      h = Math.ceil(height / stride);
    const pixels = new Uint8Array(w * h);
    for (const key of eligible) {
      const [x, y] = key.split(",").map(Number);
      const i =
        Math.floor((bounds.maxIy - y) / stride) * w + Math.floor((x - bounds.minIx) / stride);
      if (pixels[i] !== 2)
        pixels[i] = counts.get(key) ? 2 : possible.has(key) ? 3 : pixels[i] || 1;
    }
    return { ...summary, groups, hits, bounds, raster: { pixels, w, h, stride } };
  }

  if (node) module.exports = { compute, indexHistory, walkCoverage };
  else {
    let history, photos;
    globalThis.onmessage = ({ data }) => {
      if (data.records) {
        history = indexHistory(data.records);
        photos = data.photos?.length ? indexHistory(data.photos, true) : null;
        return;
      }
      const { id, survey, detail } = data;
      try {
        if (data.walk) {
          const { surveys, ids, start } = data.walk;
          globalThis.postMessage({ id, result: walkCoverage(surveys, history, ids, start) });
          return;
        }
        const result = compute(survey, history, detail, photos);
        globalThis.postMessage({ id, result }, detail ? [result.raster.pixels.buffer] : []);
      } catch (err) {
        globalThis.postMessage({
          id,
          error: err.statusCode === 422 ? err.message : "Could not calculate survey coverage."
        });
      }
    };
  }
})();
