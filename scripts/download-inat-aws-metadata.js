// Download only iNaturalist's three core metadata files. No photo objects or
// photo metadata are fetched. Range checkpoints survive shutdown/network loss.
const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { range } = require("./gbif-publisher-archive");
const { writeJson } = require("./refresh-gbif-us");

const FILES = {
  "observations.csv.gz": [
    "observation_uuid",
    "observer_id",
    "latitude",
    "longitude",
    "positional_accuracy",
    "taxon_id",
    "quality_grade",
    "observed_on"
  ],
  "taxa.csv.gz": ["taxon_id", "ancestry", "rank", "name", "active"],
  "observers.csv.gz": ["observer_id", "login", "name"]
};

function head(name) {
  return new Promise((resolve, reject) => {
    const url = "https://inaturalist-open-data.s3.amazonaws.com/" + name;
    const req = https.request(
      url,
      { method: "HEAD", headers: { "Accept-Encoding": "identity" } },
      (res) => {
        res.resume();
        const bytes = Number(res.headers["content-length"]);
        if (
          res.statusCode !== 200 ||
          !res.headers.etag ||
          !Number.isSafeInteger(bytes) ||
          bytes < 1
        )
          return reject(new Error(`Cannot identify ${name}: HTTP ${res.statusCode}`));
        resolve({
          name,
          url,
          bytes,
          etag: res.headers.etag,
          last_modified: res.headers["last-modified"]
        });
      }
    );
    req.setTimeout(60000, () => req.destroy(new Error("Snapshot HEAD timed out")));
    req.on("error", reject);
    req.end();
  });
}

async function discover(root) {
  fs.mkdirSync(root, { recursive: true });
  const files = await Promise.all(Object.keys(FILES).map(head));
  const file = path.join(root, "source.json");
  if (fs.existsSync(file)) {
    const old = JSON.parse(fs.readFileSync(file));
    if (
      files.some(
        (f) => !old.files.some((o) => o.name === f.name && o.etag === f.etag && o.bytes === f.bytes)
      )
    )
      throw new Error(
        "The source snapshot changed; choose a new --out directory to preserve the banked version"
      );
    return old;
  }
  const source = {
    schema_version: "gridwild.inat-aws-source.v1",
    inspected_at: new Date().toISOString(),
    files,
    photo_downloads: false,
    photo_metadata_downloaded: false,
    note: "Public monthly metadata objects, pinned individually by ETag. Last-Modified is not an exact observation creation cutoff."
  };
  writeJson(file, source);
  return source;
}

async function verifyGzip(file, name) {
  if (!FILES[name]) throw new Error("Unexpected metadata filename");
  const input = fs.createReadStream(file),
    decoded = input.pipe(zlib.createGunzip());
  input.on("error", (error) => decoded.destroy(error));
  let expanded = 0,
    header = Buffer.alloc(0),
    columns;
  try {
    for await (const chunk of decoded) {
      expanded += chunk.length;
      if (!columns) {
        const end = chunk.indexOf(10);
        header = Buffer.concat([header, end >= 0 ? chunk.subarray(0, end) : chunk]);
        if (header.length > 65536) throw new Error("Unexpected metadata header length");
        if (end >= 0) {
          columns = header.toString("utf8").replace(/\r$/, "").split("\t");
          if (FILES[name].some((field) => !columns.includes(field)))
            throw new Error(`Missing required columns in ${name}: ${columns.join(",")}`);
        }
      }
    }
  } finally {
    input.destroy();
    decoded.destroy();
  }
  if (!columns || !expanded) throw new Error("Empty or invalid gzip metadata");
  return { gzip_integrity_verified: true, expanded_bytes: expanded, columns };
}

