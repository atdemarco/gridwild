// GridWild saved Patch explorer
// A reversible, Patch-specific detail layer built from the same cached grid evidence as Niches.

(function () {
  const STYLE_ID = "gwPatchExplorerStyles";
  const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December"
  ];
  const LIFE_COLORS = {
    Plantae: "#74c987",
    Animalia: "#e8b85b",
    Fungi: "#c58bdc",
    Insecta: "#f39a53",
    Arachnida: "#d97b72",
    Aves: "#67b8d7",
    Mammalia: "#d7a77f",
    Reptilia: "#89c56e",
    Amphibia: "#72c4a9",
    Actinopterygii: "#649fd9",
    Mollusca: "#d891ae",
    Chromista: "#b4c76d",
    Protozoa: "#a59bd8",
    Unknown: "#8e978f"
  };
  const LENS_KEYS = [
    "classic",
    "richness",
    "rare",
    "underexplored",
    "wildtime",
    "seasonalnow",
    "freshness",
    "timeconfidence",
    "revisit",
    "reactivated",
    "observers",
    "cultivated",
    "wildbalance",
    "night",
    "emerald",
    "treasure",
    "osm-path-adjacency",
    "osm-trail-side",
    "osm-wet-edge",
    "osm-barrier-map",
    "osm-landuse-class",
    "osm-accessibility",
    "dominantlife",
    "seasonalpulse",
    "stability",
    "breadth",
    "treasure2"
  ];
  const cache = new Map();

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function clamp01(value) {
    return Math.max(0, Math.min(1, Number(value) || 0));
  }

  function logScore(value, ceiling) {
    return clamp01(Math.log1p(Number(value) || 0) / Math.log1p(Math.max(1, ceiling)));
  }

  function formatNumber(value) {
    return Math.max(0, Math.round(Number(value) || 0)).toLocaleString();
  }

  function formatArea(areaM2) {
    const area = Math.max(0, Number(areaM2) || 0);
    if (area >= 1000000) return `${(area / 1000000).toFixed(area >= 10000000 ? 0 : 1)} km²`;
    if (area >= 10000) return `${(area / 10000).toFixed(area >= 100000 ? 0 : 1)} ha`;
    return `${formatNumber(area)} m²`;
  }

  function patchTitle(patch) {
    return patch?.name || patch?.title || patch?.metadata?.title || "Saved Patch";
  }

  function sourceLabel(patch) {
    return patch?.source_label || patch?.source || "Saved boundary";
  }

  function readableTag(value) {
    return String(value || "")
      .replaceAll("_", " ")
      .replaceAll(";", " / ")
      .replace(/\b\w/g, (character) => character.toUpperCase());
  }

  function habitatLabel(patch) {
    const tags = patch?.metadata?.tags || {};
    const raw =
      tags.natural || tags.landuse || tags.leisure || tags.boundary || tags.amenity || tags.place;
    if (raw) return readableTag(raw);
    if (patch?.source === "inat_project") return "iNaturalist project area";
    if (patch?.source === "manual") return "Player-defined field area";
    return "Mapped field boundary";
  }

  function scaleLabel(cellCount) {
    const cells = Math.max(0, Number(cellCount) || 0);
    if (cells <= 120) return "micro patch";
    if (cells <= 900) return "walking patch";
    if (cells <= 5000) return "large patch";
    return "landscape patch";
  }

  function evidenceConfidence(profile) {
    const metrics = profile.metrics || {};
    const geometry = profile.geometry || {};
    const recordShare = geometry.sampledCellCount
      ? clamp01((Number(metrics.nSquares) || 0) / geometry.sampledCellCount)
      : 0;
    const activity = logScore(metrics.count, 500);
    const value = clamp01(recordShare * 0.58 + activity * 0.42);
    const label =
      value >= 0.72 ? "high" : value >= 0.42 ? "moderate" : value > 0 ? "thin" : "not established";
    return { value, label };
  }

  function safeUrl(value) {
    try {
      const raw = String(value || "").trim();
      if (!/^https?:\/\//i.test(raw)) return "";
      const url = new URL(raw);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch (err) {
      return "";
    }
  }

  function monthTotals(metrics = {}) {
    const totals = Array.isArray(metrics.month_totals)
      ? metrics.month_totals.slice(0, 12).map((value) => Math.max(0, Number(value) || 0))
      : [];
    while (totals.length < 12) totals.push(0);
    return totals;
  }

  function monthProfile(metrics = {}) {
    const totals = monthTotals(metrics);
    const total = totals.reduce((sum, value) => sum + value, 0);
    const peakIndex = total
      ? totals.reduce((best, value, index) => (value > totals[best] ? index : best), 0)
      : -1;
    const quietIndex = total
      ? totals.reduce((best, value, index) => (value < totals[best] ? index : best), 0)
      : -1;
    const entropy = total
      ? totals.reduce((sum, value) => {
          if (!value) return sum;
          const p = value / total;
          return sum - p * Math.log2(p);
        }, 0)
      : 0;

    return {
      totals,
      total,
      peakIndex,
      quietIndex,
      yearRound: clamp01(entropy / Math.log2(12)),
      seasonal: peakIndex >= 0 ? clamp01((totals[peakIndex] / total - 1 / 12) / 0.42) : 0
    };
  }

  function daysSince(value) {
    const timestamp = Number(value) || Date.parse(String(value || ""));
    if (!Number.isFinite(timestamp) || timestamp <= 0) return Infinity;
    return Math.max(0, (Date.now() - timestamp) / 86400000);
  }

  function topEntries(rows = [], key, limit = 6) {
    const counts = new Map();
    rows.forEach((row) => {
      const label = String(row?.[key] || "Unknown").trim() || "Unknown";
      counts.set(label, (counts.get(label) || 0) + (Number(row?.count) || 0));
    });
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  function displayTaxon(entry, rank) {
    const fallback = { common: entry.name, scientific: entry.name, aliased: false };
    try {
      return window.GridWildTaxonomy?.displayEntry?.(entry, rank) || fallback;
    } catch (err) {
      return fallback;
    }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .gw-patch-binocular-link {
        min-height: 46px;
        margin: 10px auto 4px;
        padding: 7px 13px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 9px;
        border: 0;
        border-radius: 12px;
        color: #d9f8df;
        background: transparent;
        font: inherit;
        font-size: 14px;
        font-weight: 900;
        text-decoration: underline;
        text-underline-offset: 4px;
        cursor: pointer;
      }

      .gw-patch-binocular-link svg {
        width: 37px;
        height: 25px;
        fill: none;
        stroke: currentColor;
        stroke-width: 3;
        stroke-linecap: round;
        stroke-linejoin: round;
      }

      .gw-patch-explore-launch {
        width: 100%;
        min-height: 116px;
        margin: 12px 0;
        padding: 16px 20px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 16px;
        border: 1px solid rgba(143, 230, 163, 0.48);
        border-radius: 18px;
        color: #f4fff6;
        background:
          radial-gradient(circle at 22% 26%, rgba(118, 225, 153, 0.2), transparent 38%),
          linear-gradient(145deg, rgba(42, 112, 70, 0.86), rgba(25, 69, 49, 0.92));
        box-shadow:
          inset 0 1px 0 rgba(255,255,255,0.1),
          0 10px 28px rgba(7, 31, 19, 0.24);
        font: inherit;
        font-size: 20px;
        font-weight: 950;
        letter-spacing: 0.01em;
        cursor: pointer;
      }

      .gw-patch-explore-launch:active {
        transform: translateY(1px);
      }

      .gw-patch-explore-launch svg {
        width: 62px;
        height: 62px;
        flex: 0 0 auto;
        fill: none;
        stroke: currentColor;
        stroke-width: 4;
        stroke-linecap: round;
      }

      .gw-patch-explore-launch .gw-patch-explore-icon-dot {
        fill: currentColor;
        stroke: none;
      }

      .gw-patch-explorer-backdrop {
        z-index: 5200;
        padding: max(8px, env(safe-area-inset-top)) 8px max(8px, env(safe-area-inset-bottom));
      }

      .gw-patch-explorer {
        width: min(760px, calc(100vw - 16px));
        max-width: 760px;
        max-height: calc(100dvh - 16px);
        padding: 0 14px 18px;
        overflow: auto;
        overscroll-behavior: contain;
        scrollbar-gutter: stable;
      }

      .gw-patch-explorer-nav {
        position: sticky;
        top: 0;
        z-index: 3;
        margin: 0 -14px 14px;
        padding: 10px 12px;
        display: grid;
        grid-template-columns: minmax(0, 1fr) 48px;
        gap: 10px;
        background: linear-gradient(180deg, rgba(20,17,15,0.99), rgba(20,17,15,0.94));
        border-bottom: 1px solid rgba(240,209,138,0.16);
        backdrop-filter: blur(10px);
      }

      .gw-patch-explorer-back,
      .gw-patch-explorer-close {
        min-height: 50px;
        border-radius: 13px;
        border: 1px solid rgba(240,209,138,0.22);
        color: #f4ead6;
        background: rgba(255,255,255,0.06);
        font: inherit;
        font-weight: 950;
        cursor: pointer;
      }

      .gw-patch-explorer-back {
        padding: 0 16px;
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: 10px;
        font-size: 16px;
      }

      .gw-patch-explorer-back i {
        font-style: normal;
        font-size: 24px;
        line-height: 1;
      }

      .gw-patch-explorer-close {
        width: 48px;
        padding: 0;
        font-size: 29px;
        line-height: 1;
      }

      .gw-patch-explorer-kicker {
        color: #8fe0a4;
        font-size: 11px;
        font-weight: 950;
        letter-spacing: 0.14em;
        text-transform: uppercase;
      }

      .gw-patch-explorer-title {
        margin-top: 3px;
        color: #fff6e5;
        font-size: clamp(24px, 7vw, 36px);
        line-height: 1.04;
        font-weight: 950;
      }

      .gw-patch-explorer-subtitle {
        margin-top: 7px;
        color: rgba(239,230,211,0.68);
        font-size: 13px;
        line-height: 1.4;
      }

      .gw-patch-boundary-preview {
        min-height: 126px;
        margin-top: 13px;
        position: relative;
        overflow: hidden;
        border: 1px solid rgba(143, 224, 164, 0.18);
        border-radius: 15px;
        background:
          linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px) 0 0 / 24px 24px,
          linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px) 0 0 / 24px 24px,
          radial-gradient(circle at 50% 50%, rgba(75,146,96,0.22), rgba(8,19,13,0.44));
      }

      .gw-patch-boundary-preview svg {
        width: 100%;
        height: 126px;
        display: block;
      }

      .gw-patch-boundary-preview polygon {
        fill: rgba(117, 220, 145, 0.2);
        stroke: #8de4a5;
        stroke-width: 2.4;
        vector-effect: non-scaling-stroke;
      }

      .gw-patch-boundary-preview circle {
        fill: #ffe08a;
        stroke: rgba(30,24,15,0.8);
        stroke-width: 1.5;
      }

      .gw-patch-boundary-preview-label {
        max-width: calc(100% - 20px);
        padding: 5px 9px;
        position: absolute;
        left: 10px;
        bottom: 9px;
        overflow: hidden;
        border-radius: 999px;
        color: #effaf1;
        background: rgba(13, 35, 22, 0.84);
        font-size: 10px;
        font-weight: 900;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-patch-explorer-summary-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        margin-top: 16px;
      }

      .gw-patch-explorer-stat {
        min-width: 0;
        padding: 11px 8px;
        border: 1px solid rgba(240,209,138,0.14);
        border-radius: 13px;
        background: rgba(255,255,255,0.04);
        text-align: center;
      }

      .gw-patch-explorer-stat b {
        display: block;
        overflow: hidden;
        color: #f8efd9;
        font-size: 17px;
        font-weight: 950;
        text-overflow: ellipsis;
      }

      .gw-patch-explorer-stat span {
        display: block;
        margin-top: 3px;
        color: rgba(239,230,211,0.58);
        font-size: 9px;
        font-weight: 900;
        letter-spacing: 0.07em;
        text-transform: uppercase;
      }

      .gw-patch-status-grid {
        margin-top: 12px;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        border: 1px solid rgba(240,209,138,0.12);
        border-radius: 13px;
        overflow: hidden;
      }

      .gw-patch-status-row {
        min-width: 0;
        min-height: 42px;
        padding: 8px 10px;
        display: grid;
        align-content: center;
        gap: 2px;
        border-right: 1px solid rgba(240,209,138,0.08);
        border-bottom: 1px solid rgba(240,209,138,0.08);
        background: rgba(255,255,255,0.025);
      }

      .gw-patch-status-row:nth-child(2n) {
        border-right: 0;
      }

      .gw-patch-status-row span {
        color: rgba(239,230,211,0.45);
        font-size: 8px;
        font-weight: 900;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }

      .gw-patch-status-row b {
        min-width: 0;
        overflow: hidden;
        color: rgba(248,239,217,0.84);
        font-size: 11px;
        font-weight: 850;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-patch-explorer-section {
        margin-top: 14px;
        padding: 13px;
        border: 1px solid rgba(240,209,138,0.13);
        border-radius: 15px;
        background: rgba(255,255,255,0.035);
      }

      .gw-patch-explorer-section-title {
        color: #f5e8ce;
        font-size: 14px;
        font-weight: 950;
      }

      .gw-patch-explorer-section-note,
      .gw-patch-explorer-data-note {
        margin-top: 5px;
        color: rgba(239,230,211,0.57);
        font-size: 11px;
        line-height: 1.4;
      }

      .gw-patch-explorer-data-note.is-warning {
        padding: 9px 10px;
        border-radius: 10px;
        color: #f4d8a3;
        background: rgba(186, 119, 46, 0.12);
      }

      .gw-patch-radar-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        margin-top: 10px;
      }

      .gw-patch-radar-card {
        min-width: 0;
        padding: 9px 4px 5px;
        border-radius: 12px;
        background: rgba(8,19,13,0.38);
        text-align: center;
      }

      .gw-patch-radar-card strong {
        color: rgba(244,234,214,0.88);
        font-size: 10px;
        font-weight: 950;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }

      .gw-patch-radar {
        display: block;
        width: 100%;
        max-width: 184px;
        margin: 2px auto 0;
        overflow: visible;
      }

      .gw-patch-radar-gridline polygon,
      .gw-patch-radar-gridline line {
        fill: none;
        stroke: rgba(223,235,217,0.14);
        stroke-width: 1;
      }

      .gw-patch-radar-fill {
        fill: rgba(116, 219, 143, 0.25);
        stroke: #8de4a5;
        stroke-width: 2;
        stroke-linejoin: round;
      }

      .gw-patch-radar text {
        fill: rgba(239,230,211,0.72);
        font-size: 7.4px;
        font-weight: 800;
      }

      .gw-patch-lens-summary {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 7px;
        margin-top: 9px;
      }

      .gw-patch-lens-summary span {
        min-width: 0;
        padding: 8px;
        border-radius: 10px;
        color: rgba(244,234,214,0.72);
        background: rgba(8,19,13,0.3);
        font-size: 9px;
        text-align: center;
      }

      .gw-patch-lens-summary b {
        display: block;
        margin-bottom: 2px;
        color: rgba(143,224,164,0.8);
        font-size: 8px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }

      .gw-patch-lens-ribbon {
        margin-top: 9px;
        display: grid;
        grid-template-columns: repeat(9, minmax(0, 1fr));
        gap: 4px;
      }

      .gw-patch-lens-output {
        min-width: 0;
        display: grid;
        grid-template-rows: 38px auto;
        gap: 3px;
        color: rgba(239,230,211,0.45);
        font-size: 7px;
        font-weight: 800;
        text-align: center;
      }

      .gw-patch-lens-output i {
        position: relative;
        overflow: hidden;
        border-radius: 4px;
        background: rgba(255,255,255,0.045);
      }

      .gw-patch-lens-output i::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: var(--gw-patch-lens-value);
        background: var(--gw-patch-lens-color);
        opacity: 0.9;
      }

      .gw-patch-lens-output.is-active {
        color: #f4e8cf;
      }

      .gw-patch-lens-output.is-active i {
        box-shadow: 0 0 0 1px rgba(255,231,166,0.62);
      }

      .gw-patch-month-chart {
        height: 154px;
        margin-top: 12px;
        padding: 9px 5px 2px;
        display: grid;
        grid-template-columns: repeat(12, minmax(12px, 1fr));
        gap: 4px;
        align-items: end;
        border-radius: 11px;
        background:
          linear-gradient(to top, rgba(240,209,138,0.09) 1px, transparent 1px) 0 0 / 100% 33.333%,
          rgba(8,19,13,0.3);
      }

      .gw-patch-month-column {
        height: 100%;
        display: grid;
        grid-template-rows: minmax(0, 1fr) 16px;
        gap: 4px;
        align-items: end;
      }

      .gw-patch-month-track {
        height: 100%;
        display: flex;
        align-items: flex-end;
        justify-content: center;
      }

      .gw-patch-month-track i {
        width: min(100%, 20px);
        min-height: 0;
        border-radius: 5px 5px 2px 2px;
        background: linear-gradient(180deg, #a1e8aa, #4ba96a);
        box-shadow: 0 0 10px rgba(96, 201, 124, 0.16);
      }

      .gw-patch-month-column span {
        color: rgba(239,230,211,0.58);
        font-size: 9px;
        font-weight: 850;
        text-align: center;
      }

      .gw-patch-life-wrap {
        display: grid;
        grid-template-columns: 134px minmax(0, 1fr);
        gap: 14px;
        align-items: center;
        margin-top: 10px;
      }

      .gw-patch-life-donut {
        width: 128px;
        height: 128px;
        border-radius: 50%;
        position: relative;
        box-shadow: inset 0 0 0 1px rgba(255,255,255,0.07);
      }

      .gw-patch-life-donut::after {
        content: "life";
        position: absolute;
        inset: 35px;
        display: grid;
        place-items: center;
        border-radius: 50%;
        color: rgba(244,234,214,0.7);
        background: #171612;
        font-size: 11px;
        font-weight: 950;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }

      .gw-patch-life-legend {
        display: grid;
        gap: 6px;
      }

      .gw-patch-life-legend span {
        min-width: 0;
        display: grid;
        grid-template-columns: 9px minmax(0, 1fr) auto;
        gap: 7px;
        align-items: center;
        color: rgba(244,234,214,0.78);
        font-size: 11px;
      }

      .gw-patch-life-legend i {
        width: 9px;
        height: 9px;
        border-radius: 50%;
      }

      .gw-patch-life-legend b {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-patch-life-legend em {
        color: rgba(239,230,211,0.5);
        font-style: normal;
      }

      .gw-patch-taxonomy-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        margin-top: 11px;
      }

      .gw-patch-taxonomy-group {
        min-width: 0;
        padding: 9px;
        border-radius: 11px;
        background: rgba(8,19,13,0.3);
      }

      .gw-patch-taxonomy-group > strong {
        display: block;
        margin-bottom: 7px;
        color: #91dca4;
        font-size: 10px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }

      .gw-patch-taxonomy-row {
        min-width: 0;
        margin-top: 5px;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 7px;
        color: rgba(244,234,214,0.78);
        font-size: 10px;
      }

      .gw-patch-taxonomy-row span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .gw-patch-taxonomy-row em {
        display: block;
        color: rgba(239,230,211,0.42);
        font-size: 8px;
        font-style: italic;
      }

      .gw-patch-taxonomy-row b {
        color: rgba(239,230,211,0.48);
        font-size: 9px;
      }

      .gw-patch-evidence-list,
      .gw-patch-work-list {
        margin: 9px 0 0;
        padding: 0;
        display: grid;
        gap: 7px;
        list-style: none;
      }

      .gw-patch-evidence-list li,
      .gw-patch-work-list li {
        padding-left: 19px;
        position: relative;
        color: rgba(244,234,214,0.72);
        font-size: 12px;
        line-height: 1.42;
      }

      .gw-patch-evidence-list li::before,
      .gw-patch-work-list li::before {
        content: "";
        width: 7px;
        height: 7px;
        border-radius: 50%;
        position: absolute;
        left: 2px;
        top: 5px;
        background: #79d493;
        box-shadow: 0 0 0 3px rgba(121,212,147,0.11);
      }

      .gw-patch-work-list li::before {
        border-radius: 2px;
        background: #e7bd68;
        box-shadow: 0 0 0 3px rgba(231,189,104,0.1);
      }

      .gw-patch-source-grid {
        display: grid;
        gap: 7px;
        margin-top: 9px;
      }

      .gw-patch-source-row {
        min-height: 28px;
        display: grid;
        grid-template-columns: minmax(92px, 0.45fr) minmax(0, 1fr);
        gap: 12px;
        align-items: center;
        border-bottom: 1px solid rgba(240,209,138,0.08);
        color: rgba(244,234,214,0.74);
        font-size: 11px;
      }

      .gw-patch-source-row span:first-child {
        color: rgba(239,230,211,0.47);
      }

      .gw-patch-source-row span:last-child,
      .gw-patch-source-row a {
        overflow-wrap: anywhere;
        text-align: right;
      }

      .gw-patch-source-row a {
        color: #94dda7;
        font-weight: 850;
      }

      .gw-patch-observer-list {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
        margin-top: 9px;
      }

      .gw-patch-observer-list a,
      .gw-patch-observer-list span {
        min-height: 32px;
        padding: 7px 9px;
        display: inline-flex;
        align-items: center;
        border: 1px solid rgba(143,224,164,0.16);
        border-radius: 999px;
        color: rgba(226,246,231,0.78);
        background: rgba(71,142,91,0.09);
        font-size: 10px;
        font-weight: 850;
        text-decoration: none;
      }

      .gw-patch-note {
        margin-top: 8px;
        padding: 9px 10px;
        border-radius: 10px;
        color: rgba(244,234,214,0.76);
        background: rgba(8,19,13,0.3);
        font-size: 11px;
        line-height: 1.4;
      }

      .gw-patch-note small {
        display: block;
        margin-top: 4px;
        color: rgba(239,230,211,0.42);
        font-size: 8px;
        font-weight: 800;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }

      .gw-patch-note-form {
        margin-top: 10px;
        display: grid;
        grid-template-columns: minmax(105px, 0.38fr) minmax(0, 1fr);
        gap: 7px;
      }

      .gw-patch-note-form select,
      .gw-patch-note-form textarea {
        width: 100%;
        min-width: 0;
        border: 1px solid rgba(240,209,138,0.18);
        border-radius: 10px;
        color: #f4e8cf;
        background: rgba(20,17,15,0.8);
        font: inherit;
        font-size: 11px;
      }

      .gw-patch-note-form select {
        min-height: 44px;
        padding: 7px;
      }

      .gw-patch-note-form textarea {
        min-height: 76px;
        padding: 9px;
        resize: vertical;
      }

      .gw-patch-note-add {
        grid-column: 1 / -1;
        min-height: 48px;
        border: 1px solid rgba(143,224,164,0.24);
        border-radius: 11px;
        color: #effaf1;
        background: rgba(55,128,76,0.25);
        font: inherit;
        font-size: 13px;
        font-weight: 950;
        cursor: pointer;
      }

      .gw-patch-explorer-actions {
        margin-top: 15px;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .gw-patch-explorer-action {
        min-height: 58px;
        padding: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        border: 1px solid rgba(240,209,138,0.18);
        border-radius: 13px;
        color: #f4ead6;
        background: rgba(255,255,255,0.055);
        font: inherit;
        font-size: 13px;
        font-weight: 950;
        cursor: pointer;
      }

      .gw-patch-explorer-action.primary {
        grid-column: 1 / -1;
        min-height: 66px;
        border-color: rgba(143,224,164,0.36);
        color: #f0fff3;
        background: linear-gradient(145deg, rgba(55,139,80,0.7), rgba(31,85,51,0.78));
        font-size: 15px;
      }

      .gw-patch-explorer-action i {
        font-size: 20px;
        font-style: normal;
      }

      .gw-patch-explorer-bottom-back {
        width: 100%;
        min-height: 58px;
        margin-top: 16px;
        border: 1px solid rgba(143,230,163,0.35);
        border-radius: 15px;
        color: #effcf2;
        background: rgba(55,128,76,0.34);
        font: inherit;
        font-size: 16px;
        font-weight: 950;
        cursor: pointer;
      }

      .gw-patch-explorer-loading {
        min-height: 280px;
        display: grid;
        place-items: center;
        text-align: center;
        color: rgba(244,234,214,0.72);
      }

      .gw-patch-explorer-spinner {
        width: 54px;
        height: 54px;
        margin: 0 auto 14px;
        border: 4px solid rgba(139,222,160,0.14);
        border-top-color: #8bdea0;
        border-radius: 50%;
        animation: gw-patch-explorer-spin 0.9s linear infinite;
      }

      @keyframes gw-patch-explorer-spin { to { transform: rotate(360deg); } }

      @media (max-width: 620px) {
        .gw-patch-explorer-summary-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .gw-patch-radar-grid,
        .gw-patch-taxonomy-grid {
          grid-template-columns: minmax(0, 1fr);
        }

        .gw-patch-radar-card {
          padding-top: 11px;
        }

        .gw-patch-radar {
          max-width: 230px;
        }
      }

      @media (max-width: 390px) {
        .gw-patch-explore-launch {
          min-height: 104px;
          font-size: 18px;
        }

        .gw-patch-explore-launch svg {
          width: 54px;
          height: 54px;
        }

        .gw-patch-life-wrap {
          grid-template-columns: 112px minmax(0, 1fr);
          gap: 9px;
        }

        .gw-patch-life-donut {
          width: 106px;
          height: 106px;
        }

        .gw-patch-life-donut::after {
          inset: 30px;
        }

        .gw-patch-note-form {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `;
    document.head.appendChild(style);
  }

  function radarPoint(cx, cy, radius, angleDeg, value = 1) {
    const angle = ((angleDeg - 90) * Math.PI) / 180;
    return {
      x: cx + radius * value * Math.cos(angle),
      y: cy + radius * value * Math.sin(angle)
    };
  }

  function radarPoints(rows, scale = 1) {
    return rows
      .map((row, index) => {
        const point = radarPoint(
          88,
          75,
          43,
          (360 / rows.length) * index,
          clamp01(row.value) * scale
        );
        return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
      })
      .join(" ");
  }

  function renderRadar(title, rows) {
    const outline = rows.map((row) => ({ ...row, value: 1 }));
    return `
      <div class="gw-patch-radar-card">
        <strong>${esc(title)}</strong>
        <svg class="gw-patch-radar" viewBox="0 0 176 150" role="img" aria-label="${esc(title)} radar plot">
          <g class="gw-patch-radar-gridline">
            <polygon points="${radarPoints(outline, 0.33)}"></polygon>
            <polygon points="${radarPoints(outline, 0.66)}"></polygon>
            <polygon points="${radarPoints(outline, 1)}"></polygon>
            ${rows
              .map((row, index) => {
                const end = radarPoint(88, 75, 43, (360 / rows.length) * index, 1);
                return `<line x1="88" y1="75" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}"></line>`;
              })
              .join("")}
          </g>
          <polygon class="gw-patch-radar-fill" points="${radarPoints(rows)}"></polygon>
          ${rows
            .map((row, index) => {
              const point = radarPoint(88, 75, 59, (360 / rows.length) * index, 1);
              const anchor = point.x < 78 ? "end" : point.x > 98 ? "start" : "middle";
              return `<text x="${point.x.toFixed(1)}" y="${point.y.toFixed(1)}" text-anchor="${anchor}">${esc(row.label)}</text>`;
            })
            .join("")}
        </svg>
      </div>
    `;
  }

  function renderBoundaryPreview(patch) {
    const rings =
      Array.isArray(patch?.geometry?.rings) && patch.geometry.rings.length
        ? patch.geometry.rings
        : [patch?.boundary || []];
    const validRings = rings
      .map((ring) =>
        (Array.isArray(ring) ? ring : [])
          .map((point) => ({ lat: Number(point?.lat), lng: Number(point?.lng) }))
          .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng))
      )
      .filter((ring) => ring.length >= 3);
    const points = validRings.flat();
    if (!points.length) return "";

    const minLat = Math.min(...points.map((point) => point.lat));
    const maxLat = Math.max(...points.map((point) => point.lat));
    const minLng = Math.min(...points.map((point) => point.lng));
    const maxLng = Math.max(...points.map((point) => point.lng));
    const latSpan = Math.max(1e-8, maxLat - minLat);
    const lngSpan = Math.max(1e-8, maxLng - minLng);
    const width = 320;
    const height = 126;
    const pad = 15;
    const drawWidth = width - pad * 2;
    const drawHeight = height - pad * 2;
    const polygons = validRings
      .map((ring) =>
        ring
          .map((point) => {
            const x = pad + ((point.lng - minLng) / lngSpan) * drawWidth;
            const y = pad + (1 - (point.lat - minLat) / latSpan) * drawHeight;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ")
      )
      .map((polygon) => `<polygon points="${polygon}"></polygon>`)
      .join("");

    return `
      <div class="gw-patch-boundary-preview">
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Saved Patch boundary preview">
          ${polygons}
          <circle cx="${width / 2}" cy="${height / 2}" r="4"></circle>
        </svg>
        <div class="gw-patch-boundary-preview-label">${esc(habitatLabel(patch))}</div>
      </div>
    `;
  }

  function patchOsmContext(patch) {
    const tags = patch?.metadata?.tags || {};
    const isOsm =
      patch?.source === "osm" ||
      patch?.metadata?.osm_id != null ||
      /\bOSM\b/i.test(sourceLabel(patch));
    if (!isOsm) return null;

    const natural = String(tags.natural || "").toLowerCase();
    const landuse = String(tags.landuse || "").toLowerCase();
    const leisure = String(tags.leisure || "").toLowerCase();
    const access = String(tags.access || "").toLowerCase();
    let landuseClass = "unclassified";
    if (["water", "wetland", "bay"].includes(natural) || tags.water || tags.waterway) {
      landuseClass = "water";
    } else if (["wood", "forest"].includes(natural) || ["forest", "wood"].includes(landuse)) {
      landuseClass = "wood";
    } else if (
      ["grass", "meadow", "grassland"].includes(natural) ||
      ["grass", "meadow"].includes(landuse)
    ) {
      landuseClass = "grass";
    } else if (["park", "nature_reserve", "garden"].includes(leisure)) {
      landuseClass = "park";
    } else if (tags.building) {
      landuseClass = "building";
    }

    return {
      landuseClass,
      insideWater: landuseClass === "water",
      isWetEdge: landuseClass === "water" || natural === "wetland",
      insideBuilding: landuseClass === "building",
      accessibilityScore: ["no", "private"].includes(access)
        ? 0.14
        : ["yes", "permissive", "designated"].includes(access)
          ? 0.78
          : 0.54
    };
  }

  function lensLabel(key) {
    return (
      window.GWLegendCopy?.[key]?.title ||
      key
        .split("-")
        .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
        .join(" ")
    );
  }

  function lensColor(output) {
    if (!output) return "rgba(139,211,168,0.72)";
    const hue = Number(output.hue);
    const saturation = Number(output.sat);
    const lightness = Number(output.light);
    if (![hue, saturation, lightness].every(Number.isFinite)) {
      return "rgba(139,211,168,0.72)";
    }
    return `hsl(${hue.toFixed(1)}, ${clamp01(saturation / 100) * 100}%, ${clamp01(lightness / 100) * 100}%)`;
  }

  function lensOutputs(profile) {
    const recipes = window.GWLenses?.recipes || {};
    const osm = patchOsmContext(profile.patch);
    const metrics = {
      ...(profile.metrics || {}),
      nSquares: Number(profile.geometry?.sampledCellCount) || 0,
      nActiveSquares: Number(profile.metrics?.activeCells) || 0,
      ...(osm ? { osm } : {})
    };
    const activeLens = String(window.__gwState?.activeLens || "classic");

    return LENS_KEYS.map((key) => {
      const recipe = recipes[key];
      const isOsmLens = key.startsWith("osm-");
      let output = null;
      if (typeof recipe === "function" && (!isOsmLens || osm)) {
        try {
          output = recipe(metrics);
        } catch (err) {
          output = null;
        }
      }
      return {
        key,
        label: lensLabel(key),
        value: output ? clamp01(output.alpha) : 0,
        color: lensColor(output),
        available: Boolean(output),
        active: key === activeLens
      };
    });
  }

  function renderLensOutputs(profile) {
    const outputs = lensOutputs(profile);
    const available = outputs.filter((output) => output.available);
    if (!available.length) {
      return `<div class="gw-patch-explorer-data-note">Lens outputs are not available for this Patch evidence yet.</div>`;
    }
    const active = outputs.find((output) => output.active && output.available) || available[0];
    const peak = available.slice().sort((a, b) => b.value - a.value)[0];
    const mean = available.reduce((sum, output) => sum + output.value, 0) / available.length;

    return `
      <div class="gw-patch-lens-summary">
        <span><b>Active</b>${esc(active.label)} ${esc(Math.round(active.value * 100))}%</span>
        <span><b>Peak</b>${esc(peak.label)} ${esc(Math.round(peak.value * 100))}%</span>
        <span><b>Mean</b>${esc(Math.round(mean * 100))}% lens output</span>
      </div>
      <div class="gw-patch-lens-ribbon" aria-label="Patch lens output values">
        ${outputs
          .map((output) => {
            const shortLabel = output.label.split(/\s+/)[0].slice(0, 6);
            return `
              <span class="gw-patch-lens-output ${output.active ? "is-active" : ""}" title="${esc(output.label)}: ${esc(output.available ? `${Math.round(output.value * 100)}%` : "not available")}">
                <i style="--gw-patch-lens-color:${esc(output.color)};--gw-patch-lens-value:${esc(Math.round(output.value * 100))}%"></i>
                <span>${esc(shortLabel)}</span>
              </span>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function signalRows(profile) {
    const metrics = profile.metrics || {};
    const geometry = profile.geometry || {};
    const months = monthProfile(metrics);
    const count = Number(metrics.count) || 0;
    const genera = Number(metrics.genera || metrics.species) || 0;
    const observers = Number(metrics.observers) || 0;
    const active = clamp01(metrics.activeRatio || metrics.active_ratio);
    const iconicN = Object.values(metrics.iconic_counts || {}).filter(
      (value) => Number(value) > 0
    ).length;
    const fresh = 1 - clamp01(daysSince(metrics.last_observed_ms || metrics.last_observed) / 730);
    const area = logScore(geometry.estimatedCellCount, 800);
    const boundary = logScore(geometry.pointCount, 180);
    const sample = geometry.sampledCellCount
      ? clamp01((Number(metrics.nSquares) || 0) / geometry.sampledCellCount)
      : 0;

    return {
      ecology: [
        { label: "Obs", value: logScore(count, 800) },
        { label: "Genera", value: logScore(genera, 140) },
        { label: "People", value: logScore(observers, 30) },
        { label: "Life mix", value: iconicN / 7 },
        { label: "Year", value: months.yearRound },
        { label: "Fresh", value: fresh }
      ],
      fieldwork: [
        { label: "Gaps", value: 1 - active },
        { label: "Scale", value: area },
        { label: "Variety", value: logScore(genera, 90) },
        { label: "Season", value: months.seasonal },
        { label: "Evidence", value: logScore(count, 500) },
        { label: "Fresh", value: fresh }
      ],
      anatomy: [
        { label: "Area", value: area },
        { label: "Active", value: active },
        { label: "Support", value: logScore(count, 1200) },
        { label: "Edges", value: boundary },
        { label: "Groups", value: iconicN / 7 },
        { label: "Sample", value: sample }
      ]
    };
  }

  function renderMonthlyChart(metrics = {}) {
    const profile = monthProfile(metrics);
    const max = Math.max(...profile.totals, 0);
    if (!profile.total) {
      return `<div class="gw-patch-explorer-data-note">No month-level observations were found in the cached Patch sample.</div>`;
    }

    return `
      <div class="gw-patch-month-chart" aria-label="Monthly observations inside this Patch">
        ${profile.totals
          .map((value, index) => {
            const height = max ? Math.max(value > 0 ? 5 : 0, Math.round((value / max) * 100)) : 0;
            return `
              <div class="gw-patch-month-column" title="${esc(MONTH_NAMES[index])}: ${esc(formatNumber(value))} observations">
                <div class="gw-patch-month-track"><i style="height:${height}%"></i></div>
                <span>${MONTHS[index]}</span>
              </div>
            `;
          })
          .join("")}
      </div>
      <div class="gw-patch-explorer-section-note">
        Peak recorded month: ${esc(MONTH_NAMES[profile.peakIndex])}. Counts come from cached observations inside the sampled Patch cells.
      </div>
    `;
  }

  function renderLifeMix(metrics = {}) {
    const entries = Object.entries(metrics.iconic_counts || {})
      .map(([name, count]) => ({ name, count: Math.max(0, Number(count) || 0) }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);
    const total = entries.reduce((sum, entry) => sum + entry.count, 0);
    if (!total) {
      return `<div class="gw-patch-explorer-data-note">No life-group mix was found in the cached Patch sample.</div>`;
    }

    let cursor = 0;
    const stops = [];
    entries.forEach((entry) => {
      const start = cursor;
      cursor += (entry.count / total) * 100;
      const color = LIFE_COLORS[entry.name] || LIFE_COLORS.Unknown;
      stops.push(`${color} ${start.toFixed(2)}% ${cursor.toFixed(2)}%`);
    });

    return `
      <div class="gw-patch-life-wrap">
        <div class="gw-patch-life-donut" style="background:conic-gradient(${esc(stops.join(","))});" role="img" aria-label="Life group mix"></div>
        <div class="gw-patch-life-legend">
          ${entries
            .map((entry) => {
              const display = displayTaxon(entry, "iconic_taxon");
              return `
                <span title="${esc(entry.name)}">
                  <i style="background:${esc(LIFE_COLORS[entry.name] || LIFE_COLORS.Unknown)}"></i>
                  <b>${esc(display.common || entry.name)}</b>
                  <em>${esc(formatNumber(entry.count))}</em>
                </span>
              `;
            })
            .join("")}
        </div>
      </div>
    `;
  }

  function renderTaxonomyGroup(label, rank, entries) {
    return `
      <div class="gw-patch-taxonomy-group">
        <strong>${esc(label)}</strong>
        ${
          entries.length
            ? entries
                .map((entry) => {
                  const display = displayTaxon(entry, rank);
                  return `
                  <div class="gw-patch-taxonomy-row" title="${esc(entry.name)}">
                    <span>
                      ${esc(display.common || entry.name)}
                      ${display.aliased ? `<em>${esc(display.scientific || entry.name)}</em>` : ""}
                    </span>
                    <b>${esc(formatNumber(entry.count))}</b>
                  </div>
                `;
                })
                .join("")
            : `<div class="gw-patch-explorer-data-note">No rows</div>`
        }
      </div>
    `;
  }

  function renderTaxonomy(profile) {
    const rows = profile.genera || [];
    if (!rows.length) {
      return `<div class="gw-patch-explorer-data-note">Taxonomy detail was not available for this Patch sample.</div>`;
    }
    return `
      <div class="gw-patch-taxonomy-grid">
        ${renderTaxonomyGroup("Orders", "order", topEntries(rows, "order_name", 6))}
        ${renderTaxonomyGroup("Families", "family", topEntries(rows, "family_name", 6))}
        ${renderTaxonomyGroup("Genera", "genus", topEntries(rows, "genus_name", 8))}
      </div>
    `;
  }

  function renderObservers(profile) {
    const rows = profile.topObservers || [];
    if (!rows.length) {
      return `<div class="gw-patch-explorer-data-note">No observer summary was available in the cached Patch sample.</div>`;
    }

    return `
      <div class="gw-patch-observer-list">
        ${rows
          .map((row) => {
            const label =
              row.observer_name || row.observer_login || `Observer ${row.observer_id || ""}`;
            const url = safeUrl(
              row.observer_url ||
                (row.observer_login
                  ? `https://www.inaturalist.org/people/${encodeURIComponent(row.observer_login)}`
                  : "")
            );
            const content = `${esc(label)} · ${esc(formatNumber(row.count))}`;
            return url
              ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${content}</a>`
              : `<span>${content}</span>`;
          })
          .join("")}
      </div>
    `;
  }

  function renderPatchStatus(profile) {
    const patch = profile.patch || {};
    const metrics = profile.metrics || {};
    const geometry = profile.geometry || {};
    const confidence = evidenceConfidence(profile);
    const homeId = window.GridWildPatches?.getHomePatch?.()?.id;
    const activeRatio = clamp01(metrics.activeRatio || metrics.active_ratio);
    const subscribed = patch?.subscription?.enabled === true;
    const lastObserved = metrics.last_observed
      ? String(metrics.last_observed).slice(0, 10)
      : "none cached";
    const rows = [
      ["Habitat", habitatLabel(patch)],
      ["Place", patchTitle(patch)],
      ["Field priority", `${Math.round((1 - activeRatio) * 100)}% gap signal`],
      ["Evidence confidence", `${confidence.label} · ${Math.round(confidence.value * 100)}%`],
      ["Scale", scaleLabel(geometry.estimatedCellCount)],
      ["Recent record", lastObserved],
      ["Saved Patch", "yes"],
      ["My home Patch", String(homeId || "") === String(patch.id || "") ? "yes" : "no"],
      ["Subscribed", subscribed ? "yes" : "no"],
      ["Grid reading", geometry.sampled ? "sampled estimate" : "complete interior"]
    ];

    return `
      <div class="gw-patch-status-grid">
        ${rows
          .map(
            ([label, value]) => `
              <div class="gw-patch-status-row"><span>${esc(label)}</span><b>${esc(value)}</b></div>
            `
          )
          .join("")}
      </div>
    `;
  }

  function patchNotes(patch) {
    return (Array.isArray(patch?.patch_notes) ? patch.patch_notes : [])
      .map((note) =>
        typeof note === "string"
          ? { text: note, type: "field note", created_at: "" }
          : {
              text: String(note?.text || note?.note_text || "").trim(),
              type: String(note?.type || note?.note_type || "field note"),
              created_at: note?.created_at || ""
            }
      )
      .filter((note) => note.text)
      .slice(-20)
      .reverse();
  }

  function renderPatchNotes(patch) {
    const notes = patchNotes(patch);
    return `
      <div class="gw-patch-note-list">
        ${
          notes.length
            ? notes
                .map(
                  (note) => `
                  <div class="gw-patch-note">
                    ${esc(note.text)}
                    <small>${esc(readableTag(note.type))}${note.created_at ? ` · ${esc(String(note.created_at).slice(0, 10))}` : ""}</small>
                  </div>
                `
                )
                .join("")
            : `<div class="gw-patch-explorer-data-note">No local Patch notes yet.</div>`
        }
      </div>
      <div class="gw-patch-note-form">
        <select data-gw-patch-note-type aria-label="Patch note type">
          <option value="habitat_note">Habitat note</option>
          <option value="access_note">Access note</option>
          <option value="seasonal_note">Seasonal note</option>
          <option value="taxon_tip">Taxon tip</option>
          <option value="boundary_note">Boundary correction</option>
          <option value="safety_note">Safety note</option>
          <option value="general_note">General note</option>
        </select>
        <textarea data-gw-patch-note-text rows="3" placeholder="Add local knowledge about this Patch"></textarea>
        <button class="gw-patch-note-add" data-gw-patch-note-add type="button">Add Patch Note</button>
      </div>
    `;
  }

  function evidenceRows(profile) {
    const metrics = profile.metrics || {};
    const geometry = profile.geometry || {};
    const months = monthProfile(metrics);
    const count = Number(metrics.count) || 0;
    const genera = Number(metrics.genera || metrics.species) || 0;
    const active = clamp01(metrics.activeRatio || metrics.active_ratio);
    const dominant = String(metrics.dominant_iconic || "").trim();
    const rows = [
      `${formatNumber(count)} cached observations represent ${formatNumber(genera)} genera in this Patch sample.`,
      `${Math.round(active * 100)}% of sampled grid cells contain cached biodiversity evidence.`
    ];
    if (months.peakIndex >= 0) {
      rows.push(
        `${MONTH_NAMES[months.peakIndex]} is the strongest recorded month in the current evidence.`
      );
    }
    if (dominant && dominant !== "Unknown") {
      const display = displayTaxon({ name: dominant, count: 0 }, "iconic_taxon");
      rows.push(`${display.common || dominant} is the most recorded broad life group here.`);
    }
    if (geometry.sampled) {
      rows.push(
        `This large Patch is represented by ${formatNumber(geometry.sampledCellCount)} evenly spaced cells; area-wide totals are approximate.`
      );
    }
    return rows;
  }

  function workRows(profile) {
    const metrics = profile.metrics || {};
    const months = monthProfile(metrics);
    const active = clamp01(metrics.activeRatio || metrics.active_ratio);
    const iconicEntries = Object.entries(metrics.iconic_counts || {})
      .map(([name, count]) => ({ name, count: Number(count) || 0 }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => a.count - b.count);
    const rows = [];

    if (active < 0.8) {
      rows.push(
        active < 0.35
          ? "Start with the empty-looking grid cells; most of this saved boundary is still thinly sampled."
          : "Fill the remaining observation gaps between the Patch's better-known cells."
      );
    } else {
      rows.push("Revisit well-covered cells and look for changes the existing record may miss.");
    }
    if (months.quietIndex >= 0) {
      rows.push(
        `Revisit during ${MONTH_NAMES[months.quietIndex]}, the quietest month in the cached record.`
      );
    }
    if (iconicEntries.length) {
      const least = iconicEntries[0];
      const display = displayTaxon(least, "iconic_taxon");
      rows.push(
        `Look deliberately for ${display.common || least.name}, currently one of the least represented life groups.`
      );
    } else {
      rows.push(
        "Begin with a broad photo survey across plants, animals, fungi, and other visible life."
      );
    }
    rows.push(
      "Confirm access and on-the-ground boundary conditions before treating every mapped cell as reachable."
    );
    return rows;
  }

  function renderList(items, className) {
    return `<ul class="${className}">${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
  }

  function navHtml() {
    return `
      <div class="gw-patch-explorer-nav">
        <button class="gw-patch-explorer-back" data-gw-patch-explorer-back type="button">
          <i aria-hidden="true">←</i><span>Patch Info</span>
        </button>
        <button class="gw-patch-explorer-close" data-gw-patch-explorer-close type="button" aria-label="Close Patch explorer">&times;</button>
      </div>
    `;
  }

  function loadingHtml(patch) {
    return `
      <div class="gw-quest-modal gw-patch-explorer">
        ${navHtml()}
        <div class="gw-patch-explorer-kicker">Saved Patch · Field profile</div>
        <div class="gw-patch-explorer-title">${esc(patchTitle(patch))}</div>
        <div class="gw-patch-explorer-subtitle">${esc(sourceLabel(patch))}</div>
        <div class="gw-patch-explorer-loading">
          <div>
            <div class="gw-patch-explorer-spinner" aria-hidden="true"></div>
            <b>Reading the Patch</b>
            <div class="gw-patch-explorer-section-note">Combining boundary cells with cached observations, seasons, and taxonomy.</div>
          </div>
        </div>
      </div>
    `;
  }

  function errorHtml(patch, message) {
    return `
      <div class="gw-quest-modal gw-patch-explorer">
        ${navHtml()}
        <div class="gw-patch-explorer-kicker">Saved Patch · Field profile</div>
        <div class="gw-patch-explorer-title">${esc(patchTitle(patch))}</div>
        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Patch profile unavailable</div>
          <div class="gw-patch-explorer-data-note is-warning">${esc(message || "The cached Patch evidence could not be read.")}</div>
          <button class="gw-patch-explorer-bottom-back" data-gw-patch-explorer-retry type="button">Try Again</button>
        </div>
      </div>
    `;
  }

  function detailHtml(profile) {
    const patch = profile.patch || {};
    const metrics = profile.metrics || {};
    const geometry = profile.geometry || {};
    const signals = signalRows(profile);
    const sourceUrl = safeUrl(patch.source_url);
    const savedDate = patch.saved_at || patch.created_at;
    const cellLabel = geometry.sampled ? "est. cells" : "grid cells";
    const dataWarning = profile.dataError
      ? `<div class="gw-patch-explorer-data-note is-warning">Boundary details are available, but cached ecology data did not finish loading: ${esc(profile.dataError)}</div>`
      : "";

    return `
      <div class="gw-quest-modal gw-patch-explorer">
        ${navHtml()}
        <div class="gw-patch-explorer-kicker">Saved Patch · Field profile</div>
        <div class="gw-patch-explorer-title">${esc(patchTitle(patch))}</div>
        <div class="gw-patch-explorer-subtitle">
          ${esc(sourceLabel(patch))}. A boundary-wide Patch profile using the same evidence dimensions as a Niche.
        </div>

        ${renderBoundaryPreview(patch)}

        <div class="gw-patch-explorer-summary-grid">
          <div class="gw-patch-explorer-stat"><b>${esc(formatArea(geometry.areaM2))}</b><span>Area</span></div>
          <div class="gw-patch-explorer-stat"><b>${esc(formatNumber(geometry.estimatedCellCount))}</b><span>${esc(cellLabel)}</span></div>
          <div class="gw-patch-explorer-stat"><b>${esc(formatNumber(metrics.count))}</b><span>Observations</span></div>
          <div class="gw-patch-explorer-stat"><b>${esc(formatNumber(metrics.genera || metrics.species))}</b><span>Genera</span></div>
        </div>

        <div class="gw-patch-explorer-section-note">Your coverage · <strong data-gw-personal-coverage></strong></div>
        ${renderPatchStatus(profile)}

        ${dataWarning}

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Patch Lens Statistics</div>
          <div class="gw-patch-explorer-section-note">Normalized shapes make this profile comparable to a Niche while using Patch boundary and observation evidence.</div>
          <div class="gw-patch-radar-grid">
            ${renderRadar("Ecological Signal", signals.ecology)}
            ${renderRadar("Fieldwork Potential", signals.fieldwork)}
            ${renderRadar("Patch Anatomy", signals.anatomy)}
          </div>
          ${renderLensOutputs(profile)}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Patch Evidence</div>
          ${renderList(evidenceRows(profile), "gw-patch-evidence-list")}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Monthly Observations</div>
          ${renderMonthlyChart(metrics)}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Life Mix</div>
          ${renderLifeMix(metrics)}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Taxonomy Inside the Boundary</div>
          ${renderTaxonomy(profile)}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Known Observers</div>
          <div class="gw-patch-explorer-section-note">Contributors represented in the cached observation summary.</div>
          ${renderObservers(profile)}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Patch Notes</div>
          <div class="gw-patch-explorer-section-note">Local knowledge attached to this saved Patch in this browser.</div>
          ${renderPatchNotes(patch)}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Suggested Patch Work</div>
          ${renderList(workRows(profile), "gw-patch-work-list")}
        </div>

        <div class="gw-patch-explorer-section">
          <div class="gw-patch-explorer-section-title">Source &amp; Boundary</div>
          <div class="gw-patch-source-grid">
            <div class="gw-patch-source-row"><span>Source</span><span>${esc(sourceLabel(patch))}</span></div>
            <div class="gw-patch-source-row"><span>Geometry</span><span>${esc(formatNumber(geometry.ringCount))} ring${Number(geometry.ringCount) === 1 ? "" : "s"} · ${esc(formatNumber(geometry.pointCount))} points</span></div>
            <div class="gw-patch-source-row"><span>Grid reading</span><span>${esc(formatNumber(geometry.sampledCellCount))} ${geometry.sampled ? "sampled" : "interior"} cells</span></div>
            ${savedDate ? `<div class="gw-patch-source-row"><span>Saved</span><span>${esc(String(savedDate).slice(0, 10))}</span></div>` : ""}
            ${sourceUrl ? `<div class="gw-patch-source-row"><span>Original record</span><a href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">Open source ↗</a></div>` : ""}
          </div>
        </div>

        <div class="gw-patch-explorer-actions">
          <button class="gw-patch-explorer-action" data-gw-patch-explorer-map type="button"><i aria-hidden="true">⌖</i><span>Map</span></button>
          <button class="gw-patch-explorer-action" data-gw-patch-explorer-home type="button"><i aria-hidden="true">⌂</i><span>${String(window.GridWildPatches?.getHomePatch?.()?.id || "") === String(patch.id || "") ? "Home Patch" : "Make Home"}</span></button>
          <button class="gw-patch-explorer-action primary" data-gw-patch-explorer-quest type="button"><i aria-hidden="true">✦</i><span>Start Patch Quest</span></button>
        </div>

        <button class="gw-patch-explorer-bottom-back" data-gw-patch-explorer-back type="button">← Back to Patch Info</button>
      </div>
    `;
  }

  function bind(root, patchId, options = {}) {
    const close = () => root.remove();
    root.querySelectorAll("[data-gw-patch-explorer-close]").forEach((button) => {
      button.addEventListener("click", close);
    });
    root.querySelectorAll("[data-gw-patch-explorer-back]").forEach((button) => {
      button.addEventListener("click", () => {
        close();
        window.GridWildPatches?.openPatchDetail?.(patchId, options.latlng || null);
      });
    });
    root.querySelector("[data-gw-patch-explorer-retry]")?.addEventListener("click", () => {
      close();
      cache.delete(String(patchId));
      open(patchId, { ...options, force: true });
    });
    root.querySelector("[data-gw-patch-note-add]")?.addEventListener("click", () => {
      const text = root.querySelector("[data-gw-patch-note-text]")?.value?.trim() || "";
      if (!text) {
        window.showGridWildToast?.("Write a Patch note first.");
        return;
      }
      const type = root.querySelector("[data-gw-patch-note-type]")?.value || "general_note";
      const patch = window.GridWildPatches?.getPatch?.(patchId);
      if (!patch) return;
      const notes = Array.isArray(patch.patch_notes) ? patch.patch_notes.slice(-19) : [];
      const saved = window.GridWildPatches?.upsertPatch?.({
        ...patch,
        patch_notes: [
          ...notes,
          {
            id: `patch_note_${Date.now().toString(36)}`,
            type,
            text,
            created_at: new Date().toISOString()
          }
        ]
      });
      if (!saved) return;
      cache.delete(String(patchId));
      close();
      open(patchId, { ...options, force: true });
      window.showGridWildToast?.("Patch note added.");
    });
    root.querySelector("[data-gw-patch-explorer-map]")?.addEventListener("click", () => {
      const patch = window.GridWildPatches?.getPatch?.(patchId);
      close();
      window.GridWildPatches?.focusPatch?.(patchId);
      if (patch && window.GridWildInfoPuck?.minimize) {
        window.GridWildInfoPuck.minimize({
          kind: "patch",
          mark: "P",
          title: patchTitle(patch),
          restore: () => open(patchId, options)
        });
      }
    });
    root.querySelector("[data-gw-patch-explorer-home]")?.addEventListener("click", () => {
      window.GridWildPatches?.setHomePatch?.(patchId);
      cache.delete(String(patchId));
      close();
      open(patchId, { ...options, force: true });
      window.showGridWildToast?.("Home Patch updated.");
    });
    root.querySelector("[data-gw-patch-explorer-quest]")?.addEventListener("click", () => {
      close();
      if (window.GridWildPatches?.openPatchQuestMenu) {
        window.GridWildPatches.openPatchQuestMenu(patchId, {
          clientX: Math.round(window.innerWidth / 2),
          clientY: Math.round(window.innerHeight / 2)
        });
      } else {
        window.GridWildPatches?.startPatchFillQuest?.(patchId);
      }
    });
  }

  async function loadProfile(patch, options = {}) {
    const key = String(patch.id);
    const signature = `${patch.updated_at || patch.saved_at || "saved"}:${window.__gwCurrentGridAssetBuildId || "grid"}`;
    const cached = cache.get(key);
    if (!options.force && cached?.signature === signature) return cached.profile;

    const profile = await window.GridWildPatches?.getPatchEcology?.(patch.id);
    if (profile) cache.set(key, { signature, profile });
    return profile;
  }

  async function open(patchId, options = {}) {
    injectStyles();
    const patch = window.GridWildPatches?.getPatch?.(patchId);
    if (!patch) {
      window.showGridWildToast?.("Save this Patch before opening its field profile.");
      return null;
    }

    document
      .querySelectorAll(
        ".gw-quest-modal-backdrop.gw-patch-explorer-backdrop, .gw-quest-modal-backdrop.gw-patch-detail-backdrop"
      )
      .forEach((element) => element.remove());

    const root = document.createElement("div");
    root.className = "gw-quest-modal-backdrop gw-patch-explorer-backdrop";
    root.innerHTML = loadingHtml(patch);
    document.body.appendChild(root);
    bind(root, patch.id, options);

    try {
      const profile = await loadProfile(patch, options);
      if (!document.body.contains(root)) return profile;
      if (!profile) throw new Error("This saved Patch could not be read.");
      root.innerHTML = detailHtml(profile);
      bind(root, patch.id, options);
      window.GridWildAtlasCoverage.bindPatch(root, patch);
      root.querySelector(".gw-patch-explorer")?.scrollTo?.({ top: 0 });
      return profile;
    } catch (err) {
      console.warn("Could not open Patch explorer:", err);
      if (!document.body.contains(root)) return null;
      root.innerHTML = errorHtml(patch, err?.message);
      bind(root, patch.id, options);
      return null;
    }
  }

  injectStyles();

  window.GridWildPatchExplorer = {
    clearCache: () => cache.clear(),
    open
  };
})();
