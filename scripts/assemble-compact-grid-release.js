// Repackage an existing tested release without duplicate CSV/legacy JSON payloads.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { releaseFiles } = require("./grid-release-files");
const { createHash } = require("node:crypto");
const { parseArgs } = require("./build-osm-basemap-shards");
const defaults = require("../config/us-biodiversity-compact-pilot.json");
const { packDirectory } = require("./pack-sparse-metadata");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
};
function assemble({ source, destination, buildId, bundleMetadata = false }) {
  source = path.resolve(source);
  destination = path.resolve(destination);
  assert(/^[a-zA-Z0-9_-]+$/.test(buildId), "A new immutable build ID is required");
  const original = read(path.join(source, "manifest.json"));
  const sourceFiles = releaseFiles(source);
  assert(
    buildId !== original.build_id &&
      source !== destination &&
      !destination.startsWith(source + path.sep),
    "Keep the source release immutable"
  );
  const copy = (file) => {
    const target = path.join(destination, file);
    assert(path.resolve(target).startsWith(destination + path.sep));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(source, file), target);
  };
  for (const name of [
    original.pmtiles_shard_manifest_file,
    original.coarse_pmtiles_shard_manifest_file
  ]) {
    assert(name, "Both fine and coarse tile manifests are required");
    const sm = read(path.join(source, name));
    for (const s of sm.shards) copy(s.file);
    write(path.join(destination, name), { ...sm, build_id: buildId });
  }
  const metadataName = original.metadata_shard_manifest_file,
    catalog = read(path.join(source, metadataName));
  assert(catalog.regions?.length, "A regional metadata catalog is required");
  let packedCount = 0,
    packedBytes = 0,
    packedLargest = 0;
  for (const r of catalog.regions) {
    const leaf = read(path.join(source, r.manifest_file));
    if (bundleMetadata) {
      assert(/^[A-Za-z0-9_-]+$/.test(r.id), "Invalid metadata region ID");
      const prefix = `regions/${r.id}/`,
        outDir = path.join(destination, prefix);
      const stats = packDirectory({
        assetDir: source,
        manifestFile: r.manifest_file,
        outDir,
        publishable: true
      });
      const packedPath = path.join(outDir, "metadata/metadata_manifest.json"),
        packed = read(packedPath);
      packed.product = buildId;
      packed.dictionaries_file = prefix + packed.dictionaries_file;
      packed.shards = packed.shards.map((s) => ({ ...s, file: prefix + s.file }));
      write(packedPath, packed);
      const dictionaryFile = path.join(outDir, "metadata/metadata_dictionaries.json");
      write(dictionaryFile, { ...read(dictionaryFile), product: buildId });
      r.manifest_file = prefix + "metadata/metadata_manifest.json";
      copy(r.observer_dictionary_file);
      packedCount += stats.shard_count;
      packedBytes += stats.gzip_bytes;
      packedLargest = Math.max(packedLargest, stats.largest_gzip_bytes);
      continue;
    }
    for (const s of leaf.shards) copy(s.file);
    const dictionary = read(path.join(source, leaf.dictionaries_file));
    delete dictionary.source_stage_dir;
    write(path.join(destination, leaf.dictionaries_file), { ...dictionary, product: buildId });
    copy(r.observer_dictionary_file);
    delete leaf.source_stage_dir;
    delete leaf.source_asset_dir;
    if (leaf.stats) {
      leaf.stats = { ...leaf.stats };
      delete leaf.stats.source_superchunk_size_metrics;
    }
    write(path.join(destination, r.manifest_file), { ...leaf, product: buildId });
  }
  write(path.join(destination, metadataName), catalog);
  write(path.join(destination, "observer_dictionary.json"), {});
  const keep = [
    "grid_size_m",
    "grid_size_ft",
    "superchunk_size",
    "pmtiles_layer",
    "pmtiles_payload",
    "pmtiles_mode",
    "pmtiles_shard_manifest_file",
    "pmtiles_shard_count",
    "coarse_pmtiles_layer",
    "coarse_pmtiles_payload",
    "coarse_pmtiles_mode",
    "coarse_pmtiles_shard_manifest_file",
    "coarse_pmtiles_shard_count",
    "coarse_pmtiles_levels",
    "metadata_shard_manifest_file",
    "metadata_shard_mode",
    "metadata_shard_payload",
    "metadata_shard_count",
    "metadata_shard_total_gzip_bytes",
    "metadata_shard_largest_gzip_bytes",
    "n_observations",
    "n_squares",
    "n_observers",
    "n_served_taxon_records",
    "taxonomy_policy",
    "coverage",
    "products"
  ];
  const manifest = {
    build_id: buildId,
    schema_version: "gridwild.served-grid.v5.compact",
    generator: "scripts/assemble-compact-grid-release.js",
    generated_at: original.generated_at,
    region: original.region,
    region_label: original.region_label,
    legacy_payloads: false,
    observer_dictionary_file: "observer_dictionary.json",
    source_inputs: { ...original.source_inputs, repackaged_from: original.build_id }
  };
  for (const key of keep) if (original[key] !== undefined) manifest[key] = original[key];
  if (bundleMetadata) {
    manifest.metadata_shard_mode = "regional_json_gzip_spatial_bundles";
    manifest.metadata_shard_count = packedCount;
    manifest.metadata_shard_total_gzip_bytes = packedBytes;
    manifest.metadata_shard_largest_gzip_bytes = packedLargest;
  }
  write(path.join(destination, "manifest.json"), manifest);
  const files = releaseFiles(destination);
  const bytes = (list) =>
    list.reduce(
      (n, f) => n + fs.statSync(path.join(list === files ? destination : source, f)).size,
      0
    );
  const report = {
    build_id: buildId,
    source_build_id: original.build_id,
    source_manifest_sha256: createHash("sha256")
      .update(fs.readFileSync(path.join(source, "manifest.json")))
      .digest("hex"),
    files: files.length,
    source_files: sourceFiles.length,
    bytes: bytes(files),
    source_bytes: bytes(sourceFiles),
    manifest_bytes: fs.statSync(path.join(destination, "manifest.json")).size,
    observations: manifest.n_observations,
    cells: manifest.n_squares
  };
  report.saved_bytes = report.source_bytes - report.bytes;
  return report;
}
if (require.main === module) {
  const args = parseArgs(process.argv),
    sourceRoot = path.resolve(".netlify/usa-biodiversity/pilot", defaults.source_preview_build_id);
  const root = path.resolve(
    args.output || path.join(".netlify/usa-biodiversity/pilot", defaults.build_id)
  );
  const report = assemble({
    source: args.source || path.join(sourceRoot, "release"),
    destination: path.join(root, "release"),
    buildId: args["build-id"] || defaults.build_id,
    bundleMetadata: args["bundle-metadata"] === true
  });
  write(path.join(root, "package-report.json"), report);
  const selectionPath = path.join(
    args.source ? path.dirname(path.resolve(args.source)) : sourceRoot,
    "selection.json"
  );
  if (fs.existsSync(selectionPath)) {
    const selection = read(selectionPath);
    write(path.join(root, "selection.json"), {
      ...selection,
      config: { ...selection.config, build_id: report.build_id },
      reference_release_directory:
        selection.reference_release_directory ||
        path.resolve(args.source || path.join(sourceRoot, "release")),
      release_directory: path.join(root, "release")
    });
  }
  console.log(JSON.stringify(report, null, 2));
}
module.exports = { assemble };
