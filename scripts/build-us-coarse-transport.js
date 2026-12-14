// Resumable coarse-only national candidate. Immutable preview writes only.
// Fine archives, metadata and both production pointers are reused, never changed.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const config = require("../config/us-biodiversity-coarse-transport.json");
const { buildRegion, digest } = require("./build-coarse-transport-region");
const {
  acquireLock,
  scratchPath,
  cleanScratch,
  stageRegion,
  snapshot,
  checkCdn,
  parallel
} = require("./build-us-heat-national");
const { createClient, fingerprints, putImmutable, sha } = require("./publish-us-basemap");
const { recoverDelivery } = require("./heat-delivery-recovery");
const { transportLayout, LAYOUT } = require("./coarse-transport-layout");
const base = path.resolve(".netlify/usa-biodiversity"),
  root = path.join(base, "national", config.build_id),
  original = path.join(base, "national", config.base_build_id);
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const save = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".partial", JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(file + ".partial", file);
};
const oldBase = `https://assets.gridwild.com/previews/${config.base_build_id}/`;
function receipts() {
  const dir = path.join(root, "receipts");
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => read(path.join(dir, f)))
    : [];
}
function plan() {
  const source = read(path.join(original, "plan.json")),
    complete = read(path.join(original, "complete.json"));
  assert.equal(source.source_sha256, config.source_sha256);
  assert.equal(complete.regions_staged, source.regions.length);
  return {
    ...source,
    config,
    transport: transportLayout([4, 8, 16, 32, 64, 128]),
    base_build_id: config.base_build_id,
    pipeline_sha256: Object.fromEntries(
      [
        "coarse-transport-layout.js",
        "build-coarse-pmtiles-direct.js",
        "build-us-heat-pilot.js",
        "compile-national-tiles.py"
      ].map((name) => [name, sha(fs.readFileSync(path.join(__dirname, name)))])
    )
  };
}
function status(expected) {
  const all = receipts();
  return {
    build_id: config.build_id,
    total_regions: expected.regions.length,
    regions_staged: all.length,
    observations_staged: all.reduce((n, r) => n + r.observations, 0),
    coarse_bytes_staged: all.reduce((n, r) => n + r.bytes, 0),
    coarse_features_staged: all.reduce((n, r) => n + r.coarse.feature_count, 0),
    complete: fs.existsSync(path.join(root, "complete.json")),
    last: fs.existsSync(path.join(root, "status.json"))
      ? read(path.join(root, "status.json"))
      : null,
    recovery: fs.existsSync(path.join(root, "upload-recovery.json"))
      ? read(path.join(root, "upload-recovery.json"))
      : null,
    validation: fs.existsSync(path.join(root, "validation/acceptance.json"))
      ? read(path.join(root, "validation/acceptance.json"))
      : null,
    live_changed: false
  };
}
function publicCoarse(catalog, key) {
  const result = {
    ...catalog,
    build_id: config.build_id,
    shards: catalog.shards.map((s) => {
      assert(
        Number.isSafeInteger(s.pmtiles_bytes) && s.pmtiles_bytes > 127,
        "Archive size must be verified before publication"
      );
      const r = { ...s, file: `regions/${key}/${s.file}` };
      delete r.geojsonseq_file;
      delete r.geojsonseq_bytes;
      return r;
    })
  };
  delete result.source_stage_dir;
  return result;
}
function assemble(expected, all, originalCatalogs) {
  assert.equal(
    all.length,
    expected.regions.length,
    "Every region must be staged before entry publication"
  );
  const byKey = new Map(all.map((r) => [r.region, r]));
  assert.equal(byKey.size, all.length);
  for (const r of expected.regions) {
    const v = byKey.get(r.key);
    assert(v && v.status === "staged_verified");
    assert.equal(v.build_id, config.build_id);
    assert.equal(v.source_sha256, config.source_sha256);
    assert.equal(v.observations, r.observations);
    assert.equal(v.cells, r.cells);
    assert.equal(v.coarse.feature_count, r.coarse_cells);
    assert.equal(v.coarse.transport_layout, LAYOUT);
  }
  const shards = all.flatMap((r) => r.coarse.shards);
  assert.equal(new Set(shards.map((s) => s.id)).size, shards.length);
  const coarse = {
    ...all[0].coarse,
    generated_at: expected.generated_at,
    shard_count: shards.length,
    feature_count: shards.reduce((n, s) => n + s.feature_count, 0),
    shards: shards.map((s) => ({
      ...s,
      file: new URL(s.file, `https://assets.gridwild.com/previews/${config.build_id}/`).href
    }))
  };
  delete coarse.processed_squares;
  delete coarse.processed_superchunks;
  const manifest = {
    ...originalCatalogs.manifest,
    schema_version: "gridwild.served-grid.v6.coarse-transport",
    build_id: config.build_id,
    generated_at: expected.generated_at,
    required_client_capabilities: ["coarse_transport_by_bin_v1"],
    asset_base_url: oldBase,
    source_inputs: {
      ...originalCatalogs.manifest.source_inputs,
      repackaged_from: config.base_build_id
    },
    observer_dictionary_file: oldBase + "observer_dictionary.json",
    pmtiles_shard_manifest_file: oldBase + "pmtiles/shards_manifest.json",
    metadata_shard_manifest_file: oldBase + "metadata/regions_manifest.json",
    coarse_pmtiles_shard_manifest_file: `https://assets.gridwild.com/previews/${config.build_id}/coarse_pmtiles/shards_manifest.json`,
    coarse_pmtiles_payload: "coarse_visual_summary_by_bin_v1",
    coarse_pmtiles_transport_layout: LAYOUT
  };
  return {
    "coarse_pmtiles/shards_manifest.json": coarse,
    "manifest.json": manifest
  };
}
async function recovery(phase, work) {
  return recoverDelivery(work, {
    onState: (s) =>
      save(path.join(root, "upload-recovery.json"), {
        phase,
        ...s,
        pid: process.pid,
        updated_at: new Date().toISOString()
      })
  });
}
async function seedBenchmark(key) {
  const bench = path.join(base, "coarse-transport-regions-v001"),
    file = path.join(bench, "receipts", key + ".json"),
    source = scratchPath(bench, key),
    target = scratchPath(root, key);
  if (!fs.existsSync(file) || !fs.existsSync(path.join(source, "assets")) || fs.existsSync(target))
    return;
  const report = read(file);
  assert(report.passed);
  assert.equal(report.source_sha256, config.source_sha256);
  for (const a of report.archives) {
    const catalog = read(path.join(source, "assets/coarse_pmtiles/shards_manifest.json")),
      shard = catalog.shards.find((s) => s.id === a.shard);
    assert(shard);
    assert.equal(await digest(path.join(source, "assets", shard.file)), a.archive_sha256);
    assert.equal(await digest(path.join(source, "assets", shard.geojsonseq_file)), a.source_sha256);
  }
  fs.mkdirSync(target, { recursive: true });
  save(path.join(target, "scratch-owner.json"), { build_id: config.build_id, region: key });
  function link(from, to) {
    if (fs.statSync(from).isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      for (const name of fs.readdirSync(from)) link(path.join(from, name), path.join(to, name));
    } else {
      fs.linkSync(from, to);
    }
  }
  link(path.join(source, "assets"), path.join(target, "assets"));
  fs.copyFileSync(path.join(source, "prepared.json"), path.join(target, "prepared.json"));
  save(path.join(root, "local_receipts", key + ".json"), {
    ...report,
    build_id: config.build_id,
    adopted_from: "verified-local-benchmark"
  });
  // The exact old scratch path and ownership are checked by cleanScratch. Its
  // verified assets remain linked into the candidate until delivery succeeds.
  cleanScratch(bench, key, "gridwild_coarse_transport_regions_20261213_v001");
}
async function packageRegion(expected, region) {
  await seedBenchmark(region.key);
  const local = await buildRegion(region.key, {
    root,
    buildId: config.build_id,
    locked: true,
    receiptDirectory: "local_receipts"
  });
  assert.equal(local.source_sha256, config.source_sha256);
  const scratch = scratchPath(root, region.key),
    assets = path.join(scratch, "assets"),
    packed = path.join(scratch, "packed"),
    catalog = read(path.join(assets, "coarse_pmtiles/shards_manifest.json"));
  const files = [];
  for (const shard of catalog.shards) {
    const from = path.resolve(assets, shard.file),
      to = path.resolve(packed, shard.file);
    assert(from.startsWith(assets + path.sep) && to.startsWith(packed + path.sep));
    const verified = local.archives.find((a) => a.shard === shard.id);
    assert(verified);
    assert.equal(fs.statSync(from).size, verified.optimized_bytes);
    shard.pmtiles_bytes = verified.optimized_bytes;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!fs.existsSync(to)) fs.linkSync(from, to);
    files.push(shard.file);
  }
  const coarse = publicCoarse(catalog, region.key),
    catalogFile = "coarse_pmtiles/shards_manifest.json";
  save(path.join(packed, catalogFile), coarse);
  files.push(catalogFile);
  const payload = [];
  for (const file of files) {
    const absolute = path.join(packed, file);
    payload.push({
      file: `regions/${region.key}/${file}`,
      local_file: file,
      bytes: fs.statSync(absolute).size,
      ...(await fingerprints(absolute))
    });
  }
  const report = {
    status: "built",
    build_id: config.build_id,
    source_sha256: config.source_sha256,
    policy_sha256: expected.policy_sha256,
    region: region.key,
    cells: region.cells,
    observations: region.observations,
    coarse,
    files: payload,
    bytes: payload.reduce((n, f) => n + f.bytes, 0),
    timings: local.timings
  };
  save(path.join(scratch, "package.json"), report);
  return report;
}
async function run(expected, args) {
  const proof = read(path.join(base, "coarse-transport-pilot-20261213-v001/browser-report.json"));
  assert(proof.passed && proof.errors.length === 0 && Object.keys(proof.results).length >= 46);
  assert(Object.values(proof.results).every((r) => r.optimized));
  const unlock = acquireLock(root),
    client = createClient();
  try {
    const baseline = await recovery("initial-pointer-check", () => snapshot(client));
    const before = path.join(root, "live-pointers-before.json");
    if (fs.existsSync(before))
      assert.deepEqual(baseline, read(before), "Production changed since candidate kickoff");
    else save(before, baseline);
    const identity = {
      source_sha256: expected.source_sha256,
      transport: expected.transport,
      base_build_id: config.base_build_id,
      build_id: config.build_id,
      pipeline_sha256: expected.pipeline_sha256
    };
    const identityFile = path.join(root, "identity.json");
    if (fs.existsSync(identityFile)) assert.deepEqual(read(identityFile), identity);
    else save(identityFile, identity);
    save(path.join(root, "plan.json"), expected);
    let count = 0;
    const staged = new Map(receipts().map((r) => [r.region, r]));
    for (const region of expected.regions) {
      const old = staged.get(region.key);
      if (old) {
        assert.equal(old.status, "staged_verified");
        assert.equal(old.source_sha256, config.source_sha256);
        continue;
      }
      if (args.region && region.key !== args.region) continue;
      if (count >= args.maxRegions) break;
      save(path.join(root, "status.json"), {
        phase: "building",
        region: region.key,
        updated_at: new Date().toISOString()
      });
      const cached = path.join(scratchPath(root, region.key), "package.json"),
        report = fs.existsSync(cached) ? read(cached) : await packageRegion(expected, region);
      assert(
        receipts().reduce((n, r) => n + r.bytes, 0) + report.bytes <= config.maximum_served_bytes,
        "Coarse candidate exceeds size cap"
      );
      await stageRegion(client, root, config, report);
      count++;
      save(path.join(root, "status.json"), {
        phase: "staged",
        region: region.key,
        updated_at: new Date().toISOString(),
        ...status(expected),
        last: undefined,
        recovery: undefined
      });
    }
    const all = receipts();
    if (all.length === expected.regions.length) {
      const catalogs = assemble(expected, all, {
        manifest: read(path.join(original, "catalogs/manifest.json")),
        fine: read(path.join(original, "catalogs/pmtiles/shards_manifest.json")),
        metadata: read(path.join(original, "catalogs/metadata/regions_manifest.json"))
      });
      const names = Object.keys(catalogs);
      for (const name of names) save(path.join(root, "catalogs", name), catalogs[name]);
      // The entry manifest is deliberately uploaded after all other catalogs.
      for (const name of names) {
        const file = path.join(root, "catalogs", name),
          hash = await fingerprints(file),
          bytes = fs.statSync(file).size;
        await recovery("catalog-" + name, async () => {
          await putImmutable(
            client,
            `previews/${config.build_id}/${name}`,
            () => fs.createReadStream(file),
            bytes,
            hash.sha256,
            hash.md5,
            "application/json"
          );
          await checkCdn(
            `https://assets.gridwild.com/previews/${config.build_id}/${name}`,
            { file: name, bytes, sha256: hash.sha256 },
            file
          );
        });
      }
      const after = await recovery("final-pointer-check", () => snapshot(client));
      assert.deepEqual(after, baseline);
      save(path.join(root, "live-pointers-after.json"), after);
      save(path.join(root, "complete.json"), {
        ...status(expected),
        complete: true,
        completed_at: new Date().toISOString(),
        live_changed: false,
        browser_validation: "pending-national-cdn",
        manifest_url: `https://assets.gridwild.com/previews/${config.build_id}/manifest.json`,
        reused_base: config.base_build_id
      });
    } else
      assert.deepEqual(
        await recovery("bounded-run-pointer-check", () => snapshot(client)),
        baseline
      );
    console.log(JSON.stringify(status(expected)));
  } finally {
    client.destroy();
    unlock();
  }
}
async function main() {
  const argv = process.argv,
    stage = argv.includes("--stage") ? argv[argv.indexOf("--stage") + 1] : "status",
    expected = plan();
  assert(["status", "plan", "run", "start"].includes(stage));
  if (stage === "status" || stage === "plan") {
    console.log(
      JSON.stringify(
        stage === "status"
          ? status(expected)
          : {
              config,
              regions: expected.regions.length,
              transport: expected.transport,
              reuses: oldBase,
              live_changed: false
            }
      )
    );
    return;
  }
  fs.mkdirSync(root, { recursive: true });
  if (fs.existsSync(path.join(root, "complete.json"))) {
    console.log(JSON.stringify(status(expected)));
    return;
  }
  if (stage === "start") {
    const lock = path.join(root, "build.lock.json");
    if (fs.existsSync(lock)) {
      try {
        process.kill(read(lock).pid, 0);
        console.log("Candidate builder already running");
        return;
      } catch (e) {
        if (e.code !== "ESRCH") throw e;
      }
    }
    const out = fs.openSync(path.join(root, "background.stdout.log"), "a"),
      err = fs.openSync(path.join(root, "background.stderr.log"), "a");
    const child = spawn(process.execPath, [__filename, "--stage", "run"], {
      cwd: path.resolve(__dirname, ".."),
      detached: true,
      windowsHide: true,
      stdio: ["ignore", out, err]
    });
    fs.closeSync(out);
    fs.closeSync(err);
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    child.unref();
    save(path.join(root, "background.json"), {
      pid: child.pid,
      started_at: new Date().toISOString(),
      live_changed: false
    });
    console.log(JSON.stringify({ stage: "coarse-candidate-started", pid: child.pid, root }));
    return;
  }
  const region = argv.includes("--region") ? argv[argv.indexOf("--region") + 1] : null,
    maxRegions = argv.includes("--max-regions")
      ? Number(argv[argv.indexOf("--max-regions") + 1])
      : Infinity;
  assert(maxRegions > 0);
  await run(expected, { region, maxRegions });
}
module.exports = { assemble, publicCoarse, plan };
if (require.main === module)
  main().catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
