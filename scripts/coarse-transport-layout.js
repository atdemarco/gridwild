const LAYOUT = "gridwild.coarse-transport.by-bin.v1";
const ZOOM_BY_BIN = Object.freeze({ 4: 15, 8: 14, 16: 13, 32: 12, 64: 11, 128: 10 });
function transportLayout(levels) {
  if (!levels.length || levels.some((bin) => !Object.hasOwn(ZOOM_BY_BIN, bin)))
    throw Error("Unsupported coarse transport grid scale");
  const zooms = Object.fromEntries(levels.map((bin) => [bin, ZOOM_BY_BIN[bin]]));
  return {
    transport_layout: LAYOUT,
    transport_zoom_by_bin: zooms,
    minimum_zoom: Math.min(...Object.values(zooms)),
    maximum_zoom: Math.max(...Object.values(zooms))
  };
}
module.exports = { LAYOUT, ZOOM_BY_BIN, transportLayout };
