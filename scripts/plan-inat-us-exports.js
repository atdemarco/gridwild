// Count-only planner: never starts an export, downloads observations, or changes live data.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { AbortSignal } = globalThis;
const { argsOf } = require("./audit-us-biodiversity");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const iso = (ms) => new Date(ms).toISOString();

function dateParams(start, end) {
  // Date-only filters use indexed calendar dates, not a fixed UTC cutoff.
  // Timestamp filters round to seconds: include the right endpoint
  // conservatively, then trim imported records to the logical [start,end).
  return { created_d1: iso(start), created_d2: iso(end) };
}

function baseParams(policy) {
  return {
    place_id: String(policy.country_place_id),
    quality_grade: "any",
    identifications: "any",
    geoprivacy: "open",
    taxon_geoprivacy: "open",
    acc_below: "30",
    ...dateParams(
      Date.parse(policy.created_start_inclusive),
      Date.parse(policy.created_end_exclusive)
    )
  };
}

function packBuckets(buckets, target, start, end) {
  const jobs = [];
  let first = start;
  let count = 0;
  for (const bucket of buckets) {
    if (bucket.count > target)
      throw new Error("Oversized histogram bucket needs further splitting");
    if (count > 0 && count + bucket.count > target) {
      jobs.push({ start: first, end: bucket.start, count });
      first = bucket.start;
      count = 0;
    }
    count += bucket.count;
  }
  if (count > 0) jobs.push({ start: first, end, count });
  if (!jobs.length || jobs[0].start !== start || jobs.at(-1).end !== end)
    throw new Error("Incomplete date coverage");
  for (let i = 1; i < jobs.length; i += 1) {
    if (jobs[i - 1].end !== jobs[i].start) throw new Error("Date partitions have a gap or overlap");
  }
  return jobs;
}

function csvCell(value) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}

