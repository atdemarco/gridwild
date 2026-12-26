// Editable projection of the builder's Leaflet layers. Never register draft
// objects on the live HUD.
(function () {
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const groups = {
    boundary: "boundary",
    path: "paths",
    dense: "denseZones",
    exclusion: "exclusions",
    asset: "assets"
  };
  const names = {
    boundary: "Boundary",
    path: "Path",
    dense: "Dense zone",
    exclusion: "Exclusion",
    asset: "Station"
  };

  function draftFeatures({ layers, survey, label }) {
    const rows = [];
    for (const [kind, key] of Object.entries(groups)) {
      const items = layers[key].getLayers();
      // The editor also puts selection handles in the asset layer.
      if (kind === "asset") items.length = Math.min(items.length, survey.geometries.assets.length);
      items.forEach((layer, index) => {
        const asset = kind === "asset" ? survey.geometries.assets[index] : null;
        const imported = layer instanceof L.GeoJSON;
        const editor = {
          kind,
          index,
          imported,
          label: imported
            ? "Imported outline"
            : asset
              ? asset.name || "Station"
              : label(kind, index)
        };
        function add(part) {
          if (part.eachLayer) {
            part.eachLayer(add);
            return;
          }
          const base = { survey, editor, kind: kind === "path" ? "route" : kind };
          if (part.getLatLngs) {
            const bounds = part.getBounds();
            if (!bounds.isValid()) return;
            rows.push({
              ...base,
              points: part.getLatLngs(),
              bounds,
              polygon: part instanceof L.Polygon,
              style: part.options
            });
          } else if (part.getLatLng) {
            rows.push({
              ...base,
              kind: "asset",
              asset: asset || { name: "Imported point" },
              point: part.getLatLng()
            });
          }
        }
        if (imported) editor.bounds = layer.getBounds();
        add(layer);
      });
    }
    return rows;
  }

  function open(options) {
    const { root, bounds, center, onClose, camera } = options;
    const dialog = document.createElement("dialog");
    dialog.className = "gw-plan-preview";
    dialog.setAttribute("aria-label", "3D survey designer");
    dialog.innerHTML = `
      <header><button type="button" data-back>‹ 2D</button>
        <div><small>3D · Survey designer</small><strong></strong></div>
        <button type="button" data-fit>Reset</button>
      </header>
      <div class="gw-plan-stage">
        <div class="gw-plan-viewport"></div>
        <div class="gw-plan-notice" role="status"></div>
        <div class="gw-plan-controls">
          <button type="button" aria-label="Recenter on a ground point" title="Recenter on a ground point" data-center aria-pressed="false">◎</button>
          <button type="button" aria-label="Zoom in" data-zoom="1.25">+</button>
          <button type="button" aria-label="Zoom out" data-zoom="0.8">−</button>
        </div>
      </div>
      <footer><div class="gw-plan-library" hidden></div><div class="gw-plan-place"></div><div class="gw-plan-hint"></div><div class="gw-plan-objects"></div></footer>`;
    const find = (s) => dialog.querySelector(s);
    find("strong").textContent = options.survey.name || "New survey";
    const stage = find(".gw-plan-stage"),
      notice = find(".gw-plan-notice");
    const hint = find(".gw-plan-hint"),
      objects = find(".gw-plan-objects");
    // Isolate SVG definition IDs from a second Here renderer underneath.
    const shadow = find(".gw-plan-viewport").attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>
      div,canvas,svg {position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
      [data-stroke] {filter:drop-shadow(0 1px 1px #24190fb0)}
      [data-layer="buildings"] {opacity:.62}
    </style><div></div>`;
    const host = shadow.querySelector("div");
    const back = find("[data-back]");
    root.classList.add("gw-cd-previewing");
    root.querySelector(".gw-cd-map").appendChild(dialog);
    dialog.show();

    const pointers = new Map();
    let scene,
      source,
      renderer,
      observer,
      frame,
      closed = false,
      drag,
      rows,
      large = false;
    let tools,
      focus,
      here,
      revision = 0,
      dirty = false,
      centering = false;
    let yaw = camera?.headingDeg ?? 0,
      tilt = 0,
      magnification = 1,
      extent = 0,
      loading = true,
      noMap = false,
      fit;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      window.removeEventListener("gwReliefReady", updateGround);
      window.removeEventListener("gwReliefChange", updateGround);
      window.GridWildHereRelief?.stop("survey");
      observer?.disconnect();
      tools?.destroy();
      window.cancelAnimationFrame(frame);
      renderer?.dispose();
      dialog.close();
      dialog.remove();
      root.classList.remove("gw-cd-previewing");
    };
    function close() {
      if (closed) return;
      cleanup();
      if (root.isConnected) onClose(focus);
    }
    back.onclick = () => close();
    dialog.oncancel = (e) => {
      e.preventDefault();
      if (tools?.active) tools.cancel();
      else close();
    };
    dialog.onkeydown = (e) => e.stopPropagation();

    function refresh() {
      dirty = true;
      centering = false;
      find("[data-center]").setAttribute("aria-pressed", "false");
      schedule();
    }
    find("[data-center]").onclick = () => {
      centering = !centering;
      find("[data-center]").setAttribute("aria-pressed", String(centering));
      status();
    };
    function sync() {
      dirty = false;
      rows = draftFeatures(options);
      find("strong").textContent = options.survey.name || "New survey";
      const item = tools.editing;
      const shown = item
        ? rows.filter((r) => r.editor.kind !== item.kind || r.editor.index !== item.index)
        : rows;
      scene.world.features = source.prepare(shown);
      tools.update();
      list(rows);
      status();
    }
    function list(entries, overlap = false) {
      if (tools.active) return;
      objects.replaceChildren();
      if (overlap) hint.textContent = "Choose the object to edit";
      if (overlap) {
        const reset = document.createElement("button");
        reset.textContent = "All";
        reset.onclick = refresh;
        objects.appendChild(reset);
      }
      const seen = new Set();
      for (const row of entries) {
        const item = row.editor;
        if (seen.has(item)) continue;
        seen.add(item);
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.object = item.kind;
        const swatch = document.createElement("i");
        swatch.style.backgroundColor =
          row.stroke || row.style?.color || row.asset?.color || "#f0d18a";
        const text = document.createElement("span");
        text.textContent = item.label;
        button.title = names[item.kind] + " " + (item.index + 1) + " · " + item.label;
        button.append(swatch, text);
        button.onclick = () => tools.choose(item);
        objects.append(button);
      }
      objects.scrollLeft = 0;
    }
    function point(e) {
      const svg = host.querySelector('svg[role="img"]');
      const matrix = svg?.getScreenCTM();
      return matrix && new window.DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    }
    function pick(x, y) {
      const svg = host.querySelector('svg[role="img"]');
      const matrix = svg?.getScreenCTM();
      if (!scene || !matrix) return;
      const p = new window.DOMPoint(x, y).matrixTransform(matrix.inverse());
      if (!centering && tools.segments) return tools.segments.pick(p);
      if (centering || tools.active) {
        const { world, view } = scene;
        const { project } = window.GridWildHereSvg.projection(world, view);
        // The planner has no heat cells. Pick the same elevation mesh as the brush.
        const b = world.renderBounds;
        const q = window.GridWildHereInteractions.groundAt(
          {
            cells: [
              { ix: b.minIx, iy: b.minIy },
              { ix: b.maxIx, iy: b.maxIy }
            ],
            elevation: world.elevation
          },
          project,
          p
        );
        const loc =
          q &&
          q.depth > 0 &&
          window.map.options.crs.unproject(L.point(q.ix * world.gridSizeM, q.iy * world.gridSizeM));
        if (centering) {
          if (loc) locate(loc);
          return;
        }
        return tools.tap(p, loc);
      }
      const hits = window.GridWildHereInteractions.featuresAt(
        svg,
        scene.world,
        p,
        7 / Math.hypot(matrix.a, matrix.b)
      )
        .filter((hit) => hit.kind === "survey")
        .map((hit) => hit.value);
      if (!hits.length) {
        options.deselect();
        refresh();
        return;
      }
      if (new Set(hits.map((row) => row.editor)).size === 1) tools.choose(hits[0].editor);
      else list(hits, true);
    }
    function status() {
      if (!scene) return;
      if (centering) {
        notice.textContent = "Tap the ground to recenter";
        return;
      }
      const messages = [];
      if (large) messages.push("Local view · Tap ◎ to recenter");
      if (scene.world.features.limited)
        messages.push("Some objects or details are outside preview limits");
      if (loading) messages.push("Loading landscape…");
      else if (noMap) messages.push("Local map detail unavailable");
      if (!scene.world.elevation.hasElevation) messages.push("Flat terrain · No saved heights");
      notice.textContent = messages.join(" · ");
    }
    // Fit the actual projected geometry, including the closer (foreshortened)
    // side. Keep that fit fixed while orbiting, even on irregular outlines.
    function initialZoom(view) {
      const { world } = scene;
      const { w, h } = view;
      let zoom = 1;
      for (let i = 0; i < 3; i++) {
        const camera = window.GridWildHereSvg.projection(world, { ...view, zoom, headingDeg: 0 });
        let dx = 1,
          dy = 1;
        function include(p) {
          const q = camera.project(p.ix, p.iy, world.elevation.zAt(p.ix, p.iy) + 0.44);
          dx = Math.max(dx, Math.abs(q.x - w / 2));
          dy = Math.max(dy, Math.abs(q.y - h * view.targetRatio));
        }
        for (const row of world.features.surveys) {
          if (row.point) include(row.point);
          for (const part of row.strokes || []) {
            include(part.a);
            include(part.b);
          }
        }
        zoom = clamp(zoom * Math.min((0.405 * w) / dx, (0.37 * h) / dy), 0.09, 1.95);
      }
      return zoom;
    }
    let groundDirty = false;
    const toolPointers = new Set();
    function updateGround() {
      if (closed || !scene || document.hidden) return;
      groundDirty = true;
      if (!pointers.size && !toolPointers.size) schedule();
    }
    function draw() {
      frame = 0;
      if (!scene || closed) return;
      if (dirty) sync();
      const width = host.clientWidth,
        height = host.clientHeight;
      if (!width || !height) return;
      const scale = Math.min(width, height) / 300;
      const w = width / scale,
        h = height / scale;
      const basePitch = camera?.pitchDeg ?? clamp(60 + Math.max(0, extent - 6) * 1.1, 60, 81);
      const pitchDeg = clamp(basePitch + tilt, camera ? 16 : 32, 83);
      const view = {
        w,
        h,
        headingDeg: yaw,
        pitchDeg,
        interactive: {},
        screenScale: scale,
        targetRatio: 0.54,
        zoom: 1,
        fovDeg: (2 * Math.atan(w / 500) * 180) / Math.PI,
        optimizeCamera: true
      };
      if (camera) {
        // Crop to the available editor space without rescaling the landscape.
        view.cameraBounds = camera.cameraBounds;
        view.targetRatio = camera.targetRatio;
        view.fovDeg = (2 * Math.atan(width / (2 * camera.focalPx)) * 180) / Math.PI;
        view.zoom = camera.zoom * magnification;
      } else {
        if (!fit || fit.w !== w || fit.h !== h)
          fit = { w, h, zoom: initialZoom({ ...view, pitchDeg: basePitch }) };
        view.zoom = fit.zoom * magnification;
      }
      // Elevation arrivals must not re-run the map query or reset a draft.
      if (groundDirty && !pointers.size && !toolPointers.size) {
        groundDirty = false;
        scene.world.elevation = source.elevationForSurvey();
        scene.view = null;
      }
      if (scene.world.elevation.detailed && scene.view?.headingDeg !== yaw)
        scene.world.elevation.ridgeBands = source.ridges(yaw);
      scene.view = view;
      if (renderer) {
        try {
          renderer.draw(host, scene);
        } catch {
          renderer.dispose();
          renderer = null;
        }
      }
      if (!renderer) host.innerHTML = window.GridWildHereSvg.render(scene.world, view);
      tools.render(
        host.querySelector('svg[role="img"]'),
        scene.world,
        window.GridWildHereSvg.projection(scene.world, view).project,
        scale
      );
    }
    function schedule() {
      if (!frame && !closed) frame = window.requestAnimationFrame(draw);
    }
    find("[data-fit]").onclick = () => {
      yaw = camera?.headingDeg ?? 0;
      tilt = 0;
      magnification = 1;
      if (camera && focus !== center) locate(center);
      schedule();
    };
    function zoom(factor) {
      magnification = clamp(magnification * factor, 0.5, 4);
      schedule();
    }
    for (const b of dialog.querySelectorAll("[data-zoom]"))
      b.onclick = () => zoom(Number(b.dataset.zoom));
    function distance() {
      const [a, b] = pointers.values();
      return b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 0;
    }
    const viewport = find(".gw-plan-viewport");
    // Let the browser finish dispatching a tap before removing the viewport.
    // Closing on pointerup sends the following click to the 2D map beneath.
    let tap = false;
    viewport.onclick = (e) => {
      if (tap) pick(e.clientX, e.clientY);
      tap = false;
    };
    viewport.onwheel = (e) => {
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
    };
    viewport.onpointerdown = (e) => {
      tap = false;
      if (e.button !== 0 || !tools) return;
      viewport.setPointerCapture(e.pointerId);
      if (!centering && tools.down(e, point(e))) {
        toolPointers.add(e.pointerId);
        return;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      drag = { x: e.clientX, y: e.clientY, yaw, tilt, tap: pointers.size === 1 };
    };
    viewport.onpointermove = (e) => {
      if (!centering && tools?.painting) return tools.move(e, point(e));
      if (!pointers.has(e.pointerId) || !drag) return;
      const old = distance();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (old) {
        zoom(distance() / old);
        return;
      }
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (drag.tap && Math.hypot(dx, dy) < 7) return;
      drag.tap = false;
      yaw = drag.yaw + dx * 0.45;
      tilt = clamp(
        drag.tilt + dy * 0.32,
        camera ? 16 - camera.pitchDeg : -42,
        camera ? 83 - camera.pitchDeg : 35
      );
      schedule();
    };
    viewport.onpointerup = viewport.onpointercancel = (e) => {
      tools?.end(e);
      toolPointers.delete(e.pointerId);
      const wasOrbiting = pointers.delete(e.pointerId);
      if (groundDirty && !pointers.size && !toolPointers.size) schedule();
      if (!wasOrbiting) return;
      tap = e.type === "pointerup" && drag?.tap && !pointers.size;
      const remaining = pointers.values().next().value;
      drag = remaining ? { ...remaining, yaw, tilt, tap: false } : null;
    };
    async function start() {
      notice.textContent = "Preparing preview…";
      here = await window.ensureGridWildHerePanelLoaded();
      if (closed) return;
      if (!here?.surveyScene || !window.GridWildHereFeatures || !window.GridWildHereInteractions)
        throw Error("3D tools unavailable");
      window.addEventListener("gwReliefReady", updateGround);
      window.addEventListener("gwReliefChange", updateGround);
      rows = draftFeatures(options);
      tools = window.GridWildSurvey3DTools.mount(options, dialog, refresh);
      const meters = window.GridWildGrid.gridSizeM;
      const project = window.map.options.crs.project.bind(window.map.options.crs);
      extent =
        project(bounds.getNorthEast()).distanceTo(project(bounds.getSouthWest())) / (2 * meters);
      large = extent > 31;
      if (large) extent = 23;
      focus = center;
      locate(focus);
      try {
        renderer = window.GridWildHereWebGL?.create(() => {
          renderer?.dispose();
          renderer = null;
          schedule();
        });
      } catch {
        renderer = null;
      }
      status();
      draw();

      observer = new window.ResizeObserver(schedule);
      observer.observe(stage);
    }
    function locate(next) {
      if (!here || closed) return;
      focus = next;
      const rev = ++revision;
      source = here.surveyScene(focus, Math.max(21, Math.ceil(extent + 5)), rows);
      scene = { world: source.build(null) };
      loading = true;
      tools.mapData(null, source.area, "Loading mapped sections…");
      refresh();
      Promise.resolve(window.GridWildOsmFeaturesLayer?.readPlanningFeatures?.(source.area))
        .catch(() => null)
        .then((features) => {
          if (closed || rev !== revision) return;
          loading = false;
          noMap = !features;
          tools.mapData(
            features,
            source.area,
            features ? "" : "Map detail unavailable. Try drawing by hand."
          );
          if (features) scene.world = source.build(features, scene.world.elevation);
          refresh();
        });
    }
    start().catch((error) => {
      if (closed) return;
      console.warn("Survey preview unavailable", error);
      notice.textContent = "3D preview unavailable. Your draft is still in the editor.";
    });
    return { close, refresh, locate };
  }
  window.GridWildSurveyPreview = { open };
})();
