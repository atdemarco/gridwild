// Trip reports own their clock, Leaflet map and Here renderer. Never move the live HUD.
(function () {
  const finds = window.GridWildTripFinds;
  const when = (p) => Date.parse(p.t || p.created_at || "");
  const clock = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function model(report, gap) {
    const host = report.party.hostId || report.members?.find((m) => m.role === "leader")?.playerId;
    const tracks = new Map();
    const route = (report.route || [])
      .filter((p) => finds.located(p) && Number.isFinite(when(p)))
      .sort((a, b) => when(a) - when(b));
    if (!route.length) return null;
    const start = Math.min(when(route[0]), Date.parse(report.party.startsAt) || Infinity);
    const end = Math.max(when(route.at(-1)), Date.parse(report.party.endedAt) || 0, start + 1);
    for (const p of route) {
      const id = p.player_id || host || "walker";
      if (!tracks.has(id)) tracks.set(id, { points: [], pictures: [], weather: [] });
      const { points } = tracks.get(id);
      const prev = points.at(-1);
      const time = when(p);
      const broken = prev && (time - prev.time > 120000 || gap(prev, p));
      points.push({ ...p, time, lat: +p.lat, lng: +p.lng, broken });
    }
    for (const w of report.weather || []) {
      const time = Date.parse(w.recorded_at);
      if (Number.isFinite(time) && w.conditions)
        tracks.get(w.player_id)?.weather.push({ time, data: w.conditions });
    }
    for (const o of finds.resolve(report.evidence || [])) {
      const track = tracks.get(o.playerId || host || tracks.keys().next().value);
      const t = Date.parse(o.observedAt || o.countedAt || o.createdAt);
      if (track && Number.isFinite(t)) track.pictures.push({ ...o, time: clamp(t, start, end) });
    }
    for (const track of tracks.values()) {
      for (const items of [track.pictures, track.weather]) items.sort((a, b) => a.time - b.time);
      let heading = 0;
      const pts = track.points;
      pts.forEach((p, i) => {
        let j = i;
        while (j + 1 < pts.length && !pts[j + 1].broken && pts[j].time - p.time < 9000) j++;
        const dx = (pts[j].lng - p.lng) * Math.cos((p.lat * Math.PI) / 180),
          dy = pts[j].lat - p.lat;
        if (Math.hypot(dx, dy) > 0.00002) heading = (Math.atan2(dx, dy) * 180) / Math.PI;
        p.heading = heading;
      });
    }
    return { tracks, start, end, first: tracks.has(host) ? host : tracks.keys().next().value };
  }
  function position(points, t) {
    let a = 0,
      b = points.length;
    while (a + 1 < b) {
      const mid = (a + b) >> 1;
      if (points[mid].time <= t) a = mid;
      else b = mid;
    }
    const p = points[a],
      q = points[a + 1];
    if (t < p.time || !q || q.broken) return { ...p, index: a, gap: t !== p.time };
    const f = clamp((t - p.time) / Math.max(1, q.time - p.time), 0, 1);
    return {
      index: a,
      lat: p.lat + (q.lat - p.lat) * f,
      lng: p.lng + (q.lng - p.lng) * f,
      heading: p.heading + (((q.heading - p.heading + 540) % 360) - 180) * f
    };
  }

  function landscape(stage, refresh, fail) {
    const shadow = stage.attachShadow({ mode: "open" });
    shadow.innerHTML =
      "<style>div,canvas,svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}</style><div></div>";
    const host = shadow.querySelector("div");
    let here,
      renderer,
      source,
      world,
      center,
      closed = false,
      epoch;
    const ready = async () => {
      here = await window.ensureGridWildHerePanelLoaded();
      if (closed) return;
      if (!here?.surveyScene) throw Error("Missing 3D tools");
      try {
        renderer = window.GridWildHereWebGL?.create(() => {
          renderer?.dispose();
          renderer = null;
          refresh();
        });
      } catch {
        renderer = null;
      }
      refresh();
    };
    ready().catch(() => {
      if (!closed) fail();
    });
    function draw(loc, heading, time, weather, playing) {
      if (!here || closed || !stage.clientWidth || !stage.clientHeight) return;
      if (!center || center.distanceTo(loc) > 64 || Math.abs(epoch - time) > 300000) {
        epoch = time;
        center = loc;
        const region = (source = here.surveyScene(loc, 32, [], new Date(time)));
        world = region.build(null);
        Promise.resolve(window.GridWildOsmFeaturesLayer?.readPlanningFeatures?.(region.area))
          .then((data) => {
            if (closed || source !== region || !data) return;
            world = region.build(data);
            refresh();
          })
          .catch(() => {
            /* Keep terrain when map details are offline. */
          });
      }
      const scale = Math.min(stage.clientWidth, stage.clientHeight) / 300;
      const w = stage.clientWidth / scale,
        h = stage.clientHeight / scale;
      const pt = window.map.options.crs.project(loc),
        m = window.GridWildGrid.gridSizeM;
      const focus = { ix: pt.x / m, iy: pt.y / m };
      const view = {
        w,
        h,
        screenScale: scale,
        headingDeg: heading,
        pitchDeg: 51,
        targetRatio: 0.59,
        zoom: 1,
        fovDeg: (2 * Math.atan(w / 500) * 180) / Math.PI,
        optimizeCamera: true,
        walk: { focus, point: focus, heading, following: true },
        weather: window.GridWildHereWeatherArt?.plan(weather, heading),
        breezeMs:
          playing && weather && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? time % 8000
            : null
      };
      if (renderer) {
        try {
          renderer.draw(host, { world, view });
          return { world, view };
        } catch {
          renderer.dispose();
          renderer = null;
        }
      }
      host.innerHTML = window.GridWildHereSvg.render(world, view);
      return { world, view };
    }
    function ground() {
      if (!world || closed) return;
      world.elevation = source.elevationForSurvey();
      refresh();
    }
    window.addEventListener("gwReliefReady", ground);
    return {
      draw,
      close() {
        closed = true;
        renderer?.dispose();
        window.removeEventListener("gwReliefReady", ground);
      }
    };
  }

  function open(report, options = {}) {
    const trip = model(report, options.gap || (() => false));
    if (!trip || document.getElementById("gwTripReplay")) return;
    const { start, end, tracks } = trip;
    const root = document.createElement("dialog");
    root.id = "gwTripReplay";
    root.setAttribute("aria-label", "Trip replay");
    root.innerHTML = `
      <header><strong>▶ REPLAY</strong><select aria-label="Follow walker" data-walker></select>
        <button data-view>2D</button><button data-close aria-label="Close replay">✕</button></header>
      <main><div data-stage></div><div data-trail></div><div data-info><b></b><span></span></div></main>
      <footer>
        <button data-caption disabled></button><div data-film></div>
        <div class="gw-trip-time"><time></time><input type="range" min="0" step="1" aria-label="Replay time"></div>
        <nav><button data-prev aria-label="Previous find">◀│</button><button data-play>▶ Play</button>
        <button data-next aria-label="Next find">│▶</button><select data-rate aria-label="Speed">
        <option value="1">1×</option><option value="10">10×</option><option value="30" selected>30×</option><option value="60">60×</option>
        </select></nav>
      </footer>`;
    const get = (s) => root.querySelector(s);
    document.body.appendChild(root);
    root.showModal();
    const walker = get("[data-walker]"),
      film = get("[data-film]"),
      bar = get("input"),
      play = get("[data-play]");
    const stage = get("[data-stage]");
    const overlay = window.GridWildTripOverlay.create(root, pause);
    bar.max = end - start;
    let track,
      time = start,
      playing = false,
      latest = 0,
      frame = 0,
      mode = "3d",
      scene,
      map,
      active = -2,
      closed = false;
    for (const id of tracks.keys()) {
      const member = report.members?.find((m) => m.playerId === id);
      const name =
        member?.displayName ||
        (id === report.party.hostId && report.party.host) ||
        "Walker " + (walker.length + 1);
      walker.add(new window.Option(name + (id === report.party.hostId ? " · Host" : ""), id));
    }
    walker.value = trip.first;
    function choose() {
      track = tracks.get(walker.value);
      active = -2;
      film.replaceChildren();
      const images = track.pictures;
      function picture(i, url) {
        images[i].photo_medium_url = url;
        overlay.photo(i, url);
        const img = new Image();
        img.loading = "lazy";
        img.alt = "";
        img.src = url;
        img.onerror = () => img.remove();
        film.children[i].prepend(img);
      }
      images.forEach((o, i) => {
        const btn = document.createElement("button");
        btn.textContent = String(i + 1);
        btn.title = clock.format(o.time) + " · " + (o.taxon || "Find");
        btn.onclick = () => seek(o.time, i);
        film.appendChild(btn);
        const src = o.photo_medium_url || o.photo_square_url || o.photo_url;
        if (src) picture(i, src);
      });
      finds.hydrate(images, picture, () => !closed && track.pictures === images);
      film.hidden = !images.length;
      reset();
    }
    function reset() {
      overlay.clear();
      scene?.close();
      scene = null;
      map?.remove();
      map = null;
      stage.replaceChildren();
      const layer = document.createElement("div");
      stage.appendChild(layer);
      if (mode === "3d") {
        scene = landscape(layer, render, () => {
          mode = "2d";
          reset();
          get("[data-info] b").textContent = "3D unavailable · 2D replay";
        });
      } else {
        map = window.L.map(layer, {
          zoomControl: false,
          attributionControl: true,
          dragging: false,
          doubleClickZoom: false,
          keyboard: false,
          scrollWheelZoom: false,
          touchZoom: false,
          boxZoom: false
        });
        const p = position(track.points, time);
        map.setView([p.lat, p.lng], 17);
        const base =
          window.createGridWildOsmBasemapLayer?.({
            targetMap: map,
            reportStatus: false,
            flavor: "light"
          }) || options.baseLayer?.();
        base?.addTo(map);
      }
      get("[data-view]").textContent = mode === "3d" ? "2D" : "3D";
      render();
    }
    function render(selected) {
      if (closed || !track) return;
      const p = position(track.points, time);
      const loc = window.L.latLng(p.lat, p.lng);
      const sample = track.weather.findLast(
        (w) => w.time <= time && time - w.time <= 20 * 60000
      )?.data;
      get("[data-info] b").textContent =
        (report.party.title || "Field party") + (p.gap ? " · GPS gap" : "");
      get("[data-info] span").textContent = sample
        ? window.GridWildHereWeather?.describe({ data: sample })
            .split(" · ")
            .slice(1, 3)
            .join(" · ") || Math.round(sample.tempC) + " °C"
        : "Weather unavailable";
      let camera;
      if (map) {
        map.setView(loc, 17, { animate: false });
      } else {
        try {
          camera = scene?.draw(loc, p.heading, time, sample, playing);
        } catch (e) {
          console.warn("Replay switched to 2D", e);
          mode = "2d";
          reset();
          return;
        }
      }
      if (map || camera) overlay.draw(track, time, p, map, camera);
      bar.value = time - start;
      get("time").textContent = clock.format(time);
      const list = track.pictures;
      const i = Number.isInteger(selected) ? selected : list.findLastIndex((o) => o.time <= time);
      if (i !== active) {
        film.children[active]?.removeAttribute("aria-current");
        active = i;
        const item = film.children[i];
        get("[data-caption]").disabled = !item;
        get("[data-caption]").textContent = item
          ? i +
            1 +
            " / " +
            list.length +
            " · " +
            (list[i].taxon || "Find") +
            " · " +
            clock.format(list[i].time) +
            "  ›"
          : list.length + " recorded finds";
        if (item) {
          item.setAttribute("aria-current", "true");
          film.scrollLeft = item.offsetLeft - (film.clientWidth - item.offsetWidth) / 2;
        }
      }
      get("[data-prev]").disabled = !list.length || (i < 1 && time <= list[0].time);
      get("[data-next]").disabled = i >= list.length - 1;
    }
    function pause() {
      playing = false;
      cancelAnimationFrame(frame);
      play.textContent = "▶ Play";
    }
    function seek(t, i) {
      pause();
      time = clamp(t, start, end);
      render(i);
    }
    function tick(now) {
      if (!playing || closed) return;
      if (now - latest >= 80) {
        time = Math.min(end, time + (now - latest) * Number(get("[data-rate]").value));
        latest = now;
        if (time === end) pause();
        render();
      }
      if (playing) frame = requestAnimationFrame(tick);
    }
    play.onclick = () => {
      if (playing) {
        pause();
        render();
        return;
      }
      if (time === end) time = start;
      latest = performance.now();
      playing = true;
      play.textContent = "Ⅱ Pause";
      frame = requestAnimationFrame(tick);
    };
    bar.oninput = () => seek(start + Number(bar.value));
    get("[data-caption]").onclick = () => {
      if (track.pictures[active]) overlay.inspect(track.pictures[active]);
    };
    get("[data-prev]").onclick = () => {
      const i = active - (time === track.pictures[active]?.time ? 1 : 0);
      if (i >= 0) seek(track.pictures[i].time, i);
    };
    get("[data-next]").onclick = () => seek(track.pictures[active + 1].time, active + 1);
    get("[data-view]").onclick = () => {
      mode = mode === "3d" ? "2d" : "3d";
      reset();
    };
    walker.onchange = choose;
    const close = () => root.close();
    const hide = () => {
      if (document.hidden) pause();
    };
    const resize = new ResizeObserver(() => {
      map?.invalidateSize();
      render();
    });
    resize.observe(stage);
    get("[data-close]").onclick = close;
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("gwAccountChanged", close);
    root.onclose = () => {
      closed = true;
      pause();
      overlay.clear();
      resize.disconnect();
      scene?.close();
      map?.remove();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("gwAccountChanged", close);
      root.remove();
    };
    choose();
  }
  window.GridWildTripReplay = { open, model, position };
})();
