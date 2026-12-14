#!/usr/bin/env node
// Prepare country data and a bounded-size regional layout. Never uploads or publishes.
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { parseArgs, resolveExecutable, runCommand } = require("./build-osm-basemap-shards");

function parseEstimate(output) {
  const match = /archive size of\s+([\d.]+)\s*([kmgt]?b)\b/i.exec(output);
  if (!match) throw new Error("Could not read PMTiles dry-run archive size; refusing to guess.");
  const powers = { b: 0, kb: 1, mb: 2, gb: 3, tb: 4 };
  return Math.ceil(Number(match[1]) * 1000 ** powers[match[2].toLowerCase()]);
}

function paddedBbox(bbox, config) {
  const x = Math.max((bbox[2] - bbox[0]) * config.overlap_fraction, config.minimum_overlap_degrees);
  const y = Math.max((bbox[3] - bbox[1]) * config.overlap_fraction, config.minimum_overlap_degrees);
  return [
    Math.max(-180, bbox[0] - x),
    Math.max(-85, bbox[1] - y),
    Math.min(180, bbox[2] + x),
    Math.min(85, bbox[3] + y)
  ].map((value) => Number(value.toFixed(7)));
}

function splitBbox(bbox) {
  const [west, south, east, north] = bbox;
  const width = (east - west) * Math.cos((((south + north) / 2) * Math.PI) / 180);
  if (width >= north - south) {
    const middle = (west + east) / 2;
    return [
      [west, south, middle, north],
      [middle, south, east, north]
    ];
  }
  const middle = (south + north) / 2;
  return [
    [west, south, east, middle],
    [west, middle, east, north]
  ];
}

async function planShards(config, estimate, onShard = () => {}) {
  const result = [];
  async function visit(id, bbox, depth) {
    const padded = paddedBbox(bbox, config);
    const bytes = await estimate(padded, config.detail_minzoom, config.maxzoom);
    if (!bytes) return;
    if (bytes * config.estimate_safety_factor <= config.target_bytes) {
      // Extract's header uses the requested maxzoom even when this clipped
      // country region has no tiles at that level. Avoid publishing a false
      // detail claim, which also fails PMTiles verification.
      let actualMaxzoom = config.maxzoom;
      if (!(await estimate(padded, actualMaxzoom, actualMaxzoom))) {
        const firstDetailZoom = (config.overview_maxzoom ?? 8) + 1;
        if (!(await estimate(padded, firstDetailZoom, config.maxzoom))) return;
        let lower = firstDetailZoom,
          upper = config.maxzoom - 1;
        while (lower < upper) {
          const middle = Math.ceil((lower + upper) / 2);
          if (await estimate(padded, middle, config.maxzoom)) lower = middle;
          else upper = middle - 1;
        }
        actualMaxzoom = lower;
      }
      const shard = {
        id,
        label: id.replaceAll("_", " "),
        bbox: padded,
        core_bbox: bbox,
        minzoom: config.detail_minzoom,
        maxzoom: actualMaxzoom,
        estimated_bytes: bytes
      };
      result.push(shard);
      await onShard(shard);
      return;
    }
    if (depth >= 16)
      throw new Error(
        `Cannot fit ${id} below the size target; inspect density and overlap settings.`
      );
    const children = splitBbox(bbox);
    for (let i = 0; i < children.length; i++) await visit(`${id}_${i}`, children[i], depth + 1);
  }
  for (const root of config.roots) await visit(root.id, root.bbox, 0);
  if (!result.length) throw new Error("No detailed map shards were found.");
  return result;
}

