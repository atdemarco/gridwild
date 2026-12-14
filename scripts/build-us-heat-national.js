// Resumable, bounded-disk national packaging. Writes only an isolated immutable
// preview prefix; there is deliberately no production promotion operation.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  zlib = require("node:zlib");
const { spawn } = require("node:child_process");
const { AbortSignal } = globalThis;
const { GetObjectCommand } = require("@aws-sdk/client-s3");
const { parseArgs } = require("./build-osm-basemap-shards");
const { exportSql } = require("./build-us-heat-pilot");
const { runDuckdb } = require("./refresh-gbif-us");
const { packDirectory } = require("./pack-sparse-metadata");
const { isTransientDeliveryError, recoverDelivery } = require("./heat-delivery-recovery");
const { createClient, putImmutable, fingerprints, sha } = require("./publish-us-basemap");
const defaults = require("../config/us-biodiversity-national.json");
const BASE = path.resolve(".netlify/usa-biodiversity");
const EXE = process.env.DUCKDB_EXE || "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const q = (s) => "'" + String(s).replaceAll("\\", "/").replaceAll("'", "''") + "'";
const linux = (s) =>
  s.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, d) => "/mnt/" + d.toLowerCase());
const shell = (s) => "'" + String(s).replaceAll("'", "'\\''") + "'";
function save(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".partial", JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(file + ".partial", file);
}
function regionKey(key) {
  assert(/^-?\d+_-?\d+$/.test(key), "Invalid geographic region key");
  return key;
}
function scratchPath(root, key) {
  const scratch = path.resolve(root, "scratch"),
    target = path.resolve(scratch, regionKey(key));
  assert(target.startsWith(scratch + path.sep) && path.dirname(target) === scratch);
  return target;
}
function cleanScratch(root, key, buildId) {
  const target = scratchPath(root, key);
  if (!fs.existsSync(target)) return;
  const marker = read(path.join(target, "scratch-owner.json"));
  assert.equal(marker.build_id, buildId, "Scratch belongs to a different release");
  assert.equal(marker.region, key);
  // The exact resolved target and ownership marker are checked before deletion.
  fs.rmSync(target, { recursive: true, force: true });
}
function freeBytes(root) {
  const s = fs.statfsSync(root);
  return s.bavail * s.bsize;
}
function assertDisk(root, config, cells = 0) {
  const available = freeBytes(root),
    required = config.minimum_free_bytes + cells * 6000;
  assert(
    available >= required,
    `Low disk space: ${(available / 1e9).toFixed(1)} GB free; ${(required / 1e9).toFixed(1)} GB required for this region. Resume after freeing space.`
  );
}
function plan(config, heat, inventory) {
  assert(/^gridwild_us_inat_usa_[A-Za-z0-9_-]+$/.test(config.build_id));
  assert.equal(heat.build_id, config.source_build_id);
  assert.equal(heat.source_sha256, config.source_sha256);
  assert.equal(heat.source_sha256, inventory.source_sha256);
  assert.equal(heat.fine_cells, inventory.cells);
  assert.equal(heat.observations, inventory.observations);
  const regions = heat.regions.map((r) => ({
    key: regionKey(r.key),
    cells: r.fine_cells,
    observations: r.records,
    coarse_cells: Object.values(inventory.coarse_by_region[r.key]).reduce((a, b) => a + b, 0),
    source_files: r.files.filter((f) =>
      [
        "square_summary.parquet",
        "square_taxa.parquet",
        "square_observers.parquet",
        "observer_dictionary.parquet"
      ].includes(f.name)
    )
  }));
  assert.equal(new Set(regions.map((r) => r.key)).size, regions.length);
  assert.equal(
    regions.reduce((n, r) => n + r.observations, 0),
    heat.observations
  );
  for (const r of regions) assert.equal(r.source_files.length, 4);
  const order = config.first_regions;
  regions.sort((a, b) => {
    const rank = (r) => (order.includes(r.key) ? order.indexOf(r.key) : order.length);
    return rank(a) - rank(b) || b.cells - a.cells || a.key.localeCompare(b.key);
  });
  return {
    schema_version: "gridwild.national-package-plan.v1",
    generated_at: heat.completed_at,
    config,
    source_sha256: heat.source_sha256,
    policy_sha256: heat.policy_sha256,
    observations: heat.observations,
    cells: heat.fine_cells,
    regions
  };
}
function fineSql(source, output) {
  const lon = (x) => `(${x})*6.096/6378137*180/pi()`,
    lat = (y) => `(2*atan(exp((${y})*6.096/6378137))-pi()/2)*180/pi()`,
    point = (x, y) => `[${lon(x)},${lat(y)}]`;
  return `SET threads=2;SET memory_limit='1GB';
  COPY(SELECT 'Feature' AS type,
    struct_pack(ix:=ix,iy:=iy,count:=count,n_genera:=n_genera,n_observers:=n_observers,last_observed:=coalesce(last_observed::VARCHAR,''),median_last10_observed:=coalesce(median_last10_observed::VARCHAR,'')) AS properties,
    struct_pack(type:='Polygon',coordinates:=[[${point("ix", "iy")},${point("ix+1", "iy")},${point("ix+1", "iy+1")},${point("ix", "iy+1")},${point("ix", "iy")}]]) AS geometry
    FROM read_parquet(${q(path.join(source, "square_summary.parquet"))}) ORDER BY ix,iy)
    TO ${q(output)}(FORMAT JSON,ARRAY false);
  SELECT json_group_object(observer_id::VARCHAR,json_object('login',coalesce(login,'unknown_user'))) AS dictionary
    FROM read_parquet(${q(path.join(source, "observer_dictionary.parquet"))});`;
}
async function command(file, args, log) {
  await new Promise((resolve, reject) => {
    const fd = fs.openSync(log, "a"),
      child = spawn(file, args, { windowsHide: true, stdio: ["ignore", fd, fd] });
    const stop = () => child.kill();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    child.on("error", reject);
    child.on("close", (code) => {
      fs.closeSync(fd);
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
      if (code === 0) resolve();
      else
        reject(
          Error(
            `${path.basename(file)} exited ${code}: ${fs.readFileSync(log, "utf8").slice(-4000)}`
          )
        );
    });
  });
}
function validateArchive(file) {
  const bytes = fs.statSync(file).size,
    fd = fs.openSync(file, "r"),
    header = Buffer.alloc(127);
  try {
    assert.equal(fs.readSync(fd, header, 0, 127, 0), 127);
  } finally {
    fs.closeSync(fd);
  }
  assert.equal(header.subarray(0, 7).toString(), "PMTiles");
  assert.equal(header[7], 3);
  for (const [offset, length] of [
    [8, 16],
    [24, 32],
    [40, 48],
    [56, 64]
  ])
    assert(
      header.readBigUInt64LE(offset) + header.readBigUInt64LE(length) <= BigInt(bytes),
      "Truncated archive"
    );
  return bytes;
}
function publicCatalog(m, key, buildId) {
  const out = {
    ...m,
    build_id: buildId,
    shards: m.shards.map((s) => {
      const item = { ...s, file: `regions/${key}/${s.file}` };
      delete item.geojsonseq_file;
      delete item.geojsonseq_bytes;
      return item;
    })
  };
  for (const field of ["source_stage_dir", "source_geojsonseq_file"]) delete out[field];
  return out;
}
async function buildRegion(root, config, region, policy) {
  const scratch = scratchPath(root, region.key),
    stage = path.join(scratch, "stage"),
    assets = path.join(scratch, "assets"),
    packed = path.join(scratch, "packed");
  assertDisk(root, config, region.cells);
  const source = path.join(BASE, "heat/regions", region.key);
  for (const file of region.source_files)
    assert.equal(
      (await fingerprints(path.join(source, file.name))).sha256,
      file.sha256,
      "Verified source changed"
    );
  cleanScratch(root, region.key, config.build_id);
  fs.mkdirSync(stage, { recursive: true });
  fs.mkdirSync(path.join(assets, "pmtiles"), { recursive: true });
  save(path.join(scratch, "scratch-owner.json"), { build_id: config.build_id, region: region.key });
  const log = path.join(root, "logs", region.key + ".log");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const started = Date.now();
  console.log(
    JSON.stringify({
      stage: "national-region-export",
      region: region.key,
      cells: region.cells,
      observations: region.observations
    })
  );
  const rows = await runDuckdb(
    EXE,
    exportSql(source, stage, [], 256, { wholeRegion: true }),
    stage,
    "export"
  );
  assert.equal(rows[0].observations, region.observations);
  assert.equal(rows[0].cells, region.cells);
  assert.equal(rows[0].taxon_observations, region.observations);
  const dictionary =
    (
      await runDuckdb(
        EXE,
        fineSql(source, path.join(assets, "pmtiles/cells.geojsonseq")),
        stage,
        "fine"
      )
    )[0].dictionary || {};
  save(
    path.join(assets, "observer_dictionary.json"),
    typeof dictionary === "string" ? JSON.parse(dictionary) : dictionary
  );
  save(path.join(assets, "manifest.json"), {
    build_id: config.build_id,
    region: region.key,
    region_version: "national",
    grid_size_m: 6.096,
    superchunk_size: 256,
    pmtiles_source_geojsonseq: "pmtiles/cells.geojsonseq",
    pmtiles_layer: "gridwild_cells",
    pmtiles_payload: "visual_metrics_only",
    taxonomy_policy: { served_layer: "beginner", policy_sha256: policy }
  });
  const node = (script, args) =>
    command(process.execPath, [path.join(__dirname, script), ...args], log);
  await node("build-metadata-shards.js", [
    "--asset-dir",
    assets,
    "--stage-dir",
    stage,
    "--product",
    config.build_id
  ]);
  await node("shard-pmtiles-geojsonseq.js", [
    "--asset-dir",
    assets,
    "--minimum-zoom",
    "14",
    "--maximum-zoom",
    "19"
  ]);
  await node("build-coarse-pmtiles-direct.js", [
    "--asset-dir",
    assets,
    "--stage-dir",
    stage,
    "--levels",
    "4,8,16,32,64,128",
    "--maximum-zoom",
    "16",
    "--tippecanoe-threads",
    "2"
  ]);
  assertDisk(root, config);
  console.log(JSON.stringify({ stage: "national-region-compile", region: region.key }));
  const compile = path.join(scratch, "compile.sh");
  const commands = [];
  const nativeJobs = [];
  for (const [folder, layer, minimum, maximum] of [
    ["pmtiles", "gridwild_cells", 14, 19],
    ["coarse_pmtiles", "gridwild_coarse_cells", 0, 16]
  ]) {
    const catalog = read(path.join(assets, folder, "shards_manifest.json"));
    for (const shard of catalog.shards) {
      nativeJobs.push({
        source: linux(path.join(assets, shard.geojsonseq_file)),
        output: linux(path.join(assets, shard.file)),
        layer,
        minimum_zoom: minimum,
        maximum_zoom: maximum
      });
      commands.push(
        [
          "tippecanoe --quiet --force",
          `--minimum-zoom=${minimum} --maximum-zoom=${maximum}`,
          `--projection=EPSG:4326 --layer=${layer} --no-feature-limit --no-tile-size-limit`,
          "-o " + shell(linux(path.join(assets, shard.file))),
          shell(linux(path.join(assets, shard.geojsonseq_file)))
        ].join(" ")
      );
    }
  }
  fs.writeFileSync(
    compile,
    "#!/usr/bin/env bash\nset -euo pipefail\n" + commands.join("\n") + "\n"
  );
  const nativePlan = path.join(scratch, "native-compile.json");
  save(nativePlan, {
    schema_version: "gridwild.native-tile-jobs.v1",
    asset_root: linux(assets),
    minimum_free_bytes: config.minimum_free_bytes,
    jobs: nativeJobs
  });
  await command(
    "wsl.exe",
    process.env.GRIDWILD_NATIVE_TILE_COMPILE === "0"
      ? ["--exec", "env", "TIPPECANOE_MAX_THREADS=2", "bash", linux(compile)]
      : [
          "--exec",
          "python3",
          linux(path.join(__dirname, "compile-national-tiles.py")),
          "--plan",
          linux(nativePlan)
        ],
    log
  );
  for (const script of ["shard-pmtiles-geojsonseq.js", "build-coarse-pmtiles-direct.js"])
    await node(script, ["--asset-dir", assets, "--refresh-sizes"]);
  const fine = read(path.join(assets, "pmtiles/shards_manifest.json")),
    coarse = read(path.join(assets, "coarse_pmtiles/shards_manifest.json"));
  assert.equal(fine.feature_count, region.cells);
  assert.equal(coarse.feature_count, region.coarse_cells);
  const sourceMeta = read(path.join(assets, "metadata/metadata_manifest.json"));
  const packing = packDirectory({ assetDir: assets, outDir: packed, publishable: true });
  const meta = read(path.join(packed, "metadata/metadata_manifest.json"));
  let cells = 0,
    observations = 0,
    undated = 0;
  const observers = read(path.join(assets, "observer_dictionary.json"));
  for (const shard of meta.shards) {
    const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(packed, shard.file))));
    for (const c of payload.cells) {
      cells++;
      observations += c[2];
      assert.equal(
        c[9].reduce((n, t) => n + t[1], 0),
        c[2]
      );
      for (const t of c[9]) {
        assert.equal(t[5].reduce((a, b) => a + b, 0) + t[6], t[1]);
        undated += t[6];
      }
      for (const o of c[10] || []) assert(observers[String(o[0])], "Observer attribution missing");
    }
  }
  assert.equal(cells, region.cells);
  assert.equal(observations, region.observations);
  assert.equal(undated, rows[0].undated);
  const files = [
    "metadata/metadata_manifest.json",
    "metadata/metadata_dictionaries.json",
    "observer_dictionary.json",
    ...meta.shards.map((s) => s.file)
  ];
  fs.copyFileSync(
    path.join(assets, "observer_dictionary.json"),
    path.join(packed, "observer_dictionary.json")
  );
  for (const [folder, catalog] of [
    ["pmtiles", fine],
    ["coarse_pmtiles", coarse]
  ]) {
    for (const shard of catalog.shards) {
      assert.equal(validateArchive(path.join(assets, shard.file)), shard.pmtiles_bytes);
      const destination = path.resolve(packed, shard.file),
        original = path.resolve(assets, shard.file);
      assert(destination.startsWith(packed + path.sep) && original.startsWith(assets + path.sep));
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.renameSync(original, destination);
      files.push(shard.file);
    }
    save(
      path.join(packed, folder, "shards_manifest.json"),
      publicCatalog(catalog, region.key, config.build_id)
    );
    files.push(folder + "/shards_manifest.json");
  }
  const prefix = `regions/${region.key}/`;
  meta.dictionaries_file = prefix + meta.dictionaries_file;
  meta.shards = meta.shards.map((s) => ({ ...s, file: prefix + s.file }));
  save(path.join(packed, "metadata/metadata_manifest.json"), meta);
  const receipts = [];
  for (const file of files) {
    const local = path.join(packed, file);
    receipts.push({
      file: prefix + file,
      local_file: file,
      bytes: fs.statSync(local).size,
      ...(await fingerprints(local))
    });
  }
  const report = {
    status: "built",
    build_id: config.build_id,
    source_sha256: config.source_sha256,
    policy_sha256: policy,
    region: region.key,
    cells,
    observations,
    undated,
    taxon_records: sourceMeta.stats.cell_taxon_records,
    packing,
    fine: publicCatalog(fine, region.key, config.build_id),
    coarse: publicCatalog(coarse, region.key, config.build_id),
    files: receipts,
    bytes: receipts.reduce((n, f) => n + f.bytes, 0),
    duration_ms: Date.now() - started
  };
  save(path.join(root, "receipts", region.key + ".json"), report);
  console.log(
    JSON.stringify({
      stage: "national-region-built",
      region: region.key,
      cells,
      observations,
      files: files.length,
      bytes: report.bytes,
      duration_ms: report.duration_ms
    })
  );
  return report;
}
function contentType(file) {
  return file.endsWith(".gz")
    ? "application/gzip"
    : file.endsWith(".pmtiles")
      ? "application/vnd.pmtiles"
      : "application/json";
}
async function checkCdn(url, file, local) {
  const tile = file.file.endsWith(".pmtiles");
  const r = await fetch(url, {
    headers: { Origin: "https://www.gridwild.com", ...(tile ? { Range: "bytes=0-126" } : {}) },
    signal: AbortSignal.timeout(30000)
  });
  assert.equal(r.status, tile ? 206 : 200, url);
  assert(["*", "https://www.gridwild.com"].includes(r.headers.get("access-control-allow-origin")));
  assert.equal(r.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert(r.headers.get("etag"));
  const body = Buffer.from(await r.arrayBuffer());
  if (tile) {
    assert.equal(body.length, 127);
    assert.equal(r.headers.get("content-range"), `bytes 0-126/${file.bytes}`);
    const fd = fs.openSync(local, "r"),
      expected = Buffer.alloc(127);
    try {
      assert.equal(fs.readSync(fd, expected, 0, 127, 0), 127);
    } finally {
      fs.closeSync(fd);
    }
    assert(body.equals(expected));
  } else {
    assert.equal(body.length, file.bytes);
    assert.equal(sha(body), file.sha256, url);
    JSON.parse((file.file.endsWith(".gz") ? zlib.gunzipSync(body) : body).toString("utf8"));
  }
}
async function parallel(items, count, work) {
  let next = 0;
  const errors = [];
  await Promise.all(
    Array.from({ length: Math.min(count, items.length) }, async () => {
      while (next < items.length && !errors.length) {
        const i = next++;
        try {
          await work(items[i], i);
        } catch (error) {
          errors.push(error);
        }
      }
    })
  );
  // Drain all workers, then prioritize an integrity/auth/config failure over a
  // concurrent network failure so recovery cannot hide a permanent problem.
  if (errors.length) throw errors.find((error) => !isTransientDeliveryError(error)) || errors[0];
}
async function retryDelivery(
  work,
  { wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      const errors = [];
      for (let current = error; current && errors.length < 4; current = current.cause)
        errors.push(current);
      // A damaged TLS record is a transport failure, not a reason to disable
      // TLS verification. Certificate failures and integrity mismatches stop.
      const retryable = isTransientDeliveryError(error);
      if (!retryable || attempt === 3) throw error;
      console.warn(
        JSON.stringify({
          stage: "national-delivery-retry",
          attempt,
          code: errors.find((item) => item.code)?.code || error.name || "transport-error"
        })
      );
      await wait(attempt * 2000);
    }
  }
}
function deliveryRecovery(root, details, work, progress = () => ({})) {
  return recoverDelivery(work, {
    onState(state) {
      const record = {
        ...details,
        ...state,
        ...progress(),
        pid: process.pid,
        updated_at: new Date().toISOString()
      };
      save(path.join(root, "upload-recovery.json"), record);
      if (
        state.status === "waiting_to_retry" ||
        state.status === "action_required" ||
        (state.status === "healthy" && state.failures)
      )
        console.warn(JSON.stringify({ stage: "national-upload-recovery", ...record }));
    }
  });
}
async function stageRegion(
  client,
  root,
  config,
  report,
  { put = putImmutable, check = checkCdn, retry = retryDelivery, recovery = deliveryRecovery } = {}
) {
  assert.equal(report.build_id, config.build_id);
  assert.equal(report.source_sha256, config.source_sha256);
  const prefix = `previews/${config.build_id}/`,
    packed = path.join(scratchPath(root, report.region), "packed");
  const verified = new Set();
  console.log(
    JSON.stringify({
      stage: "national-region-upload",
      region: report.region,
      files: report.files.length,
      bytes: report.bytes
    })
  );
  await recovery(
    root,
    { phase: "region-upload", region: report.region, total_files: report.files.length },
    () =>
      parallel(
        report.files.filter((file) => !verified.has(file.file)),
        config.upload_concurrency,
        async (file) => {
          assert(
            file.file.startsWith(`regions/${regionKey(report.region)}/`) &&
              !file.file.includes("..")
          );
          const local = path.resolve(packed, file.local_file);
          assert(local.startsWith(packed + path.sep));
          const hash = await fingerprints(local);
          assert.equal(hash.sha256, file.sha256);
          await retry(async () => {
            await put(
              client,
              prefix + file.file,
              () => fs.createReadStream(local),
              file.bytes,
              file.sha256,
              file.md5,
              contentType(file.file)
            );
            await check("https://assets.gridwild.com/" + prefix + file.file, file, local);
          });
          verified.add(file.file);
          if (verified.size % 50 === 0 || verified.size === report.files.length)
            console.log(
              JSON.stringify({
                stage: "national-upload-progress",
                region: report.region,
                files: verified.size,
                total: report.files.length
              })
            );
        }
      ),
    () => ({ verified_files: verified.size })
  );
  report.status = "staged_verified";
  report.staged_at = new Date().toISOString();
  save(path.join(root, "receipts", report.region + ".json"), report);
  cleanScratch(root, report.region, config.build_id);
  console.log(
    JSON.stringify({
      stage: "national-region-staged",
      region: report.region,
      files: report.files.length,
      bytes: report.bytes,
      free_gb: freeBytes(root) / 1e9
    })
  );
}
async function snapshot(client) {
  const out = {};
  for (const key of ["builds/current.json", "osm/protomaps/shards/current.json"]) {
    const obj = await client.send(new GetObjectCommand({ Bucket: "gridwild-assets", Key: key }), {
      abortSignal: AbortSignal.timeout(30000)
    });
    out[key] = { etag: obj.ETag, sha256: sha(await obj.Body.transformToByteArray()) };
  }
  return out;
}
function allReports(root) {
  const dir = path.join(root, "receipts");
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((n) => n.endsWith(".json"))
        .sort()
        .map((n) => read(path.join(dir, n)))
    : [];
}
function assembleCatalogs(root, config, expected, reports) {
  assert.equal(
    reports.length,
    expected.regions.length,
    "Every region is required before publishing the national entry point"
  );
  const byKey = new Map(reports.map((r) => [r.region, r]));
  assert.equal(byKey.size, reports.length);
  for (const r of expected.regions) {
    const report = byKey.get(r.key);
    assert(report && report.status === "staged_verified");
    assert.equal(report.build_id, config.build_id);
    assert.equal(report.source_sha256, expected.source_sha256);
    assert.equal(report.policy_sha256, expected.policy_sha256);
    assert.equal(report.observations, r.observations);
    assert.equal(report.cells, r.cells);
    assert.equal(report.coarse.feature_count, r.coarse_cells);
  }
  const catalogDir = path.join(root, "catalogs"),
    generated = expected.generated_at,
    files = [];
  for (const [folder, field] of [
    ["pmtiles", "fine"],
    ["coarse_pmtiles", "coarse"]
  ]) {
    const shards = reports.flatMap((r) => r[field].shards);
    assert.equal(new Set(shards.map((s) => s.id)).size, shards.length);
    const catalog = {
      ...reports[0][field],
      generated_at: generated,
      shard_count: shards.length,
      feature_count: shards.reduce((n, s) => n + s.feature_count, 0),
      shards
    };
    for (const k of ["processed_superchunks", "processed_squares", "malformed_lines"])
      delete catalog[k];
    const file = folder + "/shards_manifest.json";
    save(path.join(catalogDir, file), catalog);
    files.push(file);
  }
  save(path.join(catalogDir, "metadata/regions_manifest.json"), {
    schema_version: "gridwild.metadata-regions.v1",
    region_span_cells: 16384,
    shard_size: 256,
    regions: reports.map((r) => {
      const [rx, ry] = r.region.split("_").map(Number);
      return {
        id: r.region,
        rx,
        ry,
        manifest_file: `regions/${r.region}/metadata/metadata_manifest.json`,
        observer_dictionary_file: `regions/${r.region}/observer_dictionary.json`
      };
    })
  });
  files.push("metadata/regions_manifest.json");
  save(path.join(catalogDir, "observer_dictionary.json"), {});
  files.push("observer_dictionary.json");
  const manifest = {
    schema_version: "gridwild.served-grid.v5.compact",
    build_id: config.build_id,
    generated_at: generated,
    region: "usa",
    region_label: "United States",
    legacy_payloads: false,
    source_inputs: {
      occurrence: config.source_build_id,
      canonical_sha256: config.source_sha256,
      policy_sha256: expected.policy_sha256
    },
    grid_size_m: 6.096,
    grid_size_ft: 20,
    superchunk_size: 256,
    observer_dictionary_file: "observer_dictionary.json",
    pmtiles_mode: "spatial_shards",
    pmtiles_layer: "gridwild_cells",
    pmtiles_payload: "visual_metrics_only",
    pmtiles_shard_manifest_file: "pmtiles/shards_manifest.json",
    coarse_pmtiles_mode: "spatial_shards",
    coarse_pmtiles_layer: "gridwild_coarse_cells",
    coarse_pmtiles_payload: "coarse_visual_summary_v1",
    coarse_pmtiles_shard_manifest_file: "coarse_pmtiles/shards_manifest.json",
    coarse_pmtiles_levels: [4, 8, 16, 32, 64, 128],
    metadata_shard_mode: "regional_json_gzip_spatial_bundles",
    metadata_shard_payload: "compact_served_taxon_cells",
    metadata_shard_manifest_file: "metadata/regions_manifest.json",
    metadata_shard_count: reports.reduce((n, r) => n + r.packing.shard_count, 0),
    metadata_shard_total_gzip_bytes: reports.reduce((n, r) => n + r.packing.gzip_bytes, 0),
    n_observations: reports.reduce((n, r) => n + r.observations, 0),
    n_squares: reports.reduce((n, r) => n + r.cells, 0),
    n_served_taxon_records: reports.reduce((n, r) => n + r.taxon_records, 0),
    coverage: {
      mode: "nationwide_candidate",
      place_id: 1,
      precision_meters_exclusive_maximum: 30,
      photo_metadata_required: true,
      baseline_date: "2026-11-27",
      time_of_day_complete: false
    },
    taxonomy_policy: { served_layer: "beginner", policy_sha256: expected.policy_sha256 }
  };
  assert.equal(manifest.n_observations, expected.observations);
  assert.equal(manifest.n_squares, expected.cells);
  save(path.join(catalogDir, "manifest.json"), manifest);
  files.push("manifest.json");
  return { catalogDir, files, manifest };
}
async function main() {
  const args = parseArgs(process.argv),
    config = { ...defaults },
    root = path.join(BASE, "national", config.build_id);
  assert(
    ["plan", "build", "run", "start", "finalize", "status"].includes(args.stage),
    "Use --stage plan|build|run|start|finalize|status [--max-regions N] [--region key]"
  );
  fs.mkdirSync(root, { recursive: true });
  const expected = plan(
    config,
    read(path.join(BASE, "heat/manifest.json")),
    read(path.join(BASE, "sizing-20261210/inventory.json"))
  );
  const planFile = path.join(root, "plan.json");
  if (fs.existsSync(planFile)) {
    const previous = read(planFile);
    // Upgrade the local, unpublished plan created during initial validation.
    if (!previous.generated_at) {
      assert.deepEqual({ ...previous, generated_at: expected.generated_at }, expected);
      save(planFile, expected);
    } else assert.deepEqual(previous, expected, "Inputs changed; use a new immutable build ID");
  } else save(planFile, expected);
  const status = () => {
    const rs = allReports(root),
      staged = rs.filter((r) => r.status === "staged_verified");
    const s = {
      build_id: config.build_id,
      regions_total: expected.regions.length,
      regions_staged: staged.length,
      regions_built: rs.length,
      observations_staged: staged.reduce((n, r) => n + r.observations, 0),
      bytes_staged: staged.reduce((n, r) => n + r.bytes, 0),
      files_staged: staged.reduce((n, r) => n + r.files.length, 0),
      upload_recovery: fs.existsSync(path.join(root, "upload-recovery.json"))
        ? read(path.join(root, "upload-recovery.json"))
        : null,
      free_gb: freeBytes(root) / 1e9,
      live_changed: false
    };
    if (args.stage !== "status") save(path.join(root, "status.json"), s);
    console.log(JSON.stringify(s));
    return s;
  };
  if (["plan", "status"].includes(args.stage)) {
    status();
    return;
  }
  if (args.stage === "start") {
    const lock = path.join(root, "build.lock.json");
    if (fs.existsSync(lock)) {
      const pid = read(lock).pid;
      try {
        process.kill(pid, 0);
        console.log(JSON.stringify({ stage: "national-already-running", pid }));
        return;
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    assertDisk(root, config);
    const stdout = path.join(root, "background.stdout.log"),
      stderr = path.join(root, "background.stderr.log"),
      out = fs.openSync(stdout, "a"),
      err = fs.openSync(stderr, "a");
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
    const background = {
      pid: child.pid,
      started_at: new Date().toISOString(),
      stdout,
      stderr,
      live_changed: false
    };
    save(path.join(root, "background.json"), background);
    console.log(JSON.stringify({ stage: "national-background-started", ...background }));
    return;
  }
  const limit = args["max-regions"] == null ? Infinity : Number(args["max-regions"]);
  assert(limit === Infinity || (Number.isSafeInteger(limit) && limit > 0));
  const selected = args.region
    ? expected.regions.filter((r) => r.key === regionKey(args.region))
    : expected.regions;
  assert(selected.length);
  const client = args.stage === "build" ? null : createClient();
  try {
    if (client) {
      const baseline = path.join(root, "live-pointers-before.json"),
        current = await deliveryRecovery(root, { phase: "initial-live-pointer-check" }, () =>
          snapshot(client)
        );
      if (fs.existsSync(baseline))
        assert.deepEqual(
          current,
          read(baseline),
          "Live changed outside this job; review before continuing"
        );
      else save(baseline, current);
    }
    if (args.stage !== "finalize") {
      let processed = 0;
      for (const region of selected) {
        const file = path.join(root, "receipts", region.key + ".json");
        let report = fs.existsSync(file) ? read(file) : null;
        if (report?.status === "staged_verified") {
          cleanScratch(root, region.key, config.build_id);
          continue;
        }
        if (args.stage === "build" && report?.status === "built") continue;
        if (processed >= limit) break;
        if (!report) report = await buildRegion(root, config, region, expected.policy_sha256);
        const prior = allReports(root).filter((r) => r.region !== region.key);
        assert(
          prior.reduce((n, r) => n + r.bytes, 0) + report.bytes <= config.maximum_served_bytes,
          "Candidate size exceeds planning cap"
        );
        assert(
          prior.reduce((n, r) => n + r.files.length, 0) + report.files.length <=
            config.maximum_objects,
          "Object count exceeds planning cap"
        );
        if (client) await stageRegion(client, root, config, report);
        processed++;
        status();
      }
    }
    if (
      client &&
      allReports(root).filter((r) => r.status === "staged_verified").length ===
        expected.regions.length
    ) {
      const assembled = assembleCatalogs(root, config, expected, allReports(root));
      for (const file of assembled.files) {
        const local = path.join(assembled.catalogDir, file),
          hash = await fingerprints(local),
          bytes = fs.statSync(local).size,
          key = `previews/${config.build_id}/${file}`;
        await deliveryRecovery(root, { phase: "national-catalog-upload", file }, async () => {
          await putImmutable(
            client,
            key,
            () => fs.createReadStream(local),
            bytes,
            hash.sha256,
            hash.md5,
            contentType(file)
          );
          await checkCdn("https://assets.gridwild.com/" + key, { file, bytes, ...hash }, local);
        });
      }
      save(path.join(root, "complete.json"), {
        ...status(),
        manifest_url: `https://assets.gridwild.com/previews/${config.build_id}/manifest.json`,
        completed_at: new Date().toISOString(),
        browser_validation: "pending",
        live_changed: false
      });
    } else if (args.stage === "finalize") throw Error("National build is incomplete");
    if (client) {
      const after = await deliveryRecovery(root, { phase: "final-live-pointer-check" }, () =>
        snapshot(client)
      );
      assert.deepEqual(after, read(path.join(root, "live-pointers-before.json")));
      save(path.join(root, "live-pointers-after.json"), after);
    }
  } finally {
    client?.destroy();
  }
}
function acquireLock(root) {
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, "build.lock.json");
  if (fs.existsSync(file)) {
    const pid = read(file).pid;
    assert(Number.isSafeInteger(pid) && pid > 0);
    let running = true;
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === "ESRCH") running = false;
      else throw error;
    }
    assert(!running, `National builder already running with PID ${pid}`);
    fs.unlinkSync(file);
  }
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid }), { flag: "wx" });
  return () => {
    if (fs.existsSync(file) && read(file).pid === process.pid) fs.unlinkSync(file);
  };
}
module.exports = {
  plan,
  fineSql,
  scratchPath,
  cleanScratch,
  validateArchive,
  assembleCatalogs,
  parallel,
  acquireLock,
  retryDelivery,
  stageRegion,
  snapshot,
  checkCdn
};
if (require.main === module) {
  const args = parseArgs(process.argv);
  let release;
  Promise.resolve()
    .then(() => {
      if (["build", "run", "finalize"].includes(args.stage))
        release = acquireLock(path.join(BASE, "national", defaults.build_id));
      return main();
    })
    .catch((error) => {
      console.error(error.stack);
      process.exitCode = 1;
    })
    .finally(() => release?.());
}