async function downloadObject(root, source, fetchRange = range, chunkBytes = 64 * 1024 * 1024) {
  if (!FILES[source.name]) throw new Error("Only core metadata filenames are allowed");
  const destination = path.join(root, source.name),
    partial = destination + ".partial";
  const receiptFile = destination + ".receipt.json";
  const receipt = fs.existsSync(receiptFile)
    ? JSON.parse(fs.readFileSync(receiptFile))
    : {
        schema_version: "gridwild.inat-aws-download.v1",
        source,
        started_at: new Date().toISOString(),
        completed_bytes: 0,
        chunks: [],
        status: "downloading"
      };
  if (
    receipt.source.etag !== source.etag ||
    receipt.source.bytes !== source.bytes ||
    receipt.source.url !== source.url
  )
    throw new Error("Snapshot receipt mismatch");
  const alreadyFinal = fs.existsSync(destination);
  if (alreadyFinal && receipt.completed_bytes !== source.bytes)
    throw new Error("Unexpected final metadata file");
  const working = alreadyFinal ? destination : partial;
  const fd = fs.openSync(working, fs.existsSync(working) ? "r+" : "wx+");
  const hash = crypto.createHash("sha256");
  try {
    if (fs.fstatSync(fd).size < receipt.completed_bytes)
      throw new Error("Banked metadata was truncated");
    if (!alreadyFinal) fs.ftruncateSync(fd, receipt.completed_bytes);
    let offset = 0;
    for (const chunk of receipt.chunks) {
      if (chunk.offset !== offset) throw new Error("Noncontiguous metadata receipt");
      const data = Buffer.alloc(chunk.bytes);
      if (
        fs.readSync(fd, data, 0, data.length, offset) !== data.length ||
        crypto.createHash("sha256").update(data).digest("hex") !== chunk.sha256
      )
        throw new Error("Metadata chunk checksum mismatch");
      hash.update(data);
      offset += data.length;
    }
    if (offset !== receipt.completed_bytes) throw new Error("Metadata receipt size mismatch");
    const stat = fs.statfsSync(root);
    if (stat.bavail * stat.bsize < source.bytes - offset + 10e9)
      throw new Error("Insufficient space; preserve 10 GB reserve");
    while (offset < source.bytes) {
      const size = Math.min(chunkBytes, source.bytes - offset);
      let data;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          const chunks = [];
          for await (const b of await fetchRange(source, offset, offset + size - 1)) chunks.push(b);
          data = Buffer.concat(chunks);
          if (data.length !== size) throw new Error("Truncated metadata range");
          break;
        } catch (error) {
          if ([206, 403, 404, 412, 416].includes(error.httpStatus) || attempt === 4) throw error;
          await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
        }
      }
      let written = 0;
      while (written < data.length)
        written += fs.writeSync(fd, data, written, data.length - written, offset + written);
      fs.fsyncSync(fd);
      hash.update(data);
      receipt.chunks.push({
        offset,
        bytes: size,
        sha256: crypto.createHash("sha256").update(data).digest("hex")
      });
      offset += size;
      receipt.completed_bytes = offset;
      receipt.updated_at = new Date().toISOString();
      writeJson(receiptFile, receipt);
      if (receipt.chunks.length % 8 === 0 || offset === source.bytes)
        console.log(
          JSON.stringify({
            stage: "download",
            file: source.name,
            bytes: offset,
            total: source.bytes,
            percent: +((offset / source.bytes) * 100).toFixed(1)
          })
        );
    }
    receipt.sha256 = hash.digest("hex");
    if (receipt.verified_sha256 && receipt.verified_sha256 !== receipt.sha256)
      throw new Error("Verified metadata changed");
    receipt.download_completed_at ||= new Date().toISOString();
    receipt.status = "downloaded_verifying_gzip";
    writeJson(receiptFile, receipt);
  } finally {
    fs.closeSync(fd);
  }
  console.log(JSON.stringify({ stage: "verifying-gzip", file: source.name }));
  Object.assign(receipt, await verifyGzip(working, source.name));
  if (!alreadyFinal) fs.renameSync(working, destination);
  receipt.verified_sha256 = receipt.sha256;
  receipt.status = "verified";
  receipt.verified_at = new Date().toISOString();
  receipt.file_bytes = fs.statSync(destination).size;
  if (receipt.file_bytes !== source.bytes) throw new Error("Final metadata size mismatch");
  writeJson(receiptFile, receipt);
  console.log(
    JSON.stringify({
      stage: "verified",
      file: source.name,
      bytes: receipt.file_bytes,
      expanded_bytes: receipt.expanded_bytes
    })
  );
  return receipt;
}

async function main() {
  const index = process.argv.indexOf("--out");
  const root = path.resolve(index >= 0 ? process.argv[index + 1] : ".netlify/inat-aws-refresh");
  const source = await discover(root);
  console.log(
    JSON.stringify({
      stage: "source-identified",
      files: source.files,
      total_bytes: source.files.reduce((n, f) => n + f.bytes, 0)
    })
  );
  const receipts = [];
  // Finish the small reference tables first, then the large observation table.
  for (const name of ["taxa.csv.gz", "observers.csv.gz", "observations.csv.gz"])
    receipts.push(
      await downloadObject(
        root,
        source.files.find((f) => f.name === name)
      )
    );
  const report = {
    schema_version: "gridwild.inat-aws-banked.v1",
    status: "downloaded_verified_not_imported",
    completed_at: new Date().toISOString(),
    source,
    total_compressed_bytes: receipts.reduce((n, r) => n + r.file_bytes, 0),
    files: receipts.map(({ source, file_bytes, sha256, expanded_bytes, columns, verified_at }) => ({
      name: source.name,
      file_bytes,
      sha256,
      expanded_bytes,
      columns,
      verified_at
    })),
    observation_photos_downloaded: false,
    national_import_complete: false,
    live_heat_changed: false
  };
  writeJson(path.join(root, "complete.json"), report);
  console.log(
    JSON.stringify({
      stage: "complete",
      total_bytes: report.total_compressed_bytes,
      completed_at: report.completed_at
    })
  );
}

if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { downloadObject, verifyGzip, FILES };
