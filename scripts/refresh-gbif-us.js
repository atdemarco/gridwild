// Local-only refresh of iNaturalist's publisher Research Grade feed for GBIF.
// Large inputs/outputs stay outside Git and Netlify deployment under .netlify.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { spawn } = require("node:child_process");
const { Readable } = require("node:stream");
const { range, inspect, smallEntry } = require("./gbif-publisher-archive");

async function inspectSource(root) {
  fs.mkdirSync(root, { recursive: true });
  const source = await inspect(
    "https://static.inaturalist.org/observations/gbif-observations-dwca.zip"
  );
  const file = path.join(root, "source.json");
  if (fs.existsSync(file) && JSON.parse(fs.readFileSync(file)).etag !== source.etag)
    throw new Error("This directory already banks another snapshot; choose a new --root");
  for (const name of ["eml.xml", "meta.xml"])
    fs.writeFileSync(path.join(root, name), await smallEntry(source, name));
  writeJson(file, source);
  console.log(JSON.stringify(source));
}

function writeJson(file, value) {
  fs.writeFileSync(file + ".partial", JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(file + ".partial", file);
}

async function download(root, fetchRange = range) {
  const source = JSON.parse(fs.readFileSync(path.join(root, "source.json")));
  const entry = source.entries.find((e) => e.name === "observations.csv");
  if (!entry || entry.method !== 8) throw new Error("Expected DEFLATE observation entry");
  const file = path.join(root, "observations.csv.deflate");
  const receiptFile = path.join(root, "download.json");
  const receipt = fs.existsSync(receiptFile)
    ? JSON.parse(fs.readFileSync(receiptFile))
    : {
        schema_version: "gridwild.gbif-source-download.v1",
        source_etag: source.etag,
        entry,
        started_at: new Date().toISOString(),
        completed_bytes: 0,
        chunks: []
      };
  if (receipt.source_etag !== source.etag || receipt.entry.crc32 !== entry.crc32)
    throw new Error("Download receipt belongs to another snapshot");
  const fd = fs.openSync(file, fs.existsSync(file) ? "r+" : "wx+");
  try {
    if (fs.fstatSync(fd).size < receipt.completed_bytes)
      throw new Error("Banked source was truncated");
    // Only truncate an uncommitted tail in this script's own download file.
    fs.ftruncateSync(fd, receipt.completed_bytes);
    let verifiedBytes = 0;
    for (const chunk of receipt.chunks) {
      if (chunk.offset !== verifiedBytes) throw new Error("Noncontiguous download receipt");
      const data = Buffer.alloc(chunk.bytes);
      if (
        fs.readSync(fd, data, 0, data.length, chunk.offset) !== data.length ||
        crypto.createHash("sha256").update(data).digest("hex") !== chunk.sha256
      )
        throw new Error("Banked source chunk checksum mismatch");
      verifiedBytes += chunk.bytes;
    }
    if (verifiedBytes !== receipt.completed_bytes)
      throw new Error("Download receipt byte count mismatch");
    const disk = fs.statfsSync(root);
    if (disk.bavail * disk.bsize < entry.compressed_bytes - receipt.completed_bytes + 10e9)
      throw new Error("Not enough space: reserve compressed source plus 10 GB for filtered data");
    while (receipt.completed_bytes < entry.compressed_bytes) {
      const offset = receipt.completed_bytes;
      const size = Math.min(64 * 1024 * 1024, entry.compressed_bytes - offset);
      let data;
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          const buffers = [];
          for await (const b of await fetchRange(
            source,
            entry.start + offset,
            entry.start + offset + size - 1
          ))
            buffers.push(b);
          data = Buffer.concat(buffers);
          if (data.length !== size) throw new Error("Truncated source range");
          break;
        } catch (error) {
          if ([206, 403, 404, 412, 416].includes(error.httpStatus)) throw error;
          if (attempt === 5) throw error;
          console.error(JSON.stringify({ retry: attempt, offset, error: error.message }));
          await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
        }
      }
      let written = 0;
      while (written < data.length)
        written += fs.writeSync(fd, data, written, data.length - written, offset + written);
      fs.fsyncSync(fd);
      receipt.chunks.push({
        offset,
        bytes: size,
        sha256: crypto.createHash("sha256").update(data).digest("hex")
      });
      receipt.completed_bytes += size;
      receipt.updated_at = new Date().toISOString();
      writeJson(receiptFile, receipt);
      if (receipt.chunks.length % 8 === 0 || receipt.completed_bytes === entry.compressed_bytes)
        console.log(
          JSON.stringify({
            stage: "download",
            bytes: receipt.completed_bytes,
            total: entry.compressed_bytes,
            percent: +((100 * receipt.completed_bytes) / entry.compressed_bytes).toFixed(1)
          })
        );
    }
    receipt.completed_at = new Date().toISOString();
    writeJson(receiptFile, receipt);
    console.log(JSON.stringify({ stage: "download-complete", bytes: receipt.completed_bytes }));
  } finally {
    fs.closeSync(fd);
  }
}

