// The Me layer is a disposable spatial view of this player's local Atlas.
// The ID pages remain authoritative. No personal rows enter the public tile cache.
(function () {
  const spatial = window.GridWildAtlasSpatial;
  const { SIDE, AREA, tileKey, tileOf, localCell, inside, buildIndex } = spatial;
  const DAY = 86400000;
  const MAX_TILES = 64;
  const MAX_CELLS = 4096;
  const isActive = () => window.__gwFilters?.onlyMe === true;

  // The compact recent list is already complete for most users. It also
  // supplies an immediate preview while a longer history opens offline.
  function recentIndex(cache) {
    const rows = cache.observations || [];
    const builder = buildIndex(rows.length);
    for (const row of rows) {
      if (!window.GridWildPersonalAtlas.eligible(row)) continue;
      const cell = window.GridWildPyriteCore.cellForObservation(row);
      if (!cell) continue;
      const day = Date.parse(row.d + "T00:00:00Z") / DAY;
      builder.add(
        cell.ix,
        cell.iy,
        Number.isFinite(day) ? day : window.GridWildPersonalAtlas.NO_DATE,
        row.gen,
        row.sci,
        row.icon,
        row.captive,
        row.id,
        window.GridWildPersonalAtlas.packedTime(day, row.t)
      );
    }
    return builder.finish();
  }

  function accumulate(acc, taxon, month, ms, captive) {
    acc.count++;
    acc.genusSet.add(taxon.genus);
    const key = taxon.group;
    acc.iconicCounts[key] = (acc.iconicCounts[key] || 0) + 1;
    if (captive) acc.captive++;
    if (month === -1) return;
    acc.monthTotals[month]++;
    // Keep only the ten most recent days for the freshness lens.
    const days = acc.newest;
    if (days.length === 10 && ms <= days[0]) return;
    let i = days.length;
    while (i && days[i - 1] > ms) {
      days[i] = days[i - 1];
      i--;
    }
    days[i] = ms;
    if (days.length > 10) days.shift();
  }

  function finishCell(acc, coarse) {
    const days = acc.newest;
    const mid = Math.floor(days.length / 2);
    const medianMs = !days.length
      ? 0
      : days.length % 2
        ? days[mid]
        : (days[mid - 1] + days[mid]) / 2;
    const latestMs = days.at(-1) || 0;
    // Median bins consume only the raw numbers. Defer ISO dates, entropy,
    // dominant group and the other lens calculations to the final bin.
    if (coarse)
      return {
        count: acc.count,
        genera: acc.genusSet.size,
        observers: 1,
        n_captive: acc.captive,
        iconic_counts: acc.iconicCounts,
        month_totals: acc.monthTotals,
        last_observed_ms: latestMs,
        median_last10_observed_ms: medianMs
      };
    return window.GridWildPyriteCore.heatMetrics({
      count: acc.count,
      genusSet: acc.genusSet,
      captive: acc.captive,
      iconicCounts: acc.iconicCounts,
      monthTotals: acc.monthTotals,
      observers: 1,
      medianMs,
      latestMs,
      source: "personal_atlas"
    });
  }

  function filteredView(index, groups, months, period) {
    const { heads, rows, taxa } = index;
    const tiles = new Map();
    let cachedCells = 0;
    // All lenses and Here use the same exact row filters. In particular,
    // selecting two groups must recompute their joint median and richness.
    function visit(key, fn) {
      for (let i = heads.get(key) ?? -1; i >= 0; i = rows[i]) {
        const taxon = taxa[rows[i + 3]];
        if (groups.size && !groups.has(taxon.group)) continue;
        const day = rows[i + 2];
        const packed = rows[i + 1];
        if (period && !period(day, packed >>> 11)) continue;
        const ms = day * DAY;
        const month =
          day === window.GridWildPersonalAtlas.NO_DATE ? -1 : new Date(ms).getUTCMonth();
        if (months && !months.includes(month)) continue;
        fn(packed % AREA, taxon, month, ms, !!(packed & AREA));
      }
    }
    function cells(key, coarse = false) {
      if (!heads.has(key)) return null;
      if (tiles.has(key)) {
        const hit = tiles.get(key);
        tiles.delete(key);
        tiles.set(key, hit);
        return hit;
      }
      const bucket = new Map();
      visit(key, (id, taxon, month, ms, captive) => {
        if (!bucket.has(id))
          bucket.set(id, {
            count: 0,
            captive: 0,
            genusSet: new Set(),
            monthTotals: Array(12).fill(0),
            iconicCounts: {},
            newest: []
          });
        accumulate(bucket.get(id), taxon, month, ms, captive);
      });
      for (const [id, acc] of bucket) bucket.set(id, finishCell(acc, coarse));
      if (coarse) return bucket;
      tiles.set(key, bucket);
      cachedCells += bucket.size;
      while (tiles.size > MAX_TILES || cachedCells > MAX_CELLS) {
        const first = tiles.keys().next().value;
        cachedCells -= tiles.get(first).size;
        tiles.delete(first);
      }
      return bucket;
    }
    function metricsForCell(ix, iy) {
      return cells(tileKey(tileOf(ix), tileOf(iy)))?.get(localCell(ix, iy)) || null;
    }
    const inBounds = (bounds, fn) => spatial.inBounds(heads, bounds, fn);
    function entries(bounds, coarse = false) {
      const result = [];
      inBounds(bounds, (key, x, y) => {
        for (const [id, metrics] of cells(key, coarse)) {
          const ix = x + (id % SIDE),
            iy = y + Math.floor(id / SIDE);
          if (inside(bounds, ix, iy))
            result.push(coarse ? { ix, iy, metrics } : { ix, iy, key: ix + "," + iy, metrics });
        }
      });
      return result;
    }
    // A single wide phone view can include the whole history. Reduce it
    // in aligned blocks so the frame never holds all the fine-cell objects.
    // Keep the last overview for redraws and reuse nearby blocks on a pan.
    const blocks = new Map();
    let overview,
      cachedBins = 0;
    function grouped(bounds, size, reduce) {
      const key = [size, bounds.minIx, bounds.minIy, bounds.maxIx, bounds.maxIy].join("/");
      if (overview?.key === key) return overview;
      const span = Math.ceil(SIDE / size) * size;
      const anchor = (n) => Math.floor(n / span) * span;
      const todo = new Map();
      const frame = { key, items: [], pending: false, fineCount: 0 };
      overview = frame;
      // Include complete bins at either edge, even for non-power-of-two sizes.
      inBounds(bounds, (_, x, y) => {
        for (
          let i = anchor(Math.max(x, bounds.minIx));
          i <= Math.min(x + SIDE - 1, bounds.maxIx);
          i += span
        ) {
          for (
            let j = anchor(Math.max(y, bounds.minIy));
            j <= Math.min(y + SIDE - 1, bounds.maxIy);
            j += span
          ) {
            todo.set(size + "/" + tileKey(i, j), {
              minIx: i,
              minIy: j,
              maxIx: i + span - 1,
              maxIy: j + span - 1
            });
          }
        }
      });
      const work = todo.entries();
      let lastPaint = performance.now();
      function step() {
        const until = performance.now() + 7;
        let next;
        while (!(next = work.next()).done) {
          const [id, area] = next.value;
          let bins = blocks.get(id);
          if (bins) blocks.delete(id);
          else {
            bins = reduce(entries(area, true), size);
            cachedBins += bins.length;
          }
          blocks.set(id, bins);
          while (cachedBins > 8192 || blocks.size > 4096) {
            const oldest = blocks.keys().next().value;
            cachedBins -= blocks.get(oldest).length;
            blocks.delete(oldest);
          }
          for (const item of bins) {
            if (!inside(bounds, item.ix, item.iy)) continue;
            frame.items.push(item);
            frame.fineCount += item.fineItemCount;
          }
          if (performance.now() >= until) {
            frame.pending = true;
            const resume = () => {
              if (
                frame !== overview ||
                current?.index !== index ||
                !valid(current) ||
                current.view?.grouped !== grouped ||
                window.__gwFilters?.showHeat === false
              ) {
                if (frame === overview) overview = null;
                return;
              }
              step();
              if (!frame.pending || performance.now() - lastPaint > 200) {
                lastPaint = performance.now();
                window.scheduleGridHeatCanvasRender?.({ type: "atlas" });
              }
            };
            if (!document.hidden && window.scheduler?.yield) window.scheduler.yield().then(resume);
            else window.requestAnimationFrame(resume);
            return;
          }
        }
        frame.pending = false;
      }
      step();
      return frame;
    }

    function forArea(bounds, selected, fn) {
      if (selected) {
        const byTile = new Map();
        for (const { ix, iy } of selected) {
          const key = tileKey(tileOf(ix), tileOf(iy));
          if (!byTile.has(key)) byTile.set(key, new Set());
          byTile.get(key).add(localCell(ix, iy));
        }
        for (const [key, ids] of byTile) {
          visit(key, (id, taxon, month) => {
            if (ids.has(id)) fn(key, id, taxon, month);
          });
        }
      } else {
        inBounds(bounds, (key, x, y) => {
          visit(key, (id, taxon, month) => {
            if (inside(bounds, x + (id % SIDE), y + Math.floor(id / SIDE)))
              fn(key, id, taxon, month);
          });
        });
      }
    }
    return {
      metricsForCell,
      entries,
      grouped,
      cancelOverview: () => {
        overview = null;
      },
      forArea,
      stats: () => ({ cachedTiles: tiles.size, cachedCells, cachedBins })
    };
  }

  let current = null;
  let activity = null;
  const activityKey = () => activity?.key || "";
  function setActivity(period) {
    activity = period ? {
      key: JSON.stringify(period),
      matches: window.GridWildAtlasActivity.periodMatcher(period)
    } : null;
    invalidate();
  }
  const matches = (job, cache) => isActive() && spatial.matches(job, cache);

  function valid(job) {
    return job === current && matches(job, window.GridWildRecentINat?.getCache?.());
  }

  function redraw() {
    window.GridWildCoarseHeatCache?.invalidate?.();
    window.scheduleGridHeatCanvasRender?.({ type: "atlas" });
    window.dispatchEvent(new CustomEvent("gridwild:heatchange", { detail: { atlas: true } }));
  }

  async function openHistory(job, cache) {
    try {
      const index = await spatial.read(cache);
      if (!valid(job) || !index) return;
      job.index = index;
      job.view = null;
    } catch (error) {
      if (!valid(job)) return;
      job.partial = true;
      console.warn("Could not read Personal Atlas heat.", error);
      window.showGridWildToast?.(
        "Showing recent observations only. Try turning Me off and on again."
      );
    } finally {
      job.loading = false;
    }
    redraw();
  }

  function snapshot() {
    const cache = isActive() && window.GridWildRecentINat?.getCache?.();
    if (!cache?.username) return (current = null);
    if (matches(current, cache)) return current;
    const job = (current = {
      ...spatial.identity(cache),
      index: recentIndex(cache),
      loading: false,
      partial: false
    });
    if (job.player && job.inat && job.count > job.index.count && !cache.migration) {
      job.loading = true;
      job.ready = openHistory(job, cache);
    }
    return job;
  }

  function view() {
    const job = snapshot();
    if (!job) return null;
    const filter = window.GridWildSeasonalityFilter;
    const months = filter?.isActive?.() ? filter.activeMonthIndexes() : null;
    const groups = window.__gwFilters?.iconicTaxa || [];
    const signature = groups.join("|") + ":" + (months || "") + ":" + activityKey();
    if (!job.view || signature !== job.signature) {
      job.signature = signature;
      job.view = filteredView(job.index, new Set(groups.filter(Boolean)), months, activity?.matches);
    }
    return job.view;
  }

  const noMetrics = () => null;
  function cellReader() {
    // Take one authenticated snapshot per synchronous terrain build.
    return view()?.metricsForCell || noMetrics;
  }

  function meterBounds(startX, endX, startY, endY, binSize = 1) {
    const size = window.GridWildGrid.gridSizeM;
    // The incoming edges are snapped to multiples of the fine grid. Round
    // before alignment to avoid losing a row to floating point cancellation.
    const min = (n) => Math.floor(Math.round(n / size) / binSize) * binSize;
    const max = (n) => Math.ceil(Math.round(n / size) / binSize) * binSize - 1;
    return { minIx: min(startX), maxIx: max(endX), minIy: min(startY), maxIy: max(endY) };
  }
  function entriesInMeterBounds(startX, endX, startY, endY) {
    return view()?.entries(meterBounds(startX, endX, startY, endY)) || [];
  }
  function canvasFrame(startX, endX, startY, endY, binSize, reduce) {
    const source = view();
    const bounds = meterBounds(startX, endX, startY, endY, binSize);
    if (source && binSize > 1) return source.grouped(bounds, binSize, reduce);
    source?.cancelOverview();
    const items = source?.entries(bounds) || [];
    return { items, fineCount: items.length, pending: false };
  }

  const empty = () => ({ genera: [], top_observers: [], __metrics: null });
  async function generaRecord(bounds, selected) {
    const job = snapshot();
    if (!job || (!bounds && !selected?.length)) return empty();
    await job.ready;
    if (!valid(job)) return empty();
    const source = view();
    const groups = new Map(),
      active = new Set();
    let count = 0;
    source.forArea(bounds, selected, (key, id, taxon, month) => {
      active.add(key + ":" + id);
      if (!groups.has(taxon))
        groups.set(taxon, {
          iconic_taxon_name: taxon.group,
          genus_name: taxon.genus,
          count: 0,
          month_counts: Array(12).fill(0)
        });
      const row = groups.get(taxon);
      row.count++;
      count++;
      if (month !== -1) row.month_counts[month]++;
    });
    if (!count) return empty();
    // The usual Here dictionary may not have been downloaded before going offline.
    const byName = await window.loadGenusNameToTaxonomyEntryIndex?.().catch(() => null);
    if (!valid(job) || source !== view()) return empty();
    const genera = Array.from(groups.values());
    for (const row of genera) {
      const path = byName?.[row.genus_name]?.path_names;
      row.order_name = path?.[3] || "Unknown";
      row.family_name = path?.[4] || "Unknown";
    }
    const metrics = window.GWMetrics?.buildSquareMetrics?.({ genera });
    return {
      genera,
      top_observers: [
        {
          observer_login: job.login,
          observer_name: "@" + job.login,
          count,
          species: new Set(genera.map((row) => row.genus_name)).size
        }
      ],
      __metrics: metrics ? { ...metrics, observers: 1, nActiveSquares: active.size } : null
    };
  }

  function invalidate() {
    if (current && !valid(current)) current = null;
    window.GridWildCoarseHeatCache?.invalidate?.();
    window.scheduleGridHeatCanvasRender?.({ type: "atlas" });
  }
  window.addEventListener("gwRecentINatUpdated", invalidate);
  window.addEventListener("gridwild:filterschange", () => {
    if (!isActive()) current = activity = null;
  });
  for (const event of ["gwAccountChanged", "gwINatDisconnected"]) {
    window.addEventListener(event, () => {
      current = activity = null;
      if (isActive()) redraw();
    });
  }
  window.GridWildMeOverlayFilter = Object.freeze({
    isActive,
    setActivity,
    activityKey,
    invalidate,
    cellReader,
    metricsForCell: (ix, iy) => cellReader()(ix, iy),
    entriesInMeterBounds,
    canvasFrame,
    generaRecordForBounds: (bounds) => generaRecord(bounds),
    generaRecordForCells: (selected) => generaRecord(null, selected),
    ready: async () => {
      await snapshot()?.ready;
    },
    stats() {
      const job = snapshot();
      return job
        ? {
            loading: job.loading,
            partial: job.partial,
            observations: job.index.count,
            tiles: job.index.heads.size,
            rowBytes: job.index.rows.byteLength,
            idBytes: job.index.ids?.byteLength || 0,
            ...job.view?.stats()
          }
        : null;
    }
  });
})();
