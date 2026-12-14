const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { mergeSql } = require("./build-us-inat-canonical"),
  { runDuckdb } = require("./refresh-gbif-us");
test("canonical merge counts one observation, keeps unknowns, preserves local date and withholds unmapped GBIF", async () => {
  const root = path.resolve(".netlify/us-canonical-tests", crypto.randomUUID());
  fs.mkdirSync(root, { recursive: true });
  const q = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'",
    f = (n) => path.join(root, n + ".parquet");
  const ids = [1, 2, 3, 4].map(
    (n) => ["a", "b", "e", "f"][n - 1] + "0000000-0000-0000-0000-" + String(n).padStart(12, "0")
  );
  await runDuckdb(
    "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    `
 COPY(SELECT * FROM(VALUES
 ('${ids[0]}',7,38.9,-77.0,29,10,'research',DATE '2026-10-01','2026-10-01'),
 ('${ids[1]}',7,39.0,-77.0,5,NULL,'needs_id',NULL,NULL),
 ('${ids[2]}',7,39.1,-77.0,5,10,'casual',DATE '2026-10-02','2026-10-02'))
 t(observation_uuid,observer_id,lat,lon,accuracy,taxon_id,quality_grade,event_date,observed_on_raw)) TO ${q(f("aws"))}(FORMAT PARQUET);
 CREATE TABLE g AS SELECT * FROM read_parquet(${q(path.resolve(".netlify/gbif-us-refresh/parquet/batch-0000.parquet"))}) LIMIT 0;
 INSERT INTO g(source_observation_id,lat,lon,coordinate_uncertainty_m,taxon_id,observed_on_string,event_time,user_login,user_name,state_province,scientific_name,taxon_rank,kingdom,"class",family,genus) VALUES
 ('101',40.91,-77.0,5,'10','2026-11-01T23:30:00-05:00','23:30:00-05:00','user','Observer','Pennsylvania','Corvus brachyrhynchos','species','Animalia','Aves','Corvidae','Corvus'),
 ('102',39.0,-76.9,5,'9999','2026-11-02','18:05:00-05:00','user','Observer','Maryland','Corvidae','family','Animalia','Aves','Corvidae',NULL),
 ('104',39.0,-76.8,5,'10','2026-11-02',NULL,'user','Observer','Maryland','Corvus','genus','Animalia','Aves','Corvidae','Corvus');
 COPY g TO ${q(f("gbif"))}(FORMAT PARQUET);
 COPY(SELECT * FROM(VALUES(101,'${ids[0]}'),(102,'${ids[3]}'))t(observation_id,observation_uuid)) TO ${q(f("crosswalk"))}(FORMAT PARQUET);
 COPY(SELECT 10 AS taxon_id,'species' AS rank,'Corvus brachyrhynchos' AS name,'Animalia' AS kingdom,'Chordata' AS phylum,'Aves' AS class_name,'Passeriformes' AS order_name,'Corvidae' AS family,'Corvus' AS genus,'Corvus brachyrhynchos' AS species) TO ${q(f("taxa"))}(FORMAT PARQUET);
 COPY(SELECT 7 AS observer_id,'user' AS login,'Observer' AS name) TO ${q(f("observers"))}(FORMAT PARQUET);SELECT 1;`,
    root,
    "fixture"
  );
  const result = await runDuckdb(
    "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    mergeSql({
      aws: f("aws"),
      gbif: f("gbif"),
      crosswalk: f("crosswalk"),
      taxa: f("taxa"),
      observers: f("observers"),
      output: f("canonical"),
      temp: path.join(root, "temp")
    }),
    root,
    "merge"
  );
  assert.equal(result[0].records, 4);
  assert.equal(result[0].overlap, 1);
  assert.equal(result[0].gbif_additional, 1);
  assert.equal(result[0].unknown_taxon, 1);
  assert.equal(result[0].unknown_date, 1);
  assert.equal(result[0].known_observation_time, 2);
  const rows = await runDuckdb(
    "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    `SELECT source_observation_id,event_date::VARCHAR AS date,lat,source_seen_aws::INTEGER AS source_seen_aws,source_seen_gbif::INTEGER AS source_seen_gbif FROM read_parquet(${q(f("canonical"))}) WHERE source_observation_id=101;`,
    root,
    "check"
  );
  assert.equal(rows[0].date, "2026-11-01");
  assert.equal(rows[0].lat, 40.91);
  assert.equal(rows[0].source_seen_aws, 1);
  assert.equal(rows[0].source_seen_gbif, 1);
  const time = await runDuckdb(
    "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    `SELECT epoch(time_observed_at) AS seconds FROM read_parquet(${q(f("canonical"))}) WHERE source_observation_id=102;`,
    root,
    "check-time"
  );
  assert.equal(time[0].seconds, Date.UTC(2026, 10, 2, 23, 5) / 1000);
  for (let index = 0; index < 2; index++)
    await runDuckdb(
      "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
      mergeSql({
        aws: f("aws"),
        gbif: f("gbif"),
        crosswalk: f("crosswalk"),
        taxa: f("taxa"),
        observers: f("observers"),
        output: f(`part-${index}`),
        temp: path.join(root, "temp"),
        partition: { index, count: 2 }
      }),
      root,
      `partition-${index}`
    );
  const partitioned = await runDuckdb(
    "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    `WITH difference AS ((SELECT * FROM read_parquet(${q(f("canonical"))}) EXCEPT ALL SELECT * FROM read_parquet(${q(f("part-*"))}))
     UNION ALL (SELECT * FROM read_parquet(${q(f("part-*"))}) EXCEPT ALL SELECT * FROM read_parquet(${q(f("canonical"))})))
     SELECT COUNT(*) AS differences FROM difference;`,
    root,
    "compare-partitions"
  );
  assert.equal(partitioned[0].differences, 0);
});
