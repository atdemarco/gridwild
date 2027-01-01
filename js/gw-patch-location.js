/* global module */
// Membership and coverage for the physical location. No camera, network or UI work.
(function (root) {
  function key(patch) {
    // Tile fragments can get new patch IDs as more of an area comes into view.
    const feature = patch.metadata?.basemap_id;
    return patch.source === "osm" && feature
      ? "osm:" + (patch.metadata.tags?.kind || "") + ":" + feature
      : String(patch.id);
  }

  function create(api, tracker) {
    let origin,
      local = [],
      previous = new Map(),
      choices = [],
      pinned = null;
    const boxes = new WeakMap();

    function contains(point, patch) {
      if (!boxes.has(patch)) boxes.set(patch, api.bboxForRings(api.patchRings(patch)));
      const b = boxes.get(patch);
      return (
        b &&
        point.lat >= b.minLat &&
        point.lat <= b.maxLat &&
        point.lng >= b.minLng &&
        point.lng <= b.maxLng &&
        api.pointInRings(point, api.patchRings(patch))
      );
    }

    function update(point, now, refreshLocal = false) {
      if (refreshLocal || !origin || api.distanceM(origin, point) > 50) {
        local = api.namedPatchesAt(point);
        origin = point;
      }
      const candidates = new Map();
      function consider(patch, source) {
        if (!patch?.id) return;
        const id = key(patch);
        const current = candidates.get(id);
        if (current?.patch === patch) return;
        // Keep a known boundary if a pan leaves only a smaller tile fragment.
        const extended =
          current?.source === "local" &&
          source === "local" &&
          (patch.metadata?.clipped_fragment_count || 0) >
            (current.patch.metadata?.clipped_fragment_count || 0);
        if (current?.inside && !extended) return;
        const inside = !!contains(point, patch);
        if (!inside && (current || !tracker.has(id))) return;
        candidates.set(id, { id, patch, inside, source });
      }
      for (const row of api.saved()) consider(row, "saved");
      for (const row of api.previewed()) consider(row, "preview");
      // A map pan can evict a tile or close a preview. Keep its boundary until
      // the physical exit, but respect explicit removal from saved patches.
      for (const row of previous.values()) {
        if (row.source !== "saved") consider(row.patch, row.source);
      }
      for (const row of local) consider(row, "local");
      for (const row of candidates.values()) {
        if (!row.inside) row.distanceM = api.distanceToRingsM(point, api.patchRings(row.patch));
      }
      const { ids, nextCheckMs } = tracker.update(candidates.values(), point.accuracy, now);
      const changed =
        ids.length !== choices.length ||
        choices.some((row) => {
          const id = key(row);
          return !tracker.has(id) || previous.get(id)?.patch !== candidates.get(id)?.patch;
        });
      previous = candidates;
      const previousChoices = choices;
      if (changed) {
        choices = api.orderedPatchChoices(ids.map((id) => candidates.get(id).patch));
        if (!tracker.has(pinned)) pinned = null;
      }
      const selected = choices.find((row) => key(row) === pinned) || choices[0];
      return {
        choices,
        selected,
        entering:
          changed && !!selected && !previousChoices.some((row) => key(row) === key(selected)),
        changed,
        nextCheckMs
      };
    }

    return {
      update,
      select(patch) {
        if (tracker.has(key(patch))) pinned = key(patch);
      },
      reset() {
        tracker.reset();
        previous.clear();
        origin = pinned = null;
        local = [];
        choices = [];
      }
    };
  }

  // Row grouping makes shallow copies. Cache estimates against the underlying
  // geometry so an upload or an overlap switch doesn't resample the polygon.
  const samples = new WeakMap();
  function personalCoverage(api, grid, patch, observations, visitArchived) {
    if (!grid?.latLngToCell) return null;
    const shape = patch.geometry || patch.boundary || patch;
    let sample = samples.get(shape);
    if (!sample || sample.grid !== grid) {
      const { bounds, estimatedCellCount, sampled } = api.patchEcologySample(patch, {
        maxCells: 2400
      });
      if (!bounds) return null;
      sample = { bounds, estimatedCellCount, sampled, grid };
      samples.set(shape, sample);
    }
    const bounds = sample.bounds;
    if (!bounds || !sample.estimatedCellCount) return null;
    const rings = api.patchRings(patch);
    const seen = new Set();
    let observed = 0;
    function count(ix, iy) {
      if (ix < bounds.minIx || ix > bounds.maxIx || iy < bounds.minIy || iy > bounds.maxIy) return;
      const id = ix + "," + iy;
      if (seen.has(id)) return;
      seen.add(id);
      // Use the same cell-center inclusion rule as community coverage, but
      // check every observed square even if the patch's total is estimated.
      const center = api.cellCenterPoint(ix, iy);
      if (center && api.pointInRings(center, rings)) observed++;
    }
    for (const { lat, lng } of observations) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const cell = grid.latLngToCell([lat, lng]);
      if (cell) count(cell.ix, cell.iy);
    }
    visitArchived?.(bounds, count);
    const total = Math.max(sample.estimatedCellCount, observed);
    return { observed, total, sampled: sample.sampled, percent: observed / total };
  }

  root.GridWildPatchLocation = { create, personalCoverage };
})(typeof window === "undefined" ? module.exports : window);
