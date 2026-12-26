// The pilot and national inventories use the same row format as the phone.
const assert = require("node:assert/strict");
const { crc32, inflateSync } = require("node:zlib");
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
function inventory(nation = false) {
  const rows = {};
  const prefix = nation ? "terrain/us-v1/" : "terrain/pilot-v1/";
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
  return { prefix, total, rows };
}
function* tiles(rows) {
  for (const [z, table] of Object.entries(rows))
    for (const [y, spans] of Object.entries(table))
      for (let i = 0; i < spans.length; i += 2)
        for (let x = spans[i]; x <= spans[i + 1]; x++) yield z + "/" + x + "/" + y + ".png";
}
function pilotIndex(release) {
  assert.equal(release.prefix, "terrain/pilot-v1/");
  return Buffer.from(
    JSON.stringify({
      version: 1,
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
  validatePNG
};
