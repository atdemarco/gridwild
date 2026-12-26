// Optional full-screen overlays. Prepare grid coordinates once per geometry update,
// clip when the local scene changes, and only reproject during camera motion.
(function () {
  const cache = new WeakMap();
  const names = {
    boundary: "Boundary", route: "Route", dense: "Dense zone",
    exclusion: "Exclusion zone", asset: "Asset"
  };
  const color = (v, fallback) =>
    typeof v === "string" && /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([\d.,% /+-]+\))$/i.test(v)
      ? v : fallback;

  function ringsOf(points, rings = []) {
    if (!points?.length) return rings;
    if (!Array.isArray(points[0])) rings.push(points);
    else for (const part of points) ringsOf(part, rings);
    return rings;
  }

  function prepare(world, toGrid, region, draftRows = null) {
    const bounds = world.featureRenderBounds;
    const clip = window.GridWildHereSvg.clipSegmentToCellBounds;
    const { L } = window;
    const box = L.bounds([bounds.minIx, bounds.minIy], [bounds.maxIx + 1, bounds.maxIy + 1]);
    function convert(points) {
      if (!cache.has(points)) cache.set(points, points.map(toGrid).filter(Boolean));
      return cache.get(points);
    }

    // Keep separate budgets so a large survey cannot starve the selected path.
    function segments(points, closed, budget) {
      const result = [];
      for (let i = 1; i < points.length + Number(closed) && budget.left > 0; i++) {
        const part = clip(points[i - 1], points[i % points.length], bounds, 0);
        if (part) {
          result.push(part);
          budget.left--;
        }
      }
      return result;
    }

    const paths = [], surveys = [];
    const ribbon = !draftRows && window.GridWildPaths?.getRibbon?.();
    if (ribbon) {
      const budget = { left: 480 };
      const samples = [];
      for (const sample of ribbon.samples) {
        const parts = segments(convert(sample.points), false, budget);
        if (parts.length) samples.push({ parts, color: color(sample.color, ribbon.theme.light) });
        if (!budget.left) break;
      }
      const points = ribbon.line.points;
      const ends = ribbon.endpoints ? [toGrid(points[0]), toGrid(points.at(-1))] : [];
      if (samples.length) paths.push({ ...ribbon, samples, ends });
    }

    const budget = { left: 640 };
    let assets = 0, shapes = 0, fillBudget = 800;
    let limited = false;
    for (const row of draftRows ?? window.GridWildSurveyLayer?.getMapFeatures?.() ?? []) {
      // Reject whole distant surveys before converting any of their coordinates.
      if (region && (row.point ? !region.contains(row.point) :
        !row.bounds?.isValid() || !region.intersects(row.bounds))) continue;
      const { survey, kind, asset, style } = row;
      const name = survey.name || "Survey";
      const title = asset ? asset.name || asset.type || "Survey asset" : name;
      const entry = { title, survey, kind, subtitle: asset ? name : names[kind] };
      if (draftRows) {
        entry.editor = row.editor;
        entry.title = row.editor.label;
      }
      if (asset) {
        if (assets >= 24) continue;
        const point = toGrid(row.point);
        if (!point || !box.contains([point.ix, point.iy])) continue;
        surveys.push({ ...entry, point, type:asset.type, icon: String(asset.icon || "📍").slice(0, 12),
          stroke: color(asset.color, "#f0d18a") });
        assets++;
        continue;
      }
      if (shapes >= 48 || !budget.left) continue;
      const strokes = [], fills = [];
      const rings = ringsOf(row.points);
      let incomplete = false;
      for (const ring of rings) {
        const points = convert(ring);
        if (points.length < 2) continue;
        strokes.push(...segments(points, row.polygon, budget));
        if (row.polygon && fillBudget > 0) {
          // Clip the fill separately so the edge of the scene never becomes
          // a false survey boundary. Keep holes together with even-odd fill.
          const poly = L.PolyUtil.clipPolygon(points.map(p => L.point(p.ix, p.iy)), box);
          if (poly.length >= 3) {
            const step = Math.max(1, Math.ceil(poly.length / Math.min(256, fillBudget)));
            if (step > 1) incomplete = true;
            const fill = poly.filter((_, i) => i % step === 0).map(p => ({ ix: p.x, iy: p.y }));
            if (fill.length >= 3) fills.push(fill);
            fillBudget -= fill.length;
          }
        } else if (row.polygon) incomplete = true;
        if (!budget.left) {
          incomplete = true;
          break;
        }
      }
      // Never paint across missing holes in a simplified draft polygon.
      if (draftRows && incomplete) {
        limited = true;
        if (rings.length > 1) fills.length = 0;
      }
      if (!strokes.length && !fills.length) continue;
      const stroke = color(style.color, "#76e7bf");
      surveys.push({ ...entry, strokes, fills, stroke, fill: color(style.fillColor, stroke),
        opacity: Math.min(0.24, Math.max(0, Number(style.fillOpacity) || 0)),
        weight: Math.min(5, Math.max(1, Number(style.weight) || 2)) });
      shapes++;
    }
    const coverage = draftRows ? [] : window.GridWildSurveyProgress?.inView(bounds) || [];
    return { paths, surveys, coverage, render, preview: !!draftRows,
      limited: limited || !!draftRows && surveys.length < draftRows.length };
  }

  function render({ project, terrainZAt, hit, esc, w, h, reserve }) {
    const at = p => project(p.ix, p.iy, terrainZAt(p.ix, p.iy, this.preview ? 0 : 0.44));
    const xy = p => p.x.toFixed(1) + " " + p.y.toFixed(1);
    const visible = p => p.x >= -14 && p.y >= -14 && p.x <= w + 14 && p.y <= h + 14;
    const line = parts => parts.map(({ a, b }) => {
      const start = at(a), end = at(b);
      if (Math.max(start.x, end.x) < -6 || Math.min(start.x, end.x) > w + 6 ||
          Math.max(start.y, end.y) < -6 || Math.min(start.y, end.y) > h + 6) return "";
      return "M" + xy(start) + "L" + xy(end);
    }).join("");
    let ground = "", pins = "";
    if (this.coverage?.length) {
      const corner = (ix, iy) => xy(at({ ix, iy }));
      const d = this.coverage.map(([x, y]) =>
        "M" + corner(x, y) + "L" + corner(x + 1, y) + "L" + corner(x + 1, y + 1) + "L" + corner(x, y + 1) + "Z"
      ).join("");
      ground += `<path data-layer="survey-coverage" pointer-events="none" d="${d}" fill="#23e7ac" fill-opacity=".44" stroke="#105a4b" stroke-width="1"/>`;
    }
    this.surveys.forEach((row, index) => {
      const group = `<g data-layer="survey-${row.kind}"${hit("survey", index)} aria-label="${esc(row.title)}">`;
      if (row.point) {
        const { ix, iy } = row.point;
        const z = terrainZAt(ix, iy);
        const p = project(ix, iy, z);
        if (!visible(p)) return;
        reserve?.(p.x, p.y, 12, 12);
        if (window.GridWildSurveyModels && !row.editor?.imported && (this.preview || p.scale >= 4)) {
          pins += group + window.GridWildSurveyModels.station(row, p, project, z) + "</g>";
          return;
        }
        pins += group + `<circle cx="${p.x}" cy="${p.y}" r="10" fill="#282019" stroke="${row.stroke}" stroke-width="2"/>
          <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="11" fill="#fff2da">${esc(row.icon)}</text></g>`;
        return;
      }
      const d = line(row.strokes);
      const fill = row.fills.map(ring => "M" + ring.map(p => xy(at(p))).join("L") + "Z").join("");
      if (!d && !fill) return;
      const dash = row.kind === "route" ? ' stroke-dasharray="6 4"' : "";
      ground += group +
        (fill ? `<path data-area="" d="${fill}" fill="${row.fill}" fill-opacity="${row.opacity}" fill-rule="evenodd"/>` : "") +
        (d ? `<path data-stroke="" d="${d}" stroke="${row.stroke}" stroke-width="${row.weight}" fill="none"${dash}/>` : "") + "</g>";
    });
    this.paths.forEach((row, index) => {
      let edge = "", core = "";
      for (const sample of row.samples) {
        const d = line(sample.parts);
        if (!d) continue;
        edge += d;
        core += `<path d="${d}" stroke="${sample.color}" stroke-width="4"/>`;
      }
      if (!edge) return;
      ground += `<g data-layer="path-ribbon"${hit("path", index)} fill="none" stroke-linecap="round">
        <path d="${edge}" stroke="${row.theme.edge}" stroke-width="7"/>${core}`;
      row.ends.forEach((point, i) => {
        if (!point) return;
        const p = at(point);
        if (visible(p)) ground += `<circle cx="${p.x}" cy="${p.y}" r="4" stroke="${row.theme.edge}" fill="${i ? row.theme.data : row.theme.light}"/>`;
      });
      ground += "</g>";
    });
    return { ground, pins };
  }

  window.GridWildHereFeatures = { prepare };
})();
