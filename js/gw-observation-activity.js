// Personal Atlas activity, rendered only while open. The calendar and charts
// drill into the same selection as the paged timeline, map and Wildlist.
(function () {
  const model = window.GridWildAtlasActivity;
  const short = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  const months =
    "January February March April May June July August September October November December".split(
      " "
    );
  const PAGE = 40;
  const fmt = new Intl.NumberFormat();
  const num = (n) => fmt.format(n);
  const compact = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumSignificantDigits: 2
  });
  const cellCount = (n) => (n >= 1000 ? compact.format(n) : n ? num(n) : "");
  const pad = (n) => String(n).padStart(2, "0");
  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;"
        })[c]
    );
  const hr = (h) => (h % 12 || 12) + (h < 12 ? " am" : " pm");
  const dateLabel = (key) =>
    key ? `${short[+key.slice(5, 7) - 1]} ${+key.slice(8)}, ${key.slice(0, 4)}` : "Undated";
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
  const timezone = clock.resolvedOptions().timeZone.replaceAll("_", " ");
  const svg = (paths) => `<svg aria-hidden="true" viewBox="0 0 24 24">${paths}</svg>`;
  const glyph = {
    close: svg('<path d="m6 6 12 12M18 6 6 18"/>'),
    left: svg('<path d="m14 6-6 6 6 6"/>'),
    right: svg('<path d="m10 6 6 6-6 6"/>'),
    out: svg('<path d="M6 18 18 6M8 6h10v10"/>'),
    map: svg('<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16M15 5v16"/>'),
    list: svg('<path d="M4 5h10M4 11h7M4 17h5M17 11v10M12 16h10"/>'),
    leaf: svg(
      '<path d="M20 3C10 3 3 6 4 14c.7 5 6 6 10 4C20 15 19 9 20 3ZM3 21 15 9m-5 5v-4m1 3h4"/>'
    )
  };
  const action = (key, label, icon, disabled = false) =>
    `<button class="ac-icon" type="button" data-action="${key}" aria-label="${label}" title="${label}" ${disabled ? "disabled" : ""}>${icon}</button>`;
  const level = (count, max) => (count ? Math.ceil(5 * Math.sqrt(count / max)) : 0);
  const countLabel = (n) => num(n) + (n === 1 ? " observation" : " observations");
  function label(p) {
    const text = p.undated
      ? "Undated"
      : p.day
        ? dateLabel(p.day)
        : p.month
          ? months[p.month - 1] + (p.year ? " " + p.year : " · all years")
          : p.year || "All years";
    return String(text) + (p.hour == null ? "" : " · " + hr(p.hour));
  }

  // Shared heat key for year/month and individual day cells. Each scale
  // uses the maximum in the visible calendar so quiet years stay legible.
  const legend = `<span class="ac-scale">Less ${[0, 1, 2, 3, 4, 5].map((n) => `<i data-level="${n}"></i>`).join("")} More</span>`;
  function dayButton(key, count, max, chosen, content = "") {
    const text = dateLabel(key) + " · " + countLabel(count);
    return `<button type="button" class="gw-activity-day" data-day="${key}" data-level="${level(count, max)}"
      aria-pressed="${chosen}" title="${text}" aria-label="${text}" ${count ? "" : "disabled"}>${content}</button>`;
  }

  function lifetime(data, p) {
    const max = Math.max(
      1,
      ...data.months.map((_, i) => Math.max(...Array.from(data.years.values(), (row) => row[i])))
    );
    return `<div class="ac-years">
      <div class="ac-year-line ac-month-names"><span></span>${short.map((s) => `<span>${s}</span>`).join("")}</div>
      ${Array.from(
        data.years,
        ([year, row]) =>
          `<div class="ac-year-line"><button type="button" data-year="${year}">${year}</button>${Array.from(
            row,
            (count, i) => {
              const text = months[i] + " " + year + " · " + countLabel(count);
              return `<button type="button" data-year="${year}" data-month="${i + 1}" data-level="${level(count, max)}"
              aria-pressed="${p.month === i + 1 && !!count}" title="${text}" aria-label="${text}" ${count ? "" : "disabled"}>
              <span>${cellCount(count)}</span></button>`;
            }
          ).join("")}</div>`
      ).join("")}
    </div>`;
  }

  function yearly(data, year) {
    const totals = data.years.get(year);
    const first = Date.UTC(year, 0, 1);
    const gap = new Date(first).getUTCDay();
    const days = (Date.UTC(year + 1, 0, 1) - first) / 86400000;
    const weeks = Math.ceil((gap + days) / 7);
    const numbers = Array.from({ length: days }, (_, i) => {
      const key = new Date(first + i * 86400000).toISOString().slice(0, 10);
      return { key, count: data.calendar.get(key) || 0 };
    });
    const max = Math.max(...numbers.map((d) => d.count));
    return `<div class="ac-weekly">
      <div class="ac-week-labels"><span>M</span><span>W</span><span>F</span></div>
      <div class="ac-week-grid" style="--weeks:${weeks}">
        <div class="ac-week-months">${short
          .map((m, i) => {
            const week = 1 + Math.floor((gap + (Date.UTC(year, i, 1) - first) / 86400000) / 7);
            return `<button type="button" data-month="${i + 1}" style="grid-column:${week} / span 3;grid-row:1" ${totals[i] ? "" : "disabled"}>${m}</button>`;
          })
          .join("")}</div>
        ${Array.from({ length: gap }, () => "<span></span>").join("")}
        ${numbers.map(({ key, count }) => dayButton(key, count, max, false)).join("")}
      </div></div>
      <div class="ac-month-cards">${short
        .map(
          (name, i) =>
            `<button type="button" data-month="${i + 1}" data-level="${level(totals[i], Math.max(...totals))}"
          ${totals[i] ? "" : "disabled"}>${name} <strong>${num(totals[i])}</strong></button>`
        )
        .join("")}</div>`;
  }

  function monthly(data, p) {
    const prefix = p.year + "-" + pad(p.month) + "-";
    const first = new Date(Date.UTC(p.year, p.month - 1, 1)).getUTCDay();
    const length = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
    const counts = Array.from({ length }, (_, i) => data.calendar.get(prefix + pad(i + 1)) || 0);
    const max = Math.max(...counts);
    return `<div class="ac-month-grid">
      ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => `<span>${name}</span>`).join("")}
      ${"<i></i>".repeat(first)}
      ${counts
        .map((n, i) => {
          const key = prefix + pad(i + 1);
          return dayButton(
            key,
            n,
            max,
            key === p.day,
            `<span>${i + 1}</span><strong>${cellCount(n)}</strong>`
          );
        })
        .join("")}
    </div>`;
  }

  function calendar(data, p) {
    const detail = p.year && p.month;
    const title = detail
      ? months[p.month - 1] + " " + p.year
      : p.year
        ? "Daily activity"
        : "Activity by year";
    const hint = detail
      ? "Select a day"
      : p.year
        ? "Select a month or day"
        : "Select a year or month";
    const back = p.year ? action("up", detail ? "Show year" : "Show all years", glyph.left) : "";
    return `<section class="ac-panel ac-calendar" aria-label="Activity calendar">
      <header>${back}<div><h2>${title}</h2><small>${hint}</small></div>${legend}</header>
      ${detail ? monthly(data, p) : p.year ? yearly(data, p.year) : lifetime(data, p)}
    </section>`;
  }

  function chart(values, kind, chosen, caption) {
    const hourly = kind === "hour";
    const max = Math.max(...values);
    const peak = values.indexOf(max);
    const tick = (i) => (hourly ? hr(i) : months[i]);
    const title = hourly ? "Time of day" : "By month";
    const bars = Array.from(values, (n, i) => {
      const value = hourly ? i : i + 1;
      const text = tick(i) + " · " + countLabel(n);
      return `<button type="button" data-${kind}="${value}" aria-pressed="${chosen === value}"
        aria-label="${text}" title="${text}" ${n ? "" : "disabled"}>
        <span style="--h:${n ? Math.max(3, (100 * n) / max) : 0}%"></span>
        <small>${hourly ? (i % 12 || 12) + (i < 12 ? "a" : "p") : short[i]}</small></button>`;
    });
    return `<section class="ac-panel ac-chart ac-${kind}s">
      <header><div><h2>${title}</h2><small>${esc(caption)}</small></div>
        ${max ? `<span class="ac-peak">Peak · ${tick(peak)} <b>${num(max)}</b></span>` : ""}
      </header>
      <div class="ac-bars">${bars.join("")}</div>
    </section>`;
  }

  function observation(item, i, picked) {
    const name = item.com || item.sci || item.gen || "Observation needing ID";
    const scientific = item.com && item.sci ? item.sci : item.gen !== name ? item.gen : "";
    return `<div class="ac-find">
      <label title="Pick for Wildlist"><input aria-label="Pick ${esc(name)} for Wildlist" type="checkbox" value="${i}" ${picked ? "checked" : ""}></label>
      <a href="https://www.inaturalist.org/observations/${item.id}" target="_blank" rel="noopener noreferrer">
        <span class="ac-species">${window.GridWildLifeLegend?.iconFor?.(item.icon) || glyph.leaf}</span>
        <span><b>${esc(name)}</b>${scientific ? `<i>${esc(scientific)}</i>` : ""}</span>
        <time>${item.t ? clock.format(new Date(item.t)) : "Date only"}</time>${glyph.out}
      </a></div>`;
  }

  function timeline(data, rows, page, picked) {
    const start = page * PAGE;
    const end = Math.min(rows.length, start + PAGE);
    const html = [];
    let last;
    for (let j = start; j < end; j++) {
      const i = rows[j],
        item = data.row(i);
      if (last !== item.d) {
        html.push(`<h3>${dateLabel(item.d)}</h3>`);
        last = item.d;
      }
      html.push(observation(item, i, picked.has(i)));
    }
    return `<div class="ac-list" tabindex="0" aria-label="Observations">${
      html.join("") || '<p class="ac-note">No saved observations in this period.</p>'
    }</div>
      <div class="ac-pages">${action("prev", "Previous observations", glyph.left, !start)}
      <span>${num(rows.length ? start + 1 : 0)}–${num(end)} of ${num(rows.length)}</span>
      ${action("next", "Next observations", glyph.right, end === rows.length)}</div>`;
  }

  let opened;
  function open(initialPeriod) {
    if (opened) return;
    const modal = document.createElement("dialog");
    modal.className = "gw-activity";
    modal.setAttribute("aria-labelledby", "gwObservationActivityTitle");
    modal.innerHTML = `<div class="ac-shell">
      <header class="ac-mast">
        <div class="ac-heading"><div>${glyph.leaf} Personal Atlas</div><h1 id="gwObservationActivityTitle">Activity</h1></div>
        <div class="ac-nav"></div>
        <button id="gwObservationActivityCloseBtn" class="ac-icon" type="button" data-action="close" aria-label="Close Activity">${glyph.close}</button>
      </header>
      <div class="ac-main"></div>
    </div>`;
    opened = modal;
    document.body.appendChild(modal);
    modal.showModal();
    const $ = (s) => modal.querySelector(s);
    const main = $(".ac-main"),
      nav = $(".ac-nav");
    const controller = new AbortController();
    const { signal } = controller;
    let data,
      selection,
      request = 0,
      page = 0;
    let period = { ...(initialPeriod ?? window.GridWildActivityMap?.period()) };
    const picked = new Set();
    function close() {
      if (opened !== modal) return;
      controller.abort();
      opened = null;
      data = selection = null;
      modal.close();
      modal.remove();
    }
    modal.addEventListener("cancel", (e) => {
      e.preventDefault();
      close();
    });
    modal.addEventListener("close", close);
    // Keep the app's shortcuts and map gestures out of the dialog.
    modal.addEventListener("keydown", (e) => e.stopPropagation());
    function tab(list) {
      main.classList.toggle("ac-show-list", list);
      $("[data-action=overview]").setAttribute("aria-pressed", String(!list));
      $("[data-action=timeline]").setAttribute("aria-pressed", String(list));
    }
    function message(text) {
      const note = $(".ac-feedback");
      if (note) note.textContent = text;
    }
    function controls() {
      const count = picked.size || selection.rows.length;
      const large = count > model.MAX_LIST;
      const btn = $("#gwActivityCreateWildlistBtn");
      btn.disabled = !count;
      btn.innerHTML = glyph.list + (large ? "Pick for Wildlist" : "Wildlist · " + num(count));
      $("[data-action=clear]").disabled = !picked.size;
      $("[data-action=pick]").disabled = !selection.rows.length;
      $(".ac-picked").textContent = picked.size
        ? num(picked.size) + " of " + model.MAX_LIST + " picked"
        : "Pick up to " + model.MAX_LIST + " finds";
      for (const box of modal.querySelectorAll(".ac-find input")) {
        box.checked = picked.has(+box.value);
        box.disabled = !box.checked && picked.size === model.MAX_LIST;
      }
    }
    function list() {
      $(".ac-timeline").innerHTML = timeline(data, selection.rows, page, picked);
      controls();
    }
    function render() {
      const years = [...data.years.keys()];
      const yi = years.indexOf(period.year);
      const buckets = (period.year && data.years.get(period.year)) || data.months;
      const selected = Object.values(period).some((v) => v != null);
      page = 0;
      selection = data.select(period);
      const { rows, activeDays, hours, unknown } = selection;
      const timed = period.hour != null ? rows.length : rows.length - unknown;
      const oldScroll = $(".ac-overview")?.scrollTop || 0;
      nav.innerHTML = `${action("older", "Earlier year", glyph.left, yi >= years.length - 1)}
        <select aria-label="Activity year"><option value="">All years</option>
        ${years.map((y) => `<option value="${y}" ${period.year === y ? "selected" : ""}>${y}</option>`).join("")}</select>
        ${action("newer", yi === 0 ? "All years" : "Later year", glyph.right, yi < 0)}`;
      main.innerHTML = `<div class="ac-switch">
          <button type="button" data-action="overview">Overview</button>
          <button type="button" data-action="timeline">Timeline · ${num(rows.length)}</button>
        </div>
        <div class="ac-overview">
          <div class="ac-totals">
            <div><strong>${num(rows.length)}</strong><span>${rows.length === 1 ? "Observation" : "Observations"}</span></div>
            <div><strong>${num(activeDays)}</strong><span>${activeDays === 1 ? "Active day" : "Active days"}</span></div>
            <div><strong>${num(timed)}</strong><span>With time</span></div>
          </div>
          ${calendar(data, period)}
          ${chart(buckets, "month", period.month, period.year || "Across all years")}
          ${chart(hours, "hour", period.hour, timezone + " · " + (unknown ? num(unknown) + " without time" : "Device time"))}
          <div class="ac-note">Saved on this device · @${esc(data.owner.login)} · ${num(data.count)} total
            ${data.undated ? `<button type="button" data-action="undated">${num(data.undated)} undated</button>` : ""}
          </div>
        </div>
        <aside class="ac-side">
          <div class="ac-scope"><div><small>Timeline</small><h2 aria-live="polite">${esc(label(period))}</h2></div>
            <button type="button" data-action="reset" ${selected ? "" : "hidden"}>Reset</button>
          </div>
          <div class="ac-actions">
            <button type="button" data-action="map" ${rows.length ? "" : "disabled"}>${glyph.map} Show on map</button>
            <button type="button" data-action="create" id="gwActivityCreateWildlistBtn"></button>
          </div>
          <div role="status" class="ac-feedback"></div>
          <div class="ac-toolbar"><span class="ac-picked"></span>
            <button type="button" data-action="pick">Pick page</button>
            <button type="button" data-action="clear">Clear</button>
          </div>
          <div class="ac-timeline"></div>
        </aside>`;
      tab(main.classList.contains("ac-show-list"));
      list();
      $(".ac-overview").scrollTop = oldScroll;
    }

    function change(next, focus) {
      period = next;
      render();
      if (!focus || focus === ".ac-nav select") $(".ac-overview").scrollTop = 0;
      const el = focus && $(focus);
      if (el) el.focus({ preventScroll: true });
    }
    function notice(text, retry = false) {
      nav.replaceChildren();
      main.innerHTML = `<div class="ac-notice" role="status">${glyph.leaf}<p>${esc(text)}</p>
        ${retry ? '<button type="button" data-action="retry">Try again</button>' : ""}</div>`;
    }
    async function load() {
      const ticket = ++request;
      const active = () => ticket === request && !signal.aborted;
      const prior = data?.owner;
      // Picks are indices into one immutable snapshot and can span several periods.
      picked.clear();
      data = selection = null;
      notice("Reading your Personal Atlas…");
      try {
        const result = await model.read(active);
        if (!active()) return;
        if (!result || !result.count) {
          notice("No saved observations yet. Use Sync now in Me to get started.");
          return;
        }
        data = result;
        if (
          (prior && (prior.player !== data.owner.player || prior.inat !== data.owner.inat)) ||
          (period.year && !data.years.has(period.year))
        )
          period = {};
        render();
      } catch (err) {
        if (!active()) return;
        console.warn("Could not read Atlas activity.", err);
        data = null;
        notice("Your Personal Atlas is temporarily unavailable.", true);
      }
    }
    function create() {
      if (!picked.size && selection.rows.length > model.MAX_LIST) {
        tab(true);
        message("Narrow the period or pick up to 200 finds below.");
        $(".ac-list")?.focus();
        return;
      }
      const indices = picked.size ? [...picked] : selection.rows;
      try {
        const title = picked.size ? "Selected finds" : label(period);
        const result = window.GridWildPlaylists.createFromObservations(data.wildlist(indices), {
          title: "Activity · " + title,
          description: "From your Personal Atlas · " + title,
          mode: "activity",
          template: { type: "activity", ...(picked.size ? {} : period) },
          source: {
            type: "atlas",
            player: data.owner.player,
            inat: data.owner.inat,
            login: data.owner.login
          },
          open: false
        });
        if (!result) return;
        close();
        window.GridWildPlaylists.openViewer(result.id);
      } catch {
        message("Couldn’t save the Wildlist. Check device storage and try again.");
      }
    }
    modal.addEventListener("change", (e) => {
      if (!data?.valid()) return;
      const el = e.target;
      if (el.tagName === "SELECT") {
        change(el.value ? { year: +el.value } : {}, ".ac-nav select");
      } else if (el.type === "checkbox") {
        if (el.checked && picked.size < model.MAX_LIST) picked.add(+el.value);
        else picked.delete(+el.value);
        message("");
        controls();
      }
    });
    modal.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn || btn.disabled) return;
      const { action, day, month, year, hour } = btn.dataset;
      if (action === "close") return close();
      if (action === "retry") return load();
      if (!data) return;
      if (!data.valid()) return load();
      if (year) return change({ year: +year, month: month ? +month : null }, ".ac-nav select");
      if (day)
        return change(
          { ...period, month: +day.slice(5, 7), day: day === period.day ? null : day, hour: null },
          `[data-day="${day}"]`
        );
      if (month)
        return change(
          {
            year: period.year,
            month: period.month === +month ? null : +month
          },
          `.ac-bars [data-month="${month}"]`
        );
      if (hour != null)
        return change(
          {
            ...period,
            hour: period.hour === +hour ? null : +hour
          },
          `[data-hour="${hour}"]`
        );
      if (action === "older" || action === "newer") {
        const years = [...data.years.keys()];
        const y = years[years.indexOf(period.year) + (action === "older" ? 1 : -1)];
        return change(y ? { year: y } : {}, ".ac-nav select");
      }
      if (action === "up") return change(period.month ? { year: period.year } : {});
      if (action === "undated") return change({ undated: true });
      if (action === "reset") return change({});
      if (action === "timeline" || action === "overview") tab(action === "timeline");
      if (action === "next" || action === "prev") {
        page += action === "next" ? 1 : -1;
        list();
        $(".ac-list").focus({ preventScroll: true });
      }
      if (action === "pick" || action === "clear") {
        if (action === "clear") picked.clear();
        else
          for (const i of selection.rows.subarray(page * PAGE, (page + 1) * PAGE)) {
            if (picked.size === model.MAX_LIST) break;
            picked.add(i);
          }
        controls();
        message(
          picked.size === model.MAX_LIST ? "200 picked. Uncheck a find to choose another." : ""
        );
      }
      if (action === "create") create();
      if (action === "map") {
        if (window.GridWildActivityMap.show(period, label(period), selection.bounds)) close();
        else message("The map is still loading. Try again in a moment.");
      }
    });
    for (const name of ["gwAccountChanged", "gwINatDisconnected"])
      window.addEventListener(name, close, { signal });
    for (const name of ["gwRecentINatUpdated", "gwINatAuthChanged"])
      window.addEventListener(
        name,
        () => {
          if (!data?.valid()) load();
        },
        { signal }
      );
    load();
  }
  window.GridWildObservationActivity = { open };
})();
