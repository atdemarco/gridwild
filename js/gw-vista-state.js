// Shared wire format. Reconstruct from a positive list on both sides of the API.
/* global module */
(function () {
  const groups = {
    Insecta: "Insects",
    Plantae: "Plants",
    Fungi: "Fungi",
    Mammalia: "Mammals",
    Aves: "Birds"
  };
  const flags = [
    "showOsmBuildings",
    "showOsmRoads",
    "showOsmTrails",
    "showOsmParks",
    "showOsmWater",
    "osmLinesOnTop",
    "highContrastLensEnabled",
    "coarseHeatEnabled",
    "heatZThresholdEnabled",
    "heatMorphMinEnabled"
  ];
  const num = (n, lo, hi, fallback) =>
    Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
  function normalize(v) {
    if (
      v?.version !== 1 ||
      !Number.isFinite(v.lat) ||
      Math.abs(v.lat) > 85.051129 ||
      !Number.isFinite(v.lng) ||
      Math.abs(v.lng) > 180 ||
      !Number.isFinite(v.zoom)
    )
      throw new Error("Unsupported Vista or invalid camera.");
    const result = {
      version: 1,
      lat: v.lat,
      lng: v.lng,
      zoom: num(v.zoom, 1, 22, 18),
      bearing: ((num(v.bearing, -36000, 36000, 0) % 360) + 360) % 360,
      mode: v.mode === "3d" ? "3d" : "2d",
      width: Math.round(num(v.width, 1, 16000, 390)),
      height: Math.round(num(v.height, 1, 16000, 844)),
      lens: typeof v.lens === "string" && /^[a-z0-9-]{1,48}$/.test(v.lens) ? v.lens : "classic",
      base: v.base === "terrain" ? "terrain" : "street",
      light: v.light === "night" ? "night" : "day",
      heat: v.heat !== false,
      seasonal: v.seasonal === true,
      taxa: Object.keys(groups).filter((key) => Array.isArray(v.taxa) && v.taxa.includes(key)),
      paths: v.paths === true,
      streets: v.streets === true,
      coarseHeatBinSize: Math.round(num(v.coarseHeatBinSize, 2, 64, 8)),
      heatZThreshold: num(v.heatZThreshold, -3, 3, 0),
      heatZThresholdDirection: v.heatZThresholdDirection === "below" ? "below" : "above",
      heatMorphMinSize: Math.round(num(v.heatMorphMinSize, 1, 999, 10))
    };
    for (const key of flags)
      result[key] =
        typeof v[key] === "boolean" ? v[key] : key.startsWith("show") || key === "osmLinesOnTop";
    if (result.mode === "3d")
      Object.assign(result, {
        pitch: num(v.pitch, 16, 78, 48),
        cameraZoom: num(v.cameraZoom, 0.32, 2.65, 1),
        basePitch: num(v.basePitch, 16, 78, undefined),
        effectiveZoom: num(v.effectiveZoom, 0.15, 2.65, undefined),
        span: num(v.span, 1, 4096, undefined),
        fov: num(v.fov, 15, 170, 60),
        targetRatio: num(v.targetRatio, 0.2, 0.9, 0.62),
        distance: Math.round(num(v.distance, 0, 2, 0))
      });
    return result;
  }
  function describe(view, place, lens) {
    const direction = [
      "north",
      "northeast",
      "east",
      "southeast",
      "south",
      "southwest",
      "west",
      "northwest"
    ][Math.round(view.bearing / 45) % 8];
    const subject = view.taxa.map((key) => groups[key]).join(", ");
    const start = view.mode === "3d" ? "Looking " + direction + " in 3D" : "An overhead view";
    return {
      title: (
        place +
        (!subject && view.lens === "classic"
          ? view.mode === "3d"
            ? " · 3D"
            : ""
          : " · " + (subject || lens))
      ).slice(0, 90),
      description:
        start +
        " at " +
        place +
        " with the " +
        lens +
        " lens." +
        (subject ? " Showing " + subject.toLowerCase() + "." : "") +
        (view.seasonal ? " Filtered to last month, this month and next month." : "") +
        (view.heat ? "" : " Heat is hidden.")
    };
  }
  const api = { normalize, describe, flags };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildVistaState = api;
})();
