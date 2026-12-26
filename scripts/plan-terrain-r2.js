/* global AbortSignal */
// Read-only inventory for the US Terrarium release. No R2 credentials or writes.
const fs = require("node:fs");
const path = require("node:path");
const boundary = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../config/usa-geofabrik.geojson"), "utf8")
);

function coverage(z, polygons = boundary.coordinates) {
  const n = 2 ** z,
    rows = {};
  function add(y, a, b) {
    if (y < 0 || y >= n) return;
    const row = (rows[y] ||= []);
    if (a < 0) row.push([n + a, n - 1]);
    if (b >= n) row.push([0, b - n]);
    row.push([Math.max(0, a), Math.min(b, n - 1)]);
  }
  // Cover every edge crossed within a row, then fill the interior at mid-row.
  // Pad by one tile to include neighbours for border interpolation and ridges.
  for (const [outer] of polygons) {
    const pts = outer.map(([lon, lat]) => [
      ((lon + 180) / 360) * n,
      ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2
    ]);
    const ys = pts.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++) {
      const cross = [];
      function span(left, right) {
        const a = Math.floor(Math.min(left, right)) - 1,
          b = Math.floor(Math.max(left, right)) + 1;
        for (let i = y - 1; i <= y + 1; i++) add(i, a, b);
      }
      for (let i = 1; i < pts.length; i++) {
        let [x1, y1] = pts[i - 1],
          [x2, y2] = pts[i];
        if (y1 > y2) {
          [x1, x2] = [x2, x1];
          [y1, y2] = [y2, y1];
        }
        if (y2 < y || y1 > y + 1) continue;
        if (y1 === y2) {
          span(x1, x2);
          continue;
        }
        const x = (h) => x1 + ((x2 - x1) * (h - y1)) / (y2 - y1);
        span(x(Math.max(y, y1)), x(Math.min(y + 1, y2)));
        if (y1 <= y + 0.5 && y2 > y + 0.5) cross.push(x(y + 0.5));
      }
      cross.sort((a, b) => a - b);
      if (cross.length % 2) throw Error("Unclosed polygon");
      for (let j = 0; j < cross.length; j += 2) span(cross[j], cross[j + 1]);
    }
  }
  for (const [y, row] of Object.entries(rows)) {
    const result = [];
    for (const [a, b] of row.sort((a, b) => a[0] - b[0])) {
      if (!result.length || a > result.at(-1) + 1) result.push(a, b);
      else result[result.length - 1] = Math.max(result.at(-1), b);
    }
    rows[y] = result;
  }
  return rows;
}
function count(rows) {
  let total = 0;
  for (const spans of Object.values(rows))
    for (let i = 0; i < spans.length; i += 2) total += spans[i + 1] - spans[i] + 1;
  return total;
}
function keyAt(z, rows, index) {
  for (const [y, spans] of Object.entries(rows))
    for (let i = 0; i < spans.length; i += 2) {
      const width = spans[i + 1] - spans[i] + 1;
      if (index < width) return z + "/" + (spans[i] + index) + "/" + y + ".png";
      index -= width;
    }
  throw Error("Invalid index");
}

module.exports = { coverage, count, keyAt };
async function main() {
  const rows = { 11: coverage(11), 13: coverage(13) };
  if (process.argv.includes("--manifest")) {
    const grouped = process.argv.includes("--groups");
    const format =
      grouped || process.argv.includes("--metres")
        ? { format: "GWH1", unitsPerMetre: 1, ...(grouped ? { groupSize: 2 } : {}) }
        : {};
    process.stdout.write(JSON.stringify({ version: 1, ...format, rows }));
    return;
  }
  let total = 0;
  for (const [z, table] of Object.entries(rows)) {
    const tiles = count(table);
    console.log({ z, tiles });
    if (!process.argv.includes("--sample")) continue;
    const sizes = [],
      samples = process.argv.includes("--large") ? 192 : 48;
    for (let i = 0; i < samples; i++) {
      const key = keyAt(z, table, Math.floor(((i + 0.5) * tiles) / samples));
      const res = await fetch("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/" + key, {
        method: "HEAD",
        signal: AbortSignal.timeout(12000)
      });
      const bytes = Number(res.headers.get("content-length"));
      if (!res.ok || !bytes) throw Error(key + " " + res.status + " " + bytes);
      sizes.push(bytes);
    }
    const mean = sizes.reduce((a, b) => a + b) / samples,
      gb = (mean * tiles) / 1e9;
    total += gb;
    console.log({ samples, min: Math.min(...sizes), max: Math.max(...sizes), mean, gb });
  }
  if (total) console.log({ totalGB: total });
}
if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