async function exists(file) {
  try {
    return (await fs.stat(file)).isFile();
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
async function json(file, value) {
  const partial = `${file}.partial`;
  await fs.writeFile(partial, JSON.stringify(value, null, 2) + "\n");
  await fs.rename(partial, file);
}
async function requireSpace(directory, required) {
  const space = await fs.statfs(directory);
  const available = space.bavail * space.bsize;
  if (available < required)
    throw new Error(
      `Only ${(available / 1e9).toFixed(1)} GB free; this stage needs ${(required / 1e9).toFixed(1)} GB. Free space or choose --out-dir on another drive.`
    );
}

async function main(argv = process.argv) {
  const args = parseArgs(argv);
  const stage = args.stage;
  if (!["source", "estimate", "plan"].includes(stage) || !args["out-dir"]) {
    throw new Error(
      "Use --stage estimate|source|plan --out-dir DIRECTORY [--pmtiles-bin PATH] [--dry-run]. No stage uploads or publishes. After plan, use build-osm-basemap-shards.js with the generated config."
    );
  }
  const configPath = path.resolve(args.config || "config/osm-basemap-usa.json");
  const config = JSON.parse(await fs.readFile(configPath, "utf8"));
  if (
    !(
      config.target_bytes > 0 &&
      config.target_bytes < config.max_bytes &&
      config.max_bytes <= 250000000
    )
  ) {
    throw new Error(
      "The USA build requires a positive target below a maximum of 250 MB per shard."
    );
  }
  const outDir = path.resolve(args["out-dir"]);
  const countryPath = path.join(outDir, `${config.build_id}_source.pmtiles`);
  const boundary = path.resolve(config.region_file);
  const executable = await resolveExecutable(
    args["pmtiles-bin"] || process.env.PMTILES_BIN || "pmtiles"
  );
  if (!executable) throw new Error("PMTiles CLI not found; pass --pmtiles-bin or set PMTILES_BIN.");
  const sourceArgs = [
    "extract",
    config.source_url,
    `${countryPath}.partial`,
    `--region=${boundary}`,
    `--maxzoom=${config.maxzoom}`,
    `--download-threads=${config.download_threads}`,
    `--overfetch=${config.overfetch}`
  ];
  console.log(`USA map stage: ${stage}. Output: ${outDir}. No uploads or live pointer changes.`);
  if (args["dry-run"]) {
    console.log(
      JSON.stringify(
        {
          stage,
          outDir,
          sourceCommand: [executable, ...sourceArgs],
          sourceRequiredFreeGB: config.source_required_free_bytes / 1e9,
          targetMB: config.target_bytes / 1e6,
          maximumMB: config.max_bytes / 1e6
        },
        null,
        2
      )
    );
    return;
  }
  await fs.mkdir(outDir, { recursive: true });
  const identity = JSON.stringify({
    url: config.source_url,
    maxzoom: config.maxzoom,
    boundarySha256: createHash("sha256")
      .update(await fs.readFile(boundary))
      .digest("hex")
  });
  const receiptPath = `${countryPath}.build.json`;
  if (stage === "estimate") {
    const output = await runCommand(executable, [...sourceArgs, "--dry-run"], { capture: true });
    const estimatedBytes = parseEstimate(output.stdout + output.stderr);
    await json(path.join(outDir, "source-estimate.json"), {
      identity,
      estimated_bytes: estimatedBytes,
      measured_at: new Date().toISOString(),
      raw_output: output.stdout + output.stderr
    });
    console.log(
      `Estimated country archive: ${(estimatedBytes / 1e9).toFixed(2)} GB; no tile payload downloaded.`
    );
    return;
  }
  if (stage === "source") {
    if (await exists(countryPath)) {
      const receipt = (await exists(receiptPath))
        ? JSON.parse(await fs.readFile(receiptPath, "utf8"))
        : null;
      if (receipt?.identity !== identity || receipt.bytes !== (await fs.stat(countryPath)).size) {
        throw new Error(
          "Existing country archive does not match this build. Choose a new output directory; it will not be overwritten."
        );
      }
      await runCommand(executable, ["verify", countryPath]);
      console.log("Country archive is already complete and verified.");
      return;
    }
    await requireSpace(outDir, config.source_required_free_bytes);
    await runCommand(executable, sourceArgs);
    await runCommand(executable, ["verify", `${countryPath}.partial`]);
    await fs.rename(`${countryPath}.partial`, countryPath);
    await json(receiptPath, { identity, bytes: (await fs.stat(countryPath)).size });
    console.log(`Country archive ready: ${countryPath}`);
    return;
  }
  if (!(await exists(countryPath)) || !(await exists(receiptPath)))
    throw new Error("Run --stage source first; planning needs the verified local country archive.");
  const receipt = JSON.parse(await fs.readFile(receiptPath, "utf8"));
  if (receipt.identity !== identity || receipt.bytes !== (await fs.stat(countryPath)).size)
    throw new Error("Country archive identity/size does not match this build.");
  const cachePath = path.join(outDir, "shard-estimates.json");
  const cached = (await exists(cachePath)) ? JSON.parse(await fs.readFile(cachePath, "utf8")) : {};
  const cache = cached.identity === identity ? cached : { identity, estimates: {} };
  async function estimate(bbox, minzoom, maxzoom) {
    const key = JSON.stringify({ bbox, minzoom, maxzoom });
    if (key in cache.estimates) return cache.estimates[key];
    const output = await runCommand(
      executable,
      [
        "extract",
        countryPath,
        path.join(outDir, "estimate-only.pmtiles"),
        `--bbox=${bbox.join(",")}`,
        `--minzoom=${minzoom}`,
        `--maxzoom=${maxzoom}`,
        "--dry-run"
      ],
      { capture: true }
    );
    cache.estimates[key] = parseEstimate(output.stdout + output.stderr);
    await json(cachePath, cache);
    return cache.estimates[key];
  }
  const worldBbox = [-180, -85, 180, 85];
  const overviewBytes = await estimate(worldBbox, 0, config.overview_maxzoom);
  if (overviewBytes * config.estimate_safety_factor > config.target_bytes)
    throw new Error("Overview exceeds target; lower overview_maxzoom before building.");
  const shards = [
    {
      id: "usa_overview",
      label: "United States overview",
      bbox: worldBbox,
      minzoom: 0,
      maxzoom: config.overview_maxzoom,
      estimated_bytes: overviewBytes
    },
    ...(await planShards(config, estimate, (shard) =>
      console.log(`Planned ${shard.id}: ~${(shard.estimated_bytes / 1e6).toFixed(1)} MB`)
    ))
  ];
  const generated = {
    schema_version: "gridwild.osm-basemap-shard-config.v1",
    build_id: config.build_id,
    region: config.region,
    source: countryPath,
    bucket: config.bucket,
    public_base: config.public_base,
    remote_prefix: `osm/protomaps/shards/${config.build_id}`,
    current_key: "osm/protomaps/shards/current.json",
    maxzoom: config.maxzoom,
    max_bytes: config.max_bytes,
    reserve_bytes: config.reserve_bytes,
    download_threads: config.download_threads,
    overfetch: config.overfetch,
    publish_current: false,
    verify: true,
    provenance: {
      source_url: config.source_url,
      source_version: config.source_version,
      boundary_url: config.region_source_url,
      country_identity: identity
    },
    shards
  };
  const generatedPath = path.join(outDir, "shards.config.json");
  await json(generatedPath, generated);
  console.log(
    JSON.stringify(
      {
        config: generatedPath,
        shards: shards.length,
        estimated_total_bytes: shards.reduce((sum, shard) => sum + shard.estimated_bytes, 0),
        next: [
          process.execPath,
          "scripts/build-osm-basemap-shards.js",
          "--config",
          generatedPath,
          "--out-dir",
          path.join(outDir, "release"),
          "--resume",
          "--verify",
          "--pmtiles-bin",
          executable
        ]
      },
      null,
      2
    )
  );
}

module.exports = { parseEstimate, paddedBbox, splitBbox, planShards, requireSpace, main };
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
