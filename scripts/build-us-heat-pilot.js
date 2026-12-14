// Select complete, aligned areas from the verified national heat tables.
// This packages a preview only; it cannot change any production pointer.
const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const { runDuckdb, writeJson } = require("./refresh-gbif-us");
const { packageServedGold } = require("./build-gold-served-taxonomy");
const EXE = process.env.DUCKDB_EXE || "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const q = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'";
const read = (p) => JSON.parse(fs.readFileSync(p));
const pos = (lat, lng) => ({
  ix: Math.floor((6378137 * lng * Math.PI) / 180 / 6.096),
  iy: Math.floor((6378137 * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 6.096)
});
async function command(file, args) {
  await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [file, ...args], { stdio: "inherit", windowsHide: true });
    p.on("error", reject);
    p.on("exit", (c) => (c === 0 ? resolve() : reject(Error(file + " exited " + c))));
  });
}
function exportSql(source, stage, areas, span, { wholeRegion = false } = {}) {
  const where = wholeRegion
    ? "TRUE"
    : areas.map((a) => `(floor(ix/1024.0)=${a.ax} AND floor(iy/1024.0)=${a.ay})`).join(" OR ");
  if (!where) throw Error("Choose preview areas or explicitly select a whole region");
  const p = (name) => q(path.join(source, name + ".parquet"));
  const out = (name, query) =>
    `COPY(${query}) TO ${q(path.join(stage, name + ".csv"))}(HEADER,DELIMITER ',');`;
  return `SET threads=2;SET memory_limit='1GB';
 CREATE TEMP VIEW fine AS SELECT * EXCLUDE(super_ix,super_iy),floor(ix/${span}.0)::BIGINT AS super_ix,floor(iy/${span}.0)::BIGINT AS super_iy FROM read_parquet(${p("square_summary")}) WHERE ${where};
 CREATE TEMP VIEW taxa AS SELECT * EXCLUDE(super_ix,super_iy),floor(ix/${span}.0)::BIGINT AS super_ix,floor(iy/${span}.0)::BIGINT AS super_iy FROM read_parquet(${p("square_taxa")}) WHERE ${where};
 CREATE TEMP VIEW observers AS SELECT * EXCLUDE(super_ix,super_iy),floor(ix/${span}.0)::BIGINT AS super_ix,floor(iy/${span}.0)::BIGINT AS super_iy FROM read_parquet(${p("square_observers")}) WHERE ${where};
 CREATE TEMP VIEW dictionary AS SELECT d.* FROM read_parquet(${p("observer_dictionary")}) d SEMI JOIN observers o USING(observer_id);
 CREATE TEMP VIEW supers AS SELECT super_ix,super_iy,COUNT(*) AS n_squares,MIN(ix) AS min_ix,MIN(iy) AS min_iy,MAX(ix) AS max_ix,MAX(iy) AS max_iy,SUM(count)::BIGINT AS observation_count FROM fine GROUP BY super_ix,super_iy;
 ${out("square_summary", "SELECT * FROM fine ORDER BY super_ix,super_iy,ix,iy")}
 ${out("square_taxa", "SELECT * FROM taxa ORDER BY super_ix,super_iy,ix,iy,count DESC,served_display_name")}
 ${out("square_observers", "SELECT * FROM observers ORDER BY super_ix,super_iy,ix,iy,observer_rank")}
 ${out("observer_dictionary", "SELECT * FROM dictionary ORDER BY observer_id")}
 ${out("superchunks", "SELECT * FROM supers ORDER BY super_ix,super_iy")}
 ${out("dc_heat", "SELECT ix,iy,count,n_genera,n_observers,n_captive,last_observed,median_last10_observed FROM fine ORDER BY ix,iy")}
 ${out("policy_rollup_summary", "SELECT 'beginner' AS layer,policy_action,original_policy_action,served_rank,playable_group_key,SUM(count)::BIGINT AS observation_count FROM taxa GROUP BY ALL ORDER BY observation_count DESC")}
 ${out(
   "validation_metrics",
   `SELECT 'retained_region_observations' AS metric,SUM(count)::VARCHAR AS value FROM fine
 UNION ALL SELECT 'served_observations',SUM(count)::VARCHAR FROM fine
 UNION ALL SELECT 'obs_with_served_taxon_date',(SUM(count)-SUM(m00))::VARCHAR FROM taxa
 UNION ALL SELECT 'undated_observations',SUM(m00)::VARCHAR FROM taxa
 UNION ALL SELECT 'occupied_20ft_squares',COUNT(*)::VARCHAR FROM fine
 UNION ALL SELECT 'served_square_taxon_records',COUNT(*)::VARCHAR FROM taxa
 UNION ALL SELECT 'superchunks_1024',COUNT(*)::VARCHAR FROM supers
 UNION ALL SELECT 'observer_count',COUNT(*)::VARCHAR FROM dictionary
 UNION ALL SELECT 'median_obs_per_square',median(count)::VARCHAR FROM fine
 UNION ALL SELECT 'avg_obs_per_square',avg(count)::VARCHAR FROM fine
 UNION ALL SELECT 'max_obs_per_square',max(count)::VARCHAR FROM fine`
 )}
 SELECT (SELECT SUM(count)::BIGINT FROM fine) AS observations,(SELECT COUNT(*) FROM fine) AS cells,
 (SELECT SUM(count)::BIGINT FROM taxa) AS taxon_observations,(SELECT SUM(m00)::BIGINT FROM taxa) AS undated;
 `;
}
async function main() {
  const config = read("config/us-biodiversity-pilot.json"),
    base = path.resolve(".netlify/usa-biodiversity"),
    national = read(path.join(base, "canonical/manifest.json")),
    heat = read(path.join(base, "heat/manifest.json")),
    root = path.join(base, "pilot", config.build_id),
    release = path.join(root, "release");
  if (
    national.build_id !== config.source_build_id ||
    heat.observations !== national.verification.records
  )
    throw Error("Verified national input required");
  fs.mkdirSync(release, { recursive: true });
  const areas = config.areas.map((a) => {
    const c = pos(a.lat, a.lng);
    return {
      ...a,
      ...c,
      ax: Math.floor(c.ix / 1024),
      ay: Math.floor(c.iy / 1024),
      rx: Math.floor(c.ix / 16384),
      ry: Math.floor(c.iy / 16384)
    };
  });
  const groups = new Map();
  for (const a of areas) {
    const k = `${a.rx}_${a.ry}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  const reports = [];
  for (const [key, selected] of groups) {
    const stage = path.join(root, "stage", key),
      out = path.join(release, "regions", key),
      source = path.join(base, "heat/regions", key);
    fs.mkdirSync(stage, { recursive: true });
    fs.mkdirSync(out, { recursive: true });
    const done = path.join(out, "pilot-complete.json");
    if (fs.existsSync(done)) {
      const previous = read(done);
      if (
        previous.source_file_list_sha256 !== national.sha256 ||
        previous.source_policy_sha256 !== heat.policy_sha256 ||
        previous.metadata_span_cells !== config.metadata_span_cells ||
        JSON.stringify(previous.areas.map(({ target, ...a }) => a)) !== JSON.stringify(selected)
      )
        throw Error("Pilot inputs changed: use a new build ID");
      reports.push(previous);
      continue;
    }
    console.log(
      JSON.stringify({ stage: "pilot-region-started", key, areas: selected.map((a) => a.name) })
    );
    const rows = await runDuckdb(
      EXE,
      exportSql(source, stage, selected, config.metadata_span_cells),
      stage,
      "export"
    );
    if (!rows[0].observations || rows[0].observations !== rows[0].taxon_observations)
      throw Error("Pilot selection lost observations");
    const policy = path.join(base, "heat/served_taxonomy_policy.csv");
    await packageServedGold({
      stageDir: stage,
      outDir: out,
      region: key,
      label: selected.map((a) => a.name).join(" / "),
      version: "pilot",
      buildId: config.build_id,
      generatedAt: new Date().toISOString(),
      gridSizeM: 6.096,
      superchunkSize: config.metadata_span_cells,
      layer: "beginner",
      scoredTaxonomy: {},
      scoredTaxonomyPath: policy,
      policyCsv: policy,
      occurrenceInput: national.build_id
    });
    await command("scripts/build-metadata-shards.js", [
      "--asset-dir",
      out,
      "--stage-dir",
      stage,
      "--product",
      config.build_id
    ]);
    await command("scripts/shard-pmtiles-geojsonseq.js", [
      "--asset-dir",
      out,
      "--minimum-zoom",
      "14",
      "--maximum-zoom",
      "19"
    ]);
    await command("scripts/build-coarse-pmtiles-direct.js", [
      "--asset-dir",
      out,
      "--stage-dir",
      stage,
      "--levels",
      "4,8,16,32,64,128",
      "--maximum-zoom",
      "16",
      "--tippecanoe-threads",
      "2"
    ]);
    const m = read(path.join(out, "manifest.json"));
    for (const a of selected) {
      const cell = await runDuckdb(
        EXE,
        `SELECT ix,iy,count,n_genera FROM read_parquet(${q(path.join(source, "square_summary.parquet"))}) WHERE floor(ix/1024.0)=${a.ax} AND floor(iy/1024.0)=${a.ay} ORDER BY pow(ix-(${a.ix}),2)+pow(iy-(${a.iy}),2) LIMIT 1;`,
        stage,
        "target-" + a.id
      );
      if (!cell.length) throw Error("No real observation cells near " + a.name);
      a.target = cell[0];
    }
    const report = {
      key,
      areas: selected,
      source_file_list_sha256: national.sha256,
      source_policy_sha256: heat.policy_sha256,
      selection: rows[0],
      metadata_span_cells: config.metadata_span_cells,
      manifest: m
    };
    writeJson(done, report);
    reports.push(report);
    console.log(JSON.stringify({ stage: "pilot-region-packaged", key, ...rows[0] }));
  }
  writeJson(path.join(root, "selection.json"), {
    config,
    source_sha256: national.sha256,
    areas: reports.flatMap((r) => r.areas),
    regions: reports.map(({ manifest, ...r }) => r),
    release_directory: release
  });
  console.log(
    JSON.stringify({
      stage: "pilot-selected-and-packaged",
      root,
      regions: reports.length,
      observations: reports.reduce((n, r) => n + r.selection.observations, 0)
    })
  );
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { pos, exportSql };
