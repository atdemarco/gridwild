const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  zlib = require("node:zlib");
const { assemble } = require("./assemble-compact-grid-release"),
  { releaseFiles } = require("./grid-release-files");
const { packBlock } = require("./pack-sparse-metadata");
function sourceFixture(dir) {
  const write = (name, data) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
  };
  write("manifest.json", {
    build_id: "original",
    n_observations: 1,
    n_squares: 1,
    pmtiles_shard_manifest_file: "fine.json",
    coarse_pmtiles_shard_manifest_file: "coarse.json",
    metadata_shard_manifest_file: "metadata/root.json",
    heat_file: "heat.csv",
    served_taxonomy_policy_file: "policy.csv",
    superchunk_dir: "legacy",
    superchunks: [{ file: "legacy/old.json" }]
  });
  for (const n of ["fine", "coarse"]) {
    write(n + ".json", { build_id: "original", shards: [{ file: n + ".pmtiles" }] });
    write(n + ".pmtiles", "PMTiles data");
  }
  write("metadata/root.json", {
    shard_size: 256,
    region_span_cells: 16384,
    regions: [
      {
        id: "r",
        rx: 0,
        ry: 0,
        manifest_file: "metadata/region.json",
        observer_dictionary_file: "metadata/observers.json"
      }
    ]
  });
  write("metadata/region.json", {
    shard_size: 256,
    dictionaries_file: "metadata/dict.json",
    shards: [{ file: "metadata/leaf.json.gz" }]
  });
  write("metadata/dict.json", { taxa: [{ id: 1, name: "test" }] });
  write("metadata/observers.json", {});
  write("metadata/leaf.json.gz", "unchanged compressed bytes");
  write("heat.csv", "bulk duplicate".repeat(1000));
  write("policy.csv", "source policy");
  write("legacy/old.json", {});
  write("unreferenced-debug.csv", "debug");
  return write;
}
test("compact release contains only referenced tiles/metadata and leaves its source unchanged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gwcompact-")),
    source = path.join(dir, "source"),
    target = path.join(dir, "compact");
  try {
    sourceFixture(source);
    const before = fs.readFileSync(path.join(source, "manifest.json"));
    const report = assemble({ source, destination: target, buildId: "compact" });
    const files = releaseFiles(target),
      m = JSON.parse(fs.readFileSync(path.join(target, "manifest.json")));
    assert.equal(m.legacy_payloads, false);
    assert(!("superchunks" in m));
    assert(!m.heat_file && !m.superchunk_dir);
    assert(!files.some((f) => f.endsWith(".csv") || f.startsWith("legacy/")));
    assert.equal(m.n_observations, 1);
    assert(report.saved_bytes > 0);
    assert.deepEqual(fs.readFileSync(path.join(source, "manifest.json")), before);
    assert.deepEqual(
      fs.readFileSync(path.join(source, "metadata/leaf.json.gz")),
      fs.readFileSync(path.join(target, "metadata/leaf.json.gz"))
    );
    m.heat_file = "heat.csv";
    fs.writeFileSync(path.join(target, "manifest.json"), JSON.stringify(m));
    assert.throws(() => releaseFiles(target), /Compact releases/);
    const leaf = JSON.parse(fs.readFileSync(path.join(source, "metadata/region.json")));
    leaf.prototype_only = true;
    fs.writeFileSync(path.join(source, "metadata/region.json"), JSON.stringify(leaf));
    assert.throws(() => releaseFiles(source), /Prototype metadata/);
  } finally {
    const resolved = path.resolve(dir);
    assert(
      resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) &&
        path.basename(resolved).startsWith("gwcompact-")
    );
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
function leaf(sx, sy, extra = 0) {
  return {
    shard: `meta_${sx}_${sy}`,
    payload: {
      schema_version: "gridwild.metadata-shard.v1",
      shard: `meta_${sx}_${sy}`,
      sx,
      sy,
      span: 256,
      bbox_grid: [sx * 256, sy * 256, sx * 256, sy * 256],
      cells: [
        [
          sx * 256,
          sy * 256,
          1,
          1,
          1,
          0,
          0,
          0,
          [],
          [[1, 1, 1, 0, 0, Array(12).fill(0), 1]],
          [],
          ...Array(extra).fill("repeat")
        ]
      ]
    }
  };
}
test("sparse adjacent leaves merge without changing any observation, month or unknown-date data", () => {
  const input = [leaf(-4, -4), leaf(-3, -4), leaf(-4, -3), leaf(-3, -3)],
    out = packBlock(input);
  assert.equal(out.length, 1);
  assert.equal(out[0].payload.span, 1024);
  assert.equal(out[0].payload.sx, -4);
  assert.equal(out[0].payload.cells.length, 4);
  assert.deepEqual(
    out[0].payload.cells,
    input.flatMap((l) => l.payload.cells).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  );
  assert.deepEqual(JSON.parse(zlib.gunzipSync(out[0].gzip)).cells, out[0].payload.cells);
});
test("decoded-size and compressed-size limits prevent overpacking; isolated dense leaves stay intact", () => {
  const input = [leaf(0, 0, 200), leaf(1, 0, 200)],
    out = packBlock(input, { maxJsonBytes: 200, maxGzipBytes: 192 * 1024 });
  assert.equal(out.length, 2);
  assert(out.every((p) => !p.merged && p.oversize));
  const smallBudget = packBlock(input, { maxGzipBytes: 10 });
  assert.equal(smallBudget.length, 2);
  assert(smallBudget.every((p) => !p.merged));
  assert.deepEqual(out[0].payload, input[0].payload);
});
test("packs stay within aligned areas and duplicate cells are rejected", () => {
  assert.equal(packBlock([leaf(-1, 0), leaf(0, 0)]).length, 2);
  assert.throws(() => packBlock([leaf(0, 0), leaf(0, 0)]), /Duplicate source cell/);
});
