// Shared geographic definition of survey squares for quests and personal coverage.
/* global module */
(function () {
  const httpError = (statusCode, message) => Object.assign(Error(message), { statusCode });
  const step = 20 * 0.3048;
  const scale = 6378137 / step;
  const rad = Math.PI / 180;
  function project({ lat, lng }) {
    return [scale * lng * rad, scale * Math.asinh(Math.tan(lat * rad))];
  }
  const key = (x, y) => x + "," + y;

  function prepare(g, visit) {
    const eligible = new Set(),
      blocked = new Set(),
      dense = new Set(),
      paths = new Set(),
      stations = new Set();
    let budget = 1500000;
    function spend(amount = 1) {
      if ((budget -= amount) < 0)
        throw httpError(422, "Use a smaller boundary or split this survey into parts.");
    }
    // Scan each polygon at square centers. Pairing crossings across all rings
    // preserves GeoJSON holes. Separate polygons are combined by set union.
    function fill(rings, out) {
      const rows = new Map();
      for (const points of rings) {
        let prev = project(points.at(-1));
        for (const p of points) {
          const next = project(p);
          const [[x, y], [u, v]] = prev[1] < next[1] ? [prev, next] : [next, prev];
          for (let iy = Math.ceil(y - 0.5); iy < v - 0.5; iy++) {
            spend();
            if (!rows.has(iy)) rows.set(iy, []);
            rows.get(iy).push(x + ((iy + 0.5 - y) * (u - x)) / (v - y));
          }
          prev = next;
        }
      }
      for (const [iy, xs] of rows) {
        xs.sort((a, b) => a - b);
        for (let j = 1; j < xs.length; j += 2) {
          for (let ix = Math.ceil(xs[j - 1] - 0.5); ix < xs[j] - 0.5; ix++) {
            spend();
            out.add(key(ix, iy));
            if (out.size > 250000)
              throw httpError(422, "Use a smaller survey area (up to 250,000 squares per layer).");
          }
        }
      }
    }
    function area(points, out) {
      if (!points.length) return;
      if (points[0].gridCells) {
        for (const [x, y] of points[0].gridCells) out.add(key(x, y));
      } else fill([points], out);
    }
    function geo(obj) {
      const polygon = (rings) =>
        fill(
          rings.map((ring) => ring.map(([lng, lat]) => ({ lng, lat }))),
          eligible
        );
      if (obj.type === "FeatureCollection") obj.features.forEach(geo);
      if (obj.type === "GeometryCollection") obj.geometries.forEach(geo);
      if (obj.type === "Feature") geo(obj.geometry);
      if (obj.type === "Polygon") polygon(obj.coordinates);
      if (obj.type === "MultiPolygon") obj.coordinates.forEach(polygon);
    }
    const boundary = g.boundary || [];
    area(
      boundary.filter((p) => !p.geojson),
      eligible
    );
    for (const item of boundary) if (item.geojson) geo(item.geojson);
    if (!eligible.size)
      throw httpError(422, "Save a boundary containing at least one grid square first.");
    for (const poly of g.exclusions || []) area(poly, blocked);

    for (const id of blocked) eligible.delete(id);
    if (!eligible.size)
      throw httpError(422, "Every survey square is excluded. Edit the boundary or exclusions.");
    function mark(x, y, r, out) {
      for (let ix = Math.floor(x) - r; ix <= Math.floor(x) + r; ix++)
        for (let iy = Math.floor(y) - r; iy <= Math.floor(y) + r; iy++) {
          spend();
          const id = key(ix, iy);
          if (eligible.has(id)) out.add(id);
        }
    }

    // Only the coverage view needs individual feature footprints. The quest
    // generator keeps its original per-category sets for sampling weights.
    function collect(items, group, union, draw) {
      (items || []).forEach((item, index) => {
        const out = visit ? new Set() : union;
        draw(item, out);
        if (visit) {
          for (const id of out) if (!eligible.has(id)) out.delete(id);
          visit(group, index, out);
        }
      });
    }
    collect(g.denseZones, "denseZones", dense, area);
    collect(g.assets, "assets", stations, (asset, out) => mark(...project(asset), 2, out));
    collect(g.paths, "paths", paths, (path, out) => {
      let [x, y] = project(path[0]);
      for (const point of path.slice(1)) {
        const [u, v] = project(point);
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(u - x), Math.abs(v - y)) * 2));
        for (let i = 0; i <= n; i++) mark(x + ((u - x) * i) / n, y + ((v - y) * i) / n, 1, out);
        x = u;
        y = v;
      }
    });
    return { eligible, dense, paths, stations };
  }
  function center(ix, iy) {
    return { lat: Math.atan(Math.sinh((iy + 0.5) / scale)) / rad, lng: (ix + 0.5) / scale / rad };
  }
  const api = { prepare, project, center, key };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.GridWildSurveyGrid = api;
})();
