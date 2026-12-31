// A private view over the Field Guide and the current explorer's local sightings.
// No additional player record or observation upload is needed.
(function () {
  const groups = {
    plant: "Plants",
    bird: "Birds",
    insect: "Insects",
    spider: "Spiders",
    fungus: "Fungi",
    mammal: "Mammals",
    herp: "Reptiles & amphibians"
  };
  const months =
    "January February March April May June July August September October November December".split(
      " "
    );
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
  const ranks = new Set([
    "genus",
    "subgenus",
    "section",
    "subsection",
    "series",
    "complex",
    "species",
    "hybrid",
    "subspecies",
    "variety",
    "form",
    "infrahybrid"
  ]);
  const pageSize = 24;

  function sightingHistory(observations) {
    const seen = new Map();
    const calendar = months.map(() => new Set());
    for (const obs of observations) {
      const name = obs?.genus_name;
      if (!name || name === "Unknown" || !/^[A-Z][A-Za-z-]+$/.test(name)) continue;
      if (obs.taxon_rank && !ranks.has(obs.taxon_rank)) continue;
      // The older cache derived genus from the first word of any taxon.
      if (
        !obs.taxon_rank &&
        obs.scientific_name === name &&
        !window.GridWildGenusLocal.knownGenus(name)
      )
        continue;
      const date = /^(\d{4}-(0[1-9]|1[0-2])-\d{2})/.exec(
        obs.observed_on || obs.time_observed_at || ""
      );
      if (date) calendar[Number(date[2]) - 1].add(name);
      if (!seen.has(name) || (date && date[1] > seen.get(name))) seen.set(name, date?.[1] || "");
    }
    return { seen, calendar };
  }

  function summarize(observations, progress) {
    const accounts = window.GridWildGenusAccounts;
    const lessons = window.GridWildFieldCourses.track.lessons;
    const { seen, calendar } = sightingHistory(observations);
    const cards = Object.entries(accounts).map(([genus, account]) => ({
      genus,
      account,
      group: window.GridWildFieldMarks.get(account.fieldMarks[0])?.lane,
      seen: seen.has(genus),
      goal: !!progress.goals[genus],
      studied: 0,
      mastered: 0,
      total: 0
    }));
    const index = new Map(cards.map((card) => [card.genus, card]));
    const byGroup = new Map();
    for (const card of cards) {
      if (!byGroup.has(card.group))
        byGroup.set(card.group, { total: 0, seen: 0, studied: 0, lessons: 0, mastered: 0 });
      const group = byGroup.get(card.group);
      group.total++;
      if (card.seen) group.seen++;
    }
    let mastered = 0;
    for (const lesson of lessons) {
      const status = window.GridWildFieldCourses.status(lesson, progress.completedLessons);
      if (status === "Mastered") mastered++;
      const lanes = new Set();
      for (const genus of lesson.pair.genera) {
        const card = index.get(genus);
        const group = byGroup.get(card.group);
        if (!lanes.has(card.group)) {
          lanes.add(card.group);
          group.lessons++;
          if (status === "Mastered") group.mastered++;
        }
        card.total++;
        if (status !== "New") {
          card.studied++;
          if (card.studied === 1) group.studied++;
        }
        if (status === "Mastered") card.mastered++;
      }
    }
    const other = [...seen.keys()].filter((g) => !index.has(g)).sort();
    const priority = (c) => (c.goal && !c.seen ? 3 : c.studied ? 2 : c.seen ? 1 : 0);
    cards.sort((a, b) => priority(b) - priority(a) || a.genus.localeCompare(b.genus));
    return {
      cards,
      index,
      byGroup,
      other,
      seen,
      calendar,
      mastered,
      studied: cards.filter((c) => c.studied).length,
      lessonCount: lessons.length
    };
  }

  function matches(card, group, status, search) {
    if (group && card.group !== group) return false;
    if (
      (status === "seen" && !card.seen) ||
      (status === "unseen" && card.seen) ||
      (status === "studied" && !card.studied) ||
      (status === "both" && !(card.studied && card.seen)) ||
      (status === "mastered" && !card.mastered) ||
      (status === "goals" && !card.goal) ||
      (status === "review" && card.studied <= card.mastered)
    )
      return false;
    return [card.genus, card.account.common, card.account.name, card.account.species]
      .join(" ")
      .toLowerCase()
      .includes(search);
  }

  function groupTable(data) {
    return `<details class="kn-groups"><summary>Progress by group</summary>
      <table><thead><tr><th>Group</th><th>Seen</th><th>Studied</th><th>Mastered</th></tr></thead>
      <tbody>${Object.entries(groups)
        .map(([id, label]) => {
          const row = data.byGroup.get(id);
          return row
            ? `<tr><th><button type="button" data-group="${id}">${label}</button></th>
          <td>${row.seen}/${row.total}</td><td>${row.studied}/${row.total}</td><td>${row.mastered}/${row.lessons}</td></tr>`
            : "";
        })
        .join("")}</tbody></table>
      <p>Seen and studied count illustrated genera. Mastered counts lessons within each group. A cross-group lesson appears in both rows and counts once overall.</p>
    </details>`;
  }

  function genusTile(card) {
    const { genus, account, studied, mastered, total } = card;
    const art = account.fieldMarks
      .slice(0, 2)
      .map((id) => window.GridWildFieldPlates.get(id))
      .join("");
    return `<button class="kn-tile" type="button" data-genus-name="${genus}">
      <span class="kn-art" aria-hidden="true">${art}</span>
      <span class="kn-caption">
        <em>${genus}</em><strong>${esc(account.common)}</strong>
        <span class="kn-labels">${card.seen ? "<b>✓ Seen</b>" : card.goal ? "<b>Field goal</b>" : "No sighting"}${studied ? " · Studied" : ""}</span>
        ${
          total
            ? `<span class="kn-track" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<i class="${i < mastered ? "perfect" : i < studied ? "done" : ""}"></i>`).join("")}</span>
        <span>${mastered} of ${total} mastered</span>`
            : '<span class="kn-none">Guide only</span>'
        }
      </span>
    </button>`;
  }

  function genusRow(name, note, local = false) {
    return `<button class="kn-row" type="button" data-genus-name="${esc(name)}" ${local ? "data-local" : ""}>
      <span><em>${esc(name)}</em><small>${esc(note)}</small></span><span aria-hidden="true">›</span></button>`;
  }

  function chart(data, selected) {
    const countLabel = (n) => n + (n === 1 ? " genus" : " genera");
    const max = Math.max(1, ...data.calendar.map((c) => c.size));
    return `<section class="kn-section"><h3>When you’ve explored</h3>
      <p>Distinct genera seen each month, across all years and locations. Choose a month to see what’s missing locally.</p>
      <div class="kn-chart">${data.calendar
        .map(
          (
            set,
            i
          ) => `<button type="button" data-month="${i}" aria-pressed="${selected === i}" aria-label="${months[i]} · ${countLabel(set.size)}">
        <span style="height:${Math.max(2, Math.round((60 * set.size) / max))}px"></span>${months[i][0]}</button>`
        )
        .join("")}</div>
      <strong>${months[selected]} · ${countLabel(data.calendar[selected].size)} in your saved sightings</strong></section>`;
  }

  function gapList(data, area, month, limit) {
    if (!area) return '<p role="status">Reading the map…</p>';
    if (area.error) return "<p>Map records unavailable. Try again when the area has loaded.</p>";
    const current = data.calendar[month];
    const season = area.entries
      .filter((e) => e.months[month] >= 2 && !current.has(e.genus))
      .sort(
        (a, b) =>
          Number(data.seen.has(a.genus)) - Number(data.seen.has(b.genus)) ||
          b.months[month] - a.months[month]
      );
    const featured = new Set(season.map((e) => e.genus));
    const missing = area.entries.filter((e) => !data.seen.has(e.genus) && !featured.has(e.genus));
    const picks = season.concat(missing);
    return `<p>${esc(area.label)} · Current map filters${area.preview ? " · " + esc(area.preview) : ""}</p>
      ${area.partial ? "<p>Some local names are unavailable offline.</p>" : ""}
      ${
        picks
          .slice(0, limit)
          .map((e, i) => {
            const seasonal = featured.has(e.genus);
            const heading =
              i === 0 && seasonal
                ? `<h4>Look for in ${months[month]}</h4>`
                : i === season.length
                  ? "<h4>Other local genera missing from your history</h4>"
                  : "";
            const note = seasonal
              ? `${e.months[month].toLocaleString()} past ${months[month]} records · ${data.seen.has(e.genus) ? "Seen before" : "No saved sighting"}`
              : `${e.count.toLocaleString()} mapped ${e.count === 1 ? "record" : "records"}`;
            return heading + genusRow(e.genus, note, true);
          })
          .join("") ||
        (area.entries.length
          ? "<p>No gaps found among the available records.</p>"
          : "<p>No genus matches in this view. Try a larger selection or different filters.</p>")
      }
      ${more(picks.length, limit)}`;
  }

  function more(count, limit) {
    return count > limit
      ? `<button type="button" data-more>Show more · ${count - limit} left</button>`
      : "";
  }

  let active;
  function open() {
    if (active) return;
    const origin = document.activeElement;
    const root = document.createElement("div");
    active = root;
    root.className = "gw-knowledge";
    root.innerHTML = `<section class="kn-window" role="dialog" aria-modal="true" aria-labelledby="kn-title">
      <header><div><small>Private field journal</small><h2 id="kn-title">My Knowledge</h2></div>
        <button type="button" data-close aria-label="Close My Knowledge">×</button></header>
      <div class="kn-scroll">
        <div class="kn-counts"></div>
        <p class="kn-source">Sightings come from iNaturalist history saved on this device and may be incomplete. Finishing a lesson counts both genera as studied.</p>
        <div class="kn-tabs"></div>
        <div class="kn-panel"></div>
      </div>
    </section>`;
    document.body.appendChild(root);
    const $ = (selector) => root.querySelector(selector);
    const panel = $(".kn-panel");
    const scroll = $(".kn-scroll");
    let page = "guide",
      group = "",
      status = "",
      search = "",
      month = new Date().getMonth(),
      limit = pageSize;
    let data,
      area,
      request = 0,
      areaView;
    const events = new AbortController();
    const options = { signal: events.signal };
    function close() {
      events.abort();
      request++;
      root.remove();
      if (active === root) active = null;
      origin?.focus?.({ preventScroll: true });
    }
    function results() {
      const target = $(".kn-results");
      if (!target) return;
      const query = search.trim().toLowerCase();
      if (page === "other") {
        const names = data.other.filter((g) => g.toLowerCase().includes(query));
        target.innerHTML =
          names
            .slice(0, limit)
            .map((g) =>
              genusRow(g, data.seen.get(g) ? "Last seen · " + data.seen.get(g) : "Saved sighting")
            )
            .join("") + more(names.length, limit) ||
          "<p>No other genera match your saved sightings.</p>";
      } else {
        const list = data.cards.filter((c) => matches(c, group, status, query));
        target.innerHTML = `<div class="kn-result-note">${list.length} of ${data.cards.length} illustrated genera</div>
          <div class="kn-grid">${list.slice(0, limit).map(genusTile).join("")}</div>${more(list.length, limit)}
          ${list.length ? "" : "<p>No genera match. Try a different filter or search.</p>"}`;
      }
    }
    function display() {
      if (!root.isConnected) return;
      const top = scroll.scrollTop;
      const expanded = $(".kn-groups")?.open;
      const focused = root.contains(document.activeElement) ? document.activeElement : null;
      const searchFocused = focused?.hasAttribute("data-search");
      const position = searchFocused ? focused.selectionStart : 0;
      $(".kn-counts").innerHTML = `<div><strong>${data.seen.size}</strong>Genera seen</div>
        <div><strong>${data.studied}</strong>Genera studied</div>
        <div><strong>${data.mastered}<small>/${data.lessonCount}</small></strong>Lessons mastered</div>`;
      $(".kn-tabs").innerHTML = [
        ["guide", "Guide"],
        ["other", "Other seen · " + data.other.length],
        ["gaps", "Gaps"]
      ]
        .map(
          ([id, label]) =>
            `<button type="button" data-page="${id}" aria-pressed="${id === page}">${label}</button>`
        )
        .join("");
      if (page === "gaps") {
        panel.innerHTML =
          chart(data, month) +
          `<section class="kn-section"><h3>Local opportunities <button type="button" data-reload>Refresh</button></h3>
          ${gapList(data, area, month, limit)}</section>`;
      } else {
        panel.innerHTML =
          (page === "guide"
            ? groupTable(data)
            : "<p>Genera in your saved sightings outside the illustrated guide.</p>") +
          `<input type="search" aria-label="Search genera" placeholder="${page === "guide" ? "Search genus or common name" : "Search scientific names"}" value="${esc(search)}" data-search>
          ${
            page === "guide"
              ? `<div class="kn-filters">
            <select aria-label="Organism group" data-filter="group"><option value="">All groups</option>${Object.entries(
              groups
            )
              .map(([id, label]) => `<option value="${id}">${label}</option>`)
              .join("")}</select>
            <select aria-label="Collection status" data-filter="status"><option value="">All progress</option>
            <option value="seen">Seen</option><option value="unseen">No sighting</option><option value="studied">Studied</option>
            <option value="both">Seen &amp; studied</option><option value="review">To review</option>
            <option value="mastered">Lesson mastered</option><option value="goals">Field goals</option></select>
          </div>`
              : ""
          }<div class="kn-results"></div>`;
        if (page === "guide") {
          $('[data-filter="group"]').value = group;
          $('[data-filter="status"]').value = status;
          $(".kn-groups").open = !!expanded;
        }
        results();
        if (searchFocused) {
          $("[data-search]").focus({ preventScroll: true });
          $("[data-search]").setSelectionRange(position, position);
        }
      }
      scroll.scrollTop = top;
    }
    function update() {
      if (!root.isConnected) return;
      data = summarize(
        window.GridWildRecentINat.getRecentObservations(),
        window.GridWildDuoClassroom.getFieldProgress()
      );
      display();
    }
    async function readArea() {
      const token = ++request;
      area = areaView = null;
      display();
      try {
        const [view] = await Promise.all([
          window.GridWildHerePanel.readGuideArea(),
          window.GridWildGenusLocal.ready()
        ]);
        if (token !== request) return;
        areaView = view;
        area = {
          ...window.GridWildGenusLocal.analyze(
            view.rows,
            window.GridWildGenusCodex.genera,
            data.seen
          ),
          ...view
        };
      } catch {
        if (token !== request) return;
        area = { error: true };
      }
      display();
    }

    root.addEventListener("click", (evt) => {
      const btn = evt.target.closest("button");
      if (evt.target === root || btn?.hasAttribute("data-close")) return close();
      if (!btn) return;
      const d = btn.dataset;
      if (d.page) {
        if (page === d.page) return;
        page = d.page;
        limit = pageSize;
        search = "";
        scroll.scrollTop = 0;
        if (page === "gaps") return readArea();
        ++request;
      } else if (d.group) {
        group = d.group;
        status = search = "";
        limit = pageSize;
        $(".kn-groups").open = false;
      } else if (d.genusName) {
        const local = btn.hasAttribute("data-local") && areaView;
        window.GridWildGenusCodex.open(
          d.genusName,
          local ? { rows: local.rows, preview: local.preview || local.label } : {}
        );
        return;
      } else if (d.month !== undefined) {
        month = Number(d.month);
        limit = pageSize;
      } else if (d.reload !== undefined) return readArea();
      else if (d.more !== undefined) limit += pageSize;
      else return;
      display();
      if (d.page) $(`[data-page="${page}"]`).focus({ preventScroll: true });
      if (d.month !== undefined) $(`[data-month="${month}"]`).focus({ preventScroll: true });
    });
    root.addEventListener("input", (evt) => {
      if (!evt.target.matches("[data-search]")) return;
      search = evt.target.value;
      limit = pageSize;
      results();
    });
    root.addEventListener("change", (evt) => {
      if (!evt.target.matches("[data-filter]")) return;
      if (evt.target.dataset.filter === "group") group = evt.target.value;
      else status = evt.target.value;
      limit = pageSize;
      results();
    });
    root.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") {
        evt.stopPropagation();
        close();
      }
      if (evt.key === "Tab") {
        const focusable = [...root.querySelectorAll("button,input,select,summary")].filter(
          (el) => el.getClientRects().length
        );
        const first = focusable[0],
          last = focusable.at(-1);
        if ((evt.shiftKey && evt.target === first) || (!evt.shiftKey && evt.target === last)) {
          evt.preventDefault();
          (evt.shiftKey ? last : first).focus();
        }
      }
    });
    for (const name of ["gwAccountChanged", "gwINatDisconnected"])
      window.addEventListener(name, close, options);
    for (const name of ["gwRecentINatUpdated", "gwINatAuthChanged", "gwFieldProgressChanged"])
      window.addEventListener(name, update, options);
    for (const name of ["gridwild:selectionchange", "gridwild:filterschange"]) {
      window.addEventListener(
        name,
        () => {
          if (page === "gaps") readArea();
        },
        options
      );
    }
    window.addEventListener(
      "storage",
      (evt) => {
        if (evt.key === "gwAccount" || !evt.key) close();
      },
      options
    );
    update();
    $("[data-close]").focus({ preventScroll: true });
    Promise.allSettled([
      window.GridWildRecentINat.ready(),
      window.GridWildGenusLocal.ready(),
      window.GridWildDuoClassroom.syncForGuide()
    ]).then(update);
  }
  window.GridWildKnowledge = { open, summarize, matches, sightingHistory };
})();
