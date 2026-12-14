// Small public-API audit, not a nationwide API scrape. Fetch observation metadata
// only; photo URLs returned by the API are never opened or saved.
const fs = require("node:fs"),
  path = require("node:path");
const { runDuckdb, writeJson } = require("./refresh-gbif-us");
const EXE = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const q = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'";
async function json(url) {
  const r = await fetch(url, { signal: globalThis.AbortSignal.timeout(60000) });
  if (!r.ok) throw Error(`Public API returned ${r.status}`);
  return r.json();
}
function distance(a, b) {
  const rad = (x) => (x * Math.PI) / 180,
    dlat = rad(b[0] - a[0]),
    dlon = rad(b[1] - a[1]);
  return (
    6371000 *
    2 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(dlat / 2) ** 2 +
            Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dlon / 2) ** 2
        )
      )
    )
  );
}
async function main() {
  const precisionOnly = process.argv.includes("--precision-only");
  const root = path.resolve(".netlify/usa-biodiversity"),
    out = path.join(
      root,
      precisionOnly ? "aws-public-precision-audit.json" : "public-api-audit.json"
    ),
    core = JSON.parse(fs.readFileSync(path.join(root, "aws/core.json"))),
    cross = precisionOnly
      ? null
      : JSON.parse(fs.readFileSync(path.join(root, "photo-crosswalk.json")));
  if (fs.existsSync(out)) {
    console.log(fs.readFileSync(out, "utf8"));
    return;
  }
  let identity = [];
  if (!precisionOnly) {
    const ids = await runDuckdb(
      EXE,
      `SELECT observation_id,observation_uuid FROM read_parquet(${q(path.join(root, "observation-crosswalk.parquet"))}) ORDER BY hash(observation_id) LIMIT 12;`,
      root,
      "audit-crosswalk-sample"
    );
    if (ids.length !== 12) throw Error("Too few mapped observations to audit");
    const answer = await json(
      `https://api.inaturalist.org/v1/observations/${ids.map((x) => x.observation_id).join(",")}?per_page=30`
    );
    const found = new Map(answer.results.map((o) => [o.id, o]));
    identity = ids.map((s) => ({
      id: s.observation_id,
      uuid: s.observation_uuid,
      status: !found.has(s.observation_id)
        ? "unavailable"
        : found.get(s.observation_id).uuid === s.observation_uuid
          ? "matches"
          : "MISMATCH"
    }));
    if (identity.some((x) => x.status === "MISMATCH"))
      throw Error("Crosswalk does not match public API identity");
  }
  let privacy = [];
  const cachedFile = path.join(root, "aws-public-precision-audit.json");
  const cached = fs.existsSync(cachedFile) ? JSON.parse(fs.readFileSync(cachedFile)) : null;
  if (cached?.source_core_sha256 === core.sha256) privacy = cached.public_precision_sample;
  else {
    const samples = await runDuckdb(
      EXE,
      `SET threads=2;SET memory_limit='1GB';SET temp_directory=${q(path.join(root, "audit-temp"))};SET max_temp_directory_size='2GB';
 WITH base AS NOT MATERIALIZED(SELECT observation_uuid,lat,lon,accuracy,quality_grade,taxon_id,event_date FROM read_parquet(${q(path.join(root, "aws/observations.parquet"))})),
 selected AS ((SELECT *,'research' AS sample_group FROM base WHERE quality_grade='research' ORDER BY hash(observation_uuid) LIMIT 3)
 UNION ALL (SELECT *,'needs_id' FROM base WHERE quality_grade='needs_id' ORDER BY hash(observation_uuid) LIMIT 3)
 UNION ALL (SELECT *,'casual' FROM base WHERE quality_grade='casual' ORDER BY hash(observation_uuid) LIMIT 3)
 UNION ALL (SELECT *,'hawaii' FROM base WHERE lat<24 AND lon<-150 ORDER BY hash(observation_uuid) LIMIT 1)
 UNION ALL (SELECT *,'alaska' FROM base WHERE lat>55 ORDER BY hash(observation_uuid) LIMIT 1)
 UNION ALL (SELECT *,'unknown_taxon' FROM base WHERE taxon_id IS NULL ORDER BY hash(observation_uuid) LIMIT 1)
 UNION ALL (SELECT *,'unknown_date' FROM base WHERE event_date IS NULL ORDER BY hash(observation_uuid) LIMIT 1)) SELECT * FROM selected;`,
      root,
      "audit-public-sample"
    );
    for (const s of samples) {
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const result = await json(
        `https://api.inaturalist.org/v1/observations?uuid=${encodeURIComponent(s.observation_uuid)}&quality_grade=any&identifications=any&per_page=2`
      );
      if (result.results.some((o) => o.uuid !== s.observation_uuid))
        throw Error("API UUID filter was ignored");
      const o = result.results[0];
      if (!o) {
        privacy.push({ uuid: s.observation_uuid, group: s.sample_group, status: "unavailable" });
        continue;
      }
      const a = o.public_positional_accuracy ?? o.positional_accuracy,
        open =
          !o.obscured &&
          (!o.geoprivacy || o.geoprivacy === "open") &&
          (!o.taxon_geoprivacy || o.taxon_geoprivacy === "open"),
        precise = Number.isFinite(a) && a >= 0 && a < 30,
        point = typeof o.location === "string" ? o.location.split(",").map(Number) : null;
      privacy.push({
        uuid: s.observation_uuid,
        id: o.id,
        group: s.sample_group,
        status: open && precise ? "currently_public_precise" : "review_snapshot_change",
        public_accuracy_m: a,
        obscured: !!o.obscured,
        geoprivacy: o.geoprivacy,
        taxon_geoprivacy: o.taxon_geoprivacy,
        public_coordinate_difference_m:
          point && point.length === 2 && point.every(Number.isFinite)
            ? Math.round(distance([s.lat, s.lon], point))
            : null,
        has_photos: Array.isArray(o.photos) && o.photos.length > 0,
        updated_at: o.updated_at
      });
    }
  }
  const report = {
    schema_version: "gridwild.us-candidate-public-audit.v1",
    checked_at: new Date().toISOString(),
    source_core_sha256: core.sha256,
    source_crosswalk_completed_at: cross?.completed_at ?? null,
    audit_scope: precisionOnly ? ["public_precision"] : ["identity", "public_precision"],
    identity_sample: identity,
    public_precision_sample: privacy,
    limitations:
      "Small sample against current public metadata, not exhaustive validation of the older snapshot. Review privacy/deletion changes before live publication.",
    image_downloads: false,
    live_heat_changed: false
  };
  writeJson(out, report);
  console.log(
    JSON.stringify({
      stage: "public-api-audit-complete",
      identity_matches: identity.filter((x) => x.status === "matches").length,
      public_precise: privacy.filter((x) => x.status === "currently_public_precise").length,
      sample_size: privacy.length,
      review: privacy.filter((x) => x.status !== "currently_public_precise").length
    })
  );
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { distance };
