// Shared by the editor, evidence picker and Netlify functions.
/* global module */
(function () {
  const taxa = ["Any", "Insecta", "Plantae", "Aves", "Fungi", "Lepidoptera", "Diptera"];
  const orders = ["Lepidoptera", "Diptera"];
  const orderIds = { Lepidoptera: 47157, Diptera: 47822 };
  function check(ok, message) {
    if (!ok) throw Object.assign(Error(message), { statusCode: 422 });
  }
  function day(value) {
    return (
      typeof value === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value
    );
  }
  function snapshot(survey) {
    const taxon = survey.targetTaxon || "Any";
    check(taxa.includes(taxon), "Choose a supported survey taxon.");
    if (!survey.timeRange || survey.timeRange === "permanent") return { taxon };
    const { startDate, endDate } = survey;
    check(
      day(startDate) && day(endDate) && startDate <= endDate,
      "Choose valid start and end dates in order for this survey."
    );
    return { taxon, startDate, endDate };
  }
  function dateMatches(rules, date) {
    if (!rules?.startDate) return true;
    const value = String(date || "").slice(0, 10);
    return day(value) && value >= rules.startDate && value <= rules.endDate;
  }
  function taxonMatches(rules, taxon) {
    if (!rules || rules.taxon === "Any") return true;
    if (!orders.includes(rules.taxon)) return taxon?.iconic_taxon_name === rules.taxon;
    const id = orderIds[rules.taxon];
    return (
      taxon?.name === rules.taxon ||
      Number(taxon?.id) === id ||
      !!taxon?.ancestor_ids?.some((item) => Number(item) === id) ||
      !!taxon?.ancestors?.some((item) => item.name === rules.taxon || Number(item.id) === id)
    );
  }
  function validateGeometry(g) {
    check(g && typeof g === "object" && !Array.isArray(g), "Missing survey geometry.");
    let remaining = 50000;
    const count = (n) => {
      remaining -= n;
      check(remaining >= 0, "This survey is too large. Use fewer than 50,000 points.");
    };
    function coord(lng, lat) {
      count(1);
      check(
        Number.isFinite(lat) &&
          Math.abs(lat) <= 85.051129 &&
          Number.isFinite(lng) &&
          Math.abs(lng) <= 180,
        "Invalid map coordinates."
      );
    }
    function line(points, min, geo = false, closed = false) {
      check(
        Array.isArray(points) && points.length >= min,
        "A line or boundary has too few points."
      );
      for (const p of points) geo ? coord(p?.[0], p?.[1]) : coord(p?.lng, p?.lat);
      if (closed)
        check(
          points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1],
          "GeoJSON rings must close."
        );
    }
    function group(arr, fn) {
      check(Array.isArray(arr) && arr.length, "Empty GeoJSON geometry.");
      arr.forEach((item) => fn(item));
    }
    function geo(item, depth = 0) {
      check(depth < 10 && item, "Invalid GeoJSON geometry.");
      const points = item.coordinates;
      const nested = (child) => geo(child, depth + 1);
      const polygon = (poly) => group(poly, (ring) => line(ring, 4, true, true));
      switch (item.type) {
        case "FeatureCollection":
          return group(item.features, nested);
        case "Feature":
          return nested(item.geometry);
        case "GeometryCollection":
          return group(item.geometries, nested);
        case "MultiPolygon":
          return group(points, polygon);
        case "Polygon":
          return polygon(points);
        case "MultiLineString":
          return group(points, (part) => line(part, 2, true));
        case "LineString":
          return line(points, 2, true);
        case "MultiPoint":
          return line(points, 1, true);
        case "Point":
          return coord(points?.[0], points?.[1]);
        default:
          check(false, "Choose a GridWild survey or GeoJSON file.");
      }
    }
    function area(points) {
      const rows = points?.[0]?.gridCells;
      if (!rows) return line(points, 3);
      check(
        points.length === 1 && Array.isArray(rows) && rows.length && rows.length <= 2400,
        "Invalid painted area."
      );
      count(rows.length);
      for (const pair of rows)
        check(
          Array.isArray(pair) &&
            pair.length === 2 &&
            pair.every((v) => Number.isSafeInteger(v) && Math.abs(v) < 3287000),
          "Invalid painted square."
        );
    }
    for (const key of ["boundary", "paths", "denseZones", "exclusions", "assets"])
      check(g[key] === undefined || Array.isArray(g[key]), "Invalid survey layer.");
    for (const key of ["styles", "labels"]) {
      const meta = g[key];
      if (meta === undefined) continue;
      check(
        meta && typeof meta === "object" && !Array.isArray(meta),
        "Invalid survey labels or styles."
      );
      for (const layer of ["paths", "denseZones", "exclusions", "assets"])
        check(
          meta[layer] === undefined || Array.isArray(meta[layer]),
          "Invalid survey labels or styles."
        );
    }
    const boundary = [];
    for (const item of g.boundary || [])
      if (item?.geojson) geo(item.geojson);
      else boundary.push(item);
    if (boundary.length) area(boundary);
    for (const a of [...(g.exclusions || []), ...(g.denseZones || [])]) area(a);
    for (const path of g.paths || []) line(path, 2);
    for (const asset of g.assets || []) coord(asset?.lng, asset?.lat);
  }
  function validate(survey) {
    check(survey && typeof survey.name === "string" && survey.name.trim(), "Enter a survey name.");
    check(
      ["permanent", "custom", "today", "weekend", "season"].includes(
        survey.timeRange || "permanent"
      ),
      "Choose valid survey dates."
    );
    check(
      ["private", "public", "unlisted"].includes(survey.publicMode || "private"),
      "Invalid survey visibility."
    );
    validateGeometry(survey.geometries);
    return snapshot(survey);
  }
  const api = { validate, validateGeometry, snapshot, dateMatches, taxonMatches, orders };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.GridWildSurveyRules = api;
})();
