// Private Achievement Codex. Dates come from the ordered Activity snapshot,
// never from a sync timestamp, the player's current location or a draft.
(function () {
  const lines = window.GridWildTaxonomy?.taxonLines || [];
  const titles = ["Novice", "Apprentice", "Adept", "Master", "Grandmaster", "Legend"];
  const classic = [1, 5, 10, 25, 50, 100];
  const lifetime = [
    ...classic,
    250,
    500,
    1000,
    2500,
    5000,
    10000,
    25000,
    50000,
    100000,
    250000,
    500000,
    1000000
  ];
  const tracks = [];
  // Keep existing badge IDs, names and icons for the store and profile. Only
  // rules that can actually be evaluated from saved metadata appear here.
  function track(key, family, icon, category, thresholds, name, options = {}) {
    const steps = thresholds.map((threshold, i) => ({
      id: options.single ? key : key + "_" + threshold,
      threshold,
      name: name(threshold, titles[i]),
      icon,
      category,
      family,
      tier: titles[i] || "Lifetime",
      hidden: !!options.hidden
    }));
    tracks.push({ key, family, icon, category, steps, ...options });
  }
  for (const [key, family, title, icon] of [
    ["obs_total", "Observations", "Observer", "📷"],
    ["species_total", "Species", "Species Scout", "🧬"],
    ["genera_total", "Genera", "Genus Collector", "📚"],
    ["grid_cells", "Grid squares", "Gridwalker", "🗺️"]
  ]) {
    track(key, family, icon, key === "grid_cells" ? "Space" : "Diversity", lifetime, (n, tier) =>
      tier ? tier + " " + title : n.toLocaleString() + " " + family.toLowerCase()
    );
  }
  for (const line of lines) {
    track(
      line.key + "_obs",
      line.label,
      line.icon,
      "Specificity / Mastery",
      classic,
      (_, tier) => line.label + " " + tier
    );
    track(
      line.key + "_genera",
      line.label + " genera",
      line.icon,
      "Specificity / Mastery",
      classic,
      (_, tier) => line.label + " Genera " + tier
    );
  }
  const monthNames = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  for (const [i, month] of monthNames.entries()) {
    track("month_" + (i + 1), month, "📅", "Time", [1], () => month + " Naturalist", {
      single: true
    });
  }
  track("research_grade", "Research grade", "🔬", "Diversity", [1, 25], (n) =>
    n === 1 ? "First Research Grade" : "Research Grade Regular"
  );
  for (const [id, name, target, icon] of [
    ["all_12_months", "Calendar Creature", 12, "🗓️"],
    ["dawn_10", "Dawn Watcher", 10, "🌅"],
    ["night_10", "Night Explorer", 10, "🌙"],
    ["weekend_25", "Weekend Wanderer", 25, "🥾"],
    ["secret_444", "The Witching Minute", 1, "🕯️"]
  ]) {
    track(id, name, icon, "Time", [target], () => name, {
      single: true,
      hidden: id === "secret_444"
    });
  }
  const definitions = tracks.flatMap((track) => track.steps);
  const speciesRanks = new Set(["species", "subspecies", "variety", "form", "infrahybrid"]);
  function speciesName(sci, rank) {
    // A subspecies and its parent must never count as two species. Keep
    // genus-only and legacy identifications without a rank out of this total.
    if (!speciesRanks.has(rank)) return "";
    return String(sci || "").match(/^([A-Z][A-Za-z-]+\s+[a-z][a-z-]+)(?:\s|$)/)?.[1] || "";
  }

  function accumulator() {
    const totals = {},
      earned = {},
      next = {};
    const groups = new Map();
    for (const track of tracks) {
      totals[track.key] = 0;
      next[track.key] = { steps: track.steps, index: 0 };
    }
    let day,
      iso = "",
      month,
      weekend;
    const stats = {
      totals,
      earned,
      life: Object.create(null),
      activeDays: 0,
      streak: 0,
      timed: 0,
      first: "",
      last: "",
      busiest: "",
      peak: 0
    };
    function increment(key) {
      const n = ++totals[key];
      const item = next[key];
      const step = item.steps[item.index];
      if (n === step?.threshold) {
        earned[step.id] = iso || null;
        item.index++;
      }
    }

    const species = new Set(),
      genera = new Set(),
      squares = new Set();
    for (const line of lines)
      groups.set(line, {
        genera: new Set(),
        countKey: line.key + "_obs",
        genusKey: line.key + "_genera"
      });
    // The snapshot interns taxa across pages. Resolve names and group
    // membership once per distinct entry, including saved insect orders.
    const known = new WeakMap();
    function classify(taxon) {
      const [, sci, common, gen, icon, rank, order] = taxon;
      const genus = window.GridWildAtlasHistory.countsGenus(gen, rank, sci) ? gen : "";
      const text = [sci, common, icon, order].filter(Boolean).join(" ");
      const hits = [];
      for (const [line, group] of groups) {
        // Common names such as "bee fly" overlap. Prefer known taxonomic
        // groups and orders over a contradictory word in the display name.
        if (icon && icon !== "Unknown") {
          if (line.key === "bird" && icon !== "Aves") continue;
          if (["bee", "beetle", "fly", "leafhopper"].includes(line.key) && icon !== "Insecta")
            continue;
          if (["moss", "tree", "fern"].includes(line.key) && icon !== "Plantae") continue;
          if (["fungus", "lichen"].includes(line.key) && icon !== "Fungi") continue;
        }
        if (order === "Diptera" && ["bee", "beetle", "leafhopper"].includes(line.key)) continue;
        if (order === "Lepidoptera" && ["bee", "beetle", "leafhopper", "fly"].includes(line.key))
          continue;
        if (window.GridWildTaxonomy.matchesTaxonLine(line, text)) hits.push(group);
      }
      const item = { genus, species: speciesName(sci, rank), hits, iconic: icon || "Unknown" };
      known.set(taxon, item);
      return item;
    }
    let streak = 0,
      today = 0;
    function add(ix, iy, date, time, taxon, grade) {
      if (date !== day) {
        if (date !== window.GridWildPersonalAtlas.NO_DATE) {
          const d = new Date(date * 86400000);
          iso = d.toISOString().slice(0, 10);
          month = "month_" + (d.getUTCMonth() + 1);
          weekend = d.getUTCDay() === 6 || d.getUTCDay() === 0;
          stats.first ||= iso;
          stats.last = iso;
          stats.activeDays++;
          streak = date === day + 1 ? streak + 1 : 1;
          stats.streak = Math.max(stats.streak, streak);
          today = 0;
        } else iso = "";
        day = date;
      }
      if (iso) {
        if (++today > stats.peak) {
          stats.busiest = iso;
          stats.peak = today;
        }
        if (!totals[month]) increment("all_12_months");
        increment(month);
        if (weekend) increment("weekend_25");
        if (time != null) {
          stats.timed++;
          const local = new Date(time);
          const hour = local.getHours();
          if (hour >= 4 && hour < 7) increment("dawn_10");
          if (hour >= 21 || hour < 5) increment("night_10");
          if (hour === 4 && local.getMinutes() === 44) increment("secret_444");
        }
      }
      increment("obs_total");
      if (grade === "research") increment("research_grade");
      const square = window.GridWildPersonalAtlas.cellKey(ix, iy);
      if (!squares.has(square)) {
        squares.add(square);
        increment("grid_cells");
      }
      const { genus, species: name, hits, iconic } = known.get(taxon) || classify(taxon);
      stats.life[iconic] = (stats.life[iconic] || 0) + 1;
      if (name && !species.has(name)) {
        species.add(name);
        increment("species_total");
      }
      if (genus && !genera.has(genus)) {
        genera.add(genus);
        increment("genera_total");
      }
      for (const group of hits) {
        increment(group.countKey);
        if (genus && !group.genera.has(genus)) {
          group.genera.add(genus);
          increment(group.genusKey);
        }
      }
    }
    return { add, stats };
  }

  // Only retain a small aggregate for the current account and Atlas revision.
  // No page scan at startup, while taking photos or during a background sync.
  let current;
  const cache = () => window.GridWildRecentINat?.getCache?.();
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const matches = (job) =>
    !!job && window.GridWildAtlasSpatial.matches(job.owner, cache()) && job.zone === zone();
  function invalidate() {
    current = null;
  }
  for (const event of ["gwAccountChanged", "gwINatDisconnected"])
    window.addEventListener(event, invalidate);
  for (const event of ["gwRecentINatUpdated", "gwINatAuthChanged"]) {
    window.addEventListener(event, () => {
      if (!matches(current)) invalidate();
    });
  }
  function cached() {
    return matches(current) ? current.result : undefined;
  }
  async function collect(job) {
    const active = () => job === current && window.GridWildAtlasSpatial.matches(job.owner, cache());
    const [snapshot] = await Promise.all([
      window.GridWildAtlasActivity.read(active),
      window.GridWildGenusLocal?.ready?.()
    ]);
    if (!snapshot || !active()) return null;
    const { add, stats } = accumulator();
    const now = () => window.performance?.now() ?? Date.now();
    let deadline = now() + 7;
    for (let start = 0; start < snapshot.count; start += 256) {
      if (start && now() >= deadline) {
        if (window.scheduler?.yield) await window.scheduler.yield();
        else await new Promise((resolve) => window.setTimeout(resolve, 0));
        if (!active()) return null;
        deadline = now() + 7;
      }
      snapshot.visitOldest(start, start + 256, add);
    }
    if (!active() || !matches(job)) return null;
    job.result = { ...stats, login: job.owner.login, zone: job.zone };
    return job.result;
  }
  async function read() {
    await window.GridWildRecentINat.ready();
    const state = cache();
    if (!state?.username) {
      invalidate();
      return null;
    }
    if (matches(current)) return current.promise;
    const job = { owner: window.GridWildAtlasSpatial.identity(state), zone: zone() };
    current = job;
    job.promise = collect(job).finally(() => {
      if (job === current && !job.result) invalidate();
    });
    return job.promise;
  }

  window.GridWildAtlasMilestones = Object.freeze({ definitions, tracks, monthNames, read, cached });
})();
