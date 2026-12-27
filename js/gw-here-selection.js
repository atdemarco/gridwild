// A temporary SVG overlay on the current 3D frame. Nothing runs between strokes.
/* global DOMPoint, module */
(function () {
  // Traverse crossed grid lines so quick swipes don't leave holes. At an exact
  // corner, enter the diagonal square without selecting either adjoining one.
  function trace(from, to, visit) {
    let x = Math.floor(from.ix), y = Math.floor(from.iy);
    const endX = Math.floor(to.ix), endY = Math.floor(to.iy);
    const dx = to.ix - from.ix, dy = to.iy - from.iy;
    const sx = Math.sign(dx), sy = Math.sign(dy);
    visit(x, y);
    while (x !== endX || y !== endY) {
      const tx = x === endX ? Infinity : (x + (sx > 0 ? 1 : 0) - from.ix) / dx;
      const ty = y === endY ? Infinity : (y + (sy > 0 ? 1 : 0) - from.iy) / dy;
      if (tx <= ty) x += sx;
      if (ty <= tx) y += sy;
      visit(x, y);
    }
  }

  // A fast paint stroke can suppress the next synthesized click on mobile.
  // Dispatch the button once on touch release, never through to the map.
  function bindTouchButtons(bar) {
    bar.addEventListener("touchend", event => {
      const button = event.target.closest("button");
      if (!button || !event.cancelable) return;
      event.preventDefault();
      const finger = event.changedTouches[0];
      if (!event.touches.length && finger &&
          button.contains(document.elementFromPoint(finger.clientX, finger.clientY))) button.click();
    }, { passive: false });
  }

  function start(host, scene, hud, limit, finish, feedback) {
    const svg = host?.querySelector('svg[role="img"]');
    const hit = window.GridWildHereInteractions;
    if (!svg || !hit?.groundGrid || !scene?.world.cells.length) return null;
    const { world, view } = scene;
    const { project } = window.GridWildHereSvg.projection(world, view);
    const rows = hit.groundGrid(world, project);
    const origin = rows[0][0];
    const points = rows.map(row => row.map(v => v.x.toFixed(2) + "," + v.y.toFixed(2)));
    const grid = points.map(row => "M" + row.join("L"));
    for (let x = 0; x < points[0].length; x++)
      grid.push("M" + points.map(row => row[x]).join("L"));

    const layer = document.createElementNS(svg.namespaceURI, "g");
    layer.setAttribute("data-layer", "selection-preview");
    layer.innerHTML = '<path fill="none" stroke="#352614" stroke-opacity=".38" stroke-width=".7"/>' +
      '<path fill="#ffcf54" fill-opacity=".48" stroke="#fff2a5" stroke-width="1.4"/>';
    layer.firstChild.setAttribute("d", grid.join(""));
    const selectedPath = layer.lastChild;
    const tiles = world.illuminated;
    if (tiles) layer.insertAdjacentHTML("beforeend", tiles.accents(""));
    const accents = tiles && layer.lastChild;
    const changedPaths = [];
    feedback?.clear();
    svg.append(layer);

    const bar = document.createElement("div");
    bar.id = "gwHerePaint";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Select grid squares");
    bar.innerHTML = `
      <output>Drag across the grid to select squares</output>
      <button type="button" aria-pressed="true">Paint</button>
      <button type="button" aria-pressed="false">Erase</button>
      <button type="button">Cancel</button>
      <button type="button" disabled>Done</button>`;
    const [paint, erase, cancel, done] = bar.querySelectorAll("button");
    const status = bar.querySelector("output");
    const cells = new Map();
    let erasing = false, pointer = null, last = null, frame = null;
    hud.append(bar);
    document.body.classList.add("gw-painting-3d");

    function mode(value) {
      erasing = value;
      paint.setAttribute("aria-pressed", String(!value));
      erase.setAttribute("aria-pressed", String(value));
      last = null;
    }
    paint.onclick = () => mode(false);
    erase.onclick = () => mode(true);
    cancel.onclick = () => finish(null);
    done.onclick = () => finish(Array.from(cells.values()));
    bindTouchButtons(bar);

    function cellPath(i,j) {
      const a = points[j], b = points[j + 1];
      return "M" + a[i] + "L" + a[i + 1] + "L" + b[i + 1] + "L" + b[i] + "Z";
    }

    function draw() {
      frame = null;
      const paths = [];
      let corners = "";
      for (const { ix, iy } of cells.values()) {
        const i = ix-origin.ix, j = iy-origin.iy;
        paths.push(cellPath(i,j));
        if (accents) corners += tiles.corners([rows[j][i],rows[j][i+1],rows[j+1][i+1],rows[j+1][i]]);
      }
      if (accents) accents.setAttribute("d", corners);
      selectedPath.setAttribute("d", paths.join(""));
      if (changedPaths.length) {
        feedback.paint(layer, changedPaths.join(""), erasing);
        changedPaths.length = 0;
      }
    }

    function stroke(event) {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const point = p.x >= 0 && p.x <= view.w && p.y >= 0 && p.y <= view.h &&
        hit.groundAt(world, project, p, rows);
      if (!point) {
        last = null;
        status.textContent = "Paint inside the visible grid";
        return;
      }
      let changed = false;
      trace(last || point, point, (ix, iy) => {
        const i = ix - origin.ix, j = iy - origin.iy;
        if (i < 0 || j < 0 || j >= rows.length - 1 || i >= rows[0].length - 1) return;
        const key = window.GridWildGrid.cellKey(ix, iy);
        if (erasing) {
          if (!cells.delete(key)) return;
        } else if (!cells.has(key) && cells.size < limit) {
          cells.set(key, { ix, iy });
        } else return;
        changed = true;
        if (changedPaths.length < 24 && feedback?.enabled()) changedPaths.push(cellPath(i,j));
      });
      last = point;
      if (changed && frame === null) frame = requestAnimationFrame(draw);
      done.disabled = !cells.size;
      const label = cells.size === limit ? limit + " square limit · erase to adjust" :
        cells.size + (cells.size === 1 ? " square selected" : " squares selected");
      if (status.textContent !== label) status.textContent = label;
    }

    function input(event) {
      event.stopImmediatePropagation();
      if (event.cancelable) event.preventDefault();
      if (event.type === "pointerdown" && pointer === null && event.isPrimary && event.button === 0) {
        pointer = event.pointerId;
        host.setPointerCapture(pointer);
      }
      if (event.pointerId !== pointer) return;
      if (event.type === "pointerdown" || event.type === "pointermove" || event.type === "pointerup")
        stroke(event);
      if (event.type !== "pointermove" && event.type !== "pointerdown") {
        pointer = null;
        last = null;
      }
    }
    const events = new AbortController();
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture", "wheel"])
      host.addEventListener(type, input, { capture: true, passive: false, signal: events.signal });

    return {
      stop() {
        feedback?.clear();
        events.abort();
        if (pointer !== null && host.hasPointerCapture(pointer)) host.releasePointerCapture(pointer);
        if (frame !== null) cancelAnimationFrame(frame);
        document.body.classList.remove("gw-painting-3d");
        layer.remove();
        bar.remove();
      }
    };
  }
  const api = { trace, start, bindTouchButtons };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereSelection = api;
})();
