/* global module */
// Full-screen only. The Here report, picking and selection always use fine cells.
(function () {
  function coarseHeat(api, cells, bounds, outer, size, styleFor, statsFor) {
    const anchor = n => Math.floor(n / size) * size;
    const groups = new Map();
    const inside = (x, y) => x >= bounds.minIx && x <= bounds.maxIx &&
      y >= bounds.minIy && y <= bounds.maxIy;
    function group(ix, iy) {
      const x = anchor(ix), y = anchor(iy);
      const key = x + "," + y;
      if (!groups.has(key)) groups.set(key, { x, y, rows: [], pending: new Set() });
      return groups.get(key);
    }
    const near = new Set();
    for (const cell of cells) {
      const bin = group(cell.ix, cell.iy);
      near.add(bin);
      if (cell.metrics) bin.rows.push(cell);
    }

    // Complete bins straddling the dense terrain edge using only cached data.
    // Delay reading distant metrics until that bin actually enters the view.
    const area = outer || bounds;
    const aligned = {
      minIx: anchor(area.minIx), maxIx: anchor(area.maxIx) + size - 1,
      minIy: anchor(area.minIy), maxIy: anchor(area.maxIy) + size - 1
    };
    api.visitCachedHeat(aligned, (ix, iy) => {
      if (inside(ix, iy)) return;
      const bin = group(ix, iy);
      bin.pending.add((iy - bin.y) * size + ix - bin.x);
    });
    function resolve(bin) {
      if (!bin.pending) return bin;
      for (const i of bin.pending) {
        const metrics = api.hereHeatMetrics(bin.x + i % size, bin.y + Math.floor(i / size),
          { requestMissingRecord: false });
        if (metrics) bin.rows.push({ metrics });
      }
      bin.metrics = api.coarseMetrics(bin.rows, size);
      bin.pending = bin.rows = null;
      return bin;
    }
    const stats = statsFor(Array.from(near, resolve));
    function heat({ ix, iy }) {
      const bin = resolve(group(ix, iy));
      return bin.paint ||= styleFor(bin, stats);
    }
    function visit(view, add) {
      // Split edge bins at the fine mesh. Never double-paint its heat.
      for (const bin of groups.values()) {
        if (!bin.metrics && !bin.pending?.size) continue;
        const left = Math.max(view.minIx, bin.x), right = Math.min(view.maxIx + 1, bin.x + size);
        const bottom = Math.max(view.minIy, bin.y), top = Math.min(view.maxIy + 1, bin.y + size);
        function rect(x, y, x1, y1) {
          if (x1 > x && y1 > y) add(x, y, x1 - x, y1 - y);
        }
        rect(left, bottom, right, Math.min(top, bounds.minIy));
        rect(left, Math.max(bottom, bounds.maxIy + 1), right, top);
        const y = Math.max(bottom, bounds.minIy), y1 = Math.min(top, bounds.maxIy + 1);
        rect(left, y, Math.min(right, bounds.minIx), y1);
        rect(Math.max(left, bounds.maxIx + 1), y, right, y1);
      }
    }
    return { heat, visit };
  }

  function prepare(world, flags, showHeat) {
    const niches = window.GridWildCellSeededNiches;
    const sparkles = niches?.sparklesVisible() ? niches.sparklesForCells?.(
      world.cells.filter(cell => !world.detail.isSlimCell(cell))) || [] : [];
    return { soften: showHeat && flags.osmLinesOnTop === false, sparkles, render };
  }

  function render(world, view, project, userCell) {
    const point = (ix, iy) => project(ix, iy, world.elevation.zAt(ix, iy) + 0.08);
    let result = "";
    const fix = window.__gwLastUserLocation;
    if (userCell && window.__gwState?.showGpsCircle && Number.isFinite(fix?.accuracyMeters) &&
        fix.accuracyMeters > 0) {
      const meters = world.gridSizeM * Math.cos(fix.lat * Math.PI / 180);
      const r = window.gridWildGpsRadius(fix.accuracyMeters) / meters;
      const cx = userCell.ix + 0.5, cy = userCell.iy + 0.5;
      // Skip unbounded fixes that would obscure the whole local scene.
      if (r > 0 && r <= world.groundBounds.maxIx - world.groundBounds.minIx + 1) {
        const ring = [];
        for (let i = 0; i < 40; i++) {
          const a = i * Math.PI / 20;
          const p = point(cx + r * Math.cos(a), cy + r * Math.sin(a));
          ring.push(p.x.toFixed(1) + "," + p.y.toFixed(1));
        }
        result = `<polygon data-layer="gps-accuracy" points="${ring.join(" ")}" fill="#69bdff" fill-opacity=".13" stroke="#89d7ff" stroke-opacity=".9" stroke-width="1.2"/>`;
      }
    }
    if (this.sparkles.length && view.zoom >= 0.65) {
      const phase = Date.now() / 1000 % 22;
      for (const s of this.sparkles) {
        const p = point(s.ix + 0.5, s.iy + 0.5);
        if (p.x < 0 || p.x > view.w || p.y < 0 || p.y > view.h) continue;
        result += `<g data-layer="niche-sparkle" transform="translate(${p.x} ${p.y}) scale(${0.65 + s.score})">
          <path d="M0 -7L1.6 -1.6L6 0L1.6 1.6L0 7L-1.6 1.6L-6 0L-1.6 -1.6Z" fill="#fff6bd" stroke="#685227" stroke-width=".6" style="animation-delay:-${phase + s.delay}s"/></g>`;
      }
    }
    return result;
  }

  const api = { coarseHeat, prepare };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereLayers = api;
})();
