// Merge adjacent sparse leaves with measured gzip/decoded limits.
// Standalone experiments remain prototypes unless a release assembler opts in.
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  assert = require("node:assert/strict");
const { parseArgs } = require("./build-osm-basemap-shards");
const { createHash } = require("node:crypto");
const BASE = 256;
function encode(payload) {
  const json = Buffer.from(JSON.stringify(payload) + "\n");
  return { json, gzip: zlib.gzipSync(json, { level: 9 }) };
}
function cellDigest(cells) {
  const digest = createHash("sha256");
  for (const cell of cells.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]))
    digest.update(JSON.stringify(cell) + "\n");
  return digest.digest("hex");
}
function packBlock(
  leaves,
  { maxGzipBytes = 192 * 1024, maxJsonBytes = 2 * 1024 * 1024, maxSpan = 1024 } = {}
) {
  assert(leaves.length);
  assert(
    Number.isSafeInteger(maxGzipBytes) &&
      maxGzipBytes > 0 &&
      Number.isSafeInteger(maxJsonBytes) &&
      maxJsonBytes > 0,
    "Invalid pack byte budget"
  );
  assert([256, 512, 1024].includes(maxSpan));
  const seen = new Set();
  for (const l of leaves) {
    assert.equal(l.payload.span, BASE);
    assert(Number.isInteger(l.payload.sx) && Number.isInteger(l.payload.sy));
    assert(
      l.payload.shard === l.shard && /^meta_-?\d+_-?\d+$/.test(l.shard),
      "Invalid source leaf identifier"
    );
    assert(Array.isArray(l.payload.cells));
    for (const c of l.payload.cells) {
      assert(Number.isSafeInteger(c[0]) && Number.isSafeInteger(c[1]));
      assert(
        Math.floor(c[0] / BASE) === l.payload.sx && Math.floor(c[1] / BASE) === l.payload.sy,
        "Cell outside source leaf"
      );
      const key = c[0] + "," + c[1];
      assert(!seen.has(key), "Duplicate source cell");
      seen.add(key);
    }
  }
  const groups = new Map();
  for (const l of leaves) {
    const key = `${Math.floor(l.payload.sx / (maxSpan / BASE))}_${Math.floor(l.payload.sy / (maxSpan / BASE))}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  function visit(items, sx, sy, span) {
    if (items.length === 1) {
      const source = items[0],
        bytes = encode(source.payload);
      return [
        {
          payload: source.payload,
          ...bytes,
          source_shards: [source.shard],
          merged: false,
          oversize: bytes.gzip.length > maxGzipBytes || bytes.json.length > maxJsonBytes
        }
      ];
    }
    const cells = items.flatMap((l) => l.payload.cells).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const bbox = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of cells) {
      bbox[0] = Math.min(bbox[0], c[0]);
      bbox[1] = Math.min(bbox[1], c[1]);
      bbox[2] = Math.max(bbox[2], c[0]);
      bbox[3] = Math.max(bbox[3], c[1]);
    }
    const payload = {
      schema_version: "gridwild.metadata-shard.v2",
      shard: `meta_${sx}_${sy}_s${span}`,
      sx,
      sy,
      span,
      base_span: BASE,
      bbox_grid: bbox,
      cells
    };
    const bytes = encode(payload);
    if (bytes.gzip.length <= maxGzipBytes && bytes.json.length <= maxJsonBytes)
      return [
        {
          payload,
          ...bytes,
          source_shards: items.map((l) => l.shard),
          merged: true,
          oversize: false
        }
      ];
    assert(span > BASE, "Duplicate source leaf addresses");
    const half = span / 2,
      step = half / BASE,
      out = [];
    for (const dx of [0, step])
      for (const dy of [0, step]) {
        const child = items.filter(
          (l) =>
            l.payload.sx >= sx + dx &&
            l.payload.sx < sx + dx + step &&
            l.payload.sy >= sy + dy &&
            l.payload.sy < sy + dy + step
        );
        if (child.length) out.push(...visit(child, sx + dx, sy + dy, half));
      }
    return out;
  }
  const output = [];
  for (const [key, items] of groups) {
    const [x, y] = key.split("_").map(Number);
    output.push(...visit(items, x * (maxSpan / BASE), y * (maxSpan / BASE), maxSpan));
  }
  return output;
}
function packDirectory({
  assetDir,
  outDir,
  manifestFile = "metadata/metadata_manifest.json",
  publishable = false,
  ...options
}) {
  assetDir = path.resolve(assetDir);
  outDir = path.resolve(outDir);
  assert(
    !outDir.startsWith(assetDir + path.sep) && outDir !== assetDir,
    "Preserve source metadata"
  );
  const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
  const manifest = read(path.join(assetDir, manifestFile));
  assert.equal(manifest.shard_size, BASE);
  const groups = new Map();
  for (const shard of manifest.shards) {
    const key = `${Math.floor(shard.sx / 4)}_${Math.floor(shard.sy / 4)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(shard);
  }
  const shards = [];
  let cells = 0,
    sourceBytes = 0,
    gzipBytes = 0,
    largest = 0,
    oversize = 0,
    merged = 0;
  fs.mkdirSync(path.join(outDir, "metadata/shards"), { recursive: true });
  for (const source of groups.values()) {
    const leaves = source.map((shard) => {
      const bytes = fs.readFileSync(path.join(assetDir, shard.file));
      sourceBytes += bytes.length;
      return { shard: shard.shard, payload: JSON.parse(zlib.gunzipSync(bytes)) };
    });
    const packed = packBlock(leaves, options);
    assert.equal(
      cellDigest(leaves.flatMap((l) => l.payload.cells)),
      cellDigest(packed.flatMap((p) => JSON.parse(zlib.gunzipSync(p.gzip)).cells)),
      "Packed cells changed metadata"
    );
    for (const result of packed) {
      const p = result.payload,
        file = `metadata/shards/${p.shard}.json.gz`;
      fs.writeFileSync(path.join(outDir, file), result.gzip);
      shards.push({
        shard: p.shard,
        file,
        sx: p.sx,
        sy: p.sy,
        span: p.span,
        base_span: BASE,
        json_bytes: result.json.length,
        gzip_bytes: result.gzip.length,
        cells: p.cells.length,
        bbox_grid: p.bbox_grid
      });
      cells += p.cells.length;
      gzipBytes += result.gzip.length;
      largest = Math.max(largest, result.gzip.length);
      if (result.oversize) oversize++;
      if (result.merged) merged++;
    }
  }
  assert.equal(cells, manifest.stats.cell_count);
  const dictionary = read(path.join(assetDir, manifest.dictionaries_file));
  delete dictionary.source_stage_dir;
  fs.writeFileSync(
    path.join(outDir, "metadata/metadata_dictionaries.json"),
    JSON.stringify(dictionary, null, 2) + "\n"
  );
  const result = {
    ...manifest,
    schema_version: publishable
      ? "gridwild.metadata-shards.v2"
      : "gridwild.metadata-shards.v2.prototype",
    prototype_only: !publishable,
    dictionaries_file: "metadata/metadata_dictionaries.json",
    shards,
    packing: {
      base_span: BASE,
      max_span: options.maxSpan || 1024,
      max_gzip_bytes: options.maxGzipBytes || 192 * 1024,
      max_json_bytes: options.maxJsonBytes || 2 * 1024 * 1024
    },
    stats: {
      source_shards: manifest.shards.length,
      shard_count: shards.length,
      cell_count: cells,
      source_gzip_bytes: sourceBytes,
      gzip_bytes: gzipBytes,
      largest_gzip_bytes: largest,
      merged_packs: merged,
      unchanged_oversize_leaves: oversize
    }
  };
  delete result.source_stage_dir;
  delete result.source_asset_dir;
  fs.writeFileSync(
    path.join(outDir, "metadata/metadata_manifest.json"),
    JSON.stringify(result, null, 2) + "\n"
  );
  return result.stats;
}
if (require.main === module) {
  const args = parseArgs(process.argv);
  assert(args["asset-dir"] && args["out-dir"], "Provide --asset-dir and --out-dir");
  console.log(
    JSON.stringify(packDirectory({ assetDir: args["asset-dir"], outDir: args["out-dir"] }), null, 2)
  );
}
module.exports = { packBlock, packDirectory };
