// Build complete geographic sample regions locally; never uploads or promotes.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { exportSql } = require("./build-us-heat-pilot");
const { packageServedGold } = require("./build-gold-served-taxonomy");
const { runDuckdb, writeJson } = require("./refresh-gbif-us");
const root = path.resolve(".netlify/usa-biodiversity/sizing-20261210");
const heat = path.resolve(".netlify/usa-biodiversity/heat");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const linux = (p) => p.replaceAll("\\", "/").replace(/^C:/, "/mnt/c");
const node = (script, args) =>
  execFileSync(process.execPath, [path.join(__dirname, script), ...args], { stdio: "inherit" });
async function main() {
  const plan = read(path.join(root, "sample-plan.json"));
  for (const sample of plan.samples) {
    const base = path.join(root, "samples", sample.key),
      stage = path.join(base, "stage"),
      out = path.join(base, "assets"),
      done = path.join(base, "complete.json");
    if (fs.existsSync(done)) {
      console.log(JSON.stringify({ stage: "calibration-reused", key: sample.key }));
      continue;
    }
    fs.mkdirSync(stage, { recursive: true });
    fs.mkdirSync(out, { recursive: true });
    console.log(JSON.stringify({ stage: "calibration-start", ...sample }));
    const r = await runDuckdb(
      "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
      exportSql(path.join(heat, "regions", sample.key), stage, [], 256, { wholeRegion: true }),
      stage,
      "export"
    );
    assert.equal(r[0].observations, sample.observations);
    assert.equal(r[0].cells, sample.cells);
    assert.equal(r[0].taxon_observations, sample.observations);
    const policy = path.join(heat, "served_taxonomy_policy.csv");
    await packageServedGold({
      stageDir: stage,
      outDir: out,
      region: sample.key,
      label: "Complete geographic sizing sample",
      version: "size",
      buildId: "gridwild_us_size_" + sample.key + "_20261210",
      generatedAt: new Date().toISOString(),
      gridSizeM: 6.096,
      superchunkSize: 256,
      layer: "beginner",
      scoredTaxonomy: {},
      scoredTaxonomyPath: policy,
      policyCsv: policy,
      occurrenceInput: read(path.join(heat, "manifest.json")).build_id
    });
    node("build-metadata-shards.js", [
      "--asset-dir",
      out,
      "--stage-dir",
      stage,
      "--product",
      "us-size"
    ]);
    node("shard-pmtiles-geojsonseq.js", [
      "--asset-dir",
      out,
      "--minimum-zoom",
      "14",
      "--maximum-zoom",
      "19"
    ]);
    node("build-coarse-pmtiles-direct.js", [
      "--asset-dir",
      out,
      "--stage-dir",
      stage,
      "--levels",
      "4,8,16,32,64,128",
      "--maximum-zoom",
      "16"
    ]);
    const counts = {};
    for (const [folder, layer, min, max, script] of [
      ["pmtiles", "gridwild_cells", 14, 19, "shard-pmtiles-geojsonseq.js"],
      ["coarse_pmtiles", "gridwild_coarse_cells", 0, 16, "build-coarse-pmtiles-direct.js"]
    ]) {
      const sm = read(path.join(out, folder, "shards_manifest.json"));
      let bytes = 0;
      for (const s of sm.shards) {
        const target = path.join(out, s.file),
          log = fs.openSync(target + ".log", "w");
        try {
          execFileSync(
            "wsl.exe",
            [
              "--exec",
              "env",
              "TIPPECANOE_MAX_THREADS=2",
              "tippecanoe",
              "--quiet",
              "-o",
              linux(target),
              "--force",
              "--minimum-zoom=" + min,
              "--maximum-zoom=" + max,
              "--projection=EPSG:4326",
              "--layer=" + layer,
              "--no-feature-limit",
              "--no-tile-size-limit",
              linux(path.join(out, s.geojsonseq_file))
            ],
            { stdio: ["ignore", log, log] }
          );
        } finally {
          fs.closeSync(log);
        }
        const file = fs.openSync(target, "r"),
          header = Buffer.alloc(127);
        try {
          fs.readSync(file, header, 0, 127, 0);
        } finally {
          fs.closeSync(file);
        }
        assert.equal(header.subarray(0, 7).toString(), "PMTiles");
        assert.equal(header[7], 3);
        bytes += fs.statSync(target).size;
      }
      node(script, ["--asset-dir", out, "--refresh-sizes"]);
      counts[folder] = { archives: sm.shards.length, features: sm.feature_count, bytes };
    }
    assert.equal(counts.pmtiles.features, sample.cells);
    assert.equal(counts.coarse_pmtiles.features, sample.coarse_cells);
    const m = read(path.join(out, "manifest.json")),
      mm = read(path.join(out, "metadata/metadata_manifest.json"));
    const report = {
      ...sample,
      ...counts,
      metadata: mm.stats,
      metadata_dictionary_bytes: fs.statSync(path.join(out, "metadata/metadata_dictionaries.json"))
        .size,
      observer_dictionary_bytes: fs.statSync(path.join(out, "observer_dictionary.json")).size,
      legacy_superchunk_bytes: m.size_metrics.total_superchunk_bytes
    };
    writeJson(done, report);
    console.log(JSON.stringify({ stage: "calibration-completed", ...report }));
  }
}
main().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
