// Local, bounded-memory US metadata import. Uses only the already banked files.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { runDuckdb, writeJson } = require("./refresh-gbif-us");
const EXE = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const sql = (value) => "'" + String(value).replaceAll("'", "''").replaceAll("\\", "/") + "'";
const tsv = (
  file
) => `read_csv(${sql(file)},delim='\\t',quote='',escape='',header=true,all_varchar=true,
 nullstr=['','\\N'],ignore_errors=false,max_line_size=4194304)`;

function settings(temp, spatial, memory = "2GB") {
  return `SET threads=2; SET memory_limit=${sql(memory)}; SET preserve_insertion_order=false;
SET temp_directory=${sql(temp)}; SET max_temp_directory_size='12GB';
${spatial ? `SET extension_directory=${sql(spatial)}; LOAD spatial;` : ""}`;
}

function countsSql(output) {
  return `SELECT quality_grade,COUNT(*) AS records,COUNT(DISTINCT observation_uuid::UUID) AS distinct_ids,
 COUNT(*) FILTER(WHERE taxon_id IS NULL) AS unknown_taxon,
 COUNT(*) FILTER(WHERE event_date IS NULL) AS unknown_date,
 MIN(accuracy) AS minimum_accuracy,MAX(accuracy) AS maximum_accuracy
 FROM read_parquet(${sql(output)}) GROUP BY quality_grade ORDER BY quality_grade;`;
}

function awsSql({ input, output, geometry, extensions, temp }) {
  return `${settings(temp, extensions, "4GB")}
CREATE TEMP TABLE country AS SELECT (unnest(ST_Dump(ST_GeomFromGeoJSON(${sql(JSON.stringify(geometry))})))).geom AS geom;
COPY (
 WITH typed AS (
 SELECT LOWER(NULLIF(observation_uuid,'')) AS observation_uuid,
 TRY_CAST(observer_id AS BIGINT) AS observer_id,
 TRY_CAST(latitude AS DOUBLE) AS lat, TRY_CAST(longitude AS DOUBLE) AS lon,
 TRY_CAST(positional_accuracy AS DOUBLE) AS accuracy,
 TRY_CAST(taxon_id AS BIGINT) AS taxon_id, LOWER(quality_grade) AS quality_grade,
 observed_on AS observed_on_raw, TRY_CAST(observed_on AS DATE) AS event_date,
 TRY_CAST(anomaly_score AS DOUBLE) AS anomaly_score
 FROM ${tsv(input)}
 ), precise AS (
 SELECT * FROM typed WHERE regexp_full_match(COALESCE(observation_uuid,''),
 '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}')
 AND accuracy IS NOT NULL AND isfinite(accuracy) AND accuracy>=0 AND accuracy<30
 AND lat IS NOT NULL AND lon IS NOT NULL AND isfinite(lat) AND isfinite(lon)
 AND lat BETWEEN 18 AND 72 AND lon BETWEEN -180 AND 180
 AND (lon<=-66 OR lon>=172) AND NOT(lat=0 AND lon=0)
 AND quality_grade IN ('research','needs_id','casual')
 )
 SELECT 'inat_uuid:'||observation_uuid AS canonical_observation_key, p.*,
 'US' AS country_code,
 CAST(floor((6378137.0*radians(lon))/(6.096*16384)) AS INTEGER) AS shard_x,
 CAST(floor((6378137.0*ln(tan(pi()/4.0+radians(lat)/2.0)))/(6.096*16384)) AS INTEGER) AS shard_y,
 'inaturalist_aws' AS source_kind
 FROM precise p JOIN country c ON ST_Intersects(ST_Point(p.lon,p.lat),c.geom)
 ORDER BY shard_x,shard_y
 ) TO ${sql(output)} (FORMAT PARQUET,COMPRESSION ZSTD,ROW_GROUP_SIZE 65536);
${countsSql(output)}`;
}

