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
    other: '<circle cx="12" cy="12" r="9"/><path d="M9 8a3 3 0 0 1 6 0c0 3-3 2-3 5m0 4h.01"/>'
  };
  function paint(bar, { lens = window.__gwState?.activeLens, labels = false } = {}) {
    if (!bar) return false;
    bar.querySelector(".gw-life-segments")?.remove();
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
      if (months) {
        const initial = document.createElement("span");
        initial.className = "gw-month-initial";
        initial.textContent = group.initial;
        initial.setAttribute("aria-hidden", "true");
        segment.appendChild(initial);
      } else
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
    return true;
  }
  window.GridWildLifeLegend = { paint };
})();
