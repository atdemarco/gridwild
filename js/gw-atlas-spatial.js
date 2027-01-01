// Shared by the Me heat layer and private Patch/Path coverage. The tile
// index is independent of the active lens, life groups and season filters.
(function () {
  const SIDE = 32;
  const AREA = SIDE * SIDE;
  const tileKey = (x, y) => x + "," + y;
  const tileOf = (n) => Math.floor(n / SIDE);
  const localCell = (ix, iy) => (iy & (SIDE - 1)) * SIDE + (ix & (SIDE - 1));

  // Four words per observation: link to the next row in this tile, local
  // square + captive flag + time, observation day and a shared genus/group slot.
  // Sparse tiles cost one head pointer, even in a widely scattered history.
  function buildIndex(capacity, keepIds = false) {
    const rows = new Int32Array(capacity * 4);
    // Full archives need IDs to reconcile precise local observations and link
    // to iNaturalist. Small collections already have them in the recent list.
    const ids = keepIds ? new Float64Array(capacity) : null;
    const heads = new Map();
    const slots = new Map(),
      taxa = [];
    let offset = 0;
    function add(ix, iy, day, gen, sci, icon, captive, id, time = 0) {
      if (offset >= rows.length) throw Error("Atlas count changed while reading");
      const key = tileKey(tileOf(ix), tileOf(iy));
      const genus = gen || String(sci || "").split(/\s+/)[0] || "Unknown";
      const group = icon || "Unknown";
      const name = group + "|" + genus;
      if (!slots.has(name)) {
        slots.set(name, taxa.length);
        taxa.push({ genus, group });
      }
      if (ids) ids[offset / 4] = id;
      rows[offset] = heads.get(key) ?? -1;
      // 10 cell bits, one captive bit and 18 bits of observation time.
      rows[offset + 1] = localCell(ix, iy) + (captive ? AREA : 0) + time * 2 * AREA;
      rows[offset + 2] = day;
      rows[offset + 3] = slots.get(name);
      heads.set(key, offset);
      offset += 4;
    }
    return { add, finish: () => ({ heads, rows, ids, taxa, count: offset / 4 }) };
  }

  function inBounds(heads, bounds, fn) {
    const x0 = tileOf(bounds.minIx),
      y0 = tileOf(bounds.minIy);
    const x1 = tileOf(bounds.maxIx),
      y1 = tileOf(bounds.maxIy);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > heads.size) {
      for (const key of heads.keys()) {
        const [x, y] = key.split(",").map(Number);
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) fn(key, x * SIDE, y * SIDE);
      }
    } else {
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = tileKey(x, y);
          if (heads.has(key)) fn(key, x * SIDE, y * SIDE);
        }
      }
    }
  }
  function inside(bounds, x, y) {
    return x >= bounds.minIx && x <= bounds.maxIx && y >= bounds.minIy && y <= bounds.maxIy;
  }

  function visit(index, bounds, fn) {
    const { heads, rows, ids, taxa } = index;
    inBounds(heads, bounds, (key, x, y) => {
      for (let i = heads.get(key) ?? -1; i >= 0; i = rows[i]) {
        const cell = rows[i + 1] % AREA;
        const ix = x + (cell % SIDE),
          iy = y + Math.floor(cell / SIDE);
        if (inside(bounds, ix, iy)) fn(ix, iy, ids[i / 4], rows[i + 2], taxa[rows[i + 3]].genus);
      }
    });
  }

  // A revision can change without changing either the count or the newest ID.
  function identity(cache) {
    return {
      player: cache.player_id,
      inat: cache.inat_id,
      login: cache.username,
      count: cache.atlas_count,
      migrating: !!cache.migration,
      revision: cache.atlas_revision,
      recent: cache.atlas_revision == null ? cache.observations : null
    };
  }
  function matches(job, cache) {
    if (!job || !cache?.username) return false;
    return (
      job.player === cache.player_id &&
      job.inat === cache.inat_id &&
      job.login === cache.username &&
      job.count === cache.atlas_count &&
      job.migrating === !!cache.migration &&
      (cache.atlas_revision == null
        ? job.recent === cache.observations
        : job.revision === cache.atlas_revision)
    );
  }

  let archive;
  const active = (job) => archive === job && matches(job, window.GridWildRecentINat?.getCache?.());
  async function load(job) {
    let builder;
    await window.GridWildObservationStore.visitAtlasPages(
      [job.player, job.inat],
      (summary) => {
        if (!active(job)) return false;
        window.GridWildPersonalAtlas.assertSnapshot(job, summary);
        builder = buildIndex(summary.atlas_count, true);
      },
      (page) => {
        if (archive !== job) return false;
        window.GridWildPersonalAtlas.visitHeatRows(page, builder.add);
      }
    );
    if (!active(job)) return null;
    const index = builder.finish();
    if (index.count !== index.ids.length) throw Error("Incomplete Atlas snapshot");
    return index;
  }

  function read(cache, coverage = false) {
    if (!matches(archive, cache)) {
      const job = (archive = identity(cache));
      job.ready = load(job).catch((error) => {
        if (archive === job) archive = null;
        throw error;
      });
    }
    if (coverage) archive.coverage = true;
    return archive.ready;
  }

  const clear = () => {
    archive = null;
  };
  for (const event of ["gwRecentINatUpdated", "gwINatAuthChanged"])
    window.addEventListener(event, () => {
      if (archive && !active(archive)) clear();
    });
  for (const event of ["gwAccountChanged", "gwINatDisconnected"])
    window.addEventListener(event, clear);
  window.addEventListener("gridwild:filterschange", () => {
    if (!window.__gwFilters?.onlyMe && !archive?.coverage) clear();
  });

  window.GridWildAtlasSpatial = Object.freeze({
    SIDE,
    AREA,
    tileKey,
    tileOf,
    localCell,
    inside,
    buildIndex,
    inBounds,
    identity,
    matches,
    read,
    visit
  });
})();
