/* global module */
// Optional full-screen layer. Consume only the signed-in HUD's current response.
// A party roster can decorate a visible explorer, never supply a location.
(function () {
  const LIMIT = 8;
  const ONLINE_MS = 120000; // get-nearby-player-presence
  const expiresAt = row => Date.parse(row.last_seen_at) + (row.walk_party_id ? 240000 : ONLINE_MS);
  const events = ["gwNearbyPresenceChanged", "gwActivePartyChanged", "gwPartiesChanged",
    "offline", "pagehide", "gwChatCuesChanged"];
  function eligible(rows, self, now) {
    if (!self) return [];
    return rows.filter(row => row?.player_id && row.player_id !== self &&
      row.visibility === "visible" && row.status === "online" &&
      expiresAt(row) > now &&
      Number.isFinite(row.lat) && Math.abs(row.lat) <= 90 &&
      Number.isFinite(row.lng) && Math.abs(row.lng) <= 180);
  }

  // Keep the original tap area at small scales and include enlarged names.
  function extraHeight(point) {
    return Math.max(0, (point.size ?? 1) - 1) * 48;
  }

  // Only visual anchors move. Do not change the map position or pile avatars
  // on top of the local player. Nearby overflow shares a tap target.
  function arrange(points, self, width) {
    const placed = [];
    points.sort((a, b) => Number(b.party) - Number(a.party) || a.distance - b.distance);
    for (const point of points) {
      const clashes = (other, x) => Math.abs(other.x - x) < 54 &&
        Math.abs(other.y - point.y) < (other.party || point.party ? 78 : 56) +
          extraHeight(other.y > point.y ? other : point);
      const offset = placed.length < LIMIT && [0, -58, 58].find(dx => {
        const x = point.x + dx;
        return x >= 26 && x <= width - 26 && !(self && clashes(self, x)) &&
          !placed.some(p => clashes(p, x));
      });
      if (typeof offset === "number") {
        placed.push({ ...point, x: point.x + offset, members: [point] });
      } else {
        let nearest, best = 86;
        for (const p of placed) {
          const d = Math.hypot(p.x - point.x, p.y - point.y);
          if (d <= best) { nearest = p; best = d; }
        }
        nearest?.members.push(point);
      }
    }
    return placed;
  }

  function create(toGrid) {
    let scene, host, layer, picker, expiry, pending;
    let people = [], placed = [], choices = [];
    const markers = new Map(), sprites = new Map();
    const feed = () => window.GridWildPresence;
    const current = () => navigator.onLine === false || document.hidden ? [] :
      eligible(feed()?.getNearby() || [], window.GridWildAPI?.getPlayerId?.(), Date.now());

    function closePicker() {
      picker?.remove();
      picker = null;
      choices = [];
    }
    function open(id) {
      closePicker();
      if (current().some(row => row.player_id === id)) feed()?.openNearby(id);
    }
    function choose(group) {
      if (group.members.length === 1) return open(group.id);
      closePicker();
      picker = document.createElement("dialog");
      picker.className = "gw-here-group";
      picker.setAttribute("aria-label", "Nearby explorers");
      picker.innerHTML = '<header>Nearby explorers<button aria-label="Close">×</button></header>';
      picker.querySelector("button").onclick = closePicker;
      picker.addEventListener("cancel", closePicker);
      const ids = new Set(current().map(row => row.player_id));
      for (const p of group.members) {
        if (!ids.has(p.id)) continue;
        choices.push({ id: p.id, name: p.name, party: p.party });
        const button = document.createElement("button");
        button.textContent = p.name + (p.party ? " · Your party" : "");
        button.onclick = () => open(p.id);
        picker.append(button);
      }
      if (!choices.length) return closePicker();
      document.body.append(picker);
      picker.showModal();
    }

    function preventClickThrough(event) {
      event.preventDefault();
    }
    function tap(x, y, pointerType) {
      const hit = placed.find(p => Math.abs(x - p.x) <= (p.party ? 27 : 24) &&
        y >= p.y - (p.party ? 71 : 48) - extraHeight(p) && y <= p.y + 6);
      if (!hit) return false;
      // A synthesized click following pointerup could otherwise choose the
      // person or profile action that appeared directly under the finger.
      if (pointerType === "touch")
        host.addEventListener("touchend", preventClickThrough, { passive: false, once: true });
      choose(hit);
      return true;
    }

    // Keep persistent markers outside the terrain SVG. Only positions change
    // during a typical frame. Project at most one new voxel pose per frame.
    function paintNext() {
      pending = 0;
      for (const marker of markers.values()) {
        if (marker.drawn === marker.key) continue;
        const paths = window.GridWildHereCharacter.standingSprite(marker.player, marker.yaw);
        if (sprites.size >= 32) sprites.delete(sprites.keys().next().value);
        sprites.set(marker.key, paths);
        marker.svg.innerHTML = paths;
        marker.drawn = marker.key;
        queuePaint();
        break;
      }
    }
    function queuePaint() {
      if (!pending) pending = requestAnimationFrame(paintNext);
    }
    function addMarker() {
      if (!layer) {
        layer = document.createElement("div");
        layer.id = "gwHereExplorers";
        host.after(layer);
      }
      const el = document.createElement("button");
      el.type = "button";
      el.innerHTML = '<span></span><svg viewBox="0 0 80 80" aria-hidden="true" fill="none" stroke-width="1.12" shape-rendering="crispEdges"></svg><b></b>';
      const marker = { el, label: el.firstChild, svg: el.querySelector("svg"), count: el.lastChild };
      el.onclick = () => choose(marker.group);
      layer.append(el);
      return marker;
    }
    function draw() {
      const { world, view } = scene;
      const points = [];
      let self;
      if (people.length) {
        const { project, focus, cameraDepth } = window.GridWildHereSvg.projection(world, view);
        const { innerWidth: w, innerHeight: h } = window;
        const scale = Math.min(w / view.w, h / view.h);
        const screen = ({ ix, iy }) => {
          const p = project(ix, iy, world.elevation.zAt(ix, iy) + 0.02);
          return { x: w / 2 + (p.x - view.w / 2) * scale,
            y: h / 2 + (p.y - view.h / 2) * scale, depth: p.depth };
        };
        const cell = world.player?.cell;
        if (view.walk?.point || cell) self = screen(view.walk?.point ||
          { ix: cell.ix + 0.5, iy: cell.iy + 0.5 });
        const bounds = world.groundBounds;
        for (const p of people) {
          const { ix, iy } = p.point;
          if (ix < bounds.minIx || ix > bounds.maxIx + 1 ||
              iy < bounds.minIy || iy > bounds.maxIy + 1) continue;
          const pos = screen(p.point);
          if (pos.depth <= 1.15 || pos.x < 0 || pos.x > w || pos.y < 45 || pos.y > h) continue;
          points.push({ ...p, ...pos, distance: Math.hypot(ix - focus.ix, iy - focus.iy),
            size: window.GridWildHereCharacter.zoomScale(view.zoom, cameraDepth / pos.depth) });
        }
      }
      placed = arrange(points, self, window.innerWidth);
      for (const [id, marker] of markers) {
        if (placed.some(p => p.id === id)) continue;
        marker.el.remove();
        marker.cues?.remove();
        markers.delete(id);
      }
      for (const p of placed) {
        const m = markers.get(p.id) || addMarker();
        markers.set(p.id, m);
        const yaw = Number.isFinite(p.heading)
          ? (Math.round((p.heading - view.headingDeg - 180) / 45) * 45 + 720) % 360 : 315;
        const key = p.outfit + ":" + yaw;
        if (key !== m.key) {
          Object.assign(m, { key, player: p.player, yaw });
          if (sprites.has(key)) {
            m.svg.innerHTML = sprites.get(key);
            m.drawn = key;
          } else queuePaint();
        }
        const n = p.members.length;
        if (m.group?.name !== p.name || m.group?.time !== p.time || m.group?.party !== p.party || m.group?.members.length !== n) {
          m.el.classList.toggle("is-party", p.party);
          m.el.setAttribute("aria-label", n > 1 ? n + " nearby explorers" : "View " + p.name);
          m.label.classList.toggle("is-walk", !!p.time);
          m.label.textContent = p.party ? (p.time ? p.time + " · " : "") + p.name : "";
          if (p.time) m.el.setAttribute("aria-label", p.name + ", last update " + p.time);
          m.count.textContent = n > 1 ? "+" + (n - 1) : "";
        }
        m.group = p;
        m.el.style.transform = "translate(" + Math.round(p.x) + "px," + Math.round(p.y) + "px)";
        m.el.style.setProperty("--explorer-scale", p.size.toFixed(3));
        m.cues = window.GridWildChatCues?.mount(layer, p.members, m.cues);
        if (m.cues) {
          const half = Math.min(60, m.cues.childElementCount * 20);
          const x = Math.max(half, Math.min(window.innerWidth - half, p.x));
          const y = Math.max(40, p.y - 48 * p.size - (p.party ? 22 : 0));
          m.cues.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px) translate(-50%, -100%)";
        }
      }
    }

    function refresh(event) {
      clearTimeout(expiry);
      const rows = event?.type === "pagehide" || event?.type === "offline" ? [] : current();
      const state = window.__gwState;
      const active = window.GridWildPartyLive?.getActivePartyId?.();
      const members = new Set(active && active === state?.party?.id && state.party.status !== "ended"
        ? (state.partyMembers || []).filter(m => m.party_id === active).map(m => m.player_id) : []);
      people = [];
      for (const row of rows) {
        if (row.walk_party_id && row.walk_party_id !== active) continue;
        const point = toGrid(row, scene.world.gridSizeM);
        if (!point) continue;
        const player = { archetype: row.player?.archetype, color: row.player?.color,
          icon: row.player?.icon, equipment: { hat: row.equipment?.hat } };
        people.push({ id: row.player_id, point, player, outfit: JSON.stringify(player),
          time: window.GridWildPresence?.walkTime?.(row),
          name: row.player?.display_name || "Explorer", heading: row.heading,
          party: members.has(row.player_id) || !!(active && row.active_party?.id === active &&
            row.active_party.status !== "ended") });
      }
      if (rows.length) {
        const until = Math.min(...rows.map(expiresAt));
        expiry = setTimeout(refresh, Math.max(1, until - Date.now()));
      } else sprites.clear();
      // A routine poll shouldn't dismiss the picker while someone is reading.
      if (choices.some(c => !people.some(p =>
        p.id === c.id && p.name === c.name && p.party === c.party))) closePicker();
      draw();
    }
    function frame(nextHost, nextScene) {
      const first = !scene;
      const changed = first || scene.world.gridSizeM !== nextScene.world.gridSizeM;
      host = nextHost;
      scene = nextScene;
      if (first) {
        for (const event of events) window.addEventListener(event, refresh);
        document.addEventListener("visibilitychange", refresh);
      }
      if (changed) refresh();
      else if (people.length) draw();
    }
    function stop() {
      if (!scene) return;
      host.removeEventListener("touchend", preventClickThrough);
      for (const event of events) window.removeEventListener(event, refresh);
      document.removeEventListener("visibilitychange", refresh);
      clearTimeout(expiry);
      cancelAnimationFrame(pending);
      pending = 0;
      closePicker();
      layer?.remove();
      markers.clear();
      sprites.clear();
      people = placed = [];
      layer = scene = host = null;
    }
    function reserveLabels(reserve, scale) {
      for (const p of placed) {
        const height = 48 * p.size + (p.party ? 22 : 0) + (markers.get(p.id)?.cues ? 40 : 0);
        reserve(p.x / scale, (p.y - height / 2) / scale, 32 / scale, (height / 2 + 6) / scale);
      }
    }
    return { frame, tap, stop, reserveLabels };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { arrange, eligible };
  else window.GridWildHerePresence = { create };
})();
