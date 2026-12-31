// Save only the portion of the public metadata catalog needed by this map.
// Reuse the web reader's grid, bundle layout and taxon/date dictionaries.
(() => {
  const MB = 1024 * 1024;
  function gridRange(pack) {
    const [west,south,east,north] = pack.bbox;
    const project = (lat,lng) => window.L.CRS.EPSG3857.project({lat,lng});
    const a = project(south,west), b = project(north,east);
    const cell = n => Math.floor(n / pack.main.grid_size_m);
    return {minIx:cell(a.x),minIy:cell(a.y),maxIx:cell(b.x),maxIy:cell(b.y)};
  }

  async function plan(pack, json) {
    const api = window.GridWildMetadataRegions;
    const url = file => new URL(file,pack.main.asset_base_url || pack.root).href;
    const root = url(pack.main.metadata_shard_manifest_file);
    const manifest = await json(root);
    const range = gridRange(pack), size = manifest.shard_size, span = manifest.region_span_cells;
    if (manifest.schema_version !== "gridwild.metadata-regions.v1" ||
        size !== pack.main.superchunk_size || !Array.isArray(manifest.regions))
      throw Error("This map needs a newer version of GridWild for genus details.");
    const regions = [], leaves = {}, items = [];
    const index = api.createShardIndex(size,span);
    const center = {ix:(range.minIx+range.maxIx)/2,iy:(range.minIy+range.maxIy)/2};
    for (const r of manifest.regions) {
      if (r.rx < Math.floor(range.minIx/span) || r.rx > Math.floor(range.maxIx/span) ||
          r.ry < Math.floor(range.minIy/span) || r.ry > Math.floor(range.maxIy/span)) continue;
      const file = url(r.manifest_file), leaf = await json(file);
      if (leaf.shard_size !== size || leaf.prototype_only || !Array.isArray(leaf.shards))
        throw Error("Incompatible genus catalog. Try again later.");
      // No observer directory, individual observations or photos in these packs.
      regions.push({id:r.id,rx:r.rx,ry:r.ry,manifest_file:r.manifest_file});
      const scoped = leaf.shards.map(s=>({...s,__region:r}));
      index.addMany(scoped);
      const selected = new Set(index.forRange(range,center).map(s=>s.packKey));
      const shards = leaf.shards.filter(s=>selected.has(r.id+":"+s.file));
      leaves[file] = {shard_size:size,dictionaries_file:leaf.dictionaries_file,shards};
      if (!shards.length) continue;
      items.push({url:url(leaf.dictionaries_file),dictionary:true});
      for (const s of shards) {
        if (!s.file.endsWith(".json.gz") || !(s.json_bytes>0 && s.json_bytes<=32*MB))
          throw Error("Genus data too large for this phone. Try a smaller region.");
        items.push({url:url(s.file),sx:s.sx,sy:s.sy,span:s.span || size,bytes:s.gzip_bytes,expanded:s.json_bytes});
      }
    }
    if (!regions.length) throw Error("No genus coverage for this area.");
    return {id:pack.id+":details",root,manifest:{...manifest,regions},leaves,items,
      range,ready:false,done:0,bytes:0};
  }

  // Merge disjoint or overlapping downloads from the same release. The online
  // reader annotates its catalog entries, so never hand it persisted objects.
  function catalog(parts,url) {
    const roots = parts.filter(p=>p.root===url);
    if (roots.length) {
      const regions = new Map();
      for (const p of roots) for (const r of p.manifest.regions) regions.set(r.id,{...r});
      return {...roots[0].manifest,regions:[...regions.values()]};
    }
    const leaves = parts.map(p=>p.leaves[url]).filter(Boolean);
    if (!leaves.length) return null;
    const shards = new Map();
    for (const l of leaves) for (const s of l.shards) shards.set(s.file,s);
    return {...leaves[0],shards:[...shards.values()]};
  }

  async function fetchItem(item,{json,binary}) {
    if (item.dictionary) {
      const dict = await json(item.url);
      if (!Array.isArray(dict.taxa) || !Array.isArray(dict.dates))
        throw Error("Incomplete genus dictionary. Resume on Wi-Fi.");
      const compressed = new Blob([JSON.stringify(dict)]).stream().pipeThrough(new CompressionStream("gzip"));
      return {data:await new Response(compressed).arrayBuffer(),gzip:true};
    }
    const {data} = await binary(item.url);
    if (data.byteLength !== item.bytes) throw Error("Incomplete genus data. Resume on Wi-Fi.");
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    let bytes = 0;
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      if ((bytes+=value.length)>item.expanded) {
        await reader.cancel();
        throw Error("Invalid genus data size.");
      }
    }
    if (bytes!==item.expanded) throw Error("Incomplete genus data. Resume on Wi-Fi.");
    return {data,gzip:true};
  }
  window.GridWildRegionDetails = {plan,catalog,fetchItem};
})();
