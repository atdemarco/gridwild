// -----------------------------------------------------------------------------
// GridWild Genus Codex
// Reusable genus slideshow pane with fixed lore + reusable field-mark glossary.
// Public API:
//   window.GridWildGenusCodex.open("Quercus")
//   window.GridWildGenusCodex.openFromTaxonName("House Sparrow (Passer domesticus)")
// -----------------------------------------------------------------------------

(function () {
  const FIELD_MARKS = {
    lobed_leaf: {
      label: "Lobed leaf",
      desc: "Leaf edge has rounded or pointed projections.",
      svg: leafSvg("lobed")
    },
    serrated_margin: {
      label: "Serrated margin",
      desc: "Leaf edge has small saw-like teeth.",
      svg: leafSvg("serrated")
    },
    opposite_leaves: {
      label: "Opposite leaves",
      desc: "Leaves emerge in pairs across the stem.",
      svg: stemSvg("opposite")
    },
    alternate_leaves: {
      label: "Alternate leaves",
      desc: "Leaves alternate one-by-one along the stem.",
      svg: stemSvg("alternate")
    },
    palmate_leaf: {
      label: "Palmate leaf",
      desc: "Main veins radiate from one central point.",
      svg: leafSvg("palmate")
    },
    compound_leaf: {
      label: "Compound leaf",
      desc: "One leaf is divided into multiple leaflets.",
      svg: leafSvg("compound")
    },
    acorn: {
      label: "Acorn",
      desc: "Nut seated in a scaly cupule.",
      svg: acornSvg()
    },
    samara: {
      label: "Samara",
      desc: "Winged fruit, often spinning as it falls.",
      svg: samaraSvg()
    },
    catkin: {
      label: "Catkin",
      desc: "Dangling flower cluster, often wind-pollinated.",
      svg: simpleIconSvg("〽", "catkin")
    },
    basal_rosette: {
      label: "Basal rosette",
      desc: "Leaves cluster low around the plant base.",
      svg: simpleIconSvg("✺", "rosette")
    },

    conical_bill: {
      label: "Conical bill",
      desc: "Short triangular bill for seeds.",
      svg: birdBillSvg("conical")
    },
    hooked_bill: {
      label: "Hooked bill",
      desc: "Curved tip used for tearing prey.",
      svg: birdBillSvg("hooked")
    },
    short_tail: {
      label: "Short tail",
      desc: "Compact rear profile; tail does not dominate silhouette.",
      svg: simpleIconSvg("◖", "short tail")
    },
    streaked_breast: {
      label: "Streaked breast",
      desc: "Vertical marks on chest or flanks.",
      svg: simpleIconSvg("≋", "streaks")
    },
    eye_ring: {
      label: "Eye ring",
      desc: "Pale ring around the eye.",
      svg: simpleIconSvg("◎", "eye ring")
    },

    fuzzy_body: {
      label: "Fuzzy body",
      desc: "Dense hairs give a plush appearance.",
      svg: insectSvg("fuzzy")
    },
    pollen_basket: {
      label: "Pollen basket",
      desc: "Flattened hind-leg area carrying pollen.",
      svg: insectSvg("pollen")
    },
    wasp_waist: {
      label: "Wasp waist",
      desc: "Very narrow connection between thorax and abdomen.",
      svg: insectSvg("waist")
    },
    elytra: {
      label: "Elytra",
      desc: "Hardened beetle forewings meeting down the back.",
      svg: insectSvg("elytra")
    },
    halteres: {
      label: "Halteres",
      desc: "Tiny balancing organs behind fly wings.",
      svg: insectSvg("halteres")
    },
    scales_on_wings: {
      label: "Scaly wings",
      desc: "Butterfly and moth wings are covered in tiny scales.",
      svg: insectSvg("scales")
    },
    long_proboscis: {
      label: "Long proboscis",
      desc: "Tube-like mouthpart for sipping nectar.",
      svg: insectSvg("proboscis")
    },

    eyes_touching: {
      label: "Eyes touching",
      desc: "Large compound eyes meet broadly on top.",
      svg: dragonflySvg("eyes")
    },
    elongated_abdomen: {
      label: "Long abdomen",
      desc: "Long narrow abdomen behind winged thorax.",
      svg: dragonflySvg("abdomen")
    },
    aquatic_nymph: {
      label: "Aquatic nymph",
      desc: "Immature stage lives underwater.",
      svg: simpleIconSvg("≈", "aquatic")
    },

    fruiting_body: {
      label: "Fruiting body",
      desc: "Visible mushroom-like reproductive structure.",
      svg: mushroomSvg("cap")
    },
    gills: {
      label: "Gills",
      desc: "Radiating plates under a mushroom cap.",
      svg: mushroomSvg("gills")
    },
    pores: {
      label: "Pores",
      desc: "Tiny holes instead of gills under cap.",
      svg: mushroomSvg("pores")
    }
  };

  const CODEX_BASE_URL = "assets/genuscodex/";
  const CODEX_MANIFEST_URL = `${CODEX_BASE_URL}genus-codex-manifest.json`;

  const GENERA = Object.create(null);
  let codexLoadPromise = null;

  function basename(path) {
    return String(path || "")
      .replace(/\\/g, "/")
      .split("/")
      .pop();
  }

  async function loadGenusCodex() {
    if (codexLoadPromise) return codexLoadPromise;

    codexLoadPromise = (async () => {
      const manifestResp = await fetch(CODEX_MANIFEST_URL);

      if (!manifestResp.ok) {
        throw new Error(`Failed to load genus codex manifest: HTTP ${manifestResp.status}`);
      }

      const manifest = await manifestResp.json();

      const batchFiles = (manifest.batchFiles || [])
        .map((row) => basename(row.file))
        .filter(Boolean);

      const batches = await Promise.all(
        batchFiles.map(async (file) => {
          const resp = await fetch(`${CODEX_BASE_URL}${file}`);
          if (!resp.ok) {
            throw new Error(`Failed to load codex batch ${file}: HTTP ${resp.status}`);
          }
          return resp.json();
        })
      );

      for (const batch of batches) {
        for (const [key, raw] of Object.entries(batch)) GENERA[key] = accountFor(raw);
      }

      // National coverage includes genera absent from the original regional batches.
      for (const genus of Object.keys(window.GridWildGenusAccounts || {})) {
        GENERA[genus] ??= accountFor({ genus });
      }
      window.__gwGenusCodexLoaded = true;
      console.log(`GridWild Genus Codex loaded: ${Object.keys(GENERA).length} genera`);

      return GENERA;
    })().catch((err) => {
      codexLoadPromise = null;
      throw err;
    });

    return codexLoadPromise;
  }

  function injectStyles() {
    if (document.getElementById("gwGenusCodexStyles")) return;
    const style = document.createElement("style");
    style.id = "gwGenusCodexStyles";
    style.textContent = `
      .gw-codex-backdrop {
        position: fixed;
        inset: 0;
        z-index: 100005;
        background: rgba(16, 13, 10, .78);
        display: grid;
        place-items: center;
        grid-template-columns: minmax(0, 1fr);
        padding: 10px;
        box-sizing: border-box;
      }

      .gw-codex-card {
        --gold: #f2cf86;
        --line: rgba(230,193,120,.31);
        color: #fff4d9;
        width: min(462px, 100%);
        max-height: min(820px, 94vh);
        max-height: min(820px, 94dvh);
        border-radius: 20px;
        padding: 0 15px;
        box-sizing: border-box;
        background: linear-gradient(145deg, #332a1e, #201a14 55%, #2a2119);
        border: 1px solid #c39e59;
        box-shadow: inset 0 0 0 4px #20190e, 0 18px 70px #0008;
        overflow: auto;
        overscroll-behavior: contain;
        overflow-wrap: anywhere;
        container-type: inline-size;
      }

      .gw-codex-top {
        display: grid;
        grid-template-columns: 32% minmax(0, 1fr);
        gap: 13px;
        align-items: center;
        background: radial-gradient(ellipse at 0 0, #486044, transparent 80%), #253b30;
        padding: 15px 15px 11px;
        margin: 0 -15px;
      }

      .gw-codex-thumb {
        display: grid;
        aspect-ratio: 1;
        width: 100%;
        box-sizing: border-box;
        overflow: hidden;
        border: 1px solid var(--gold);
        border-radius: 12px;
        background: #16291f;
        box-shadow: 0 3px 8px #0004;
        place-items: center;
        position: relative;
      }
      .gw-codex-thumb > a { position: absolute; inset: 0; }
      .gw-codex-thumb img { width: 100%; height: 100%; object-fit: cover; }
      .gw-codex-thumb svg { width: 89%; height: 89%; }
      .gw-codex-credit {
        margin: 0 -15px 12px;
        padding: 2px 14px 9px;
        font-size: 11px;
        line-height: 1.35;
        font-weight: 600;
        color: #f1e1bb;
        background: #253b30;
        border-bottom: 1px solid var(--line);
      }
      .gw-codex-credit:empty { padding: 0; }
      .gw-codex-credit a, .gw-codex-fact a { color: var(--gold); text-underline-offset: 2px; }
      .gw-codex-genus {
        font: italic bold 32px/1.08 Georgia, serif;
        font-size: clamp(24px, 9cqw, 36px);
        letter-spacing: -.025em;
        color: #fff3cb;
        margin: 4px 0;
      }
      .gw-codex-common { font-size: 15px; font-weight: 800; }
      .gw-codex-meta, .gw-codex-section-title {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: .09em;
        color: var(--gold);
        font-weight: 900;
      }
      .gw-codex-section-title {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 12px 0 6px;
      }
      .gw-codex-section-title::after { content: ""; height: 1px; flex: 1; background: var(--line); }
      .gw-codex-example { font-size: 15px; }
      .gw-codex-example i { font: italic 16px Georgia, serif; color: #efd8a5; }
      .gw-codex-lore { margin: 5px 0 10px; font-size: 15px; line-height: 1.4; }
      .gw-fieldmark-grid { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; }
      .gw-codex-card .gw-fieldmark {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        background: #3a3023;
        border-radius: 12px;
        border: 1px solid var(--line);
        text-align: center;
        font: inherit;
        padding: 4px 4px 8px;
        box-sizing: border-box;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .gw-codex-card button.gw-fieldmark { cursor: pointer; }
      .gw-codex-card button.gw-fieldmark:hover { border-color: var(--gold); }
      .gw-fieldmark-plate {
        display: grid;
        place-items: center;
        overflow: hidden;
        border-radius: 8px;
        background: #fff3d6;
        height: clamp(46px, 17cqw, 69px);
        color: #283427;
        margin-bottom: 6px;
      }
      .gw-fieldmark-plate svg { width: 100%; height: 100%; min-height: 0; }
      .gw-fieldmark-plate svg text { display: none; }
      .gw-fieldmark-label { color: var(--gold); font-weight: 900; font-size: 13px; line-height: 1.15; }
      .gw-fieldmark-desc { display: block; color: #eee2c9; font-size: 12px; line-height: 1.25; margin-top: 4px; }
      .gw-codex-fact {
        margin-top: 12px;
        padding: 2px 0 2px 10px;
        border-left: 2px solid #c19b57;
        color: #efe1c6;
        font-size: 14px;
        line-height: 1.4;
      }
      .gw-codex-fact a { display: inline-block; font-weight: 700; }
      .gw-codex-season {
        margin-top: 12px;
        padding: 10px;
        background: #171510;
        border: 1px solid var(--line);
        border-radius: 12px;
      }
      .gw-season-heading { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px; color: var(--gold); font-size: 12px; }
      .gw-season-heading output { color: #eee2c9; }
      .gw-months { display: grid; grid-template-columns: repeat(12, minmax(0,1fr)); margin: 8px 0 4px; }
      .gw-months .gw-month {
        padding: 0; border: 0; border-radius: 4px; color: #e8d6b1;
        background: transparent; cursor: pointer; font: bold 11px/18px system-ui, sans-serif;
        min-width: 0; min-height: 0;
      }
      .gw-months .gw-month:is(:hover,:focus-visible,.is-selected) { background: #ffe3ad24; color: white; }
      .gw-months .gw-month:disabled { opacity: .36; cursor: default; }
      .gw-month span { display: flex; align-items: end; height: 39px; border-bottom: 1px solid #a78e645e; }
      .gw-month:disabled span { border-bottom-style: dashed; }
      .gw-month i { width: 70%; margin: 0 auto; border-radius: 3px 3px 0 0; }
      .gw-season-foot, .gw-codex-personal { font-size: 12px; color: #d6c9ad; }
      .gw-codex-personal { margin-top: 8px; color: #c0dca3; }
      .gw-atlas-sightings { margin: 10px 0; padding: 9px 12px; border: 1px solid #b2d99247; border-radius: 12px; background: #a5cf8b0d; }
      .gw-atlas-sightings summary { cursor: pointer; color: #c0dca3; font-size: 14px; font-weight: bold; }
      .gw-atlas-sightings summary small { display: block; margin-top: 4px; color: #eee2c9; font-size: 12px; font-weight: normal; }
      .gw-local-share { margin-top: 7px; font-size: 13px; }
      .gw-local-share strong { color: var(--gold); }
      .gw-local-toggle { display: flex; gap: 6px; align-items: center; min-height: 42px; font-weight: bold; color: var(--gold); cursor: pointer; }
      .gw-local-toggle input { width: 18px; height: 18px; accent-color: #c7a65f; }
      .gw-codex-card.gw-discovery { padding-top: 18px; }
      .gw-discovery p { margin: 8px 0; font-size: 14px; }
      .gw-nearby-row, .gw-nearby-more {
        width: 100%; min-height: 44px; padding: 8px 10px; margin-top: 5px;
        border-radius: 10px; border: 1px solid var(--line); background: #44352280;
        font: 13px/1.35 system-ui, sans-serif; color: #f1e3c9; cursor: pointer;
      }
      .gw-nearby-row {
        display: grid; grid-template-columns: minmax(0,1fr) auto; text-align: left;
        align-items: center; gap: 7px;
      }
      .gw-nearby-row strong, .gw-nearby-more { color: var(--gold); font-weight: 800; }
      .gw-nearby-row small { display: block; color: #bed8a9; font-size: 12px; }
      .gw-nearby-row:hover, .gw-nearby-more:hover { background: #49402d; }
      .gw-comparison { padding-top: 16px; }
      .gw-compare-tip { font-size: 15px; line-height: 1.35; margin: 7px 0 12px; }
      .gw-compare-table { width: 100%; table-layout: fixed; border-spacing: 0; text-align: left; color: inherit; font: inherit; }
      .gw-compare-table thead th {
        background: #253b30; padding: 9px 8px; font-size: 15px; line-height: 1.2; vertical-align: top;
      }
      .gw-compare-table thead th:first-child { border-top-left-radius: 10px; }
      .gw-compare-table thead th:last-child { border-top-right-radius: 10px; }
      .gw-compare-table th i { display: block; color: #f2dfb6; font: italic 14px/1.2 Georgia, serif; margin-top: 3px; }
      .gw-compare-table tbody th {
        padding: 5px; color: var(--gold); letter-spacing: .07em; text-transform: uppercase;
        font-size: 11px; text-align: center; background: #4b3926;
      }
      .gw-compare-table td {
        width: 50%; padding: 8px; font-size: 14px; line-height: 1.32; vertical-align: top; background: #19181299;
      }
      .gw-compare-table tr > * + * { border-left: 1px solid var(--line); }
      .gw-compare-table svg { display: block; height: clamp(66px, 23cqw, 100px); width: 100%; background: #fff3d6; margin-bottom: 6px; border-radius: 7px; }
      .gw-compare-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px; text-align: center; font-size: 13px; }
      .gw-compare-grid a { color: var(--gold); display: inline-block; padding: 8px 0; }
      .gw-compare-photos summary { cursor: pointer; font-size: 14px; font-weight: bold; color: var(--gold); padding: 13px 0; }
      .gw-compare-photos .gw-codex-thumb { margin-top: 6px; }
      .gw-compare-photos .gw-codex-thumb a { padding: 0; }
      .gw-compare-photos .gw-codex-credit { margin: 0; padding: 4px; background: transparent; border: 0; }
      .gw-compare-photos .gw-codex-credit a { display: inline; padding: 0; }
      .gw-codex-actions {
        position: sticky; bottom: 0; margin: 8px -8px 0;
        padding: 9px 8px 13px; background: #281f17;
        display: flex; gap: 8px; border-radius: 0 0 14px 14px;
      }
      .gw-codex-actions .gw-codex-btn {
        flex: 1 1 auto; box-sizing: border-box; display: grid; place-items: center;
        text-align: center; padding: 8px 10px; min-height: 42px; text-decoration: none;
        border-radius: 24px; font-size: 14px; font-weight: 850; cursor: pointer;
      }
      .gw-codex-btn.primary { background: var(--gold); color: #2c2118; border: 0; }
      .gw-codex-btn.secondary { color: #f9eacd; border: 1px solid #a78e64; background: #3a3023; }
      @container (max-width: 300px) {
        .gw-fieldmark-label { font-size: 12px; }
        .gw-codex-actions .gw-codex-btn { font-size: 13px; padding: 6px; }
        .gw-codex-top { gap: 9px; }
      }
    `;
    document.head.appendChild(style);
  }

  // These were assigned across whole orders or families, including unrelated lookalikes.
  const unreliableTags = new Set(["gills", "pores", "pollen_basket", "eyes_touching"]);

  function usefulNote(line) {
    if (!line || line.length > 320 || line.length < 20 || !/[.!?]$/.test(line)) return false;
    // Legacy excerpts are unreviewed. Keep them out of decisions about food or remedies.
    if (/\b(?:edib\w*|inedible|eaten by humans|safe to eat|medicinal\w*|famine foods?|herbal remed\w*)\b/i.test(line)) return false;
    if (/^(?:however,|nevertheless,|in contrast,|on the other hand,|a multitude of species)|\b(?:monophyletic|phylogenetic|taxonomists|cladistic|was reclassified)\b/i.test(line)) return false;
    if (/\b(?:genus|genera)\b/i.test(line) && /\b(?:contains?|includes?|comprises?) (?:only |just )?(?:one|two|three|four|five|six|seven|eight|nine|ten) species\b/i.test(line)) return false;
    if (/monotypic|monograph|taxonomic|synonym|first described|was originally|[ ]\.$/i.test(line)) return false;
    if (/placed in the family|is best approached by|^Close (photographs|views) of|in this codex|^The genus is placed|^The (?:type species|genus name)|^It was (?:first )?described|^This (?:article|genus is a stub)|^The (?:generic |scientific )?name |^It is (?:the only|a genus)|\[|\{\{|https?:|placeholder|see below/i.test(line)) return false;
    if (/^There (?:is|are) |^As of |^The genus was |(?:contains|includes|comprises|has) (?:about |over |around )?\d+|\d+ (?:described |known )?species/i.test(line)) return false;
    return !(/\b(?:genus|genera)\b/i.test(line) && /(?:\bfamily\b|described by|erected by|commonly known|is a genus of)/i.test(line));
  }

  // Leave the generated source batches untouched. Project only player-facing data.
  function accountFor(raw) {
    const genus = raw.genus;
    const example = window.GridWildGenusAccounts?.[genus];
    const ambiguous = Boolean(raw.notes) && genus !== "Unknown";
    const basic = { genus, common: "", family: "", fieldMarks: [], lore: [], ambiguous };
    if (ambiguous || genus === "Unknown") return basic;

    const name = raw.facts?.find((line) => line.startsWith('iNaturalist lists "') &&
      line.endsWith(`" as a common name for ${genus}.`))?.split('"')[1];
    const common = example?.common || raw.common || name || "";
    const fieldMarks = (example?.fieldMarks ?? raw.fieldMarks ?? [])
      .filter((key) => example || !unreliableTags.has(key))
      .map((key) => window.GridWildFieldMarks?.get(key)?.id || key);
    const lore = example ? [example.recognition] : (raw.lore || []).filter(usefulNote);
    return {
      ...basic, example, common, family: example?.family || (raw.family === "Unknown" ? "" : raw.family || ""),
      thumbUrl: raw.thumbUrl, fieldMarks: [...new Set(fieldMarks)], lore: [...new Set(lore)]
    };
  }

  function getRecord(genusName) {
    const genus = normalizeGenus(genusName) || "Unknown";
    return GENERA[genus] || accountFor({ genus });
  }

  function listRecords() {
    return Object.values(GENERA)
      .filter((rec) => rec.genus !== "Unknown")
      .sort((a, b) => Number(!!b.example) - Number(!!a.example) || a.genus.localeCompare(b.genus));
  }

  const monthNames = "January February March April May June July August September October November December".split(" ");

  function renderSeason(genus, months, count, local, personal = false) {
    const filter = local && window.GridWildSeasonalityFilter;
    const included = filter?.isActive?.() ? filter.activeMonthIndexes() : null;
    const visible = months.map((value, i) => included && !included.includes(i) ? null : value);
    const max = Math.max(...visible);
    const total = visible.reduce((sum, n) => sum + (n || 0), 0);
    if (!max && !count) return "";
    const peaks = visible.flatMap((n, i) => n === max ? [monthNames[i]] : []);
    const prefix = personal ? "All places" : local ? "Selected area" : "US · iNaturalist";
    const records = personal ? "saved sighting" : local ? "mapped record" : "research-grade record";
    const summary = max && peaks.length === 1
      ? `Most in ${peaks[0]} (${max.toLocaleString()})`
      : "Tap a month for counts";
    const cells = visible.map((value, i) => {
      const tint = window.GWLenses?.seasonalityMonths?.[i];
      const color = tint ? `hsl(${tint.hue} ${tint.saturation}% ${62 + (tint.lightOffset || 0)}%)` : "#e9c77d";
      const label = monthNames[i] + (value == null ? " filtered out" : ` (${value.toLocaleString()})`);
      const height = value && max ? Math.max(5, 100 * value / max) : 0;
      return `<button type="button" class="gw-month" aria-label="${label}" title="${label}" ${value == null ? "disabled" : ""}>
        <span><i style="height:${height}%;background:${color}"></i></span>${monthNames[i][0]}</button>`;
    });
    return `<section class="gw-codex-season" aria-label="${personal ? "Your saved " : ""}${esc(genus)} observations by month">
      <div class="gw-season-heading"><strong>${esc(genus)} · ${prefix}</strong>
        ${max ? `<output aria-live="polite">${summary}</output>` : ""}</div>
      ${max ? `<div class="gw-months">${cells.join("")}</div>` : ""}
      <div class="gw-season-foot">${count.toLocaleString()} ${records}${count === 1 ? "" : "s"}${max && total < count ? ` · ${total.toLocaleString()} with month data` : ""}${included ? " · Seasonal filter on" : ""}</div>
    </section>`;
  }

  function localContext(rows, history = window.GridWildAtlasHistory.peek()) {
    const local = window.GridWildGenusLocal;
    const { seen } = history;
    const area = rows && local ? local.analyze(rows, GENERA, seen) : { seen };
    return { ...area, history };
  }

  function personalNotes(genus, item) {
    const dates = item.first === item.last
      ? (item.first || "Date unavailable")
      : `First ${item.first} · Latest ${item.last}`;
    return `<details class="gw-atlas-sightings">
      <summary>Your Atlas · ${item.count.toLocaleString()} ${item.count === 1 ? "sighting" : "sightings"}
        <small>${dates}</small></summary>
      ${renderSeason(genus, item.months, item.count, false, true)}
      <div class="gw-season-foot">All years on this device. Your iNaturalist history may be incomplete.</div>
    </details>`;
  }

  function share(n, total) {
    const pct = n * 100 / total;
    return pct < 0.1 ? "&lt;0.1%" : pct.toLocaleString(undefined, { maximumFractionDigits: 1 }) + "%";
  }

  function timing(entry, area) {
    const i = entry.when;
    if (i == null) return "";
    return `${i === area.month ? "This month" : "Next month"} · ${entry.months[i].toLocaleString()} past ${monthNames[i]} records`;
  }

  function suggestion(entry, area) {
    const name = getRecord(entry.genus).common;
    const note = timing(entry, area);
    return `<button type="button" class="gw-nearby-row" data-gw-nearby="${esc(entry.genus)}">
      <span><strong>${esc(entry.genus)}</strong>${name && name !== entry.genus ? " · " + esc(name) : ""}
        ${note ? `<small>${note}</small>` : ""}</span>
      <span>${entry.count.toLocaleString()} ${entry.count === 1 ? "record" : "records"} ›</span>
    </button>`;
  }

  function nearby(area, exclude, limit) {
    const personal = area.seen.size > 0;
    const items = area.unseen.filter(e => e.genus !== exclude);
    if (!items.length) return "";
    return `<div class="gw-codex-section-title">${personal ? "Undiscovered nearby" : "Explore nearby"}</div>
      <div class="gw-season-foot">${personal
        ? "Compared with your iNaturalist sightings saved on this device, from anywhere. Your history may be incomplete."
        : area.history?.unavailable ? "Your Personal Atlas is unavailable. Showing local genera." : "Save your iNaturalist sightings on this device to compare discoveries."}</div>
      ${items.slice(0, limit).map(e => suggestion(e, area)).join("")}
      ${items.length > limit ? '<button type="button" class="gw-nearby-more" data-gw-more>Discover nearby ›</button>' : ""}`;
  }

  function localNotes(rec, area, preview) {
    if (rec.ambiguous || rec.genus === "Unknown") return "";
    const item = area.history?.byGenus.get(rec.genus);
    const entry = area.byGenus?.get(rec.genus);
    let html = "";
    if (entry) {
      html += renderSeason(rec.genus, entry.months, entry.count, true);
      html += `<div class="gw-local-share">${preview ? esc(preview) + " · " : ""}<strong>${share(entry.count, area.total)}</strong> of ${area.total.toLocaleString()} mapped records in view</div>`;
      if (entry.when != null) {
        const gap = item && !item.months[entry.when]
          ? ` · No saved ${monthNames[entry.when]} sighting yet` : "";
        html += `<div class="gw-codex-personal">${timing(entry, area)}${gap}</div>`;
      }
    }
    if (item) html += personalNotes(rec.genus, item);
    return html;
  }

  function discoveryCard(area, preview, limit, unresolved, onlyUnseen) {
    const personal = area.seen.size > 0;
    const items = personal && onlyUnseen ? area.unseen : area.entries;
    const visible = items.slice(0, limit);
    const groups = [area.month, area.next, null].map(i => {
      const picks = visible.filter(e => e.when === i);
      if (!picks.length) return "";
      const title = i == null ? "Other local records" : "Look for in " + monthNames[i];
      return `<div class="gw-codex-section-title">${title}</div>${picks.map(e => suggestion(e, area)).join("")}`;
    }).join("");
    return `<div class="gw-codex-card gw-discovery">
      <div class="gw-codex-meta">${esc(preview || "Selected area")}${window.GridWildSeasonalityFilter?.isActive?.() ? " · Seasonal filter on" : ""}</div>
      <div class="gw-codex-genus">Discover nearby</div>
      <p>${area.total.toLocaleString()} mapped records · ${area.entries.length.toLocaleString()} ${area.entries.length === 1 ? "genus" : "genera"} identified</p>
      ${unresolved ? `<p>“${esc(unresolved)}” doesn’t identify a single genus in these records.</p>` : ""}
      <div class="gw-season-foot">Counts show how often people recorded each genus. Seasonal picks have at least two local records in that month across all years.</div>
      ${area.partial ? '<p>Some map names are unavailable offline. Showing verified matches only.</p>' : ""}
      ${window.GridWildFieldLearning?.nearby(area,esc) || ""}
      ${area.entries.length ? `${personal ? `<label class="gw-local-toggle"><input type="checkbox" data-gw-unseen ${onlyUnseen ? "checked" : ""}> Undiscovered nearby (${area.unseen.length})</label>
        <div class="gw-season-foot">Compared with iNaturalist sightings saved on this device, from anywhere. Your history may be incomplete.</div>`
        : area.history?.unavailable ? '<p>Your Personal Atlas is unavailable. Showing all local genera.</p>' : '<p>Save your iNaturalist sightings on this device to compare discoveries.</p>'}
        ${groups || "<p>All listed genera appear in your saved sightings.</p>"}
        ${items.length > limit ? `<button type="button" class="gw-nearby-more" data-gw-more>Show more (${items.length - limit} more)</button>` : ""}`
        : "<p>No genus-level matches here. Try a wider selection.</p>"}
      <div class="gw-codex-actions"><button type="button" class="gw-codex-btn primary" id="gwCodexBack">Close</button></div>
    </div>`;
  }

  function activateCard(root, rec) {
    const card = root.querySelector(".gw-codex-card");
    if (!card || !rec || rec.ambiguous || rec.genus === "Unknown") return;
    card.addEventListener("click", (event) => {
      const study = event.target.closest("[data-gw-study]");
      if (study && card.classList.contains("gw-codex-card-embedded")) {
        window.GridWildDuoClassroom.open({ lessonId: study.dataset.gwStudy, onReturn() {
          if (!card.isConnected) return;
          const wrapper = card.querySelector(".gw-study-options");
          wrapper.innerHTML = window.GridWildGenusComparisons.links(rec.genus, null, esc);
        }});
        return;
      }
      const compare = event.target.closest("[data-gw-compare]");
      if (compare && card.classList.contains("gw-codex-card-embedded")) {
        open(rec.genus, { compare: compare.dataset.gwCompare.split(" ")[1] });
        return;
      }
      const month = event.target.closest(".gw-month");
      if (!month) return;
      const season = month.closest(".gw-codex-season");
      season.querySelector(".is-selected")?.classList.remove("is-selected");
      month.classList.add("is-selected");
      season.querySelector("output").textContent = month.getAttribute("aria-label");
    });
    window.GridWildCodexMedia?.activate(card, rec, renderSeason);
  }

  function renderFieldMark(mark) {
    const svg = mark.svg || mark.infoSheet?.schematic;
    const tag = mark.id && window.GridWildFieldBook ? "button" : "div";
    return `<${tag} class="gw-fieldmark" ${tag === "button" ? `type="button" data-gw-codex-mark="${esc(mark.id)}"` : ""}>
      ${svg ? `<span class="gw-fieldmark-plate" aria-hidden="true">${svg}</span>` : ""}
      <span class="gw-fieldmark-label">${esc(mark.label)}</span>
      <span class="gw-fieldmark-desc">${esc(mark.desc || mark.explanation)}</span>
    </${tag}>`;
  }

  function renderRecordCardHtml(input, options = {}) {
    const rec = typeof input === "string" ? getRecord(input) :
      input?.genus ? (input.ambiguous === undefined ? accountFor(input) : input) : getRecord("Unknown");
    const { genus, common, family, example, lore } = rec;
    const unknown = genus === "Unknown";
    const marks = rec.fieldMarks.slice(0, options.fieldMarkLimit || 3)
      .map((id) => window.GridWildFieldMarks?.get(id) || FIELD_MARKS[id]).filter(Boolean);
    const notes = options.modal ? lore : [lore[options.slideIndex || 0]].filter(Boolean);
    const area = options.modal ? options.area || localContext(options.rows) : null;
    const stats = area ? localNotes(rec, area, options.preview) : "";
    const national = !options.rows && !unknown && !rec.ambiguous && (rec.example || rec.family);
    const lookup = "https://www.inaturalist.org/taxa/search?rank=genus&q=" + encodeURIComponent(genus);
    return `
      <div class="gw-codex-card ${options.modal ? "" : "gw-codex-card-embedded"}">
        <div class="gw-codex-top">
          <div class="gw-codex-thumb">
            <svg viewBox="0 0 96 96" aria-hidden="true" fill="none" stroke="#dfbc76">
              <circle cx="48" cy="48" r="44" stroke-dasharray="1 4"/>
              <circle cx="48" cy="48" r="39"/>
              <path d="M48 4l4 9-4 7-4-7zM48 92l-4-9 4-7 4 7zM4 48l9-4 7 4-7 4zM92 48l-9 4-7-4 7-4z" fill="#dfbc76"/>
              <text x="48" y="62" text-anchor="middle" font-size="44" font-family="Georgia,serif" font-style="italic" stroke="none" fill="#ffe7af">${esc(genus[0])}</text>
            </svg>
          </div>
          <div>
            <div class="gw-codex-meta">${family ? esc(family) : "Genus Codex"}</div>
            <div class="gw-codex-genus">${esc(genus)}</div>
            ${common ? `<div class="gw-codex-common">${esc(common)}</div>` : ""}
          </div>
        </div>
        <div class="gw-codex-credit"></div>
        ${stats}
        ${unknown ? '<p>This observation has no genus identification yet.</p>' : ""}
        ${rec.ambiguous ? '<p>Several groups can share this name. Check the family on iNaturalist before comparing field marks.</p>' : ""}
        ${example ? `<div class="gw-codex-section-title">US example</div>
          <div class="gw-codex-example"><strong>${esc(example.name)}</strong> · <i>${esc(example.species)}</i></div>` : ""}
        ${notes.map((line) => `<p class="gw-codex-lore">${esc(line)}</p>`).join("")}
        ${marks.some(m => m.lane === "fungus") ? `<p class="gw-codex-lore">${esc(window.GridWildFieldMarks.fungusCaution)}</p>` : ""}
        ${marks.length ? `<div class="gw-codex-section-title">${example ? "Field marks for this example" : "Features to compare"}</div>
          <div class="gw-fieldmark-grid">${marks.map(renderFieldMark).join("")}</div>` : ""}
        ${example ? `<div class="gw-codex-fact">${esc(example.fieldTip)}
          <a href="${esc(example.source)}" target="_blank" rel="noopener noreferrer">Species reference ↗</a></div>` : ""}
        ${example ? `<div class="gw-study-options">${window.GridWildGenusComparisons?.links(genus, area, esc) || ""}</div>` : ""}
        ${area?.entries?.length ? nearby(area, genus, 3) : ""}
        ${national ? '<div data-gw-us-season></div>' : ""}
        <div class="gw-codex-actions">
          ${options.canGoBack ? '<button type="button" class="gw-codex-btn secondary" data-gw-previous>‹ Back</button>' : ""}
          ${unknown ? "" : `<a class="gw-codex-btn secondary" href="${esc(lookup)}" target="_blank" rel="noopener noreferrer">Find on iNaturalist ↗</a>`}
          ${options.modal ? '<button type="button" class="gw-codex-btn primary" id="gwCodexBack">Close</button>' : ""}
        </div>
      </div>`;
  }

  async function open(genusName, opts = {}) {
    injectStyles();
    const local = opts.rows && window.GridWildGenusLocal;
    const loading = loadGenusCodex().catch(err => console.warn("GridWild Genus Codex unavailable", err));
    await Promise.all([loading, local && local.ready()]);
    const history = await window.GridWildAtlasHistory.read();
    if (opts.current && !opts.current()) return;
    const area = localContext(opts.rows, history);
    const unresolved = !opts.discover && area.labels?.get(genusName) === "" ? genusName : "";
    const root = document.createElement("div");
    root.className = "gw-codex-backdrop";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    const previous = document.activeElement;
    const stack = [];
    let current = local && (opts.discover || unresolved) ? null : area.labels?.get(genusName) || genusName;
    let limit = 8;
    let onlyUnseen = area.unseen?.length > 0;
    const comparisons = window.GridWildGenusComparisons;
    let library = !!opts.comparisons;
    const pairFilter = {};
    let pair = null;
    if (opts.compare && comparisons?.find(current, opts.compare)) {
      stack.push({ current, scroll: 0, library, pair });
      pair = [current, opts.compare];
    }

    function show(scroll = 0, expanded = false) {
      if (pair) {
        root.setAttribute("aria-label", "Compare " + pair.join(" and "));
        root.innerHTML = comparisons.render(pair, area, opts.preview, esc);
        comparisons.activate(root);
      } else if (library) {
        root.setAttribute("aria-label", "Lookalikes");
        root.innerHTML = comparisons.library(esc, pairFilter);
      } else {
        const rec = current ? getRecord(current) : null;
        root.setAttribute("aria-label", rec?.genus || "Discover nearby");
        root.innerHTML = rec
          ? renderRecordCardHtml(rec, { ...opts, area, modal: true, canGoBack: stack.length > 0 })
          : discoveryCard(area, opts.preview, limit, unresolved, onlyUnseen);
        if (rec) activateCard(root, rec);
      }
      const more = root.querySelector(".gw-learn-nearby details");
      if (more && expanded) more.open = true;
      root.querySelector(".gw-codex-card").scrollTop = scroll;
      root.querySelector("#gwCodexBack").focus({ preventScroll: true });
    }

    function close() {
      window.removeEventListener("gwRecentINatUpdated", refreshHistory);
      window.removeEventListener("gwINatAuthChanged", refreshHistory);
      window.removeEventListener("gwAccountChanged", close);
      window.removeEventListener("gwINatDisconnected", close);
      root.remove();
      previous?.focus?.({ preventScroll: true });
    }
    let historyRequest = 0;
    async function refreshHistory(event) {
      const ticket = ++historyRequest;
      const next = await window.GridWildAtlasHistory.read();
      if (!root.isConnected || ticket !== historyRequest) return;
      if (event && next === area.history) return;
      area.history = next;
      area.seen = next.seen;
      if (area.entries) area.unseen = area.entries.filter(e => !area.seen.has(e.genus));
      if (!pair && !library) {
        const details = root.querySelector(".gw-atlas-sightings")?.open;
        show(root.querySelector(".gw-codex-card").scrollTop, root.querySelector(".gw-learn-nearby details")?.open);
        if (details) root.querySelector(".gw-atlas-sightings")?.setAttribute("open", "");
      }
    }
    root.addEventListener("change", (evt) => {
      if (library && evt.target.matches("[data-pair-filter]")) {
        const key = evt.target.dataset.pairFilter;
        pairFilter[key] = evt.target.value;
        show();
        root.querySelector(`[data-pair-filter="${key}"]`).focus({preventScroll:true});
        return;
      }
      if (!evt.target.matches("[data-gw-unseen]")) return;
      onlyUnseen = evt.target.checked;
      limit = 8;
      show();
      root.querySelector("[data-gw-unseen]").focus({ preventScroll: true });
    });
    root.addEventListener("click", (evt) => {
      if (evt.target === root || evt.target.closest("#gwCodexBack")) return close();
      const link = evt.target.closest("[data-gw-nearby]");
      const compare = evt.target.closest("[data-gw-compare]");
      const scroll = root.querySelector(".gw-codex-card").scrollTop;
      const study = evt.target.closest("[data-gw-study]");
      if (study) {
        const expanded = root.querySelector(".gw-learn-nearby details")?.open;
        window.GridWildDuoClassroom.open({ lessonId: study.dataset.gwStudy, onReturn() {
          if (root.isConnected) show(scroll, expanded);
        }});
      } else if (link || compare) {
        stack.push({ current, scroll, library, pair });
        library = false;
        pair = compare ? compare.dataset.gwCompare.split(" ") : null;
        if (link) current = link.dataset.gwNearby;
        show();
      } else if (evt.target.closest("[data-gw-previous]")) {
        const last = stack.pop();
        ({ current, library, pair } = last);
        show(last.scroll);
      } else if (evt.target.closest("[data-gw-more]")) {
        if (current) {
          stack.length = 0;
          current = null;
          show();
        } else {
          limit += 12;
          show(scroll);
        }
      }
      const mark = evt.target.closest("[data-gw-codex-mark]");
      if (mark) {
        close();
        window.GridWildFieldBook.openMark(mark.dataset.gwCodexMark);
      }
    });
    root.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") {
        evt.stopPropagation();
        close();
      }
    });
    document.body.appendChild(root);
    show();
    if (root.querySelector("[data-gw-study]")) {
      const duo = window.GridWildDuoClassroom;
      const before = JSON.stringify(duo.getFieldProgress());
      duo.syncForGuide()?.then(() => {
        if (root.isConnected && before !== JSON.stringify(duo.getFieldProgress())) refreshHistory();
      });
    }
    window.addEventListener("gwRecentINatUpdated", refreshHistory);
    window.addEventListener("gwINatAuthChanged", refreshHistory);
    window.addEventListener("gwAccountChanged", close);
    window.addEventListener("gwINatDisconnected", close);
  }

  function openFromTaxonName(name) {
    const genus = extractGenusFromTaxonName(name);
    return open(genus);
  }

  function normalizeGenus(s) {
    return (
      String(s || "")
        .trim()
        .replace(/[^A-Za-z]/g, " ")
        .split(/\s+/)
        .filter(Boolean)[0] || ""
    );
  }

  function extractGenusFromTaxonName(s) {
    const raw = String(s || "").trim();

    // Handles "House Sparrow (Passer domesticus)".
    const paren = raw.match(/\(([A-Z][a-z]+)\s+[a-z-]+\)/);
    if (paren) return paren[1];

    // Handles "Passer domesticus".
    const binomial = raw.match(/\b([A-Z][a-z]+)\s+[a-z-]+\b/);
    if (binomial) return binomial[1];

    // Handles already-genus display names.
    return normalizeGenus(raw);
  }

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  // ---------------------------------------------------------------------------
  // Tiny reusable lithograph-ish SVG generators
  // ---------------------------------------------------------------------------

  function plateSvg(inner) {
    return `
      <svg viewBox="0 0 120 70" xmlns="http://www.w3.org/2000/svg">
        <rect x="0" y="0" width="120" height="70" fill="#fff7df"/>
        <g stroke="#1d1a14" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round">
          ${inner}
        </g>
        <path d="M91 14 l14 0 l-4 -4 M105 14 l-4 4" stroke="#9b2f20" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      </svg>
    `;
  }

  function leafSvg(type) {
    if (type === "serrated") {
      return plateSvg(`<path d="M59 59 C26 45 24 21 58 8 C94 21 91 45 59 59 Z"/>
        <path d="M59 58 L59 10"/>
        <path d="M58 11 L50 19 L61 18 L48 27 L63 26 L47 36 L65 35 L50 45 L61 43"/>`);
    }
    if (type === "palmate") {
      return plateSvg(`<path d="M60 58 L60 35 M60 35 L35 20 M60 35 L46 9 M60 35 L60 7 M60 35 L75 9 M60 35 L86 20"/>
        <path d="M60 57 C28 37 36 13 47 18 C49 3 57 7 60 18 C64 7 72 3 74 18 C87 13 94 37 60 57 Z"/>`);
    }
    if (type === "compound") {
      return plateSvg(`<path d="M60 62 L60 10"/>
        <ellipse cx="44" cy="23" rx="10" ry="16"/>
        <ellipse cx="76" cy="23" rx="10" ry="16"/>
        <ellipse cx="42" cy="43" rx="10" ry="16"/>
        <ellipse cx="78" cy="43" rx="10" ry="16"/>
        <ellipse cx="60" cy="14" rx="9" ry="14"/>`);
    }
    return plateSvg(`<path d="M59 59 C25 42 27 18 58 8 C93 18 94 42 59 59 Z"/>
      <path d="M59 58 L59 10"/>
      <path d="M59 33 C45 29 37 24 30 17 M59 33 C73 29 81 24 88 17"/>`);
  }

  function stemSvg(type) {
    if (type === "opposite") {
      return plateSvg(`<path d="M60 62 L60 8"/>
        <ellipse cx="42" cy="22" rx="15" ry="8" transform="rotate(-25 42 22)"/>
        <ellipse cx="78" cy="22" rx="15" ry="8" transform="rotate(25 78 22)"/>
        <ellipse cx="40" cy="43" rx="15" ry="8" transform="rotate(-25 40 43)"/>
        <ellipse cx="80" cy="43" rx="15" ry="8" transform="rotate(25 80 43)"/>`);
    }
    return plateSvg(`<path d="M60 62 L60 8"/>
      <ellipse cx="42" cy="22" rx="15" ry="8" transform="rotate(-25 42 22)"/>
      <ellipse cx="80" cy="35" rx="15" ry="8" transform="rotate(25 80 35)"/>
      <ellipse cx="42" cy="49" rx="15" ry="8" transform="rotate(-25 42 49)"/>`);
  }

  function acornSvg() {
    return plateSvg(`<path d="M40 25 C45 10 76 10 81 25 C76 34 45 34 40 25 Z"/>
      <path d="M46 30 C45 49 54 61 61 61 C70 61 78 49 75 30"/>
      <path d="M49 24 l7 -5 l7 5 l7 -5 l7 5"/>
      <path d="M61 14 C61 10 63 7 67 6"/>`);
  }

  function samaraSvg() {
    return plateSvg(`<path d="M58 39 C26 31 20 14 31 9 C46 5 56 22 62 37"/>
      <path d="M62 37 C87 19 105 19 105 34 C104 48 80 48 63 40"/>
      <circle cx="62" cy="39" r="5"/>`);
  }

  function birdBillSvg(type) {
    if (type === "hooked") {
      return plateSvg(`<path d="M31 40 C48 18 78 19 91 34"/>
        <path d="M74 29 C95 28 102 38 87 47"/>
        <circle cx="55" cy="28" r="3"/>`);
    }
    return plateSvg(`<path d="M30 42 C47 20 75 22 88 42 Z"/>
      <path d="M88 42 L108 35 L88 30"/>
      <circle cx="55" cy="30" r="3"/>`);
  }

  function insectSvg(type) {
    if (type === "waist") {
      return plateSvg(`<ellipse cx="37" cy="36" rx="17" ry="13"/>
        <ellipse cx="80" cy="36" rx="23" ry="16"/>
        <path d="M53 36 C60 32 61 40 66 36"/>
        <path d="M42 24 L34 9 M42 48 L34 62 M80 20 L96 8 M82 52 L99 63"/>`);
    }
    if (type === "elytra") {
      return plateSvg(`<ellipse cx="60" cy="36" rx="30" ry="24"/>
        <path d="M60 13 L60 59"/>
        <path d="M42 30 h7 M72 30 h7 M43 45 h7 M72 45 h7"/>`);
    }
    if (type === "halteres") {
      return plateSvg(`<ellipse cx="55" cy="35" rx="22" ry="10"/>
        <path d="M45 30 C20 12 16 38 43 36"/>
        <path d="M65 30 C95 12 98 38 68 36"/>
        <path d="M78 42 l14 9 M92 51 m-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0"/>`);
    }
    if (type === "proboscis") {
      return plateSvg(`<ellipse cx="53" cy="34" rx="17" ry="10"/>
        <path d="M65 36 C78 45 86 50 100 47"/>
        <path d="M42 28 C16 8 11 40 39 36"/>
        <path d="M58 28 C85 8 91 40 61 36"/>`);
    }
    return plateSvg(`<ellipse cx="60" cy="36" rx="27" ry="18"/>
      <path d="M35 24 L20 12 M35 48 L20 61 M60 18 L60 6 M82 24 L100 12 M82 48 L100 61"/>
      <path d="M38 24 q22 -18 44 0 M38 48 q22 18 44 0"/>`);
  }

  function dragonflySvg(type) {
    if (type === "eyes") {
      return plateSvg(`<circle cx="52" cy="25" r="14"/><circle cx="68" cy="25" r="14"/>
        <path d="M60 37 L60 62"/>
        <path d="M55 39 C27 18 17 50 55 46 M65 39 C93 18 103 50 65 46"/>`);
    }
    return plateSvg(`<circle cx="60" cy="18" r="8"/>
      <path d="M60 26 C57 39 57 50 60 63 C63 50 63 39 60 26 Z"/>
      <path d="M55 28 C24 8 13 42 54 39 M65 28 C96 8 107 42 66 39"/>`);
  }

  function mushroomSvg(type) {
    if (type === "gills") {
      return plateSvg(`<path d="M30 31 C40 9 82 9 92 31 Z"/>
        <path d="M43 31 L37 44 M51 31 L48 47 M60 31 L60 48 M69 31 L72 47 M78 31 L84 44"/>
        <path d="M54 31 C53 43 50 53 43 61 H77 C70 53 67 43 66 31"/>`);
    }
    if (type === "pores") {
      return plateSvg(`<path d="M30 31 C40 9 82 9 92 31 Z"/>
        <path d="M33 32 H89"/>
        <circle cx="47" cy="38" r="2"/><circle cx="58" cy="39" r="2"/><circle cx="69" cy="38" r="2"/><circle cx="80" cy="39" r="2"/>
        <path d="M54 32 C53 43 50 53 43 61 H77 C70 53 67 43 66 32"/>`);
    }
    return plateSvg(`<path d="M30 31 C40 9 82 9 92 31 Z"/>
      <path d="M54 31 C53 43 50 53 43 61 H77 C70 53 67 43 66 31"/>`);
  }

  function simpleIconSvg(symbol, label) {
    return `
      <svg viewBox="0 0 120 70" xmlns="http://www.w3.org/2000/svg">
        <rect width="120" height="70" fill="#fff7df"/>
        <text x="60" y="42" text-anchor="middle" font-size="34" font-weight="900" fill="#1d1a14">${esc(symbol)}</text>
        <text x="60" y="61" text-anchor="middle" font-size="10" fill="#1d1a14">${esc(label)}</text>
      </svg>
    `;
  }

  window.GridWildGenusCodex = {
    open,
    openFromTaxonName,
    load: loadGenusCodex,
    getRecord,
    listRecords,
    activateCard,
    renderRecordCardHtml,
    renderFieldMarkHtml: renderFieldMark,
    ensureStyles: injectStyles,
    genera: GENERA,
    fieldMarks: FIELD_MARKS
  };

  // Intentionally lazy-loaded. The Codex JSON batches are large, so defer them
  // until the user actually opens a Codex view.
})();
