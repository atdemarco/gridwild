// Offline sizing inventory and projections. No deployment or R2 writes.
const fs = require("node:fs"),
  path = require("node:path");
const { runDuckdb, writeJson } = require("./refresh-gbif-us");
const root = path.resolve(".netlify/usa-biodiversity/sizing-20261210");
const heat = path.resolve(".netlify/usa-biodiversity/heat");
const exe = process.env.DUCKDB_EXE || "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const q = (v) => "'" + String(v).replaceAll("\\", "/").replaceAll("'", "''") + "'";
async function inventory() {
  fs.mkdirSync(root, { recursive: true });
  const rows = await runDuckdb(
    exe,
    `SET threads=2;SET memory_limit='1GB';
 COPY(SELECT regexp_extract(replace(filename,chr(92),'/'),'regions/([^/]+)/',1) AS region,
 floor(ix/1024.0)::BIGINT AS ax,floor(iy/1024.0)::BIGINT AS ay,
 count(*) AS cells,sum(count)::BIGINT AS observations,
 count(DISTINCT(floor(ix/256.0)::BIGINT,floor(iy/256.0)::BIGINT)) AS metadata_leaves
 FROM read_parquet(${q(path.join(heat, "regions/*/square_summary.parquet"))},filename=true)
 GROUP BY region,ax,ay ORDER BY region,ax,ay)
 TO ${q(path.join(root, "patches.parquet"))}(FORMAT PARQUET,COMPRESSION ZSTD);
 SELECT sum(cells)::BIGINT AS cells,sum(observations)::BIGINT AS observations,
 sum(metadata_leaves)::BIGINT AS metadata_leaves,count(*) AS patches FROM read_parquet(${q(path.join(root, "patches.parquet"))});`,
    root,
    "patch-inventory"
  );
  const footers = await runDuckdb(
    exe,
    `SET threads=2;${[4, 8, 16, 32, 64, 128].map((bin) => `SELECT ${bin} AS bin,file_name,num_rows FROM parquet_file_metadata(${q(path.join(heat, `regions/*/coarse_${bin}.parquet`))})`).join(" UNION ALL ")};`,
    root,
    "coarse-inventory"
  );
  const manifest = JSON.parse(fs.readFileSync(path.join(heat, "manifest.json")));
  const fine = await runDuckdb(
    exe,
    `SELECT file_name,num_rows FROM parquet_file_metadata(${q(path.join(heat, "regions/*/square_taxa.parquet"))});`,
    root,
    "taxa-inventory"
  );
  const coarseByRegion = {};
  for (const row of footers) {
    const key = /regions[\\/]([^/\\]+)[\\/]/.exec(row.file_name)[1];
    (coarseByRegion[key] ||= {})[row.bin] = row.num_rows;
  }
  const output = {
    build_id: manifest.build_id,
    source_sha256: manifest.source_sha256,
    ...rows[0],
    regions: manifest.regions.length,
    fine_taxon_rows: fine.reduce((n, r) => n + r.num_rows, 0),
    coarse_levels: [4, 8, 16, 32, 64, 128].map((bin) => ({
      bin,
      cells: footers.filter((r) => r.bin === bin).reduce((n, r) => n + r.num_rows, 0)
    })),
    coarse_by_region: coarseByRegion
  };
  writeJson(path.join(root, "inventory.json"), output);
  console.log(
    JSON.stringify({
      stage: "national-sizing-inventory",
      ...rows[0],
      coarse_levels: output.coarse_levels
    })
  );
}
async function r2Inventory() {
  const { createClient } = require("./publish-us-basemap");
  const { ListObjectsV2Command } = require("@aws-sdk/client-s3");
  const client = createClient();
  const groups = {};
  let token,
    objects = 0,
    bytes = 0,
    pages = 0;
  try {
    do {
      const page = await client.send(
        new ListObjectsV2Command({
          Bucket: "gridwild-assets",
          ContinuationToken: token,
          MaxKeys: 1000
        })
      );
      pages++;
      for (const item of page.Contents || []) {
        const group = item.Key.startsWith("osm/protomaps/shards/")
          ? item.Key.split("/").slice(0, 4).join("/") + "/"
          : item.Key.split("/").slice(0, 2).join("/") + "/";
        const g = (groups[group] ||= { objects: 0, bytes: 0 });
        g.objects++;
        g.bytes += item.Size;
        objects++;
        bytes += item.Size;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    const report = {
      captured_at: new Date().toISOString(),
      bucket: "gridwild-assets",
      objects,
      bytes,
      pages,
      groups,
      read_only: true
    };
    writeJson(path.join(root, "r2-inventory.json"), report);
    console.log(JSON.stringify({ stage: "r2-read-only-inventory", objects, bytes, pages, groups }));
  } finally {
    client.destroy();
  }
}
async function selectSamples() {
  const manifest = JSON.parse(fs.readFileSync(path.join(heat, "manifest.json"))),
    inv = JSON.parse(fs.readFileSync(path.join(root, "inventory.json")));
  const summary = await runDuckdb(
    exe,
    `SELECT count(*) AS patches,quantile_cont(cells,[0.1,0.25,0.5,0.75,0.9,0.99]) AS cell_quantiles,
 sum(cells) FILTER(WHERE cells<=2000)::BIGINT AS sparse_cells,
 sum(CASE WHEN cells<=2000 THEN 1 ELSE metadata_leaves END)::BIGINT AS adaptive_leaves
 FROM read_parquet(${q(path.join(root, "patches.parquet"))});`,
    root,
    "distribution"
  );
  const rows = manifest.regions
    .map((r) => ({
      key: r.key,
      cells: r.fine_cells,
      observations: r.records,
      coarse_cells: Object.values(inv.coarse_by_region[r.key]).reduce((a, b) => a + b, 0)
    }))
    .map((r) => ({ ...r, fragmentation: r.coarse_cells / r.cells }));
  const bands = [
    { id: "compact", lo: 0, hi: 1 },
    { id: "mixed", lo: 1, hi: 2 },
    { id: "dispersed", lo: 2, hi: 6.001 }
  ].map((b) => ({
    ...b,
    regions: rows.filter((r) => r.fragmentation >= b.lo && r.fragmentation < b.hi)
  }));
  const samples = [
    rows
      .filter((r) => r.cells >= 500 && r.cells <= 1500)
      .sort(
        (a, b) =>
          Math.abs(a.fragmentation - 5) - Math.abs(b.fragmentation - 5) ||
          a.key.localeCompare(b.key)
      )[0],
    rows
      .filter((r) => r.cells >= 8000 && r.cells <= 16000)
      .sort(
        (a, b) =>
          Math.abs(a.fragmentation - 2) - Math.abs(b.fragmentation - 2) ||
          a.key.localeCompare(b.key)
      )[0]
  ];
  const result = {
    distribution: summary[0],
    bands: bands.map(({ regions, ...b }) => ({
      ...b,
      regions: regions.length,
      cells: regions.reduce((n, r) => n + r.cells, 0),
      coarse_cells: regions.reduce((n, r) => n + r.coarse_cells, 0)
    })),
    samples
  };
  writeJson(path.join(root, "sample-plan.json"), result);
  console.log(JSON.stringify(result, null, 2));
}
async function tileFootprints() {
  const tileCounts = () =>
    [14, 15, 16, 17, 18, 19]
      .map((z) => {
        const size = 40075016.68557849 / 2 ** z;
        return `count(DISTINCT(floor((20037508.342789244+(ix+0.5)*6.096)/${size})::BIGINT,floor((20037508.342789244-(iy+0.5)*6.096)/${size})::BIGINT)) AS tiles_${z}`;
      })
      .join(",");
  const rows = await runDuckdb(
    exe,
    `SET threads=2;SET memory_limit='1GB';SET temp_directory=${q(path.join(root, "temp"))};SET max_temp_directory_size='4GB';
 SELECT regexp_extract(replace(filename,chr(92),'/'),'regions/([^/]+)/',1) AS region,count(*) AS cells,${tileCounts()}
 FROM read_parquet(${q(path.join(heat, "regions/*/square_summary.parquet"))},filename=true) GROUP BY region ORDER BY region;`,
    root,
    "fine-tile-footprints"
  );
  if (
    rows.length !== JSON.parse(fs.readFileSync(path.join(heat, "manifest.json"))).regions.length ||
    rows.some((r) => !r.region)
  )
    throw Error("Incomplete regional tile inventory");
  const pilotRoot = path.resolve(
    ".netlify/usa-biodiversity/pilot/gridwild_us_inat_pilot_20261210_v001"
  );
  const selection = JSON.parse(fs.readFileSync(path.join(pilotRoot, "selection.json")));
  const pilot = [];
  for (const r of selection.regions) {
    const counts = await runDuckdb(
      exe,
      `SELECT count(*) AS cells,${tileCounts()} FROM read_csv_auto(${q(path.join(pilotRoot, "stage", r.key, "square_summary.csv"))});`,
      root,
      "pilot-footprint-" + r.key
    );
    pilot.push({ key: r.key, ...counts[0] });
  }
  writeJson(path.join(root, "fine-tile-footprints.json"), { regions: rows, pilot });
  console.log(
    JSON.stringify({
      stage: "fine-tile-footprints-complete",
      regions: rows.length,
      tiles: rows.reduce(
        (n, r) => n + [14, 15, 16, 17, 18, 19].reduce((n, z) => n + r["tiles_" + z], 0),
        0
      )
    })
  );
}
async function dictionaryInventory() {
  const data = await runDuckdb(
    exe,
    `SET threads=2;SET memory_limit='1GB';SET temp_directory=${q(path.join(root, "temp"))};SET max_temp_directory_size='4GB';
 SELECT regexp_extract(replace(filename,chr(92),'/'),'regions/([^/]+)/',1) AS region,
 count(DISTINCT(served_taxon_key,iconic_taxon_name,order_name,family_name,genus_name)) AS taxa
 FROM read_parquet(${q(path.join(heat, "regions/*/square_taxa.parquet"))},filename=true) GROUP BY region;`,
    root,
    "dictionary-inventory"
  );
  const count = await runDuckdb(
    exe,
    `SELECT count(DISTINCT(floor(ax/8.0)::BIGINT,floor(ay/8.0)::BIGINT)) AS coarse_archives,
 count(DISTINCT region) AS regions FROM read_parquet(${q(path.join(root, "patches.parquet"))});`,
    root,
    "archive-inventory"
  );
  if (count[0].regions !== 2103 || data.length !== 2103 || data.some((r) => !r.region))
    throw Error("Invalid national inventory");
  const total = { regions: data, taxa: data.reduce((n, r) => n + r.taxa, 0), ...count[0] };
  writeJson(path.join(root, "dictionary-inventory.json"), total);
  console.log(
    JSON.stringify({
      stage: "dictionary-inventory-complete",
      taxa: total.taxa,
      coarse_archives: total.coarse_archives
    })
  );
}
if (require.main === module)
  (process.argv.includes("--r2-inventory")
    ? r2Inventory()
    : process.argv.includes("--select")
      ? selectSamples()
      : process.argv.includes("--tiles")
        ? tileFootprints()
        : process.argv.includes("--details")
          ? dictionaryInventory()
          : inventory()
  ).catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  });
module.exports = { inventory };
