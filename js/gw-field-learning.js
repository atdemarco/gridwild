// Bridge the selected map area, the genus guide and Duo's Field Guide.
// All local matches refer to genera. The named species are teaching examples.
/* global module, require */
(function () {
  const server = typeof window === "undefined";
  const courses = server ? require("./gw-field-courses") : window.GridWildFieldCourses;
  const lessons = courses.track.lessons;

  function recommendations(area, done, goals) {
    if (!area?.byGenus) return [];
    return lessons
      .map((lesson) => {
        const local = lesson.pair.genera.map((g) => area.byGenus.get(g)).filter(Boolean);
        const status = courses.status(lesson, done);
        const goal = !area.history?.unavailable &&
          local.some((e) => goals[e.genus] && !area.seen.has(e.genus));
        const season = Math.max(
          0,
          ...local.map((e) => (e.when === area.month ? 2 : e.when === area.next ? 1 : 0))
        );
        const records = local.reduce((sum, e) => sum + e.count, 0);
        return { lesson, local, status, goal, season, records };
      })
      .filter((p) => p.local.length)
      .sort(
        (a, b) =>
          Number(b.goal) - Number(a.goal) ||
          b.local.length - a.local.length ||
          b.season - a.season ||
          Number(a.status === "Mastered") - Number(b.status === "Mastered") ||
          b.records - a.records ||
          a.lesson.id.localeCompare(b.lesson.id)
      );
  }

  function action(lesson, status, esc) {
    return `<button type="button" class="gw-study-btn" data-gw-study="${lesson.id}" aria-label="Practice ${esc(lesson.title)}">${status === "Review" ? "Review" : "Practice"} ›</button>`;
  }

  function nearby(area, esc) {
    const progress = window.GridWildDuoClassroom?.getFieldProgress();
    if (!progress) return "";
    const picks = recommendations(area, progress.completedLessons, progress.goals);
    if (!picks.length) return "";
    const item = ({ lesson, local, status }) => {
      const notes = local.map((e) => {
        const timing =
          e.when == null
            ? ""
            : ` · ${e.months[e.when].toLocaleString()} in ${new Date(2000, e.when, 1).toLocaleString("en-US", { month: "short" })}`;
        const personal = area.seen.has(e.genus)
          ? " · seen by you"
          : !area.history?.unavailable && progress.goals[e.genus]
            ? " · field goal"
            : "";
        return `<small><i>${e.genus}</i> · ${e.count.toLocaleString()} ${e.count === 1 ? "record" : "records"}${timing}${personal}</small>`;
      });
      return `<div class="gw-study-row">
        <div><b>${esc(lesson.title)}</b>${notes.join("")}
          <small>${lesson.pair.kind} · ${status === "Review" ? "Studied · review" : status} · 3 questions</small>
        </div>${action(lesson, status, esc)}</div>`;
    };
    return `<section class="gw-learn-nearby">
      <div class="gw-codex-section-title">Learn nearby</div>
      <div class="gw-season-foot">Practice with example species. Local records are by genus.</div>
      ${item(picks[0])}
      ${picks.length > 1 ? `<details><summary>More local lessons (${picks.length - 1})</summary>${picks.slice(1).map(item).join("")}</details>` : ""}
    </section>`;
  }

  function practice(pair, esc) {
    const lesson = lessons.find((l) => l.pair === pair);
    const progress = window.GridWildDuoClassroom?.getFieldProgress();
    if (!lesson || !progress) return "";
    const status = courses.status(lesson, progress.completedLessons);
    return `<div class="gw-study-line"><span>${status === "New" ? "New lesson" : status === "Review" ? "Studied" : "✓ Mastered"} · 3 questions</span>${action(lesson, status, esc)}</div>`;
  }

  function fieldRows(lesson, history, goals, month, mastered) {
    const available = history && !history.unavailable;
    return lesson.pair.genera
      .map((genus) => {
        const item = available && history.byGenus.get(genus);
        const saved = !!goals[genus];
        let label = available ? " · No saved sighting" : "";
        if (item) {
          const inMonth = item.months[month.index];
          const summary = item.count.toLocaleString() + (item.count === 1 ? " sighting" : " sightings");
          const seasonal = !item.last ? "Date unknown" : inMonth
            ? inMonth.toLocaleString() + " in " + month.name
            : "No " + month.name + " record";
          label = " · " + summary + " · " + seasonal;
        }
        return `<div class="gw-field-sighting">
        <span><i>${genus}</i>${label}</span>
        ${mastered && available && !item ? `<button type="button" data-gw-goal="${genus}" data-lesson="${lesson.id}" aria-pressed="${saved}" aria-label="${saved ? "Remove field goal for" : "Find in the field ·"} ${genus}">${saved ? "✓ Goal saved" : "Find in the field"}</button>` : ""}
      </div>`;
      })
      .join("");
  }

  function savedGoals(goals, history, esc) {
    const list = Object.entries(goals)
      .map(([genus, id]) => {
        const lesson = lessons.find((l) => l.id === id && l.pair.genera.includes(genus));
        if (!lesson) return "";
        const available = history && !history.unavailable;
        const found = available && history.byGenus.get(genus);
        return `<div class="gw-saved-goal">
        <div><b>${found ? "✓ Found" : available ? "Find" : "Goal"} · <i>${genus}</i></b>
          <small>${esc(lesson.title)}</small>
          ${found?.last ? `<small>Last seen ${esc(found.last)}</small>` : ""}</div>
        <button type="button" data-gw-pair="${id}">Compare</button>
        <button type="button" data-gw-goal="${genus}" data-lesson="${id}" aria-label="Remove field goal for ${genus}">Remove</button>
      </div>`;
      })
      .join("");
    return list
      ? `<section class="gw-field-goals"><h3>Find in the field</h3>
      <p>Photograph any species in the genus and save it to iNaturalist. Past sightings anywhere count when saved on this device.</p>${list}</section>`
      : "";
  }
  const api = { recommendations, nearby, practice, fieldRows, savedGoals };
  if (server) module.exports = api;
  else window.GridWildFieldLearning = api;
})();