function lookupSql({ taxa, observers, output, temp }) {
  return `${settings(temp)}
CREATE TEMP TABLE taxa AS SELECT TRY_CAST(taxon_id AS BIGINT) AS taxon_id,
 ancestry,LOWER(rank) AS rank,name,TRY_CAST(active AS BOOLEAN) AS active
 FROM ${tsv(taxa)};
CREATE TEMP TABLE lineage AS WITH paths AS (
 SELECT taxon_id AS focal_id, TRY_CAST(unnest(string_split(
 COALESCE(NULLIF(ancestry,'')||'/','')||taxon_id::VARCHAR,'/')) AS BIGINT) AS ancestor_id
 FROM taxa
 ) SELECT p.focal_id AS taxon_id,
 MAX(CASE WHEN t.rank='kingdom' THEN t.name END) AS kingdom,
 MAX(CASE WHEN t.rank='phylum' THEN t.name END) AS phylum,
 MAX(CASE WHEN t.rank='class' THEN t.name END) AS class_name,
 MAX(CASE WHEN t.rank='order' THEN t.name END) AS order_name,
 MAX(CASE WHEN t.rank='family' THEN t.name END) AS family,
 MAX(CASE WHEN t.rank='genus' THEN t.name END) AS genus,
 MAX(CASE WHEN t.rank='species' THEN t.name END) AS species
 FROM paths p LEFT JOIN taxa t ON t.taxon_id=p.ancestor_id GROUP BY p.focal_id;
COPY (SELECT t.*,l.* EXCLUDE(taxon_id) FROM taxa t LEFT JOIN lineage l USING(taxon_id)
 ORDER BY taxon_id) TO ${sql(path.join(output, "taxa.parquet.partial"))} (FORMAT PARQUET,COMPRESSION ZSTD);
COPY (SELECT TRY_CAST(observer_id AS BIGINT) AS observer_id,login,name FROM ${tsv(observers)}
 ORDER BY observer_id) TO ${sql(path.join(output, "observers.parquet.partial"))} (FORMAT PARQUET,COMPRESSION ZSTD);
SELECT 'taxa' AS kind,COUNT(*) AS records,COUNT(DISTINCT taxon_id) AS distinct_ids,
 COUNT(*) FILTER(WHERE taxon_id IS NULL) AS missing_ids FROM taxa
 UNION ALL SELECT 'observers',COUNT(*),COUNT(DISTINCT observer_id),COUNT(*) FILTER(WHERE observer_id IS NULL)
 FROM read_parquet(${sql(path.join(output, "observers.parquet.partial"))});`;
}

async function sha(file) {
  const h = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest("hex");
}

