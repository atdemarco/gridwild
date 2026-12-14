const assert = require("node:assert/strict");
const test = require("node:test");
const policy = require("../config/inat-us-baseline.json");
const { baseParams, packBuckets, dateParams } = require("./plan-inat-us-exports");
const { aggregateSql } = require("./audit-us-biodiversity");

test("baseline preserves all grades and no media or identification-rank requirements", () => {
  const query = baseParams(policy);
  assert.equal(query.acc_below, "30");
  assert.equal(query.quality_grade, "any");
  assert.equal(query.identifications, "any");
  assert.equal(query.geoprivacy, "open");
  assert.equal(query.taxon_geoprivacy, "open");
  assert.equal(query.created_d2, "2026-12-02T00:00:00.000Z");
  for (const key of ["photos", "sounds", "verifiable", "rank", "taxon_id", "d1", "d2"])
    assert.equal(query[key], undefined);
  assert.equal(policy.positional_accuracy.maximum_exclusive_m, 30);
  assert.equal(policy.positional_accuracy.unknown, "exclude");
  assert.equal(policy.states.length, 51);
  assert.equal(new Set(policy.states.map(([code]) => code)).size, 51);
  assert.ok(policy.states.some(([code]) => code === "AK"));
  assert.ok(policy.states.some(([code]) => code === "HI"));
  assert.ok(policy.export_columns.includes("uuid"));
  assert.ok(policy.export_columns.includes("time_zone"));
  assert.ok(
    policy.export_columns.every(
      (name) => !name.startsWith("private_") && !["image_url", "sound_url"].includes(name)
    )
  );
});

test("date filters retain the final subsecond of a day and conservatively bound hour splits", () => {
  const start = Date.parse("2026-11-29T00:00:00Z"),
    end = Date.parse("2026-12-02T00:00:00Z");
  assert.deepEqual(dateParams(start, end), {
    created_d1: "2026-11-29T00:00:00.000Z",
    created_d2: "2026-12-02T00:00:00.000Z"
  });
  assert.equal(dateParams(start + 3600000, start + 7200000).created_d2, "2026-11-29T02:00:00.000Z");
});

test("packed windows cover empty periods, preserve totals, and never exceed the target", () => {
  const buckets = [
    { start: 10, count: 4 },
    { start: 20, count: 0 },
    { start: 30, count: 6 },
    { start: 40, count: 2 },
    { start: 50, count: 7 }
  ];
  const jobs = packBuckets(buckets, 10, 0, 60);
  assert.deepEqual(jobs, [
    { start: 0, end: 40, count: 10 },
    { start: 40, end: 60, count: 9 }
  ]);
  for (const bucket of buckets) {
    const containing = jobs.filter((job) => bucket.start >= job.start && bucket.start < job.end);
    assert.equal(containing.length, 1);
  }
  assert.equal(
    jobs.reduce((n, j) => n + j.count, 0),
    buckets.reduce((n, b) => n + b.count, 0)
  );
  assert.throws(() => packBuckets([{ start: 0, count: 11 }], 10, 0, 20), /splitting/);
});

test("archive audit refuses silent CSV loss and preserves strict less-than-30 policy", () => {
  const sql = aggregateSql("C:/source.csv", true, "C:/temporary");
  assert.match(sql, /ignore_errors=false/);
  assert.match(sql, /coordinate_uncertainty_m<30/);
  assert.doesNotMatch(sql, /coordinate_uncertainty_m<=30/);
  assert.match(sql, /GROUPING\(country\) AS global_total/);
});
