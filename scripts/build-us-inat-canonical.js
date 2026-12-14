// Merge only identities linked by unambiguous metadata. Unmapped GBIF rows are
// retained in their source bank, rather than added as possible duplicate counts.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { runDuckdb, writeJson } = require("./refresh-gbif-us");
const EXE = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const q = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'";

function mergeSql({ aws, gbif, crosswalk, taxa, observers, output, temp, partition }) {
  if (
    partition &&
    (!Number.isInteger(partition.index) ||
      !Number.isInteger(partition.count) ||
      partition.index < 0 ||
      partition.index >= partition.count)
  )
    throw Error("Invalid identity partition");
  const part = (alias) =>
    partition
      ? ` WHERE (strpos('0123456789abcdef',left(${alias}.observation_uuid,1))-1)%${partition.count}=${partition.index}`
      : "";
  return `SET threads=2; SET memory_limit='3GB'; SET preserve_insertion_order=false;
SET temp_directory=${q(temp)};SET max_temp_directory_size='4GB';
CREATE TEMP VIEW a AS SELECT * FROM read_parquet(${q(aws)}) a${part("a")};
CREATE TEMP VIEW g AS SELECT s.*,x.observation_uuid,
 TRY_CAST(s.source_observation_id AS BIGINT) AS numeric_id
 FROM read_parquet(${q(gbif)}) s JOIN read_parquet(${q(crosswalk)}) x
 ON TRY_CAST(s.source_observation_id AS BIGINT)=x.observation_id${part("x")};
CREATE TEMP TABLE observer_login AS SELECT LOWER(login) AS login,any_value(observer_id) AS observer_id
 FROM read_parquet(${q(observers)}) WHERE login IS NOT NULL GROUP BY LOWER(login) HAVING COUNT(*)=1;
COPY (
WITH chosen AS (
 SELECT COALESCE(a.observation_uuid,g.observation_uuid) AS observation_uuid,
 g.numeric_id AS source_observation_id,a.observation_uuid IS NOT NULL AS source_seen_aws,
 g.numeric_id IS NOT NULL AS source_seen_gbif,
 CASE WHEN g.numeric_id IS NOT NULL THEN g.lat ELSE a.lat END AS lat,
 CASE WHEN g.numeric_id IS NOT NULL THEN g.lon ELSE a.lon END AS lon,
 CASE WHEN g.numeric_id IS NOT NULL THEN g.coordinate_uncertainty_m ELSE a.accuracy END AS positional_accuracy,
 CASE WHEN g.numeric_id IS NOT NULL THEN TRY_CAST(g.taxon_id AS BIGINT) ELSE a.taxon_id END AS native_taxon_id,
 CASE WHEN g.numeric_id IS NOT NULL THEN TRY_CAST(g.observed_on_string AS DATE) ELSE a.event_date END AS event_date,
 CASE WHEN g.numeric_id IS NOT NULL THEN g.observed_on_string ELSE a.observed_on_raw END AS original_observation_datetime,
 CASE WHEN NULLIF(g.event_time,'') IS NOT NULL AND regexp_matches(g.observed_on_string,'[T ][0-9]{2}:[0-9]{2}')
       AND regexp_matches(g.observed_on_string,'(Z|[+-][0-9]{2}:?[0-9]{2})$')
      THEN TRY_CAST(g.observed_on_string AS TIMESTAMPTZ)
      WHEN regexp_full_match(g.observed_on_string,'[0-9]{4}-[0-9]{2}-[0-9]{2}')
       AND regexp_full_match(g.event_time,'[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)?(Z|[+-][0-9]{2}:?[0-9]{2})')
      THEN TRY_CAST(g.observed_on_string||'T'||g.event_time AS TIMESTAMPTZ)
      ELSE NULL END AS time_observed_at,
 g.event_time AS observed_local_time,
 CASE WHEN g.numeric_id IS NOT NULL THEN 'research' ELSE a.quality_grade END AS quality_grade,
 a.observer_id AS aws_observer_id,g.user_login AS gbif_login,g.user_name AS gbif_observer_name,
 g.state_province,g.license,g.updated_at,
 g.scientific_name AS gbif_scientific_name,g.taxon_rank AS gbif_rank,
 g.kingdom AS gbif_kingdom,g.phylum AS gbif_phylum,g.class AS gbif_class,
 g."order" AS gbif_order,g.family AS gbif_family,g.genus AS gbif_genus
 FROM a FULL OUTER JOIN g USING(observation_uuid)
), enriched AS (
 SELECT 'inat_uuid:'||c.observation_uuid AS canonical_observation_key,
 c.observation_uuid AS source_observation_uuid,c.source_observation_id,
 c.source_seen_aws,c.source_seen_gbif,c.lat,c.lon,c.positional_accuracy,
 c.native_taxon_id AS inat_taxon_id,'inat:'||c.native_taxon_id::VARCHAR AS taxon_id,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_rank,t.rank) ELSE t.rank END AS taxon_rank,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_scientific_name,t.name) ELSE t.name END AS scientific_name,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_kingdom,t.kingdom) ELSE t.kingdom END AS kingdom,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_phylum,t.phylum) ELSE t.phylum END AS phylum,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_class,t.class_name) ELSE t.class_name END AS class_name,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_order,t.order_name) ELSE t.order_name END AS order_name,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_family,t.family) ELSE t.family END AS family,
 CASE WHEN c.source_seen_gbif THEN COALESCE(c.gbif_genus,t.genus) ELSE t.genus END AS genus,t.species,
 c.event_date,EXTRACT(month FROM c.event_date)::INTEGER AS event_month,
 c.original_observation_datetime,c.time_observed_at,c.observed_local_time,c.quality_grade,
 COALESCE(ol.observer_id,c.aws_observer_id) AS source_observer_id,
 COALESCE(NULLIF(c.gbif_login,''),o.login,'unknown_user') AS inaturalist_login,
 COALESCE(NULLIF(c.gbif_observer_name,''),o.name,o.login,'Unknown observer') AS recorded_by,
 'US' AS country_code,COALESCE(c.state_province,'[US]') AS state_province,c.license,c.updated_at,
 CASE WHEN c.source_seen_gbif THEN false ELSE NULL END AS captive_cultivated,
 CAST(floor((6378137.0*radians(c.lon))/(6.096*16384)) AS INTEGER) AS shard_x,
 CAST(floor((6378137.0*ln(tan(pi()/4.0+radians(c.lat)/2.0)))/(6.096*16384)) AS INTEGER) AS shard_y
 FROM chosen c LEFT JOIN read_parquet(${q(taxa)}) t ON t.taxon_id=c.native_taxon_id
 LEFT JOIN observer_login ol ON ol.login=LOWER(c.gbif_login)
 LEFT JOIN read_parquet(${q(observers)}) o ON o.observer_id=COALESCE(ol.observer_id,c.aws_observer_id)
)
SELECT * FROM enriched ORDER BY shard_x,shard_y
) TO ${q(output)} (FORMAT PARQUET,COMPRESSION ZSTD,ROW_GROUP_SIZE 65536);
SELECT COUNT(*) AS records,COUNT(DISTINCT source_observation_uuid) AS distinct_uuids,
 COUNT(*) FILTER(WHERE source_seen_aws) AS aws_records,
 COUNT(*) FILTER(WHERE source_seen_gbif) AS gbif_records,
 COUNT(*) FILTER(WHERE source_seen_aws AND source_seen_gbif) AS overlap,
 COUNT(*) FILTER(WHERE source_seen_gbif AND NOT source_seen_aws) AS gbif_additional,
 COUNT(*) FILTER(WHERE inat_taxon_id IS NULL) AS unknown_taxon,
 COUNT(*) FILTER(WHERE genus IS NULL) AS no_genus,
 COUNT(*) FILTER(WHERE event_date IS NULL) AS unknown_date,
 COUNT(*) FILTER(WHERE time_observed_at IS NOT NULL) AS known_observation_time,
 COUNT(*) FILTER(WHERE positional_accuracy IS NULL OR NOT isfinite(positional_accuracy) OR positional_accuracy<0 OR positional_accuracy>=30) AS invalid_accuracy,
 COUNT(DISTINCT source_observer_id) AS distinct_observers
 FROM read_parquet(${q(output)});`;
}