// Split at CSV record boundaries, including quoted newlines and escaped quotes.
// DuckDB performs the actual strict CSV parsing; JS never decodes individual rows.
async function* csvBatches(stream, target = 256 * 1024 * 1024) {
  let quoted = false,
    pieces = [],
    length = 0,
    header;
  for await (const chunk of stream) {
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] === 34) quoted = !quoted;
      if (chunk[i] !== 10 || quoted) continue;
      if (!header) {
        pieces.push(chunk.subarray(start, i + 1));
        header = Buffer.concat(pieces);
        if (header.length > 65536) throw new Error("Unexpected CSV header");
        pieces = [];
        length = 0;
        start = i + 1;
      } else if (length + i + 1 - start >= target) {
        pieces.push(chunk.subarray(start, i + 1));
        yield { header, data: Buffer.concat(pieces) };
        pieces = [];
        length = 0;
        start = i + 1;
      }
    }
    if (start < chunk.length) {
      pieces.push(chunk.subarray(start));
      length += chunk.length - start;
    }
    if (!header && length > 65536) throw new Error("Missing CSV header");
  }
  if (quoted) throw new Error("Unclosed quoted CSV field");
  if (!header) throw new Error("Empty CSV source");
  if (length) yield { header, data: Buffer.concat(pieces) };
}

const sqlString = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'";
function batchSql(csv, parquet, policy) {
  const states = policy.states.map((x) => sqlString(x[1])).join(",");
  return `SET threads=4; SET memory_limit='4GB'; SET preserve_insertion_order=false;
CREATE TEMP TABLE source AS SELECT
 id, occurrenceID, catalogNumber, "references", modified, eventDate, eventTime,
 verbatimEventDate, inaturalistLogin, recordedBy, recordedByID, countryCode, stateProvince,
 taxonID, scientificName, taxonRank, kingdom, phylum, class, "order", family, genus,
 captive, license, rightsHolder, informationWithheld, identificationID, dateIdentified,
 TRY_CAST(decimalLatitude AS DOUBLE) AS lat, TRY_CAST(decimalLongitude AS DOUBLE) AS lon,
 TRY_CAST(coordinateUncertaintyInMeters AS DOUBLE) AS accuracy
FROM read_csv(${sqlString(csv)},header=true,all_varchar=true,ignore_errors=false,
 max_line_size=4194304,sample_size=20480);
CREATE TEMP VIEW classified AS SELECT *, CASE
 WHEN countryCode IS DISTINCT FROM 'US' THEN 'outside_us'
 WHEN stateProvince IS NULL OR stateProvince NOT IN (${states}) THEN 'outside_50_states_dc'
 WHEN accuracy IS NULL OR NOT isfinite(accuracy) THEN 'unknown_accuracy'
 WHEN accuracy < 0 THEN 'negative_accuracy'
 WHEN accuracy = 30 THEN 'exactly_30m'
 WHEN accuracy > 30 THEN 'over_30m'
 WHEN lat IS NULL OR lon IS NULL OR NOT isfinite(lat) OR NOT isfinite(lon)
 OR lat NOT BETWEEN -85.05112878 AND 85.05112878 OR lon NOT BETWEEN -180 AND 180
 OR (lat=0 AND lon=0) THEN 'invalid_coordinates'
 WHEN COALESCE(TRIM(informationWithheld),'') <> '' THEN 'information_withheld'
 ELSE 'eligible' END AS status FROM source;
COPY (SELECT
 'inat:' || id AS canonical_observation_key, id AS source_observation_id,
 catalogNumber AS catalog_number, occurrenceID AS occurrence_id,
 "references" AS observation_url, 'research' AS quality_grade,
 NULL::VARCHAR AS uuid, NULL::VARCHAR AS created_at,
 modified AS updated_at, eventDate AS observed_on_string, eventTime AS event_time,
 verbatimEventDate AS verbatim_event_date,
 inaturalistLogin AS user_login, recordedBy AS user_name, recordedByID AS recorded_by_id,
 lat, lon, accuracy AS coordinate_uncertainty_m, countryCode AS country_code,
 stateProvince AS state_province, taxonID AS taxon_id, scientificName AS scientific_name,
 taxonRank AS taxon_rank, kingdom, phylum, class, "order", family, genus,
 captive, license, rightsHolder AS rights_holder,
 informationWithheld AS information_withheld,
 identificationID AS identification_id, dateIdentified AS identified_at,
 'inaturalist_gbif_publisher' AS source_kind
 FROM classified WHERE status='eligible') TO ${sqlString(parquet)} (FORMAT PARQUET,COMPRESSION ZSTD);
SELECT status, CASE WHEN countryCode='US' THEN COALESCE(stateProvince,'[missing]') ELSE '[outside US]' END AS state, COUNT(*) AS records,
 COUNT(*) FILTER(WHERE status='eligible' AND
 (NOT regexp_full_match(COALESCE(id,''),'[0-9]+') OR id IS DISTINCT FROM catalogNumber)) AS bad_identity,
 COUNT(*) FILTER(WHERE status='eligible' AND COALESCE(license,'') NOT IN (
 'https://creativecommons.org/publicdomain/zero/1.0/',
 'https://creativecommons.org/licenses/by/4.0/',
 'https://creativecommons.org/licenses/by-nc/4.0/')) AS unexpected_license
 FROM classified GROUP BY 1,2 ORDER BY status,state;`;
}