async function main() {
  const args = argsOf(process.argv.slice(2));
  const policy = JSON.parse(fs.readFileSync(args.config || "config/inat-us-baseline.json", "utf8"));
  const outDir = path.resolve(args.out || ".netlify/biodiversity-audit");
  const cacheDir = path.join(outDir, "api-count-cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  let requests = 0;
  let lastRequest = 0;
  async function get(endpoint, params) {
    const url = new URL(`https://api.inaturalist.org/v1/${endpoint}`);
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)));
    const key = crypto.createHash("sha256").update(url.href).digest("hex");
    const file = path.join(cacheDir, key + ".json");
    if (fs.existsSync(file) && !args.refresh) return JSON.parse(fs.readFileSync(file, "utf8"));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (requests >= policy.api_request_budget_per_run)
        throw new Error("Count-only request budget exhausted; cached work is resumable");
      await sleep(Math.max(0, policy.metadata_request_delay_ms - (Date.now() - lastRequest)));
      lastRequest = Date.now();
      requests += 1;
      const response = await fetch(url, {
        headers: {
          "User-Agent": "GridWild nationwide biodiversity count audit; no observation harvesting"
        },
        signal: AbortSignal.timeout(60000)
      });
      if ((response.status === 429 || response.status >= 500) && attempt < 2) {
        await sleep(
          Math.max(10000 * (attempt + 1), Number(response.headers.get("retry-after") || 0) * 1000)
        );
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${url.href}`);
      const body = await response.json();
      const result = { url: url.href, retrieved_at: new Date().toISOString(), body };
      fs.writeFileSync(file, JSON.stringify(result, null, 2) + "\n");
      return result;
    }
    throw new Error("Count request retries exhausted");
  }
  const base = baseParams(policy);
  const count = async (extra = {}) => get("observations", { ...base, ...extra, per_page: 0 });
  const total = await count();
  const endpoint = {
    created_d1: policy.created_end_exclusive,
    created_d2: policy.created_end_exclusive
  };
  const endpointCount = (await count(endpoint)).body.total_results;
  const nationalCount = total.body.total_results - endpointCount;
  const grades = {};
  for (const grade of policy.quality_grades) {
    grades[grade] =
      (await count({ quality_grade: grade })).body.total_results -
      (await count({ ...endpoint, quality_grade: grade })).body.total_results;
  }
  console.log(JSON.stringify({ stage: "national-counts", total: nationalCount, grades }));
  const legacyEra = await count({ created_d2: "2026-04-27T22:00:16.000Z" });
  const sinceLegacy = await count({ created_d1: "2026-04-27T22:00:16.001Z" });
  const changedLegacy = await count({
    created_d2: "2026-04-27T22:00:16.000Z",
    updated_since: "2026-04-27T22:00:16.000Z"
  });
  const noMedia = await count({ photos: false, sounds: false });
  const histogram = await get("observations/histogram", {
    ...base,
    interval: "day",
    date_field: "created"
  });
  if (!histogram.body.results?.day) throw new Error("Missing daily upload histogram");
  const start = Date.parse(policy.created_start_inclusive);
  const end = Date.parse(policy.created_end_exclusive);
  const buckets = [];
  for (const [day, n] of Object.entries(histogram.body.results.day).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const dayStart = Date.parse(day + "T00:00:00.000Z");
    if (dayStart === end) continue;
    if (dayStart < start || dayStart > end)
      throw new Error("Histogram extends beyond fixed cutoff");
    if (n > policy.export_target_records) {
      const hours = await get("observations/histogram", {
        ...base,
        ...dateParams(dayStart, Math.min(end, dayStart + 86400000)),
        interval: "hour",
        date_field: "created"
      });
      const parts = Object.entries(hours.body.results.hour)
        .filter(([t]) => Date.parse(t) < Math.min(end, dayStart + 86400000))
        .map(([t, count]) => ({
          start: Date.parse(t),
          count
        }));
      if (parts.reduce((sum, p) => sum + p.count, 0) !== n)
        throw new Error("Daily/hourly count drift; refresh before planning");
      buckets.push(...parts);
    } else buckets.push({ start: dayStart, count: n });
  }
  const histogramTotal = buckets.reduce((n, b) => n + b.count, 0);
  const windows = packBuckets(buckets, policy.export_target_records, start, end);
  const jobs = windows.map((window, i) => {
    const params = { ...base, ...dateParams(window.start, window.end) };
    const query = new URLSearchParams(params).toString();
    return {
      job_id: `${policy.baseline_id}-${String(i + 1).padStart(4, "0")}`,
      state: "planned",
      place_id: policy.country_place_id,
      created_start_inclusive: iso(window.start),
      created_end_exclusive: iso(window.end),
      estimated_records: window.count,
      preflight_required: true,
      columns: policy.export_columns,
      import_created_range:
        "start inclusive, end exclusive; trim conservative query endpoint overlap",
      api_count_url: "https://api.inaturalist.org/v1/observations?" + query + "&per_page=0",
      export_url: "https://www.inaturalist.org/observations/export",
      export_query_text: query,
      export_ui_note:
        "Advanced created_d1/created_d2 filters are fragile in the export UI. Set columns first, paste the query last, and verify the actual query and preview immediately before submitting. Unattended export transport remains unverified.",
      query: params
    };
  });
  const report = {
    schema_version: "gridwild.inat-us-export-plan.v1",
    generated_at: new Date().toISOString(),
    baseline_id: policy.baseline_id,
    policy,
    strategy:
      "Nationwide disjoint UTC upload-date windows, packed from a daily histogram; split busy days by hour. Avoids state/county boundary gaps and geographic duplicates.",
    live_changes: false,
    exports_started: 0,
    metadata_requests_this_run: requests,
    national_count: nationalCount,
    query_count_including_right_endpoint: total.body.total_results,
    right_endpoint_records_excluded: endpointCount,
    national_count_retrieved_at: total.retrieved_at,
    quality_grades: grades,
    grade_sum: Object.values(grades).reduce((a, b) => a + b, 0),
    grade_sum_minus_national_count:
      Object.values(grades).reduce((a, b) => a + b, 0) - nationalCount,
    before_existing_archive_cutoff_currently_matching: legacyEra.body.total_results,
    uploaded_since_existing_archive_cutoff: sinceLegacy.body.total_results,
    older_uploads_updated_since_archive_cutoff: changedLegacy.body.total_results,
    without_photos_or_sounds: noMedia.body.total_results,
    histogram_records: histogramTotal,
    histogram_retrieved_at: histogram.retrieved_at,
    histogram_minus_count_drift: histogramTotal - nationalCount,
    minimum_exports_at_hard_limit: Math.ceil(histogramTotal / policy.export_hard_limit),
    planned_exports: jobs.length,
    maximum_planned_export_records: Math.max(...jobs.map((j) => j.estimated_records)),
    recent_daily_counts: Object.entries(histogram.body.results.day).filter(
      ([day]) => day >= "2026-11-01"
    ),
    caveats: [
      "Counts and classifications are current at retrieval, not transactionally frozen historical snapshots; preflight each job and split if it exceeds target.",
      "Aggregate count differences are not an exact missing-ID count. Only an observation-ID anti-join against imported direct exports establishes overlap.",
      "Country place 1 is the iNaturalist US place geometry, including Alaska and Hawaii. Validate imported state coverage against the 50 states and DC before declaring nationwide completion.",
      "Only public open records with known accuracy below 30m are eligible. Reapply finite coordinates, nonnegative accuracy, privacy and cutoff checks on import.",
      "Capture updates while backfill runs, including eligibility changes and removals; do not claim an exact December 1 historical state from exports made later."
    ],
    jobs
  };
  fs.writeFileSync(
    path.join(outDir, "inat-export-plan.json"),
    JSON.stringify(report, null, 2) + "\n"
  );
  const columns = [
    "job_id",
    "state",
    "created_start_inclusive",
    "created_end_exclusive",
    "estimated_records",
    "preflight_required",
    "export_url",
    "export_query_text"
  ];
  fs.writeFileSync(
    path.join(outDir, "inat-export-jobs.csv"),
    [columns.join(","), ...jobs.map((job) => columns.map((k) => csvCell(job[k])).join(","))].join(
      "\n"
    ) + "\n"
  );
  console.log(
    JSON.stringify({
      stage: "plan-complete",
      records: histogramTotal,
      jobs: jobs.length,
      maximum: report.maximum_planned_export_records,
      count_drift: report.histogram_minus_count_drift,
      requests
    })
  );
}

if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { baseParams, packBuckets, dateParams };
