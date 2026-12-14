const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  zlib = require("node:zlib"),
  { Readable } = require("node:stream");
const { bankMedia, crosswalkSql } = require("./build-inat-photo-crosswalk"),
  { runDuckdb } = require("./refresh-gbif-us");
test("DuckDB result parsing supports multiple statements and quoted JSON brackets", () => {
  const { parseDuckdbJson } = require("./refresh-gbif-us");
  assert.deepEqual(parseDuckdbJson('[{"Success":true}]\n[{"name":"] [ \\\"","n":2}]\n'), [
    { name: '] [ "', n: 2 }
  ]);
  assert.throws(() => parseDuckdbJson("unexpected output"), /Unexpected/);
});
const rootOf = () => {
  const p = path.resolve(".netlify/photo-crosswalk-tests", crypto.randomUUID());
  fs.mkdirSync(p, { recursive: true });
  return p;
};
test("metadata-only ZIP member is banked as valid gzip without expanding it", async () => {
  const root = rootOf(),
    plain = Buffer.from("id,type,catalogNumber\n1,StillImage,123\n"),
    compressed = zlib.deflateRawSync(plain);
  const source = {
    etag: "test",
    entries: [
      {
        name: "media.csv",
        method: 8,
        start: 100,
        compressed_bytes: compressed.length,
        bytes: plain.length,
        crc32: zlib.crc32(plain)
      }
    ]
  };
  await bankMedia(
    root,
    source,
    async (s, start, end) => Readable.from([compressed.subarray(start - 100, end - 99)]),
    9
  );
  assert.deepEqual(zlib.gunzipSync(fs.readFileSync(path.join(root, "gbif-media.csv.gz"))), plain);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(root, "gbif-media-download.json"))).file_bytes,
    compressed.length + 18
  );
});
test("crosswalk excludes reused-photo ambiguities and many numeric IDs mapping to one UUID", async () => {
  const root = rootOf(),
    exe = "C:/Users/ad1470/Desktop/gridwild/world/duckdb.exe",
    q = (x) => "'" + x.replaceAll("\\", "/") + "'";
  await runDuckdb(
    exe,
    `COPY(SELECT * FROM(VALUES(1,11),(1,12),(2,21),(3,31),(4,41),(5,51),(6,61),(7,71))t(observation_id,photo_id)) TO ${q(path.join(root, "gbif-photo-ids.parquet"))}(FORMAT PARQUET);
 COPY(SELECT * FROM(VALUES(11,'a'),(12,'a'),(21,'b'),(21,'c'),(31,'d'),(41,'d'),(51,'e'),(61,'e'),(61,'f'),(71,'g'))t(photo_id,observation_uuid)) TO ${q(path.join(root, "aws-photo-uuids.parquet"))}(FORMAT PARQUET);SELECT 1;`,
    root,
    "fixture"
  );
  const result = await runDuckdb(exe, crosswalkSql(root), root, "crosswalk");
  assert.equal(result[0].mapped_ids, 2);
  const ids = await runDuckdb(
    exe,
    `SELECT observation_id FROM read_parquet(${q(path.join(root, "observation-crosswalk.parquet.partial"))}) ORDER BY observation_id`,
    root,
    "read"
  );
  assert.deepEqual(
    ids.map((x) => x.observation_id),
    [1, 7]
  );
});
