// Compute one view of the selected map records. Keep player history out of the catalog.
(function () {
  let lookup;
  let pending;
  function ready() {
    if (!pending) {
      pending = fetch("assets/genuscodex/map-genera.json")
        .then((response) => {
          if (!response.ok) throw new Error("Map genus lookup unavailable");
          return response.json();
        })
        .then((data) => {
          lookup = data;
        })
        .catch(() => {
          pending = null;
        }); // Offline, keep the scientific names we can verify.
    }
    return pending;
  }

  function resolve(row, catalog) {
    const label = row.genus_name;
    const rank = row.served_rank;
    const key = String(row.served_taxon_key || "");
    if (!label || label === "Unknown" || (rank && rank !== "genus" && rank !== "species"))
      return "";
    let genus = label;
    if (/^\d+$/.test(key)) {
      genus = lookup?.[key] || (lookup && rank === "genus" ? label : "");
    } else if (rank === "species") {
      genus = /^([A-Z][a-z]+) [a-z-]+$/.exec(label)?.[1];
    }
    if (!genus || !/^[A-Z][a-z]+$/.test(genus)) return "";
    const rec = catalog[genus] || window.GridWildGenusAccounts?.[genus];
    if (rec?.ambiguous || (!rank && !rec)) return "";
    if (
      rec?.family &&
      row.family_name &&
      row.family_name !== "Unknown" &&
      rec.family !== row.family_name
    )
      return "";
    return genus;
  }

  function history(observations) {
    const seen = new Map();
    for (const obs of observations) {
      const genus = obs?.genus_name;
      if (!genus || genus === "Unknown") continue;
      const date = /^(\d{4}-\d\d-\d\d)/.exec(obs.observed_on || obs.time_observed_at)?.[1] || "";
      if (!seen.has(genus) || date > seen.get(genus)) seen.set(genus, date);
    }
    return seen;
  }

  function analyze(rows, catalog, seen, month = new Date().getMonth()) {
    const byGenus = new Map();
    const labels = new Map();
    const next = (month + 1) % 12;
    let total = 0;
    let partial = false;
    for (const row of rows) {
      const n = Number(row?.count);
      if (!Number.isSafeInteger(n) || n <= 0) continue;
      // Include rolled-up observations in the denominator only.
      total += n;
      if (!lookup && /^\d+$/.test(row.served_taxon_key)) partial = true;
      const genus = resolve(row, catalog);
      const label = row.genus_name;
      if (!labels.has(label)) labels.set(label, genus);
      else if (labels.get(label) !== genus) labels.set(label, "");
      if (!genus) continue;
      if (!byGenus.has(genus)) byGenus.set(genus, { genus, count: 0, months: Array(12).fill(0) });
      const entry = byGenus.get(genus);
      entry.count += n;
      if (row.month_counts?.length !== 12) continue;
      const values = row.month_counts.map(Number);
      if (
        values.some((x) => !Number.isSafeInteger(x) || x < 0) ||
        values.reduce((a, b) => a + b, 0) > n
      )
        continue;
      values.forEach((value, i) => {
        entry.months[i] += value;
      });
    }
    const entries = [...byGenus.values()];
    for (const entry of entries) {
      const { months } = entry;
      // Require repeat records in a month before suggesting a time to look.
      entry.when = months[month] >= 2 ? month : months[next] >= 2 ? next : null;
    }
    entries.sort((a, b) => {
      const priority = (e) => (e.when === month ? 2 : e.when === next ? 1 : 0);
      return (
        priority(b) - priority(a) ||
        (b.months[b.when] || 0) - (a.months[a.when] || 0) ||
        b.count - a.count ||
        a.genus.localeCompare(b.genus)
      );
    });
    return {
      byGenus,
      labels,
      total,
      partial,
      entries,
      unseen: entries.filter((e) => !seen.has(e.genus)),
      seen,
      month,
      next
    };
  }

  let known;
  function knownGenus(genus) {
    if (window.GridWildGenusAccounts?.[genus] || window.GridWildGenusCodex?.genera?.[genus]) return true;
    if (!lookup) return false;
    known ??= new Set(Object.values(lookup));
    return known.has(genus);
  }
  window.GridWildGenusLocal = { ready, analyze, history, knownGenus };
})();
