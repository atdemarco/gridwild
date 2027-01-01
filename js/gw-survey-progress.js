// Personal survey coverage is local. No counts or locations go to survey owners.
(function () {
  const layer = () => window.GridWildSurveyLayer;
  const user = () => window.GridWildINatAuth?.getUser?.();
  const identity = () =>
    JSON.stringify([
      window.GridWildAPI?.getPlayerId?.(),
      window.GridWildAPI?.getSessionToken?.(),
      user()?.id,
      user()?.login || window.GridWildRecentINat?.getCache?.()?.username
    ]);
  const visible = (id) => layer()?.isVisible(id) && layer().isSurveyViewEnabled();
  const cache = new Map(),
    checked = new Map(),
    notices = new Map();
  let owner,
    active = "",
    worker,
    idle,
    checking,
    serial = 0;
  const requests = new Map();
  const number = (n) => n.toLocaleString();
  function percent({ sampled, total }) {
    const pct = (100 * sampled) / total;
    if (sampled && pct < 1) return "<1%";
    if (sampled < total && pct > 99) return ">99%";
    return Math.round(pct) + "%";
  }
  function summary(r) {
    return `${percent(r)} · ${number(r.sampled)} of ${number(r.total)} squares`;
  }

  function reset() {
    clearTimeout(idle);
    worker?.terminate();
    worker = null;
    cache.clear();
    requests.clear();
  }

  function coverageRecords() {
    const records = window.GridWildQuestObservations.getObservations({ coverage: true });
    return owner === identity() ? [...records, ...checked.values()] : records;
  }

  // Only pass the current validated player/iNat pair and revision. The worker
  // can read older squares locally, without a token or a copy of the archive.
  function workerInput(records = coverageRecords()) {
    const saved = window.GridWildRecentINat?.getCache?.();
    if (saved?.migration) return { records, partial: true };
    if (!(saved?.atlas_count > (saved.observations?.length || 0))) return { records };
    if (!saved.player_id || !saved.inat_id || !saved.username) return { records, partial: true };
    return {
      records,
      atlas: {
        player: saved.player_id,
        inat: saved.inat_id,
        count: saved.atlas_count,
        revision: saved.atlas_revision
      }
    };
  }

  function calculate(c, detail) {
    const id = String(c.id);
    const old = cache.get(id);
    const key = JSON.stringify([c.updated_at, c.targetTaxon, c.timeRange, c.startDate, c.endDate]);
    if (old && old.geometry === c.geometries && key === old.key && (!detail || old.detail))
      return old;
    const entry = { geometry: c.geometries, key, detail };
    cache.set(id, entry);
    try {
      clearTimeout(idle);
      if (!worker) {
        const task = (worker = new Worker("js/gw-survey-coverage.js"));
        task.onmessage = ({ data }) => {
          if (task !== worker || owner !== identity()) return;
          const pending = requests.get(data.id);
          requests.delete(data.id);
          // Keep the small coverage results, release the archive between visits.
          if (!requests.size) idle = setTimeout(() => {
            if (worker !== task || requests.size) return;
            task.terminate();
            worker = null;
          }, 30000);
          if (!pending || pending.entry !== cache.get(pending.id)) return;
          Object.assign(pending.entry, { result: data.result, error: data.error });
          refresh();
          if (pending.id === active) layer().render();
        };
        task.onerror = () => {
          if (task !== worker) return;
          for (const pending of requests.values())
            pending.entry.error = "Coverage is unavailable. Reopen GridWild to retry.";
          requests.clear();
          task.terminate();
          worker = null;
          refresh();
        };
        task.postMessage({ ...workerInput(), photos: window.GridWildOfflineField?.photos() });
      }
      requests.set(++serial, { id, entry });
      worker.postMessage({
        id: serial,
        detail,
        survey: {
          name: c.name,
          geometries: c.geometries,
          targetTaxon: c.targetTaxon,
          timeRange: c.timeRange,
          startDate: c.startDate,
          endDate: c.endDate
        }
      });
    } catch {
      entry.error = "Coverage is unavailable in this browser.";
    }
    return entry;
  }

  function refresh() {
    const next = identity();
    if (owner !== next) {
      const redraw = !!active;
      owner = next;
      active = "";
      checking?.controller.abort();
      checking = null;
      notices.clear();
      checked.clear();
      reset();
      if (redraw) layer()?.render();
    }
    const nodes = document.querySelectorAll("[data-survey-summary],[data-survey-progress]");
    if (!nodes.length && !active) return;
    const surveys = new Map(
      (window.GridWildSurveyDesigner?.loadSurveys?.() || []).map((c) => [String(c.id), c])
    );
    if (active && (!visible(active) || !surveys.has(active))) {
      active = "";
      layer().render();
    }
    if (active) calculate(surveys.get(active), true);
    const local = user()?.id || window.GridWildRecentINat?.getCache?.()?.username ||
      window.GridWildOfflineField?.hasPlayer();
    for (const el of nodes) {
      const detail = el.hasAttribute("data-survey-progress");
      const id = el.dataset.surveyProgress || el.dataset.surveySummary;
      const c = surveys.get(id);
      if (!c || !local) {
        el.textContent = !c ? "" : detail ? "Link iNaturalist in Me to track your coverage." : "";
        continue;
      }
      const entry = calculate(c, detail);
      const r = entry.result;
      if (!r)
        el.textContent = entry.error
          ? detail
            ? entry.error
            : "Coverage unavailable"
          : "Checking saved history…";
      else if (!detail) el.textContent = "My coverage · " + summary(r) +
        (r.partial ? " · Partial history" : "") +
        (r.drafts ? " · " + r.drafts + " possible " + (r.drafts === 1 ? "match" : "matches") : "");
      else display(el, c, r);
    }
  }

  function drawMap(canvas, r) {
    const { pixels, w, h } = r.raster;
    const ctx = canvas.getContext("2d");
    const step = Math.min((canvas.width - 16) / w, (canvas.height - 16) / h, 68);
    const left = (canvas.width - step * w) / 2,
      top = (canvas.height - step * h) / 2;
    const gap = step >= 10 ? 2 : 0;
    canvas.setAttribute("aria-label", "North-up survey coverage. " + summary(r));
    for (let i = 0; i < pixels.length; i++) {
      if (!pixels[i]) continue;
      ctx.fillStyle = pixels[i] === 2 ? "#76e7bf" : pixels[i] === 3 ? "#f5bf52" : "#81735e";
      const x = left + (i % w) * step,
        y = top + Math.floor(i / w) * step;
      ctx.fillRect(
        Math.floor(x),
        Math.floor(y),
        Math.floor(x + step) - Math.floor(x) - gap,
        Math.floor(y + step) - Math.floor(y) - gap
      );
    }
  }

  function featureDetails(container, g, groups) {
    for (const [kind, title] of [
      ["assets", "Stations"],
      ["paths", "Paths"],
      ["denseZones", "Dense zones"]
    ]) {
      const items = groups[kind];
      if (!items.length) continue;
      const section = document.createElement("details");
      const head = document.createElement("summary");
      head.textContent =
        kind === "assets"
          ? `Stations · ${items.filter((v) => v.sampled).length} of ${items.length} sampled`
          : title + " · " + items.length;
      section.append(head);
      section.addEventListener("toggle", () => {
        if (!section.open || section.children.length > 1) return;
        items.forEach((v, i) => {
          const row = document.createElement("div");
          const label = document.createElement("span");
          label.textContent =
            g.labels?.[kind]?.[i] || g[kind][i].name || title.slice(0, -1) + " " + (i + 1);
          const value = document.createElement("strong");
          value.textContent = !v.total
            ? "No eligible squares"
            : kind === "assets"
              ? v.sampled
                ? "Sampled"
                : "Unsampled"
              : summary(v);
          row.append(label, value);
          section.append(row);
        });
      });
      container.append(section);
    }
  }

  function display(el, c, r) {
    const id = String(c.id);
    if (el.coverage !== r || !el.querySelector("canvas")) {
      el.coverage = r;
      el.innerHTML = `<div class="gw-coverage-heading"><strong>My coverage</strong><b></b></div>
        <progress max="${r.total}" value="${r.sampled}" aria-label="My sampled squares"></progress>
        <div>${number(r.sampled)} of ${number(r.total)} squares · ${number(r.observations)} matching ${r.observations === 1 ? "observation" : "observations"}</div>
        ${r.partial ? `<p>Partial history. Older Atlas records are unavailable. <button type="button" class="gw-mini-btn" data-retry-atlas>Retry</button></p>` : ""}
        ${r.archived ? `<div>Includes ${number(r.archived)} older Atlas ${r.archived === 1 ? "observation" : "observations"}.</div>` : ""}
        <canvas width="640" height="320" role="img"></canvas>
        <div class="gw-coverage-legend"><span>Sampled</span><span>Unsampled</span><span>↑ North</span></div>
        ${r.drafts ? `<p style="color:#f5bf52">Possible matches · ${number(r.drafts)} saved ${r.drafts === 1 ? "draft" : "drafts"} · ${number(r.possible)} new ${r.possible === 1 ? "square" : "squares"}${r.possible ? " in gold" : ""}. Coverage changes only after iNaturalist verification.</p>` : ""}
        <div class="gw-coverage-groups"></div>
        <p>Based on iNaturalist photo observations saved on this device with GPS accuracy of 20 m or better. Sightings before you joined count. Excluded areas don’t.</p>
        ${r.missing ? `<p>${number(r.missing)} saved ${r.missing === 1 ? "record needs" : "records need"} photo or taxon details. Check history to verify.</p>` : ""}
        <div class="gw-coverage-controls">
          <button type="button" class="gw-quest-btn secondary" data-check-history>Check iNaturalist history</button>
          <button type="button" class="gw-quest-btn secondary" data-highlight></button>
        </div>
        <p data-hint></p><p role="status"></p>`;
      el.querySelector("b").textContent = percent(r);
      drawMap(el.querySelector("canvas"), r);
      featureDetails(el.querySelector(".gw-coverage-groups"), c.geometries, r.groups);
      el.querySelector("[data-highlight]").onclick = () => {
        if (owner !== identity() || !visible(id)) return refresh();
        active = active === id ? "" : id;
        refresh();
        layer().render();
      };
      el.querySelector("[data-check-history]").onclick = () => checkHistory(el, c, r);
      if (r.partial) el.querySelector("[data-retry-atlas]").onclick = invalidate;
    }
    const button = el.querySelector("[data-highlight]");
    button.disabled = !visible(id);
    button.textContent = active === id ? "Hide my squares" : "Show my squares on HUD";
    button.setAttribute("aria-pressed", String(active === id));
    const check = el.querySelector("[data-check-history]");
    check.disabled =
      !user()?.id || navigator.onLine === false || window.GridWildOfflineField?.readOnly() ||
      (!!checking && checking.id !== id);
    check.textContent = checking?.id === id ? "Cancel check" : "Check iNaturalist history";
    el.querySelector("[data-hint]").textContent = [
      !visible(id)
        ? "Join and show this survey on the map to highlight your squares."
        : active && active !== id
          ? "Showing these squares will replace the current highlights."
          : "",
      navigator.onLine === false || window.GridWildOfflineField?.readOnly()
        ? "Reconnect to check history."
        : !user()?.id
          ? "Link iNaturalist in Me to check history."
          : ""
    ]
      .filter(Boolean)
      .join(" ");
    el.querySelector("[role=status]").textContent = notices.get(id) || "";
  }

  async function checkHistory(el, c, r) {
    const id = String(c.id);
    if (checking) {
      if (checking.id === id) {
        checking.controller.abort();
        checking = null;
        notices.set(id, "Check cancelled.");
        refresh();
      }
      return;
    }
    if (owner !== identity() || !user()?.id) return refresh();
    const controller = new AbortController();
    checking = { id, controller };
    const current = () =>
      checking?.controller === controller && owner === identity() && el.isConnected;
    notices.set(id, "Checking this area on iNaturalist…");
    refresh();
    try {
      const bounds = window.GridWildGrid.boundsToLatLngBounds(r.bounds);
      const result = await window.GridWildRecentINat.downloadObservationsInBounds(bounds, {
        survey: {
          user: user(),
          rules: window.GridWildSurveyRules.snapshot(c),
          signal: controller.signal,
          current,
          progress: (n, total) => {
            if (!current()) return;
            notices.set(id, `Checked ${number(n)}${total ? " of " + number(total) : ""} records…`);
            refresh();
          }
        }
      });
      if (!current()) return;
      for (const [key, value] of result.checked) checked.set(key, value);
      notices.set(
        id,
        `Checked ${number(result.fetched)} records in the surrounding area.${result.partial ? " Some history remains unchecked." : ""}`
      );
      reset();
      if (active) layer().render();
    } catch (error) {
      if (current()) notices.set(id, "History check failed. " + error.message);
    } finally {
      if (checking?.controller === controller) {
        checking = null;
        if (!el.isConnected) notices.delete(id);
        refresh();
      }
    }
  }

  function highlights() {
    return active && owner === identity() && visible(active)
      ? cache.get(active)?.result?.hits || []
      : [];
  }

  // Only draw tiles currently in view. The canvas has no click targets.
  function draw2d(id, group, pane) {
    if (active !== String(id)) return;
    const cells = highlights();
    if (!cells.length) return;
    const tiles = window.L.gridLayer({
      pane,
      className: "gw-survey-sampled",
      noWrap: true,
      updateWhenIdle: true
    });
    const { sw, ne } = window.GridWildGrid.cellBounds(0, 0);
    tiles.createTile = (coords) => {
      const canvas = document.createElement("canvas");
      const size = tiles.getTileSize().x;
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      const origin = window.map.project(sw, coords.z);
      const step = window.map.project(ne, coords.z).x - origin.x;
      ctx.fillStyle = "rgba(35,231,172,.44)";
      ctx.strokeStyle = "#105a4b";
      for (const [x, y] of cells) {
        const left = origin.x + x * step - coords.x * size,
          top = origin.y - (y + 1) * step - coords.y * size;
        if (left > size || top > size || left + step < 0 || top + step < 0) continue;
        ctx.fillRect(left, top, Math.max(1, step), Math.max(1, step));
        if (step >= 5) ctx.strokeRect(left + 0.5, top + 0.5, step - 1, step - 1);
      }
      return canvas;
    };
    group.addLayer(tiles);
  }

  function inView(bounds) {
    const { minIx, maxIx, minIy, maxIy } = bounds;
    const cells = highlights().filter(
      ([x, y]) => x >= minIx && x <= maxIx && y >= minIy && y <= maxIy
    );
    if (cells.length <= 192) return cells;
    const distance = ([x, y]) => (2 * x - minIx - maxIx) ** 2 + (2 * y - minIy - maxIy) ** 2;
    return cells.sort((a, b) => distance(a) - distance(b)).slice(0, 192);
  }
  for (const event of [
    "gwSurveyStateChanged",
    "gwSurveyDataReady",
    "gridwild:surveyviewchange",
    "gwBootstrapReady",
    "gwINatAuthChanged",
    "gwAccountChanged",
    "gwINatDisconnected",
    "online",
    "offline"
  ])
    window.addEventListener(event, refresh);
  function invalidate() {
    reset();
    refresh();
    if (active) layer().render();
  }
  window.addEventListener("gwRecentINatUpdated", () => {
    // An earlier area check must not override a later correction or removal.
    checked.clear();
    invalidate();
  });
  window.addEventListener("gwQuestObservationsUpdated", invalidate);
  window.GridWildSurveyProgress = { refresh, draw2d, inView, invalidate, coverageRecords, workerInput };
})();
