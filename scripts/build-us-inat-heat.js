// Countrywide analytical heat candidate. Compressed geographic batches are
// deliberately separate from the later browser tile packaging/publication.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { buildSql } = require("./build-gold-served-taxonomy");
const { runDuckdb, writeJson } = require("./refresh-gbif-us");
const EXE = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const LEVELS = [4, 8, 16, 32, 64, 128];
const q = (v) => "'" + String(v).replaceAll("\\", "/").replaceAll("'", "''") + "'";

function coarseSql(dir, levels = LEVELS) {
  return levels
    .map((bin) => {
      if (!Number.isInteger(bin) || bin < 2 || 16384 % bin) throw Error("Unaligned coarse bin");
      return `
CREATE OR REPLACE TEMP TABLE coarse_obs AS SELECT *,
 CAST(floor(ix/${bin}.0)*${bin} AS BIGINT) AS cx,
 CAST(floor(iy/${bin}.0)*${bin} AS BIGINT) AS cy
 FROM gw_gold_obs_served;
COPY (WITH active AS (
 SELECT CAST(floor(ix/${bin}.0)*${bin} AS BIGINT) AS ix,
 CAST(floor(iy/${bin}.0)*${bin} AS BIGINT) AS iy, COUNT(*) AS n_active_squares
 FROM gw_gold_square_summary GROUP BY 1,2
), recent AS (
 SELECT cx,cy,median(event_date) AS median_last10_observed FROM
 (SELECT cx,cy,event_date,row_number() OVER(PARTITION BY cx,cy ORDER BY event_date DESC) AS rn
 FROM coarse_obs WHERE event_date IS NOT NULL) WHERE rn<=10 GROUP BY cx,cy
), totals AS (
 SELECT cx AS ix,cy AS iy,${bin} AS bin_size,${bin * bin} AS n_squares,
 COUNT(*) AS count,COUNT(DISTINCT served_taxon_key) AS n_genera,
 COUNT(DISTINCT login) FILTER(WHERE login<>'unknown_user') AS n_observers,
 COUNT(*) FILTER(WHERE event_date IS NULL) AS unknown_date_count,
 MAX(event_date) AS last_observed FROM coarse_obs GROUP BY cx,cy
)
 SELECT t.*,a.n_active_squares,r.median_last10_observed FROM totals t
 JOIN active a USING(ix,iy) LEFT JOIN recent r ON r.cx=t.ix AND r.cy=t.iy ORDER BY ix,iy)
 TO ${q(path.join(dir, `coarse_${bin}.parquet`))}(FORMAT PARQUET,COMPRESSION ZSTD);
COPY (SELECT cx AS ix,cy AS iy,served_taxon_key,served_rank,served_display_name,
 playable_group_key,iconic_taxon_name,COUNT(*) AS count,MAX(event_date) AS last_observed,
 COUNT(*) FILTER(WHERE event_date IS NULL) AS unknown_date_count,
 ${Array.from({ length: 12 }, (_, i) => `COUNT(*) FILTER(WHERE event_month=${i + 1}) AS m${String(i + 1).padStart(2, "0")}`).join(",")},
 row_number() OVER(PARTITION BY cx,cy ORDER BY COUNT(*) DESC,served_taxon_key,iconic_taxon_name) AS taxon_rank_in_cell
 FROM coarse_obs GROUP BY cx,cy,served_taxon_key,served_rank,served_display_name,playable_group_key,iconic_taxon_name
 QUALIFY taxon_rank_in_cell<=16 ORDER BY ix,iy,taxon_rank_in_cell)
 TO ${q(path.join(dir, `coarse_${bin}_top_taxa.parquet`))}(FORMAT PARQUET,COMPRESSION ZSTD);
COPY (SELECT cx AS ix,cy AS iy,d.observer_id,COUNT(*) AS count,
 row_number() OVER(PARTITION BY cx,cy ORDER BY COUNT(*) DESC,o.login) AS observer_rank
 FROM coarse_obs o JOIN gw_gold_observer_dictionary d USING(login) GROUP BY cx,cy,d.observer_id,o.login
 QUALIFY observer_rank<=12 ORDER BY ix,iy,observer_rank)
 TO ${q(path.join(dir, `coarse_${bin}_top_observers.parquet`))}(FORMAT PARQUET,COMPRESSION ZSTD);`;
    })
    .join("\n");
}

