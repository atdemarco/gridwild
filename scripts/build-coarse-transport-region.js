// Complete-region local benchmark. Reuses verified analytical data; no R2 writes.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  readline = require("node:readline");
const { spawn } = require("node:child_process");
const { exportSql } = require("./build-us-heat-pilot"),
  { runDuckdb } = require("./refresh-gbif-us");
const {
  acquireLock,
  cleanScratch,
  scratchPath,
  validateArchive
} = require("./build-us-heat-national");
const { transportLayout, ZOOM_BY_BIN } = require("./coarse-transport-layout");
const { LocalSource, propertyHash, modules, contents } = require("./test-coarse-transport-pilot");
const base = path.resolve(".netlify/usa-biodiversity"),
  root = path.join(base, "coarse-transport-regions-v001");
const buildId = "gridwild_coarse_transport_regions_20261213_v001";
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const save = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".partial", JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(file + ".partial", file);
};
const linux = (file) => file.replaceAll("\\", "/").replace(/^C:/, "/mnt/c");
async function digest(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
async function command(file, args, log) {
  await new Promise((resolve, reject) => {
    const fd = fs.openSync(log, "a"),
      p = spawn(file, args, { windowsHide: true, stdio: ["ignore", fd, fd] });
    p.on("error", reject);
    p.on("close", (c) => {
      fs.closeSync(fd);
      c === 0
        ? resolve()
        : reject(Error(file + " exited " + c + ": " + fs.readFileSync(log, "utf8").slice(-3000)));
    });
  });
}
async function buildRegion(key, options = {}) {
  const targetRoot = path.resolve(options.root || root),
    targetBuildId = options.buildId || buildId;
  assert(targetRoot.startsWith(base + path.sep) && targetRoot !== base);
  assert(options.receiptDirectory === undefined || options.receiptDirectory === "local_receipts");
  return buildRegionAt(key, targetRoot, targetBuildId, options);
}
async function buildRegionAt(key, root, buildId, options) {
  assert(/^-?\d+_-?\d+$/.test(key));
  const original = path.join(base, "national/gridwild_us_inat_usa_20261210_v001"),
    plan = read(path.join(original, "plan.json")),
    region = plan.regions.find((r) => r.key === key);
  assert(region);
  fs.mkdirSync(root, { recursive: true });
  const unlock = options.locked ? () => {} : acquireLock(root);
  try {
    const source = path.join(base, "heat/regions", key),
      previous = read(path.join(original, "receipts", key + ".json"));
    assert.equal(previous.status, "staged_verified");
    assert.equal(previous.source_sha256, plan.source_sha256);
    for (const file of region.source_files)
      assert.equal(await digest(path.join(source, file.name)), file.sha256);
    const scratch = scratchPath(root, key),
      stage = path.join(scratch, "stage"),
      assets = path.join(scratch, "assets"),
      prepared = path.join(scratch, "prepared.json"),
      done = path.join(root, options.receiptDirectory || "receipts", key + ".json");
    if (fs.existsSync(done)) {
      const r = read(done);
      assert.equal(r.source_sha256, plan.source_sha256);
      console.log(JSON.stringify({ stage: "coarse-region-already-verified", ...r }));
      return r;
    }
    const started = Date.now(),
      timings = {};
    if (!fs.existsSync(prepared)) {
      cleanScratch(root, key, buildId);
      fs.mkdirSync(stage, { recursive: true });
      fs.mkdirSync(assets, { recursive: true });
      save(path.join(scratch, "scratch-owner.json"), { build_id: buildId, region: key });
      const free = fs.statfsSync(root);
      assert(
        free.bavail * free.bsize >= 6000000000 + region.cells * 6000,
        "Insufficient free disk for complete region"
      );
      console.log(
        JSON.stringify({
          stage: "coarse-region-export",
          region: key,
          cells: region.cells,
          observations: region.observations
        })
      );
      let t = Date.now();
      const rows = await runDuckdb(
        process.env.DUCKDB_EXE || "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
        exportSql(source, stage, [], 256, { wholeRegion: true }),
        stage,
        "export"
      );
      assert.equal(rows[0].observations, region.observations);
      assert.equal(rows[0].cells, region.cells);
      assert.equal(rows[0].taxon_observations, region.observations);
      timings.export_seconds = (Date.now() - t) / 1000;
      save(path.join(assets, "manifest.json"), {
        build_id: buildId,
        region: key,
        region_version: "transport",
        grid_size_m: 6.096
      });
      console.log(JSON.stringify({ stage: "coarse-region-geometry", region: key }));
      t = Date.now();
      await command(
        process.execPath,
        [
          path.resolve(__dirname, "build-coarse-pmtiles-direct.js"),
          "--asset-dir",
          assets,
          "--stage-dir",
          stage,
          "--levels",
          "4,8,16,32,64,128",
          "--transport-layout",
          "by-bin-v1"
        ],
        path.join(scratch, "geometry.log")
      );
      timings.geometry_seconds = (Date.now() - t) / 1000;
      save(prepared, {
        source_sha256: plan.source_sha256,
        timings,
        prepared_at: new Date().toISOString()
      });
    } else {
      const p = read(prepared);
      assert.equal(p.source_sha256, plan.source_sha256);
      Object.assign(timings, p.timings);
    }
    const catalog = read(path.join(assets, "coarse_pmtiles/shards_manifest.json"));
    assert.equal(catalog.feature_count, previous.coarse.feature_count);
    const mod = await modules(),
      archiveReports = [];
    const sums = Object.fromEntries(Object.keys(ZOOM_BY_BIN).map((b) => [b, 0]));
    for (const shard of catalog.shards) {
      const old = previous.coarse.shards.find((s) => s.id === shard.id);
      assert(old);
      assert.equal(shard.feature_count, old.feature_count);
      assert.deepEqual(shard.level_counts, old.level_counts);
      assert.deepEqual(shard.bounds, old.bounds);
      const input = path.join(assets, shard.geojsonseq_file),
        output = path.join(assets, shard.file),
        marker = output + ".verified.json";
      if (fs.existsSync(marker)) {
        const r = read(marker);
        assert.equal(r.source_sha256, await digest(input));
        assert.equal(r.archive_sha256, await digest(output));
        for (const [b, n] of Object.entries(r.observations_by_bin)) sums[b] += n;
        archiveReports.push(r);
        continue;
      }
      const nativePlan = path.join(scratch, "compile-" + shard.id + ".json");
      save(nativePlan, {
        schema_version: "gridwild.native-tile-jobs.v1",
        asset_root: linux(assets),
        minimum_free_bytes: 6000000000,
        jobs: [
          {
            source: linux(input),
            output: linux(output),
            layer: "gridwild_coarse_cells",
            minimum_zoom: 10,
            maximum_zoom: 15,
            transport_layout: transportLayout([4, 8, 16, 32, 64, 128]).transport_layout
          }
        ]
      });
      console.log(
        JSON.stringify({
          stage: "coarse-region-compile",
          region: key,
          shard: shard.id,
          features: shard.feature_count
        })
      );
      let t = Date.now();
      await command(
        "wsl.exe",
        [
          "--exec",
          "env",
          "PYTHONDONTWRITEBYTECODE=1",
          "python3",
          linux(path.resolve(__dirname, "compile-national-tiles.py")),
          "--plan",
          linux(nativePlan)
        ],
        path.join(scratch, "compile.log")
      );
      const compileSeconds = (Date.now() - t) / 1000;
      validateArchive(output);
      const expected = new Map(),
        counts = {},
        observations = {};
      for await (const line of readline.createInterface({
        input: fs.createReadStream(input),
        crlfDelay: Infinity
      })) {
        if (!line) continue;
        const p = JSON.parse(line).properties,
          k = `${p.bin_size}:${p.ix},${p.iy}`;
        assert(!expected.has(k));
        expected.set(k, propertyHash(p));
        counts[p.bin_size] = (counts[p.bin_size] || 0) + 1;
        observations[p.bin_size] = (observations[p.bin_size] || 0) + p.total_count;
      }
      console.log(JSON.stringify({ stage: "coarse-region-verify", region: key, shard: shard.id }));
      t = Date.now();
      const local = new LocalSource(output),
        pm = new mod.pm.PMTiles(local);
      for (const [bin, z] of Object.entries(ZOOM_BY_BIN)) {
        const result = await contents(pm, mod, shard.bounds, z);
        assert.equal(result.result.size, counts[bin]);
        for (const [k, h] of result.result) {
          assert(k.startsWith(bin + ":"));
          assert.equal(h, expected.get(k));
        }
      }
      const report = {
        shard: shard.id,
        features: expected.size,
        source_sha256: await digest(input),
        archive_sha256: await digest(output),
        baseline_bytes: old.pmtiles_bytes,
        optimized_bytes: fs.statSync(output).size,
        compile_seconds: compileSeconds,
        verify_seconds: (Date.now() - t) / 1000,
        observations_by_bin: observations
      };
      save(marker, report);
      for (const [b, n] of Object.entries(observations)) sums[b] += n;
      archiveReports.push(report);
      console.log(
        JSON.stringify({ stage: "coarse-region-shard-verified", region: key, ...report })
      );
    }
    for (const n of Object.values(sums)) assert.equal(n, region.observations);
    // Geometry catalogs are created before compilation. Record verified archive
    // sizes before handing the catalog to packaging, including resumed shards.
    for (const shard of catalog.shards) {
      const result = archiveReports.find((r) => r.shard === shard.id);
      assert(result);
      shard.pmtiles_bytes = result.optimized_bytes;
    }
    save(path.join(assets, "coarse_pmtiles/shards_manifest.json"), catalog);
    const report = {
      build_id: buildId,
      region: key,
      source_sha256: plan.source_sha256,
      completed_at: new Date().toISOString(),
      passed: true,
      live_changed: false,
      uploads: 0,
      cells: region.cells,
      observations: region.observations,
      coarse_features: catalog.feature_count,
      timings: {
        ...timings,
        compile_seconds: archiveReports.reduce((n, r) => n + r.compile_seconds, 0),
        verify_seconds: archiveReports.reduce((n, r) => n + r.verify_seconds, 0),
        this_run_elapsed_seconds: (Date.now() - started) / 1000
      },
      baseline_bytes: archiveReports.reduce((n, r) => n + r.baseline_bytes, 0),
      optimized_bytes: archiveReports.reduce((n, r) => n + r.optimized_bytes, 0),
      observations_by_bin: sums,
      archives: archiveReports
    };
    save(done, report);
    console.log(JSON.stringify({ stage: "coarse-region-complete", ...report }));
    return report;
  } finally {
    unlock();
  }
}
if (require.main === module)
  buildRegion(
    process.argv.includes("--region")
      ? process.argv[process.argv.indexOf("--region") + 1]
      : "-86_47"
  ).catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
module.exports = { digest, command, buildRegion };
