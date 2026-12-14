// Bank an already-downloaded iNaturalist ZIP; no network or live-data writes.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");
const crypto = require("node:crypto");
const { argsOf } = require("./audit-us-biodiversity");
const policy = require("../config/inat-us-baseline.json");
const { extractArchive, checksum } = require("./inat-export-archive");
const sqlString = (s) => "'" + String(s).replaceAll("\\", "/").replaceAll("'", "''") + "'";
const identifier = (s) => '"' + s.replaceAll('"', '""') + '"';

function sameQuery(actual, expected) {
  const query = new URLSearchParams(actual);
  for (const [key, value] of Object.entries(expected)) {
    const found = query.get(key);
    if (key.startsWith("created_d")) {
      if (Date.parse(found) !== Date.parse(value)) throw new Error(`Export has a different ${key}`);
    } else if (found !== String(value)) throw new Error(`Export has a different ${key}`);
  }
  const extra = [...query.keys()].filter(
    (k) =>
      !(k in expected) && !["spam", "locale", "page", "per_page", "order", "order_by"].includes(k)
  );
  if (extra.length) throw new Error(`Unexpected export filters: ${extra.join(", ")}`);
}

function main() {
  const started = performance.now();
  const args = argsOf(process.argv.slice(2));
  if (!args.archive || (!args.job && !args.reference))
    throw new Error(
      "Use --archive ZIP with --job JOB_ID or --reference for an old regional archive"
    );
  const root = path.resolve(args.out || ".netlify/inat-export-pilot");
  const world = path.resolve(args.world || "C:/Users/ad1470/Desktop/gridwild/world");
  const job = args.job
    ? JSON.parse(
        fs.readFileSync(args.plan || ".netlify/biodiversity-audit/inat-export-plan.json", "utf8")
      ).jobs.find((j) => j.job_id === args.job || j.job_id.endsWith("-" + args.job))
    : null;
  if (args.job && !job) throw new Error("Unknown planned job ID");
  const extracted = extractArchive(args.archive, path.join(root, "bank"));
  const bank = path.dirname(extracted.archive);
  const queryText = extracted.readme.match(/^Query:\s*(.+)$/m)?.[1]?.trim();
  if (!queryText) throw new Error("Export README has no query provenance");
  if (job) sameQuery(queryText, job.query);
  const duckdb = path.join(world, "duckdb.exe");
  const source = `read_csv(${sqlString(extracted.csv)}, header=true, all_varchar=true, ignore_errors=false, max_line_size=4194304)`;
  const columns = JSON.parse(
    execFileSync(duckdb, ["-json", ":memory:", "-c", `DESCRIBE SELECT * FROM ${source};`], {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 1024 * 1024
    })
  ).map((c) => c.column_name);
  for (const name of [
    "id",
    "uuid",
    "created_at",
    "updated_at",
    "quality_grade",
    "user_id",
    "latitude",
    "longitude",
    "positional_accuracy",
    "geoprivacy",
    "taxon_geoprivacy",
    "coordinates_obscured"
  ]) {
    if (!columns.includes(name)) throw new Error(`Missing validation column ${name}`);
  }
  const selected = policy.export_columns.filter((c) => columns.includes(c));
  const accuracy = "TRY_CAST(positional_accuracy AS DOUBLE)";
  const privacy =
    "COALESCE(NULLIF(LOWER(geoprivacy),''),'open')='open' AND COALESCE(NULLIF(LOWER(taxon_geoprivacy),''),'open')='open' AND NOT COALESCE(TRY_CAST(coordinates_obscured AS BOOLEAN),false)";
  const coordinates =
    "TRY_CAST(latitude AS DOUBLE) BETWEEN -85.05112878 AND 85.05112878 AND TRY_CAST(longitude AS DOUBLE) BETWEEN -180 AND 180 AND NOT(TRY_CAST(latitude AS DOUBLE)=0 AND TRY_CAST(longitude AS DOUBLE)=0)";
  const range = job
    ? `gw_created_at_utc>=TIMESTAMPTZ ${sqlString(job.created_start_inclusive)} AND gw_created_at_utc<TIMESTAMPTZ ${sqlString(job.created_end_exclusive)}`
    : "true";
  if (job?.observed_start_inclusive && !columns.includes("observed_on"))
    throw new Error("Missing observation date for this pilot");
  const observedRange = job?.observed_start_inclusive
    ? `TRY_CAST(observed_on AS DATE)>=DATE ${sqlString(job.observed_start_inclusive)} AND TRY_CAST(observed_on AS DATE)<DATE ${sqlString(job.observed_end_exclusive)}`
    : "true";
  const publicAccuracy = columns.includes("public_positional_accuracy")
    ? "(NULLIF(public_positional_accuracy,'') IS NULL OR (TRY_CAST(public_positional_accuracy AS DOUBLE)>=0 AND TRY_CAST(public_positional_accuracy AS DOUBLE)<30))"
    : "true";
  const valid = `COALESCE((${accuracy}>=0 AND ${accuracy}<30 AND ${publicAccuracy} AND ${privacy} AND ${coordinates} AND ${range} AND ${observedRange} AND regexp_full_match(id,'[0-9]+')),false)`;
  const parquet = path.join(bank, job ? job.job_id + ".parquet" : "reference-public.parquet");
  const validation = path.join(
    bank,
    job ? job.job_id + "-validation.json" : "reference-validation.json"
  );
  const stagedParquet = fs.existsSync(parquet)
    ? parquet
    : parquet + ".partial-" + crypto.randomUUID();
  const normalizedCreated =
    "regexp_replace(regexp_replace(created_at,' UTC$',' +0000'),'Z$','+0000')";
  const parsedCreated = `COALESCE(try_strptime(${normalizedCreated},'%Y-%m-%d %H:%M:%S %z'),try_strptime(${normalizedCreated},'%Y-%m-%dT%H:%M:%S%z'),try_strptime(${normalizedCreated},'%Y-%m-%dT%H:%M:%S.%f%z'))`;
  const sql = `SET threads=2; SET memory_limit='2GB'; SET TimeZone='UTC';
CREATE TEMP TABLE input AS WITH parsed AS (SELECT *, ${parsedCreated} AS gw_created_at_utc FROM ${source}) SELECT *, ${valid} AS gw_eligible FROM parsed;
${fs.existsSync(parquet) ? "" : `COPY(SELECT 'inat:'||id AS canonical_observation_key, ${selected.map(identifier).join(",")} FROM input WHERE gw_eligible) TO ${sqlString(stagedParquet)} (FORMAT PARQUET, COMPRESSION ZSTD);`}
COPY(SELECT COUNT(*) AS raw_rows, COUNT(DISTINCT id) AS distinct_ids,
COUNT(*)-COUNT(DISTINCT id) AS duplicate_ids,
COUNT(*) FILTER(WHERE gw_eligible) AS eligible_rows,
COUNT(*) FILTER(WHERE NOT gw_eligible) AS excluded_rows,
COUNT(*) FILTER(WHERE NOT COALESCE((${range}),false)) AS outside_upload_window,
COUNT(*) FILTER(WHERE NOT COALESCE((${observedRange}),false)) AS outside_observed_window,
COUNT(*) FILTER(WHERE ${accuracy}=30) AS exactly_30m,
COUNT(*) FILTER(WHERE ${accuracy} IS NULL) AS unknown_accuracy,
COUNT(*) FILTER(WHERE NOT(${privacy})) AS nonpublic_rows,
COUNT(*) FILTER(WHERE quality_grade='research') AS research,
COUNT(*) FILTER(WHERE quality_grade='needs_id') AS needs_id,
COUNT(*) FILTER(WHERE quality_grade='casual') AS casual,
MIN(gw_created_at_utc) AS first_created,
MAX(gw_created_at_utc) AS last_created,
COUNT(*) FILTER(WHERE gw_created_at_utc IS NULL) AS unparsed_creation_times,
(SELECT COUNT(*) FROM read_parquet(${sqlString(stagedParquet)})) AS staged_parquet_rows
FROM input) TO ${sqlString(validation)} (FORMAT JSON, ARRAY true);`;
  const sqlPath = path.join(bank, "validate.sql");
  fs.writeFileSync(sqlPath, sql);
  const parseStarted = performance.now();
  execFileSync(duckdb, [":memory:", "-f", sqlPath], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1024 * 1024
  });
  const metrics = JSON.parse(fs.readFileSync(validation, "utf8"))[0];
  if (metrics.unparsed_creation_times)
    throw new Error("Unrecognized creation timestamp format; preserve archive for inspection");
  if (metrics.duplicate_ids)
    throw new Error("CSV contains duplicate observation IDs; archive retained but not verified");
  if (metrics.staged_parquet_rows !== metrics.eligible_rows)
    throw new Error("Parquet row count does not match the accepted CSV records");
  if (stagedParquet !== parquet) fs.renameSync(stagedParquet, parquet);
  const receipt = {
    schema_version: "gridwild.inat-export-bank-receipt.v1",
    verified_at: new Date().toISOString(),
    kind: job ? "nationwide-pilot" : "existing-regional-reference",
    job_id: job?.job_id || null,
    query: queryText,
    source_exported_at: extracted.readme.match(/^Exported at\s+(.+)$/m)?.[1]?.trim(),
    archive_sha256: extracted.sha256,
    csv_sha256: extracted.csv_sha256,
    archive_bytes: extracted.archive_bytes,
    csv_bytes: extracted.csv_bytes,
    parquet_bytes: fs.statSync(parquet).size,
    public_columns: selected,
    csv_columns: columns,
    parquet_sha256: checksum(parquet),
    resumed_archive: extracted.reused,
    local_bank_seconds: extracted.bank_seconds,
    local_parse_and_parquet_seconds: (performance.now() - parseStarted) / 1000,
    local_total_seconds: (performance.now() - started) / 1000,
    export_generation_seconds: null,
    timing_note:
      "Local processing is measured separately; an old archive cannot establish current iNaturalist generation time.",
    metrics,
    verified: true,
    archive: extracted.archive,
    parquet,
    live_data_changed: false,
    media_downloaded: false
  };
  const receiptPath = path.join(
    bank,
    job ? job.job_id + "-receipt.json" : "reference-receipt.json"
  );
  fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + "\n");
  console.log(
    JSON.stringify({
      receipt: receiptPath,
      kind: receipt.kind,
      raw_rows: metrics.raw_rows,
      eligible_rows: metrics.eligible_rows,
      archive_bytes: receipt.archive_bytes,
      parquet_bytes: receipt.parquet_bytes,
      local_seconds: receipt.local_total_seconds,
      reused: receipt.resumed_archive
    })
  );
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { sameQuery };
