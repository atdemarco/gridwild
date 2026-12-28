// Playback-only drawing. Both cameras share the same clock, route breaks and find buttons.
(function () {
  const icon =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 6h4l2-3h6l2 3h4q2 0 2 2v11q0 2-2 2H3q-2 0-2-2V8q0-2 2-2"/><circle cx="12" cy="13" r="5" fill="#302319"/><circle cx="12" cy="13" r="3" fill="currentColor"/></svg>';
  const gridPoints = new WeakMap();
  function grid(point) {
    let cell = gridPoints.get(point);
    if (!cell) {
      const pt = window.map.options.crs.project(point);
      const m = window.GridWildGrid.gridSizeM;
      cell = { x: pt.x / m, y: pt.y / m };
      gridPoints.set(point, cell);
    }
    return cell;
  }
  function perspective({ world, view }) {
    const { project } = window.GridWildHereSvg.projection(world, view);
    const bounds = world.groundBounds || world.renderBounds;
    return (point) => {
      const { x, y } = grid(point);
      if (x < bounds.minIx || x > bounds.maxIx + 1 || y < bounds.minIy || y > bounds.maxIy + 1)
        return null;
      const p = project(x, y, world.elevation.zAt(x, y) + 0.02);
      return p.depth > 1.15 ? { x: p.x * view.screenScale, y: p.y * view.screenScale } : null;
    };
  }
  function photo(parent, url) {
    if (!url || !parent) return;
    const img = new Image();
    img.alt = "";
    img.onerror = () => img.remove();
    img.src = url;
    parent.querySelector("img")?.remove();
    parent.prepend(img);
  }
  function create(root, pause) {
    const layer = root.querySelector("[data-trail]");
    const info = root.querySelector("[data-info]");
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    layer.append(canvas);
    const ctx = canvas.getContext("2d");
    const markers = new Map();
    // The 2D replay stays at zoom 17. Only the pixel origin changes as it pans.
    const pixels = new WeakMap();
    function flatMap(map) {
      const offset = map.layerPointToContainerPoint([0, 0]).subtract(map.getPixelOrigin());
      return (point) => {
        let pixel = pixels.get(point);
        if (!pixel) {
          pixel = map.project([+point.lat, +point.lng]).round();
          pixels.set(point, pixel);
        }
        return { x: pixel.x + offset.x, y: pixel.y + offset.y };
      };
    }
    const details = new Map();
    let panel, request;
    function dismiss() {
      request?.abort();
      request = null;
      panel?.close();
      panel?.remove();
      panel = null;
    }
    function dialog(title) {
      dismiss();
      panel = document.createElement("dialog");
      panel.className = "gw-trip-detail";
      panel.setAttribute("aria-label", title);
      panel.innerHTML =
        '<div class="gw-trip-detail-title"><strong></strong><button aria-label="Back to replay">✕</button></div>';
      panel.querySelector("strong").textContent = title;
      panel.querySelector("button").onclick = dismiss;
      panel.oncancel = (e) => {
        e.preventDefault();
        dismiss();
      };
      root.append(panel);
      panel.showModal();
      return panel;
    }
    async function inspect(find) {
      pause();
      const id = String(find.inatObservationId || "");
      const linked = /^[1-9]\d{0,18}$/.test(id);
      const url = "https://www.inaturalist.org/observations/" + id;
      // Use the phone's in-app browser, isolated from GridWild's native bridge.
      const native = window.Capacitor?.Plugins?.GridWildLinks;
      if (linked && navigator.onLine && native?.openObservation) {
        try {
          await native.openObservation({ id });
          return;
        } catch {
          if (!root.open) return;
        }
      }
      // iNaturalist disallows cross-origin frames. Keep a public observation
      // reader in the replay and offer the original page in a separate tab.
      const box = dialog(linked ? "iNaturalist · #" + id : "Field observation");
      const body = document.createElement("div");
      body.innerHTML =
        '<div data-picture></div><h3></h3><div data-observer></div><time></time><p role="status"></p>';
      box.append(body);
      const title = body.querySelector("h3");
      const status = body.querySelector("p");
      const image = body.querySelector("[data-picture]");
      title.textContent = find.taxon || "Observation";
      body.querySelector("time").textContent = new Date(find.time).toLocaleString();
      photo(image, find.photo_medium_url);
      if (!linked) {
        status.textContent = "This find has no linked iNaturalist observation yet.";
        return;
      }
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open on iNaturalist ↗";
      box.append(link);
      const fallback = "Showing the saved find. Live details are unavailable.";
      status.textContent = fallback;
      let obs = details.get(id);
      if (!obs && navigator.onLine) {
        status.textContent = "Loading observation…";
        const controller = (request = new AbortController());
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const r = await fetch("https://api.inaturalist.org/v1/observations/" + id, {
            signal: controller.signal,
            credentials: "omit",
            referrerPolicy: "no-referrer"
          });
          if (r.ok) obs = (await r.json()).results?.find((o) => String(o.id) === id);
          if (obs && panel === box) details.set(id, obs);
        } catch {
          // The local preview remains usable offline.
        } finally {
          clearTimeout(timer);
        }
      }
      if (panel !== box) return;
      if (!obs) {
        status.textContent = fallback;
        return;
      }
      const taxon = obs.taxon || {};
      title.textContent =
        [taxon.preferred_common_name, taxon.name].filter(Boolean).join(" · ") || title.textContent;
      body.querySelector("[data-observer]").textContent = [
        obs.user?.login && "@" + obs.user.login,
        obs.quality_grade?.replaceAll("_", " ")
      ]
        .filter(Boolean)
        .join(" · ");
      const first = obs.photos?.[0];
      if (first?.url?.startsWith("https://"))
        photo(image, first.url.replace("/square.", "/medium."));
      status.textContent = [obs.place_guess, first?.attribution].filter(Boolean).join(" · ");
    }
    function choose(group) {
      pause();
      if (group.length === 1) return inspect(group[0]);
      const box = dialog(group.length + " observations here");
      for (const find of group) {
        const button = document.createElement("button");
        button.className = "gw-trip-choice";
        button.textContent =
          (find.taxon || "Find") + " · " + new Date(find.time).toLocaleTimeString();
        photo(button, find.photo_medium_url);
        button.onclick = () => {
          dismiss();
          inspect(find);
        };
        box.append(button);
      }
    }
    function draw(track, time, current, map, camera) {
      const w = layer.clientWidth,
        h = layer.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const project = map ? flatMap(map) : perspective(camera);
      const walker = project(current);
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.beginPath();
      let previous;
      // Never bridge GPS gaps or draw the rest of the recorded route in advance.
      for (let i = 0; i <= current.index; i++) {
        const point = track.points[i];
        if (point.time > time) break;
        const p = project(point);
        if (p) {
          if (previous && !point.broken) ctx.lineTo(p.x, p.y);
          else ctx.moveTo(p.x, p.y);
        }
        previous = p;
      }
      if (walker && previous && !current.gap) ctx.lineTo(walker.x, walker.y);
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#39230fdd";
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#ffca55";
      ctx.stroke();
      if (walker) {
        ctx.beginPath();
        ctx.arc(walker.x, walker.y, map ? 9 : 5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffda72";
        ctx.fill();
        ctx.strokeStyle = "#41290d";
        ctx.stroke();
      }

      const groups = [];
      const top = info.offsetTop + info.offsetHeight + 26;
      for (let i = track.pictures.length - 1; i >= 0; i--) {
        const find = track.pictures[i];
        if (find.time > time || !window.GridWildTripFinds.located(find)) continue;
        const p = project(find);
        if (!p || p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
        // Keep the thumbnail and its stem to one side of the walker. Don't flip
        // sides when GPS jitter moves the anchor across the center by a pixel.
        const left = p.x < w / 2 - 30;
        const offsetX = left ? p.x - 56 : Math.max(p.x, w / 2) + 56;
        const x = Math.max(28, Math.min(w - 28, offsetX));
        const y = Math.min(h - 26, Math.max(top, p.y - 43));
        const nearby = groups.find((g) => Math.abs(g.x - x) < 50 && Math.abs(g.y - y) < 50);
        if (nearby) nearby.items.push(find);
        else groups.push({ x, y, anchor: p, i, items: [find] });
      }
      const visible = new Set();
      for (const { x, y, anchor, i, items } of groups) {
        visible.add(i);
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(x, y);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#452d16";
        ctx.stroke();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "#ffe68a";
        ctx.stroke();
        let btn = markers.get(i);
        if (!btn) {
          btn = document.createElement("button");
          btn.className = "gw-trip-pin";
          btn.innerHTML = icon + "<span></span>";
          btn.onpointerdown = pause;
          btn.onclick = () => choose(btn.finds);
          photo(btn, items[0].photo_medium_url);
          markers.set(i, btn);
          layer.append(btn);
        }
        btn.finds = items;
        btn.style.transform =
          "translate(" + Math.round(x - 22) + "px," + Math.round(y - 22) + "px)";
        btn.querySelector("span").textContent = items.length > 1 ? items.length : "";
        btn.setAttribute(
          "aria-label",
          items.length > 1
            ? items.length + " nearby observations"
            : "View " +
                (items[0].taxon || "observation") +
                " · " +
                new Date(items[0].time).toLocaleTimeString()
        );
      }
      for (const [index, btn] of markers) {
        if (!visible.has(index)) {
          btn.remove();
          markers.delete(index);
        }
      }
    }
    function clear() {
      dismiss();
      markers.forEach((btn) => btn.remove());
      markers.clear();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    return { draw, clear, inspect, photo: (index, url) => photo(markers.get(index), url) };
  }
  window.GridWildTripOverlay = { create };
})();
