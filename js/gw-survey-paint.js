// A painted area occupies one geometry slot, like an outline. Keep the exact
// grid indices as the source of truth, including holes and disconnected islands.
/* global module */
(function () {
  const limit = 2400;
  function cells(points) {
    const rows = points?.[0]?.gridCells;
    if (!Array.isArray(rows)) return null;
    return rows
      .slice(0, limit)
      .filter(
        (row) =>
          Array.isArray(row) &&
          row.length === 2 &&
          row.every((n) => Number.isSafeInteger(n) && Math.abs(n) < 4000000)
      );
  }

  // Trace exposed edges with the selected square on the left. Turn left at
  // diagonal contacts so adjacent corners don't join disconnected components.
  function loops(rows) {
    const selected = new Set(rows.map((pair) => pair.join(",")));
    const edges = new Map();
    function edge(x, y, d) {
      const key = x + "," + y;
      edges.set(key, (edges.get(key) || 0) | (1 << d));
    }
    for (const [x, y] of rows) {
      if (!selected.has(x + "," + (y - 1))) edge(x, y, 0);
      if (!selected.has(x + 1 + "," + y)) edge(x + 1, y, 1);
      if (!selected.has(x + "," + (y + 1))) edge(x + 1, y + 1, 2);
      if (!selected.has(x - 1 + "," + y)) edge(x, y + 1, 3);
    }
    const rings = [];
    for (const start of edges.keys()) {
      let key = start,
        [x, y] = key.split(",").map(Number),
        previous = -1;
      const ring = [];
      do {
        const mask = edges.get(key);
        const d = [(previous + 1) % 4, previous, (previous + 3) % 4, (previous + 2) % 4].find(
          (dir) => dir >= 0 && mask & (1 << dir)
        );
        if (d === undefined) throw Error("Incomplete grid edge");
        const left = mask & ~(1 << d);
        if (left) edges.set(key, left);
        else edges.delete(key);
        if (previous !== d) ring.push([x, y]);
        x += [1, 0, -1, 0][d];
        y += [0, 1, 0, -1][d];
        previous = d;
        key = x + "," + y;
      } while (key !== start);
      rings.push(ring);
      // The start corner can also belong to a second island.
      if (edges.has(start)) {
        const mask = edges.get(start);
        edges.delete(start);
        edges.set(start, mask);
      }
    }
    return rings;
  }
  function polygon(points) {
    const rows = cells(points);
    if (!rows) return points.filter((p) => p?.lat != null).map((p) => [p.lat, p.lng]);
    const grid = window.GridWildGrid;
    return loops(rows).map((ring) => ring.map(([x, y]) => grid.cellBounds(x, y).sw));
  }

  function start({ root, map, initial = [], name, color, replace, allowOutline, finish }) {
    const grid = window.GridWildGrid;
    let selected = new Map(initial.map((pair) => [pair.join(","), pair]));
    const host = root.querySelector(".gw-cd-map");
    const canvas = document.createElement("canvas"),
      bar = document.createElement("section");
    canvas.className = "gw-brush-grid";
    const ctx = canvas.getContext("2d");
    bar.className = "gw-brush";
    bar.setAttribute("aria-label", name + " squares");
    bar.innerHTML = `<output></output>
    <div><button>Paint</button><button>Erase</button><button>Pan</button><button>Outline</button></div>
    <div><button>Undo</button><button>Redo</button><button>Cancel</button><button>Done</button></div>`;
    const [paint, erase, pan, outline, undo, redo, cancel, done] = bar.querySelectorAll("button");
    const status = bar.querySelector("output");
    root.classList.add("gw-brushing");
    const outside = Array.from(root.children).filter((el) => el !== host && !el.inert);
    for (const el of outside) el.inert = true;
    host.append(canvas);
    function layout() {
      const container = root.classList.contains("gw-cd-compact") ? root : host;
      if (bar.parentNode !== container) container.append(bar);
    }
    layout();
    window.GridWildHereSelection.bindTouchButtons(bar);
    const undoStack = [],
      redoStack = [];
    let tool = paint,
      frame = null,
      stroke = null;
    const minZoom = 17;
    const originalZoom = map.getZoom();
    if (originalZoom < 19) map.setZoom(19, { animate: false });
    function metrics() {
      const { x: w, y: h } = map.getSize(),
        crs = map.options.crs;
      const origin = crs.project(map.containerPointToLatLng([0, 0]));
      const east = crs.project(map.containerPointToLatLng([w, 0]));
      return {
        w,
        h,
        west: origin.x / grid.gridSizeM,
        north: origin.y / grid.gridSizeM,
        step: (w * grid.gridSizeM) / (east.x - origin.x)
      };
    }
    function draw() {
      const { w, h, west, north, step } = metrics();
      if (!w || !h || !Number.isFinite(step) || step <= 0) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.66;
      ctx.beginPath();
      for (const [ix, iy] of selected.values()) {
        const x = (ix - west) * step,
          y = (north - iy - 1) * step;
        if (x > w || y > h || x + step < 0 || y + step < 0) continue;
        ctx.fillRect(x, y, step + 0.2, step + 0.2);
        if (step < 4) continue;
        // Give the perimeter a contrasting edge even over green park fills.
        if (!selected.has(grid.cellKey(ix, iy + 1))) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + step, y);
        }
        if (!selected.has(grid.cellKey(ix, iy - 1))) {
          ctx.moveTo(x, y + step);
          ctx.lineTo(x + step, y + step);
        }
        if (!selected.has(grid.cellKey(ix + 1, iy))) {
          ctx.moveTo(x + step, y);
          ctx.lineTo(x + step, y + step);
        }
        if (!selected.has(grid.cellKey(ix - 1, iy))) {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + step);
        }
      }
      ctx.globalAlpha = 1;
      if (step >= 4) {
        ctx.lineCap = "round";
        ctx.strokeStyle = "#372b20";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = "#ffe393";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.beginPath();
        for (let x = (Math.ceil(west) - west) * step; x < w; x += step) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        for (let y = (north - Math.floor(north)) * step; y < h; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
        }
        ctx.strokeStyle = "#2f231960";
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
      const count = selected.size;
      const hint =
        count === limit
          ? "Limit reached"
          : tool === pan
            ? "Drag or pinch"
            : replace
              ? "Replaces outline"
              : tool === erase
                ? "Drag to erase"
                : "Drag to paint";
      status.textContent =
        name + " · " + count + " " + (count === 1 ? "square" : "squares") + " · " + hint;
      undo.disabled = !undoStack.length;
      redo.disabled = !redoStack.length;
      done.disabled = !count;
      outline.hidden = !allowOutline;
      outline.disabled = !!undoStack.length;
    }
    function request() {
      if (frame === null)
        frame = requestAnimationFrame(() => {
          frame = null;
          draw();
        });
    }
    function mode(btn) {
      if (stroke) return;
      tool = btn;
      for (const b of [paint, erase, pan]) b.setAttribute("aria-pressed", String(btn === b));
      canvas.style.pointerEvents = tool === pan ? "none" : "auto";
      if (tool !== pan) {
        map.stop();
        if (map.getZoom() < minZoom) map.setZoom(minZoom, { animate: false });
      }
      draw();
    }
    function move(evt) {
      if (!stroke || stroke.id !== evt.pointerId) return;
      const { rect, west, north, step, w, h } = stroke;
      const x = evt.clientX - rect.left,
        y = evt.clientY - rect.top;
      if (x < 0 || x >= w || y < 0 || y >= h) {
        stroke.last = null;
        return;
      }
      const point = { ix: west + x / step, iy: north - y / step };
      window.GridWildHereSelection.trace(stroke.last || point, point, (ix, iy) => {
        const key = grid.cellKey(ix, iy);
        if (tool === erase) selected.delete(key);
        else if (selected.size < limit) selected.set(key, [ix, iy]);
      });
      stroke.last = point;
      request();
    }
    canvas.onpointerdown = (e) => {
      if (stroke || e.button !== 0 || tool === pan) return;
      const params = metrics();
      if (!(params.step >= 4)) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      stroke = {
        ...params,
        id: e.pointerId,
        rect: canvas.getBoundingClientRect(),
        before: new Map(selected)
      };
      move(e);
    };
    canvas.onpointermove = move;
    canvas.onpointerup =
      canvas.onpointercancel =
      canvas.onlostpointercapture =
        (e) => {
          if (e.pointerId !== stroke?.id) return;
          if (e.type === "pointerup") {
            move(e);
            if (selected.size !== stroke.before.size) {
              undoStack.push(stroke.before);
              if (undoStack.length > 30) undoStack.shift();
              redoStack.length = 0;
            }
          } else selected = stroke.before;
          stroke = null;
          request();
        };
    canvas.oncontextmenu = (e) => e.preventDefault();
    function history(from, to) {
      if (stroke || !from.length) return;
      to.push(selected);
      selected = from.pop();
      draw();
    }
    undo.onclick = () => history(undoStack, redoStack);
    redo.onclick = () => history(redoStack, undoStack);
    for (const b of [paint, erase, pan]) b.onclick = () => mode(b);
    cancel.onclick = () => {
      if (originalZoom < 19) map.setZoom(originalZoom, { animate: false });
      finish(null);
    };
    outline.onclick = () => {
      if (originalZoom < 19) map.setZoom(originalZoom, { animate: false });
      finish("outline");
    };
    done.onclick = () => {
      if (!stroke && selected.size) finish([{ gridCells: Array.from(selected.values()) }]);
    };
    map.on("move zoom resize", request);
    mode(paint);
    return {
      layout,
      destroy() {
        map.off("move zoom resize", request);
        if (frame !== null) cancelAnimationFrame(frame);
        canvas.remove();
        bar.remove();
        root.classList.remove("gw-brushing");
        for (const el of outside) el.inert = false;
      }
    };
  }
  const api = { cells, loops, polygon, start, limit };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildSurveyPaint = api;
})();
