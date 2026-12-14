/* global module */
(function (root) {
  "use strict";
  function createShardIndex(baseSpan, regionSpan = 16384) {
    if (!Number.isSafeInteger(baseSpan) || baseSpan <= 0 || regionSpan % baseSpan)
      throw Error("Invalid metadata grid");
    const map = new Map(),
      files = new Map();
    function addMany(shards) {
      const staged = new Map(),
        stagedFiles = new Map();
      for (const shard of shards) {
        const sx = Number(shard.sx),
          sy = Number(shard.sy),
          span = Number(shard.span || baseSpan),
          step = span / baseSpan;
        if (
          !Number.isSafeInteger(sx) ||
          !Number.isSafeInteger(sy) ||
          ![1, 2, 4].includes(step) ||
          sx % step ||
          sy % step ||
          (shard.base_span != null && shard.base_span !== baseSpan) ||
          !shard.file
        )
          throw Error("Invalid metadata bundle layout");
        const region = shard.__region;
        if (
          region &&
          (Math.floor((sx * baseSpan) / regionSpan) !== region.rx ||
            Math.floor((sy * baseSpan) / regionSpan) !== region.ry ||
            Math.floor((sx * baseSpan + span - 1) / regionSpan) !== region.rx ||
            Math.floor((sy * baseSpan + span - 1) / regionSpan) !== region.ry)
        )
          throw Error("Metadata bundle crosses its region");
        const record = {
          ...shard,
          sx,
          sy,
          span,
          __baseSpan: baseSpan,
          __packKey: `${region?.id || ""}:${shard.file}`
        };
        const priorFile = stagedFiles.get(record.__packKey) || files.get(record.__packKey);
        if (priorFile && (priorFile.sx !== sx || priorFile.sy !== sy || priorFile.span !== span))
          throw Error("Metadata file has conflicting bundle layouts");
        stagedFiles.set(record.__packKey, record);
        for (let dx = 0; dx < step; dx++)
          for (let dy = 0; dy < step; dy++) {
            const key = `${sx + dx}_${sy + dy}`,
              prior = staged.get(key) || map.get(key);
            if (
              prior &&
              (prior.__packKey !== record.__packKey ||
                prior.sx !== sx ||
                prior.sy !== sy ||
                prior.span !== span)
            )
              throw Error("Overlapping metadata bundles");
            staged.set(key, record);
          }
      }
      for (const [key, record] of staged) map.set(key, record);
      for (const [key, record] of stagedFiles) files.set(key, record);
    }
    function keys(shard) {
      const out = [],
        step = shard.span / baseSpan;
      for (let dx = 0; dx < step; dx++)
        for (let dy = 0; dy < step; dy++) out.push(`${shard.sx + dx}_${shard.sy + dy}`);
      return out;
    }
    function forRange(range, center) {
      const selected = new Map();
      for (const [key, shard] of map) {
        const [sx, sy] = key.split("_").map(Number);
        if (
          sx < Math.floor(range.minIx / baseSpan) ||
          sx > Math.floor(range.maxIx / baseSpan) ||
          sy < Math.floor(range.minIy / baseSpan) ||
          sy > Math.floor(range.maxIy / baseSpan)
        )
          continue;
        const distance =
          Math.abs(sx - Math.floor(center.ix / baseSpan)) +
          Math.abs(sy - Math.floor(center.iy / baseSpan));
        const item = {
          key,
          sx,
          sy,
          ix: sx * baseSpan,
          iy: sy * baseSpan,
          distance,
          packKey: shard.__packKey
        };
        if (!selected.has(shard.__packKey) || selected.get(shard.__packKey).distance > distance)
          selected.set(shard.__packKey, item);
      }
      return [...selected.values()].sort(
        (a, b) => a.distance - b.distance || a.sx - b.sx || a.sy - b.sy
      );
    }
    return {
      map,
      addMany,
      keys,
      forRange,
      get bundleCount() {
        return files.size;
      }
    };
  }
  function createBundleCache() {
    const cache = new Map(),
      pending = new Map();
    let generation = 0;
    async function load(key, work) {
      if (cache.has(key)) return cache.get(key);
      if (pending.has(key)) return pending.get(key);
      const epoch = generation;
      const job = Promise.resolve()
        .then(work)
        .then((value) => {
          if (epoch !== generation) return null;
          if (value) cache.set(key, value);
          return value;
        })
        .finally(() => {
          if (pending.get(key) === job) pending.delete(key);
        });
      pending.set(key, job);
      return job;
    }
    return {
      cache,
      pending,
      load,
      clear() {
        generation++;
        cache.clear();
        pending.clear();
      }
    };
  }
  function create({
    manifest,
    fetchJson,
    indexShard,
    indexShards,
    indexDictionaries,
    mergeObservers
  }) {
    const regions = new Map(),
      regionIds = new Set(),
      pending = new Map(),
      dictionaries = new Map();
    const span = Number(manifest.region_span_cells);
    if (!Number.isInteger(span) || span <= 0) throw Error("Invalid metadata region span");
    for (const r of manifest.regions || []) {
      if (
        !r.id ||
        regionIds.has(r.id) ||
        !Number.isSafeInteger(r.rx) ||
        !Number.isSafeInteger(r.ry)
      )
        throw Error("Invalid or duplicate metadata region");
      regionIds.add(r.id);
      const key = `${r.rx}_${r.ry}`;
      if (regions.has(key)) throw Error("Duplicate metadata region");
      regions.set(key, r);
    }
    const regionForCell = (ix, iy) =>
      regions.get(`${Math.floor(ix / span)}_${Math.floor(iy / span)}`) || null;
    async function ensure(region) {
      if (!region) return null;
      if (region.__manifest) return region.__manifest;
      if (pending.has(region.id)) return pending.get(region.id);
      const job = (async () => {
        const leaf = await fetchJson(region.manifest_file);
        if (leaf.shard_size !== manifest.shard_size)
          throw Error("Metadata leaf grid differs from catalog");
        if (leaf.prototype_only === true) throw Error("Prototype metadata is not a served release");
        const shards = (leaf.shards || []).map((shard) => ({ ...shard, __region: region }));
        if (indexShards) indexShards(shards);
        else for (const shard of shards) indexShard(shard);
        region.__manifest = leaf;
        return leaf;
      })().finally(() => pending.delete(region.id));
      pending.set(region.id, job);
      return job;
    }
    async function forCell(ix, iy) {
      const region = regionForCell(ix, iy);
      await ensure(region);
      return region;
    }
    function forRange(range) {
      const x0 = Math.floor(range.minIx / span),
        x1 = Math.floor(range.maxIx / span),
        y0 = Math.floor(range.minIy / span),
        y1 = Math.floor(range.maxIy / span);
      return [...regions.values()]
        .filter((r) => r.rx >= x0 && r.rx <= x1 && r.ry >= y0 && r.ry <= y1)
        .sort(
          (a, b) =>
            Math.abs(a.rx - (x0 + x1) / 2) +
            Math.abs(a.ry - (y0 + y1) / 2) -
            Math.abs(b.rx - (x0 + x1) / 2) -
            Math.abs(b.ry - (y0 + y1) / 2)
        )
        .slice(0, 4);
    }
    function loadRange(range) {
      const selected = forRange(range).filter((r) => !r.__manifest);
      return selected.length ? Promise.all(selected.map(ensure)) : null;
    }
    async function dictionary(region) {
      if (!region) return null;
      if (dictionaries.has(region.id)) return dictionaries.get(region.id);
      const job = (async () => {
        const leaf = await ensure(region);
        const data = await fetchJson(leaf.dictionaries_file);
        if (region.observer_dictionary_file)
          await mergeObservers(await fetchJson(region.observer_dictionary_file));
        return indexDictionaries(data);
      })().catch((e) => {
        dictionaries.delete(region.id);
        throw e;
      });
      dictionaries.set(region.id, job);
      return job;
    }
    return { regionForCell, forCell, loadRange, dictionary };
  }
  const api = { create, createShardIndex, createBundleCache };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GridWildMetadataRegions = api;
})(typeof window !== "undefined" ? window : globalThis);