async function main() {
  const root = path.resolve(".netlify/usa-biodiversity"),
    out = path.join(root, "canonical");
  fs.mkdirSync(out, { recursive: true });
  const policy = JSON.parse(fs.readFileSync("config/us-biodiversity-interim.json"));
  const core = JSON.parse(fs.readFileSync(path.join(root, "aws/core.json"))),
    gbif = JSON.parse(fs.readFileSync(".netlify/gbif-us-refresh/build.json")),
    cross = JSON.parse(fs.readFileSync(path.join(root, "photo-crosswalk.json")));
  if (!core.completed_at || !gbif.completed_at || !cross.completed_at)
    throw Error("Source imports/crosswalk are incomplete");
  const cr = cross.rows[0];
  if (cr.mapped_ids !== cr.distinct_ids || cr.mapped_ids !== cr.distinct_uuids)
    throw Error("Invalid crosswalk");
  const reportFile = path.join(out, "manifest.json");
  if (fs.existsSync(reportFile)) {
    console.log(fs.readFileSync(reportFile, "utf8"));
    return;
  }
  const sources = {
    aws: core.sha256,
    gbif: gbif.source_compressed_sha256,
    crosswalk: cross.completed_at
  };
  const sourceFingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify({ partitioning: "uuid-leading-hex-mod16.v1", sources }))
    .digest("hex");
  const parts = [];
  // UUID prefix partitions are disjoint even when a newer GBIF location moves an
  // observation between geographic shards. Reconcile identity before geography.
  for (let index = 0; index < 16; index++) {
    const name = `observations-${String(index).padStart(2, "0")}.parquet`,
      file = path.join(out, name),
      partial = file + ".partial",
      checkpoint = path.join(out, `partition-${index}.json`);
    if (fs.existsSync(checkpoint)) {
      const p = JSON.parse(fs.readFileSync(checkpoint));
      if (
        p.source_fingerprint !== sourceFingerprint ||
        !fs.existsSync(file) ||
        fs.statSync(file).size !== p.bytes
      )
        throw Error("Invalid canonical partition checkpoint: " + index);
      parts.push(p);
      continue;
    }
    const st = fs.statfsSync(root);
    if (st.bavail * st.bsize < 7e9)
      throw Error("Canonical merge paused: keep 7 GB free for bounded scratch");
    console.log(
      JSON.stringify({
        stage: "canonical-partition-started",
        index,
        count: 16,
        at: new Date().toISOString()
      })
    );
    const rows = await runDuckdb(
      EXE,
      mergeSql({
        aws: path.join(root, "aws/observations.parquet"),
        gbif: path.resolve(".netlify/gbif-us-refresh/parquet/*.parquet"),
        crosswalk: path.join(root, "observation-crosswalk.parquet"),
        taxa: path.join(root, "aws/taxa.parquet"),
        observers: path.join(root, "aws/observers.parquet"),
        output: partial,
        temp: path.join(root, "merge-temp"),
        partition: { index, count: 16 }
      }),
      root,
      "canonical-merge"
    );
    const v = rows[0];
    if (
      v.records !== v.distinct_uuids ||
      v.invalid_accuracy ||
      v.aws_records + v.gbif_additional !== v.records
    )
      throw Error("Canonical partition reconciliation failed: " + index);
    fs.renameSync(partial, file);
    const h = crypto.createHash("sha256");
    for await (const c of fs.createReadStream(file)) h.update(c);
    const p = {
      index,
      file: name,
      bytes: fs.statSync(file).size,
      sha256: h.digest("hex"),
      source_fingerprint: sourceFingerprint,
      verification: v
    };
    writeJson(checkpoint, p);
    parts.push(p);
    console.log(
      JSON.stringify({ stage: "canonical-partition-verified", index, records: v.records })
    );
  }
  const r = {};
  // distinct_observers is recomputed below; observers can appear in many parts.
  for (const p of parts)
    for (const [k, v] of Object.entries(p.verification))
      if (k !== "distinct_observers") r[k] = (r[k] || 0) + v;
  if (
    r.records !== r.distinct_uuids ||
    r.invalid_accuracy ||
    r.aws_records + r.gbif_additional !== r.records
  )
    throw Error("Canonical reconciliation checks failed");
  if (r.aws_records !== core.verification.records)
    throw Error("AWS observations lost during reconciliation");
  if (r.gbif_records !== cr.mapped_ids)
    throw Error("Mapped GBIF observations lost during reconciliation");
  const files = parts.map(({ file, bytes, sha256 }) => ({ file, bytes, sha256 }));
  const file = path.join(out, "observations-*.parquet");
  r.distinct_observers = (
    await runDuckdb(
      EXE,
      `SET memory_limit='1GB';SELECT COUNT(DISTINCT source_observer_id) AS n FROM read_parquet(${q(file)});`,
      root,
      "canonical-observers"
    )
  )[0].n;
  const shards = await runDuckdb(
    EXE,
    `SELECT shard_x,shard_y,COUNT(*) AS records,MIN(lat) AS south,MAX(lat) AS north,MIN(lon) AS west,MAX(lon) AS east FROM read_parquet(${q(file)}) GROUP BY shard_x,shard_y ORDER BY shard_x,shard_y;`,
    root,
    "canonical-geography"
  );
  const report = {
    schema_version: "gridwild.us-canonical-observations.v1",
    build_id: policy.build_id,
    completed_at: new Date().toISOString(),
    policy,
    verification: r,
    files,
    file_bytes: files.reduce((n, f) => n + f.bytes, 0),
    checksum_kind: "sha256 of ordered file descriptors",
    partitioning: "uuid-leading-hex-mod16.v1",
    sha256: crypto.createHash("sha256").update(JSON.stringify(files)).digest("hex"),
    geographic_shards: shards,
    sources: { aws: core.completed_at, gbif: gbif.completed_at, crosswalk: cross.completed_at },
    withheld_unmapped_gbif: gbif.verification.records - r.gbif_records,
    gbif_photo_selection: {
      source_eligible_records: gbif.verification.records,
      photo_associated_records: JSON.parse(
        fs.readFileSync(path.join(root, "gbif-photo-index.json"))
      ).rows[0].observations_with_photo,
      identity_mapped_photo_records: cr.mapped_ids,
      note: "The withheld total includes observations without photo evidence and photo-associated observations with no unambiguous UUID mapping. Source records remain banked."
    },
    live_heat_changed: false
  };
  writeJson(reportFile, report);
  console.log(
    JSON.stringify({ stage: "canonical-merge-verified", ...r, geographic_shards: shards.length })
  );
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { mergeSql };
