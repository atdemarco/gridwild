// Full-screen Here only. The renderer exposes its camera and identifies the
// visible features. All geographic hit testing and metadata reads happen on demand.
/* global module, DOMPoint */
(function () {
  // Perspective-correct barycentric interpolation in a projected terrain triangle.
  function intersect(p, a, b, c) {
    const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    if (Math.abs(det) < 1e-10) return null;
    const u = ((p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y)) / det;
    const v = ((b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)) / det;
    if (u < -1e-7 || v < -1e-7 || u + v > 1.0000001) return null;
    const wa = (1 - u - v) / a.depth,
      wb = u / b.depth,
      wc = v / c.depth;
    const depth = 1 / (wa + wb + wc);
    return {
      ix: (wa * a.ix + wb * b.ix + wc * c.ix) * depth,
      iy: (wa * a.iy + wb * b.iy + wc * c.iy) * depth,
      depth
    };
  }

  function groundAt(world, project, p) {
    // Scan two rows at a time, using the same triangle strip as WebGL.
    // Shared cell boundaries include the small visual gaps between grid lines.
    function mesh(bounds, step, lift) {
      let best = null;
      function row(iy) {
        const result = [];
        for (let ix = bounds.minIx; ix <= bounds.maxIx + 1; ix += step) {
          const vertex = project(ix, iy, world.elevation.zAt(ix, iy) + lift);
          vertex.ix = ix;
          vertex.iy = iy;
          result.push(vertex);
        }
        return result;
      }
      let prev = row(bounds.minIy);
      for (let iy = bounds.minIy + step; iy <= bounds.maxIy + 1; iy += step) {
        const next = row(iy);
        for (let j = 1; j < next.length; j++) {
          const a = prev[j - 1],
            b = prev[j],
            c = next[j - 1],
            d = next[j];
          if (
            p.x < Math.min(a.x, b.x, c.x, d.x) ||
            p.x > Math.max(a.x, b.x, c.x, d.x) ||
            p.y < Math.min(a.y, b.y, c.y, d.y) ||
            p.y > Math.max(a.y, b.y, c.y, d.y)
          )
            continue;
          const hit = intersect(p, a, b, c) || intersect(p, b, c, d);
          if (hit && (!best || hit.depth < best.depth)) best = hit;
        }
        prev = next;
      }
      return best;
    }
    const first = world.cells[0],
      last = world.cells.at(-1);
    const grid =
      first && mesh({ minIx: first.ix, minIy: first.iy, maxIx: last.ix, maxIy: last.iy }, 1, 0);
    if (grid) return grid;
    const b = world.groundBounds;
    const step = Math.max(2, Math.ceil((Math.max(b.maxIx - b.minIx, b.maxIy - b.minIy) + 1) / 28));
    return mesh(
      {
        minIx: Math.floor(b.minIx / step - 1) * step,
        minIy: Math.floor(b.minIy / step - 1) * step,
        maxIx: Math.ceil((b.maxIx + 1) / step + 1) * step - 1,
        maxIy: Math.ceil((b.maxIy + 1) / step + 1) * step - 1
      },
      step,
      -0.16
    );
  }

  // Inspect the actual painted SVG in reverse order. The terrain backend may be
  // SVG or WebGL. Neither needs a hit canvas or a listener for each map object.
  function featureAt(svg, world, p, radius) {
    const nodes = svg.querySelectorAll("[data-pick]");
    const groups = {
      building: world.buildings,
      road: world.roads,
      trail: world.trails,
      patch: world.patches
    };
    let near = null;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const group = nodes[i];
      const box = group.getBBox();
      if (
        p.x < box.x - radius ||
        p.x > box.x + box.width + radius ||
        p.y < box.y - radius ||
        p.y > box.y + box.height + radius
      )
        continue;
      const [kind, index] = group.dataset.pick.split(":");
      const value = groups[kind]?.[index];
      if (!value) continue;
      const feature = { kind, value };
      if (group.dataset.layer.endsWith("-label")) {
        const text = group.querySelector("text");
        if (text && text.getCharNumAtPosition(p) >= 0) return feature;
        continue;
      }
      if (kind === "building") {
        if ([...group.querySelectorAll("polygon")].some((poly) => poly.isPointInFill(p)))
          return feature;
        continue;
      }
      const path =
        kind === "patch" || group.dataset.layer === "distance-line"
          ? group.querySelector("path")
          : group.querySelectorAll("path")[1];
      if (!path) continue;
      if (path.isPointInStroke(p)) return feature;
      if (
        !near &&
        [
          [radius, 0],
          [-radius, 0],
          [0, radius],
          [0, -radius]
        ].some(([x, y]) => path.isPointInStroke(new DOMPoint(p.x + x, p.y + y)))
      )
        near = feature;
    }
    return near;
  }

  function pick(host, scene, x, y, includeMarkers = false) {
    const svg = host.querySelector('svg[role="img"]');
    const matrix = svg?.getScreenCTM();
    if (!matrix || !scene) return null;
    const p = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    const { world, view } = scene;
    if (p.x < 0 || p.y < 0 || p.x > view.w || p.y > view.h) return null;
    const marker = includeMarkers && view.discovery?.hit(p);
    if (marker) {
      const latlng = window.map.options.crs.unproject(
        window.L.point((marker.ix + 0.5) * world.gridSizeM, (marker.iy + 0.5) * world.gridSizeM)
      );
      return { cell: marker, latlng, x, y, marker: true };
    }
    const ground = groundAt(world, window.GridWildHereSvg.projection(world, view).project, p);
    const feature = featureAt(svg, world, p, 4 / Math.hypot(matrix.a, matrix.b));
    if (!ground && !feature) return null;
    const cell = ground && { ix: Math.floor(ground.ix), iy: Math.floor(ground.iy) };
    if (cell) cell.key = window.GridWildGrid.cellKey(cell.ix, cell.iy);
    const latlng =
      ground &&
      window.map.options.crs.unproject(
        window.L.point(ground.ix * world.gridSizeM, ground.iy * world.gridSizeM)
      );
    return { feature, cell, latlng, x, y };
  }

  function create({ redraw, openGenus, aggregate }) {
    let scene, host, press, tap, card, active, raisedId;
    let revision = 0;
    const toast = (message) => window.showGridWildToast?.(message);
    function close(refresh = true) {
      revision++;
      const hadCard = !!card;
      card?.remove();
      card = active = null;
      if (hadCard && refresh) redraw();
    }
    function cancel() {
      clearTimeout(press?.timer);
      clearTimeout(tap?.timer);
      press = tap = null;
    }
    function stop() {
      cancel();
      close(false);
      scene = host = raisedId = null;
    }
    function raised() {
      if (!raisedId) return null;
      const patches = window.GridWildPatches;
      return (
        patches?.locationPatches?.previewed?.().find((row) => row.id === raisedId) ||
        patches?.getPatch?.(raisedId)
      );
    }
    function actions(hit) {
      if (!hit?.latlng) return;
      close();
      window.GridWildHudActionMenu?.openMenu({ ...hit, fromHere3d: true });
    }
    function button(parent, label, action, cls = "") {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.textContent = label;
      b.onclick = action;
      parent.append(b);
      return b;
    }
    function block(parent, tag, text, cls = "") {
      const el = document.createElement(tag);
      el.textContent = text;
      el.className = cls;
      parent.append(el);
      return el;
    }

    async function raise(hit) {
      if (!hit?.latlng) return;
      close();
      const run = revision;
      try {
        const [patch] = await window.GridWildPatches.showPatchAtLatLng(hit.latlng, {
          preserveHereView: true,
          includeINatProjects: false
        });
        if (run !== revision || !host) return;
        if (!patch) return toast("No patch found here.");
        raisedId = patch.id;
        inspect({
          ...hit,
          feature: { kind: "patch", value: { patch, title: patch.name || patch.title || "Patch" } }
        });
      } catch {
        if (run === revision) toast("Couldn’t load this boundary. Try again.");
      }
    }
    async function loadSquare(hit, summary, links, run) {
      try {
        const records = await window.GridWildGrid.metadataRecordsForCells([hit.cell]);
        if (run !== revision) return;
        const record = records.get(hit.cell.key);
        const rows = record?.genera || [];
        const taxa = aggregate(rows).sort((a, b) => b.count - a.count);
        const count = Number(record?.count) || 0;
        summary.textContent = count
          ? count.toLocaleString() +
            " observation" +
            (count === 1 ? "" : "s") +
            " · " +
            taxa.length +
            " " +
            (taxa.length === 1 ? "taxon" : "taxa")
          : "No records in this square";
        function addTaxon(row) {
          button(
            links,
            row.genus,
            async (event) => {
              const target = event.currentTarget;
              const choices = links.querySelectorAll("button");
              choices.forEach((choice) => (choice.disabled = true));
              target.textContent = row.genus + "…";
              try {
                await openGenus(row.genus, false, {
                  rows,
                  preview: "Selected square",
                  current: () => revision === run
                });
              } finally {
                target.textContent = row.genus;
                choices.forEach((choice) => (choice.disabled = false));
              }
            },
            "genus"
          );
        }
        taxa.slice(0, 3).forEach(addTaxon);
        if (taxa.length > 3) {
          const more = button(links, "+" + (taxa.length - 3), () => {
            more.remove();
            taxa.slice(3).forEach(addTaxon);
          });
          more.ariaLabel = "Show all taxa in this square";
        }
      } catch {
        if (run !== revision) return;
        summary.textContent = "Square records unavailable";
        button(links, "Retry", () => {
          links.replaceChildren();
          summary.textContent = "Loading…";
          loadSquare(hit, summary, links, run);
        });
      }
    }
    function inspect(hit) {
      close(false);
      if (!hit) return redraw();
      active = hit;
      card = document.createElement("aside");
      card.id = "gwHereInspect";
      card.setAttribute("aria-label", "Inspect 3D map");
      const head = block(card, "div", "", "head");
      const copy = block(head, "div", "");
      const { kind, value } = hit.feature || {};
      const name = value?.title || value?.name;
      const kindName = { building: "Building", patch: "Patch", trail: "Trail", road: "Road" }[kind];
      const label = name && name !== "OSM building" ? name : kindName;
      const height = value?.heightM ? " · " + Math.round(value.heightM) + " m" : "";
      block(
        copy,
        "small",
        kind
          ? (label === kindName ? "" : kindName + " · ") +
              (kind === "patch"
                ? value.patch.source_label || value.patch.source || "GridWild"
                : "OpenStreetMap") +
              height
          : "GridWild · Biodiversity"
      );
      block(copy, "strong", label || (hit.marker ? "My field records" : "Grid square"));
      if (kind === "patch") {
        button(head, "Details", () => {
          const latest = raised();
          window.GridWildPatches.locationPatches.details(
            latest?.id === value.patch.id ? latest : value.patch
          );
        });
      }
      if (kind === "road" || kind === "trail") {
        const path = window.GridWildPaths?.pathAtFeature?.(value.sourceFeature, hit.latlng);
        if (path)
          button(head, "Path details", () => {
            close();
            window.GridWildPaths.openPath(path);
          });
      }
      button(head, "×", () => close(), "close").ariaLabel = "Close inspection";
      if (hit.cell) {
        scene.view.discovery?.appendRecords(card, hit.cell.key);
        const square = block(card, "div", "", "square");
        if (kind) block(square, "small", "Ground square");
        const summary = block(square, "span", "Loading square records…");
        summary.setAttribute("role", "status");
        const links = block(card, "div", "", "links");
        const tools = block(card, "div", "", "tools");
        button(
          tools,
          "Field note",
          () => {
            close();
            window.GridWildHudActionMenu.openFieldNote(hit.latlng);
          },
          "primary"
        );
        if (kind !== "patch") button(tools, "Raise patch", () => raise(hit));
        button(tools, "Actions", () => actions(hit));
        loadSquare(hit, summary, links, revision);
      }
      document.body.append(card);
      redraw();
    }

    function down(e, count) {
      if (!host || !scene) return;
      if (count !== 1) {
        cancel();
        return;
      }
      const x = e.clientX,
        y = e.clientY;
      const previous = tap;
      const double = previous && Math.hypot(x - previous.x, y - previous.y) < 26;
      cancel();
      press = { x, y, id: e.pointerId, previous: double ? previous : null };
      press.timer = setTimeout(() => {
        if (!press || !host) return;
        press.held = true;
        actions(pick(host, scene, x, y));
      }, 540);
    }
    function move(e) {
      if (!press || press.id !== e.pointerId) return false;
      if (press.held || Math.hypot(press.x - e.clientX, press.y - e.clientY) < 8) return true;
      cancel();
      close(false);
      return false;
    }
    function up(e) {
      const start = press;
      if (!start || start.id !== e.pointerId) return;
      cancel();
      if (
        e.type === "pointercancel" ||
        start.held ||
        Math.hypot(start.x - e.clientX, start.y - e.clientY) >= 8
      )
        return;
      if (start.previous) return void raise(start.previous.hit);
      if (scene.view.presence?.tap(start.x, start.y, e.pointerType)) return close();
      const hit = pick(host, scene, start.x, start.y, true);
      if (!hit) return close();
      tap = {
        ...start,
        hit,
        timer: setTimeout(() => {
          tap = null;
          inspect(hit);
        }, 300)
      };
    }
    function frame(nextHost, nextScene) {
      host = nextHost;
      scene = nextScene;
      return { cell: active?.cell, raisedId };
    }
    function raiseLocationPatch(patch) {
      if (!host || !scene || !patch?.id) return false;
      window.GridWildPatches.locationPatches.raise(patch, { preserveHereView: true });
      raisedId = patch.id;
      inspect({ feature: { kind: "patch", value: { patch, title: patch.name || patch.title || "Patch" } } });
      return true;
    }
    return { frame, stop, cancel, down, move, up, raised, close, raiseLocationPatch };
  }
  const api = { create, groundAt, intersect };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereInteractions = api;
})();
