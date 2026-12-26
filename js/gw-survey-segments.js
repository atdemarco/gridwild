// A temporary, shared picker for the 2D and 3D survey editors. The saved
// survey only receives ordinary path vertices and labels, never tile IDs.
(function () {
  const ns = "http://www.w3.org/2000/svg";
  const title = (line) =>
    line.name || line.pathType.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
  const length = (n) => window.GridWildUnits?.formatDistance(n) || Math.round(n) + " m";
  const describe = (line) => title(line) + " · " + length(line.lengthMeters);
  function key(points) {
    const coords = points.map((p) => p.lat.toFixed(6) + "," + p.lng.toFixed(6));
    const forward = coords.join(";");
    const reverse = coords.reverse().join(";");
    return forward < reverse ? forward : reverse;
  }

  function picker(host, existing, finish) {
    const present = new Set(existing.map(key)),
      selected = new Map();
    const panel = document.createElement("section");
    panel.className = "gw-map-segments";
    panel.setAttribute("aria-label", "Map segments");
    panel.innerHTML =
      '<output></output><div class="gw-segment-choices"></div><div class="gw-segment-controls"><button type="button" data-segment="cancel">Cancel</button><button type="button" data-segment="add" disabled>Add paths</button></div>';
    const output = panel.querySelector("output"),
      choices = panel.querySelector(".gw-segment-choices"),
      add = panel.querySelector("[data-segment=add]");
    host.append(panel);
    window.GridWildHereSelection.bindTouchButtons(panel);
    const group = document.createElementNS(ns, "g");
    group.setAttribute("data-layer", "map-segments");
    group.setAttribute("pointer-events", "none");
    const paths = ["#213d38", "#81f4d2", "#472c10", "#ffd366"].map((color, i) => {
      const path = document.createElementNS(ns, "path");
      for (const [name, v] of Object.entries({
        fill: "none",
        stroke: color,
        "stroke-width": [5, 2.5, 8, 5][i],
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "vector-effect": "non-scaling-stroke"
      }))
        path.setAttribute(name, v);
      group.append(path);
      return path;
    });
    const ends = paths.slice(0, 2).map((path, i) => {
      const dots = path.cloneNode(false);
      dots.setAttribute("stroke-width", i ? 4 : 7);
      group.append(dots);
      return dots;
    });
    let lines = [],
      drawn = [],
      scale = 1;
    function say(text) {
      output.textContent = text;
      add.disabled = !selected.size;
      const meters = [...selected.values()].reduce((sum, line) => sum + line.lengthMeters, 0);
      add.textContent = selected.size
        ? "Add " + selected.size + " · " + length(meters)
        : "Add paths";
    }
    function setFeatures(data, area, message) {
      choices.replaceChildren();
      drawn = [];
      lines = [];
      const model = window.GridWildPathModel;
      if (data && model) {
        const features = [...(data.trails || []), ...(data.roads || [])];
        for (const line of model.build(features, { streets: true })) {
          if (!area.intersects(window.L.latLngBounds(line.points))) continue;
          const id = key(line.points);
          if (present.has(id)) continue;
          lines.push({ ...line, key: id });
        }
      }
      say(
        message ||
          (lines.length
            ? "Tap mint sections to select · Tap gold to remove"
            : "No new mapped sections here. Move the map or draw by hand.")
      );
      paint();
    }
    function paint() {
      const d = ["", ""];
      for (const row of drawn) d[selected.has(row.line.key) ? 1 : 0] += row.d;
      paths.forEach((path, i) => path.setAttribute("d", d[Math.floor(i / 2)]));
    }
    function render(svg, project, clip, ratio = 1) {
      scale = ratio;
      drawn = [];
      const { width, height } = svg.viewBox.baseVal;
      const pt = (p) => p.x.toFixed(1) + " " + p.y.toFixed(1);
      const dots = new Set();
      for (const line of lines) {
        const pairs = [];
        let d = "";
        for (let i = 1; i < line.points.length; i++) {
          const a = line.points[i - 1],
            b = line.points[i];
          const part = clip ? clip(a, b) : { a, b };
          if (!part) continue;
          const u = project(part.a),
            v = project(part.b);
          if (
            Math.max(u.x, v.x) < 0 ||
            Math.max(u.y, v.y) < 0 ||
            Math.min(u.x, v.x) > width ||
            Math.min(u.y, v.y) > height
          )
            continue;
          pairs.push([u, v]);
          d += "M" + pt(u) + "L" + pt(v);
          if (i === 1) dots.add(pt(u));
          if (i === line.points.length - 1) dots.add(pt(v));
        }
        if (d) drawn.push({ line, pairs, d });
      }
      const markers = dots.size < 350 ? [...dots].map((p) => "M" + p + "h0").join("") : "";
      for (const path of ends) path.setAttribute("d", markers);
      if (group.parentNode !== svg) svg.append(group);
      paint();
    }
    function toggle(line) {
      choices.replaceChildren();
      if (selected.has(line.key)) {
        selected.delete(line.key);
        say("Removed · " + describe(line));
      } else {
        selected.set(line.key, line);
        say(describe(line) + (line.partial ? " · Map edge" : ""));
      }
      paint();
    }
    function pick(point) {
      const hits = [];
      for (const { line, pairs } of drawn) {
        let best = Infinity;
        for (const [a, b] of pairs)
          best = Math.min(best, window.L.LineUtil.pointToSegmentDistance(point, a, b) * scale);
        if (best <= 14) hits.push({ best, line, pairs });
      }
      choices.replaceChildren();
      hits.sort((a, b) => a.best - b.best);
      if (!hits.length) return say("Tap a highlighted road or trail.");
      if (hits.length === 1 || hits[1].best > hits[0].best + 5) return toggle(hits[0].line);
      say("Choose a section");
      const matrix = group.getScreenCTM();
      const rotation = matrix ? Math.atan2(matrix.b, matrix.a) : 0;
      for (const { line, pairs } of hits.filter((h) => h.best <= hits[0].best + 5)) {
        const button = document.createElement("button");
        button.type = "button";
        // Give otherwise identical branches at a junction a screen-relative direction.
        const distance = (p) => Math.hypot(p.x - point.x, p.y - point.y);
        const a = pairs[0][0],
          b = pairs.at(-1)[1];
        const end = distance(a) > distance(b) ? a : b;
        const angle = Math.atan2(end.y - point.y, end.x - point.x) + rotation;
        const arrow = "→↘↓↙←↖↑↗"[(Math.round((angle * 4) / Math.PI) + 8) % 8];
        button.textContent =
          arrow + " " + (selected.has(line.key) ? "Remove · " : "") + describe(line);
        button.onclick = () => toggle(line);
        choices.append(button);
      }
    }
    panel.querySelector("[data-segment=cancel]").onclick = () => finish([]);
    add.onclick = () =>
      finish(
        [...selected.values()].map((line) => ({
          name: title(line),
          points: line.points.map(({ lat, lng }) => ({ lat, lng }))
        }))
      );
    const gridPoints = new WeakMap();
    function render3d(svg, world, project, scale) {
      const crs = window.map.options.crs;
      function grid(p) {
        if (!gridPoints.has(p)) {
          const q = crs.project(p);
          gridPoints.set(p, { ix: q.x / world.gridSizeM, iy: q.y / world.gridSizeM });
        }
        return gridPoints.get(p);
      }
      render(
        svg,
        (p) => project(p.ix, p.iy, world.elevation.zAt(p.ix, p.iy)),
        (a, b) =>
          window.GridWildHereSvg.clipSegmentToCellBounds(grid(a), grid(b), world.renderBounds, 0),
        scale
      );
    }
    return {
      pick,
      render,
      setFeatures,
      render3d,
      destroy() {
        group.remove();
        panel.remove();
      }
    };
  }

  function open2d(root, map, existing, finish) {
    const host = root.querySelector(".gw-cd-map");
    const svg = document.createElementNS(ns, "svg");
    svg.classList.add("gw-segment-overlay");
    map.getContainer().parentElement.append(svg);
    const picker2d = picker(host, existing, finish);
    const outside = [...root.children].filter((el) => el !== host && !el.inert);
    for (const el of outside) el.inert = true;
    root.classList.add("gw-picking-segments");
    map.dragging.enable();
    let revision = 0,
      timer,
      frame;
    function draw() {
      frame = null;
      const { x, y } = map.getSize();
      svg.setAttribute("viewBox", "0 0 " + x + " " + y);
      picker2d.render(svg, (p) => map.latLngToContainerPoint(p));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function load() {
      const request = ++revision;
      clearTimeout(timer);
      const area = map.getBounds();
      if (map.getZoom() < 16) {
        picker2d.setFeatures(null, area, "Zoom in to pick mapped sections.");
        return;
      }
      picker2d.setFeatures(null, area, "Loading mapped sections…");
      timer = setTimeout(async () => {
        let data;
        try {
          data = await window.GridWildOsmFeaturesLayer?.readPlanningFeatures?.(area);
        } catch {
          /* Keep manual paths available offline. */
        }
        if (request !== revision) return;
        picker2d.setFeatures(
          data,
          area,
          data ? "" : "Map detail unavailable. Zoom in or draw by hand."
        );
        draw();
      }, 150);
    }
    map.on("move zoom", schedule);
    map.on("moveend resize", load);
    load();
    return {
      pick: picker2d.pick,
      destroy() {
        ++revision;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        map.off("move zoom", schedule);
        map.off("moveend resize", load);
        root.classList.remove("gw-picking-segments");
        for (const el of outside) el.inert = false;
        picker2d.destroy();
        svg.remove();
      }
    };
  }
  window.GridWildSurveySegments = { picker, open2d };
})();
