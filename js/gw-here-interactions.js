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
      z: (wa * a.z + wb * b.z + wc * c.z) * depth,
      depth
    };
  }

  function projectRow(world, project, bounds, iy, step, lift) {
    const result = [];
    for (let ix = bounds.minIx; ix <= bounds.maxIx + 1; ix += step) {
      const z = world.elevation.zAt(ix, iy) + lift;
      const vertex = project(ix, iy, z);
      vertex.z = z;
      vertex.ix = ix;
      vertex.iy = iy;
      result.push(vertex);
    }
    return result;
  }

  // A frozen frame can reuse its projected corners for the whole paint session.
  function groundGrid(world, project) {
    const first = world.cells[0], last = world.cells.at(-1);
    const rows = [];
    for (let iy = first.iy; iy <= last.iy + 1; iy++)
      rows.push(projectRow(world, project, { minIx: first.ix, maxIx: last.ix }, iy, 1, 0));
    return rows;
  }

  function groundAt(world, project, p, gridRows = null) {
    // Scan two rows at a time, using the same triangle strip as WebGL.
    // Shared cell boundaries include the small visual gaps between grid lines.
    function mesh(bounds, step, lift) {
      let best = null;
      function row(iy) {
        return gridRows ? gridRows[iy - bounds.minIy] : projectRow(world, project, bounds, iy, step, lift);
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
    if (grid || gridRows || !world.groundBounds) return grid;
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
  function featuresAt(svg, world, p, radius) {
    // Create exact SVG hit paths for the GPU horizon only on inspection.
    if (svg.gwPickRoads) {
      const group = svg.querySelector('[data-layer="distance-roads"]');
      if (group) group.insertAdjacentHTML("afterbegin", '<g visibility="hidden">' + svg.gwPickRoads() + "</g>");
      svg.gwPickRoads = null;
    }
    const nodes = svg.querySelectorAll("[data-pick]");
    const groups = {
      building: world.buildings,
      road: world.roads,
      trail: world.trails,
      patch: world.patches,
      niche: world.niches,
      survey: world.features?.surveys,
      path: world.features?.paths
    };
    const direct = [], areas = [], near = [];
    const seen = new Set();
    for (let i = nodes.length - 1; i >= 0; i--) {
      const group = nodes[i];
      if (seen.has(group.dataset.pick)) continue;
      const [kind, index] = group.dataset.pick.split(":");
      const value = groups[kind]?.[index];
      if (!value) continue;
      const box = group.getBBox();
      // SVG bounds omit stroke width. Keep the existing tap tolerance
      // around the painted survey line, including routes under stations.
      const padding = radius + (kind === "survey" && value.weight ? value.weight / 2 : 0);
      if (
        p.x < box.x - padding ||
        p.x > box.x + box.width + padding ||
        p.y < box.y - padding ||
        p.y > box.y + box.height + padding
      )
        continue;
      const feature = { kind, value };
      const accept = () => {
        seen.add(group.dataset.pick);
        direct.push(feature);
      };
      if (group.dataset.layer.endsWith("-label")) {
        for (const text of group.querySelectorAll("text")) {
          const transform = text.transform.baseVal[0]?.matrix;
          if (text.getCharNumAtPosition(transform ? p.matrixTransform(transform.inverse()) : p) >= 0) {
            accept();
            break;
          }
        }
        continue;
      }
      if (kind === "building" || kind === "niche") {
        if ([...group.querySelectorAll("polygon")].some((poly) => poly.isPointInFill(p)))
          accept();
        continue;
      }
      if (kind === "survey" && value.point) {
        if (group.querySelector("circle").isPointInFill(p) ||
            [...group.querySelectorAll("polygon")].some(poly => poly.isPointInFill(p))) accept();
        continue;
      }
      const surface = group.querySelector("[data-surface]");
      const path = surface || group.querySelector("[data-center]") || (
        kind === "survey" ? group.querySelector("[data-stroke]") :
        kind === "patch" || kind === "path" || group.dataset.layer === "distance-line"
          ? group.querySelector("path")
          : group.querySelectorAll("path")[1]);
      const contains = point => surface?.isPointInFill(point) || path?.isPointInStroke(point);
      if (contains(p)) {
        accept();
        continue;
      }
      // Broad translucent survey fills should not intercept a tap on a visible street.
      if (kind === "survey" && value.opacity && group.querySelector("[data-area]")?.isPointInFill(p)) {
        areas.push(feature);
        continue;
      }
      if (!path) continue;
      if (
        [
          [radius, 0],
          [-radius, 0],
          [0, radius],
          [0, -radius]
        ].some(([x, y]) => contains(new DOMPoint(p.x + x, p.y + y)))
      )
        near.push(feature);
    }
    const ids = new Set();
    const matches = [...direct, ...near, ...areas].filter(({ kind, value }) => {
      const id = value.sourceFeature?.basemap_id || value.sourceFeature?.id;
      if (!id) return true;
      const key = kind + ":" + id;
      if (ids.has(key)) return false;
      ids.add(key);
      return true;
    });
    return world.features ? matches : matches.slice(0, 1);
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
    const matches = featuresAt(svg, world, p, 4 / Math.hypot(matrix.a, matrix.b));
    const feature = matches[0];
    if (!ground && !feature) return null;
    const cell = ground && { ix: Math.floor(ground.ix), iy: Math.floor(ground.iy) };
    if (cell) cell.key = window.GridWildGrid.cellKey(cell.ix, cell.iy);
    const latlng =
      ground &&
      window.map.options.crs.unproject(
        window.L.point(ground.ix * world.gridSizeM, ground.iy * world.gridSizeM)
      );
    return { feature, matches, cell, latlng, x, y, ground };
  }

  function create({ hudCards, redraw, openGenus, aggregate, feedback }) {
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
      feedback?.clear();
      cancel();
      close(false);
      scene = host = raisedId = null;
    }
    function raised() {
      if (!raisedId) return null;
      const patches = window.GridWildPatches;
      return (
        patches?.locationPatches?.previewed?.().find((row) => row.id === raisedId) ||
        patches?.getPatch?.(raisedId) ||
        scene?.world.patches?.find(row => row.patch.id === raisedId)?.patch
      );
    }
    function lowerOutside(hit) {
      if (!raisedId) return;
      const api = window.GridWildPatches?.locationPatches;
      const patch = raised();
      if (hit?.matches?.some(f => f.kind === "patch" && f.value.patch.id === raisedId)) return;
      if (hit?.latlng && patch && api?.pointInRings?.(hit.latlng, api.patchRings(patch))) return;
      const id = raisedId;
      raisedId = null;
      api?.lower?.(id);
      redraw();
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
        feedback?.raise(raisedId);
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
    const kindNames = { building: "Building", patch: "Patch", trail: "Trail", road: "Road",
      path: "Path", survey: "Survey", niche: "Niche" };
    function inspect(hit) {
      close(false);
      if (!hit) return redraw();
      active = hit;
      card = document.createElement("aside");
      card.id = "gwHereInspect";
      card.setAttribute("aria-label", "Inspect 3D map");
      const header = block(card, "div", "");
      showFeature(header, hit);
      if (hit.cell) {
        scene.view.discovery?.appendRecords(card, hit.cell.key);
        const square = block(card, "div", "", "square");
        if (hit.feature) block(square, "small", "Ground square");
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
        const raiseButton = button(tools, "Raise patch", () => raise(hit), "raise");
        raiseButton.hidden = hit.feature?.kind === "patch";
        button(tools, "Actions", () => actions(hit));
        loadSquare(hit, summary, links, revision);
      }
      hudCards.append(card);
      redraw();
    }
    // Switching features keeps the ground data and any pending request intact.
    function showFeature(header, hit) {
      header.replaceChildren();
      const head = block(header, "div", "", "head");
      const copy = block(head, "div", "");
      const { kind, value } = hit.feature || {};
      const name = value?.title || value?.name;
      const kindName = kindNames[kind];
      const source = { survey: value?.subtitle, niche: "GridWild", path: "Selected" }[kind];
      const label = name && name !== "OSM building" ? name : kindName;
      const height = value?.heightM ? " · " +
        (window.GridWildUnits?.formatDistance(value.heightM) || Math.round(value.heightM) + " m") : "";
      block(
        copy,
        "small",
        kind
          ? (label === kindName ? "" : kindName + " · ") +
              (kind === "patch"
                ? value.patch.source_label || value.patch.source || "GridWild"
                : source || "OpenStreetMap") +
              height
          : "GridWild · Biodiversity"
      );
      block(copy, "strong", label || (hit.marker ? "My field records" : "Grid square"));
      if (kind === "patch") {
        if (scene.world.features && raisedId !== value.patch.id)
          button(head, "Raise", () => raiseLocationPatch(value.patch, hit));
        button(head, "Details", () => {
          const latest = raised();
          window.GridWildPatches.locationPatches.details(
            latest?.id === value.patch.id ? latest : value.patch
          );
        });
      }
      if (kind === "niche")
        button(head, "Details", () => window.GridWildLocalNiches.openNicheDetail(value.key));
      if (kind === "survey")
        button(head, "Details", () => window.GridWildQuests.openSurveyInfo(value.survey.id));
      if (kind === "path")
        button(head, "Path details", () => {
          close();
          window.GridWildPaths.showSelected();
        });
      if (kind === "road" || kind === "trail") {
        const path = window.GridWildPaths?.pathAtFeature?.(value.sourceFeature, hit.latlng);
        if (path)
          button(head, "Path details", () => {
            close();
            window.GridWildPaths.openPath(path);
          });
      }
      button(head, "×", () => close(), "close").ariaLabel = "Close inspection";
      const others = hit.matches?.filter(f => f !== hit.feature &&
        !(kind === "patch" && f.value.patch?.id === value.patch.id));
      if (others?.length) {
        const matches = block(header, "div", "", "matches");
        matches.setAttribute("aria-label", "Also here");
        for (const feature of others) {
          const row = feature.value;
          const type = kindNames[feature.kind];
          const title = row.title || row.name;
          const text = [type, row.subtitle, title && title !== type ? title : ""].filter(Boolean).join(" · ");
          button(matches, text === label ? "Another " + type.toLowerCase() : text, () => {
            hit.feature = feature;
            card.querySelector(".raise")?.toggleAttribute("hidden", feature.kind === "patch");
            showFeature(header, hit);
            redraw();
          });
        }
      }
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
        const hit = pick(host, scene, x, y);
        if (hit?.latlng && scene.world.layers) window.GridWildHudActionMenu?.hapticFeedback?.();
        actions(hit);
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
      if (!hit) {
        lowerOutside(null);
        return close();
      }
      if (hit.ground) feedback?.tap(host, scene, hit.ground);
      tap = {
        ...start,
        hit,
        timer: setTimeout(() => {
          tap = null;
          lowerOutside(hit);
          if (hit.cell) feedback?.inspect(hit.cell.key);
          inspect(hit);
        }, 300)
      };
    }
    function frame(nextHost, nextScene) {
      host = nextHost;
      scene = nextScene;
      if (active?.feature?.value.heightM && active.metric !== window.GridWildUnits?.metricEnabled()) {
        active.metric = window.GridWildUnits?.metricEnabled();
        showFeature(card.firstElementChild, active);
      }
      if (active && scene.world.features) {
        const world = scene.world;
        const visible = ({ kind, value }) => {
          if (kind === "survey") return world.features.surveys.some(row =>
            row.survey.id === value.survey.id && row.kind === value.kind);
          if (kind === "path") return world.features.paths.some(row => row.line === value.line);
          if (kind === "niche") return world.detail.lightweightMotion ||
            world.niches.some(row => row.key === value.key);
          if (kind === "patch") return window.GridWildPatches.isVisible();
          return true;
        };
        if (active.feature && !visible(active.feature)) close(false);
        else if (active.matches?.some(match => !visible(match))) {
          active.matches = active.matches.filter(visible);
          showFeature(card.firstElementChild, active);
        }
      }
      return { cell: active?.cell, raisedId,
        nicheKey: active?.feature?.kind === "niche" ? active.feature.value.key : null };
    }
    function raiseLocationPatch(patch, hit) {
      if (!host || !scene || !patch?.id) return false;
      window.GridWildPatches.locationPatches.raise(patch, { preserveHereView: true });
      raisedId = patch.id;
      feedback?.raise(raisedId);
      inspect({ ...hit, feature: { kind: "patch", value: { patch, title: patch.name || patch.title || "Patch" } } });
      return true;
    }
    return { frame, stop, cancel, down, move, up, raised, close, raiseLocationPatch, currentScene: () => scene };
  }
  const api = { create, groundGrid, groundAt, intersect, featuresAt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereInteractions = api;
})();
