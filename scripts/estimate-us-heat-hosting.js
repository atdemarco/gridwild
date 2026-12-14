// Reproducible projection from exact national inventories and local tile builds.
// No network calls, uploads or live pointer writes.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { writeJson } = require("./refresh-gbif-us");
const root = path.resolve(".netlify/usa-biodiversity/sizing-20261210");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const size = (file) => fs.statSync(file).size;
const sum = (a, fn = (x) => x) => a.reduce((n, x) => n + fn(x), 0);
const median = (a) => a.slice().sort((a, b) => a - b)[Math.floor(a.length / 2)];
function fit2(rows, x, y, target) {
  let xx = 0,
    xy = 0,
    yy = 0,
    xt = 0,
    yt = 0;
  for (const r of rows) {
    const w = 1 / r[target] ** 2;
    xx += r[x] ** 2 * w;
    xy += r[x] * r[y] * w;
    yy += r[y] ** 2 * w;
    xt += r[x] * r[target] * w;
    yt += r[y] * r[target] * w;
  }
  const d = xx * yy - xy * xy,
    candidates = [
      [Math.max(0, xt / xx), 0],
      [0, Math.max(0, yt / yy)]
    ];
  if (d > 1e-20) {
    const a = (xt * yy - yt * xy) / d,
      b = (yt * xx - xt * xy) / d;
    if (a >= 0 && b >= 0) candidates.push([a, b]);
  }
  const loss = ([a, b]) => sum(rows, (r) => ((a * r[x] + b * r[y] - r[target]) / r[target]) ** 2);
  const [a, b] = candidates.sort((a, b) => loss(a) - loss(b))[0];
  return {
    inputs: [x, y],
    coefficients: [a, b],
    relative_rmse: Math.sqrt(loss([a, b]) / rows.length),
    predict: (vx, vy) => a * vx + b * vy
  };
}
function requestCharge(operations, free, perMillion) {
  return (Math.ceil(Math.max(0, operations - free) / 1e6) * Math.round(perMillion * 1e6)) / 1e6;
}
function storageCharge(bytes, rate, freeGb = 10) {
  return (Math.ceil(Math.max(0, bytes / 1e9 - freeGb)) * Math.round(rate * 1e6)) / 1e6;
}
function estimates(value, lo = 0.7, hi = 1.4) {
  return {
    central_bytes: Math.round(value),
    low_bytes: Math.round(value * lo),
    high_bytes: Math.round(value * hi)
  };
}
function loadSample(dir, key, footprint) {
  const m = read(path.join(dir, "manifest.json")),
    meta = read(path.join(dir, "metadata/metadata_manifest.json"));
  const fine = read(path.join(dir, "pmtiles/shards_manifest.json")),
    coarse = read(path.join(dir, "coarse_pmtiles/shards_manifest.json"));
  const dict = read(path.join(dir, "metadata/metadata_dictionaries.json"));
  assert.equal(m.n_squares, footprint.cells);
  return {
    key,
    cells: m.n_squares,
    taxa_rows: m.n_served_taxon_records,
    leaves: meta.stats.shard_count,
    fine_tiles: sum([14, 15, 16, 17, 18, 19], (z) => footprint["tiles_" + z]),
    fine_bytes: sum(fine.shards, (s) => s.pmtiles_bytes),
    coarse_cells: coarse.feature_count,
    coarse_bytes: sum(coarse.shards, (s) => s.pmtiles_bytes),
    metadata_bytes: meta.stats.gzip_bytes,
    legacy_bytes: m.size_metrics.total_superchunk_bytes,
    metadata_dictionary_taxa: dict.taxa.length,
    metadata_taxon_dictionary_bytes: Buffer.byteLength(
      JSON.stringify({ taxa: dict.taxa }, null, 2)
    ),
    metadata_catalog_bytes: size(path.join(dir, "metadata/metadata_manifest.json")),
    root_legacy_index_bytes: Buffer.byteLength(
      JSON.stringify({ superchunks: m.superchunks }, null, 2)
    ),
    csv_bytes: size(path.join(dir, "dc_heat.csv"))
  };
}
function main() {
  const inventory = read(path.join(root, "inventory.json")),
    footprints = read(path.join(root, "fine-tile-footprints.json")),
    details = read(path.join(root, "dictionary-inventory.json")),
    plan = read(path.join(root, "sample-plan.json")),
    r2 = read(path.join(root, "r2-inventory.json")),
    heat = read(path.resolve(".netlify/usa-biodiversity/heat/manifest.json"));
  assert.equal(inventory.cells, heat.fine_cells);
  assert.equal(
    sum(footprints.regions, (r) => r.cells),
    inventory.cells
  );
  assert.equal(footprints.regions.length, 2103);
  const pilotDir = path.resolve(
    ".netlify/usa-biodiversity/pilot/gridwild_us_inat_pilot_20261210_v001/release/regions"
  );
  const samples = footprints.pilot.map((f) => loadSample(path.join(pilotDir, f.key), f.key, f));
  for (const s of plan.samples) {
    const completed = read(path.join(root, "samples", s.key, "complete.json"));
    assert.equal(completed.coarse_pmtiles.features, s.coarse_cells);
    samples.push(
      loadSample(
        path.join(root, "samples", s.key, "assets"),
        s.key,
        footprints.regions.find((r) => r.region === s.key)
      )
    );
  }
  for (const s of samples) s.fragmentation = s.coarse_cells / s.cells;
  const fineModel = fit2(samples, "cells", "fine_tiles", "fine_bytes");
  const metaModel = fit2(samples, "taxa_rows", "leaves", "metadata_bytes");
  const legacyModel = fit2(samples, "cells", "taxa_rows", "legacy_bytes");
  const fineTiles = sum(footprints.regions, (r) =>
    sum([14, 15, 16, 17, 18, 19], (z) => r["tiles_" + z])
  );
  const coarseFeatures = sum(inventory.coarse_levels, (r) => r.cells);
  const coarseBands = plan.bands.map((b) => {
    const matches = samples.filter((s) => s.fragmentation >= b.lo && s.fragmentation < b.hi);
    assert(matches.length, "Every density band needs actual compiled samples");
    const rates = matches.map((s) => s.coarse_bytes / s.coarse_cells);
    return {
      ...b,
      samples: matches.map((s) => s.key),
      central_bytes: (b.coarse_cells * sum(rates)) / rates.length,
      low_bytes: b.coarse_cells * Math.min(...rates) * 0.75,
      high_bytes: b.coarse_cells * Math.max(...rates) * 1.25
    };
  });
  const dictionaryRate = median(
    samples.map((s) => s.metadata_taxon_dictionary_bytes / s.metadata_dictionary_taxa)
  );
  const observerRows = sum(heat.regions, (r) => r.observers);
  const catalogRate = median(samples.map((s) => s.metadata_catalog_bytes / s.leaves));
  const parts = {
    fine_pmtiles: estimates(fineModel.predict(inventory.cells, fineTiles), 0.75, 1.35),
    coarse_pmtiles: {
      central_bytes: Math.round(sum(coarseBands, (b) => b.central_bytes)),
      low_bytes: Math.round(sum(coarseBands, (b) => b.low_bytes)),
      high_bytes: Math.round(sum(coarseBands, (b) => b.high_bytes))
    },
    compact_metadata: estimates(
      metaModel.predict(inventory.fine_taxon_rows, inventory.metadata_leaves)
    ),
    dictionaries: estimates(details.taxa * dictionaryRate + observerRows * 80 + 150e6, 0.7, 1.5),
    catalogs_and_policy: estimates(inventory.metadata_leaves * catalogRate + 35e6),
    duplicate_legacy_superchunks: estimates(
      legacyModel.predict(inventory.cells, inventory.fine_taxon_rows)
    ),
    duplicate_heat_csv: estimates(
      inventory.cells * median(samples.map((s) => s.csv_bytes / s.cells)),
      0.85,
      1.15
    ),
    root_legacy_index: estimates(
      inventory.metadata_leaves * median(samples.map((s) => s.root_legacy_index_bytes / s.leaves)),
      0.9,
      1.1
    )
  };
  const total = (keys) =>
    Object.fromEntries(
      ["central_bytes", "low_bytes", "high_bytes"].map((k) => [k, sum(keys, (p) => parts[p][k])])
    );
  const compactKeys = [
    "fine_pmtiles",
    "coarse_pmtiles",
    "compact_metadata",
    "dictionaries",
    "catalogs_and_policy"
  ];
  const compact = total(compactKeys),
    compatibility = total(Object.keys(parts));
  const compactObjects =
    inventory.metadata_leaves +
    3 * inventory.regions +
    inventory.regions +
    details.coarse_archives +
    7;
  const currentObjects = compactObjects + inventory.metadata_leaves;
  const adaptiveObjects =
    plan.distribution.adaptive_leaves +
    3 * inventory.regions +
    inventory.regions +
    details.coarse_archives +
    7;
  const layouts = [
    {
      id: "current_compatibility",
      ...compatibility,
      estimated_objects: currentObjects,
      national_publisher_implemented: false
    },
    { id: "compact_fixed_256", ...compact, estimated_objects: compactObjects, implemented: false },
    {
      id: "compact_adaptive_proposal",
      ...compact,
      estimated_objects: adaptiveObjects,
      implemented: false
    }
  ];
  const costs = layouts.map((l) => ({
    layout: l.id,
    storage_one_copy_now_usd: storageCharge(r2.bytes + l.central_bytes, 0.015),
    storage_two_copies_now_usd: storageCharge(r2.bytes + 2 * l.central_bytes, 0.015),
    storage_one_copy_2027_usd: storageCharge(r2.bytes + l.central_bytes, 0.0185),
    storage_two_copies_2027_usd: storageCharge(r2.bytes + 2 * l.central_bytes, 0.0185),
    initial_upload_request_usd_if_monthly_allowances_available:
      requestCharge(l.estimated_objects, 1e6, 4.5) +
      requestCharge(2 * l.estimated_objects, 10e6, 0.36),
    initial_upload_request_usd_if_monthly_allowances_exhausted:
      requestCharge(l.estimated_objects, 0, 4.5) + requestCharge(2 * l.estimated_objects, 0, 0.36),
    storage_one_copy_range_now_usd: [
      storageCharge(r2.bytes + l.low_bytes, 0.015),
      storageCharge(r2.bytes + l.high_bytes, 0.015)
    ],
    storage_two_copies_range_now_usd: [
      storageCharge(r2.bytes + 2 * l.low_bytes, 0.015),
      storageCharge(r2.bytes + 2 * l.high_bytes, 0.015)
    ],
    daily_full_rebuild_request_usd_at_30_days:
      requestCharge(30 * l.estimated_objects, 1e6, 4.5) +
      requestCharge(60 * l.estimated_objects + 500000, 10e6, 0.36),
    monthly_full_rebuild_request_usd:
      requestCharge(l.estimated_objects, 1e6, 4.5) +
      requestCharge(2 * l.estimated_objects + 500000, 10e6, 0.36)
  }));
  const result = {
    date: "2026-12-10",
    status: "projection_not_full_built_package",
    build_id: inventory.build_id,
    source_sha256: inventory.source_sha256,
    source: {
      observations: inventory.observations,
      fine_cells: inventory.cells,
      fine_taxon_rows: inventory.fine_taxon_rows,
      coarse_features: coarseFeatures,
      metadata_leaves_256: inventory.metadata_leaves,
      regions: inventory.regions,
      coarse_archives: details.coarse_archives,
      fine_occupied_tile_centres_across_six_zooms: fineTiles,
      regional_taxon_dictionary_entries: details.taxa
    },
    samples,
    models: {
      fine: { ...fineModel },
      metadata: { ...metaModel },
      legacy: { ...legacyModel },
      coarse_bands: coarseBands
    },
    parts,
    layouts,
    existing_r2: {
      bytes: r2.bytes,
      objects: r2.objects,
      inventory_time: r2.captured_at,
      current_storage_estimate_usd: storageCharge(r2.bytes, 0.015),
      groups: r2.groups
    },
    costs,
    traffic: [100, 500, 2000].map((requests) => ({
      sessions: 1000,
      requests_per_session: requests,
      monthly_reads: 1000 * requests,
      request_charge_with_full_allowance: requestCharge(1000 * requests, 10e6, 0.36),
      request_charge_with_no_allowance: requestCharge(1000 * requests, 0, 0.36),
      r2_egress_charge_usd: 0
    })),
    incremental_updates: [5000, 20000, 50000].map((writes) => ({
      changed_objects_per_day: writes,
      monthly_puts: writes * 30,
      estimated_verification_reads: writes * 60,
      request_charge_if_monthly_allowances_available:
        requestCharge(writes * 30, 1e6, 4.5) + requestCharge(writes * 60 + 500000, 10e6, 0.36)
    })),
    assumptions: {
      standard_r2: true,
      rate_now_usd_per_gb_month: 0.015,
      announced_2027_rate: 0.0185,
      existing_subscription_change_date: "2027-03-15",
      storage_free_gb: 10,
      class_a_free: 1000000,
      class_b_free: 10000000,
      invoice_rounding_applied: true,
      bucket_only_not_account_bill: true,
      source: "https://developers.cloudflare.com/r2/pricing/",
      local_compute: true,
      netlify_deployment: false,
      unmodeled_cloud_services_excluded: true,
      range_is_planning_range_not_statistical_confidence: true
    },
    caveats: [
      "National tile byte sizes are projections from six actual packages; complete national browser artifacts have not been compiled.",
      "Coarse samples are grouped by coarse-to-fine cell ratio. Within-band variation and regional archive overhead remain uncertain.",
      "Catalog, dictionary, CSV and compatibility sizes are extrapolated; source cell, tile-centre and leaf counts are exact inventory counts.",
      "Compact layout requires removing legacy duplicate payloads and the global legacy index. Adaptive packing is a further unimplemented proposal; no byte savings from it are counted.",
      "Costs include existing gridwild-assets storage, shared monthly free allowances and conservative invoice-unit rounding; other buckets, actual billing usage and tax are unknown.",
      "A full local build needs more disk or streaming one region at a time; current free space is about 19 GB."
    ]
  };
  writeJson(path.join(root, "hosting-estimate.json"), result);
  writeJson(path.resolve("docs/data/us-heat-hosting-estimate-20261210.json"), result);
  console.log(
    JSON.stringify(
      {
        source: result.source,
        layouts,
        costs,
        models: {
          fine: result.models.fine,
          metadata: result.models.metadata,
          legacy: result.models.legacy
        }
      },
      null,
      2
    )
  );
}
module.exports = { fit2, requestCharge, storageCharge };
if (require.main === module) main();
