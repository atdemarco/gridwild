const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const code = fs.readFileSync(path.join(__dirname, "../js/initgrid.js"), "utf8");
function fixture(view) {
  const context = {
    PMTILES_HEAT_TILE_PAD_RATIO: 0.25,
    map: {
      getBounds: () => ({
        pad: () => ({
          getWest: () => view[0],
          getSouth: () => view[1],
          getEast: () => view[2],
          getNorth: () => view[3]
        })
      })
    }
  };
  vm.createContext(context);
  vm.runInContext(
    code.slice(
      code.indexOf("function clampPMTilesTile("),
      code.indexOf("function clampPMTilesHeatZoom(")
    ) +
      code.slice(
        code.indexOf("function getPMTilesHeatTileRange("),
        code.indexOf("function pmtilesHeatMetricsFromProperties(")
      ),
    context
  );
  return (bounds, z = 11) => context.getPMTilesHeatTileRange(z, bounds ? { bounds } : null);
}
test("neighboring national archives do not each request the entire viewport", () => {
  const range = fixture([-77.4, 38.5, -76.8, 39.3]);
  const full = range();
  const pieces = [
    [-77.4, 38.5, -77.2, 38.9],
    [-77.2, 38.5, -77, 38.9],
    [-77, 38.5, -76.8, 38.9],
    [-77.4, 38.9, -77.2, 39.3],
    [-77.2, 38.9, -77, 39.3],
    [-77, 38.9, -76.8, 39.3]
  ].map((b) => range(b));
  assert(pieces.reduce((n, r) => n + r.tileCount, 0) < 6 * full.tileCount);
  const covered = new Set();
  for (const r of pieces)
    for (let x = r.startX; x <= r.endX; x++)
      for (let y = r.startY; y <= r.endY; y++) covered.add(`${x},${y}`);
  assert.equal(covered.size, full.tileCount, "clipping preserves every viewport tile");
});
test("archive outside the padded view requests no tiles", () => {
  const r = fixture([-77.4, 38.5, -76.8, 39.3])([-80, 35, -79, 36]);
  assert.equal(r.tileCount, 0);
  assert(r.endX < r.startX && r.endY < r.startY);
});
test("archive without valid coverage retains the existing viewport fallback", () => {
  const range = fixture([-77.4, 38.5, -76.8, 39.3]);
  assert.deepEqual(range({ west: "invalid" }), range());
});
test("a cell-sized sparse archive and exact tile boundaries remain inclusive", () => {
  const range = fixture([-0.2, -0.2, 0.2, 0.2]);
  assert.equal(range([0, 0, 0, 0], 19).tileCount, 1);
  const r = range({ west: -0.0001, south: -0.0001, east: 0.0001, north: 0.0001 }, 19);
  assert.equal(r.tileCount, 4);
});

test("unrelated grid scales cannot exhaust the selected scale's feature budget", () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(
    code.slice(
      code.indexOf("function coarsePMTilesFeaturesForBin("),
      code.indexOf("function renderCoarsePMTilesHeatCanvas(")
    ),
    context
  );
  const selected = { bin_size: 64, count: 1 };
  const tile = { features: [...Array.from({ length: 65001 }, () => ({ bin_size: 4 })), selected] };
  const rows = context.coarsePMTilesFeaturesForBin(tile, 64);
  assert.equal(rows.length, 1);
  assert.equal(rows[0], selected);
  assert.equal(context.coarsePMTilesFeaturesForBin(tile, "64"), rows, "reuse indexed scale");
  assert.equal(context.coarsePMTilesFeaturesForBin(tile, 32).length, 0);
});
