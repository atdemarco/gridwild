// Read-only audit of the existing publisher DwC-A and filtered Parquet lake.
// Large generated reports stay under .netlify, outside git and app deployments.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

function argsOf(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) throw new Error(`Unexpected argument: ${argv[i]}`);
    const key = argv[i].slice(2);
    args[key] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  return args;
}

const sqlString = (value) => "'" + String(value).replaceAll("\\", "/").replaceAll("'", "''") + "'";

function inventory(root) {
  const files = [];
  for (const item of fs.readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, item.name);
    if (item.isDirectory()) files.push(...inventory(file));
    else if (item.name.endsWith(".parquet")) {
      const stat = fs.statSync(file);
      files.push({ file, bytes: stat.size, mtime_ms: stat.mtimeMs });
    }
  }
  return files;
}

function duckdb(executable, sql, outDir, name) {
  const sqlFile = path.join(outDir, name + ".sql");
  fs.writeFileSync(sqlFile, sql);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ["-json", ":memory:", "-f", sqlFile], {
      windowsHide: true,
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data) => {
      stdout += data;
    });
    child.stderr.on("data", (data) => {
      stderr += data;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      fs.writeFileSync(path.join(outDir, name + ".stderr.log"), stderr);
      if (code !== 0)
        return reject(new Error(`DuckDB ${name} exited ${code}: ${stderr.slice(-3500)}`));
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function aggregateSql(source, raw, tempDir) {
  const input = raw
    ? `SELECT
    id AS source_observation_id, catalogNumber AS catalog_number,
    countryCode AS country_code, stateProvince AS state_province,
    TRY_CAST(decimalLatitude AS DOUBLE) AS lat,
    TRY_CAST(decimalLongitude AS DOUBLE) AS lon,
    TRY_CAST(coordinateUncertaintyInMeters AS DOUBLE) AS coordinate_uncertainty_m,
    TRY_CAST(eventDate AS DATE) AS event_date,
    TRY_CAST(modified AS TIMESTAMP) AS modified_at,
    inaturalistLogin AS inaturalist_login, recordedByID AS recorded_by_id,
    genus, taxonID AS taxon_id, license
    FROM read_csv(${sqlString(source)}, header=true, all_varchar=true,
      sample_size=20480, ignore_errors=false, max_line_size=4194304)`
    : `SELECT * FROM read_parquet(${sqlString(source)}, hive_partitioning=true)`;
  return `SET threads=4;
SET memory_limit='4GB';
SET temp_directory=${sqlString(tempDir)};
SET max_temp_directory_size='8GB';
SET preserve_insertion_order=false;
WITH typed AS (${input}), normalized AS (
 SELECT *, UPPER(country_code) AS country,
 CASE WHEN UPPER(country_code)='US' THEN COALESCE(NULLIF(TRIM(state_province),''),'[missing]') ELSE '[outside US]' END AS state,
 lat IS NOT NULL AND lon IS NOT NULL AND lat BETWEEN -85.05112878 AND 85.05112878
 AND lon BETWEEN -180 AND 180 AND NOT(lat=0 AND lon=0) AS mercator_coordinates,
 CASE WHEN regexp_full_match(COALESCE(source_observation_id,''),'[0-9]+')
 THEN source_observation_id END AS inat_id
 FROM typed
)
SELECT GROUPING(country) AS global_total, country, state,
 COUNT(*) AS rows,
 COUNT(*) FILTER(WHERE country='US') AS us_rows,
 COUNT(*) FILTER(WHERE mercator_coordinates) AS valid_map_coordinates,
 COUNT(*) FILTER(WHERE coordinate_uncertainty_m IS NULL) AS missing_accuracy,
 COUNT(*) FILTER(WHERE coordinate_uncertainty_m<0) AS negative_accuracy,
 COUNT(*) FILTER(WHERE coordinate_uncertainty_m<30) AS accuracy_under_30m,
 COUNT(*) FILTER(WHERE coordinate_uncertainty_m=30) AS accuracy_exactly_30m,
 COUNT(*) FILTER(WHERE coordinate_uncertainty_m>30) AS accuracy_over_30m,
 COUNT(*) FILTER(WHERE mercator_coordinates AND coordinate_uncertainty_m<30) AS old_silver_policy_eligible,
 COUNT(*) FILTER(WHERE genus IS NULL OR genus='') AS missing_genus,
 COUNT(*) FILTER(WHERE taxon_id IS NULL) AS missing_taxon_id,
 COUNT(*) FILTER(WHERE event_date IS NULL) AS missing_event_date,
 COUNT(*) FILTER(WHERE inat_id IS NULL) AS nonnumeric_observation_ids,
 COUNT(*) FILTER(WHERE inat_id IS DISTINCT FROM catalog_number) AS id_catalog_mismatch,
 COUNT(*) FILTER(WHERE (inaturalist_login IS NULL OR inaturalist_login='')
 AND (recorded_by_id IS NULL OR recorded_by_id='')) AS missing_observer_identity,
 MIN(event_date) AS first_observed, MAX(event_date) AS last_observed,
 MIN(modified_at) AS first_modified, MAX(modified_at) AS last_modified,
 MIN(TRY_CAST(inat_id AS BIGINT)) AS min_observation_id,
 MAX(TRY_CAST(inat_id AS BIGINT)) AS max_observation_id
FROM normalized GROUP BY GROUPING SETS((),(country,state))
ORDER BY global_total DESC, rows DESC;
`;
}

async function main() {
  const args = argsOf(process.argv.slice(2));
  const world = path.resolve(args.world || "C:/Users/ad1470/Desktop/gridwild/world");
  const outDir = path.resolve(args.out || ".netlify/biodiversity-audit");
  const executable = path.join(world, "duckdb.exe");
  fs.mkdirSync(outDir, { recursive: true });
  const rawFile = path.join(world, "gbif-observations-dwca/observations.csv");
  const silverDir = path.join(world, "parquet/occurrence_silver_v001");
  const eml = fs.readFileSync(path.join(world, "gbif-observations-dwca/eml.xml"), "utf8");
  const files = inventory(silverDir);
  const manifest = {
    schema_version: "gridwild.biodiversity-local-audit.v1",
    started_at: new Date().toISOString(),
    source_title: eml.match(/<title[^>]*>\s*([^<]+)/)?.[1]?.trim(),
    source_published: eml.match(/<pubDate>([^<]+)/)?.[1],
    source_creation_cutoff: eml.match(/Created on or before ([^<\r\n]+)/)?.[1]?.trim(),
    source_query: eml.match(/<alternateIdentifier><!\[CDATA\[([^\]]+)/)?.[1],
    source_kind:
      "iNaturalist publisher Research Grade Darwin Core archive prepared for GBIF; no GBIF download DOI found in local EML",
    raw: { file: rawFile, bytes: fs.statSync(rawFile).size },
    silver: {
      directory: silverDir,
      files: files.length,
      bytes: files.reduce((n, f) => n + f.bytes, 0)
    },
    source_policy: {
      grades: ["research"],
      licenses: ["CC0", "CC-BY", "CC-BY-NC"],
      photo_filter: false
    },
    old_silver_policy:
      "valid nonzero Web Mercator coordinates and known uncertainty strictly below 30m; ignore_errors=true in original builder",
    raw_audit_csv_errors: "fatal; rows are not silently skipped",
    read_only_inputs: true
  };
  fs.writeFileSync(
    path.join(outDir, "local-inventory.json"),
    JSON.stringify(manifest, null, 2) + "\n"
  );
  const raw = Boolean(args.raw);
  const name = raw ? "raw-coverage" : "silver-coverage";
  console.log(
    JSON.stringify({
      stage: name,
      started_at: manifest.started_at,
      files: files.length,
      raw_bytes: manifest.raw.bytes
    })
  );
  const rows = await duckdb(
    executable,
    aggregateSql(
      raw ? rawFile : path.join(silverDir, "**/*.parquet"),
      raw,
      path.join(outDir, "duckdb-tmp")
    ),
    outDir,
    name
  );
  fs.writeFileSync(path.join(outDir, name + "-rows.json"), JSON.stringify(rows, null, 2) + "\n");
  const report = {
    ...manifest,
    completed_at: new Date().toISOString(),
    stage: name,
    summary: rows.find((r) => r.global_total === 1),
    us_states: rows.filter((r) => r.global_total === 0 && r.country === "US"),
    other_countries: rows.filter((r) => r.global_total === 0 && r.country !== "US")
  };
  if (
    !report.summary ||
    report.us_states.reduce((n, r) => n + r.rows, 0) !== report.summary.us_rows
  )
    throw new Error("US state counts do not reconcile with the national total");
  fs.writeFileSync(path.join(outDir, name + ".json"), JSON.stringify(report, null, 2) + "\n");
  console.log(
    JSON.stringify({
      stage: name,
      summary: report.summary,
      us_rows: report.us_states.reduce((n, r) => n + r.rows, 0),
      state_labels: report.us_states.length,
      completed_at: report.completed_at
    })
  );
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { aggregateSql, argsOf };
