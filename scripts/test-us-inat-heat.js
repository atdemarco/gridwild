const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { heatSql } = require("./build-us-inat-heat"),
  { runDuckdb } = require("./refresh-gbif-us");
test("geographic heat retains unknown dates/taxa and conserves counts at every scale", async () => {
  const root = path.resolve(".netlify/us-heat-tests", crypto.randomUUID());
  fs.mkdirSync(root, { recursive: true });
  const q = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'",
    exe = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    input = path.join(root, "source.parquet"),
    policy = path.join(root, "policy.csv"),
    shard = { shard_x: -86, shard_y: 47 };
  fs.copyFileSync(
    "C:/Users/ad1470/Desktop/gridwild/world/gold/dc_va_hybrid_served_v002/served_taxonomy_policy.csv",
    policy
  );
  await runDuckdb(
    exe,
    `COPY(SELECT 'US' AS country_code,'Maryland' AS state_province,
 38.9 AS lat,-77.0 AS lon,'Animalia' AS kingdom,'Aves' AS class_name,'Passeriformes' AS order_name,'Corvidae' AS family,
 -86 AS shard_x,47 AS shard_y,* FROM(VALUES
 ('Corvus','Corvus brachyrhynchos','inat:1','species',DATE '2026-01-01',1,'known','Known'),
 (NULL,NULL,NULL,NULL,NULL,NULL,'unknown_user','Unknown'),
 (NULL,'Corvidae','inat:2','family',DATE '2026-02-01',2,'known','Known'))
 t(genus,scientific_name,taxon_id,taxon_rank,event_date,event_month,inaturalist_login,recorded_by))
 TO ${q(input)}(FORMAT PARQUET);SELECT 1;`,
    root,
    "fixture"
  );
  const rows = await runDuckdb(
    exe,
    heatSql({ input, policy, dir: root, shard, ordinal: 1 }),
    root,
    "heat"
  );
  assert.equal(rows[0].records, 3);
  assert.equal(rows[0].fine_cells, 1);
  assert.equal(rows[0].invalid_months, 0);
  for (const bin of [4, 8, 16, 32, 64, 128]) assert.equal(rows[0][`count_${bin}`], 3);
  const check = await runDuckdb(
    exe,
    `SELECT c.count,c.unknown_date_count,c.n_observers,
 c.ix,c.iy,c.n_active_squares,(SELECT SUM(count)::BIGINT FROM read_parquet(${q(path.join(root, "coarse_128_top_taxa.parquet"))})) AS taxa,
 (SELECT MAX(observer_id) FROM read_parquet(${q(path.join(root, "observer_dictionary.parquet"))})) AS observer_id
 FROM read_parquet(${q(path.join(root, "coarse_128.parquet"))}) c;`,
    root,
    "check"
  );
  assert.equal(check[0].count, 3);
  assert.equal(check[0].unknown_date_count, 1);
  assert.equal(check[0].n_observers, 1);
  assert.equal(check[0].n_active_squares, 1);
  assert.equal(check[0].taxa, 3);
  assert.equal(check[0].observer_id, 2000001);
  assert.ok(check[0].ix % 128 === 0);
  assert.ok(check[0].iy % 128 === 0);
});