function parseDuckdbJson(stdout) {
  // The CLI emits one JSON document per result-producing statement (including
  // CREATE SECRET). Return the final query result without interpreting strings.
  let depth = 0,
    start = -1,
    quoted = false,
    escaped = false,
    last;
  for (let i = 0; i < stdout.length; i++) {
    const c = stdout[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') {
      quoted = true;
      continue;
    }
    if (c === "[" || c === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (c === "]" || c === "}") {
      if (--depth < 0) throw new Error("Invalid DuckDB JSON output");
      if (depth === 0) {
        last = JSON.parse(stdout.slice(start, i + 1));
        start = -1;
      }
    } else if (depth === 0 && !/\s/.test(c)) throw new Error("Unexpected DuckDB output");
  }
  if (depth || quoted || last === undefined) throw new Error("Incomplete DuckDB JSON output");
  return last;
}

function runDuckdb(executable, sql, root, tag) {
  const file = path.join(root, tag + ".sql");
  fs.writeFileSync(file, sql);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ["-json", ":memory:", "-f", file], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "",
      stderr = "";
    const stopChild = () => child.kill();
    process.once("SIGINT", stopChild);
    process.once("SIGTERM", stopChild);
    child.stdout.on("data", (x) => {
      stdout += x;
    });
    child.stderr.on("data", (x) => {
      stderr += x;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      process.removeListener("SIGINT", stopChild);
      process.removeListener("SIGTERM", stopChild);
      fs.writeFileSync(path.join(root, tag + ".stderr.log"), stderr);
      if (code !== 0) reject(new Error(`DuckDB exited ${code}: ${stderr.slice(-3000)}`));
      else {
        try {
          resolve(parseDuckdbJson(stdout));
        } catch (e) {
          reject(e);
        }
      }
    });
  });
}

