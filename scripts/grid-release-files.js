// Follow the served manifest contract; generated debug/source files are never implicit uploads.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
function releaseFiles(directory) {
  const root = path.resolve(directory),
    files = new Set(["manifest.json"]);
  const add = (file) => {
    if (!file) return;
    assert(
      typeof file === "string" &&
        !file.includes("\\") &&
        !file.includes("..") &&
        !/^[a-z]+:/i.test(file) &&
        !file.startsWith("/"),
      "Unsafe release asset path"
    );
    assert(path.resolve(root, file).startsWith(root + path.sep));
    files.add(file);
  };
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  const m = read("manifest.json");
  if (m.legacy_payloads === false) {
    assert(
      !m.heat_file && !m.superchunk_dir && !m.square_summary_file && !m.superchunks,
      "Compact releases cannot reference legacy payloads"
    );
  } else {
    add(m.heat_file);
    add(m.square_summary_file);
    add(m.served_taxonomy_policy_file);
    for (const s of m.superchunks || []) add(s.file);
  }
  add(m.observer_dictionary_file);
  for (const name of [m.pmtiles_shard_manifest_file, m.coarse_pmtiles_shard_manifest_file]) {
    if (!name) continue;
    add(name);
    for (const s of read(name).shards || []) add(s.file);
  }
  if (m.pmtiles_file) add(m.pmtiles_file);
  if (m.metadata_shard_manifest_file) {
    add(m.metadata_shard_manifest_file);
    const catalog = read(m.metadata_shard_manifest_file);
    const leaf = (meta) => {
      assert(meta.prototype_only !== true, "Prototype metadata catalogs cannot be published");
      add(meta.dictionaries_file);
      for (const s of meta.shards || []) add(s.file);
    };
    if (catalog.regions)
      for (const r of catalog.regions) {
        add(r.manifest_file);
        add(r.observer_dictionary_file);
        leaf(read(r.manifest_file));
      }
    else leaf(catalog);
  }
  for (const file of files)
    assert(fs.statSync(path.join(root, file)).isFile(), "Missing release asset " + file);
  return [...files].sort();
}
module.exports = { releaseFiles };
