// Compile and assemble an isolated preview. Never writes a live release pointer.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const config = require("../config/us-biodiversity-pilot.json");
const root = path.resolve(".netlify/usa-biodiversity/pilot", config.build_id);
const release = path.join(root, "release");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};
function main() {
  const selection = read(path.join(root, "selection.json"));
  const manifests = [],
    fine = [],
    coarse = [],
    regions = [],
    superchunks = [];
  let header,
    csv = "",
    metadataBytes = 0,
    largestMetadata = 0;
  for (const r of selection.regions) {
    const dir = path.join(release, "regions", r.key),
      prefix = `regions/${r.key}/`;
    if (process.argv.includes("--compile")) {
      for (const script of [
        "pmtiles/build-shard-pmtiles.sh",
        "coarse_pmtiles/build-coarse-shard-pmtiles.sh"
      ]) {
        const linux = path.join(dir, script).replaceAll("\\", "/").replace(/^C:/, "/mnt/c");
        execFileSync("wsl.exe", ["--exec", "env", "TIPPECANOE_MAX_THREADS=2", "bash", linux], {
          stdio: "inherit"
        });
      }
      for (const script of ["shard-pmtiles-geojsonseq.js", "build-coarse-pmtiles-direct.js"])
        execFileSync(
          process.execPath,
          [path.join(__dirname, script), "--asset-dir", dir, "--refresh-sizes"],
          { stdio: "inherit" }
        );
    }
    const m = read(path.join(dir, "manifest.json"));
    manifests.push(m);
    for (const [name, list] of [
      ["pmtiles", fine],
      ["coarse_pmtiles", coarse]
    ]) {
      const sm = read(path.join(dir, name, "shards_manifest.json"));
      for (const s of sm.shards) {
        assert(s.pmtiles_bytes > 0, "Compile tiles before assembly");
        const archive = path.join(dir, s.file);
        assert.equal(fs.statSync(archive).size, s.pmtiles_bytes);
        const handle = fs.openSync(archive, "r"),
          header = Buffer.alloc(127);
        try {
          assert.equal(fs.readSync(handle, header, 0, 127, 0), 127);
        } finally {
          fs.closeSync(handle);
        }
        assert.equal(
          header.subarray(0, 7).toString(),
          "PMTiles",
          "Reject interrupted compiler output"
        );
        assert.equal(header[7], 3);
        for (const [offset, length] of [
          [8, 16],
          [24, 32],
          [40, 48],
          [56, 64]
        ])
          assert(
            header.readBigUInt64LE(offset) + header.readBigUInt64LE(length) <=
              BigInt(s.pmtiles_bytes),
            "Archive section extends beyond the file"
          );
        const item = { ...s, file: prefix + s.file };
        delete item.geojsonseq_file;
        delete item.geojsonseq_bytes;
        list.push(item);
      }
    }
    const mm = read(path.join(dir, "metadata/metadata_manifest.json"));
    delete mm.source_stage_dir;
    delete mm.source_asset_dir;
    mm.product = config.build_id;
    const dictionaryFile = path.join(dir, mm.dictionaries_file),
      dictionary = read(dictionaryFile);
    delete dictionary.source_stage_dir;
    dictionary.product = config.build_id;
    write(dictionaryFile, dictionary);
    // Source manifests stay relative to their region; public copy uses build-relative paths.
    const publicMeta = {
      ...mm,
      dictionaries_file: prefix + mm.dictionaries_file,
      shards: mm.shards.map((s) => ({ ...s, file: prefix + s.file }))
    };
    write(path.join(dir, "metadata/public_manifest.json"), publicMeta);
    metadataBytes += mm.stats.gzip_bytes;
    largestMetadata = Math.max(largestMetadata, mm.stats.largest_gzip_bytes);
    const [rx, ry] = r.key.split("_").map(Number);
    regions.push({
      id: r.key,
      rx,
      ry,
      manifest_file: prefix + "metadata/public_manifest.json",
      observer_dictionary_file: prefix + "observer_dictionary.json"
    });
    for (const s of m.superchunks) {
      fs.mkdirSync(path.join(release, path.dirname(s.file)), { recursive: true });
      fs.copyFileSync(path.join(dir, s.file), path.join(release, s.file));
      superchunks.push(s);
    }
    const lines = fs.readFileSync(path.join(dir, "dc_heat.csv"), "utf8").trimEnd().split("\n");
    if (header === undefined) header = lines.shift();
    else assert.equal(lines.shift(), header);
    csv += lines.join("\n") + "\n";
  }
  for (const [name, list] of [
    ["pmtiles", fine],
    ["coarse_pmtiles", coarse]
  ]) {
    assert.equal(new Set(list.map((s) => s.id)).size, list.length, "Shard IDs must be unique");
    const source = read(
      path.join(release, "regions", selection.regions[0].key, name, "shards_manifest.json")
    );
    delete source.source_stage_dir;
    delete source.source_geojsonseq_file;
    write(path.join(release, name, "shards_manifest.json"), {
      ...source,
      shards: list,
      shard_count: list.length,
      feature_count: list.reduce((n, s) => n + s.feature_count, 0)
    });
  }
  write(path.join(release, "metadata/regions_manifest.json"), {
    schema_version: "gridwild.metadata-regions.v1",
    region_span_cells: 16384,
    shard_size: 256,
    regions
  });
  write(path.join(release, "observer_dictionary.json"), {});
  fs.writeFileSync(path.join(release, "dc_heat.csv"), header + "\n" + csv);
  fs.copyFileSync(
    path.join(release, "regions", selection.regions[0].key, "served_taxonomy_policy.csv"),
    path.join(release, "served_taxonomy_policy.csv")
  );
  const m = {
    ...manifests[0],
    region: "us-pilot",
    region_label: "Five US preview areas",
    superchunks,
    source_inputs: {
      occurrence: config.source_build_id,
      canonical_sha256: selection.source_sha256
    },
    coverage: { mode: "selected_areas_preview", areas: selection.areas },
    metadata_shard_manifest_file: "metadata/regions_manifest.json",
    metadata_shard_dictionary_file: null,
    metadata_shard_mode: "regional_json_gzip_spatial_shards",
    metadata_shard_total_gzip_bytes: metadataBytes,
    metadata_shard_largest_gzip_bytes: largestMetadata,
    pmtiles_shard_count: fine.length,
    coarse_pmtiles_shard_count: coarse.length,
    square_summary_file: null,
    policy_rollup_summary_file: null
  };
  for (const key of [
    "n_observations",
    "n_squares",
    "n_superchunks",
    "n_observers",
    "n_served_taxon_records",
    "metadata_shard_count"
  ])
    m[key] = manifests.reduce((n, v) => n + v[key], 0);
  delete m.pmtiles_source_geojsonseq;
  delete m.pmtiles_file_legacy;
  delete m.size_metrics;
  delete m.metadata_shard_dictionary_counts;
  m.pmtiles_sharding.shard_count = fine.length;
  m.coarse_pmtiles_sharding.shard_count = coarse.length;
  m.coarse_pmtiles_source = {
    source_kind: "selected_national_fine_cells",
    processed_squares: m.n_squares,
    processed_superchunks: m.n_superchunks
  };
  write(path.join(release, "manifest.json"), m);
  const report = {
    build_id: config.build_id,
    observations: m.n_observations,
    cells: m.n_squares,
    fine_archives: fine.length,
    coarse_archives: coarse.length,
    tile_bytes: [...fine, ...coarse].reduce((n, s) => n + s.pmtiles_bytes, 0),
    metadata_gzip_bytes: metadataBytes,
    largest_metadata_gzip_bytes: largestMetadata
  };
  write(path.join(root, "package-report.json"), report);
  console.log(JSON.stringify(report));
}
if (require.main === module) main();
