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

  // This personal context is read only while rendering the guide. No observation
  // locations, observer names or dates go to the classroom sync endpoint.
  function sightings(observations, month = new Date().getMonth() + 1) {
    const found = new Map();
    for (const obs of observations) {
      if (!obs?.genus_name) continue;
      const date = obs.observed_on || obs.time_observed_at || "";
      const thisMonth = Number(/^\d{4}-(\d\d)-/.exec(date)?.[1]) === month;
      found.set(obs.genus_name, thisMonth || found.get(obs.genus_name) || false);
    }
    return found;
  }

  const api = { track, questions, status, sightings };
  if (server) module.exports = api;
  else window.GridWildFieldCourses = api;
})();
