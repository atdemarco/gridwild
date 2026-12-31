// One area, one field clue and a short set of distinct observation targets.
/* global module */
(function () {
  const year = 365 * 86400000;
  const apart = (a, b) => Math.hypot(a.ix - b.ix, a.iy - b.iy);
  const dayEnd = start => new Date(start).setHours(23,59,59,999);

  function candidates(cells, recent, now = Date.now()) {
    const found = new Map();
    for (const cell of cells) {
      if (recent.has(cell.key) || found.has(cell.key)) continue;
      const date = Date.parse(cell.last);
      if (cell.empty || (Number.isFinite(date) && date > 0 && now - date >= year))
        found.set(cell.key, cell);
    }
    return [...found.values()];
  }

  // Keep the targets apart where possible so a single GPS fix cannot cover
  // the whole walk. Prefer a mix of first records and revisits.
  function pickSquares(pool, skipped = new Set()) {
    const result = [];
    for (const reuse of [false, true]) {
      const choices = pool.filter(c => skipped.has(c.key) === reuse);
      while (result.length < 3 && choices.length) {
        const other = result.length === 1 ? choices.filter(c => c.empty !== result[0].empty) : [];
        const candidates = other.length ? other : choices;
        let next;
        for (const spacing of [5, 2, 0]) {
          next = candidates.find(c => result.every(r => apart(c, r) >= spacing));
          if (next) break;
        }
        result.push(next);
        choices.splice(choices.indexOf(next), 1);
      }
    }
    return result;
  }

  function pickGenus(area, history, lessons, goals) {
    // Local timing requires repeat observations. A teaching example is
    // attached only to a genus actually recorded in the area.
    const rank = new Map();
    for (const {local} of lessons) {
      for (const e of local) if (!rank.has(e.genus)) rank.set(e.genus, rank.size);
    }
    const score = e => [
      e.when === area.month ? 2 : e.when === area.next ? 1 : 0,
      Number(!!goals[e.genus] && !history.seen.has(e.genus)),
      Number(!history.calendar[e.when ?? area.month].has(e.genus)),
      Number(!history.seen.has(e.genus)),
      e.months[e.when] || e.count,
      -rank.get(e.genus)
    ];
    return area.entries.filter(e => rank.has(e.genus)).sort((a, b) => {
      const x = score(a), y = score(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return a.genus.localeCompare(b.genus);
    })[0];
  }

  if (typeof window === "undefined") {
    module.exports = { candidates, pickSquares, pickGenus, dayEnd };
    return;
  }

  const esc = value => String(value ?? "").replace(/[&<>"']/g,
    ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[ch]);
  const key = () => "gw_walk_focus_v1:" + window.GridWildDraftStorage.owner();
  const account = () => [key(), window.GridWildAPI.getPlayerId()].join("/");
  const now = () => Date.now();
  const offline = () => navigator.onLine === false || window.GridWildOfflineField?.disconnected() ||
    ["offline","limited","signin"].includes(window.GridWildConnectivity?.getState()?.status);
  let active, memory = new Map();

  function current() {
    try {
      const walk = memory.get(key()) || JSON.parse(localStorage.getItem(key()) || "null");
      if (Number.isSafeInteger(walk?.start) && walk.start <= now() &&
          (!walk.end || (Number.isSafeInteger(walk.end) && walk.end >= walk.start))) {
        const safe = {start: walk.start};
        if (walk.end) safe.end = walk.end;
        else if (now() > dayEnd(walk.start)) safe.end = dayEnd(walk.start);
        if (/^[A-Z][a-z]+$/.test(walk.genus)) safe.genus = walk.genus;
        if (typeof walk.questId === "string" && [1,2,3].includes(walk.target)) {
          safe.questId = walk.questId;
          safe.target = walk.target;
        }
        return safe;
      }
    } catch { /* No saved walk on this device. */ }
    return null;
  }

  function save(walk) {
    try {
      localStorage.setItem(key(), JSON.stringify(walk));
      memory.delete(key());
    } catch {
      memory.set(key(), walk);
      window.showGridWildToast?.("This walk will only be available while the app stays open.");
    }
    refreshButtons();
    window.dispatchEvent(new CustomEvent("gwWalkFocusChanged"));
  }

  function entry() {
    const walk = current();
    const title = walk ? (walk.end ? "Your last walk" : "Review walk") : "Explore nearby";
    const name = window.GridWildGenusAccounts[walk?.genus]?.common?.toLowerCase();
    const line = walk ? (walk.end ? "Results & next walk" : name ? "Look for " + name : "Your progress")
      : "Map a blank square or revisit an old one";
    return `<button class="gw-walk-entry" type="button" data-walk-open>
      <svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <circle cx="14" cy="14" r="11"/><path d="m20 7-3.8 9.2L8 21l3.6-9.1z" fill="#97cead" stroke-linejoin="round"/>
        <path d="m11.6 11.9 4.6 4.3L20 7z" fill="#ffd884" stroke="none"/>
      </svg><span><strong>${title}</strong><small>${esc(line)}</small></span><b aria-hidden="true">›</b></button>`;
  }
  function refreshButtons() {
    document.querySelectorAll("[data-walk-open]").forEach(el => { el.outerHTML = entry(); });
  }

  function recentSquares() {
    const keys = new Set();
    const grid = window.GridWildGrid;
    function visit(loc, date) {
      if (!Number.isFinite(loc?.lat) || !Number.isFinite(loc?.lng) || loc.obscuredLocation) return;
      if (Date.parse(date) < now() - year) return;
      const {ix,iy} = grid.latLngToCell([loc.lat,loc.lng]);
      keys.add(grid.cellKey(ix,iy));
    }
    for (const obs of window.GridWildSurveyProgress.coverageRecords()) visit(obs, obs.time_observed_at || obs.observed_on);
    for (const draft of window.GridWildDraftStorage.displayRows()) {
      if (draft.photos.length && draft.editorSavedAt !== null) visit(draft.location, draft.observedAt || draft.createdAt);
    }
    for (const receipt of window.GridWildDraftStorage.uploadReceipts()) visit(receipt.location, receipt.observedAt);
    return keys;
  }

  function suggestion(rows) {
    const history = window.GridWildKnowledge.sightingHistory(window.GridWildRecentINat.getRecentObservations());
    const area = window.GridWildGenusLocal.analyze(rows, window.GridWildGenusCodex.genera, history.seen);
    const {completedLessons, goals} = window.GridWildDuoClassroom.getFieldProgress();
    const lessons = window.GridWildFieldLearning.recommendations(area, completedLessons, goals);
    const item = pickGenus(area, history, lessons, goals);
    if (!item) return null;
    const {genus, when} = item;
    const month = when == null ? "" : new Date(2000, when, 1).toLocaleString("en-US", {month:"long"});
    const count = when == null ? item.count : item.months[when];
    const context = `${count.toLocaleString()} past ${month ? month + " " : ""}record${count === 1 ? "" : "s"} here`;
    const gap = month && history.seen.size && !history.calendar[when].has(genus)
      ? ` · No ${month} sighting in your saved history` : "";
    return { genus, account: window.GridWildGenusAccounts[genus], reason: context + gap };
  }

  function clueHtml(clue) {
    if (!clue) return "";
    const {account: a, genus, reason} = clue;
    const art = window.GridWildFieldPlates.get(a.fieldMarks[0]) || "";
    return `<section class="gw-walk-clue">
      <div class="gw-walk-label">Field clue</div>
      <button type="button" data-walk-guide aria-label="Open the field guide for ${esc(genus)}">
        ${art}<span><strong>${esc(a.common)} <i>${esc(genus)}</i></strong>
        <small>${esc(reason)}</small></span><b aria-hidden="true">›</b>
      </button>
      <p><strong>${esc(a.name)} example.</strong> ${esc(a.recognition)}</p>
    </section>`;
  }

  function mapPreview(host, cells, anchor, legend) {
    const L = window.L, grid = window.GridWildGrid;
    const map = L.map(host, {
      zoomControl: false, dragging: false, scrollWheelZoom: false,
      doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false,
      zoomAnimation: false, fadeAnimation: false, maxZoom: 20
    });
    const center = cell => {
      const {sw, ne} = grid.cellBounds(cell.ix, cell.iy);
      return L.latLngBounds(sw, ne).getCenter();
    };
    const bounds = L.latLngBounds([anchor, ...cells].map(center));
    map.fitBounds(bounds, {maxZoom: 20, padding: [30, 28]});
    window.createGridWildDefaultBaseLayer?.({targetMap: map, reportStatus: false, flavor: "light"})?.addTo(map);
    const user = grid.currentUserCell();
    const nearby = user && map.getBounds().contains(center(user));
    const from = nearby ? user : anchor;
    L.circleMarker(center(from), {radius: 5, weight: 2, color: "white",
      fillColor: "#2279ab", fillOpacity: 1, interactive: false}).addTo(map);
    const describe = cell => {
      const angle = Math.atan2(cell.iy - from.iy, cell.ix - from.ix);
      const direction = ["E","NE","N","NW","W","SW","S","SE"][(Math.round(angle * 4 / Math.PI) + 8) % 8];
      const distance = Math.round(center(from).distanceTo(center(cell)));
      return distance ? `${distance} m ${direction}` : nearby ? "Your square" : "Start";
    };
    legend.innerHTML = cells.map((c, i) =>
      `<span><b class="${c.empty ? "" : "old"}">${i + 1}</b>${c.empty ? "No mapped records" :
        "Last record " + new Date(c.last).toLocaleDateString(undefined, {month: "short", year: "numeric", timeZone: "UTC"})}
        <small>${describe(c)}</small></span>`
    ).join("");
    const start = cells.findIndex(c => apart(c, from) === 0);
    const reference = nearby ? "your square" : start < 0 ? "the blue dot" : "square " + (start + 1);
    legend.nextElementSibling.textContent = `Estimates from ${reference}. Choose accessible spots on public paths.`;
    cells.forEach((cell, i) => {
      const {sw, ne} = grid.cellBounds(cell.ix, cell.iy);
      const fillColor = cell.empty ? "#136854" : "#914609";
      L.rectangle([sw,ne], {color: fillColor, weight: 2, fillOpacity: .4, interactive:false}).addTo(map);
      L.marker(center(cell), {
        keyboard: false, interactive: false,
        icon: L.divIcon({className: "gw-walk-pin", iconSize: [22,22],
          html: `<b style="background:${fillColor}">${i+1}</b>`})
      }).addTo(map);
    });
    return map;
  }

  function open({patch = null, plan = false} = {}) {
    active?.close();
    const owner = account();
    const dialog = document.createElement("dialog");
    dialog.className = "gw-walk-dialog";
    dialog.setAttribute("aria-labelledby", "gwWalkTitle");
    document.body.appendChild(dialog);
    active = dialog;
    let map, unmount, version = 0;
    const valid = () => dialog.open && active === dialog && owner === account();
    function clear() {
      version++;
      unmount?.();
      unmount = null;
      map?.remove();
      map = null;
    }
    dialog.onclose = () => {
      clear();
      if (active === dialog) active = null;
      dialog.remove();
    };
    dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
    const find = selector => dialog.querySelector(selector);
    function frame(label, title, html) {
      clear();
      dialog.innerHTML = `<article>
        <header><div><div class="gw-walk-label">${esc(label)}</div>
        <h2 id="gwWalkTitle">${esc(title)}</h2></div>
        <button type="button" class="gw-walk-close" aria-label="Close walk ideas">×</button></header>
        ${html}</article>`;
      find(".gw-walk-close").onclick = () => dialog.close();
      dialog.scrollTop = 0;
    }
    function review(walk) {
      const date = new Date(walk.start).toLocaleString(undefined, {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"});
      frame(date, walk.end ? "Walk recap" : "Walk so far", `
        <div data-walk-summary></div>
        <p class="gw-walk-foot">${walk.end ? "Based on saved records for this walk. Quest credit and uploads can update later." :
          "This recap ends at midnight if left open. Finishing leaves any quest or party running."}</p>
        <div class="gw-walk-actions">
          ${walk.end ? "" : '<button type="button" data-walk-finish>Finish walk</button>'}
          <button type="button" class="primary" data-walk-plan>${walk.end ? "Plan another walk" : "Explore this area"}</button>
        </div>`);
      unmount = window.GridWildWalkReview.mount(find("[data-walk-summary]"), {
        ...walk, until: dayEnd(walk.start), leave: () => dialog.close()
      });
      const finish = find("[data-walk-finish]");
      if (finish) finish.onclick = () => {
        const ended = {...walk, end: Math.min(now(), dayEnd(walk.start))};
        save(ended);
        review(ended);
      };
      find("[data-walk-plan]").onclick = load;
    }

    function begin(genus, quest) {
      if (!valid()) return;
      const prior = current();
      const walk = prior && !prior.end ? prior : {start: now()};
      if (genus) walk.genus = genus;
      if (quest) {
        walk.questId = quest.id;
        walk.target = quest.recipe.target.cells.length;
      }
      save(walk);
      dialog.close();
      window.GridWildSheets?.closeAll();
      window.GridWildHerePanel?.close();
      window.showGridWildToast?.("Open Quest or Here to review your walk.");
    }

    async function load() {
      frame("Walk ideas", "Explore nearby", '<p role="status">Checking local sightings and squares…</p>');
      const ticket = version;
      try {
        const [area] = await Promise.all([
          window.GridWildPatches.walkArea(patch), window.GridWildGenusLocal.ready(),
          window.GridWildRecentINat.ready(), window.GridWildDraftStorage.ready()
        ]);
        if (!valid() || ticket !== version) return;
        display(area);
      } catch (error) {
        if (!valid() || ticket !== version) return;
        console.warn("Walk area unavailable", error);
        frame("Walk ideas", "Map data unavailable", `<p>We couldn’t check local records. Try a smaller area, reconnect or download the region.</p>
          <p>You can still start a private recap and review your finds in Quest or Here.</p>
          <div class="gw-walk-actions"><button type="button" data-walk-clue>Walk without a quest</button>
          <button type="button" class="primary" data-walk-retry>Retry</button></div>`);
        find("[data-walk-retry]").onclick = load;
        find("[data-walk-clue]").onclick = () => begin();
      }
    }

    function display(area) {
      const clue = suggestion(area.genera);
      const pool = candidates(area.cells, recentSquares());
      const skipped = new Set();
      let cells = pickSquares(pool, skipped);
      const previous = current();
      frame(area.name + (area.partial ? " · nearest squares" : ""), "Explore nearby", `
        ${clueHtml(clue)}
        <section class="gw-walk-targets">
          <div class="gw-walk-heading"><h3>${cells.length ? (cells.length === 1 ? "One square to explore" : cells.length + " squares to explore") : "Try another area"}</h3>
          ${pool.length > cells.length ? '<button type="button" data-walk-swap>Swap squares</button>' : ""}</div>
          ${cells.length ? `<div data-walk-map role="img" aria-label="Suggested squares on the map"></div>
            <div data-walk-legend aria-live="polite"></div>
            <p class="gw-walk-foot"></p>
            <p>Photograph life in each square today (GPS ≤20 m). Upload to iNaturalist and claim in Quest.${patch ? "" : " Practice · 0 Wildpoints."}</p>` :
            "<p>No available squares here with missing records or a last sighting over a year ago. Move the map or select a different area.</p>"}
        </section>
        <p class="gw-walk-foot">${previous && !previous.end ? "Continue your private walk." : "Review today’s walk in Quest or Here."} The private recap saves no route.</p>
        <p role="status" data-walk-status></p>
        <div class="gw-walk-actions">
          <button type="button" data-walk-clue>${clue ? "Follow clue only" : "Walk without a quest"}</button>
          ${cells.length ? '<button type="button" class="primary" data-walk-start>Start quest</button>' : ""}
        </div>`);
      if (clue) find("[data-walk-guide]").onclick = () => {
        dialog.close();
        window.GridWildGenusCodex.open(clue.genus, {rows: area.genera});
      };
      const follow = find("[data-walk-clue]");
      follow.onclick = () => begin(clue?.genus);
      if (!cells.length) return;

      function draw() {
        map?.remove();
        map = mapPreview(find("[data-walk-map]"), cells, area.anchor, find("[data-walk-legend]"));
      }
      draw();
      const swap = find("[data-walk-swap]");
      if (swap) swap.onclick = () => {
        cells.forEach(c => skipped.add(c.key));
        if (skipped.size === pool.length) {
          skipped.clear();
          cells.forEach(c => skipped.add(c.key));
        }
        cells = pickSquares(pool, skipped);
        draw();
      };

      const start = find("[data-walk-start]");
      const status = find("[data-walk-status]");
      const switching = !!window.__gwState?.activeQuestId;
      if (switching) start.textContent = "Switch quest";
      function checkConnection() {
        start.disabled = !!offline();
        status.textContent = start.disabled ? "Reconnect to start a quest. Your private walk recap works offline." :
          switching ? "This will replace the quest shown on your map." : "";
      }
      checkConnection();
      window.addEventListener("gwConnectionChanged", checkConnection);
      unmount = () => window.removeEventListener("gwConnectionChanged", checkConnection);
      start.onclick = async () => {
        if (offline()) {
          status.textContent = "Reconnect to start this quest.";
          return;
        }
        const recent = recentSquares();
        if (window.__gwMetadataGeneration !== area.generation || cells.some(c => recent.has(c.key))) {
          status.textContent = "These squares changed. Recheck the map before starting.";
          start.textContent = "Recheck area";
          start.onclick = load;
          return;
        }
        if (window.__gwState?.activeQuestId && !switching) return load();
        unmount();
        const buttons = dialog.querySelectorAll("button");
        buttons.forEach(btn => { btn.disabled = true; });
        status.textContent = "Starting quest…";
        try {
          const quest = await window.GridWildPatches.startWalkQuest(patch, cells);
          if (!valid()) return;
          if (quest) begin(clue?.genus, quest);
          else status.textContent = "Couldn’t start the quest. Try again or walk without a quest.";
        } catch (error) {
          console.warn("Walk quest unavailable", error);
          status.textContent = "Couldn’t start the quest. Try again or walk without a quest.";
        } finally {
          buttons.forEach(btn => { btn.disabled = false; });
          if (valid()) window.addEventListener("gwConnectionChanged", checkConnection);
        }
      };
    }
    const walk = current();
    if (walk && !plan) review(walk);
    else load();
    dialog.showModal();
  }

  document.addEventListener("click", event => {
    if (event.target.closest?.("[data-walk-open]")) open();
  }, true);
  window.addEventListener("gwAccountChanged", () => {
    active?.close();
    refreshButtons();
  });
  window.addEventListener("storage", event => {
    if (event.key === "gwAccount" || event.key === "gwPlayerId" || event.key === key()) {
      active?.close();
      refreshButtons();
    }
  });
  window.GridWildWalkGoals = { open, entry, current };
})();
