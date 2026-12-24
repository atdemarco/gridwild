/* global module */
// A presentation-only consumer of the quest HUD. GPS, routing and evidence
// remain owned by the quest layer even during free camera movement.
(function () {
  function bearing(from, to) {
    return Math.atan2(to.ix - from.ix, to.iy - from.iy) * 180 / Math.PI;
  }

  // Clip before draping. Never join disjoint pieces across the edge of the map.
  function drape(lines, world, clip, budget) {
    const result = [];
    let previous;
    for (const points of lines) {
      previous = null;
      for (let i = 1; i < points.length && result.length < budget; i++) {
        const segment = clip(points[i - 1], points[i], world.groundBounds, 0);
        if (!segment) {
          previous = null;
          continue;
        }
        const { a, b } = segment;
        const dx = b.ix - a.ix, dy = b.iy - a.iy;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3));
        const connected = previous && Math.hypot(previous.ix - a.ix, previous.iy - a.iy) < 1e-5;
        for (let j = connected ? 1 : 0; j <= steps && result.length < budget; j++) {
          const ix = a.ix + dx * j / steps, iy = a.iy + dy * j / steps;
          result.push({ ix, iy, z: world.elevation.zAt(ix, iy) + 0.62, move: j === 0 });
        }
        previous = b;
      }
    }
    return result;
  }

  function path(points, project) {
    let d = "";
    for (const p of points) {
      const { x, y } = project(p.ix, p.iy, p.z);
      d += (p.move ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1);
    }
    return d;
  }

  function render(project) {
    const line = path(this.line, project);
    const patch = path(this.patch, project);
    if (!line && !patch) return "";
    const dash = this.routed ? "" : ' stroke-dasharray="4 5"';
    const ink = this.routed ? "#81f3cb" : "#ffd2ae";
    return `<g fill="none" stroke-linecap="round" stroke-linejoin="round" pointer-events="none">
      ${patch ? `<path data-layer="quest-patch" d="${patch}" stroke="#ff9588" stroke-width="2.6"/>` : ""}
      ${line ? `<g data-layer="${this.routed ? "quest-route" : "quest-bearing"}"${dash}>
        <path d="${line}" stroke="#39251e" stroke-width="5.6" opacity=".8"/>
        <path d="${line}" stroke="${ink}" stroke-width="2.8"/>
      </g>` : ""}
    </g>`;
  }

  function create(toGrid, hudCards) {
    let hud, arrow, title, text, action;
    let state, overlay, previousBounds, previousTarget, dirty = true;
    const projected = new WeakMap();

    function stop() {
      if (hud) {
        hud.remove();
        document.body.classList.remove("gw-here-guiding");
      }
      hud = state = overlay = previousBounds = null;
      dirty = true;
    }

    function invalidate() {
      dirty = true;
      const target = window.GridWildQuestLayer?.getActiveQuest?.()?.__gwNormalizedTarget;
      const changed = target !== previousTarget;
      previousTarget = target;
      if (!target) stop();
      return changed;
    }

    function mount() {
      hud = document.createElement("div");
      hud.id = "gwHereNavigation";
      hud.innerHTML = `
        <button type="button" class="gw-nav-status" title="Quest Status">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <circle cx="16" cy="16" r="15" fill="#211913" stroke="#9a7950"/>
            <path d="M16 4 25 25 16 20 7 25Z" fill="currentColor"/>
          </svg>
          <span><strong></strong><span role="status"></span></span>
        </button>
        <button type="button" class="gw-nav-action" hidden></button>`;
      arrow = hud.querySelector("svg");
      title = hud.querySelector("strong");
      text = hud.querySelector('[role="status"]');
      action = hud.querySelector(".gw-nav-action");
      hud.querySelector(".gw-nav-status").onclick = () => {
        if (state?.quest) window.GridWildQuests?.openQuestStatus(state.quest.id);
      };
      action.onclick = () => {
        const latest = window.GridWildQuestLayer?.getNavigation();
        if (!latest?.inside || latest.quest !== state?.quest) return;
        if (window.GridWildQuests?.isIdentificationQuest(latest.quest))
          window.GridWildIdentify?.openIdentifyDialog(latest.quest);
        else window.GridWildDraftObservations?.startCaptureForNewObservation?.();
      };
      document.body.classList.add("gw-here-guiding");
      hudCards.prepend(hud);
    }

    function updateHud() {
      if (!hud) mount();
      const { quest, inside, distance, route } = state;
      const label = (quest._optimistic ? "Starting… " : "") + (quest.title || "Field quest");
      const detail = inside ? "Arrived" : !distance ? "Waiting for GPS" :
        (route ? "Route" : "Direct") + " · " + distance + " to target";
      if (title.textContent !== label) title.textContent = label;
      if (text.textContent !== detail) text.textContent = detail;
      hud.querySelector(".gw-nav-status").setAttribute("aria-label", label + ", " + detail + ". Open Quest Status");
      hud.classList.toggle("is-arrived", inside);
      arrow.style.display = inside || !distance ? "none" : "";
      action.hidden = !inside;
      if (inside) action.textContent = window.GridWildQuests?.isIdentificationQuest(quest) ? "Identify" : "Observe";
    }

    function frame(world, view) {
      if (dirty) {
        state = window.GridWildQuestLayer?.getNavigation?.();
        previousTarget = state?.quest?.__gwNormalizedTarget;
        if (!state || previousTarget?.mode === "anywhere") {
          stop();
          dirty = false;
          return null;
        }
        updateHud();
        dirty = false;
        previousBounds = null;
      }
      if (!state) return null;
      if (previousBounds !== world.groundBounds) {
        previousBounds = world.groundBounds;
        const clip = window.GridWildHereSvg.clipSegmentToCellBounds;
        const grid = (ll) => toGrid(ll, world.gridSizeM);
        const origin = state.origin && grid(state.origin);
        const destination = state.destination && grid(state.destination);
        function points(line) {
          if (!projected.has(line)) projected.set(line, line.map(grid));
          return projected.get(line);
        }
        const routed = !!state.route;
        const visible = origin && destination && !state.inside;
        const route = routed ? points(state.route) : [origin, destination];
        const rings = previousTarget?.mode === "patch_polygon" ? previousTarget.rings : [];
        const outlines = rings.map((ring) => [...points(ring), points(ring)[0]]);
        overlay = {
          routed, destination, render,
          bearing: visible ? bearing(origin, destination) : null,
          line: visible ? drape([route], world, clip, 192) : [],
          patch: drape(outlines, world, clip, 320)
        };
      }
      if (overlay.bearing !== null)
        arrow.style.transform = "rotate(" + (overlay.bearing - view.headingDeg).toFixed(1) + "deg)";
      return overlay;
    }
    return { frame, stop, invalidate };
  }

  const api = { create, drape, bearing };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereNavigation = api;
})();
