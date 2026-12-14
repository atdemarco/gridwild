const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  parseEstimate,
  paddedBbox,
  splitBbox,
  planShards,
  requireSpace
} = require("./prepare-us-basemap");
const { buildPlan, createManifest } = require("./build-osm-basemap-shards");
const config = require("../config/osm-basemap-usa.json");

test("USA boundary and roots include the states on both sides of the date line", async () => {
  const boundary = JSON.parse(await fs.readFile(config.region_file, "utf8"));
  const geometry = boundary.type === "Feature" ? boundary.geometry : boundary;
  function insideRing([x, y], ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i],
        [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const locations = [
    [-77.04, 38.9],
    [-76.55, 39.07],
    [-74.01, 40.71],
    [-118.24, 34.05],
    [-80.19, 25.76],
    [-149.9, 61.22],
    [-157.86, 21.31],
    [172.46, 52.85],
    [-176.65, 51.88]
  ];
  for (const point of locations) {
    assert(
      geometry.coordinates.some(
        (polygon) =>
          insideRing(point, polygon[0]) && !polygon.slice(1).some((ring) => insideRing(point, ring))
      ),
      `Boundary excludes ${point}`
    );
    assert(
      config.roots.some(
        ({ bbox: [w, s, e, n] }) => point[0] >= w && point[0] <= e && point[1] >= s && point[1] <= n
      ),
      `Roots exclude ${point}`
    );
  }
  assert(
    !geometry.coordinates.some((polygon) => insideRing([-66.1, 18.45], polygon[0])),
    "Territories are not part of this estimate"
  );
});

test("size estimates use decimal units and refuse unrecognized CLI output", () => {
  assert.equal(parseEstimate("archive size of 17 GB"), 17e9);
  assert.equal(parseEstimate("archive size of 180 MB\n"), 180e6);
  assert.equal(parseEstimate("archive size of 1.2 kB"), 1200);
  assert.equal(parseEstimate("archive size of 0 B"), 0);
  assert.throws(() => parseEstimate("unexpected or failed extract"), /refusing to guess/);
});

test("density-based splitting keeps core coverage contiguous and pads seams", async () => {
  const setup = {
    ...config,
    roots: [{ id: "test", bbox: [0, 0, 8, 4] }],
    minimum_overlap_degrees: 0.05,
    target_bytes: 4e6,
    estimate_safety_factor: 1.1
  };
  const shards = await planShards(setup, async ([w, s, e, n], min, max) => {
    assert([setup.detail_minzoom, setup.maxzoom].includes(min));
    assert.equal(max, 15);
    return (e - w) * (n - s) * 1e6;
  });
  assert(shards.length > 2);
  assert.equal(
    shards.reduce((sum, { core_bbox: [w, s, e, n] }) => sum + (e - w) * (n - s), 0),
    32
  );
  for (const shard of shards) {
    assert(shard.estimated_bytes * setup.estimate_safety_factor <= setup.target_bytes);
    assert(shard.bbox[0] < shard.core_bbox[0]);
    assert(shard.bbox[2] > shard.core_bbox[2]);
  }
  assert.deepEqual(splitBbox([0, 0, 8, 4]), [
    [0, 0, 4, 4],
    [4, 0, 8, 4]
  ]);
});

test("padding cannot wrap beyond the archive longitude limits", () => {
  const west = paddedBbox([-180, 50, -179, 55], config);
  const east = paddedBbox([179, 50, 180, 55], config);
  assert.equal(west[0], -180);
  assert.equal(east[2], 180);
});

test("coarse-only boundary context is skipped and lower native detail is labeled honestly", async () => {
  const setup = {
    ...config,
    roots: [
      { id: "coarse_only", bbox: [0, 0, 1, 1] },
      { id: "native_14", bbox: [10, 0, 11, 1] },
      { id: "native_15", bbox: [20, 0, 21, 1] }
    ]
  };
  const shards = await planShards(setup, async ([west], minzoom) => {
    const native = west < 5 ? 6 : west < 15 ? 14 : 15;
    return minzoom <= native ? 1000 : 0;
  });
  assert.deepEqual(
    shards.map((shard) => [shard.id, shard.maxzoom]),
    [
      ["native_14", 14],
      ["native_15", 15]
    ]
  );
});

test("unsplittable dense regions stop rather than silently permitting oversized files", async () => {
  await assert.rejects(
    planShards({ ...config, roots: [{ id: "dense", bbox: [0, 0, 1, 1] }] }, async () => 1e9),
    /Cannot fit/
  );
});

test("disk safeguard rejects before extraction when space is insufficient", async () => {
  await assert.rejects(
    requireSpace(process.cwd(), Number.MAX_SAFE_INTEGER),
    /Free space or choose/
  );
});

test("generated detail zoom limits and maximum file sizes reach the existing builder", () => {
  assert.equal(
    config.detail_minzoom,
    0,
    "Regional files must retain low zooms for single-source offline packages"
  );
  const result = buildPlan(
    { "out-dir": ".netlify/test-usa-build" },
    { ...config, shards: [{ id: "detail", bbox: [-77.2, 38.8, -77, 39], minzoom: 9, maxzoom: 15 }] }
  );
  assert.equal(result.shards[0].minzoom, 9);
  assert.equal(result.shards[0].max_bytes, 250e6);
  const zero = buildPlan(
    {},
    { maxzoom: 15, shards: [{ id: "overview", bbox: [-180, -85, 180, 85], maxzoom: 0 }] }
  );
  assert.equal(zero.shards[0].maxzoom, 0);
});

test("a partial selection cannot replace the live coverage manifest", () => {
  const result = spawnSync(
    process.execPath,
    [
      "scripts/build-osm-basemap-shards.js",
      "--only",
      "georgetown_dc",
      "--publish-current",
      "--dry-run"
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /partial manifest/);
});

test("dry-run includes detail minimum zoom and has no side effects", () => {
  const result = spawnSync(
    process.execPath,
    [
      "scripts/build-osm-basemap-shards.js",
      "--source",
      "https://example.test/map.pmtiles",
      "--only",
      "georgetown_dc",
      "--dry-run"
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--minzoom=0/);
  assert.match(result.stdout, /no extraction, file writes, or uploads/);
});

test("oversized existing output is rejected before metadata reads or any upload", async () => {
  const base = path.resolve(".netlify");
  await fs.mkdir(base, { recursive: true });
  const directory = await fs.mkdtemp(path.join(base, "usa-size-check-"));
  const fixtureConfig = {
    build_id: "test",
    source: "",
    max_bytes: 1,
    shards: [{ id: "too_large", bbox: [-78, 38, -77, 39] }]
  };
  const plan = buildPlan({ "out-dir": directory }, fixtureConfig);
  await fs.mkdir(path.dirname(plan.shards[0].local_path), { recursive: true });
  await fs.writeFile(plan.shards[0].local_path, "larger than one byte");
  const configPath = path.join(directory, "config.json");
  await fs.writeFile(configPath, JSON.stringify(fixtureConfig));
  // Node stands in for the CLI: the size check must fail before invoking it.
  const result = spawnSync(
    process.execPath,
    [
      "scripts/build-osm-basemap-shards.js",
      "--config",
      configPath,
      "--out-dir",
      directory,
      "--skip-extract",
      "--upload",
      "--pmtiles-bin",
      process.execPath
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /exceeds its 1-byte limit/);
  assert.doesNotMatch(result.stdout, /r2 object put|--header-json/);
});

test("large manifests share identical metadata without losing archive headers", async () => {
  const plan = buildPlan(
    {},
    {
      shards: Array.from({ length: 40 }, (_, i) => ({ id: `part_${i}`, bbox: [-78, 38, -77, 39] }))
    }
  );
  const metadata = {
    vector_layers: [{ id: "roads", fields: { kind: "String" } }],
    description: "Same source schema"
  };
  for (const shard of plan.shards) shard.pmtiles = { header: { maxzoom: 15 }, metadata };
  const manifest = await createManifest({ plan, source: null, pmtilesVersion: "test" });
  assert.deepEqual(manifest.pmtiles.metadata, metadata);
  assert.deepEqual(manifest.shards[0].pmtiles.header, { maxzoom: 15 });
  assert.equal(manifest.shards[0].pmtiles.metadata, undefined);
  plan.shards[1].pmtiles = {
    header: { maxzoom: 15 },
    metadata: { description: "Different source" }
  };
  const mixed = await createManifest({ plan, source: null, pmtilesVersion: "test" });
  assert.equal(mixed.pmtiles.metadata, undefined);
  assert.deepEqual(mixed.shards[1].pmtiles.metadata, { description: "Different source" });
});
