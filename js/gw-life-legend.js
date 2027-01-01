(function () {
  "use strict";
  const icons = {
    leaf: '<path d="M20 3C9 2 3 7 5 14c1 4 6 6 10 2 4-4 5-9 5-13Z"/><path d="m4 21 11-12m-7 8v-5m4 1h4"/>',
    bird: '<path d="M3 15c4 1 8-1 10-6 2-5 7-4 7-1l3 2-4 1c0 6-5 9-10 6l-5 2 1-4Z"/><path d="m11 14 4-3m-3 7v3m-3 0h6"/>',
    insect:
      '<ellipse cx="12" cy="14" rx="4" ry="6"/><circle cx="12" cy="6" r="3"/><path d="M12 9v11M9 4 7 2m8 2 2-2M8 11 4 9m4 5H3m5 3-4 3m12-9 4-2m-4 5h5m-5 3 4 3"/>',
    mushroom:
      '<path d="M3 13a9 9 0 0 1 18 0ZM9 13l-1 7h8l-1-7"/><path d="M8 9h.01M13 7h.01M16 10h.01"/>',
    paw: '<ellipse cx="5" cy="9" rx="2" ry="3"/><ellipse cx="10" cy="5" rx="2" ry="3"/><ellipse cx="15" cy="5" rx="2" ry="3"/><ellipse cx="20" cy="9" rx="2" ry="3"/><path d="M6 18c0-3 3-7 6-7s6 4 6 7c0 4-4 2-6 2s-6 2-6-2Z"/>',
    other: '<circle cx="12" cy="12" r="9"/><path d="M9 8a3 3 0 0 1 6 0c0 3-3 2-3 5m0 4h.01"/>',
    snowflake:
      '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M3.5 10l4-1-1-4M20.5 14l-4 1 1 4M3.5 14l4 1-1 4M20.5 10l-4-1 1-4"/>',
    sprout:
      '<path d="M12 22V11M12 15C5 15 3 11 3 7c7-1 10 3 9 8ZM12 11c0-6 4-9 9-8 0 6-3 9-9 8Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    autumnLeaf:
      '<path d="m12 2 2.5 5.5L20 5l-2 5 4 2-6.5 3L16 20l-4-2-4 2 .5-5L2 12l4-2-2-5 5.5 2.5Z"/><path d="M12 11v11m0-7-4-3m4 3 4-3"/>'
  };
  function paint(bar, { lens = window.__gwState?.activeLens, labels = false } = {}) {
    if (!bar) return false;
    bar.querySelector(".gw-life-segments")?.remove();
    bar.querySelector(".gw-season-markers")?.remove();
    const months = lens === "seasonalpulse";
    const groups = months
      ? window.GWLenses?.seasonalityMonths
      : lens === "dominantlife"
        ? window.GWLenses?.dominantLifeGroups
        : null;
    const enabled = !!groups?.length && typeof window.metricsToFill === "function";
    bar.classList.toggle("gw-life-colorbar", enabled);
    bar.classList.toggle("gw-life-colorbar-labeled", enabled && labels);
    bar.classList.toggle("gw-month-colorbar", enabled && months);
    if (!enabled) {
      bar.removeAttribute("aria-label");
      return false;
    }
    bar.style.background = "none";
    bar.setAttribute(
      "aria-label",
      (months ? "Peak month: " : "Dominant Life: ") +
        groups.map((group) => group.description || group.label).join(", ")
    );
    const segments = document.createElement("div");
    segments.className = "gw-life-segments";
    segments.style.gridTemplateColumns = `repeat(${groups.length}, minmax(0, 1fr))`;
    for (const group of groups) {
      const style = window.metricsToFill({
        ...(months
          ? { peak_month: group.month, seasonal_strength: 0.75 }
          : { dominant_iconic: group.iconic }),
        count: 18,
        species: 10,
        observers: 3
      });
      const segment = document.createElement("span");
      segment.className = "gw-life-segment";
      if (months) segment.dataset.month = String(group.month);
      else segment.dataset.lifeGroup = group.iconic;
      segment.title = group.description || group.label;
      segment.setAttribute("role", "img");
      segment.setAttribute("aria-label", group.description || group.label);
      segment.style.backgroundColor = style.fillColor;
      if (!months)
        segment.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icons[group.icon]}</svg>`;
      if (labels && !months) {
        const name = document.createElement("span");
        name.className = "gw-life-segment-name";
        name.textContent = group.label;
        segment.appendChild(name);
      }
      segments.appendChild(segment);
    }
    bar.appendChild(segments);
    if (months) {
      const markers = document.createElement("div");
      markers.className = "gw-season-markers";
      for (const season of window.GWLenses.seasonalitySeasons) {
        const marker = document.createElement("span");
        marker.className = "gw-season-marker";
        marker.dataset.season = season.id;
        marker.title = `${season.label} (${season.months})`;
        marker.setAttribute("role", "img");
        marker.setAttribute("aria-label", marker.title);
        marker.style.setProperty("--gw-season-position", `${((season.month - 0.5) / 12) * 100}%`);
        marker.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icons[season.icon]}</svg>`;
        markers.appendChild(marker);
      }
      bar.appendChild(markers);
    }
    return true;
  }
  function iconFor(iconic) {
    const group = window.GWLenses?.dominantLifeGroups?.find((g) => g.iconic === iconic);
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[group?.icon] || icons.other}</svg>`;
  }
  window.GridWildLifeLegend = { paint, iconFor };
})();
