const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { sameQuery } = require("./bank-inat-export");

test("export provenance accepts equivalent UTC timestamps and rejects missing or extra filters", () => {
  const expected = {
    place_id: "1",
    quality_grade: "any",
    acc_below: "30",
    created_d1: "2026-11-29T00:00:00.000Z",
    created_d2: "2026-12-02T00:00:00.000Z"
  };
  const q = new URLSearchParams({ ...expected, created_d1: "2026-11-29T00:00:00Z" }).toString();
  assert.doesNotThrow(() => sameQuery(q, expected));
  assert.throws(() => sameQuery(q + "&photos=true", expected), /Unexpected/);
  assert.throws(() => sameQuery(q.replace("acc_below=30", "acc_below=31"), expected), /acc_below/);
  assert.throws(
    () => sameQuery("place_id=1&quality_grade=any&acc_below=30", expected),
    /created_d1/
  );
});

test(
  "banking preserves offset timestamps, strict precision, public columns, checksums and resume",
  { skip: !fs.existsSync("C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe") },
  () => {
    const root = path.resolve(".netlify/inat-export-pilot/fixtures/" + crypto.randomUUID());
    fs.mkdirSync(root, { recursive: true });
    const header = [
      "id",
      "uuid",
      "created_at",
      "updated_at",
      "observed_on",
      "quality_grade",
      "user_id",
      "latitude",
      "longitude",
      "positional_accuracy",
      "public_positional_accuracy",
      "geoprivacy",
      "taxon_geoprivacy",
      "coordinates_obscured",
      "private_latitude",
      "image_url",
      "description"
    ];
    const starts = "2026-11-29T00:00:00.000Z",
      ends = "2026-12-02T00:00:00.000Z";
    const query = {
      place_id: "1",
      quality_grade: "any",
      identifications: "any",
      geoprivacy: "open",
      taxon_geoprivacy: "open",
      acc_below: "30",
      created_d1: starts,
      created_d2: ends
    };
    const data = [
      [1001, "2026-11-29 01:00:00 +0100", 12, "open", false],
      [1002, "2026-11-28 19:00:00 -0500", 29, "open", false],
      [1003, "2026-12-02 01:00:00 +0100", 12, "open", false],
      [1004, "2026-11-29 00:00:00 UTC", 30, "open", false],
      [1005, "2026-11-29T00:00:00Z", "", "open", false],
      [1006, "2026-11-29T00:00:00Z", 12, "obscured", true],
      [1007, "2026-11-29T00:00:00Z", 12, "open", false],
      [1008, "2026-11-29T00:00:00Z", 12, "open", false]
    ];
    const quote = (x) => '"' + String(x ?? "").replaceAll('"', '""') + '"';
    const csv =
      [
        header.join(","),
        ...data.map(([id, created, accuracy, privacy, obscured]) =>
          [
            id,
            crypto.randomUUID(),
            created,
            created,
            id === 1007 ? "2026-11-28" : "2026-11-30",
            "casual",
            42,
            38.9,
            -77.1,
            accuracy,
            accuracy,
            privacy,
            "open",
            obscured,
            80,
            "https://example.invalid/photo.jpg",
            "quoted, multiline\ndescription"
          ]
            .map(quote)
            .join(",")
        )
      ].join("\n") + "\n";
    fs.writeFileSync(path.join(root, "observations-999999999.csv"), csv);
    fs.writeFileSync(
      path.join(root, "README.txt"),
      "Exported at 2026-12-09T00:00:00Z\n\nQuery: " + new URLSearchParams(query) + "\n"
    );
    const archive = path.join(root, "fixture.zip");
    execFileSync(
      "tar.exe",
      ["-a", "-cf", archive, "-C", root, "README.txt", "observations-999999999.csv"],
      { windowsHide: true }
    );
    const plan = path.join(root, "plan.json");
    fs.writeFileSync(
      plan,
      JSON.stringify({
        jobs: [
          {
            job_id: "fixture",
            query,
            created_start_inclusive: starts,
            created_end_exclusive: ends,
            observed_start_inclusive: "2026-11-29",
            observed_end_exclusive: "2026-12-02"
          }
        ]
      })
    );
    const run = () =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [
            path.join(__dirname, "bank-inat-export.js"),
            "--archive",
            archive,
            "--job",
            "fixture",
            "--plan",
            plan,
            "--out",
            path.join(root, "output")
          ],
          { encoding: "utf8", windowsHide: true }
        )
      );
    const first = run(),
      receipt = JSON.parse(fs.readFileSync(first.receipt, "utf8"));
    assert.equal(receipt.metrics.raw_rows, 8);
    assert.equal(receipt.metrics.eligible_rows, 3);
    assert.equal(receipt.metrics.staged_parquet_rows, 3);
    assert.equal(receipt.metrics.unparsed_creation_times, 0);
    assert.equal(receipt.metrics.duplicate_ids, 0);
    assert.equal(receipt.metrics.outside_observed_window, 1);
    assert.equal(receipt.metrics.outside_upload_window, 1);
    assert.equal(receipt.metrics.exactly_30m, 1);
    assert.equal(receipt.metrics.nonpublic_rows, 1);
    assert.equal(receipt.public_columns.includes("private_latitude"), false);
    assert.equal(receipt.public_columns.includes("image_url"), false);
    assert.equal(receipt.media_downloaded, false);
    const second = run(),
      resumed = JSON.parse(fs.readFileSync(second.receipt, "utf8"));
    assert.equal(resumed.resumed_archive, true);
    assert.equal(resumed.archive_sha256, receipt.archive_sha256);
    assert.equal(resumed.parquet_sha256, receipt.parquet_sha256);
  }
);
