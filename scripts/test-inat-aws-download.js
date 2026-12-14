const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  zlib = require("node:zlib");
const { Readable } = require("node:stream");
const { downloadObject, verifyGzip } = require("./download-inat-aws-metadata");
const rootOf = () => {
  const dir = path.resolve(".netlify/inat-aws-download-tests", crypto.randomUUID());
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
test("metadata download resumes committed bytes, verifies gzip and never requests photo files", async () => {
  const root = rootOf(),
    name = "observers.csv.gz",
    csv = 'observer_id\tlogin\tname\n1\ttest\tA "name"\n',
    data = zlib.gzipSync(csv);
  const source = { name, url: "https://example.invalid/" + name, etag: "test", bytes: data.length };
  const prefix = data.subarray(0, 10),
    receipt = {
      source,
      completed_bytes: 10,
      chunks: [
        { offset: 0, bytes: 10, sha256: crypto.createHash("sha256").update(prefix).digest("hex") }
      ]
    };
  fs.writeFileSync(
    path.join(root, name + ".partial"),
    Buffer.concat([prefix, Buffer.from("uncommitted tail")])
  );
  fs.writeFileSync(path.join(root, name + ".receipt.json"), JSON.stringify(receipt));
  let requested = 0;
  const fetchRange = async (s, start, end) => {
    assert.equal(s.name, name);
    assert.ok(start >= 10);
    requested++;
    return Readable.from([data.subarray(start, end + 1)]);
  };
  const result = await downloadObject(root, source, fetchRange, 12);
  assert.ok(requested);
  assert.equal(result.status, "verified");
  assert.equal(result.expanded_bytes, Buffer.byteLength(csv));
  assert.deepEqual(fs.readFileSync(path.join(root, name)), data);
  assert.equal(fs.existsSync(path.join(root, name + ".partial")), false);
  const again = await downloadObject(root, source, async () => {
    throw Error("Unexpected network request");
  });
  assert.equal(again.sha256, result.sha256);
  await assert.rejects(downloadObject(root, { ...source, name: "photos.csv.gz" }), /Only core/);
});
test("invalid gzip or missing columns never receive verified status", async () => {
  const root = rootOf(),
    file = path.join(root, "bad.gz");
  const valid = zlib.gzipSync("observer_id\tlogin\tname\n1\tt\tTest\n");
  fs.writeFileSync(file, valid.subarray(0, valid.length - 3));
  await assert.rejects(verifyGzip(file, "observers.csv.gz"));
  fs.writeFileSync(file, zlib.gzipSync("id\tname\n1\tTest\n"));
  await assert.rejects(verifyGzip(file, "observers.csv.gz"), /Missing required/);
});
