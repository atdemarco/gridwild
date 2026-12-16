// Reconnect buffered Protomaps polygons only across verified shared tile edges.
(function () {
  const MAX_READS = 16;
  const MAX_VERTICES = 24000;
  const MAX_WAIT_MS = 5000;
  const DIRECTIONS = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1]
  ];
  const tileKey = (x, y) => x + "/" + y;

  function identity(feature) {
    const t = feature.patch_tile;
    if (
      feature.source !== "basemap_pmtiles" ||
      !t ||
      !Number.isSafeInteger(feature.basemap_id) ||
      feature.basemap_id <= 0 ||
      !feature.tags?.kind ||
      !t.layer ||
      !t.source
    )
      return null;
    return JSON.stringify([
      t.source,
      t.z,
      t.extent,
      t.layer,
      feature.tags.kind,
      feature.basemap_id
    ]);
  }

  // The USA archive has a 64-unit buffer at extent 4096. A vertex near the tile
  // edge isn't a cut. Look for a clipped edge and actual coverage across the core.
  function fragment(feature) {
    const tile = feature.patch_tile;
    const { grid, extent } = tile;
    if (grid.length < 4 || grid.length > MAX_VERTICES) return null;
    const first = grid[0],
      last = grid[grid.length - 1];
    if (first.x !== last.x || first.y !== last.y) return null;
    let area = 0;
    for (let i = 1; i < grid.length; i++) {
      area += grid[i - 1].x * grid[i].y - grid[i].x * grid[i - 1].y;
    }
    if (!(area > 0)) return null; // Never use an interior ring to extend an exterior.
    const sides = DIRECTIONS.map((_, side) => {
      const axis = side < 2 ? "x" : "y",
        along = side < 2 ? "y" : "x";
      const edge = side % 2 ? extent : 0;
      const buffer = side % 2 ? extent + extent / 64 : -extent / 64;
      const crossings = [];
      let cut = false;
      for (let i = 1; i < grid.length; i++) {
        const a = grid[i - 1],
          b = grid[i];
        if (a[axis] === buffer && b[axis] === buffer && a[along] !== b[along]) cut = true;
        const below = a[axis] < edge;
        if (below === b[axis] < edge) continue;
        const t = (edge - a[axis]) / (b[axis] - a[axis]);
        crossings.push(a[along] + t * (b[along] - a[along]));
      }
      crossings.sort((a, b) => a - b);
      const spans = [];
      for (let i = 1; i < crossings.length; i += 2) {
        const lo = Math.max(0, crossings[i - 1]),
          hi = Math.min(extent, crossings[i]);
        if (hi > lo) spans.push([lo, hi]);
      }
      return { cut, spans, neighbors: new Set() };
    });
    return { feature, tile, sides };
  }

  // A meandering edge can leave an isolated sliver entirely in the buffer.
  // Suppress it only if its original vertices recur in a single neighboring
  // ring with this same identity. Exclude interpolated buffer intersections.
  function bufferOwner(part, byTile) {
    const { x, y, extent, grid } = part.tile;
    const dx = Math.floor(grid[0].x / extent),
      dy = Math.floor(grid[0].y / extent);
    if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
    const neighbors = byTile.get(tileKey(x + dx, y + dy));
    if (!neighbors) return null;
    const vertices = new Set();
    for (const p of grid) {
      const u = p.x - dx * extent,
        v = p.y - dy * extent;
      if (u <= 0 || v <= 0 || u >= extent || v >= extent) return null;
      if (dx ? Math.min(u, extent - u) === extent / 64 : Math.min(v, extent - v) === extent / 64)
        continue;
      vertices.add(u + "," + v);
    }
    if (vertices.size < 2) return null;
    return neighbors.find((other) => {
      const remaining = new Set(vertices);
      for (const p of other.tile.grid) remaining.delete(p.x + "," + p.y);
      return !remaining.size;
    });
  }

  function connect(parts) {
    const byTile = new Map();
    for (const part of parts) {
      const k = tileKey(part.tile.x, part.tile.y);
      if (!byTile.has(k)) byTile.set(k, []);
      byTile.get(k).push(part);
    }
    for (const part of parts) {
      const owner = bufferOwner(part, byTile);
      if (owner) {
        part.isBufferCopy = true;
        (owner.copies ||= []).push(part.feature.id);
        continue;
      }
      for (const side of [1, 3]) {
        const [dx, dy] = DIRECTIONS[side];
        const key = tileKey(part.tile.x + dx, part.tile.y + dy);
        for (const other of byTile.get(key) || []) {
          const a = part.sides[side],
            b = other.sides[side - 1];
          if (!a.cut && !b.cut) continue;
          if (
            !a.spans.some(([lo, hi]) => b.spans.some(([l, h]) => Math.min(hi, h) > Math.max(lo, l)))
          )
            continue;
          a.neighbors.add(other);
          b.neighbors.add(part);
        }
      }
    }
  }

  // Trim individual segments only on matched sides. Closing each clipped
  // polygon separately here would reintroduce the very lines we're removing.
  function trim(a, b, part) {
    const { x, y, extent } = part.tile;
    let start = 0,
      end = 1;
    for (let side = 0; side < 4; side++) {
      if (!part.sides[side].neighbors.size) continue;
      const axis = side < 2 ? "x" : "y";
      const u = side % 2 ? extent - a[axis] : a[axis];
      const v = side % 2 ? extent - b[axis] : b[axis];
      if (u < 0 && v < 0) return null;
      if (u < 0) start = Math.max(start, u / (u - v));
      if (v < 0) end = Math.min(end, u / (u - v));
    }
    if (end <= start) return null;
    const point = (t) => [x * extent + a.x + t * (b.x - a.x), y * extent + a.y + t * (b.y - a.y)];
    return { a: point(start), b: point(end), part };
  }

  function stitch(parts) {
    if (parts.reduce((sum, p) => sum + p.tile.grid.length, 0) > MAX_VERTICES) return null;
    const segments = [],
      starts = [],
      ends = [];
    for (const part of parts) {
      const grid = part.tile.grid,
        from = new Map(),
        to = new Map();
      for (let i = 1; i < grid.length; i++) {
        const segment = trim(grid[i - 1], grid[i], part);
        if (!segment) continue;
        const a = segment.a.join(),
          b = segment.b.join();
        if (a === b) continue;
        if (from.has(a) || to.has(b)) return null;
        from.set(a, segment);
        to.set(b, segment);
        segments.push(segment);
      }
      for (const [key, segment] of to) {
        segment.next = from.get(key);
        if (!segment.next) ends.push(segment);
      }
      for (const [key, segment] of from) if (!to.has(key)) starts.push(segment);
    }
    if (ends.length !== starts.length || !ends.length || ends.length > 512) return null;
    // Protomaps rounds each tile independently. Accept a unique opposite
    // endpoint on the same seam within two grid units (about half a metre here).
    const paired = new Set();
    for (const end of ends) {
      const matches = starts.filter((start) =>
        end.part.sides.some((side, index) => {
          if (!side.neighbors.has(start.part)) return false;
          const t = end.part.tile,
            axis = index < 2 ? 0 : 1;
          const seam = ((axis ? t.y : t.x) + (index % 2)) * t.extent;
          return (
            end.b[axis] === seam &&
            start.a[axis] === seam &&
            Math.abs(end.b[1 - axis] - start.a[1 - axis]) <= 2
          );
        })
      );
      if (matches.length !== 1 || paired.has(matches[0])) return null;
      end.next = matches[0];
      paired.add(end.next);
    }

    const { z, extent } = parts[0].tile;
    const scale = 2 ** z * extent;
    const rings = [];
    for (const first of segments) {
      if (first.used) continue;
      const ring = [];
      const [x0, y0] = first.a;
      let area = 0;
      let current = first;
      do {
        if (current.used) return null;
        current.used = true;
        const [x, y] = current.a;
        const [nx, ny] = current.next.a;
        area += (x - x0) * (ny - y0) - (nx - x0) * (y - y0);
        ring.push({
          lng: (x / scale) * 360 - 180,
          lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / scale))) * 180) / Math.PI
        });
        current = current.next;
      } while (current !== first);
      // Patch rings are filled independently. A newly closed hole would be
      // filled in, so keep the original cutouts in that case.
      if (ring.length < 3 || !(area > 0)) return null;
      ring.push(ring[0]);
      rings.push(ring);
    }
    return rings;
  }

  function components(features) {
    const output = [],
      buckets = new Map();
    for (const feature of features) {
      const key = identity(feature);
      const part = key && fragment(feature);
      if (!part) {
        output.push({ features: [feature] });
        continue;
      }
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(part);
    }
    for (const parts of buckets.values()) {
      connect(parts);
      const seen = new Set();
      for (const part of parts) {
        if (seen.has(part) || part.isBufferCopy) continue;
        const connected = new Set([part]);
        for (const p of connected) {
          seen.add(p);
          for (const side of p.sides) for (const other of side.neighbors) connected.add(other);
        }
        const component = Array.from(connected);
        output.push({ features: component.map((p) => p.feature), parts: component, pool: parts });
      }
    }
    return output;
  }

  function groups(features) {
    return components(features).flatMap((group) => {
      if (group.features.length < 2) return [group];
      const rings = stitch(group.parts);
      if (rings) return [{ ...group, rings }];
      // A missing corner tile can leave the outline open. Keep the original
      // shapes selectable while retaining the evidence for later exploration.
      return group.features.map((feature) => ({ ...group, features: [feature] }));
    });
  }

  // Only chase the raised component. Never load all neighbors of every visible park.
  async function expand(seed, readTile, isCurrent) {
    const root = seed.features[0],
      key = identity(root);
    const available = seed.pool.map((p) => p.feature);
    const visited = new Set(seed.pool.map((p) => tileKey(p.tile.x, p.tile.y)));
    const places = [];
    let best = seed,
      frontier = seed.parts,
      reads = 0;
    const deadline = Date.now() + MAX_WAIT_MS;
    while (reads < MAX_READS && isCurrent()) {
      const queue = [];
      for (const { tile, sides } of frontier) {
        sides.forEach((s, i) => {
          if (!s.cut || !s.spans.length || s.neighbors.size) return;
          const x = tile.x + DIRECTIONS[i][0],
            y = tile.y + DIRECTIONS[i][1];
          if (x < 0 || y < 0 || x >= 2 ** tile.z || y >= 2 ** tile.z) return;
          if (visited.has(tileKey(x, y)) || queue.length >= Math.min(4, MAX_READS - reads)) return;
          visited.add(tileKey(x, y));
          queue.push({ source: tile.source, z: tile.z, x, y });
        });
      }
      if (!queue.length || Date.now() >= deadline) break;
      reads += queue.length;
      let timer;
      const tiles = await Promise.race([
        Promise.all(
          queue.map(async (t) => {
            try {
              return await readTile(t);
            } catch {
              return null;
            }
          })
        ),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), deadline - Date.now());
        })
      ]);
      clearTimeout(timer);
      if (!tiles || !isCurrent()) break;
      const extra = [];
      for (const tile of tiles) {
        if (!tile) continue;
        extra.push(...tile.parks.filter((f) => identity(f) === key));
        places.push(...tile.places.filter((f) => f.basemap_id === root.basemap_id));
      }
      if (!extra.length) continue;
      available.push(...extra);
      if (available.reduce((sum, f) => sum + f.patch_tile.grid.length, 0) > MAX_VERTICES) break;
      const next = components(available).find((g) => g.features.includes(root));
      frontier = next.parts;
      if (next.features.length <= best.features.length) continue;
      const rings = stitch(frontier);
      if (rings) best = { ...next, rings };
    }
    return best === seed ? null : { group: best, places };
  }

  window.GridWildPatchTiles = { groups, expand };
})();
