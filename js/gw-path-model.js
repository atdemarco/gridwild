/* global module */
// Local, display-scale trail graph. No observation data or Leaflet layers are stored here.
(function (root) {
  const walk = new Set([
    "path",
    "footway",
    "steps",
    "sidewalk",
    "crossing",
    "pedestrian",
    "boardwalk",
    "promenade",
    "shared_path"
  ]);
  const secondary = new Set([
    "residential",
    "service",
    "living_street",
    "track",
    "unclassified",
    "cycleway",
    "bridleway"
  ]);
  const rad = Math.PI / 180,
    meter = 6371008.8 * rad;
  const east = (lat) => meter * Math.cos(lat * rad);
  const distance = (a, b) =>
    Math.hypot((b.lat - a.lat) * meter, (b.lng - a.lng) * east((a.lat + b.lat) / 2));
  const mix = (a, b, t) => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
  const valid = (p) =>
    Number.isFinite(p?.lat) &&
    Number.isFinite(p?.lng) &&
    Math.abs(p.lat) < 86 &&
    Math.abs(p.lng) <= 180;

  // Strip the overlap buffer before building edges. Adjacent tiles quantize
  // independently, so snap only seam vertices, never nearby parallel interiors.
  function clip(a, b, box) {
    if (!box) return [a, b];
    let lo = 0,
      hi = 1;
    for (const [from, to, min, max] of [
      [a.lat, b.lat, box.getSouth(), box.getNorth()],
      [a.lng, b.lng, box.getWest(), box.getEast()]
    ]) {
      const d = to - from;
      if (!d) {
        if (from < min || from > max) return null;
        continue;
      }
      const u = (min - from) / d,
        v = (max - from) / d;
      lo = Math.max(lo, Math.min(u, v));
      hi = Math.min(hi, Math.max(u, v));
      if (lo >= hi) return null;
    }
    return [mix(a, b, lo), mix(a, b, hi)];
  }

  function measure(points) {
    const lengths = [0];
    for (let i = 1; i < points.length; i++)
      lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
    return { points, lengths, lengthMeters: lengths.at(-1) };
  }
  function slice(line, from, to) {
    const { points, lengths } = line,
      out = [];
    for (let i = 1; i < points.length; i++) {
      const a = lengths[i - 1],
        b = lengths[i];
      if (b <= from || a >= to || b === a) continue;
      if (!out.length) out.push(mix(points[i - 1], points[i], (from - a) / (b - a)));
      out.push(b > to ? mix(points[i - 1], points[i], (to - a) / (b - a)) : points[i]);
    }
    return out;
  }
  function project(point, line) {
    let distanceM = Infinity,
      along = 0;
    const scale = east(point.lat);
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1],
        b = line.points[i];
      const x = (point.lng - a.lng) * scale,
        y = (point.lat - a.lat) * meter;
      const dx = (b.lng - a.lng) * scale,
        dy = (b.lat - a.lat) * meter;
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - t * dx, y - t * dy);
      if (d < distanceM) {
        distanceM = d;
        along = line.lengths[i - 1] + t * (line.lengths[i] - line.lengths[i - 1]);
      }
    }
    return { distanceM, along };
  }
  const flag = (v) => [1, "1", "true", true, "yes"].includes(v);
  const coordinate = (p) => p.lat.toFixed(6) + "," + p.lng.toFixed(6);
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }
  function eligible(tags, streets = false) {
    const type = tags.kind_detail || tags.highway || tags.kind;
    const shared = ["cycleway", "bridleway"].includes(type) &&
      ["yes", "designated", "permissive"].includes(tags.foot);
    return (walk.has(type) || shared || (streets && secondary.has(type))) &&
      !["no", "private"].includes(tags.foot) && !["private", "no"].includes(tags.access);
  }
  function build(features, { streets = false, target = 100 } = {}) {
    if (!Number.isFinite(target) || target < 25 || target > 200)
      throw new RangeError("Invalid target length");
    const nodes = new Map(),
      edges = new Map(),
      seams = new Map();
    function node(p, grade, box) {
      let key = grade + ":" + coordinate(p);
      if (nodes.has(key)) return nodes.get(key);
      const seam =
        box &&
        Math.min(
          Math.abs(p.lat - box.getSouth()),
          Math.abs(p.lat - box.getNorth()),
          Math.abs(p.lng - box.getEast()),
          Math.abs(p.lng - box.getWest())
        ) < 1e-9;
      if (seam) {
        const bucket = seams.get(grade) || [];
        const existing = bucket.find((n) => distance(p, n.p) < 0.55);
        if (existing) return existing;
        seams.set(grade, bucket);
      }
      const n = { key, p, edges: [], seam };
      nodes.set(key, n);
      if (seam) seams.get(grade).push(n);
      return n;
    }
    for (const f of features) {
      const tags = f.tags || {},
        type = tags.kind_detail || tags.highway || tags.kind;
      if (!eligible(tags, streets)) continue;
      const grade = [tags.layer || 0, flag(tags.bridge), flag(tags.tunnel)].join("/");
      const name = String(tags.name || tags["name:en"] || "").trim();
      const attr = [grade, type, name].join("|");
      const sourceId = f.basemap_id ? "protomaps:" + f.basemap_id : String(f.id || "");
      for (let i = 1; i < f.points?.length; i++) {
        const a = f.points[i - 1],
          b = f.points[i];
        if (!valid(a) || !valid(b) || Math.abs(b.lng - a.lng) > 180) continue;
        const pair = clip(a, b, f.lineBounds);
        if (!pair) continue;
        const [u, v] = pair.map((p) => node(p, grade, f.lineBounds));
        if (u === v) continue;
        const edgeKey = [u.key, v.key].sort().join(";");
        if (edges.has(edgeKey)) {
          edges.get(edgeKey).ids.add(sourceId);
          continue;
        }
        const e = { u, v, attr, type, name, ids: new Set([sourceId]) };
        u.edges.push(e);
        v.edges.push(e);
        edges.set(edgeKey, e);
      }
    }
    // Shared vertices are evidence of a junction. A visual crossing alone is not.
    const stop = (n) => n.edges.length !== 2 || n.edges[0].attr !== n.edges[1].attr;
    const segments = [],
      ends = new Map();
    function follow(start, first) {
      let n = start,
        e = first;
      const points = [n.p],
        ids = new Set();
      while (e && !e.used) {
        e.used = true;
        for (const id of e.ids) ids.add(id);
        n = e.u === n ? e.v : e.u;
        points.push(n.p);
        if (stop(n)) break;
        e = n.edges.find((next) => !next.used);
      }
      if (start.key > n.key || (start === n && coordinate(points[1]) > coordinate(points.at(-2))))
        points.reverse();
      const line = measure(points);
      if (line.lengthMeters < 0.1) return;
      const count =
        line.lengthMeters > 200
          ? Math.max(Math.ceil(line.lengthMeters / 200), Math.round(line.lengthMeters / target))
          : 1;
      const partial = [start, n].some((t) => t.seam && t.edges.length === 1);
      for (let k = 0; k < count; k++) {
        const part = measure(
          slice(line, (k * line.lengthMeters) / count, ((k + 1) * line.lengthMeters) / count)
        );
        if (part.points.length < 2) continue;
        const id = "path-" + hash(first.attr + ";" + part.points.map(coordinate).join(";"));
        const seg = {
          ...part,
          id,
          name: first.name,
          pathType: first.type,
          source: "osm",
          sourceFeatureIds: [...ids].sort(),
          partial,
          connectedSegmentIds: []
        };
        segments.push(seg);
        for (const p of [part.points[0], part.points.at(-1)]) {
          const key = first.attr.split("|")[0] + ":" + coordinate(p);
          if (!ends.has(key)) ends.set(key, new Set());
          ends.get(key).add(seg);
        }
      }
    }
    const ordered = [...nodes.values()].sort((a, b) => a.key.localeCompare(b.key));
    for (const n of ordered) if (stop(n)) for (const e of n.edges) if (!e.used) follow(n, e);
    for (const n of ordered) for (const e of n.edges) if (!e.used) follow(n, e); // rings
    for (const group of ends.values())
      for (const seg of group)
        for (const next of group) {
          if (seg !== next && !seg.connectedSegmentIds.includes(next.id))
            seg.connectedSegmentIds.push(next.id);
        }
    return segments;
  }

  function corridor(line, grid, width = 12, interval = 10) {
    if (
      !Number.isFinite(interval) ||
      interval < 1 ||
      !Number.isFinite(width) ||
      width < 1 ||
      width > 50
    )
      throw new RangeError("Invalid corridor settings");
    const samples = [];
    for (let start = 0; start < line.lengthMeters; start += interval) {
      const end = Math.min(start + interval, line.lengthMeters);
      samples.push({ start, end, points: slice(line, start, end), cells: [], personal: [] });
    }
    const pointBounds = { south: Infinity, north: -Infinity, west: Infinity, east: -Infinity };
    const cells = [],
      seen = new Set();
    const sample = (along) => samples[Math.min(samples.length - 1, Math.floor(along / interval))];
    // Intersect local edge envelopes with the existing Mercator grid. Check each
    // unique center once, assigning switchback overlaps to the nearest station.
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1],
        b = line.points[i];
      const dy = width / meter,
        dx = width / Math.min(east(a.lat), east(b.lat));
      pointBounds.south = Math.min(pointBounds.south, Math.min(a.lat, b.lat) - dy);
      pointBounds.north = Math.max(pointBounds.north, Math.max(a.lat, b.lat) + dy);
      const pointDx = width / east(Math.max(Math.abs(a.lat), Math.abs(b.lat)) + dy);
      pointBounds.west = Math.min(pointBounds.west, Math.min(a.lng, b.lng) - pointDx);
      pointBounds.east = Math.max(pointBounds.east, Math.max(a.lng, b.lng) + pointDx);
      const lo = grid.latLngToCell([Math.min(a.lat, b.lat) - dy, Math.min(a.lng, b.lng) - dx]);
      const hi = grid.latLngToCell([Math.max(a.lat, b.lat) + dy, Math.max(a.lng, b.lng) + dx]);
      for (let ix = lo.ix; ix <= hi.ix; ix++)
        for (let iy = lo.iy; iy <= hi.iy; iy++) {
          const key = grid.cellKey(ix, iy);
          if (seen.has(key)) continue;
          seen.add(key);
          const { sw, ne } = grid.cellBounds(ix, iy);
          const center = { lat: (sw.lat + ne.lat) / 2, lng: (sw.lng + ne.lng) / 2 };
          const pos = project(center, line);
          if (pos.distanceM > width) continue;
          const cell = { ix, iy, key, sw, ne, along: pos.along };
          cells.push(cell);
          sample(pos.along).cells.push(cell);
        }
    }
    return { line, width, cells, samples, sample, pointBounds };
  }

  // The corridor already projects each cell center onto its closest stretch,
  // including at switchbacks. Never expand a whole archive into GPS points.
  function archiveAlong(selection, visit) {
    if (!visit || !selection.cells.length) return null;
    const stations = new Map();
    const bounds = { minIx: Infinity, minIy: Infinity, maxIx: -Infinity, maxIy: -Infinity };
    for (const { ix, iy, along } of selection.cells) {
      stations.set(ix + "," + iy, selection.sample(along));
      bounds.minIx = Math.min(bounds.minIx, ix);
      bounds.maxIx = Math.max(bounds.maxIx, ix);
      bounds.minIy = Math.min(bounds.minIy, iy);
      bounds.maxIy = Math.max(bounds.maxIy, iy);
    }
    let count = 0;
    const genera = new Set();
    visit(bounds, (ix, iy, id, day, genus) => {
      const station = stations.get(ix + "," + iy);
      if (!station) return;
      station.archived++;
      count++;
      if (genus && genus !== "Unknown") genera.add(genus);
    });
    // Materialize links only for the page the explorer asks to see.
    function page(skip, limit) {
      const records = [];
      visit(bounds, (ix, iy, id, day, genus) => {
        if (records.length >= limit || !stations.has(ix + "," + iy) || skip-- > 0) return;
        records.push({ id, day, gen: genus });
      });
      return records;
    }
    return count ? { count, genera, page } : null;
  }

  function personal(selection, observations, visitArchived) {
    const { line, width, samples, sample, pointBounds: box } = selection;
    for (const s of samples) {
      s.personal = [];
      s.archived = 0;
    }
    selection.archive = observations ? archiveAlong(selection, visitArchived) : null;
    if (!observations) return null;
    const found = new Map();
    for (const obs of observations) {
      if (!valid(obs) || !obs.id || found.has(String(obs.id))) continue;
      if (obs.lat < box.south || obs.lat > box.north || obs.lng < box.west || obs.lng > box.east)
        continue;
      const pos = project(obs, line);
      if (pos.distanceM <= width) {
        found.set(String(obs.id), obs);
        sample(pos.along).personal.push(obs);
      }
    }
    return [...found.values()];
  }

  function personalLength(selection, mine) {
    return mine
      ? selection.samples.reduce((n, s) => n + (s.personal.length || s.archived ? s.end - s.start : 0), 0)
      : null;
  }
  function summarize(selection, records, mine, merge, windowM = 30) {
    const { line, samples, cells } = selection;
    const rows = (list) => list.map((c) => records.get(c.key)).filter(Boolean);
    const all = rows(cells);
    const metrics = merge(all);
    const own = personalLength(selection, mine);
    let documented = 0,
      gap = 0,
      longest = 0;
    for (const s of samples) {
      const size = s.end - s.start;
      s.count = rows(s.cells).reduce((n, r) => n + r.count, 0);
      if (s.count) {
        documented += size;
        gap = 0;
      } else {
        gap += size;
        longest = Math.max(longest, gap);
      }
      const center = (s.start + s.end) / 2;
      const band = windowM
        ? cells.filter((c) => Math.abs(c.along - center) <= windowM / 2)
        : s.cells;
      s.metrics = merge(rows(band));
    }
    return {
      metrics,
      records: all,
      documented,
      own,
      longest,
      coverage: documented / line.lengthMeters,
      personalCoverage: mine ? own / line.lengthMeters : null,
      density: (100 * metrics.count) / line.lengthMeters,
      cellCoverage: cells.length ? metrics.nActiveSquares / cells.length : null
    };
  }
  root.GridWildPathModel = {
    eligible,
    build,
    measure,
    slice,
    project,
    corridor,
    personal,
    personalLength,
    summarize
  };
})(typeof window === "undefined" ? module.exports : window);
