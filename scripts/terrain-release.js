// The pilot and national inventories use the same row format as the phone.
const assert = require("node:assert/strict");
const { crc32, inflateSync, gzipSync } = require("node:zlib");
const { coverage, count } = require("./plan-terrain-r2");
const { covered } = require("../js/gw-here-relief");
const sites = [
  ["DC", 38.9263, -77.03704],
  ["Boulder", 40, -105.3],
  ["Key Largo", 25.13, -80.405],
  ["Hawaii", 19.82, -155.47],
  ["Aleutians", 51.88, -176.65]
];
const SOURCE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/";
const CDN = "https://assets.gridwild.com/";
const BUCKET = "gridwild-assets";
const IMMUTABLE = "public, max-age=31536000, immutable";
function center(lat, lon, z) {
  const n = 2 ** z;
  return [
    Math.floor(((lon + 180) * n) / 360),
    Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2)
  ];
}
function inventory(nation = false, metres = false) {
  const rows = {};
  const prefix = "terrain/" + (nation ? "us" : "pilot") + (metres ? "-m1" : "") + "-v1/";
  for (const z of [11, 13]) {
    const all = coverage(z);
    if (nation) {
      rows[z] = all;
      continue;
    }
    const table = (rows[z] = {});
    for (const [, lat, lon] of sites) {
      const [x, y] = center(lat, lon, z);
      for (let j = y - 1; j <= y + 1; j++) {
        for (let i = x - 1; i <= x + 1; i++) assert(covered({ [z]: all }, [z, i, j].join("/")));
        assert(!table[j], "Pilot row collision");
        table[j] = [x - 1, x + 1];
      }
    }
  }
  const total = count(rows[11]) + count(rows[13]);
  assert.equal(total, nation ? 2853126 : 90);
  return { prefix, total, rows, metres };
}
function* tiles(rows) {
  for (const [z, table] of Object.entries(rows))
    for (const [y, spans] of Object.entries(table))
      for (let i = 0; i < spans.length; i += 2)
        for (let x = spans[i]; x <= spans[i + 1]; x++) yield z + "/" + x + "/" + y + ".png";
}
function pilotIndex(release) {
  assert.equal(release.prefix, release.metres ? "terrain/pilot-m1-v1/" : "terrain/pilot-v1/");
  return Buffer.from(
    JSON.stringify({
      version: 1,
      ...(release.metres ? { format: "GWH1", unitsPerMetre: 1 } : {}),
      rows: release.rows,
      source: "Mapzen Terrain Tiles, AWS Open Data",
      attribution:
        "USGS 3DEP, GMTED2010 and SRTM. NOAA ETOPO1. ArcticDEM from DigitalGlobe imagery with NSF support under awards 1043681, 1559691 and 1542736.",
      credits: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
    })
  );
}
// Accept only lossless 8-bit RGB, non-interlaced images. A color conversion
// or an HTML error page disguised as a PNG would change the elevations.
function validatePNG(data) {
  assert(data.length >= 45 && data.length <= 262144, "Unexpected tile size");
  assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "PNG signature");
  const pieces = [];
  let end = false;
  for (let pos = 8; pos < data.length; ) {
    const size = data.readUInt32BE(pos),
      next = pos + 12 + size;
    assert(next <= data.length, "Truncated PNG");
    const type = data.toString("ascii", pos + 4, pos + 8);
    const bytes = data.subarray(pos + 8, next - 4);
    assert.equal(crc32(data.subarray(pos + 4, next - 4)), data.readUInt32BE(next - 4), "PNG CRC");
    if (pos === 8) {
      assert.equal(type, "IHDR");
      assert.equal(
        bytes.toString("hex"),
        "00000100000001000802000000",
        "Expected 256x256 RGB terrain"
      );
    } else if (type === "IDAT") pieces.push(bytes);
    else if (type === "IEND") {
      assert(size === 0 && next === data.length);
      end = true;
    } else assert(!["IHDR", "tRNS", "acTL"].includes(type), "Unexpected PNG chunk");
    pos = next;
  }
  assert(end && pieces.length, "Incomplete PNG");
  const raw = inflateSync(Buffer.concat(pieces), { maxOutputLength: 256 * 769 });
  assert.equal(raw.length, 256 * 769);
  for (let i = 0; i < raw.length; i += 769) assert(raw[i] <= 4, "Bad row filter");
  return raw;
}

// Undo the PNG row filters before interpreting Terrarium RGB as 1/256 metres.
function paeth(left, up, corner) {
  const l = Math.abs(up - corner),
    u = Math.abs(left - corner),
    c = Math.abs(left + up - 2 * corner);
  return l <= u && l <= c ? left : u <= c ? up : corner;
}
function heights(png) {
  const raw = validatePNG(png),
    values = new Int32Array(65536);
  for (let row = 0; row < 256; row++) {
    const offset = row * 769,
      filter = raw[offset];
    for (let j = 1; j <= 768; j++) {
      const i = offset + j,
        left = j > 3 ? raw[i - 3] : 0,
        up = row ? raw[i - 769] : 0,
        corner = row && j > 3 ? raw[i - 772] : 0;
      raw[i] +=
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? up
              : filter === 3
                ? (left + up) >> 1
                : paeth(left, up, corner);
      if (j % 3 === 0) values[row * 256 + j / 3 - 1] = raw.readUIntBE(i - 2, 3) - 8388608;
    }
  }
  return values;
}
// GWH1: grid dimensions are fixed. Round absolute elevations before predicting
// from the left and upper neighbours so errors never accumulate along a row.
function encodeHeights(values, units = 1) {
  assert(values.length === 65536 && [1, 10].includes(units));
  const bytes = Buffer.alloc(65536 * 4),
    q = new Int32Array(65536);
  let j = 0;
  for (let i = 0; i < 65536; i++) {
    q[i] = Math.round((values[i] * units) / 256);
    const d =
      q[i] -
      (i & 255 ? q[i - 1] : 0) -
      (i >= 256 ? q[i - 256] : 0) +
      (i & 255 && i >= 256 ? q[i - 257] : 0);
    let n = (d << 1) ^ (d >> 31);
    while (n > 127) {
      bytes[j++] = (n & 127) | 128;
      n >>>= 7;
    }
    bytes[j++] = n;
  }
  const header = Buffer.alloc(8);
  header.write("GWH1");
  header.writeUInt32LE(units, 4);
  const body = Buffer.concat([header, gzipSync(bytes.subarray(0, j), { level: 6 })]);
  assert(body.length <= 262144, "Packed tile exceeds mobile limit");
  return body;
}
module.exports = {
  sites,
  SOURCE,
  CDN,
  BUCKET,
  IMMUTABLE,
  center,
  inventory,
  tiles,
  pilotIndex,
  validatePNG,
  heights,
  encodeHeights
};
