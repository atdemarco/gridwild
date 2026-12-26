// The only temporary geometry lives in a single unfinished stroke or shape.
// Done sends ordinary survey points to the shared 2D editor and undo history.
(function () {
  function mount(editor, dialog, refresh) {
    const find = (s) => dialog.querySelector(s);
    const actions = find(".gw-plan-place"),
      hint = find(".gw-plan-hint"),
      tray = find(".gw-plan-objects");
    const palette = find(".gw-plan-library");
    const paint = window.GridWildSurveyPaint,
      selection = window.GridWildHereSelection;
    const grid = window.GridWildGrid,
      crs = window.map.options.crs;
    let mode = "",
      item,
      points = [],
      cells = new Map(),
      vertex = -1,
      orbit = false;
    let frame, overlay, projection, rows, origin, screen, stroke, model, mesh;
    let segments, mapData;
    const undo = [],
      redo = [];
    const painting = () => mode === "paint" || mode === "erase";
    const drawing = () => painting() || mode === "path" || mode === "outline";
    const history = () => (painting() ? new Map(cells) : points.slice());
    const restore = (value) => {
      if (painting()) cells = value;
      else points = value;
      vertex = -1;
      update();
      schedule();
    };
    function remember(before = history()) {
      undo.push(before);
      if (undo.length > 40) undo.shift();
      redo.length = 0;
    }
    const outside = Array.from(editor.root.children).filter(
      (el) => !el.matches(".gw-cd-map") && !el.inert
    );
    function begin(next, existing = null) {
      segments?.destroy();
      segments = null;
      item = existing;
      mode = next;
      orbit = false;
      vertex = -1;
      stroke = null;
      undo.length = redo.length = 0;
      cells = new Map((paint.cells(item?.points) || []).map((pair) => [pair.join(","), pair]));
      points = item && !painting() ? item.points.slice() : [];
      model = window.GridWildSurveyModels.library[0];
      for (const el of outside) el.inert = !!mode;
      find("[data-back]").disabled = !!mode;
      if (mode === "segments") {
        segments = window.GridWildSurveySegments.picker(
          find("footer"),
          editor.survey.geometries.paths,
          (parts) => {
            begin(parts.length ? "" : "path");
            if (parts.length) editor.addSegments(parts);
          }
        );
        segments.setFeatures(...mapData);
      }
      refresh();
    }
    function choose(entry) {
      if (entry.imported) {
        hint.textContent = "Imported geometry is read-only.";
        return;
      }
      editor.select(entry.kind, entry.index);
      refresh();
    }
    function button(key, label, on = false, disabled = false) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.place = key;
      b.textContent = label;
      b.disabled = disabled;
      if (on) b.setAttribute("aria-pressed", "true");
      actions.append(b);
    }
    function update() {
      actions.replaceChildren();
      actions.classList.toggle("gw-plan-brush", painting());
      tray.hidden = !!mode;
      palette.hidden = mode !== "asset";
      if (!mode) {
        const selected = editor.selected;
        if (selected) {
          button("edit", "Edit");
          if (selected.kind === "asset") button("move", "Move");
          else button("reshape", paint.cells(selected.points) ? "Edit squares" : "Reshape");
          button("delete", "Delete");
          button("deselect", "Done");
          const name =
            selected.kind === "asset"
              ? editor.survey.geometries.assets[selected.index].name
              : editor.label(selected.kind, selected.index);
          hint.textContent = name || "Selected";
        } else {
          button("area", "Area");
          button("path", "Path");
          button("asset", "Asset");
          button("undo", "Undo", false, findRoot("#gwCdUndo").disabled);
          button("redo", "Redo", false, findRoot("#gwCdRedo").disabled);
          hint.textContent = "Drag to orbit · Pinch to zoom · Tap to select";
        }
        return;
      }
      if (mode === "path" && !item && !points.length) button("segments", "Map segments");
      if (painting()) {
        button("paint", "Paint", !orbit && mode === "paint");
        button("erase", "Erase", !orbit && mode === "erase");
        if (!item) button("outline", "Outline", false, !!cells.size);
      }
      if (drawing()) {
        button("orbit", "Orbit", orbit);
        if (vertex >= 0)
          button("remove", "Remove point", false, points.length <= (mode === "path" ? 2 : 3));
        button("undo", "Undo", false, !undo.length);
        button("redo", "Redo", false, !redo.length);
      }
      button("cancel", "Cancel");
      if (drawing())
        button(
          "done",
          "Done",
          false,
          painting() ? !cells.size : points.length < (mode === "path" ? 2 : 3)
        );
      info();
    }
    function findRoot(s) {
      return editor.root.querySelector(s);
    }
    function info() {
      if (orbit) hint.textContent = "Drag to look around · Tap Orbit again to resume";
      else if (painting())
        hint.textContent =
          cells.size +
          " squares · " +
          (cells.size === paint.limit
            ? "Limit reached"
            : mode === "paint"
              ? "Drag to paint"
              : "Drag to erase");
      else if (mode === "move") hint.textContent = "Tap the station’s new location";
      else if (mode === "asset")
        hint.textContent = "Tap the ground to place a " + model.name.toLowerCase();
      else if (vertex >= 0) hint.textContent = "Tap a new location or remove point " + (vertex + 1);
      else if (item) hint.textContent = "Tap a point to move it or tap beside an edge to insert";
      else
        hint.textContent =
          points.length +
          " points · Tap to add " +
          (mode === "path" ? "a path point" : "an outline corner");
    }
    for (const m of window.GridWildSurveyModels.library) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.model = m.type;
      b.innerHTML = m.thumbnail;
      b.append(m.name);
      b.onclick = () => {
        model = m;
        for (const v of palette.children) v.setAttribute("aria-pressed", String(v === b));
        info();
      };
      palette.append(b);
    }
    actions.onclick = (e) => {
      if (stroke) return;
      const selected = editor.selected;
      const k = e.target.closest("button")?.dataset.place;
      switch (k) {
        case "area":
          return begin("paint");
        case "reshape":
          return begin(
            paint.cells(selected.points) ? "paint" : selected.kind === "path" ? "path" : "outline",
            selected
          );
        case "move":
        case "segments":
        case "path":
        case "outline":
          return begin(k);
        case "asset":
          begin(k);
          palette.firstChild.click();
          return;
        case "edit":
          return editor.edit();
        case "delete":
          return editor.remove();
        case "deselect":
          editor.deselect();
          return refresh();
        case "paint":
        case "erase":
          orbit = false;
          mode = k;
          return update();
        case "orbit":
          orbit = !orbit;
          return update();
        case "undo":
        case "redo": {
          if (!mode) return editor[k]();
          const [from, to] = k === "undo" ? [undo, redo] : [redo, undo];
          if (!from.length) return;
          to.push(history());
          return restore(from.pop());
        }
        case "remove":
          remember();
          points.splice(vertex, 1);
          vertex = -1;
          update();
          schedule();
          return;
        case "cancel":
          return begin("");
        case "done": {
          const result = painting() ? [{ gridCells: [...cells.values()] }] : points;
          const kind = mode,
            selectedItem = item;
          begin("");
          editor.commit(kind, result, selectedItem);
        }
      }
    };
    selection.bindTouchButtons(actions);
    selection.bindTouchButtons(palette);
    function xyz(p) {
      const q = crs.project(window.L.latLng(p));
      return projection(q.x / grid.gridSizeM, q.y / grid.gridSizeM);
    }
    const pair = (p) => p.x.toFixed(2) + "," + p.y.toFixed(2);
    function render(svg, world, project, scale) {
      if (segments) return segments.render3d(svg, world, project, scale);
      if (!drawing()) return;
      const bounds = world.renderBounds;
      mesh = {
        cells: [
          { ix: bounds.minIx, iy: bounds.minIy },
          { ix: bounds.maxIx, iy: bounds.maxIy }
        ],
        elevation: world.elevation
      };
      projection = (x, y) => project(x, y, world.elevation.zAt(x, y));
      overlay = document.createElementNS(svg.namespaceURI, "g");
      overlay.setAttribute("data-layer", "survey-drawing");
      if (painting()) {
        rows = window.GridWildHereInteractions.groundGrid(mesh, project);
        origin = rows[0][0];
        screen = rows.map((row) => row.map(pair));
        const lines = screen.map((row) => "M" + row.join("L"));
        for (let i = 0; i < screen[0].length; i++)
          lines.push("M" + screen.map((row) => row[i]).join("L"));
        overlay.innerHTML = `<path d="${lines.join("")}" fill="none" stroke="#34231166" stroke-width=".65"/>`;
      }
      overlay.append(document.createElementNS(svg.namespaceURI, "g"));
      svg.append(overlay);
      overlay.scale = scale;
      plot();
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(plot);
    }
    function plot() {
      frame = 0;
      if (!overlay || !drawing()) return;
      let d = "",
        handles = "";
      if (painting()) {
        for (const [ix, iy] of cells.values()) {
          const x = ix - origin.ix,
            y = iy - origin.iy;
          if (x < 0 || y < 0 || y >= screen.length - 1 || x >= screen[0].length - 1) continue;
          d +=
            "M" +
            screen[y][x] +
            "L" +
            screen[y][x + 1] +
            "L" +
            screen[y + 1][x + 1] +
            "L" +
            screen[y + 1][x] +
            "Z";
        }
      } else {
        const projected = points.map(xyz);
        if (points.length)
          d = "M" + projected.map(pair).join("L") + (mode === "outline" ? "Z" : "");
        handles = projected
          .map(
            (p, i) =>
              `<circle cx="${p.x}" cy="${p.y}" r="${6 / overlay.scale}" stroke="#291a0b" fill="${vertex === i ? "#ff9b37" : "#ffeaab"}"/>`
          )
          .join("");
      }
      overlay.lastChild.innerHTML = `<path d="${d}" stroke="#ffe290" stroke-width="${painting() ? 1 : 2.6}" fill="${mode === "path" ? "none" : "#f3a73f99"}"/>${handles}`;
    }

    function paintAt(p) {
      const point = p && window.GridWildHereInteractions.groundAt(mesh, projection, p, rows);
      if (!point) {
        stroke.last = null;
        return;
      }
      selection.trace(stroke.last || point, point, (x, y) => {
        if (
          x < origin.ix ||
          y < origin.iy ||
          x >= origin.ix + screen[0].length - 1 ||
          y >= origin.iy + screen.length - 1
        )
          return;
        const key = grid.cellKey(x, y);
        if (mode === "erase") cells.delete(key);
        else if (cells.size < paint.limit) cells.set(key, [x, y]);
      });
      stroke.last = point;
      info();
      schedule();
    }
    function down(e, p) {
      if (!painting() || orbit || !overlay) return false;
      if (stroke) return true;
      stroke = { id: e.pointerId, before: history() };
      paintAt(p);
      return true;
    }
    function end(e) {
      if (stroke?.id !== e.pointerId) return;
      if (e.type === "pointercancel") cells = stroke.before;
      else if (cells.size !== stroke.before.size) remember(stroke.before);
      stroke = null;
      update();
      schedule();
    }
    function tap(p, location) {
      if (!mode || orbit || painting()) return;
      if (!location) {
        hint.textContent = "Tap the ground nearer the center";
        return;
      }
      if (!drawing()) {
        if (mode === "asset") editor.asset(location, model);
        else editor.move(location);
        begin("");
        return;
      }
      const v = { lat: location.lat, lng: location.lng };
      const pts = points.map(xyz);
      if (item && vertex < 0) {
        let best = 14 / overlay.scale;
        pts.forEach((q, i) => {
          const dist = Math.hypot(p.x - q.x, p.y - q.y);
          if (dist < best) {
            best = dist;
            vertex = i;
          }
        });
        if (vertex >= 0) {
          update();
          schedule();
          return;
        }
      }
      if (points.some((q) => location.equals(q))) return;
      remember();
      if (vertex >= 0) {
        points[vertex] = v;
        vertex = -1;
      } else if (!item) points.push(v);
      else {
        let dist = Infinity,
          at = 1;
        for (let i = 0; i < pts.length - (mode === "path" ? 1 : 0); i++) {
          const d = window.L.LineUtil.pointToSegmentDistance(p, pts[i], pts[(i + 1) % pts.length]);
          if (d < dist) {
            dist = d;
            at = i + 1;
          }
        }
        points.splice(at, 0, v);
      }
      update();
      schedule();
    }
    return {
      get segments() {
        return segments;
      },
      mapData(...args) {
        mapData = args;
        segments?.setFeatures(...args);
      },
      update,
      render,
      choose,
      tap,
      down,
      end,
      move(e, p) {
        if (stroke?.id === e.pointerId) paintAt(p);
      },
      get active() {
        return !!mode;
      },
      get editing() {
        return item;
      },
      get painting() {
        return painting() && !orbit;
      },
      cancel() {
        begin("");
      },
      destroy() {
        segments?.destroy();
        cancelAnimationFrame(frame);
        for (const el of outside) el.inert = false;
      }
    };
  }
  window.GridWildSurvey3DTools = { mount };
})();
