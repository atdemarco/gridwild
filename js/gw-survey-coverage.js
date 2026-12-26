// Runs off the HUD render thread. Only square indices and counts leave the worker.
/* global module, importScripts, require */
(function () {
  const node = typeof module !== "undefined" && module.exports;
  if (!node) importScripts("gw-survey-rules.js", "gw-survey-grid.js");
  const rules = node ? require("./gw-survey-rules") : globalThis.GridWildSurveyRules;
  const grid = node ? require("./gw-survey-grid") : globalThis.GridWildSurveyGrid;

  function indexHistory(records) {
    const byId = new Map();
    for (const obs of records) {
      if (!obs?.id || obs.evidencePending || obs.source === "draft") continue;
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

  function compute(survey, history, detail = true) {
    const filter = rules.validate(survey);
    const g = survey.geometries;
    const groups = { assets: [], paths: [], denseZones: [] };
    const counts = new Map();
    let missing = 0;
    function at(key) {
      if (counts.has(key)) return counts.get(key);
      let n = 0;
      for (const obs of history.get(key) || []) {
        if (!rules.dateMatches(filter, obs.observedDate || obs.observed_on)) continue;
        const taxon = {
          name: obs.taxonName || obs.scientific_name,
          id: obs.taxonId,
          iconic_taxon_name: obs.iconic_taxon_name,
          ancestor_ids: obs.ancestorIds,
          ancestors: obs.ancestors
        };
        if (!rules.taxonMatches(filter, taxon) && obs.surveyOrder !== filter.taxon) {
          if (
            rules.orders.includes(filter.taxon) &&
            taxon.iconic_taxon_name === "Insecta" &&
            !obs.surveyOrder &&
            !obs.ancestorIds?.length &&
            !obs.ancestors?.length
          )
            missing++;
          continue;
        }
        if (!(obs.hasPhoto || obs.photo_square_url || obs.photo_url)) {
          missing++;
          continue;
        }
        n++;
      }
      counts.set(key, n);
      return n;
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
      pixels[i] = Math.max(pixels[i], counts.get(key) ? 2 : 1);
    }
    return { ...summary, groups, hits, bounds, raster: { pixels, w, h, stride } };
  }

  if (node) module.exports = { compute, indexHistory };
  else {
    let history;
    globalThis.onmessage = ({ data }) => {
      if (data.records) {
        history = indexHistory(data.records);
        return;
      }
      const { id, survey, detail } = data;
      try {
        const result = compute(survey, history, detail);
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
