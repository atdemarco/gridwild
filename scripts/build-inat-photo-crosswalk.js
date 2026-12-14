// Photo identifiers are metadata only. No image URLs are opened by this script.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { range } = require("./gbif-publisher-archive");
const { writeJson, runDuckdb } = require("./refresh-gbif-us");
const EXE = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
const str = (x) => "'" + String(x).replaceAll("\\", "/").replaceAll("'", "''") + "'";
const GZIP_HEADER = Buffer.from("1f8b0800000000000003", "hex");

async function bankMedia(root, source, fetchRange = range, chunkBytes = 64 * 1024 * 1024) {
  fs.mkdirSync(root, { recursive: true });
  const entry = source.entries.find((e) => e.name === "media.csv");
  if (!entry || entry.method !== 8) throw Error("Expected compressed metadata member");
  const final = path.join(root, "gbif-media.csv.gz"),
    partial = final + ".partial",
    receiptFile = path.join(root, "gbif-media-download.json");
  const r = fs.existsSync(receiptFile)
    ? JSON.parse(fs.readFileSync(receiptFile))
    : {
        source_etag: source.etag,
        entry,
        completed_bytes: 0,
        chunks: [],
        started_at: new Date().toISOString()
      };
  if (r.source_etag !== source.etag || r.entry.crc32 !== entry.crc32)
    throw Error("Media snapshot mismatch");
  if (r.completed_at && fs.existsSync(final)) {
    if (fs.statSync(final).size !== entry.compressed_bytes + 18)
      throw Error("Banked metadata size mismatch");
    return r;
  }
  if (r.cache_release && !fs.existsSync(final))
    throw Error(
      "Intermediate media cache was released after verified indexing. Reuse gbif-photo-ids.parquet; --download is not needed to resume matching."
    );
  const fd = fs.openSync(partial, fs.existsSync(partial) ? "r+" : "wx+");
  const hash = crypto.createHash("sha256").update(GZIP_HEADER);
  try {
    if (r.completed_bytes === 0) fs.writeSync(fd, GZIP_HEADER, 0, 10, 0);
    if (fs.fstatSync(fd).size < 10 + r.completed_bytes) throw Error("Metadata member truncated");
    fs.ftruncateSync(fd, 10 + r.completed_bytes);
    let offset = 0;
    for (const c of r.chunks) {
      if (c.offset !== offset) throw Error("Noncontiguous metadata chunks");
      const b = Buffer.alloc(c.bytes);
      if (
        fs.readSync(fd, b, 0, b.length, 10 + offset) !== b.length ||
        crypto.createHash("sha256").update(b).digest("hex") !== c.sha256
      )
        throw Error("Metadata member checksum mismatch");
      hash.update(b);
      offset += b.length;
    }
    if (offset !== r.completed_bytes) throw Error("Metadata receipt size mismatch");
    const free = fs.statfsSync(root);
    if (free.bavail * free.bsize < entry.compressed_bytes - offset + 10e9)
      throw Error("Not enough space for metadata plus 10 GB reserve");
    while (offset < entry.compressed_bytes) {
      const n = Math.min(chunkBytes, entry.compressed_bytes - offset),
        parts = [];
      for await (const b of await fetchRange(
        source,
        entry.start + offset,
        entry.start + offset + n - 1
      ))
        parts.push(b);
      const data = Buffer.concat(parts);
      if (data.length !== n) throw Error("Truncated metadata response");
      let written = 0;
      while (written < data.length)
        written += fs.writeSync(fd, data, written, data.length - written, 10 + offset + written);
      fs.fsyncSync(fd);
      hash.update(data);
      r.chunks.push({
        offset,
        bytes: n,
        sha256: crypto.createHash("sha256").update(data).digest("hex")
      });
      offset += n;
      r.completed_bytes = offset;
      r.updated_at = new Date().toISOString();
      writeJson(receiptFile, r);
      if (r.chunks.length % 8 === 0 || offset === entry.compressed_bytes)
        console.log(
          JSON.stringify({
            stage: "media-metadata-download",
            percent: +((100 * offset) / entry.compressed_bytes).toFixed(1),
            bytes: offset
          })
        );
    }
    const footer = Buffer.alloc(8);
    footer.writeUInt32LE(entry.crc32, 0);
    footer.writeUInt32LE(entry.bytes % 0x100000000, 4);
    fs.writeSync(fd, footer, 0, 8, 10 + offset);
    fs.fsyncSync(fd);
    hash.update(footer);
    r.sha256 = hash.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(partial, final);
  r.completed_at = new Date().toISOString();
  r.file_bytes = fs.statSync(final).size;
  r.note =
    "ZIP DEFLATE payload wrapped as gzip with the original ZIP CRC32 and expanded length; image files are not downloaded.";
  writeJson(receiptFile, r);
  return r;
}

function gbifIndexSql(root, gbifGlob) {
  return `SET threads=2; SET memory_limit='3GB'; SET preserve_insertion_order=false;
SET temp_directory=${str(path.join(root, "photo-temp"))};SET max_temp_directory_size='6GB';
CREATE TEMP TABLE ids AS SELECT TRY_CAST(source_observation_id AS BIGINT) AS observation_id FROM read_parquet(${str(gbifGlob)});
COPY (SELECT DISTINCT g.observation_id,TRY_CAST(m.catalogNumber AS BIGINT) AS photo_id
 FROM read_csv(${str(path.join(root, "gbif-media.csv.gz"))},header=true,all_varchar=true,ignore_errors=false,max_line_size=4194304) m
 JOIN ids g ON TRY_CAST(m.id AS BIGINT)=g.observation_id
 WHERE m.type='StillImage' AND m.format LIKE 'image/%' AND TRY_CAST(m.catalogNumber AS BIGINT)>0)
 TO ${str(path.join(root, "gbif-photo-ids.parquet.partial"))} (FORMAT PARQUET,COMPRESSION ZSTD);
SELECT COUNT(*) AS photo_associations,COUNT(DISTINCT observation_id) AS observations_with_photo,
COUNT(DISTINCT photo_id) AS distinct_photos FROM read_parquet(${str(path.join(root, "gbif-photo-ids.parquet.partial"))});`;
}

function awsMatchSql(root, remote, etag) {
  return `LOAD httpfs;SET threads=2;SET memory_limit='3GB'; SET preserve_insertion_order=false;
SET enable_external_file_cache=false;SET http_timeout=120;SET http_retries=2;
SET temp_directory=${str(path.join(root, "photo-temp"))};SET max_temp_directory_size='6GB';
CREATE SECRET pinned_photo_metadata(TYPE HTTP,SCOPE ${str(remote)},EXTRA_HTTP_HEADERS MAP {'If-Match':${str(etag)},'Accept-Encoding':'identity'});
CREATE TEMP TABLE targets AS SELECT DISTINCT photo_id FROM read_parquet(${str(path.join(root, "gbif-photo-ids.parquet"))});
COPY (SELECT DISTINCT TRY_CAST(p.photo_id AS BIGINT) AS photo_id,LOWER(p.observation_uuid) AS observation_uuid
 FROM read_csv(${str(remote)},delim='\\t',quote='',escape='',header=true,all_varchar=true,
 nullstr=['','\\N'],ignore_errors=false,sample_size=20480,max_line_size=4194304) p
 SEMI JOIN targets t ON TRY_CAST(p.photo_id AS BIGINT)=t.photo_id
 WHERE regexp_full_match(COALESCE(p.observation_uuid,''),'[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12}'))
 TO ${str(path.join(root, "aws-photo-uuids.parquet.partial"))} (FORMAT PARQUET,COMPRESSION ZSTD);
SELECT COUNT(*) AS photo_associations,COUNT(DISTINCT photo_id) AS matched_photos,
 COUNT(DISTINCT observation_uuid) AS observation_uuids FROM read_parquet(${str(path.join(root, "aws-photo-uuids.parquet.partial"))});`;
}

function crosswalkSql(root) {
  return `SET threads=2;SET memory_limit='3GB'; SET preserve_insertion_order=false;
SET temp_directory=${str(path.join(root, "photo-temp"))};SET max_temp_directory_size='6GB';
CREATE TEMP TABLE candidates AS SELECT DISTINCT g.observation_id,a.observation_uuid
 FROM read_parquet(${str(path.join(root, "gbif-photo-ids.parquet"))}) g
 JOIN read_parquet(${str(path.join(root, "aws-photo-uuids.parquet"))}) a USING(photo_id);
CREATE TEMP TABLE one_id AS SELECT observation_id,any_value(observation_uuid) AS observation_uuid
 FROM candidates GROUP BY observation_id HAVING COUNT(*)=1;
COPY (SELECT i.* FROM one_id i JOIN(SELECT observation_uuid FROM candidates GROUP BY observation_uuid HAVING COUNT(*)=1) u USING(observation_uuid))
 TO ${str(path.join(root, "observation-crosswalk.parquet.partial"))} (FORMAT PARQUET,COMPRESSION ZSTD);
SELECT (SELECT COUNT(*) FROM candidates) AS candidate_pairs,
 COUNT(*) AS mapped_ids,COUNT(DISTINCT observation_id) AS distinct_ids,COUNT(DISTINCT observation_uuid) AS distinct_uuids
 FROM read_parquet(${str(path.join(root, "observation-crosswalk.parquet.partial"))});`;
}

async function stage(root, name, query, partial, final) {
  const done = path.join(root, name + ".json");
  if (fs.existsSync(done)) {
    const r = JSON.parse(fs.readFileSync(done));
    const file = path.join(root, r.file);
    if (!fs.existsSync(file) || fs.statSync(file).size !== r.bytes)
      throw Error("Invalid completed stage: " + name);
    return r;
  }
  console.log(JSON.stringify({ stage: name + "-started", at: new Date().toISOString() }));
  const rows = await runDuckdb(EXE, query, root, name);
  fs.renameSync(path.join(root, partial), path.join(root, final));
  const report = {
    completed_at: new Date().toISOString(),
    rows,
    file: final,
    bytes: fs.statSync(path.join(root, final)).size
  };
  writeJson(done, report);
  console.log(JSON.stringify({ stage: name + "-complete", rows }));
  return report;
}

async function main() {
  const root = path.resolve(".netlify/usa-biodiversity"),
    source = JSON.parse(fs.readFileSync(".netlify/gbif-us-refresh/source.json"));
  if (process.argv.includes("--download")) {
    const r = await bankMedia(root, source);
    console.log(JSON.stringify({ stage: "media-metadata-banked", bytes: r.file_bytes }));
    return;
  }
  if (process.argv.includes("--probe")) {
    const s = JSON.parse(
      fs.readFileSync(".netlify/biodiversity-audit/aws-candidate-check.json")
    ).files.find((f) => f.url.endsWith("/photos.csv.gz"));
    const rows = await runDuckdb(
      EXE,
      `LOAD httpfs;SET enable_external_file_cache=false;SET http_timeout=120;
     CREATE SECRET pinned_probe(TYPE HTTP,SCOPE ${str(s.url)},EXTRA_HTTP_HEADERS MAP {'If-Match':${str(s.etag)},'Accept-Encoding':'identity'});
     SELECT photo_id,observation_uuid FROM read_csv(${str(s.url)},delim='\\t',quote='',escape='',header=true,all_varchar=true,sample_size=1) LIMIT 1;`,
      root,
      "photo-http-probe"
    );
    console.log(
      JSON.stringify({
        stage: "photo-metadata-probe",
        records: rows.length,
        columns: Object.keys(rows[0] || {})
      })
    );
    return;
  }
  const gbif = JSON.parse(fs.readFileSync(".netlify/gbif-us-refresh/build.json"));
  if (!gbif.completed_at) throw Error("Finish GBIF US import before the photo crosswalk");
  if (process.argv.includes("--gbif-index"))
    await stage(
      root,
      "gbif-photo-index",
      gbifIndexSql(root, path.resolve(".netlify/gbif-us-refresh/parquet/*.parquet")),
      "gbif-photo-ids.parquet.partial",
      "gbif-photo-ids.parquet"
    );
  else if (process.argv.includes("--aws-match")) {
    const snapshot = JSON.parse(
      fs.readFileSync(".netlify/biodiversity-audit/aws-candidate-check.json")
    ).files.find((f) => f.url.endsWith("/photos.csv.gz"));
    await stage(
      root,
      "aws-photo-matches",
      awsMatchSql(root, snapshot.url, snapshot.etag),
      "aws-photo-uuids.parquet.partial",
      "aws-photo-uuids.parquet"
    );
    const mapped = await stage(
      root,
      "photo-crosswalk",
      crosswalkSql(root),
      "observation-crosswalk.parquet.partial",
      "observation-crosswalk.parquet"
    );
    const r = mapped.rows[0];
    if (r.mapped_ids !== r.distinct_ids || r.mapped_ids !== r.distinct_uuids)
      throw Error("Ambiguous observation identity");
  } else throw Error("Specify --download, --gbif-index or --aws-match");
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { bankMedia, crosswalkSql, awsMatchSql };
