/* global L, DOMPoint */
// Optional HUD tool. All geographic work stays in gw-path-model, independent
// of the avatar, patch selection and the Field Map's camera.
(function () {
  const map = window.map,
    model = window.GridWildPathModel,
    grid = window.GridWildGrid;
  if (!map || !model || !grid) return;
  const options = {
    enabled: false,
    streets: false,
    width: 12,
    interval: 10,
    windowM: 30,
    target: 100,
    ribbon: "auto",
    corridor: false,
    cells: false,
    endpoints: true,
    nearby: true
  };
  const names = {
    coverage: "Documented",
    personal: "Your records",
    density: "Density",
    richness: "Richness",
    dominantlife: "Dominant Life",
    seasonalpulse: "Seasonal Pulse",
    freshness: "Recency",
    off: "Solid line"
  };
  const esc = (text) => grid.escapeHtml(String(text));
  const title = (line) =>
    line.name || line.pathType.replaceAll("_", " ").replace(/^./, (v) => v.toUpperCase());
  const distanceLabel = meters => window.GridWildUnits?.formatDistance(meters) || Math.round(meters) + " m";
  const length = (line) => distanceLabel(line.lengthMeters);
  const pct = (value) => (value == null ? "—" : Math.round(100 * value) + "%");
  const color = (value) => window.GridWildPatches.locationPatches.completenessColor(value);
  const theme = { edge: "#162925", light: "#ffedaa", empty: "#818687", data: "#58ebbf" };
  let renderer,
    nearby,
    selected,
    scene = null,
    lines = [],
    version,
    refreshTimer,
    tapTimer,
    personalRequest = 0,
    revision = 0;
  const panel = document.createElement("aside");
  panel.id = "gwPaths";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Path");
  document.body.append(panel);

  function setup() {
    if (renderer) return;
    const pane = map.createPane("gwPaths");
    pane.style.zIndex = "762";
    pane.style.pointerEvents = "none";
    renderer = L.svg({ pane: "gwPaths", padding: 0.4 });
    nearby = L.layerGroup().addTo(map);
    selected = L.layerGroup().addTo(map);
  }
  function stroke(group, pts, color, weight, opacity = 1, extra = {}) {
    return L.polyline(pts, {
      renderer,
      pane: "gwPaths",
      interactive: false,
      smoothFactor: 0,
      color,
      weight,
      opacity,
      lineCap: "round",
      lineJoin: "round",
      ...extra
    }).addTo(group);
  }

  function refresh() {
    if (!options.enabled) return;
    const osm = window.GridWildOsmFeaturesLayer;
    const key = [osm?.getVersion?.(), options.streets, options.target, map.getZoom() >= 16].join(
      "/"
    );
    if (key === version) return;
    version = key;
    const data = map.getZoom() >= 16 ? osm?.getFeatures() : null;
    lines = data ? model.build([...data.trails, ...data.roads], options) : [];
    paintNearby();
  }
  function schedule() {
    if (!options.enabled) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 130);
  }
  function paintNearby() {
    nearby.clearLayers();
    if (!options.nearby || !lines.length) return;
    const parts = lines.map((line) => line.points);
    stroke(nearby, parts, theme.edge, 4, 0.6);
    stroke(nearby, parts, "#a3ffdf", 2.3, 0.95);
    selected.eachLayer((layer) => layer.bringToFront());
  }
  function lens() {
    if (options.ribbon !== "auto") return options.ribbon;
    const active = window.__gwState?.activeLens;
    return ["richness", "dominantlife", "seasonalpulse", "freshness"].includes(active)
      ? active
      : "coverage";
  }
  function sampleColor(s, mode) {
    if (mode === "off") return theme.light;
    if (mode === "personal")
      return scene.mine ? (s.personal.length || s.archived ? "#ffc95d" : theme.empty) : theme.light;
    if (!scene.stats) return theme.light;
    if (mode === "coverage") return s.count ? theme.data : theme.empty;
    if (mode === "density") {
      if (!s.count) return theme.empty;
      const per100 = (s.count * 100) / (s.end - s.start);
      return "hsl(" + Math.max(12, 185 - 32 * Math.log1p(per100)) + ",85%,62%)";
    }
    if (
      (mode === "seasonalpulse" && !s.metrics.month_totals.some(Boolean)) ||
      (mode === "freshness" && !s.metrics.last_observed)
    )
      return theme.empty;
    return window.GWLenses.compose(s.metrics, mode)?.fillColor || theme.empty;
  }
  function paint() {
    selected?.clearLayers();
    if (!scene) return;
    const { line, cells, samples } = scene.selection;
    const p = line.points[0];
    if (options.corridor) {
      const center = map.latLngToContainerPoint(p);
      const mPerPx =
        map.distance(
          map.containerPointToLatLng(center),
          map.containerPointToLatLng(center.add([20, 0]))
        ) / 20;
      stroke(selected, line.points, "#ffbc42", (options.width * 2) / mPerPx, 0.32);
    }
    if (options.cells) {
      const boxes = cells.map(({ sw, ne }) => [sw, [ne.lat, sw.lng], ne, [sw.lat, ne.lng], sw]);
      if (boxes.length) stroke(selected, boxes, "#fff4c4", 1.1, 0.92);
    }
    stroke(selected, line.points, theme.edge, 12, 0.94);
    stroke(selected, line.points, theme.light, 9);
    const mode = lens();
    scene.ribbon = { line, title: title(line), endpoints: options.endpoints, theme,
      samples: samples.map((s) => ({ points: s.points, color: sampleColor(s, mode) })) };
    for (const s of scene.ribbon.samples) stroke(selected, s.points, s.color, 6.5);
    window.dispatchEvent(new Event("gwPathRibbonChanged"));
    if (options.endpoints) {
      for (const [i, point] of [p, line.points.at(-1)].entries()) {
        L.circleMarker(point, {
          pane: "gwPaths",
          renderer,
          interactive: false,
          radius: 6,
          color: theme.edge,
          weight: 2.5,
          fillColor: i ? theme.data : theme.light,
          fillOpacity: 1
        }).addTo(selected);
      }
    }
    selected.eachLayer((layer) => layer.bringToFront());
  }

  // The map pane rotates in CSS. Convert screen coordinates with the SVG's
  // actual transform rather than treating the camera as north-up.
  function candidates(event) {
    const svg = nearby.getLayers()[0]?.getElement()?.ownerSVGElement;
    const matrix = svg?.getScreenCTM();
    if (!matrix) return [];
    const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const hits = [];
    for (const line of lines) {
      let prev,
        best = Infinity;
      for (const p of line.points) {
        const next = map.latLngToLayerPoint(p);
        if (prev)
          best = Math.min(best, L.LineUtil.pointToSegmentDistance(L.point(pt.x, pt.y), prev, next));
        prev = next;
      }
      if (best <= 15) hits.push({ line, best });
    }
    hits.sort((a, b) => a.best - b.best);
    return hits.map((h) => h.line);
  }
  function tap(e, patch = false) {
    if (!options.enabled || !e) return;
    clearTimeout(tapTimer);
    const event = e.originalEvent;
    if (
      e.type !== "click" ||
      !options.nearby ||
      !event ||
      event.detail > 1 ||
      event.defaultPrevented ||
      (!patch &&
        event.target.closest?.(".leaflet-interactive,.leaflet-marker-icon,.leaflet-control")) ||
      window.GridWildPatches?.shouldSuppressHudActionMenu?.()
    )
      return;
    const hits = candidates(event);
    if (!hits.length) return;
    if (patch) L.DomEvent.stopPropagation(event);
    tapTimer = setTimeout(() => {
      if (hits.length === 1) select(hits[0]);
      else choose(hits);
    }, 330);
    return true;
  }
  function cancelTap() {
    clearTimeout(tapTimer);
  }

  // Resolve only on inspection, using the same access rules and segments
  // as the HUD. A projected screen tap cannot be passed to Leaflet's hit test.
  function pathAtFeature(feature, point) {
    if (!options.enabled || !feature || !point) return null;
    refresh();
    const id = feature.basemap_id ? "protomaps:" + feature.basemap_id : String(feature.id || "");
    let matches = id ? lines.filter((line) => line.sourceFeatureIds.includes(id)) : [];
    if (!matches.length) matches = model.build([feature], options);
    let best = null, distance = Infinity;
    for (const line of matches) {
      const { distanceM } = model.project(point, line);
      if (distanceM < distance) {
        best = line;
        distance = distanceM;
      }
    }
    return best;
  }
  function show() {
    panel.hidden = false;
    place();
  }
  function place() {
    if (panel.hidden) return;
    let top = 12;
    let floor = window.innerHeight - 100;
    for (const el of document.querySelectorAll(
      ".gw-topbar-left,#gwConnectionButton,.gw-active-quest-chip,#gwHereCards,#gwPatchBanner"
    )) {
      const rect = el.getBoundingClientRect();
      if (
        rect.width &&
        rect.left < window.innerWidth / 2 + 170 &&
        rect.right > window.innerWidth / 2 - 170
      ) {
        if (el.id === "gwConnectionButton" && window.getComputedStyle(el).position === "fixed")
          floor = Math.min(floor, rect.top);
        else top = Math.max(top, rect.bottom + 8);
      }
    }
    for (const el of document.querySelectorAll("#gwActivePartyHud,#walkSim,.gw-overview-shell")) {
      const box = el.getBoundingClientRect();
      if (
        box.width &&
        box.left < window.innerWidth / 2 + 170 &&
        box.right > window.innerWidth / 2 - 170 &&
        box.top - top > 200
      )
        floor = Math.min(floor, box.top);
    }
    panel.style.top = top + "px";
    panel.style.maxHeight = Math.max(80, floor - top - 8) + "px";
  }
  const layout = new ResizeObserver(place);
  function clear() {
    revision++;
    cancelTap();
    const hadRibbon = !!scene?.ribbon;
    scene = null;
    if (hadRibbon) window.dispatchEvent(new Event("gwPathRibbonChanged"));
    selected?.clearLayers();
    panel.hidden = true;
    panel.replaceChildren();
    layout.disconnect();
  }
  function choose(hits) {
    clear();
    panel.innerHTML =
      '<div class="gp-head"><b>Choose a Path</b><button data-close aria-label="Close">×</button></div>';
    for (const line of hits) {
      const btn = document.createElement("button");
      const a = line.points[0],
        b = line.points.at(-1);
      const bearing = Math.atan2(
        (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180),
        b.lat - a.lat
      );
      const axis = ["N–S", "NE–SW", "E–W", "NW–SE"][(Math.round((bearing * 4) / Math.PI) + 4) % 4];
      btn.textContent = title(line) + " · " + length(line) + " · " + axis;
      btn.className = "gp-choice";
      btn.onpointerenter = () => {
        selected.clearLayers();
        stroke(selected, line.points, theme.light, 7);
      };
      btn.onclick = () => select(line);
      panel.append(btn);
    }
    show();
  }
  function bar(label, value, estimated = false) {
    return (
      '<div class="gp-stat">' +
      label +
      " <b>" +
      (estimated ? "≈" : "") + pct(value) +
      '</b><div><i style="width:' +
      100 * (value || 0) +
      "%;background:" +
      color(value) +
      '"></i></div></div>'
    );
  }
  function choices(values, current) {
    return Object.entries(values)
      .map(
        ([key, label]) =>
          '<option value="' +
          key +
          '"' +
          (key === String(current) ? " selected" : "") +
          ">" +
          label +
          "</option>"
      )
      .join("");
  }
  function select(line) {
    clear();
    scene = { selection: model.corridor(line, grid, options.width, options.interval) };
    panel.innerHTML = `
    <div class="gp-head">
      <button data-fold aria-expanded="true"><small>PATH · ${length(line)}${line.partial ? " · TILE EDGE" : ""}</small>
      <strong>${esc(title(line))} ▾</strong></button>
      <button data-fit title="Fit Path on map">Fit</button><button data-close aria-label="Deselect Path">×</button>
    </div>
    <div class="gp-body">
      <div class="gp-status" role="status"></div>
      <div class="gp-actions">
        <select aria-label="Path ribbon lens" data-option="ribbon">${choices({ auto: "Map lens", ...names }, options.ribbon)}</select>
        <button data-more>Details</button><button data-inspect>Inspect</button>
      </div>
      <div class="gp-key"></div>
      <section class="gp-details" hidden></section>
      <section class="gp-inspect" hidden></section>
    </div>`;
    panel.scrollTop = 0;
    for (const el of document.querySelectorAll(
      "#gwPatchBanner,.gw-active-quest-chip,#gwHereCards,#gwActivePartyHud,#walkSim,#gwConnectionButton"
    ))
      layout.observe(el);
    inspect();
    show();
    hydrate();
  }

  function inspect() {
    const control = (key, label, values) =>
      "<label>" +
      label +
      '<select data-option="' +
      key +
      '">' +
      choices(Object.fromEntries(values.map((n) => [n, n ? distanceLabel(n) : "Off"])), options[key]) +
      "</select></label>";
    const checkbox = (key, label) =>
      '<label><input data-option="' +
      key +
      '" type="checkbox" ' +
      (options[key] ? "checked" : "") +
      ">" +
      label +
      "</label>";
    panel.querySelector(".gp-inspect").innerHTML = `
     <div>${control("width", "Each side", [3, 6, 12, 25, 50])}${control("interval", "Sample", [10, 15, 20])}
     ${control("windowM", "Smooth", [0, 20, 30, 50])}</div>
     <div>${checkbox("corridor", "Corridor")}${checkbox("cells", "Squares")}${checkbox("endpoints", "Ends")}</div>
     <p>${scene.selection.cells.length} square centers within ${distanceLabel(options.width)}. Smoothing affects richness, life, season and recency colors only.</p>`;
  }
  function personalDetails(mine, archive, open) {
    const total = mine.length + (archive?.count || 0);
    const size = 40;
    const start = Math.min(scene.page || 0, Math.max(0, Math.floor((total - 1) / size) * size));
    scene.page = start;
    const list = mine.slice(start, start + size);
    if (archive && list.length < size)
      list.push(...archive.page(Math.max(0, start - mine.length), size - list.length));
    const precision = archive
      ? `Estimated length uses square centers for ${archive.count.toLocaleString()} older ${archive.count === 1 ? "record" : "records"} (≈). Precise points take priority.`
      : "Based on point locations saved on this device.";
    const rows = list.map(obs => {
      const archived = obs.day != null;
      const date = archived
        ? obs.day === window.GridWildPersonalAtlas.NO_DATE ? "" : new Date(obs.day * 86400000).toISOString()
        : obs.d || obs.observed_on || "";
      const label = obs.taxon || obs.com || obs.sci || obs.gen || "Observation " + obs.id;
      return `<div class="gp-row"><a target="_blank" rel="noopener" href="https://www.inaturalist.org/observations/${encodeURIComponent(obs.id)}">${archived ? "≈ " : ""}${esc(label)}</a> ${esc(String(date).slice(0, 10))}</div>`;
    });
    const pages = total > size ? `<div class="gp-row">
      <button data-personal-page="${start - size}" ${start ? "" : "disabled"}>Previous</button>
      ${start + 1}–${start + list.length} of ${total}
      <button data-personal-page="${start + size}" ${start + size < total ? "" : "disabled"}>Next</button></div>` : "";
    return `<details data-personal ${open ? "open" : ""}><summary>Your cached observations · ${total.toLocaleString()}</summary><p>${precision} History may be incomplete.</p>${rows.join("")}${pages}</details>`;
  }
  function details() {
    const el = panel.querySelector(".gp-details");
    if (el.hidden) return;
    const { stats, mine, selection } = scene;
    let content =
      "<p>" +
      esc(selection.line.pathType) +
      " · " +
      selection.cells.length +
      " squares · " +
      distanceLabel(options.width) +
      " each side</p>";
    if (stats) {
      const rows = new Map();
      for (const record of stats.records)
        for (const r of record.genera) {
          const key = r.served_taxon_key || r.genus_name;
          if (!rows.has(key))
            rows.set(key, {
              name: r.served_display_name || r.genus_name,
              genus: r.genus_name,
              rank: r.served_rank || "genus",
              count: 0
            });
          rows.get(key).count += r.count;
        }
      content +=
        "<p>" +
        (window.GridWildUnits?.metricEnabled() === false
          ? (stats.density * 0.9144).toFixed(1) + " records / 100 yd · "
          : stats.density.toFixed(1) + " records / 100 m · ") +
        pct(stats.cellCoverage) +
        " of squares documented · " +
        distanceLabel(stats.longest) +
        " longest gap</p>";
      const m = stats.metrics;
      if (m.count)
        content +=
          "<p>" +
          esc(m.dominant_iconic) +
          (m.month_totals.some(Boolean)
            ? " · Peak " + new Date(2020, m.peak_month - 1).toLocaleString("en", { month: "long" })
            : "") +
          (m.last_observed ? " · Latest " + esc(m.last_observed.slice(0, 10)) : "") +
          "</p>";
      const local = new Set((mine || []).map((o) => o.genus_name || o.gen).filter(Boolean));
      for (const genus of selection.archive?.genera || []) local.add(genus);
      content +=
        "<p>Community estimates use square centers. Counts are grouped by genus or a broader taxon. Species totals are unavailable.</p>";
      const expanded = el.querySelector("[data-community]")?.open !== false;
      content += '<details data-community ' + (expanded ? "open" : "") + '><summary>Community inventory · ' + rows.size + "</summary>";
      if (local.size)
        content +=
          '<label><input type="checkbox" data-unmatched> Only genera absent from your cached IDs</label>';
      for (const row of [...rows.values()].sort((a, b) => b.count - a.count)) {
        const matched = row.rank === "genus" && local.has(row.genus);
        content +=
          '<div class="gp-row" data-missing="' +
          (row.rank === "genus" && !matched) +
          '"><span>' +
          esc(row.name) +
          " · " +
          esc(row.rank) +
          (matched ? " ✓" : "") +
          "</span><b>" +
          row.count +
          "</b></div>";
      }
      content += "</details>";
    }
    if (mine)
      content += personalDetails(mine, selection.archive, el.querySelector("[data-personal]")?.open);
    else if (!scene.reading)
      content += "<p>Link iNaturalist to see your personal coverage. Walking alone does not document a stretch.</p>";
    const unmatched = el.querySelector("[data-unmatched]")?.checked;
    el.innerHTML = content;
    if (unmatched && el.querySelector("[data-unmatched]")) {
      el.querySelector("[data-unmatched]").checked = true;
      el.querySelectorAll("[data-missing=false]").forEach(row => row.hidden = true);
    }
  }
  function render() {
    if (!scene) return;
    const { selection, stats, error, mine } = scene;
    const personalBar = bar("You", mine ? model.personalLength(selection, mine) / selection.line.lengthMeters : null, !!selection.archive);
    const status = panel.querySelector(".gp-status");
    const mode = lens();
    const key = panel.querySelector(".gp-key");
    const labels = {
      coverage: "Mint = records · Gray = none",
      personal: mine ? "Gold = yours · Gray = none" : "Your records unavailable",
      density: "Cool to warm · Low to high",
      off: "No ribbon"
    };
    const info = labels[mode] || names[mode] + " · Gray = no data";
    key.textContent =
      (options.ribbon === "auto" && mode === "coverage" ? "Documented · " : "") + info;
    if (stats) {
      status.innerHTML =
        '<div class="gp-bars">' +
        bar("Documented", stats.coverage) +
        personalBar +
        "</div><span>" +
        stats.metrics.count.toLocaleString() +
        " records in squares · " +
        distanceLabel(stats.documented) +
        " of " +
        length(selection.line) +
        "</span>";
    } else {
      const pending = !selection.cells.length
        ? "No square centers inside. Try a wider corridor."
        : error
          ? "Community data unavailable <button data-retry>Retry</button>"
          : "Loading corridor records…";
      status.innerHTML =
        (mine
          ? '<div class="gp-bars">' +
            bar("Documented", null) +
            personalBar +
            "</div>"
          : "") + pending;
      if (mode !== "personal") key.textContent = "";
    }
    if (scene.partial) status.innerHTML += ' <span>Recent only · <button data-retry-mine>Retry Atlas</button></span>';
    details();
    paint();
  }
  function recalculate() {
    if (!scene) return;
    if (scene.records)
      scene.stats = model.summarize(
        scene.selection,
        scene.records,
        scene.mine,
        window.GWMetrics.mergeSquareMetrics,
        options.windowM
      );
    render();
  }
  async function refreshPersonal(event) {
    if (!scene) return;
    const request = ++personalRequest;
    const selection = scene.selection;
    scene.reading = true;
    if (!event || event.detail?.reset) {
      scene.mine = model.personal(selection, null);
      scene.partial = false;
      scene.page = 0;
      render();
    }
    const result = await window.GridWildAtlasCoverage.read();
    if (!result || request !== personalRequest || scene?.selection !== selection) return;
    scene.reading = false;
    scene.partial = result.partial;
    scene.mine = model.personal(selection, result.linked ? result.points : null, result.visitArchived);
    render();
  }
  async function hydrate() {
    const request = ++revision;
    scene.error = false;
    scene.stats = null;
    scene.records = null;
    refreshPersonal();
    if (!scene.selection.cells.length) return;
    try {
      const records = await grid.metadataRecordsForCells(scene.selection.cells);
      if (request !== revision) return;
      scene.records = records;
    } catch {
      if (request !== revision) return;
      scene.error = true;
    }
    recalculate();
  }
  function configure(next) {
    Object.assign(options, next);
    window.dispatchEvent(new CustomEvent("gwPathOptionsChanged"));
    if (!options.enabled) {
      clear();
      nearby?.clearLayers();
      lines = [];
      version = null;
      return;
    }
    setup();
    if ("streets" in next || "target" in next) clear();
    refresh();
    if ("nearby" in next) paintNearby();
    if (!scene) return;
    if ("width" in next || "interval" in next) {
      scene.selection = model.corridor(scene.selection.line, grid, options.width, options.interval);
      inspect();
      hydrate();
    } else if ("windowM" in next) recalculate();
    else render();
  }
  panel.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.hasAttribute("data-close")) return clear();
    if (btn.hasAttribute("data-retry")) return hydrate();
    if (btn.hasAttribute("data-retry-mine")) return refreshPersonal();
    if (btn.hasAttribute("data-personal-page")) {
      scene.page = Number(btn.dataset.personalPage);
      details();
      panel.querySelector("[data-personal] summary")?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (btn.hasAttribute("data-fit")) {
      panel.querySelectorAll("section").forEach((el) => (el.hidden = true));
      if (window.__gwState?.lockToLocation) window.disableLocationLock?.();
      const gap = Math.max(0, window.innerHeight - panel.getBoundingClientRect().bottom);
      map.fitBounds(scene.selection.line.points, {
        paddingTopLeft: [30, Math.min(window.innerHeight * 0.55, window.innerHeight - gap + 20)],
        paddingBottomRight: [30, Math.min(220, window.innerHeight * 0.28)],
        maxZoom: 20
      });
    }
    if (btn.hasAttribute("data-fold")) {
      const body = panel.querySelector(".gp-body");
      body.hidden = !body.hidden;
      btn.setAttribute("aria-expanded", String(!body.hidden));
    }
    for (const [key, cls] of [
      ["more", "details"],
      ["inspect", "inspect"]
    ]) {
      if (!btn.hasAttribute("data-" + key)) continue;
      const section = panel.querySelector(".gp-" + cls);
      const open = section.hidden;
      panel.querySelectorAll("section").forEach((el) => (el.hidden = true));
      section.hidden = !open;
      details();
    }
  });
  panel.addEventListener("change", (e) => {
    const el = e.target;
    const key = el.dataset.option;
    if (key)
      configure({
        [key]: el.type === "checkbox" ? el.checked : key === "ribbon" ? el.value : Number(el.value)
      });
    if (el.hasAttribute("data-unmatched"))
      panel.querySelectorAll("[data-missing=false]").forEach((row) => (row.hidden = el.checked));
  });
  map.on("click", tap);
  map.on("dblclick movestart zoomstart", cancelTap);
  map.on("zoomend", () => {
    schedule();
    if (scene) paint();
  });
  window.addEventListener("gwOsmFeaturesUpdated", schedule);
  window.addEventListener("gridwild:lenschange", () => {
    if (scene && options.ribbon === "auto") render();
  });
  window.addEventListener("resize", place);
  window.addEventListener("gridwild:unitschange", () => {
    if (!scene) return;
    const header = panel.querySelector("[data-fold] small");
    const line = scene.selection.line;
    header.textContent = "PATH · " + length(line) + (line.partial ? " · TILE EDGE" : "");
    inspect();
    render();
  });
  window.addEventListener("gwAtlasCoverageChanged", refreshPersonal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) clear();
  });
  window.GridWildPaths = {
    options, configure, clear, pathAtFeature,
    getRibbon: () => options.enabled ? scene?.ribbon : null,
    showSelected: () => {
      if (!scene || !options.enabled) return;
      show();
      if (panel.querySelector(".gp-body")?.hidden) panel.querySelector("[data-fold]").click();
    },
    openPath: (line) => { if (options.enabled && line) select(line); },
    tryPatchTap: (event) => tap(event, true)
  };
})();