async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function* committedChunks(root, total) {
  const fd = fs.openSync(path.join(root, "observations.csv.deflate"), "r");
  let offset = 0,
    lastChange = Date.now(),
    lastCommitted = 0;
  try {
    while (true) {
      const receipt = JSON.parse(fs.readFileSync(path.join(root, "download.json")));
      if (receipt.completed_bytes !== lastCommitted) {
        lastCommitted = receipt.completed_bytes;
        lastChange = Date.now();
      }
      if (offset < receipt.completed_bytes) {
        const chunk = Buffer.alloc(Math.min(1024 * 1024, receipt.completed_bytes - offset));
        if (fs.readSync(fd, chunk, 0, chunk.length, offset) !== chunk.length)
          throw new Error("Committed input truncated");
        offset += chunk.length;
        yield chunk;
      } else if (offset === total && receipt.completed_at) return;
      else {
        if (Date.now() - lastChange > 5 * 60 * 1000)
          throw new Error("Source download stalled; build can resume");
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

async function build(root, follow = false) {
  const source = JSON.parse(fs.readFileSync(path.join(root, "source.json")));
  const downloadReceipt = JSON.parse(fs.readFileSync(path.join(root, "download.json")));
  const entry = source.entries.find((e) => e.name === "observations.csv");
  if (
    (!follow &&
      (!downloadReceipt.completed_at ||
        downloadReceipt.completed_bytes !== entry.compressed_bytes)) ||
    downloadReceipt.source_etag !== source.etag
  )
    throw new Error("Source download incomplete");
  const policy = JSON.parse(fs.readFileSync("config/inat-us-baseline.json"));
  const eml = fs.readFileSync(path.join(root, "eml.xml"), "utf8");
  for (const name of ["eml.xml", "meta.xml"]) {
    if (
      zlib.crc32(fs.readFileSync(path.join(root, name))) !==
      source.entries.find((e) => e.name === name)?.crc32
    )
      throw new Error("Source metadata integrity failed");
  }
  const cutoff = eml.match(
    /Created on or before (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d{2})(\d{2})/
  );
  if (!cutoff) throw new Error("Cannot establish source creation cutoff");
  const cutoffIso = new Date(`${cutoff[1]}T${cutoff[2]}${cutoff[3]}:${cutoff[4]}`).toISOString();
  if (cutoffIso >= policy.created_end_exclusive)
    throw new Error("Source extends past baseline cutoff without per-record creation dates");
  const stage = path.join(root, "parquet");
  fs.mkdirSync(stage, { recursive: true });
  const executable = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
  const file = path.join(root, "observations.csv.deflate");
  if (!follow && fs.statSync(file).size !== entry.compressed_bytes)
    throw new Error("Source size mismatch");
  const policyHash = crypto.createHash("sha256").update(JSON.stringify(policy)).digest("hex");
  const receiptFile = path.join(root, "build.json");
  const receipt = fs.existsSync(receiptFile)
    ? JSON.parse(fs.readFileSync(receiptFile))
    : {
        schema_version: "gridwild.gbif-us-refresh.v1",
        source_etag: source.etag,
        transform_version: 1,
        policy_sha256: policyHash,
        source_created_cutoff_inclusive: cutoffIso,
        baseline_created_end_exclusive: policy.created_end_exclusive,
        started_at: new Date().toISOString(),
        batches: [],
        policy: {
          accuracy_minimum_inclusive: 0,
          accuracy_maximum_exclusive: 30,
          unknown_accuracy: "exclude",
          information_withheld: "exclude",
          states: policy.states,
          genus_required: false,
          media_required: false
        },
        caveats: [
          "Publisher Research Grade feed prepared for GBIF, not a GBIF interpreted occurrence download.",
          "No per-record creation timestamp or observation UUID is supplied by this feed.",
          "Snapshot contents can change while assembled; cutoff describes upload eligibility.",
          "Direct iNaturalist catch-up and licensing gaps must be reconciled separately."
        ]
      };
  if (
    receipt.source_etag !== source.etag ||
    receipt.policy_sha256 !== policyHash ||
    receipt.transform_version !== 1
  )
    throw new Error("Build belongs to another snapshot or policy");
  let crc = 0,
    expanded = 0,
    compressed = 0,
    index = 0,
    lastProgress = Date.now();
  const compressedHash = crypto.createHash("sha256");
  const input = follow
    ? Readable.from(committedChunks(root, entry.compressed_bytes))
    : fs.createReadStream(file, { highWaterMark: 1024 * 1024 });
  input.on("data", (chunk) => {
    compressedHash.update(chunk);
    compressed += chunk.length;
  });
  const inflated = input.pipe(zlib.createInflateRaw({ chunkSize: 1024 * 1024 }));
  input.on("error", (error) => inflated.destroy(error));
  inflated.on("data", (chunk) => {
    crc = zlib.crc32(chunk, crc);
    expanded += chunk.length;
  });
  const iterator = csvBatches(inflated)[Symbol.asyncIterator]();
  try {
    let next = await iterator.next();
    while (!next.done) {
      const batch = next.value;
      // Inflate the next bounded batch while DuckDB processes this one.
      const following = iterator.next();
      following.catch(() => {});
      const tag = "batch-" + String(index).padStart(4, "0");
      const csv = path.join(root, tag + ".csv");
      const parquet = path.join(stage, tag + ".parquet");
      const batchHash = crypto
        .createHash("sha256")
        .update(batch.header)
        .update(batch.data)
        .digest("hex");
      const prior = receipt.batches[index];
      if (prior) {
        if (prior.csv_sha256 !== batchHash || (await hashFile(parquet)) !== prior.parquet_sha256)
          throw new Error(`Resume integrity failed for ${tag}`);
      } else {
        if (fs.statfsSync(root).bavail * fs.statfsSync(root).bsize < 3e9)
          throw new Error("Build stopped before disk reserve dropped below 3 GB");
        fs.writeFileSync(csv, batch.header);
        fs.appendFileSync(csv, batch.data);
        const partial = parquet + ".partial";
        const rows = await runDuckdb(executable, batchSql(csv, partial, policy), root, tag);
        if (rows.some((r) => r.bad_identity))
          throw new Error(`Unexpected observation identity in ${tag}`);
        fs.renameSync(partial, parquet);
        const saved = {
          tag,
          csv_bytes: batch.header.length + batch.data.length,
          csv_sha256: batchHash,
          parquet_bytes: fs.statSync(parquet).size,
          parquet_sha256: await hashFile(parquet),
          rows,
          completed_at: new Date().toISOString()
        };
        receipt.batches.push(saved);
        writeJson(receiptFile, receipt);
        // The only deleted file is this script's exact, successfully processed CSV scratch batch.
        fs.unlinkSync(csv);
      }
      index++;
      if (Date.now() - lastProgress > 15000) {
        console.log(
          JSON.stringify({
            stage: "import",
            batches: index,
            compressed_bytes: compressed,
            percent: +((compressed / entry.compressed_bytes) * 100).toFixed(1),
            expanded_bytes: expanded
          })
        );
        lastProgress = Date.now();
      }
      next = await following;
    }
  } finally {
    input.destroy();
    inflated.destroy();
  }
  if (crc !== entry.crc32 || expanded !== entry.bytes || compressed !== entry.compressed_bytes)
    throw new Error("Observation source ZIP CRC32 or byte-count integrity failed");
  if (index !== receipt.batches.length) throw new Error("Unexpected saved batch count");
  const verified = await runDuckdb(
    executable,
    `SET threads=4; SET memory_limit='4GB';
SELECT COUNT(*) AS records, COUNT(DISTINCT source_observation_id) AS distinct_ids,
 COUNT(DISTINCT state_province) AS states,
 MIN(coordinate_uncertainty_m) AS minimum_accuracy, MAX(coordinate_uncertainty_m) AS maximum_accuracy,
 MIN(TRY_CAST(source_observation_id AS BIGINT)) AS minimum_id,
 MAX(TRY_CAST(source_observation_id AS BIGINT)) AS maximum_id
 FROM read_parquet(${sqlString(path.join(stage, "*.parquet"))});`,
    root,
    "verify"
  );
  const eligible = receipt.batches.reduce(
    (n, b) => n + b.rows.reduce((m, r) => m + (r.status === "eligible" ? r.records : 0), 0),
    0
  );
  if (
    verified[0].records !== eligible ||
    verified[0].distinct_ids !== eligible ||
    verified[0].states !== 51
  )
    throw new Error("National identity or coverage verification failed");
  receipt.source_expanded_bytes = expanded;
  receipt.source_crc32 = crc;
  receipt.source_compressed_sha256 = compressedHash.digest("hex");
  receipt.verification = verified[0];
  receipt.completed_at = new Date().toISOString();
  writeJson(receiptFile, receipt);
  console.log(
    JSON.stringify({ stage: "verified", ...verified[0], completed_at: receipt.completed_at })
  );
}

async function main() {
  const rootArg = process.argv.indexOf("--root");
  const root = path.resolve(rootArg >= 0 ? process.argv[rootArg + 1] : ".netlify/gbif-us-refresh");
  if (process.argv.includes("--inspect")) await inspectSource(root);
  else if (process.argv.includes("--download")) await download(root);
  else if (process.argv.includes("--build"))
    await build(root, process.argv.includes("--follow-download"));
  else throw new Error("Specify --inspect, --download or --build");
}

if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = {
  download,
  build,
  writeJson,
  csvBatches,
  batchSql,
  runDuckdb,
  committedChunks,
  parseDuckdbJson
};
