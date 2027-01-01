// Reuse the exact species, field marks, and artwork from Lookalikes.
// Both the browser and the score endpoint build questions from this catalog.
/* global module, require */
(function () {
  const server = typeof window === "undefined";
  const pairs = (server ? require("./gw-genus-comparisons") : window.GridWildGenusComparisons)
    .pairs;
  const accounts = server ? require("./gw-genus-accounts") : window.GridWildGenusAccounts;

  function questions(pair, variant) {
    const names = pair.genera.map((g) => accounts[g].name);
    return pair.rows.map(([trait, a, b], i) => {
      const target = (variant >> i) & 1;
      const cues = [a, b];
      const choices = pair.genera.map((id, j) => ({
        id,
        label: i ? names[j] : cues[j],
        plate: i ? null : pair.art[j]
      }));
      const skill = "field." + pair.genera.join("_") + "." + i;
      return {
        id: skill,
        skill,
        trait,
        choices,
        answer: pair.genera[target],
        question: i ? `Which fits this clue?` : `Which drawing fits the ${names[target]}?`,
        clue: i ? cues[target] : "",
        feedback: `${names[0]} · ${a} ${names[1]} · ${b}`
      };
    });
  }

  const lessons = pairs.map((pair) => {
    const id = "field_" + pair.genera.join("_");
    const title = pair.genera.map((g) => accounts[g].name).join(" & ");
    const items = questions(pair, 0);
    return {
      id,
      title,
      pair,
      items,
      reward: 8,
      achievementId: id,
      achievementName: title,
      fieldmarkFamily: pair.kind + " · " + pair.group,
      photoPrompt: pair.tip,
      hiddenSkills: items.map((item) => item.skill)
    };
  });
  const track = {
    id: "field",
    name: "Field Guide",
    shortName: "Field Guide",
    region: "Lookalikes",
    accent: "#f4ce82",
    lessons
  };

  function status(lesson, done) {
    const best = done[lesson.id]?.bestCorrect;
    return best == null ? "New" : best === lesson.items.length ? "Mastered" : "Review";
  }

  // A genus can appear in multiple lessons. Count it once for field coverage,
  // while keeping each perfect run's lesson separate from its field discoveries.
  const genera = new Set(lessons.flatMap((lesson) => lesson.pair.genera));
  function fieldSummary(history, done, monthIndex) {
    if (!history || history.unavailable) return null;
    let seen = 0, seasonal = 0, mastered = 0, both = 0;
    for (const genus of genera) {
      if (history.seen.has(genus)) seen++;
      if (history.calendar[monthIndex].has(genus)) seasonal++;
    }
    for (const lesson of lessons) {
      if (status(lesson, done) !== "Mastered") continue;
      mastered++;
      if (lesson.pair.genera.every((g) => history.seen.has(g))) both++;
    }
    return { total: genera.size, seen, seasonal, mastered, both };
  }

  const api = { track, questions, status, fieldSummary };
  if (server) module.exports = api;
  else window.GridWildFieldCourses = api;
})();
