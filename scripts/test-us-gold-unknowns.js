const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { buildSql, writeCsv, packageServedGold } = require("./build-gold-served-taxonomy"),
  { runDuckdb } = require("./refresh-gbif-us");
test("national Gold opt-in retains undated and high-rank observations without assigning fake dates", async () => {
  const root = path.resolve(".netlify/us-gold-tests", crypto.randomUUID()),
    stage = path.join(root, "stage"),
    out = path.join(root, "assets");
  fs.mkdirSync(stage, { recursive: true });
  fs.mkdirSync(out);
  const q = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'",
    source = path.join(root, "source.parquet"),
    policy = path.join(stage, "served_taxonomy_policy.csv");
  const columns = [
    "policy_id",
    "playable_taxon_key",
    "playable_group_key",
    "playable_group_name",
    "policy_action",
    "original_policy_action",
    "match_rank",
    "match_name",
    "taxon_rank",
    "taxon_key",
    "taxon_display_name",
    "served_rank",
    "served_taxon_key",
    "served_display_name",
    "playability_score",
    "reason_codes",
    "kingdom",
    "phylum",
    "class_name",
    "order_name",
    "family_name",
    "genus_name"
  ];
  const row = Object.fromEntries(columns.map((k) => [k, ""]));
  Object.assign(row, { policy_id: "none", match_rank: "genus", match_name: "never_match" });
  writeCsv(policy, [row], columns);
  const exe = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
  await runDuckdb(
    exe,
    `COPY(SELECT 'US' AS country_code,'Maryland' AS state_province,38.9 AS lat,-77.0 AS lon,'Animalia' AS kingdom,'Aves' AS class_name,'Passeriformes' AS order_name,'Corvidae' AS family,
 * FROM(VALUES('Corvus','Corvus brachyrhynchos','inat:10','species',DATE '2026-01-01',1,'user','Observer'),
 (NULL,NULL,NULL,NULL,NULL,NULL,'user','Observer'),(NULL,'Corvidae','inat:11','family',DATE '2026-02-01',2,'user','Observer'))
 t(genus,scientific_name,taxon_id,taxon_rank,event_date,event_month,inaturalist_login,recorded_by)) TO ${q(source)}(FORMAT PARQUET);SELECT 1;`,
    root,
    "fixture"
  );
  const base = {
    readExpr: `read_parquet(${q(source)})`,
    policyCsv: policy,
    stageDir: stage,
    args: { threads: "1", "memory-limit": "1GB" },
    country: "US",
    states: [],
    gridSizeM: 6.096,
    superchunkSize: 1024,
    layer: "beginner"
  };
  const legacy = await runDuckdb(
    exe,
    buildSql(base) + "SELECT COUNT(*) AS records FROM gw_gold_obs_served;",
    root,
    "legacy"
  );
  assert.equal(legacy[0].records, 1);
  const full = await runDuckdb(
    exe,
    buildSql({
      ...base,
      args: {
        ...base.args,
        "include-undated": true,
        "include-unidentified": true,
        "observer-id-offset": "2000000"
      }
    }) +
      "SELECT COUNT(*) AS records,COUNT(*) FILTER(WHERE event_date IS NULL) AS undated FROM gw_gold_obs_served;",
    root,
    "full"
  );
  assert.equal(full[0].records, 3);
  assert.equal(full[0].undated, 1);
  const taxonomyPath = path.join(root, "taxonomy.json");
  fs.writeFileSync(taxonomyPath, "{}");
  await packageServedGold({
    stageDir: stage,
    outDir: out,
    region: "fixture",
    label: "Fixture",
    version: "v1",
    buildId: "fixture",
    generatedAt: new Date().toISOString(),
    gridSizeM: 6.096,
    superchunkSize: 1024,
    layer: "beginner",
    scoredTaxonomy: {},
    scoredTaxonomyPath: taxonomyPath,
    policyCsv: policy,
    occurrenceInput: source
  });
  const manifest = JSON.parse(fs.readFileSync(path.join(out, "manifest.json")));
  assert.equal(manifest.n_observations, 3);
  const check = JSON.parse(fs.readFileSync(path.join(out, "validation_report.json")));
  assert.equal(check.checks.month_counts_sum_to_taxon_counts_violations, 0);
  const chunk = JSON.parse(fs.readFileSync(path.join(out, manifest.superchunks[0].file)));
  const taxa = Object.values(chunk.squares).flatMap((s) => s.genera);
  assert.equal(
    taxa.reduce((n, r) => n + (r.unknown_date_count || 0), 0),
    1
  );
  const observers = JSON.parse(fs.readFileSync(path.join(out, "observer_dictionary.json")));
  assert.equal(observers[2000001].login, "user");
});
