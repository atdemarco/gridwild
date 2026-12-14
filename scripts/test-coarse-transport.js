const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { LAYOUT, ZOOM_BY_BIN, transportLayout } = require("./coarse-transport-layout");
const code = fs.readFileSync(path.join(__dirname, "../js/initgrid.js"), "utf8");
const context = { getPMTilesHeatZoom: () => 17 };
vm.createContext(context);
vm.runInContext(
  code.slice(
    code.indexOf("function getCoarsePMTilesTransportZoom("),
    code.indexOf("function coarsePMTilesFeaturesForBin(")
  ),
  context
);
test("legacy archives keep their existing zoom selection", () =>
  assert.equal(context.getCoarsePMTilesTransportZoom({}, 64), 17));
test("all six selected scales use their own transport zoom regardless of display zoom", () => {
  const info = { ...transportLayout([4, 8, 16, 32, 64, 128]), minZoom: 10, maxZoom: 15 };
  for (const [bin, z] of Object.entries(ZOOM_BY_BIN))
    assert.equal(context.getCoarsePMTilesTransportZoom(info, Number(bin)), z);
});
test("unknown layouts, missing scale mappings and out-of-header zooms fail explicitly", () => {
  const base = {
    transport_layout: LAYOUT,
    minZoom: 10,
    maxZoom: 15,
    transport_zoom_by_bin: { 64: 11 }
  };
  assert.throws(
    () => context.getCoarsePMTilesTransportZoom({ ...base, transport_layout: "unknown" }, 64),
    /Unsupported/
  );
  for (const value of [undefined, "11", 9, 16])
    assert.throws(
      () =>
        context.getCoarsePMTilesTransportZoom(
          { ...base, transport_zoom_by_bin: { 64: value } },
          64
        ),
      /Invalid/
    );
});
test("packaging rejects unsupported scales and derives the exact archive zoom range", () => {
  assert.throws(() => transportLayout([3]), /Unsupported/);
  assert.throws(() => transportLayout([]), /Unsupported/);
  assert.deepEqual(transportLayout([32, 64]), {
    transport_layout: LAYOUT,
    transport_zoom_by_bin: { 32: 12, 64: 11 },
    minimum_zoom: 11,
    maximum_zoom: 12
  });
});
