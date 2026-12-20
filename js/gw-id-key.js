// The key compares observations with documented examples. Absence from the
// catalog is unknown. Only explicit contrary evidence counts against a match.
(function () {
  const lanes = {
    plant: ["Plants", "opposite_leaves"],
    bird: ["Birds", "bird_crest"],
    insect: ["Insects", "hairy_body"],
    spider: ["Spiders", "orb_web"],
    fungus: ["Fungi", "gills_present"],
    mammal: ["Mammals", "mammal_tail"],
    herp: ["Reptiles & amphibians", "frog_folds"]
  };

  // These general topics are useful for study but not diagnostic by themselves.
  const topics = new Set(
    (
      "tree_bark_texture number_of_petals spikelet_arrangement cap_shape " +
      "body_color_pattern antennae_length wing_venation_pattern mammal_tail mammal_ears bird_neck " +
      "bird_face bird_bill_shape bird_breast_color bird_wing_pattern bird_tail_pattern bird_bill_length fruiting_body"
    ).split(" ")
  );

  // Specific states drawn from the named examples and the lookalike pairs.
  // They must never be generalized to every species within a genus.
  const details = {
    bushy: ["mammal", "Long, bushy tail", "mammal_tail", "Sciurus"],
    flag: ["mammal", "Upright white flag", "key_flag", "Odocoileus"],
    tuft: ["mammal", "Short white puff", "key_tuft", "Sylvilagus"],
    dagger: ["bird", "Long, pointed bill", "bird_neck", "Ardea"],
    flat: ["bird", "Broad, flat bill", "bird_bill_shape", "Anas"],
    eyebrow: ["bird", "Pale eyebrow", "compare_sparrow", "Passer"],
    crown: ["bird", "Striped crown", "compare_crown", "Zonotrichia"],
    rust: ["bird", "Rusty orange breast", "bird_breast_color", "Turdus Sialia"],
    folded: ["bird", "Long folded neck", "bird_neck", "Ardea"],
    barred: ["bird", "Blue wings with bars", "bird_wing_pattern", "Cyanocitta"],
    fuzzy: ["insect", "Furry, round abdomen", "compare_bumble", "Bombus"],
    bands: ["insect", "Tapered, banded abdomen", "hairy_body", "Apis"],
    varnish: ["fungus", "Shiny red-brown shelf", "compare_varnish", "Ganoderma"],
    stripes: ["fungus", "Thin, banded fans", "compare_tail", "Trametes"],
    pits: ["fungus", "Honeycomb cap", "key_morel", "Morchella"],
    button: ["plant", "Dark, raised button", "compare_susan", "Rudbeckia"],
    disk: ["plant", "Broad dark disk", "compare_sunflower", "Helianthus"],
    spiky: ["plant", "Spiky orange cone", "compare_coneflower", "Echinacea"],
    fringe: ["plant", "Fine white or pink fringe", "compare_fleabane", "Erigeron"],
    purple: ["plant", "Purple rays, yellow center", "compare_aster", "Symphyotrichum"],
    chevron: ["plant", "Pale chevron", "compare_clover", "Trifolium"],
    notch: ["plant", "Heart-shaped leaflets", "compare_sorrel", "Oxalis"]
  };
  // Extra traits already described in the named examples and pair comparisons.
  const exampleTraits = {
    Acer: ["lobed_leaf"],
    Platanus: ["lobed_leaf"],
    Carya: ["alternate_leaves"],
    Viburnum: ["berry_like_fruit"],
    Rudbeckia: ["alternate_leaves"],
    Helianthus: ["opposite_leaves", "alternate_leaves"]
  };
  const questions = {
    plant: [
      [
        "Which flower detail fits?",
        "white_four white_five yellow_five blue_five purple_four three_petals notched_petals flower_spur"
      ],
      [
        "What stands out on a frond or branch?",
        "fern_frond edge_sori single_needles forked_bracts ribbed_cactus"
      ],
      ["How do the leaves meet the stem?", "opposite_leaves alternate_leaves whorled_leaves"],
      [
        "What shape is a whole leaf?",
        "lobed_leaf pinnately_compound_leaf trifoliate_leaf heart_shaped_leaf palmately_compound_leaf linear_leaf"
      ],
      [
        "What stands out along a leaf edge?",
        "serrated_toothed_margin smooth_leaf_margin spiny_margin wavy_margin double_toothed_margin rolled_under_margin"
      ],
      [
        "Which fruit or seed do you see?",
        "winged_seed_samara acorn_nut pod_legume berry_like_fruit aggregate_fruit milkweed_style_silky_seeds"
      ],
      [
        "What does the flower look like?",
        "daisy_like_composite_flower tubular_flower bell_shaped_flower pea_shaped_flower showy_bracts_versus_true_petals prominent_stamens"
      ],
      [
        "How are the flowers clustered?",
        "umbel_flower_cluster spike_flower_cluster raceme_flower_cluster panicle_flower_cluster catkin"
      ],
      [
        "How does the plant grow?",
        "rosette_growth_form mat_forming_creeping_habit tendril_climbing_habit"
      ],
      [
        "What do you see on the blade?",
        "palmate_veins parallel_veins silvery_underside rough_sandpapery_leaf_surface deeply_divided_leaf notched_leaf_tip"
      ],
      ["Do you see needles, scales or cones?", "needle_bundle_number scale_like_leaf cone"],
      ["What shape are the cactus stems?", "cactus_pads cactus_stems"],
      [
        "Which flower head looks closest?",
        "button disk spiky fringe purple",
        "daisy_like_composite_flower"
      ],
      ["What stands out on the three leaflets?", "chevron notch", "trifoliate_leaf"]
    ],
    bird: [
      ["What stands out on a soaring bird?", "vulture_tip vulture_edge"],
      ["Which owl silhouette fits?", "owl_tufts owl_round"],
      ["Which bill profile is closest?", "conical_bill hooked_bill dagger flat"],
      [
        "What stands out on the head?",
        "bird_crest eyebrow crown black_bib white_cheek wood_duck_crest"
      ],
      ["Which plumage clue can you see?", "streaked_breast rust barred"],
      ["What stands out in the silhouette?", "short_tail folded"]
    ],
    spider: [
      ["What shape can you see?", "spider_eyes spider_jump spider_round"],
      ["What does the silk look like?", "orb_web zigzag_silk"]
    ],
    insect: [
      [
        "What stands out on the wings or legs?",
        "folded_wings clear_wings wing_eyes viceroy_line seven_spots grasping_legs leaf_legs"
      ],
      [
        "What do you see on the body?",
        "hard_wing_covers_elytra scaly_wings hairy_body wasp_waist elongated_abdomen"
      ],
      [
        "Which wing clue is visible?",
        "wing_spots_bands beetle_elytra_meeting_in_straight_line dragonfly_wings_held_open fly_halteres"
      ],
      [
        "Which detail can you see up close?",
        "pollen_baskets jumping_hind_legs eyes_meeting_on_top_of_head"
      ],
      ["Look behind the wings. Which outline fits?", "fuzzy bands", "hairy_body pollen_baskets"]
    ],
    fungus: [
      ["What is under the cap?", "gills_present pores_instead_of_gills blunt_ridges smooth_shelf"],
      ["Do the gills run down the stalk?", "gills_decurrent_down_stalk", "gills_present"],
      ["What stands out in the shape?", "shelf_bracket_fungus_form pits puffball"],
      ["What do you see on the stalk?", "ring_on_stalk volva_cup_at_base"],
      [
        "How does the shelf look from above?",
        "varnish stripes",
        "shelf_bracket_fungus_form pores_instead_of_gills"
      ]
    ],
    mammal: [
      ["Which tail looks closest?", "bushy flag tuft fox_white fox_black"],
      ["Do you see stripes on the back?", "chip_stripes"]
    ],
    herp: [
      ["What pattern can you see?", "snake_stripe snake_bands turtle_rim slider_patch back_cross"],
      ["Which outline fits?", "turtle_shell toe_pads salamander_tail"],
      [
        "What stands out on the skin or head?",
        "frog_folds frog_ear toad_glands keeled_scales dewlap"
      ]
    ]
  };
  // Only alternatives that conflict on the same view of the same structure.
  const exclusive = [
    ["vulture_tip", "vulture_edge"],
    ["fox_white", "fox_black"],
    ["smooth_shelf", "pores_instead_of_gills", "gills_present", "blunt_ridges"],
    ["white_five", "white_four", "three_petals"],
    ["gills_decurrent_down_stalk", "pores_instead_of_gills"],
    ["conical_bill", "hooked_bill", "dagger", "flat"],
    ["cactus_stems", "cactus_pads"],
    ["bushy", "flag", "tuft"],
    ["fuzzy", "bands"],
    ["varnish", "stripes"],
    ["button", "disk", "spiky", "fringe", "purple"]
  ];

  function build(records) {
    const marks = window.GridWildFieldMarks;
    const clues = new Map(marks.list().map((m) => [m.id, { ...m, art: m.id, linked: 0 }]));
    for (const [id, [lane, label, art]] of Object.entries(details)) {
      clues.set(id, {
        id,
        lane,
        label,
        art,
        linked: 0,
        category: "examples",
        categoryLabel: "Example details"
      });
    }
    const accounts = records.map((rec) => {
      const ids = new Set(
        rec.fieldMarks.map((k) => marks.canonicalId(k)).filter((k) => clues.has(k))
      );
      const lane = clues.get(ids.values().next().value)?.lane;
      if (rec.example) {
        for (const id of exampleTraits[rec.genus] || []) ids.add(id);
        for (const [id, detail] of Object.entries(details)) {
          if (detail[3].split(" ").includes(rec.genus)) ids.add(id);
        }
      }
      for (const id of ids) if (!topics.has(id)) clues.get(id).linked++;
      return { rec, lane, ids };
    });
    return { clues, accounts };
  }

  function rank(index, lane, answers, area, subset) {
    const evidence = [...answers].filter(([id]) => index.clues.get(id)?.linked);
    const list = [];
    for (const { rec, ids, lane: group } of index.accounts) {
      if (subset && !subset.has(rec.genus)) continue;
      if (lane && group !== lane && (!subset || group)) continue;
      if (!lane && !group && !subset) continue;
      const matches = [],
        conflicts = [],
        unknown = [];
      for (const [id, yes] of evidence) {
        const contrary = exclusive.some((set) => set.includes(id) && set.some((k) => ids.has(k)));
        if (ids.has(id)) (yes ? matches : conflicts).push(id);
        else if (contrary) (yes ? conflicts : matches).push(id);
        else unknown.push(id);
      }
      const count = area?.byGenus.get(rec.genus)?.count || 0;
      list.push({ rec, ids, count, matches, conflicts, unknown });
    }
    // No probability estimates. Local frequency only breaks ties in evidence.
    return list.sort(
      (a, b) =>
        a.conflicts.length - b.conflicts.length ||
        b.matches.length - a.matches.length ||
        b.count - a.count ||
        Number(!!b.rec.example) - Number(!!a.rec.example) ||
        a.rec.genus.localeCompare(b.rec.genus)
    );
  }

  function next(lane, answers, skipped, ranked) {
    const leaders = ranked.filter(
      (row) => !row.conflicts.length && row.matches.length === ranked[0]?.matches.length
    );
    const pool = leaders.filter((row) => row.rec.example);
    let best = null;
    for (const [id, [title, raw, requires]] of (questions[lane] || []).entries()) {
      const choices = raw.split(" ");
      if (skipped.has(id) || choices.some((k) => answers.get(k))) continue;
      if (requires && !requires.split(" ").some((k) => answers.get(k))) continue;
      const options = choices.filter((k) => !answers.has(k));
      if (!options.length) continue;
      const hits = options.map((k) => pool.filter((row) => row.ids.has(k)).length);
      if (!hits.some(Boolean) && ranked[0]?.matches.length) continue;
      const score =
        (requires ? 1000 : 0) + hits.filter(Boolean).length * 10 + hits.reduce((a, b) => a + b, 0);
      if (!best || score > best.score) best = { id, title, options, score };
      if (!answers.size && !skipped.size) break;
    }
    return best;
  }
  const esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  let session = null;

  function close() {
    if (!session) return;
    const { root, previous } = session;
    session = null;
    root.remove();
    previous?.focus?.({ preventScroll: true });
  }

  function portrait(id) {
    return (
      window.GridWildFieldPlates?.get(id) ||
      window.GridWildFieldMarks?.get(id)?.infoSheet?.schematic ||
      ""
    );
  }

  function tile(attr, id, label, art, status = "") {
    return `<button type="button" class="gik-tile" data-${attr}="${esc(id)}">
      <span aria-hidden="true">${portrait(art)}</span>${esc(label)}${status ? `<b>${status}</b>` : ""}</button>`;
  }

  function initial() {
    return {
      lane: "",
      answers: new Map(),
      skipped: new Set(),
      tab: "Guide",
      focus: "",
      query: "",
      markQuery: "",
      category: "",
      limit: 6,
      markLimit: 12,
      bucket: ""
    };
  }

  async function open({ rows, preview = "", study, search } = {}) {
    close();
    const root = document.createElement("div");
    root.className = "gw-id-key";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Identification key");
    const s = (session = {
      root,
      previous: document.activeElement,
      rows,
      preview,
      study,
      search,
      ...initial()
    });
    root.innerHTML = `<section class="gik-window">
      <header><div><small>${esc(rows ? preview || "Selected area" : "US guide")}</small><h2>Identification key</h2></div>
        <button type="button" data-action="reset">Reset</button>
        <button type="button" data-action="close" aria-label="Close identification key">×</button></header>
      <div class="gik-scroll"><p>Opening field guide…</p></div></section>`;
    s.body = root.querySelector(".gik-scroll");
    document.body.append(root);
    root.querySelector("[data-action=close]").focus({ preventScroll: true });
    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
      if (e.key === "Tab") {
        const els = root.querySelectorAll("button:not(:disabled),input,select");
        if (e.shiftKey && e.target === els[0]) {
          e.preventDefault();
          els[els.length - 1].focus();
        } else if (!e.shiftKey && e.target === els[els.length - 1]) {
          e.preventDefault();
          els[0].focus();
        }
      }
    });
    root.addEventListener("click", (e) => {
      if (e.target === root) return close();
      const button = e.target.closest("button");
      if (!button) return;
      e.stopPropagation();
      act(s, button.dataset);
    });
    root.addEventListener("input", (e) => {
      if (!e.target.dataset.query) return;
      s[e.target.dataset.query] = e.target.value;
      s.limit = 6;
      s.markLimit = 12;
      s.bucket = "";
      if (s.tab === "All marks") root.querySelector(".gik-picker").innerHTML = picker(s);
      else root.querySelector(".gik-results").innerHTML = results(s, ranked(s));
    });
    root.addEventListener("change", (e) => {
      if (!e.target.matches("[data-category]")) return;
      s.category = e.target.value;
      s.markLimit = 12;
      root.querySelector(".gik-picker").innerHTML = picker(s);
    });
    try {
      const codex = window.GridWildGenusCodex;
      const local = window.GridWildGenusLocal;
      await Promise.all([codex.load(), rows && local.ready()]);
      if (session !== s) return;
      s.records = codex.listRecords();
      s.index = build(s.records);
      if (rows) s.area = local.analyze(rows, codex.genera, new Map());
      render(s);
    } catch (error) {
      if (session !== s) return;
      console.warn("Could not open identification key", error);
      s.body.innerHTML =
        '<p>Field guide unavailable. Check your connection and try again.</p><button type="button" data-action="retry">Retry</button>';
    }
  }

  function evidence(s) {
    if (!s.lane && !s.answers.size && !s.skipped.size) return "";
    const tags = [...s.answers].map(([k, yes]) => {
      const clue = s.index.clues.get(k);
      const prefix = clue.linked ? "" : "Note · ";
      return `<button type="button" data-remove="${k}" class="${yes ? "seen" : "out"}"
        aria-label="Remove ${esc(clue.label)}">${prefix}${yes ? "" : "No "}${esc(clue.label)} ×</button>`;
    });
    return `<div class="gik-tags">
      ${s.lane ? `<button type="button" data-action="group">${lanes[s.lane][0]} ×</button>` : ""}
      ${tags.join("")}
      ${s.last ? '<button type="button" data-action="undo">↶ Undo</button>' : ""}
    </div>`;
  }

  function guide(s, list) {
    if (!s.lane)
      return `<h3>What are you looking at?</h3>
      <div class="gik-grid">${Object.entries(lanes)
        .map(([id, [label, art]]) => tile("lane", id, label, art))
        .join("")}</div>
      <p>Unsure of the group? Start with a field mark or search the full guide.</p>`;
    const q = next(s.lane, s.answers, s.skipped, list);
    s.question = q?.id;
    if (!q)
      return `<p>No more guided questions for these clues. Compare the suggestions below or pick another field mark.</p>
      <button type="button" data-tab="All marks">Browse all marks</button>`;
    if (q.options.length === 1) {
      const clue = s.index.clues.get(q.options[0]);
      return `<h3>${esc(q.title)}</h3><div class="gik-detail">
        <span aria-hidden="true">${portrait(clue.art)}</span><div><strong>${esc(clue.label)}</strong>
        ${clue.explanation ? `<p>${esc(clue.explanation)}</p>` : ""}</div></div>
        <div class="gik-buttons"><button type="button" data-answer="${clue.id}">Seen</button>
        <button type="button" data-out="${clue.id}">Ruled out</button>
        <button type="button" data-action="skip">Not sure · Skip</button></div>`;
    }
    return `<h3>${esc(q.title)}</h3>
      <div class="gik-grid ${q.options.length === 2 ? "two" : ""}">${q.options
        .map((k) => {
          const clue = s.index.clues.get(k);
          return tile("answer", k, clue.label, clue.art);
        })
        .join("")}</div>
      <div class="gik-step"><span>Pick one clue you can see.</span>
        <button type="button" data-action="skip">Not sure · Skip ›</button></div>`;
  }

  function picker(s) {
    const q = s.markQuery.toLowerCase().trim();
    const options = [...s.index.clues.values()]
      .filter(
        (c) =>
          (!s.category || s.category === c.lane) &&
          [c.label, c.id.replaceAll("_", " "), c.categoryLabel, ...(c.aliases || [])].some((t) =>
            t?.toLowerCase().includes(q)
          )
      )
      .sort((a, b) => Number(!!b.linked) - Number(!!a.linked) || a.label.localeCompare(b.label));
    return `<div class="gik-grid">${options
      .slice(0, s.markLimit)
      .map((c) =>
        tile(
          "mark",
          c.id,
          c.label,
          c.art,
          s.answers.has(c.id)
            ? s.answers.get(c.id)
              ? "Seen"
              : "Ruled out"
            : c.linked
              ? ""
              : "Notes only"
        )
      )
      .join("")}</div>
      ${options.length === 0 ? "<p>No marks found. Try a different term or group.</p>" : ""}
      ${options.length > s.markLimit ? `<button type="button" class="gik-more" data-action="moreMarks">More marks · ${options.length - s.markLimit} left</button>` : ""}`;
  }

  function browse(s) {
    const clue = s.index.clues.get(s.focus);
    if (clue) {
      return `<button type="button" data-action="marks">‹ All marks</button>
        <div class="gik-detail"><span aria-hidden="true">${portrait(clue.art)}</span><div>
        <h3>${esc(clue.label)}</h3>${clue.explanation ? `<p>${esc(clue.explanation)}</p>` : ""}</div></div>
        ${!clue.linked ? "<p>This mark is for notes only. No specific trait is linked to a candidate yet.</p>" : ""}
        ${s.lane && lanes[clue.lane] && s.lane !== clue.lane ? `<p>Choosing this mark starts a new ${lanes[clue.lane][0]} key and clears your previous clues.</p>` : ""}
        <div class="gik-buttons">
        <button type="button" data-answer="${clue.id}">Seen</button>
          <button type="button" data-out="${clue.id}">Ruled out</button>
          <button type="button" data-remove="${clue.id}">Unsure</button></div>`;
    }
    return `<div class="gik-search">
      <input type="search" data-query="markQuery" aria-label="Search field marks" placeholder="Search field marks" value="${esc(s.markQuery)}">
      <select aria-label="Filter field marks by group" data-category>
        <option value="">All groups</option>
        ${Object.entries({ ...lanes, cryptogam: ["Ferns, mosses & lichens"] })
          .map(
            ([id, [name]]) =>
              `<option value="${id}" ${s.category === id ? "selected" : ""}>${name}</option>`
          )
          .join("")}
      </select></div>
      <div class="gik-picker">${picker(s)}</div>`;
  }
  function ranked(s) {
    let subset;
    if (s.tab === "Search" && s.query.trim()) {
      subset = new Set(
        s
          .search({ records: s.records, selectedFeatureKeys: [], keyQuery: s.query }, Infinity)
          .map((r) => r.genus)
      );
    }
    return rank(s.index, s.lane, s.answers, s.area, subset);
  }

  function result(s, row) {
    const { rec, count, matches, conflicts, unknown } = row;
    const names = (ids) =>
      ids.map((id) => (s.answers.get(id) ? "" : "No ") + s.index.clues.get(id).label).join(", ");
    const pair = window.GridWildGenusComparisons?.matches(rec.genus, s.area)[0];
    return `<article class="gik-result">
      <div><strong>${esc(rec.genus)}</strong>${rec.example?.name || rec.common ? " · " + esc(rec.example?.name || rec.common) : ""}
      ${count ? `<small>${count.toLocaleString()} local genus ${count === 1 ? "record" : "records"}</small>` : ""}</div>
      ${matches.length ? `<div class="match">Matches · ${esc(names(matches))}</div>` : ""}
      ${conflicts.length ? `<div class="conflict">Conflicts · ${esc(names(conflicts))}</div>` : ""}
      ${unknown.length ? `<div>Unconfirmed · ${esc(names(unknown))}</div>` : ""}
      <div class="gik-buttons">
        <button type="button" data-codex="${esc(rec.genus)}">Codex</button>
        ${pair ? `<button type="button" data-pair="${rec.genus}" data-other="${pair.other}">Compare ${pair.other}</button>` : ""}
        <button type="button" data-study="${esc(rec.genus)}">Study</button>
      </div></article>`;
  }

  function results(s, list) {
    if (!list.length) return "<p>No accounts found. Try a broader search or remove a clue.</p>";
    const active = [...s.answers.keys()].some((k) => s.index.clues.get(k).linked);
    const groups = active
      ? {
          Matches: list.filter((r) => !r.conflicts.length && !r.unknown.length),
          Partial: list.filter((r) => !r.conflicts.length && r.matches.length && r.unknown.length),
          Uncertain: list.filter((r) => !r.conflicts.length && !r.matches.length),
          Conflicts: list.filter((r) => r.conflicts.length)
        }
      : { Accounts: list };
    const available = Object.keys(groups).filter((k) => groups[k].length);
    const selected = groups[s.bucket]?.length ? s.bucket : available[0];
    const rows = groups[selected];
    const n = rows.length.toLocaleString();
    const summary = {
      Accounts: n + (rows.length === 1 ? " account" : " accounts"),
      Matches: n + (rows.length === 1 ? " matches every clue" : " match every clue"),
      Partial: n + (rows.length === 1 ? " partial match" : " partial matches"),
      Uncertain: "No confirmed clues for these accounts",
      Conflicts: "These accounts conflict with a clue"
    };
    return `<div class="gik-summary" aria-live="polite">${summary[selected]}</div>
    ${available.length > 1 ? `<div class="gik-buttons">${available.map((k) => `<button type="button" data-bucket="${k}" aria-pressed="${selected === k}">${k} (${groups[k].length})</button>`).join("")}</div>` : ""}
    <p>Traits describe examples and may vary within a genus.${s.area ? " Local records break ties." : ""}</p>
    ${s.lane === "fungus" ? `<p>${esc(window.GridWildFieldMarks.fungusCaution)}</p>` : ""}
    ${rows
      .slice(0, s.limit)
      .map((r) => result(s, r))
      .join("")}
    ${rows.length > s.limit ? `<button type="button" class="gik-more" data-action="more">More accounts · ${rows.length - s.limit} left</button>` : ""}`;
  }

  function render(s, keepScroll = false) {
    const scroll = keepScroll ? s.body.scrollTop : 0;
    const intro = !s.lane && s.tab === "Guide";
    const list = intro || s.tab === "All marks" ? [] : ranked(s);
    s.body.innerHTML = `<div class="gik-tabs">${["Guide", "All marks", "Search"]
      .map(
        (t) => `<button type="button" data-tab="${t}" aria-pressed="${s.tab === t}">${t}</button>`
      )
      .join("")}</div>
      ${evidence(s)}
      ${
        s.tab === "Guide"
          ? guide(s, list)
          : s.tab === "All marks"
            ? browse(s)
            : `<input type="search" aria-label="Search accounts" data-query="query" placeholder="Genus, name, family or mark" value="${esc(s.query)}">`
      }
      ${s.area?.partial ? "<p>Some local names could not be resolved offline.</p>" : ""}
      ${intro || s.tab === "All marks" ? "" : `<section class="gik-results">${results(s, list)}</section>`}`;
    s.body.scrollTop = scroll;
  }

  function act(s, d) {
    if (d.action === "close") return close();
    if (d.action === "retry") return open(s);
    if (!s.index) return;
    if (d.study) {
      close();
      s.study(d.study);
      return;
    }
    if (d.codex || d.pair) {
      window.GridWildGenusCodex.open(d.codex || d.pair, {
        rows: s.rows,
        preview: s.preview,
        compare: d.other
      });
      return;
    }
    const save = () => {
      s.last = { lane: s.lane, answers: new Map(s.answers), skipped: new Set(s.skipped) };
    };
    const setLane = (lane) => {
      s.lane = lane;
      s.answers.clear();
      s.skipped.clear();
      s.category = lane;
      s.markQuery = "";
    };
    if (d.action === "reset") {
      Object.assign(s, initial(), { last: null });
    }
    if (d.action === "undo" && s.last) {
      Object.assign(s, s.last, { last: null, tab: "Guide", focus: "" });
      s.category = s.lane;
    }
    if (d.action === "group" || d.lane) {
      save();
      setLane(d.lane || "");
      s.tab = "Guide";
      s.focus = "";
    }
    if (d.action === "skip") {
      save();
      s.skipped.add(s.question);
    }
    if (d.tab) {
      s.tab = d.tab;
      s.focus = "";
      if (s.tab === "All marks") s.markQuery = "";
    }
    if (d.mark) {
      s.focus = d.mark;
    }
    if (d.action === "marks") s.focus = "";
    if (d.answer || d.out || d.remove) {
      const id = d.answer || d.out || d.remove;
      const clue = s.index.clues.get(id);
      if (!clue) return;
      if (!d.remove || s.answers.has(id)) save();
      if (d.remove) s.answers.delete(id);
      else {
        if (lanes[clue.lane] && s.lane !== clue.lane) setLane(clue.lane);
        s.answers.set(id, !!d.answer);
      }
      s.tab = "Guide";
      s.focus = "";
    }
    if (d.action === "more") {
      s.limit += 12;
      return render(s, true);
    }
    if (d.action === "moreMarks") {
      s.markLimit += 12;
      return render(s, true);
    }
    s.bucket = d.bucket || "";
    s.limit = 6;
    render(s, !!d.bucket);
  }
  window.GridWildIdKey = {
    open,
    close,
    build,
    rank,
    next,
    questions,
    current: () =>
      session && {
        keyQuery: session.query,
        selectedFeatureKeys: [...session.answers].filter(([, v]) => v).map(([k]) => k)
      }
  };
})();