async function main() {
  const root = path.resolve(".netlify/usa-biodiversity"),
    sources = path.resolve(".netlify/inat-aws-refresh");
  const receipt = JSON.parse(fs.readFileSync(path.join(sources, "complete.json")));
  if (receipt.status !== "downloaded_verified_not_imported")
    throw new Error("AWS files have not passed download verification");
  for (const f of receipt.files) {
    const st = fs.statSync(path.join(sources, f.name));
    if (st.size !== f.file_bytes || st.mtimeMs > Date.parse(f.verified_at) + 1000)
      throw new Error("Banked input changed: " + f.name);
  }
  const output = path.join(root, "aws");
  fs.mkdirSync(output, { recursive: true });
  const all = process.argv.includes("--all");
  if (all || process.argv.includes("--lookups")) {
    const done = path.join(output, "lookups.json");
    if (!fs.existsSync(done)) {
      console.log(JSON.stringify({ stage: "lookups-started" }));
      const rows = await runDuckdb(
        EXE,
        lookupSql({
          taxa: path.join(sources, "taxa.csv.gz"),
          observers: path.join(sources, "observers.csv.gz"),
          output,
          temp: path.join(root, "lookup-temp")
        }),
        root,
        "aws-lookups"
      );
      if (rows.some((r) => r.records !== r.distinct_ids || r.missing_ids))
        throw new Error("Lookup identity check failed");
      for (const name of ["taxa", "observers"])
        fs.renameSync(
          path.join(output, name + ".parquet.partial"),
          path.join(output, name + ".parquet")
        );
      writeJson(done, {
        completed_at: new Date().toISOString(),
        source: receipt.source,
        rows,
        files: await Promise.all(
          ["taxa", "observers"].map(async (name) => ({
            name,
            sha256: await sha(path.join(output, name + ".parquet"))
          }))
        )
      });
      console.log(JSON.stringify({ stage: "lookups-verified", rows }));
    }
  }
  if (all || process.argv.includes("--aws") || process.argv.includes("--verify-only")) {
    const done = path.join(output, "core.json");
    if (fs.existsSync(done)) {
      console.log(fs.readFileSync(done, "utf8"));
      return;
    }
    const verifyOnly = process.argv.includes("--verify-only");
    const disk = fs.statfsSync(root);
    if (!verifyOnly && disk.bavail * disk.bsize < 20e9)
      throw new Error("US import needs 20 GB free for bounded sorting and outputs");
    const boundary = JSON.parse(fs.readFileSync(path.join(root, "us-boundary.geojson")));
    const geometry = boundary.features[0].geometry;
    const partial = path.join(output, "observations.parquet.partial"),
      file = path.join(output, "observations.parquet");
    const candidate = verifyOnly && !fs.existsSync(partial) ? file : partial;
    if (verifyOnly && (!fs.existsSync(candidate) || !fs.statSync(candidate).size))
      throw Error("No completed Parquet output to recover; resume --aws instead");
    console.log(
      JSON.stringify({ stage: "aws-us-import-started", started_at: new Date().toISOString() })
    );
    const rows = await runDuckdb(
      EXE,
      verifyOnly
        ? settings(path.join(root, "verify-temp"), null) + countsSql(candidate)
        : awsSql({
            input: path.join(sources, "observations.csv.gz"),
            output: partial,
            geometry,
            extensions: path.join(root, "extensions"),
            temp: path.join(root, "aws-temp")
          }),
      root,
      "aws-us-core"
    );
    if (
      rows.some(
        (r) => r.records !== r.distinct_ids || r.minimum_accuracy < 0 || r.maximum_accuracy >= 30
      )
    )
      throw new Error("US import identity or accuracy check failed");
    const unique = await runDuckdb(
      EXE,
      `SET threads=2;SET memory_limit='2GB';SET max_temp_directory_size='6GB'; SET temp_directory=${sql(path.join(root, "verify-temp"))};
     SELECT COUNT(*) AS records,COUNT(DISTINCT observation_uuid::UUID) AS distinct_ids FROM read_parquet(${sql(candidate)});`,
      root,
      "aws-us-unique"
    );
    if (unique[0].records !== unique[0].distinct_ids)
      throw new Error("Cross-grade duplicate observation UUID");
    if (candidate !== file) fs.renameSync(candidate, file);
    const report = {
      schema_version: "gridwild.inat-aws-us-core.v1",
      completed_at: new Date().toISOString(),
      source: receipt.source,
      country_place_id: 1,
      boundary_sha256: await sha(path.join(root, "us-boundary.geojson")),
      rows,
      verification: unique[0],
      file_bytes: fs.statSync(file).size,
      sha256: await sha(file),
      time_of_day_available: false,
      unknown_taxa_retained: true,
      unknown_dates_retained: true,
      accuracy: "known finite nonnegative strictly less than 30 m",
      photo_presence:
        "Source is the iNaturalist licensed-photo metadata collection; no images are downloaded.",
      privacy:
        "Source supplies public coordinates and positional accuracy but no explicit geoprivacy flags; public-precision audit required before promotion.",
      live_heat_changed: false
    };
    writeJson(done, report);
    console.log(
      JSON.stringify({
        stage: "aws-us-core-verified",
        ...report.verification,
        file_bytes: report.file_bytes
      })
    );
  }
  if (
    !all &&
    !process.argv.includes("--lookups") &&
    !process.argv.includes("--aws") &&
    !process.argv.includes("--verify-only")
  )
    throw new Error("Specify --lookups, --aws, --verify-only or --all");
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { awsSql, lookupSql, countsSql };
