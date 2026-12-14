// Controlled local A/B: same cells/properties/geometry, one grid scale per transport zoom.
// No source downloads, uploads, production pointer changes or nationwide build.
const fs = require("node:fs"),
  fsp = require("node:fs/promises"),
  path = require("node:path");
const assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const readline = require("node:readline"),
  { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const root = path.resolve(".netlify/usa-biodiversity/coarse-transport-pilot-20261213-v001");
const sourceRoot = path.resolve(
  ".netlify/usa-biodiversity/pilot/gridwild_us_inat_pilot_20261210_v001/release"
);
const { ZOOM_BY_BIN: zoomByBin } = require("./coarse-transport-layout");
const samples = [
  { id: "dc", region: "-86_47", shard: "coarse_shard_-172_94" },
  { id: "san-francisco", region: "-137_45", shard: "coarse_shard_-274_91" }
];
if (process.argv.includes("--extended"))
  samples.push(
    { id: "maryland", region: "-86_47", shard: "coarse_shard_-171_94" },
    { id: "anchorage", region: "-168_86", shard: "coarse_shard_-335_173" },
    { id: "honolulu", region: "-176_24", shard: "coarse_shard_-352_48" }
  );
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const linux = (file) => file.replaceAll("\\", "/").replace(/^C:/, "/mnt/c");
const propertyHash = (props) =>
  sha(
    JSON.stringify(Object.fromEntries(Object.entries(props).sort(([a], [b]) => a.localeCompare(b))))
  );
async function modules() {
  const dir = path.join(root, "modules");
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync("vendor/pmtiles")) {
    const text = fs
      .readFileSync(path.join("vendor/pmtiles", name), "utf8")
      .replaceAll(".esm.js", ".esm.mjs");
    fs.writeFileSync(path.join(dir, name.replace(/\.js$/, ".mjs")), text);
  }
  const load = (name) => import(pathToFileURL(path.join(dir, name + ".esm.mjs")).href);
  return {
    pm: await load("pmtiles-3.2.1"),
    vt: await load("vector-tile-1.3.1"),
    pbf: await load("pbf-3.3.0")
  };
}
async function prepare() {
  fs.mkdirSync(root, { recursive: true });
  const jobs = [];
  for (const sample of samples) {
    const catalog = json(
      path.join(sourceRoot, "regions", sample.region, "coarse_pmtiles/shards_manifest.json")
    );
    const shard = catalog.shards.find((s) => s.id === sample.shard);
    assert(shard);
    sample.bounds = shard.bounds;
    sample.source = path.join(sourceRoot, "regions", sample.region, shard.geojsonseq_file);
    sample.expected = new Map();
    sample.counts = {};
    sample.observations = {};
    const annotated = path.join(root, sample.id + "-optimized.geojsonseq"),
      out = fs.createWriteStream(annotated);
    for await (const line of readline.createInterface({
      input: fs.createReadStream(sample.source),
      crlfDelay: Infinity
    })) {
      if (!line.trim()) continue;
      const feature = JSON.parse(line),
        p = feature.properties,
        bin = Number(p.bin_size),
        key = `${bin}:${p.ix},${p.iy}`;
      assert(zoomByBin[bin] !== undefined && !sample.expected.has(key));
      sample.expected.set(key, propertyHash(p));
      sample.counts[bin] = (sample.counts[bin] || 0) + 1;
      sample.observations[bin] = (sample.observations[bin] || 0) + p.total_count;
      feature.tippecanoe = { minzoom: zoomByBin[bin], maxzoom: zoomByBin[bin] };
      if (!out.write(JSON.stringify(feature) + "\n"))
        await new Promise((resolve) => out.once("drain", resolve));
    }
    await new Promise((resolve, reject) => {
      out.on("error", reject);
      out.end(resolve);
    });
    assert.equal(sample.expected.size, shard.feature_count);
    assert.equal(
      new Set(Object.values(sample.observations)).size,
      1,
      "Every grid scale conserves the same observation total"
    );
    for (const variant of ["baseline", "optimized"]) {
      const source = variant === "baseline" ? sample.source : annotated;
      jobs.push({
        id: sample.id,
        variant,
        source: linux(source),
        source_sha256: sha(fs.readFileSync(source)),
        output: linux(path.join(root, sample.id + "-" + variant + ".pmtiles")),
        minimum_zoom: variant === "baseline" ? 0 : 10,
        maximum_zoom: variant === "baseline" ? 16 : 15
      });
    }
    console.log(
      JSON.stringify({
        stage: "pilot-prepared",
        area: sample.id,
        features: sample.expected.size,
        counts: sample.counts
      })
    );
  }
  save(path.join(root, "compile-plan.json"), {
    schema_version: "gridwild.coarse-transport-pilot.v1",
    jobs
  });
  return jobs;
}
class LocalSource {
  constructor(file) {
    this.file = file;
    this.bytes = 0;
    this.calls = 0;
  }
  getKey() {
    return this.file;
  }
  async getBytes(offset, length) {
    const stream = await fsp.open(this.file, "r");
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await stream.read(buffer, 0, length, offset);
      this.bytes += bytesRead;
      this.calls++;
      return {
        data: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + bytesRead),
        etag: "pilot"
      };
    } finally {
      await stream.close();
    }
  }
}
function tile(lng, lat, z) {
  return {
    x: Math.floor(((lng + 180) / 360) * 2 ** z),
    y: Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z)
  };
}
async function contents(pm, mod, bounds, z) {
  const nw = tile(bounds.west, bounds.north, z),
    se = tile(bounds.east, bounds.south, z),
    result = new Map();
  let tiles = 0,
    allFeatures = 0;
  for (let x = nw.x; x <= se.x; x++)
    for (let y = nw.y; y <= se.y; y++) {
      const value = await pm.getZxy(z, x, y);
      if (!value) continue;
      tiles++;
      const vt = new mod.vt.VectorTile(new mod.pbf.default(new Uint8Array(value.data)));
      const layer = vt.layers.gridwild_coarse_cells;
      assert(layer);
      for (let n = 0; n < layer.length; n++) {
        const p = layer.feature(n).properties,
          key = `${Number(p.bin_size)}:${p.ix},${p.iy}`,
          hash = propertyHash(p);
        if (result.has(key)) assert.equal(result.get(key), hash);
        result.set(key, hash);
        allFeatures++;
      }
    }
  return { result, tiles, allFeatures };
}
async function verify(jobs) {
  const mod = await modules(),
    compile = json(path.join(root, "compile-report.json")),
    results = [];
  for (const s of samples) {
    const checks = [];
    for (const [binString, z] of Object.entries(zoomByBin)) {
      const bin = Number(binString),
        oldFile = path.join(root, s.id + "-baseline.pmtiles"),
        newFile = path.join(root, s.id + "-optimized.pmtiles");
      const oldSource = new LocalSource(oldFile),
        newSource = new LocalSource(newFile);
      const old = await contents(new mod.pm.PMTiles(oldSource), mod, s.bounds, z);
      const optimized = await contents(new mod.pm.PMTiles(newSource), mod, s.bounds, z);
      assert.equal(optimized.result.size, s.counts[bin]);
      for (const [key, hash] of optimized.result) {
        assert(key.startsWith(bin + ":"));
        assert.equal(hash, s.expected.get(key));
        assert.equal(hash, old.result.get(key));
      }
      const oldSelected = [...old.result.keys()].filter((k) => k.startsWith(bin + ":"));
      assert.equal(oldSelected.length, optimized.result.size);
      const check = {
        bin_size: bin,
        transport_zoom: z,
        cells: optimized.result.size,
        properties_match_source: true,
        unrelated_scales: 0,
        baseline_read_bytes: oldSource.bytes,
        optimized_read_bytes: newSource.bytes,
        reduction: 1 - newSource.bytes / oldSource.bytes,
        tiles: optimized.tiles
      };
      checks.push(check);
      console.log(JSON.stringify({ stage: "pilot-zoom-verified", area: s.id, ...check }));
    }
    const old = compile.find((j) => j.id === s.id && j.variant === "baseline"),
      optimized = compile.find((j) => j.id === s.id && j.variant === "optimized");
    results.push({
      id: s.id,
      source_sha256: jobs.find((j) => j.id === s.id && j.variant === "baseline").source_sha256,
      source_features: s.expected.size,
      observations_by_bin: s.observations,
      baseline: { bytes: old.bytes, seconds: old.duration_seconds },
      optimized: { bytes: optimized.bytes, seconds: optimized.duration_seconds },
      archive_reduction: 1 - optimized.bytes / old.bytes,
      compile_speedup: old.duration_seconds / optimized.duration_seconds,
      checks
    });
  }
  const report = {
    schema_version: "gridwild.coarse-transport-pilot-result.v1",
    completed_at: new Date().toISOString(),
    passed: true,
    live_changed: false,
    uploads: 0,
    threads: 4,
    zoom_by_bin: zoomByBin,
    scope: `${samples.length} retained neighborhood pilot shards, not complete national regions. Same properties and polygon input; fixed transport zoom per grid scale.`,
    browser_validation: "pending",
    results
  };
  save(path.join(root, "report.json"), report);
  console.log(JSON.stringify(report, null, 2));
}
async function main() {
  const jobs = await prepare();
  await new Promise((resolve, reject) => {
    const child = spawn(
      "wsl.exe",
      [
        "--exec",
        "python3",
        linux(path.resolve(__dirname, "compile-coarse-transport-pilot.py")),
        linux(path.join(root, "compile-plan.json"))
      ],
      { stdio: "inherit", windowsHide: true }
    );
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(Error("Compiler exited " + code))));
  });
  await verify(jobs);
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
module.exports = { zoomByBin, LocalSource, propertyHash, tile, modules, contents };