function heatSql({ input, policy, dir, shard, ordinal, levels = LEVELS }) {
  if (![shard.shard_x, shard.shard_y, ordinal].every(Number.isInteger) || ordinal < 0)
    throw Error("Invalid geographic shard");
  // All bins divide 16384, so a fine or coarse cell cannot cross these boundaries.
  return (
    buildSql({
      readExpr: `(SELECT * FROM read_parquet(${q(input)}) WHERE shard_x=${shard.shard_x} AND shard_y=${shard.shard_y})`,
      policyCsv: policy,
      stageDir: dir,
      args: {
        threads: "2",
        "memory-limit": "2GB",
        "max-temp-size": "5GB",
        "include-undated": true,
        "include-unidentified": true,
        "stage-format": "parquet",
        "observer-id-offset": String(ordinal * 2000000)
      },
      country: "US",
      states: [],
      gridSizeM: 6.096,
      superchunkSize: 1024,
      layer: "beginner"
    }) +
    coarseSql(dir, levels) +
    `
SELECT (SELECT COUNT(*) FROM gw_gold_obs_served) AS records,
 (SELECT SUM(count)::BIGINT FROM gw_gold_square_summary) AS fine_count,
 (SELECT SUM(count)::BIGINT FROM gw_gold_square_taxa) AS taxon_count,
 (SELECT COUNT(*) FROM gw_gold_square_taxa WHERE m00+m01+m02+m03+m04+m05+m06+m07+m08+m09+m10+m11+m12<>count) AS invalid_months,
 (SELECT COUNT(*) FROM gw_gold_obs_served WHERE floor(ix/16384.0)<>${shard.shard_x} OR floor(iy/16384.0)<>${shard.shard_y}) AS invalid_geography,
 (SELECT COUNT(*) FROM gw_gold_observer_dictionary) AS observers,
 (SELECT COUNT(*) FROM gw_gold_square_summary) AS fine_cells,
 ${levels.map((bin) => `(SELECT SUM(count)::BIGINT FROM read_parquet(${q(path.join(dir, `coarse_${bin}.parquet`))})) AS count_${bin}`).join(",")};`
  );
}
async function sha(file) {
  const h = crypto.createHash("sha256");
  for await (const c of fs.createReadStream(file)) h.update(c);
  return h.digest("hex");
}
async function main() {
  const root = path.resolve(".netlify/usa-biodiversity"),
    out = path.join(root, "heat"),
    manifest = JSON.parse(fs.readFileSync(path.join(root, "canonical/manifest.json"))),
    policySource =
      "C:/Users/ad1470/Desktop/gridwild/world/gold/dc_va_hybrid_served_v002/served_taxonomy_policy.csv";
  fs.mkdirSync(out, { recursive: true });
  const policy = path.join(out, "served_taxonomy_policy.csv"),
    policyHash = await sha(policySource);
  if (fs.existsSync(policy) && (await sha(policy)) !== policyHash)
    throw Error("Heat policy changed; use a new output root");
  if (!fs.existsSync(policy)) fs.copyFileSync(policySource, policy);
  const input = path.join(
    root,
    manifest.files ? "canonical/observations-*.parquet" : "canonical/observations.parquet"
  );
  const results = [];
  for (const [ordinal, s] of manifest.geographic_shards.entries()) {
    const key = `${s.shard_x}_${s.shard_y}`,
      dir = path.join(out, "regions", key),
      done = path.join(dir, "complete.json");
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(done)) {
      const r = JSON.parse(fs.readFileSync(done));
      if (
        r.source_sha256 !== manifest.sha256 ||
        r.policy_sha256 !== policyHash ||
        r.records !== s.records ||
        r.files.some(
          (f) =>
            !fs.existsSync(path.join(dir, f.name)) ||
            fs.statSync(path.join(dir, f.name)).size !== f.bytes
        )
      )
        throw Error("Invalid heat checkpoint: " + key);
      results.push(r);
      continue;
    }
    const free = fs.statfsSync(out);
    if (free.bavail * free.bsize < 6e9)
      throw Error("Heat build paused: keep at least 6 GB free for bounded scratch");
    const startedAt = Date.now();
    console.log(
      JSON.stringify({
        stage: "heat-region-started",
        key,
        index: ordinal + 1,
        total: manifest.geographic_shards.length,
        records: s.records
      })
    );
    const rows = await runDuckdb(
      EXE,
      heatSql({ input, policy, dir, shard: s, ordinal }),
      dir,
      "build"
    );
    const r = rows[0];
    if (
      r.records !== s.records ||
      r.fine_count !== r.records ||
      r.taxon_count !== r.records ||
      r.invalid_months ||
      r.invalid_geography ||
      r.observers >= 2000000 ||
      LEVELS.some((b) => r[`count_${b}`] !== r.records)
    )
      throw Error("Heat counts failed for " + key);
    const files = [];
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".parquet")))
      files.push({
        name,
        bytes: fs.statSync(path.join(dir, name)).size,
        sha256: await sha(path.join(dir, name))
      });
    const report = {
      key,
      shard_x: s.shard_x,
      shard_y: s.shard_y,
      completed_at: new Date().toISOString(),
      started_at: new Date(startedAt).toISOString(),
      duration_ms: Date.now() - startedAt,
      source_sha256: manifest.sha256,
      policy_sha256: policyHash,
      ...r,
      files
    };
    writeJson(done, report);
    results.push(report);
    console.log(
      JSON.stringify({
        stage: "heat-region-complete",
        key,
        records: r.records,
        fine_cells: r.fine_cells
      })
    );
  }
  const records = results.reduce((n, r) => n + r.records, 0);
  if (records !== manifest.verification.records)
    throw Error("National heat total does not match canonical observations");
  const report = {
    schema_version: "gridwild.us-heat-parquet.v1",
    build_id: manifest.build_id,
    completed_at: new Date().toISOString(),
    source_sha256: manifest.sha256,
    policy_sha256: policyHash,
    grid_size_m: 6.096,
    coarse_bin_sizes: LEVELS,
    observations: records,
    fine_cells: results.reduce((n, r) => n + r.fine_cells, 0),
    bytes: results.reduce((n, r) => n + r.files.reduce((v, f) => v + f.bytes, 0), 0),
    regions: results,
    browser_tiles: "pending packaging and preview validation",
    live_heat_changed: false
  };
  writeJson(path.join(out, "manifest.json"), report);
  console.log(
    JSON.stringify({
      stage: "national-heat-verified",
      observations: records,
      fine_cells: report.fine_cells,
      bytes: report.bytes,
      regions: results.length
    })
  );
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { heatSql, coarseSql };
