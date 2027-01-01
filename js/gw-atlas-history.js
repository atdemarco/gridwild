// Personal history is independent of the map lens, selection and season filter.
// Keep one disposable summary for the linked player, never a second list of observations.
(function () {
  const ranks = new Set([
    "genus",
    "subgenus",
    "section",
    "subsection",
    "series",
    "complex",
    "species",
    "hybrid",
    "subspecies",
    "variety",
    "form",
    "infrahybrid"
  ]);

  function countsGenus(name, rank, sci) {
    if (!name || name === "Unknown" || !/^[A-Z][A-Za-z-]+$/.test(name)) return false;
    if (rank) return ranks.has(rank);
    // Older caches took the first word of a taxon even for families and orders.
    return sci !== name || !!window.GridWildGenusLocal?.knownGenus(name);
  }

  function accumulator() {
    const seen = new Map();
    const byGenus = new Map();
    const calendar = Array.from({ length: 12 }, () => new Set());
    const monthTotals = Array(12).fill(0);
    const dates = new Map();

    function record(name, rank, sci, day) {
      if (!countsGenus(name, rank, sci)) return;

      let item = byGenus.get(name);
      if (!item) {
        item = { count: 0, first: "", last: "", months: Array(12).fill(0) };
        byGenus.set(name, item);
        seen.set(name, "");
      }
      item.count++;
      // Undated finds count once, without inventing a month or encounter date.
      if (day == null || day === window.GridWildPersonalAtlas?.NO_DATE || day === "") return;
      let date = dates.get(day);
      if (!date) {
        const iso =
          typeof day === "number"
            ? new Date(day * 86400000).toISOString().slice(0, 10)
            : String(day).slice(0, 10);
        if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(iso)) return;
        date = { iso, month: Number(iso.slice(5, 7)) - 1 };
        dates.set(day, date);
      }
      const { iso, month } = date;
      item.months[month]++;
      monthTotals[month]++;
      calendar[month].add(name);
      if (!item.first || iso < item.first) item.first = iso;
      if (iso > item.last) {
        item.last = iso;
        seen.set(name, iso);
      }
    }
    return { record, result: { seen, calendar, byGenus, monthTotals } };
  }

  function summarize(rows) {
    const { record, result } = accumulator();
    for (const row of rows) {
      if (row)
        record(
          row.gen ?? row.genus_name,
          row.r || row.taxon_rank,
          row.sci ?? row.scientific_name,
          row.d || row.observed_on || row.t || row.time_observed_at
        );
    }
    return result;
  }

  let current;
  const unavailable = () => ({ ...summarize([]), unavailable: true });

  function matches(job, cache) {
    return (
      !!job &&
      !!cache &&
      !cache.migration &&
      job.player === cache.player_id &&
      job.inat === cache.inat_id &&
      job.login === cache.username &&
      job.count === cache.atlas_count &&
      job.revision === cache.atlas_revision &&
      (job.revision != null || job.rows === cache.observations)
    );
  }
  function invalidate() {
    current = null;
  }
  function checkOwner() {
    if (!matches(current, window.GridWildRecentINat?.getCache?.())) invalidate();
  }
  for (const event of ["gwAccountChanged", "gwINatDisconnected"])
    window.addEventListener?.(event, invalidate);
  for (const event of ["gwRecentINatUpdated", "gwINatAuthChanged"])
    window.addEventListener?.(event, checkOwner);

  // A completed snapshot is cheap to reuse when switching lessons or filters.
  function cached(cache = window.GridWildRecentINat?.getCache?.()) {
    return matches(current, cache) ? current.result : undefined;
  }

  // Synchronous card rendering can use a completed snapshot or the compact
  // list when it covers the entire Atlas. Never infer gaps from a partial list.
  function peek() {
    const cache = window.GridWildRecentINat?.getCache?.();
    const ready = cached(cache);
    if (ready) return ready;
    const rows = cache?.observations || [];
    if (cache?.migration || cache?.atlas_count > rows.length) return unavailable();
    return summarize(rows);
  }

  async function collect(job, rows) {
    if (!job.count || job.count <= rows.length) return summarize(rows);
    if (!job.player || !job.inat) throw Error("Missing Atlas owner");
    // Numeric pages already contain every recent ID. Mixing the two sources
    // would double the counts for the most recent 10,000 sightings.
    const { record, result } = accumulator();
    const atlas = window.GridWildPersonalAtlas;
    let expected,
      scanned = 0;
    await window.GridWildObservationStore.visitAtlasPages(
      [job.player, job.inat],
      (summary) => {
        if (job !== current) return false;
        atlas.assertSnapshot(job, summary);
        expected = summary?.atlas_count;
      },
      (page) => {
        if (job !== current) return false;
        atlas.visitGenusRows(page, record);
        scanned += atlas.size(page);
      }
    );
    if (current === job && scanned !== expected) throw Error("Incomplete Atlas history");
    return result;
  }

  async function read() {
    const recent = window.GridWildRecentINat;
    await recent?.ready?.();
    let cache = recent?.getCache?.();
    if (cache?.migration) return unavailable();
    if (!cache?.observations?.length && !cache?.atlas_count) {
      invalidate();
      return summarize([]);
    }
    if (matches(current, cache)) return current.promise;
    await window.GridWildGenusLocal?.ready?.();
    cache = recent.getCache();
    if (matches(current, cache)) return current.promise;
    if (cache.migration) return unavailable();
    const job = {
      player: cache.player_id,
      inat: cache.inat_id,
      login: cache.username,
      count: cache.atlas_count,
      revision: cache.atlas_revision,
      rows: cache.atlas_revision == null ? cache.observations : null
    };
    current = job;
    job.promise = collect(job, cache.observations)
      .then((result) => {
        if (job !== current || !matches(job, recent.getCache())) return unavailable();
        job.result = result;
        return result;
      })
      .catch((error) => {
        if (job === current) {
          invalidate();
          console.warn("Could not read Personal Atlas history.", error);
        }
        return unavailable();
      });
    return job.promise;
  }

  window.GridWildAtlasHistory = Object.freeze({ read, cached, peek, summarize, countsGenus });
})();
