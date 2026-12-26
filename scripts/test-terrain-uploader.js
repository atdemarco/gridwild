const test = require("node:test");
const assert = require("node:assert/strict");
const { crc32, deflateSync } = require("node:zlib");
const { retry, journal, store, upload, reconcile, parse } = require("./upload-terrain-r2");
const { Blob } = require("node:buffer");
const { decodePacked, groupAddress, groupPart } = require("../js/gw-here-relief");
const {
  inventory,
  tiles,
  pilotIndex,
  validatePNG,
  heights,
  encodeHeights,
  packGroup,
  members,
  groupRows
} = require("./terrain-release");
function chunk(name, payload) {
  const bytes = Buffer.alloc(12 + payload.length);
  bytes.writeUInt32BE(payload.length);
  bytes.write(name, 4);
  payload.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}
const png = Buffer.concat([
  Buffer.from("89504e470d0a1a0a", "hex"),
  chunk("IHDR", Buffer.from("00000100000001000802000000", "hex")),
  chunk("IDAT", deflateSync(Buffer.alloc(256 * 769))),
  chunk("IEND", Buffer.alloc(0))
]);
test("pilot and national staging are isolated and read-only by default", () => {
  assert(!parse([]).upload);
  assert(!parse(["--stage-us"]).upload);
  assert(!parse(["--upload"]).nation);
  assert.throws(() => parse(["--jobs", "0"]));
  assert.throws(() => parse(["--upload", "--verify", "--limit", "1"]));
  const pilot = inventory();
  assert.equal(new Set(tiles(pilot.rows)).size, 90);
  assert.deepEqual(JSON.parse(pilotIndex(pilot)).rows, pilot.rows);
  assert.throws(() => pilotIndex(inventory(true)));
  const packed = inventory(false, true);
  assert.equal(packed.prefix, "terrain/pilot-m1-v1/");
  assert.deepEqual(packed.rows, pilot.rows);
  assert.equal(JSON.parse(pilotIndex(packed)).unitsPerMetre, 1);
  assert.throws(() => pilotIndex(inventory(true, true)));
});
test("2x2 groups preserve all pilot samples exactly once, including sparse edges", async () => {
  const r = inventory(false, true, true);
  assert.equal(r.total, 40);
  assert.equal(r.tileCount, 90);
  assert.equal(JSON.parse(pilotIndex(r)).groupSize, 2);
  const seen = [];
  for (const key of tiles(r.groups)) {
    const parts = members(r, key);
    for (const [slot, file] of parts.entries()) {
      if (!file) continue;
      assert.deepEqual(groupAddress(file.slice(0, -4)), { path: key.slice(0, -4), slot });
      seen.push(file);
    }
  }
  assert.deepEqual(seen.sort(), Array.from(tiles(r.rows)).sort());
  const data = [1, 2, null, 4].map((v) => v && encodeHeights(new Int32Array(65536).fill(v * 256)));
  const packed = packGroup(data);
  for (let i = 0; i < 4; i++) {
    const blob = await groupPart(new Blob([packed]), i);
    if (i === 2) assert.equal(blob, null);
    else assert.equal((await decodePacked(blob))[0], i + 1);
  }
  await assert.rejects(groupPart(new Blob([packed.subarray(0, -1)]), 0));
  packed[0] ^= 1;
  await assert.rejects(groupPart(new Blob([packed]), 0));
  assert(!parse(["--groups", "--stage-us"]).upload);
  assert.throws(() => pilotIndex(inventory(true, true, true)));
});
test("reject incomplete or corrupt tiles", () => {
  validatePNG(png);
  assert.throws(() => validatePNG(png.subarray(0, -12)));
  const bad = Buffer.from(png);
  bad[44] ^= 1;
  assert.throws(() => validatePNG(bad), /CRC/);
});
test("integer elevations preserve signed samples and row boundaries within half a metre", async () => {
  const src = heights(png);
  assert.equal(src[0], -8388608);
  for (let i = 1; i < src.length; i++) src[i] = ((i * 38191) % 16777216) - 8388608;
  for (const units of [1, 10]) {
    const packed = encodeHeights(src, units);
    const values = await decodePacked(new Blob([packed]), units);
    for (let i = 0; i < src.length; i++)
      assert.equal(values[i], Math.fround(Math.round((src[i] * units) / 256) / units));
    await assert.rejects(decodePacked(new Blob([packed]), units === 1 ? 10 : 1));
    await assert.rejects(decodePacked(new Blob([packed.subarray(0, -1)]), units));
    packed[0] ^= 2;
    await assert.rejects(decodePacked(new Blob([packed]), units));
  }
});
test("retry only transient failures and stop at six attempts", async () => {
  let calls = 0;
  const wait = async () => {};
  await assert.rejects(
    retry(() => {
      calls++;
      throw Object.assign(Error("busy"), { status: 503 });
    }, wait)
  );
  assert.equal(calls, 6);
  await assert.rejects(
    retry(() => {
      calls++;
      throw Object.assign(Error("forbidden"), { status: 403 });
    }, wait)
  );
  assert.equal(calls, 7);
  assert.equal(
    await retry(() => {
      if (calls++ === 7) throw Object.assign(Error(), { code: "ECONNRESET" });
      return 42;
    }, wait),
    42
  );
});
test("resume skips completed work, recovers an unjournaled PUT and refuses conflicts", async (t) => {
  const release = { prefix: "terrain/pilot-v1/", rows: { 11: { 50: [1, 4] } }, total: 4 };
  const db = journal(":memory:", release);
  t.after(() => db.close());
  const objects = new Map();
  const client = {
    async send({ input: p }) {
      if (p.Prefix) {
        const list = [...objects]
          .filter(([key]) => key.startsWith(p.Prefix))
          .map(([Key, o]) => ({ Key, ETag: o.ETag, Size: o.ContentLength }));
        return p.ContinuationToken
          ? { Contents: list.slice(2) }
          : { Contents: list.slice(0, 2), IsTruncated: true, NextContinuationToken: "2" };
      }
      if (!p.Body) return objects.get(p.Key);
      assert.equal(p.IfNoneMatch, "*");
      if (objects.has(p.Key)) throw Object.assign(Error("existing"), { status: 412 });
      const ETag = '"' + Buffer.from(p.ContentMD5, "base64").toString("hex") + '"';
      objects.set(p.Key, { ...p, ETag });
      return { ETag };
    }
  };
  const options = { client, release, db, jobs: 3, read: async () => ({ body: png }) };
  const first = await upload({ ...options, limit: 1 });
  assert.equal(first.created, 1);
  const key = release.prefix + "terrarium/11/2/50.png";
  await store(client, key, png);
  const second = await upload(options);
  assert.equal(second.skipped, 1);
  assert.equal(second.recovered, 1);
  assert.equal(second.created, 2);
  assert.equal(await reconcile(client, release, db), 4);
  assert.equal((await upload(options)).skipped, 4);
  await assert.rejects(store(client, key, Buffer.from("other")), /Refusing/);
  const packedRelease = { ...release, metres: true, prefix: "terrain/pilot-m1-v1/" };
  const packedDb = journal(":memory:", packedRelease);
  t.after(() => packedDb.close());
  const packedOptions = { ...options, release: packedRelease, db: packedDb };
  assert.equal((await upload({ ...packedOptions, limit: 2 })).created, 2);
  assert.equal((await upload(packedOptions)).skipped, 2);
  const object = objects.get(packedRelease.prefix + "height/11/1/50.bin");
  assert.equal(object.ContentType, "application/octet-stream");
  assert.equal((await decodePacked(new Blob([object.Body])))[0], -32768);
  assert.equal(await reconcile(client, packedRelease, packedDb), 4);
  const grouped = {
    ...packedRelease,
    prefix: "terrain/pilot-m1-g2-v1/",
    groups: groupRows(release.rows),
    total: 3,
    tileCount: 4
  };
  const groupDb = journal(":memory:", grouped);
  t.after(() => groupDb.close());
  const groupOptions = { ...options, release: grouped, db: groupDb };
  assert.equal((await upload({ ...groupOptions, limit: 1 })).created, 1);
  assert.equal((await upload(groupOptions)).skipped, 1);
  assert.equal(groupDb.summary().tiles, 4);
  assert.equal(await reconcile(client, grouped, groupDb), 3);
  objects.delete(key);
  await assert.rejects(reconcile(client, release, db), /Incomplete/);
});
