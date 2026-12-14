const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  zlib = require("node:zlib");
const { awsSql } = require("./build-us-inat-core"),
  { runDuckdb } = require("./refresh-gbif-us");
test("national importer clips actual US geometry, handles the dateline, and keeps unknown taxa and dates", async () => {
  const root = path.resolve(".netlify/us-inat-core-tests", crypto.randomUUID());
  fs.mkdirSync(root, { recursive: true });
  const shared = path.resolve(".netlify/usa-biodiversity");
  const input = path.join(root, "observations.csv.gz"),
    output = path.join(root, "out.parquet");
  const examples = [
    [38.9, -77.03, "29.999", "123", "2026-11-01", "research"],
    [21.3, -157.85, "0", "", "", "needs_id"],
    [61.22, -149.9, "5", "", "2026-11-01", "casual"],
    [52.84, 173.17, "5", "123", "2026-11-01", "research"],
    [43.65, -79.38, "5", "123", "2026-11-01", "research"],
    [38.9, -77.03, "30", "123", "2026-11-01", "research"],
    [38.9, -77.03, "", "123", "2026-11-01", "research"],
    [38.9, -77.03, "-1", "123", "2026-11-01", "research"],
    [38.9, -77.03, "NaN", "123", "2026-11-01", "research"]
  ];
  const header =
    "observation_uuid\tobserver_id\tlatitude\tlongitude\tpositional_accuracy\ttaxon_id\tquality_grade\tobserved_on\tanomaly_score\n";
  const rows = examples.map(([lat, lon, accuracy, taxon, date, grade], i) =>
    [
      "00000000-0000-0000-0000-" + String(i).padStart(12, "0"),
      "1",
      lat,
      lon,
      accuracy,
      taxon,
      grade,
      date,
      ""
    ].join("\t")
  );
  fs.writeFileSync(input, zlib.gzipSync(header + rows.join("\n") + "\n"));
  const report = await runDuckdb(
    "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    awsSql({
      input,
      output,
      geometry: JSON.parse(fs.readFileSync(path.join(shared, "us-boundary.geojson"))).features[0]
        .geometry,
      extensions: path.join(shared, "extensions"),
      temp: path.join(root, "temp")
    }),
    root,
    "test"
  );
  assert.equal(
    report.reduce((n, r) => n + r.records, 0),
    4
  );
  assert.equal(report.find((r) => r.quality_grade === "needs_id").unknown_taxon, 1);
  assert.equal(report.find((r) => r.quality_grade === "needs_id").unknown_date, 1);
  assert.equal(report.find((r) => r.quality_grade === "research").records, 2);
});
