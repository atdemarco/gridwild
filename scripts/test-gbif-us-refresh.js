const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { csvBatches, batchSql, runDuckdb, download } = require("./refresh-gbif-us");
const { centralEntries } = require("./gbif-publisher-archive");
const policy = require("../config/inat-us-baseline.json");
const fixtureRoot = () => {
  const root = path.resolve(".netlify/gbif-us-refresh-tests", crypto.randomUUID());
  fs.mkdirSync(root, { recursive: true });
  return root;
};

test("CSV boundaries preserve UTF8, quoted newlines and escaped quotes across every byte", async () => {
  const csv = Buffer.from('id,name\r\n1,"a\n雪"\r\n2,"a""b"\r\n3,last');
  const batches = [];
  for await (const b of csvBatches(Readable.from([...csv].map((x) => Buffer.from([x]))), 3))
    batches.push(b);
  assert.equal(
    Buffer.concat([batches[0].header, ...batches.map((x) => x.data)]).toString(),
    csv.toString()
  );
  assert.equal(batches.length, 3);
  await assert.rejects(async () => {
    for await (const b of csvBatches(Readable.from([Buffer.from('id,name\n1,"unfinished')])))
      void b;
  }, /Unclosed/);
});

test("ZIP64 directory uses 64-bit sizes and offsets for selected observation entries", () => {
  const name = Buffer.from("observations.csv"),
    extra = Buffer.alloc(28),
    header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50);
  header.writeUInt16LE(8, 10);
  for (const p of [20, 24, 42]) header.writeUInt32LE(0xffffffff, p);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt16LE(extra.length, 30);
  extra.writeUInt16LE(1, 0);
  extra.writeUInt16LE(24, 2);
  extra.writeBigUInt64LE(119000000000n, 4);
  extra.writeBigUInt64LE(23000000000n, 12);
  extra.writeBigUInt64LE(5000000000n, 20);
  const [entry] = centralEntries(Buffer.concat([header, name, extra]));
  assert.equal(entry.bytes, 119000000000);
  assert.equal(entry.compressed_bytes, 23000000000);
  assert.equal(entry.offset, 5000000000);
  assert.equal(entry.name, "observations.csv");
});

test("download resumes at committed offsets without overwriting existing bytes", async () => {
  const root = fixtureRoot(),
    old = Buffer.from("previous"),
    remaining = Buffer.from("new-data");
  const all = Buffer.concat([old, remaining]);
  const entry = {
    name: "observations.csv",
    method: 8,
    start: 100,
    crc32: 123,
    compressed_bytes: all.length
  };
  fs.writeFileSync(
    path.join(root, "source.json"),
    JSON.stringify({ etag: "test", entries: [entry] })
  );
  fs.writeFileSync(
    path.join(root, "observations.csv.deflate"),
    Buffer.concat([old, Buffer.from("uncommitted")])
  );
  fs.writeFileSync(
    path.join(root, "download.json"),
    JSON.stringify({
      source_etag: "test",
      entry,
      completed_bytes: old.length,
      chunks: [
        {
          offset: 0,
          bytes: old.length,
          sha256: crypto.createHash("sha256").update(old).digest("hex")
        }
      ]
    })
  );
  await download(root, async (source, start, end) => {
    assert.equal(start, 100 + old.length);
    assert.equal(end, 100 + all.length - 1);
    return Readable.from([remaining]);
  });
  assert.deepEqual(fs.readFileSync(path.join(root, "observations.csv.deflate")), all);
  fs.writeFileSync(path.join(root, "observations.csv.deflate"), Buffer.from("corrupted-payload"));
  await assert.rejects(download(root), /checksum/);
});

test("native importer enforces strict precision/privacy, preserves high-rank records and rejects malformed CSV", async () => {
  const exe = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe";
  if (!fs.existsSync(exe)) return;
  const root = fixtureRoot(),
    csv = path.join(root, "source.csv"),
    parquet = path.join(root, "out.parquet");
  const fd = fs.openSync(
    "C:/Users/ad1470/Desktop/gridwild/world/gbif-observations-dwca/observations.csv",
    "r"
  );
  const buffer = Buffer.alloc(4096);
  fs.readSync(fd, buffer);
  fs.closeSync(fd);
  const columns = buffer.toString().split(/\r?\n/)[0].split(",");
  const changes = [
    {},
    { coordinateUncertaintyInMeters: "0" },
    { coordinateUncertaintyInMeters: "30" },
    { coordinateUncertaintyInMeters: "" },
    { coordinateUncertaintyInMeters: "-1" },
    { informationWithheld: "Coordinates obscured" },
    { countryCode: "CA" },
    { decimalLatitude: "NaN" },
    { stateProvince: "Puerto Rico" },
    { coordinateUncertaintyInMeters: "NaN" },
    { coordinateUncertaintyInMeters: "31" },
    { license: "https://creativecommons.org/licenses/by-nc-nd/4.0/" }
  ];
  const quote = (x) => '"' + String(x ?? "").replaceAll('"', '""') + '"';
  const rows = changes.map((change, i) => {
    const row = {
      id: String(i + 1),
      catalogNumber: String(i + 1),
      countryCode: "US",
      stateProvince: "Maryland",
      decimalLatitude: "39",
      decimalLongitude: "-76",
      coordinateUncertaintyInMeters: "29.999",
      license: "https://creativecommons.org/publicdomain/zero/1.0/",
      inaturalistLogin: "observer",
      taxonRank: "kingdom",
      scientificName: "Animalia",
      recordedBy: 'A "name"\nwith newline',
      ...change
    };
    return columns.map((name) => quote(row[name])).join(",");
  });
  fs.writeFileSync(csv, columns.join(",") + "\n" + rows.join("\n") + "\n");
  const report = await runDuckdb(exe, batchSql(csv, parquet, policy), root, "import");
  assert.equal(
    report.reduce((n, r) => n + r.records, 0),
    changes.length
  );
  assert.equal(report.find((r) => r.status === "eligible").records, 3);
  assert.equal(report.find((r) => r.status === "eligible").unexpected_license, 1);
  assert.equal(report.find((r) => r.status === "exactly_30m").records, 1);
  assert.equal(report.find((r) => r.status === "unknown_accuracy").records, 2);
  const result = await runDuckdb(
    exe,
    `SELECT * FROM read_parquet('${parquet.replaceAll("\\", "/")}') ORDER BY source_observation_id`,
    root,
    "read"
  );
  assert.equal(result.length, 3);
  assert.equal(result[0].genus, null);
  assert.equal(result[0].canonical_observation_key, "inat:1");
  assert.equal(result[0].user_name, 'A "name"\nwith newline');
  assert.equal(result[0].uuid, null);
  fs.appendFileSync(csv, '"unterminated');
  await assert.rejects(
    runDuckdb(exe, batchSql(csv, path.join(root, "bad.parquet"), policy), root, "bad"),
    /DuckDB exited/
  );
});
