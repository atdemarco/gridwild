// Isolated view of the builder's Leaflet layers. Only explicit ground picks
// go back to the shared editor. Never register draft objects on the live HUD.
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
    const { root, bounds, center, onClose, compact, selectedAsset } = options;
    const dialog = document.createElement("dialog");
    dialog.className = "gw-plan-preview";
    dialog.setAttribute("aria-label", "Local survey preview");
    dialog.innerHTML = `
      <header><button type="button" data-back>‹ 2D</button>
        <div><small>3D · Local preview</small><strong></strong></div>
        <button type="button" data-fit>Reset</button>
      </header>
      <div class="gw-plan-stage">
        <div class="gw-plan-viewport"></div>
        <div class="gw-plan-notice" role="status"></div>
        <div class="gw-plan-place">
          <button type="button" data-place="asset" disabled>+ Asset</button>
          <button type="button" data-place="move" disabled>Move</button>
        </div>
        <div class="gw-plan-controls">
          <button type="button" aria-label="Zoom in" data-zoom="1.25">+</button>
          <button type="button" aria-label="Zoom out" data-zoom="0.8">−</button>
        </div>
      </div>
      <footer><div class="gw-plan-hint"></div><div class="gw-plan-objects"></div></footer>`;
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
    if (compact) {
      // Keep the survey form and object list accessible beside the live terrain.
      root.classList.add("gw-cd-previewing");
      root.querySelector(".gw-cd-map").appendChild(dialog);
      dialog.show();
    } else {
      document.body.appendChild(dialog);
      dialog.showModal();
    }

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
    let placement = null;
    let yaw = 0,
      tilt = 0,
      magnification = 1,
      extent = 0,
      loading = true,
      noMap = false,
      fit;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
      renderer?.dispose();
      dialog.close();
      dialog.remove();
      root.classList.remove("gw-cd-previewing");
    };
    function close(item) {
      if (closed) return;
      cleanup();
      if (root.isConnected) onClose(item);
    }
    back.onclick = () => close();
    dialog.oncancel = (e) => {
      e.preventDefault();
      close();
    };
    dialog.onkeydown = (e) => e.stopPropagation();

    const placeButtons = Array.from(dialog.querySelectorAll("[data-place]"));
    find('[data-place="move"]').hidden = selectedAsset == null;
    function choose(mode) {
      placement = mode;
      for (const b of placeButtons) {
        const active = b.dataset.place === mode;
        b.hidden = mode ? !active : b.dataset.place === "move" && selectedAsset == null;
        b.textContent = active ? "Cancel" : b.dataset.place === "move" ? "Move" : "+ Asset";
      }
      list(rows);
      status();
    }
    for (const b of placeButtons)
      b.onclick = () => choose(placement ? null : b.dataset.place);
    function place(p, mode) {
      const { world, view } = scene;
      const project = window.GridWildHereSvg.projection(world, view).project;
      const point = window.GridWildHereInteractions.groundAt(world, project, p);
      if (point && point.depth > 0) {
        const location = window.map.options.crs.unproject(
          L.point(point.ix * world.gridSizeM, point.iy * world.gridSizeM)
        );
        if (source.area.contains(location)) {
          close({ kind: mode, location });
          return;
        }
      }
      notice.textContent = "Choose ground closer to the center of the view.";
    }
    function placeCenter() {
      if (!scene?.view) {
        notice.textContent = "Wait for the terrain or switch to 2D.";
        return;
      }
      place({ x: scene.view.w / 2, y: scene.view.h / 2 }, "asset");
    }
    function list(entries, overlap = false) {
      // Leave the tray in place so choosing a tool doesn't shift the terrain.
      objects.inert = !!placement;
      if (placement) {
        hint.textContent = placement === "move"
          ? "Tap the ground to move the selected station"
          : "Tap the ground to add a station";
        return;
      }
      objects.replaceChildren();
      hint.textContent = overlap
        ? "Choose the object to inspect in the editor"
        : "Drag to orbit · Pinch to zoom · Tap an object to return to it";
      if (overlap) {
        const reset = document.createElement("button");
        reset.textContent = "All";
        reset.onclick = () => list(rows);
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
        button.onclick = () => close(item);
        objects.append(button);
      }
      objects.scrollLeft = 0;
    }
    function pick(x, y) {
      const svg = host.querySelector('svg[role="img"]');
      const matrix = svg?.getScreenCTM();
      if (!scene || !matrix) return;
      const p = new window.DOMPoint(x, y).matrixTransform(matrix.inverse());
      if (placement) return place(p, placement);
      const hits = window.GridWildHereInteractions.featuresAt(
        svg,
        scene.world,
        p,
        7 / Math.hypot(matrix.a, matrix.b)
      )
        .filter((hit) => hit.kind === "survey")
        .map((hit) => hit.value);
      if (!hits.length) {
        list(rows);
        return;
      }
      if (new Set(hits.map((row) => row.editor)).size === 1) close(hits[0].editor);
      else list(hits, true);
    }
    function status() {
      const messages = [];
      if (large) messages.push("Partial area · Pan the editor to preview another section");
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
    function draw() {
      frame = 0;
      if (!scene || closed) return;
      const width = host.clientWidth,
        height = host.clientHeight;
      if (!width || !height) return;
      const scale = Math.min(width, height) / 300;
      const w = width / scale,
        h = height / scale;
      const basePitch = clamp(60 + Math.max(0, extent - 6) * 1.1, 60, 81);
      const pitchDeg = clamp(basePitch + tilt, 32, 83);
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
      if (!fit || fit.w !== w || fit.h !== h)
        fit = { w, h, zoom: initialZoom({ ...view, pitchDeg: basePitch }) };
      view.zoom = fit.zoom * magnification;
      scene.view = view;
      if (renderer) {
        try {
          renderer.draw(host, scene);
          return;
        } catch {
          renderer.dispose();
          renderer = null;
        }
      }
      host.innerHTML = window.GridWildHereSvg.render(scene.world, view);
    }
    function schedule() {
      if (!frame && !closed) frame = window.requestAnimationFrame(draw);
    }
    find("[data-fit]").onclick = () => {
      yaw = tilt = 0;
      magnification = 1;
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
      if (e.button !== 0) return;
      viewport.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      drag = { x: e.clientX, y: e.clientY, yaw, tilt, tap: pointers.size === 1 };
    };
    viewport.onpointermove = (e) => {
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
      yaw = drag.yaw - dx * 0.38;
      tilt = clamp(drag.tilt + dy * 0.2, -42, 35);
      schedule();
    };
    viewport.onpointerup = viewport.onpointercancel = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      tap = e.type === "pointerup" && drag?.tap && !pointers.size;
      const remaining = pointers.values().next().value;
      drag = remaining ? { ...remaining, yaw, tilt, tap: false } : null;
    };
    async function start() {
      notice.textContent = "Preparing preview…";
      const here = await window.ensureGridWildHerePanelLoaded();
      if (closed) return;
      if (!here?.surveyScene || !window.GridWildHereFeatures || !window.GridWildHereInteractions)
        throw Error("3D tools unavailable");
      rows = draftFeatures(options);
      list(rows);
      const meters = window.GridWildGrid.gridSizeM;
      const project = window.map.options.crs.project.bind(window.map.options.crs);
      extent =
        project(bounds.getNorthEast()).distanceTo(project(bounds.getSouthWest())) / (2 * meters);
      large = extent > 31;
      if (large) extent = 23;
      const focus = large && bounds.contains(center) ? center : bounds.getCenter();
      source = here.surveyScene(focus, Math.max(21, Math.ceil(extent + 5)), rows);
      scene = { world: source.build(null) };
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
      for (const b of placeButtons) b.disabled = false;
      observer = new window.ResizeObserver(schedule);
      observer.observe(stage);
      const features = await window.GridWildOsmFeaturesLayer?.readPlanningFeatures?.(
        source.area
      ).catch(() => null);
      if (closed) return;
      loading = false;
      noMap = !features;
      if (features) scene.world = source.build(features);
      status();
      schedule();
    }
    start().catch((error) => {
      if (closed) return;
      console.warn("Survey preview unavailable", error);
      notice.textContent = "3D preview unavailable. Your draft is still in the editor.";
    });
    return { close, placeCenter };
  }
  window.GridWildSurveyPreview = { open };
})();
