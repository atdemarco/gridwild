// Me → Achievement Codex. Personal progress is derived from the current
// Atlas. Only verified account rows are exposed to profile/store callers.
(function () {
  const model = window.GridWildAtlasMilestones;
  const DEFINITIONS = model?.definitions || [];
  const tracks = new Map((model?.tracks || []).map((t) => [t.key, t]));
  const fmt = new Intl.NumberFormat();
  const num = (n) => fmt.format(n);
  const dayFormat = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  });
  const date = (day) => (day ? dayFormat.format(new Date(day + "T00:00:00Z")) : "Date unavailable");
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const art = {
    medal: '<circle cx="12" cy="9" r="6.8"/><path d="m7.7 14-2 8 6.3-3 6.3 3-2-8M9 9l2 2 4-4"/>',
    close: '<path d="M6 6l12 12M6 18 18 6"/>',
    obs_total: '<path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/>',
    species_total: '<path d="M4 21 16 9M6 18C1 7 10 4 21 3c0 13-6 20-15 15Z"/>',
    genera_total:
      '<path d="M12 21V10M12 17C4 17 3 12 3 9c6 0 9 2 9 8Zm0-6c0-5 3-8 9-8 0 6-4 8-9 8Z"/>',
    grid_cells: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
    research_grade: '<path d="m12 2 8 3v7q0 6-8 10-8-4-8-10V5ZM8 12l3 3 5-6"/>',
    calendar:
      '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h1m3 0h1"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="m5 12 4 4 10-10"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>'
  };
  const icon = (key) => `<svg viewBox="0 0 24 24" aria-hidden="true">${art[key]}</svg>`;
  const userId = () => window.GridWildAPI?.getPlayerId?.();
  function getStore() {
    const player = userId();
    if (!player) return {};
    const rows = window.__gwState?.playerAchievements || [];
    return Object.fromEntries(
      rows.filter((row) => row.player_id === player).map((row) => [row.achievement_id, row])
    );
  }
  // Only an explicit verification refresh requests the existing server rollup.
  // Never send local counters or request verification on draft edits or Atlas page writes.
  async function evaluateCurrent({ source } = {}) {
    const owner = userId();
    if (
      !["verified_refresh", "recent_inat_update"].includes(source) ||
      !owner ||
      window.GridWildOnline?.isReady?.() !== true
    )
      return;
    const result = await window.GridWildAPI.upsertPlayerAchievements();
    if (owner !== userId()) return;
    window.__gwState.playerAchievements = result.achievements || [];
    window.dispatchEvent(new CustomEvent("gwAchievementsChanged"));
    return true;
  }

  function dayLink(day, contents = date(day)) {
    return day
      ? `<button type="button" data-day="${day}" title="View ${date(day)} in Activity">${contents} ${icon("arrow")}</button>`
      : `<span>${date(day)}</span>`;
  }
  function meter(value, target) {
    return `<div class="ach-meter" aria-hidden="true"><i style="width:${Math.min(100, (value / target) * 100)}%"></i></div>`;
  }
  function sidebar(s) {
    const count = Object.keys(s.earned).length;
    return `<section class="ach-life">
      <div class="ach-identity"><span class="ach-mark">${icon("medal")}</span>
        <div><small>Private · @${esc(s.login)}</small>
        <h2>${num(count)} <span>of ${num(DEFINITIONS.length)} milestones</span></h2></div>
        <button type="button" data-activity>${icon("calendar")} Activity</button>
      </div>
      ${meter(count, DEFINITIONS.length)}
      <div class="ach-pair">
        <div><b>${num(s.activeDays)}</b><small>Active days</small></div>
        <div><b>${num(s.streak)}${s.streak === 1 ? " day" : " days"}</b><small>Longest streak</small></div>
      </div>
    </section>
    <section class="ach-highlights"><h2>Field highlights</h2>
      ${
        s.first
          ? `<div>First find ${dayLink(s.first)}</div>
      <div>Latest find ${dayLink(s.last)}</div>
      <div>Busiest day ${dayLink(s.busiest)}</div>
      <small>${num(s.peak)} ${s.peak === 1 ? "observation" : "observations"} on your busiest day</small>`
          : "<p>No dated observations yet.</p>"
      }
    </section>
    <p class="ach-about">These totals use eligible iNaturalist observations saved on this device. Corrections and removals can change them. Use Get more observations in Me to add older finds.</p>`;
  }
  function card(s, key, note = "", label = "") {
    const track = tracks.get(key);
    const value = s.totals[key];
    const next = track.steps.find((d) => d.threshold > value);
    const target = (next || track.steps.at(-1)).threshold;
    const hidden = track.hidden && !!next;
    const mark = hidden ? icon("lock") : art[key] ? icon(key) : track.icon;
    const title = hidden ? "Hidden achievement" : label || track.family;
    const reached = track.steps.filter((d) => d.threshold <= value);
    const last = reached.at(-1);
    const caption = hidden ? "Still a secret" : next ? "Next at " + num(target) : "All earned";
    return `<details class="ach-track" data-track="${key}">
      <summary>
        <div class="ach-name"><span class="ach-emblem">${mark}</span><h3>${esc(title)}</h3>${icon("down")}</div>
        <div class="ach-number"><b>${hidden ? "?" : num(value)}</b><span>${caption}</span></div>
        ${meter(value, target)}
        <div class="ach-recent">${last ? icon("check") + esc(last.name) : hidden ? "Observe at a special time" : esc(next.name)}</div>
      </summary>
      <div class="ach-details">
      ${!hidden && note ? `<p>${esc(note)}</p>` : ""}
      ${[next, ...reached.reverse()]
        .filter(Boolean)
        .map((step) => {
          const done = step !== next;
          const name = hidden ? "Secret milestone" : step.name;
          return `<div class="ach-step" data-achievement-id="${step.id}">
          <span>${icon(done ? "check" : "lock")}${esc(name)}</span>
          ${done ? dayLink(s.earned[step.id]) : `<small>${num(step.threshold - value)} to go</small>`}</div>`;
        })
        .join("")}</div>
    </details>`;
  }

  function breakdown(s) {
    const groups = window.GWLenses.dominantLifeGroups;
    const rows = groups.map((group) => ({ ...group, count: s.life[group.iconic] || 0 }));
    const other = rows.find((row) => row.iconic === "Unknown");
    other.count += s.totals.obs_total - rows.reduce((n, row) => n + row.count, 0);
    const visible = rows.filter((row) => row.count).sort((a, b) => b.count - a.count);
    return `<details class="ach-track ach-breakdown">
      <summary>
      <div class="ach-name"><span class="ach-emblem">${window.GridWildLifeLegend.iconFor(visible[0].iconic)}</span><h3>Life groups</h3>${icon("down")}</div>
      <div class="ach-number"><b>${num(visible[0].count)}</b><span>${visible[0].label}</span></div>
      <div class="ach-spectrum" aria-hidden="true">${visible
        .map(
          (row) =>
            `<i style="flex:${row.count};background:${row.iconic === "Unknown" ? "#baa994" : "hsl(" + row.hue + " 56% 69%)"}"></i>`
        )
        .join("")}</div>
      <div class="ach-recent">View all groups</div>
      </summary><div class="ach-details">${visible
        .map(
          (row) =>
            `<div class="ach-step"><span>${window.GridWildLifeLegend.iconFor(row.iconic)}${row.label}</span><b>${num(row.count)}</b></div>`
        )
        .join("")}</div>
      </details>`;
  }
  function overview(s) {
    return `<div class="ach-intro"><h2>Lifetime milestones</h2><small>Open a card to revisit the days you earned them.</small></div>
    <div class="ach-cards">
      ${card(s, "obs_total", "Each eligible observation counts once, including records without an identification.")}
      ${card(s, "species_total", "Distinct species names at species rank or below. Subspecies count with their parent. Older records with no rank are excluded.")}
      ${card(s, "genera_total", "Uses the same saved genera as My Knowledge. Higher ranks are excluded.")}
      ${card(s, "grid_cells", "Each GridWild square with at least one saved observation counts once.")}
      ${card(s, "research_grade", "Observations marked research grade at the last sync.")}
      ${breakdown(s)}
    </div>`;
  }
  function calendar(s) {
    return `<div class="ach-intro"><h2>Calendar Creature</h2><small>${s.totals.all_12_months} of 12 months across all years</small></div>
      <section class="ach-months">${model.monthNames
        .map((month, i) => {
          const key = "month_" + (i + 1),
            count = s.totals[key],
            first = s.earned[key];
          return `<button type="button" data-achievement-id="${key}" ${first ? `data-day="${first}" title="First ${month} sighting · ${date(first)}"` : "disabled"}>
          <span>${month} ${first ? icon("check") : ""}</span><b>${num(count)}</b></button>`;
        })
        .join("")}</section>
      <div class="ach-caption">${s.earned.all_12_months ? "All twelve reached " + dayLink(s.earned.all_12_months) : "Choose a month to revisit your first sighting that month."}</div>
      <div class="ach-cards">
        ${card(s, "weekend_25", "Saturday and Sunday observations, using the recorded calendar date.")}
        ${card(s, "dawn_10", "Observations from 4 am until 7 am.")}
        ${card(s, "night_10", "Observations from 9 pm until 5 am.")}
        ${card(s, "secret_444", "Make an observation at 4:44 am.")}
      </div>
      <p class="ach-about">${num(s.timed)} observations have a time. Hour milestones use device time (${esc(s.zone.replaceAll("_", " "))}), like Activity.</p>`;
  }
  function groups(s) {
    return `<div class="ach-intro"><h2>Life groups</h2>
      <small>Estimates from saved names, life groups and insect orders. Some identifications lack these details.</small></div>
      <div class="ach-cards">${[...window.GridWildTaxonomy.taxonLines]
        .sort((a, b) => s.totals[b.key + "_obs"] - s.totals[a.key + "_obs"])
        .map(
          (line) =>
            card(
              s,
              line.key + "_obs",
              "Each matching observation counts once.",
              line.label + " observations"
            ) + card(s, line.key + "_genera")
        )
        .join("")}</div>`;
  }
  function verified() {
    const store = getStore();
    const rows = DEFINITIONS.filter((d) => store[d.id]);
    return `<div class="ach-intro"><h2>Verified achievements</h2>
      <small>GridWild verifies qualifying records separately for your public profile and store unlocks. Private Atlas milestones do not award currency or unlock equipment.</small></div>
      ${
        rows.length
          ? `<div class="ach-cards">${rows
              .map((def) => {
                const row = store[def.id];
                return `<section class="ach-verified"><h3>${def.icon} ${esc(def.name)}</h3>
          <div>${row.unlocked ? "Verified" : "In progress"} · ${num(row.progress)} / ${num(row.target)}</div>${meter(row.progress, row.target)}</section>`;
              })
              .join("")}</div>`
          : '<p class="ach-about">No verified achievement data available on this device.</p>'
      }
      ${userId() ? '<button type="button" class="ach-refresh" data-verify>Refresh verified achievements</button>' : ""}
      <p class="ach-about" role="status"></p>`;
  }

  let dialog;
  const tabs = {
    overview: "Milestones",
    calendar: "Calendar",
    groups: "Life groups",
    verified: "Verified"
  };
  function openCodex() {
    if (dialog) return;
    const root = document.createElement("dialog");
    root.className = "gw-activity gw-ach-backdrop";
    root.setAttribute("aria-labelledby", "gwAchTitle");
    root.innerHTML = `<div class="ac-shell">
      <header class="ac-mast">
        <div class="ac-heading"><div>${icon("medal")} Personal Atlas</div><h1 id="gwAchTitle">Achievement Codex</h1></div>
        <button type="button" id="gwAchCloseBtn" class="ac-icon" aria-label="Close Achievement Codex">${icon("close")}</button>
      </header>
      <div class="ach-layout">
        <aside class="ach-aside"></aside>
        <nav aria-label="Achievement views">${Object.entries(tabs)
          .map(([key, name]) => `<button type="button" data-tab="${key}">${name}</button>`)
          .join("")}</nav>
        <div class="ach-body"></div>
      </div>
    </div>`;
    dialog = root;
    document.body.append(root);
    root.showModal();
    const controller = new AbortController(),
      { signal } = controller;
    let current = "overview",
      stats,
      request = 0,
      loading = false,
      failed = false;
    const $ = (selector) => root.querySelector(selector);
    const content = $(".ach-body");
    function close() {
      if (dialog !== root) return;
      controller.abort();
      dialog = null;
      root.close();
      root.remove();
    }
    function render() {
      for (const button of root.querySelectorAll("[data-tab]"))
        button.setAttribute("aria-pressed", String(button.dataset.tab === current));
      const layout = $(".ach-layout");
      layout.classList.toggle("has-stats", !!stats);
      layout.dataset.view = current;
      $(".ach-aside").innerHTML = stats ? sidebar(stats) : "";
      content.scrollTop = layout.scrollTop = 0;
      if (current === "verified") content.innerHTML = verified();
      else if (stats) content.innerHTML = { overview, calendar, groups }[current](stats);
      else
        content.innerHTML = `<div class="ach-empty" role="status">${
          loading
            ? "Reading your Personal Atlas…"
            : failed
              ? 'Couldn’t read the full Atlas. <button type="button" data-retry>Try again</button>'
              : "No mapped observations saved yet. Link iNaturalist and use Sync now in Me to get started."
        }</div>`;
    }
    async function load() {
      const ticket = ++request;
      loading = true;
      failed = false;
      stats = null;
      render();
      try {
        const result = await model.read();
        if (ticket !== request || signal.aborted) return;
        if (result?.totals.obs_total && result === model.cached()) stats = result;
      } catch (error) {
        if (ticket !== request || signal.aborted) return;
        console.warn("Could not read Atlas milestones.", error);
        failed = true;
      }
      loading = false;
      refreshAchievementSummary();
      render();
    }
    root.addEventListener("cancel", (e) => {
      e.preventDefault();
      close();
    });
    root.addEventListener("close", close);
    root.addEventListener("keydown", (e) => e.stopPropagation());
    root.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn || btn.disabled) return;
      const { tab, day } = btn.dataset;
      if (btn.id === "gwAchCloseBtn") return close();
      if (tab) {
        current = tab;
        return render();
      }
      if (btn.hasAttribute("data-retry")) return load();
      if (btn.hasAttribute("data-verify")) {
        btn.disabled = true;
        try {
          if (await evaluateCurrent({ source: "verified_refresh" })) return;
        } catch (error) {
          console.warn("Could not refresh verified achievements.", error);
        }
        if (btn.isConnected) {
          btn.disabled = false;
          $("[role=status]").textContent = "Couldn’t refresh. Check your connection and try again.";
        }
        return;
      }
      if (day || btn.hasAttribute("data-activity")) {
        if (!stats || stats !== model.cached()) return load();
        close();
        window.GridWildObservationActivity.open(
          day ? { year: +day.slice(0, 4), month: +day.slice(5, 7), day } : {}
        );
      }
    });
    for (const event of ["gwAccountChanged", "gwINatDisconnected"])
      window.addEventListener(event, close, { signal });
    for (const event of ["gwRecentINatUpdated", "gwINatAuthChanged"])
      window.addEventListener(
        event,
        () => {
          if (!stats || stats !== model.cached()) load();
        },
        { signal }
      );
    for (const event of ["gwAchievementsChanged", "gwBootstrapDetailsReady"])
      window.addEventListener(
        event,
        () => {
          if (current === "verified") render();
        },
        { signal }
      );
    load();
  }

  function summary() {
    const s = model?.cached();
    if (s?.totals.obs_total)
      return (
        num(Object.keys(s.earned).length) +
        " private milestones · " +
        num(s.totals.obs_total) +
        " saved observations"
      );
    return "Lifetime field statistics, private milestones and verified achievements.";
  }
  function refreshAchievementSummary() {
    const el = document.getElementById("gwAchievementSummaryText");
    if (el) el.textContent = summary();
  }
  function renderButtonHtml() {
    return `<div class="gw-card">
       <div class="gw-card-title">Achievements</div>
       <div id="gwAchievementSummaryText" class="gw-muted" style="font-size:12px;line-height:1.35;margin-bottom:10px;">${summary()}</div>
       <button class="gw-mini-btn" id="gwAchievementCodexBtn">Achievement Codex</button>
    </div>`;
  }
  function bindButtons(root = document) {
    root.querySelector("#gwAchievementCodexBtn")?.addEventListener("click", openCodex);
  }
  for (const event of [
    "gwAccountChanged",
    "gwINatDisconnected",
    "gwRecentINatUpdated",
    "gwINatAuthChanged"
  ])
    window.addEventListener(event, refreshAchievementSummary);

  window.GridWildAchievements = {
    DEFINITIONS,
    renderButtonHtml,
    bindButtons,
    openCodex,
    evaluateCurrent,
    getStore,
    refreshAchievementSummary
  };
})();
