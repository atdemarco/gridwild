// Original field-guide plates. All drawings use a 144 × 96 artboard, with no
// external images or document-global SVG IDs. Keep fine detail secondary to shape.
(function () {
  const ink = "#372d24",
    cream = "#fff5d8",
    green = "#8aab5d",
    pine = "#487452";
  const amber = "#efac40",
    rust = "#b65a32",
    bark = "#805039",
    blue = "#56869a";
  const paper = "#fff3d6",
    wheat = "#dfb779",
    coral = "#d47c82";
  const plates = Object.create(null);
  const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join("");
  const group = (transform, body) => `<g transform="${transform}">${body}</g>`;
  const at = (x, y, body, angle = 0, scale = 1) =>
    group(`translate(${x} ${y}) rotate(${angle}) scale(${scale})`, body);
  const mirror = (body) => body + group("translate(144 0) scale(-1 1)", body);
  const path = (d, fill = "none", width = 2, stroke = ink) =>
    `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
  const oval = (x, y, rx, ry, fill, width = 1.8) =>
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke-width="${width}"/>`;
  const dot = (x, y, r, fill = ink, width = 0) => oval(x, y, r, r, fill, width);
  function plate(id, body) {
    plates[id] =
      `<svg viewBox="0 0 144 96" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" data-field-plate="${id}" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round">
      <rect width="144" height="96" fill="${paper}" stroke="none"/>${body}</svg>`;
  }

  // Leaves, nodes and veins
  const blade =
    path("M0 0Q-24-24 0-46Q24-24 0 0Z", green, 2.4) +
    path("M0 6V-40M0-13L-7-21M0-13L7-21M0-25L-6-32M0-25L6-32", "none", 1.4, pine);
  const leaflet = `<g data-part="leaflet">${blade}</g>`;
  function stem(nodes) {
    return (
      path("M72 89V12", "none", 6) +
      path("M72 89V12", "none", 3, green) +
      at(72, 17, blade, 0, 0.3) +
      nodes
        .map(([y, side]) => {
          const left = path(`M72 ${y}l-10-4`, "none", 3) + at(61, y - 5, blade, -65, 0.94);
          return (
            (side === 0
              ? mirror(left)
              : side < 0
                ? left
                : group("translate(144 0) scale(-1 1)", left)) + dot(72, y, 3.6, amber, 1.5)
          );
        })
        .join("")
    );
  }
  plate(
    "opposite_leaves",
    stem([
      [39, 0],
      [76, 0]
    ])
  );
  plate(
    "alternate_leaves",
    stem([
      [32, 1],
      [48, -1],
      [67, 1],
      [82, -1]
    ])
  );
  plate(
    "whorled_leaves",
    path("M72 88V44", "none", 5, pine) +
      repeat(5, (i) => at(72, 46, blade, 72 * i, 0.84)) +
      dot(72, 46, 4, amber, 2)
  );
  const veins = mirror(path("M72 76V10M72 65Q54 54 50 44M72 48Q60 38 56 28", "none", 2, pine));
  const stalk = path("M72 74Q72 85 66 91", "none", 3, bark);
  const plain = path("M72 78C28 66 37 29 72 6C107 29 116 66 72 78Z", green);
  const oak = path(
    "M72 79Q49 79 42 66C38 56 55 63 54 56C53 50 31 51 29 39C26 25 50 41 52 35C54 29 39 21 46 15C52 10 59 24 63 22C66 20 61 6 72 5C83 6 78 20 81 22C85 24 92 10 98 15C105 21 90 29 92 35C94 41 118 25 115 39C113 51 91 50 90 56C89 63 106 56 102 66Q95 79 72 79Z",
    green
  );
  const lobes =
    oak +
    mirror(path("M72 65L51 67M72 52L37 38M72 40L50 19", "none", 2, pine)) +
    path("M72 76V11", "none", 2, pine) +
    stalk;
  plate("lobed_leaf", lobes);
  plate("lobed_margin", lobes);
  plate("simple_leaf", plain + veins + stalk);
  plate("smooth_leaf_margin", plain + veins + stalk + path("M72 6Q115 40 92 64", "none", 4, cream));
  plate(
    "pinnate_veins",
    plain + stalk + mirror(path("M72 78V9M72 65L46 51M72 49L48 32M72 33L59 19", "none", 2.8, cream))
  );
  plate(
    "palmate_veins",
    path(
      "M72 78Q51 84 28 67L38 59L14 34L46 37L44 20L58 28L72 5L86 28L100 20L98 37L130 34L106 59L116 67Q93 84 72 78Z",
      pine
    ) +
      stalk +
      mirror(
        path("M72 76L72 13M72 76L24 39M72 76L37 68M46 55L49 40M57 63L43 61", "none", 2.6, cream)
      )
  );
  plate(
    "parallel_veins",
    path("M72 88Q36 60 72 5Q108 60 72 88Z", pine) +
      mirror(path("M72 85V9M71 85Q49 58 71 9", "none", 2, cream))
  );
  plate(
    "notched_leaf_tip",
    path("M72 78Q43 87 22 53L45 58L29 14Q72 44 115 14L99 58L122 53Q101 87 72 78Z", green) +
      mirror(path("M72 78V30M72 59L36 22M72 69L30 57", "none", 2, pine)) +
      stalk +
      path("M72 4V21M65 14L72 21L79 14", "none", 3, rust)
  );
  plate(
    "heart_shaped_leaf",
    path("M72 81C6 61 28 5 72 30C116 5 138 61 72 81Z", green) +
      mirror(path("M72 30V78M72 31Q49 28 39 46M72 32Q53 43 51 61", "none", 2, pine)) +
      path("M72 30Q71 13 86 6", "none", 3, bark)
  );
  plate(
    "serrated_toothed_margin",
    path(
      "M72 80L49 73L54 70L36 59L43 58L30 43L39 44L32 29L44 34L43 20L53 24L55 12L62 18L72 5L82 18L89 12L91 24L101 20L100 34L112 29L105 44L114 43L101 58L108 59L90 70L95 73Z",
      green
    ) +
      veins +
      stalk
  );
  const compound =
    path("M72 90V23", "none", 4, pine) +
    at(72, 37, blade, 0, 0.69) +
    mirror([42, 62, 80].map((y) => at(71, y, blade, -63, 0.73)).join(""));
  plate(
    "compound_leaf",
    path("M72 90V24", "none", 4, pine) +
      at(72, 46, blade, 0, 0.9) +
      mirror(at(71, 62, blade, -65, 0.92))
  );
  plate("pinnately_compound_leaf", compound);
  const trefoil =
    path("M0 0C-39-36-6-45 0-36C6-45 39-36 0 0Z", green) +
    path("M-14-26L0-18L14-26", "none", 3, cream) +
    path("M0 0V-32", "none", 1.4, pine);
  const clover =
    at(72, 47, trefoil) +
    mirror(at(72, 47, trefoil, -116)) +
    path("M72 47Q77 68 67 88", "none", 3, pine);
  plate(
    "trifoliate_leaf",
    path("M72 90V36", "none", 4, pine) +
      at(72, 40, blade, 0, 0.75) +
      mirror(at(72, 54, blade, -102, 0.87))
  );
  plate(
    "mat_forming_creeping_habit",
    path("M7 69Q40 65 75 69T137 69", "none", 3, wheat) +
      path("M9 62Q51 54 83 61T136 57", "none", 4, pine) +
      [26, 73, 116]
        .map((x, i) =>
          at(
            x,
            61,
            path("M0 0L-6 22M-3 10L-14 17M0 0L9 19M0 0V-27", "none", 2, bark) +
              at(-36, -47, clover, 0, 0.5 + 0.02 * i)
          )
        )
        .join("")
  );
  plate(
    "rosette_growth_form",
    repeat(9, (i) => at(72, 48, blade, i * 40, 0.9)) +
      repeat(6, (i) => at(72, 48, blade, 10 + i * 60, 0.5))
  );
  plate(
    "tree_bark_texture",
    path("M38 89Q42 56 36 8H109L106 88Z", wheat) +
      path(
        "M37 8H62L56 21L61 33L48 48L53 60L39 65ZM110 8L107 52L90 44L95 31L83 27L90 8ZM58 89L64 60L75 56L80 39L91 56L86 73L98 89Z",
        bark
      ) +
      path("M64 12L70 27L65 40L71 44M49 80L54 68M98 55L101 76", "none", 4, cream)
  );
  plate(
    "rough_sandpapery_leaf_surface",
    at(43, 89, blade, 0, 1.72) +
      dot(95, 45, 38, "#dae3a5", 2.5) +
      repeat(5, (i) =>
        repeat(i % 2 ? 5 : 4, (j) =>
          at(76 + 12 * j - (i % 2) * 6, 23 + 12 * i, path("M-4 3L2-5L3 3Z", green, 1.2))
        )
      )
  );

  // Flowers, seeds and fruit
  plate(
    "acorn_nut",
    at(
      72,
      46,
      path("M-24-10Q-26 25 0 43Q26 25 24-10Z", "#ba753e") +
        path("M-16 3Q-14 21-5 29", "none", 4, wheat) +
        path("M0-22Q-3-33 5-42", "none", 5, bark) +
        path("M-29-4Q-31-29 0-28Q31-29 29-4Q0 7-29-4Z", bark) +
        repeat(3, (i) =>
          at(-21, -19 + i * 6, path("M0 0l5 4 5-4 5 4 5-4 5 4 5-4 5 4 5-4", "none", 1.4, wheat))
        ),
      22
    )
  );
  plate(
    "winged_seed_samara",
    mirror(
      path("M72 25C52 8 31 19 12 60C-2 91 42 85 58 51L70 39Z", "#d4b667") +
        path("M58 36Q28 43 13 70M56 39L21 71M55 42L32 69", "none", 1.6, bark) +
        oval(61, 33, 10, 12, green)
    ) + path("M72 28Q70 17 77 7", "none", 3, pine)
  );
  const floret =
    repeat(5, (i) => at(0, 0, oval(0, -4, 3.5, 5, coral, 1), i * 72)) + dot(0, 0, 3, cream, 1);
  plate(
    "umbel_flower_cluster",
    path("M72 89V65", "none", 5, pine) +
      repeat(11, (i) =>
        at(72, 64, path("M0 0V-48", "none", 2, pine) + at(0, -48, floret), -82 + i * 16.4)
      ) +
      dot(72, 64, 4, amber, 1)
  );
  plate(
    "daisy_like_composite_flower",
    path("M72 85V39", "none", 4, pine) +
      repeat(16, (i) => at(72, 45, oval(0, -25, 6.8, 16, coral, 1.4), i * 22.5)) +
      dot(72, 45, 18, amber, 2) +
      repeat(30, (i) => at(72, 45, dot(0, 2.7 * Math.sqrt(i), 1.6, bark), i * 137.5))
  );
  plate(
    "pea_shaped_flower",
    path("M62 87L72 62", "none", 5, pine) +
      path("M72 65C-9 37 49-8 72 17C95-8 153 37 72 65Z", "#e39aaa") +
      mirror(
        path("M72 55Q68 36 51 21M72 52L38 30", "none", 1.6, rust) +
          path("M72 53Q20 25 37 57Q48 76 72 67Z", coral)
      ) +
      path("M54 56Q72 43 90 56Q72 95 54 56Z", "#fff0d2")
  );
  plate(
    "pod_legume",
    path("M10 11L24 26", "none", 4, pine) +
      path("M18 17Q56 8 80 34Q104 57 135 65Q68 104 18 17Z", green) +
      path("M25 23Q76 86 130 66", "none", 3, pine) +
      [
        [42, 32],
        [59, 44],
        [76, 55],
        [94, 62]
      ]
        .map(([x, y]) => dot(x, y, 8, "#dcce78", 1.5))
        .join("")
  );
  const silk =
    repeat(13, (i) => at(0, 0, path("M0 0Q-3-15 0-31", "none", 1.3, bark), i * 9 - 54)) +
    oval(0, 7, 4, 8, bark, 1);
  plate(
    "milkweed_style_silky_seeds",
    path("M9 86Q44 69 59 19Q78 77 9 86Z", green) +
      path("M14 82L57 28Q58 67 14 82Z", wheat) +
      at(83, 38, silk, 20, 0.92) +
      at(103, 76, silk, 49, 0.95)
  );
  plate(
    "catkin",
    path("M12 35Q43 15 132 10", "none", 6, bark) +
      [35, 71, 101]
        .map((x, i) =>
          at(
            x,
            23 - i * 5,
            path("M0 0V58", "none", 3, pine) +
              repeat(8, (j) => oval(j % 2 ? 2 : -2, 10 + j * 6, 8, 5, amber, 1.4)),
            i * 8
          )
        )
        .join("")
  );

  // Insects
  function butterfly(banded) {
    return (
      mirror(
        path(
          "M70 50Q23 34 24 63C26 87 49 77 43 91Q56 91 54 80Q68 78 70 50Z",
          banded ? "#f4cc59" : "#ed8e32",
          4
        ) +
          path("M69 54C20 66 4 32 9 11Q54 10 69 54Z", banded ? "#f4cc59" : "#ed8e32", 4) +
          (banded
            ? path("M22 12L32 38L33 15ZM37 19L47 42L47 24ZM13 33Q28 56 61 52Q26 64 13 33Z", ink) +
              dot(37, 68, 4, blue, 1) +
              dot(48, 72, 4, blue, 1)
            : path(
                "M69 54L18 18M49 40L17 36M47 38L37 17M35 30L15 27M55 44L34 52M68 55L31 67M68 55L47 78M68 55L59 77",
                "none",
                2.2
              )) +
          path("M72 35Q69 22 58 18", "none", 2)
      ) +
      oval(72, 57, 4, 21, ink) +
      dot(72, 35, 5)
    );
  }
  plate("wing_venation_pattern", butterfly(false));
  plate("wing_spots_bands", butterfly(true));
  function scales() {
    const tile =
      path("M-8-10L-7 8L-4 5L0 10L4 5L7 8L8-10Z", amber, 1.4) +
      path("M-4-6V2M0-6V6M4-6V2", "none", 1.2, rust);
    return (
      at(0, 19, butterfly(false), 0, 0.62) +
      dot(99, 47, 39, cream, 2) +
      repeat(3, (i) => repeat(3, (j) => at(80 + 17 * j + (i % 2) * 5, 64 - i * 16, tile)))
    );
  }
  plate("scaly_wings", scales());
  plate("scale_covered_wings", scales());
  const sixLegs = mirror(path("M61 38L39 26L32 10M57 50L31 46L22 57M59 61L38 74L35 86", "none", 3));
  const feelers = mirror(path("M69 22Q59 9 52 8", "none", 2.3));
  const beetle =
    sixLegs +
    feelers +
    oval(72, 26, 15, 12, ink) +
    path("M49 36Q52 19 72 22Q92 19 95 36Z", bark) +
    mirror(
      path("M72 33C26 20 34 89 72 88Z", "#d45631", 2.6) +
        path("M55 38Q45 45 48 56", "none", 3, "#ffad63")
    );
  plate("hard_wing_covers_elytra", beetle);
  plate(
    "beetle_elytra_meeting_in_straight_line",
    beetle + path("M72 34V86", "none", 3, cream) + path("M120 54H80L88 47M80 54L88 61", "none", 3)
  );
  plate("body_color_pattern", beetle + mirror(dot(60, 44, 5) + dot(51, 58, 4) + dot(62, 69, 6)));
  const bee =
    path("M52 49L39 73L24 76M60 50L56 72L38 86M69 55L83 71L93 86L114 86", "none", 3) +
    oval(96, 49, 32, 19, amber, 2.5) +
    path("M90 32Q99 46 90 66M107 33Q118 46 108 64", "none", 8) +
    path("M37 44Q25 17 11 23M36 42Q19 27 11 34", "none", 2.5) +
    dot(57, 46, 21, amber, 2.5) +
    repeat(28, (i) => at(57, 46, path("M0-17L3-24", "none", 1.7, bark), i * 13)) +
    oval(32, 47, 14, 15, ink) +
    oval(27, 44, 5, 7, blue, 1) +
    dot(26, 41, 2, cream) +
    path("M62 36C69 6 116 1 113 19Q110 33 62 36Z", "#dfedda") +
    path("M65 34L96 19L111 18M82 26L85 15", "none", 1.3, pine);
  plate("hairy_body", bee);
  plate(
    "pollen_baskets",
    bee +
      at(
        86,
        72,
        oval(0, 0, 8, 14, ink) +
          oval(0, 0, 8, 10, "#fac642", 1.5) +
          dot(3, 1, 2, rust) +
          dot(-2, -4, 2, rust) +
          dot(-3, 3, 2, rust),
        -35
      )
  );
  plate(
    "wasp_waist",
    path("M31 39Q12 18 6 36M48 49L36 74L20 78M59 50L68 75L98 84M50 53L48 76L60 87", "none", 3) +
      oval(26, 44, 12, 14, amber) +
      dot(22, 43, 5) +
      oval(50, 45, 16, 13, ink) +
      path("M63 44Q86 34 95 44", "none", 4) +
      path("M87 42Q108 22 136 57Q100 71 87 42Z", amber) +
      path("M98 38L104 56M110 39L116 58", "none", 5) +
      path("M47 39Q72-4 100 15Q107 26 47 39Z", "#c3dbd4")
  );
  plate(
    "fly_halteres",
    oval(72, 70, 16, 20, blue) +
      oval(72, 43, 21, 21, pine) +
      mirror(
        oval(63, 17, 10, 12, rust) +
          path("M55 36Q5 13 6 50Q10 72 55 36Z", "#cfe1d8") +
          path("M55 36L10 49M31 43L18 34", "none", 1.3, blue) +
          path("M56 54L35 70", "none", 4) +
          dot(33, 72, 6, amber, 2)
      )
  );
  plate(
    "long_butterfly_moth_proboscis",
    oval(39, 37, 24, 24, bark) +
      dot(49, 33, 14, ink) +
      dot(52, 29, 4, cream) +
      path(
        "M55 52C64 90 124 95 125 52C126 20 77 20 80 51C82 70 111 64 107 49Q103 40 96 51",
        "none",
        4
      )
  );
  const darner =
    mirror(
      path("M64 35Q50 18 8 20Q1 33 64 35ZM64 37Q22 33 8 51Q18 64 64 37Z", "#c0ddda") +
        path("M65 32L10 23M62 39L15 52", "none", 1.2, blue)
    ) +
    path("M68 38H76L75 89H69Z", blue) +
    repeat(6, (i) => path(`M69 ${48 + i * 7}h6`, "none", 1.6)) +
    oval(72, 33, 8, 13, green) +
    mirror(dot(66, 15, 7, pine, 1.7));
  plate("dragonfly_wings_held_open", darner);
  plate(
    "elongated_abdomen",
    path("M42 41L129 44L136 49L129 54L42 57Z", blue) +
      repeat(9, (i) => path(`M${52 + 9 * i} 43v12`, "none", 1.6)) +
      oval(36, 49, 15, 17, green) +
      dot(16, 49, 10, pine, 2) +
      path("M49 66V72H134V66", "none", 2.5, rust)
  );
  plate(
    "eyes_meeting_on_top_of_head",
    oval(72, 59, 39, 26, green) +
      mirror(
        oval(47, 41, 25, 30, pine, 2.6) + oval(40, 27, 9, 6, "#bdd498", 0) + dot(38, 23, 3, cream)
      ) +
      path("M58 66Q72 60 86 66M63 74H81", "none", 2)
  );
  plate(
    "aquatic_nymph",
    sixLegs +
      path("M57 45Q53 67 72 88Q91 67 87 45Z", green) +
      repeat(4, (i) => path(`M${58 + i * 2} ${53 + i * 7}h${28 - i * 4}`, "none", 1.6, pine)) +
      mirror(path("M72 31L52 35L65 59Z", pine)) +
      oval(72, 24, 21, 12, green) +
      mirror(dot(54, 22, 6, ink)) +
      path("M6 65Q15 60 25 65M109 81Q122 76 137 81", "none", 2, blue)
  );

  // Birds. Keep the eye and bill base in the same place for profile comparisons.
  function head(bill, color = "#b88852", crest = false, ring = false) {
    const crown = crest ? "Q72 25 35 5L44 19L25 13L40 35" : "C79 5 40 11 32 42";
    return (
      path(`M91 41${crown}Q30 65 15 83Q44 95 90 84Q73 70 87 56Z`, color, 2.4) +
      path("M84 54Q57 47 43 62Q56 76 84 80L78 64Z", "#eed9ad", 0) +
      path("M21 80L46 72M34 85L53 79M31 69L42 64", "none", 1.6, bark) +
      (ring ? dot(69, 39, 12, cream, 1.8) : "") +
      dot(69, 39, 6.8) +
      dot(71, 37, 2, cream) +
      bill
    );
  }
  const narrowBill = path("M88 39L119 47L86 56Z", ink);
  plate(
    "conical_bill",
    head(
      path("M87 35Q110 37 126 49L86 61Q76 47 87 35Z", amber, 2.5) +
        path("M82 48L126 49", "none", 2),
      rust
    )
  );
  plate(
    "hooked_bill",
    head(
      path("M84 43L112 50Q106 63 87 60Z", wheat) +
        path("M84 37C119 31 129 47 114 67Q113 49 93 52L82 48Z", amber, 2.5) +
        path("M110 38Q126 46 114 67Q115 54 105 53Z", ink) +
        oval(95, 42, 4, 2, bark, 1),
      "#b08360"
    )
  );
  plate("bird_crest", head(narrowBill, "#cd4d37", true));
  plate("eye_ring", head(narrowBill, pine, false, true));
  plate(
    "bird_bill_length",
    head(path("M87 40L138 46L86 53Z", ink), blue) +
      path("M34 11V5H86V11M90 11V5H138V11", "none", 2.6, rust)
  );
  function perchingBird(breast, wing, tail, streaks = "", crown = blue, bill = amber) {
    return (
      path("M26 87L132 83", "none", 4, bark) +
      path("M77 69L83 85L90 86M67 72L68 85L75 87", "none", 2.5) +
      tail +
      path("M113 31Q109 0 82 10Q71 14 67 27Q42 34 32 66Q58 82 83 76Q117 67 110 40Z", crown) +
      path("M108 34Q120 57 90 74Q70 82 51 73Q80 56 86 34Z", breast, 1.8) +
      streaks +
      path("M33 66Q51 27 81 35Q90 57 33 66Z", wing) +
      path("M40 62L63 48M51 61L70 51", "none", 1.4, cream) +
      path("M110 23L132 30L111 34Z", bill) +
      dot(99, 22, 4) +
      dot(100, 21, 1.3, cream)
    );
  }
  const tail = path("M48 54L9 75L16 81L57 67Z", blue);
  plate("bird_breast_color", perchingBird("#da6637", "#3b5d74", tail));
  plate(
    "streaked_breast",
    perchingBird(
      cream,
      bark,
      tail,
      repeat(3, (i) => path(`M${91 + i * 7} 40l-4 10 M${88 + i * 7} 54l-5 9`, "none", 2.7, bark))
    )
  );
  plate("short_tail", perchingBird(wheat, bark, path("M42 52L26 65L31 71L52 64Z", blue)));
  plate(
    "bird_wing_pattern",
    perchingBird(cream, "#375e7c", tail) +
      path("M52 43L64 58M60 39L72 54", "none", 4, cream) +
      dot(77, 42, 2.5, cream)
  );
  plate(
    "bird_tail_pattern",
    repeat(9, (i) =>
      at(
        72,
        14,
        path("M-3 0L-9 67Q0 78 9 67L3 0Z", "#ba633b", 1.5) +
          path("M0 7V68", "none", 1, wheat) +
          path("M-8 60H8M-6 42H6", "none", 5),
        -52 + 13 * i
      )
    ) + path("M56 11Q72 1 88 11L92 27Q72 35 52 27Z", bark)
  );

  // Fungi. The same underside view makes the surface structure the main difference.
  function underside(pores) {
    return (
      oval(72, 48, 57, 40, wheat, 2.6) +
      oval(72, 48, 53, 36, cream, 1.5) +
      group(
        "translate(72 48) scale(1 .68)",
        pores
          ? [10, 16, 21, 26]
              .map((count, i) =>
                repeat(count, (j) =>
                  at(0, 0, dot(0, 20 + i * 9, 3.25, bark, 1), ((j + i * 0.5) * 360) / count)
                )
              )
              .join("")
          : repeat(36, (i) => at(0, 0, path("M0 13L0 52M2 32L4.5 51", "none", 1.9, bark), 10 * i))
      ) +
      oval(72, 48, 14, 10, wheat) +
      oval(72, 46, 11, 8, cream, 1.5)
    );
  }
  plate("gills_present", underside(false));
  plate("pores_instead_of_gills", underside(true));
  const stipe =
    path("M64 33Q66 59 58 83Q72 91 86 83Q78 59 80 33Z", cream) +
    path("M77 42L80 82M73 58L75 82", "none", 1.7, wheat);
  const cap =
    path("M21 38Q69-23 123 38Q75 55 21 38Z", rust, 2.5) +
    path("M39 31Q58 12 78 15", "none", 3, wheat) +
    path("M21 38Q72 33 123 38Q72 55 21 38Z", wheat, 1.4);
  plate("fruiting_body", path("M17 86Q33 77 69 85Q109 77 128 86", "none", 4, pine) + stipe + cap);
  plate(
    "ring_on_stalk",
    stipe +
      cap +
      path("M64 48Q72 51 80 48L94 64L83 61L78 66L69 61L61 65L51 62Z", wheat) +
      path("M65 53L60 60M73 54V59M80 52L84 58", "none", 1.4, bark)
  );
  plate(
    "volva_cup_at_base",
    stipe +
      cap +
      path("M49 57L59 65L69 60L82 67L95 55Q97 90 72 90Q50 89 49 57Z", wheat, 2.4) +
      path("M56 70Q59 83 70 84", "none", 3, cream)
  );
  plate(
    "gills_decurrent_down_stalk",
    path("M14 16Q72 3 130 16Q109 49 84 57L83 89H61L60 57Q32 49 14 16Z", cream) +
      mirror(
        repeat(6, (i) =>
          path(`M${17 + i * 10} 20 Q${24 + i * 9} 40 ${61 + i * 2} ${58 + i * 3}`, "none", 2, bark)
        )
      ) +
      path("M14 16Q72 2 130 16Q72 32 14 16Z", wheat)
  );
  function bracket(x, y, scale) {
    return at(
      x,
      y,
      path("M0 0Q86-24 87 8Q78 32 16 21Z", cream) +
        path("M0 0Q65-31 86 2Q72 22 9 15Z", rust) +
        path("M15-2Q56-18 73 1Q65 13 17 10Z", wheat) +
        path("M18 0Q45-12 58 2Q44 9 18 6Z", bark),
      0,
      scale
    );
  }
  plate(
    "shelf_bracket_fungus_form",
    path("M15 89L22 7H50L47 89Z", bark) +
      path("M30 12L26 52M38 46L32 83", "none", 3, wheat) +
      bracket(41, 65, 0.83) +
      bracket(38, 40, 1.1) +
      bracket(42, 19, 0.7)
  );
  plate(
    "cap_shape",
    path(
      "M8 45Q33-24 58 45Z M78 45L105 8L132 45Z M7 79Q31 51 59 79Z M78 60Q105 78 134 60Q106 111 78 60Z",
      rust
    ) + path("M8 45H58M78 45H132M7 79H59M78 60Q105 78 134 60", "none", 3, bark)
  );

  // The national references use the same compact plates as the original deck.
  const sprig = path("M72 88V12", "none", 4, pine);
  const sprout = at(72, 72, blade, -58, 0.8);
  const paired = (draw) => mirror(repeat(3, (i) => draw(i, 25 + i * 19)));
  plate(
    "needle_bundle_number",
    repeat(5, (i) => at(72, 78, path("M0 0Q-6-45 0-72Q3-30 0 0", green, 1.3, pine), i * 18 - 36)) +
      path("M65 72H79L75 90H69Z", wheat)
  );
  plate(
    "cone",
    path("M72 4L72 22", "none", 4, bark) +
      repeat(7, (i) =>
        at(
          72,
          17 + i * 10,
          path("M0-5L-18-10Q-31 0-11 9L0 5L11 9Q31 0 18-10Z", bark, 1.5) +
            path("M-10-6H10L8 4L0 9L-8 4Z", wheat, 1.4),
          0,
          1.16 - i * 0.095
        )
      )
  );
  plate(
    "scale_like_leaf",
    sprig +
      repeat(6, (i) =>
        at(
          72,
          22 + i * 11,
          mirror(path("M0 7Q-15 2-13-14L0-4Z", green, 1.6)) + path("M0-17L7 0L0 6L-7 0Z", pine, 1.2)
        )
      )
  );
  plate(
    "linear_leaf",
    at(72, 89, path("M0 0Q-10-33 0-81Q11-38 0 0Z", green) + path("M0 0V-74", "none", 1.4, pine), 30)
  );
  plate(
    "palmately_compound_leaf",
    path("M72 50L75 89", "none", 4, pine) +
      repeat(5, (i) => at(72, 49, leaflet, -100 + 50 * i, 0.95))
  );
  plate("round_leaf", dot(72, 41, 34, green, 2) + veins + stalk);
  plate(
    "unequal_leaf_base",
    path("M72 79C31 77 33 31 72 6Q131 65 72 61Z", green) +
      path("M72 89V10M72 64L46 51M72 48L46 35M72 50L97 40M72 33L88 28", "none", 2, pine) +
      path("M31 78H61M85 61H115", "none", 3, rust)
  );
  plate(
    "wavy_margin",
    path(
      "M72 81C44 85 61 67 42 64S50 47 40 42S60 34 53 24Q47 13 72 7Q98 15 91 23C84 33 116 35 104 45S113 61 100 63S97 83 72 81Z",
      green
    ) +
      veins +
      stalk
  );
  plate(
    "double_toothed_margin",
    path(
      "M10 82L14 44L24 48L24 39L33 42L31 22L43 26L42 19L53 22L57 6L76 28L85 23L88 32L98 28L108 51L121 49L135 84Z",
      green
    ) + path("M69 83L57 9M65 62L32 24M63 48L86 26M49 44L25 40M73 39L96 31", "none", 2, pine)
  );
  plate(
    "spiny_margin",
    path(
      "M72 79Q58 65 34 73Q52 52 27 44Q51 44 42 17Q68 31 72 4Q80 35 102 17Q95 47 117 44Q92 55 110 73Q86 64 72 79Z",
      pine
    ) +
      mirror(path("M72 79V13M72 60L33 46M72 38L48 24", "none", 1.6, cream)) +
      stalk
  );
  plate(
    "rolled_under_margin",
    path(
      "M13 51Q72 5 131 51C146 79 100 80 112 55Q118 46 126 58Q73 24 20 58Q29 48 33 59C41 78 1 76 13 51Z",
      green
    ) + dot(72, 41, 6, pine, 1.4)
  );
  plate(
    "silvery_underside",
    at(-14, 6, plain + veins + stalk, -7, 0.86) +
      at(
        40,
        -9,
        path("M72 78C28 66 37 29 72 6C107 29 116 66 72 78Z", "#e3e1ce") + veins + stalk,
        10,
        1
      )
  );
  plate(
    "deeply_divided_leaf",
    path(
      "M72 79L34 69L61 63L20 45L64 52L35 22L66 39L72 5L78 39L109 22L80 52L124 45L83 63L110 69Z",
      green
    ) +
      mirror(path("M72 73L48 69M72 60L35 50M72 50L48 32", "none", 1.6, pine)) +
      path("M72 89V17", "none", 2, pine)
  );
  plate(
    "tendril_climbing_habit",
    sprig +
      sprout +
      path(
        "M72 49C81 28 112 47 123 26C134 5 102 6 107 20Q112 30 117 20M91 38Q83 15 96 14",
        "none",
        3.5,
        pine
      )
  );
  const berry = dot(0, 0, 12, rust, 2) + dot(-4, -4, 4, "#f8bf8c");
  plate(
    "berry_like_fruit",
    path("M72 7L48 61M72 17L76 74M72 11L105 54", "none", 3, pine) +
      at(48, 61, berry) +
      at(76, 74, berry) +
      at(105, 54, berry)
  );
  plate(
    "aggregate_fruit",
    path("M72 5V30", "none", 4, pine) +
      mirror(at(72, 21, blade, -103, 0.84)) +
      repeat(4, (i) =>
        repeat(4 - (i % 2), (j) => at(49 + 16 * j + (i % 2) * 8, 34 + 14 * i, berry, 0, 0.78))
      )
  );
  plate(
    "raceme_flower_cluster",
    sprig +
      paired((i, y) =>
        at(
          72,
          y,
          path("M0 0L-23-9", "none", 2, pine) + at(-23, -9, floret, 0, 1.14),
          0,
          0.7 + i * 0.25
        )
      )
  );
  plate(
    "panicle_flower_cluster",
    sprig +
      paired((i, y) =>
        at(
          72,
          y,
          path("M0 0L-34-21M-21-14V-26M-13-8L-26-4", "none", 2, pine) +
            at(-34, -21, floret) +
            at(-21, -26, floret) +
            at(-26, -4, floret),
          0,
          0.56 + i * 0.4
        )
      )
  );
  plate(
    "spike_flower_cluster",
    sprig + sprout + mirror(repeat(5, (i) => at(66, 14 + i * 10, floret, 0, 0.74)))
  );
  plate(
    "spikelet_arrangement",
    sprig +
      mirror(
        repeat(4, (i) =>
          at(
            71,
            32 + i * 13,
            path("M0 0Q-14-6-12-23Q0-20 0 0Z", wheat, 1.5) +
              path("M-11-20L-16-27", "none", 1.6, bark)
          )
        )
      )
  );
  plate(
    "tubular_flower",
    at(66, 71, blade, 68, 0.82) +
      path("M72 89Q73 63 42 59", "none", 4, pine) +
      path("M35 62Q69 35 75 17Q104 3 96 26Q126 28 101 43Q107 63 78 49Q55 54 35 62Z", coral) +
      path("M38 59L88 30", "none", 2, rust)
  );
  plate(
    "bell_shaped_flower",
    path("M37 90Q42-24 76 22", "none", 4, pine) +
      path("M75 19C47 19 62 54 41 67Q73 90 111 67C88 55 104 19 75 19Z", coral) +
      oval(76, 68, 34, 8, cream) +
      path("M75 63V84", "none", 3, bark) +
      dot(75, 84, 4, amber, 1)
  );
  const blossom =
    repeat(5, (i) => at(72, 48, oval(0, -21, 14, 20, cream), i * 72)) + dot(72, 48, 12, amber, 2);
  plate("number_of_petals", blossom);
  plate(
    "prominent_stamens",
    blossom +
      repeat(13, (i) =>
        at(72, 48, path("M0 0V-22", "none", 1.4, bark) + dot(0, -22, 3, rust, 1), (i * 360) / 13)
      )
  );
  plate(
    "showy_bracts_versus_true_petals",
    repeat(4, (i) =>
      at(72, 48, path("M0 0C-26-14-18-49-4-41L0-37L4-41C18-49 26-14 0 0Z", "#fff"), i * 90)
    ) +
      dot(72, 48, 14, green, 2) +
      repeat(7, (i) => at(72, 48, dot(0, -9, 3, amber, 1), (i * 360) / 7))
  );
  const pad =
    oval(0, 0, 16, 24, green) +
    repeat(6, (i) => at(0, 0, dot(0, 11, 1.8, bark), i * 60)) +
    dot(0, 0, 2, bark);
  plate("cactus_pads", at(72, 64, pad, 0, 1.12) + at(49, 31, pad, -40) + at(92, 28, pad, 27));
  const joint = oval(0, 0, 8, 23, pine) + mirrorSpines();
  function mirrorSpines() {
    return path("M-7-9l-7-6M7-7l6-6M-7 6l-8-5M7 7l7-5M0 1l-2-7", "none", 1.7, bark);
  }
  plate(
    "cactus_stems",
    at(72, 66, joint) + at(60, 31, joint, -35) + at(86, 28, joint, 34) + at(39, 43, joint, -80)
  );
  plate(
    "succulent_fleshy_plant",
    repeat(7, (i) => at(72, 80, oval(0, -29, 10, 30, green), i * 22 - 66, 1.13 - i * 0.03))
  );
  plate(
    "mammal_ears",
    mirror(at(55, 35, oval(0, 0, 10, 31, bark) + oval(0, 0, 5, 25, "#e4a291", 1), -16)) +
      oval(72, 67, 28, 22, wheat) +
      mirror(dot(57, 65, 3.5)) +
      path("M66 73H78L72 78Z", ink)
  );
  plate(
    "mammal_tail",
    path("M72 66C23 77 17 28 55 21C11 18 12 57 12 57C-4-22 122 4 66 53L91 62Z", wheat) +
      path("M66 62Q88 19 115 40L123 58L111 67L119 79H66Z", bark) +
      dot(107, 47, 3, cream) +
      path("M76 77Q57 55 89 59M99 40L99 26L109 36", wheat)
  );
  plate(
    "bird_neck",
    path(
      "M9 81Q22 57 54 63C80 48 27 36 69 15Q87 1 98 21L87 34C66 33 60 35 80 53Q94 78 55 87Z",
      blue
    ) +
      path("M94 18L139 26L91 30Z", amber) +
      dot(84, 19, 3) +
      path("M46 65L24 77M56 67L39 78", "none", 2, cream)
  );
  plate(
    "bird_face",
    head(narrowBill, bark) +
      path("M36 32Q65 16 86 31L87 38Q66 25 35 42Z", cream, 1) +
      path("M35 50L62 40", "none", 6)
  );
  plate(
    "bird_bill_shape",
    head(path("M86 38Q112 45 131 41Q144 59 84 56Z", amber) + path("M86 50L132 49"), pine)
  );
  plate(
    "keeled_scales",
    repeat(3, (i) =>
      repeat(4, (j) =>
        at(
          27 + j * 30,
          70 - i * 24,
          path("M-14-12H14V2L0 17L-14 2Z", green) + path("M-3-8L0 13L3-8", wheat, 1.4, pine)
        )
      )
    )
  );
  const frog =
    path("M45 87Q26 67 44 31Q72-12 100 31Q118 67 99 87Z", green) +
    mirror(dot(46, 30, 10, amber, 2) + oval(46, 30, 6, 3, ink));
  plate("frog_folds", frog + mirror(path("M47 41Q41 61 50 83", "none", 5, cream)));
  plate(
    "toad_glands",
    frog +
      mirror(
        at(
          48,
          56,
          oval(0, 0, 9, 15, wheat) + dot(1, -6, 2, bark) + dot(-3, 1, 2, bark) + dot(2, 6, 2, bark),
          -10
        ) +
          dot(66, 40, 3, pine) +
          dot(67, 63, 4, bark)
      )
  );
  plate(
    "frog_ear",
    path("M20 82L21 35L59 29Q83-9 103 33L134 54Q132 78 86 80Z", green) +
      dot(83, 33, 12, amber, 2) +
      oval(83, 33, 7, 3, ink) +
      path("M131 60L69 65", "none", 4, cream) +
      dot(48, 51, 14, wheat, 3) +
      dot(48, 51, 8, bark, 1)
  );
  plate(
    "dewlap",
    path("M39 43Q50 122 103 49Z", coral) +
      path("M51 49L64 77M61 48L75 74M73 47L87 66", "none", 2, rust) +
      path("M9 67Q20 14 65 15L131 44Q125 53 45 51Z", green) +
      dot(66, 32, 9, amber, 1.6) +
      dot(66, 32, 5) +
      dot(110, 39, 2)
  );
  plate(
    "antennae_length",
    mirror(path("M67 61Q46 15 12 14", "none", 3, rust) + dot(12, 14, 3, amber, 1)) +
      oval(72, 67, 22, 20, amber) +
      mirror(oval(54, 63, 7, 10, ink)) +
      path("M65 80L72 74L79 80")
  );
  plate(
    "jumping_hind_legs",
    path("M16 42L63 41L118 13Q104 42 58 55L32 60Z", green) +
      path("M35 53L21 74H8M43 56L54 78H40", "none", 3) +
      path("M53 48L95 18L113 82H130", "none", 4, bark) +
      path("M50 46Q54 26 95 16Q66 56 50 46Z", wheat) +
      dot(21, 39, 11, green, 2) +
      dot(17, 36, 4) +
      path("M60 32L70 39M67 27L77 33M75 23L84 28M17 30L6 14")
  );

  // Explicit pairs only. Use the same art and labels when moving between cards.
  const partners = Object.create(null);
  for (const [a, b] of [
    ["opposite_leaves", "alternate_leaves"],
    ["palmate_veins", "pinnate_veins"],
    ["smooth_leaf_margin", "serrated_toothed_margin"],
    ["simple_leaf", "compound_leaf"],
    ["conical_bill", "hooked_bill"],
    ["bird_breast_color", "streaked_breast"],
    ["gills_present", "pores_instead_of_gills"],
    ["volva_cup_at_base", "ring_on_stalk"]
  ]) {
    partners[a] = b;
    partners[b] = a;
  }

  // Specific answer choices for the guided key.
  plate(
    "key_flag",
    oval(72, 63, 35, 29, bark) +
      mirror(path("M44 65L46 91H56L60 72", bark)) +
      path("M72 72C46 48 53 12 72 5C91 12 98 48 72 72Z", cream) +
      path("M72 55Q61 34 70 17M75 44L80 29", "none", 2, wheat)
  );
  plate(
    "key_tuft",
    oval(76, 56, 44, 31, bark) +
      oval(96, 38, 26, 23, wheat) +
      path("M90 21Q96-10 106 21M106 22Q128-9 116 28", bark) +
      dot(106, 36, 3) +
      oval(60, 67, 19, 16, wheat) +
      oval(27, 58, 17, 15, cream) +
      path("M26 48L23 55M34 55L31 61", "none", 2, wheat)
  );
  plate(
    "key_morel",
    path("M62 49L58 88Q72 93 86 88L82 49Z", cream) +
      path("M42 62Q46 6 72 5Q98 6 102 62Q71 75 42 62Z", wheat) +
      repeat(3, (i) =>
        at(
          72,
          18 + 17 * i,
          repeat(3, (j) =>
            at(
              (j - 1) * (11 + i * 3),
              j === 1 ? -1 : 3,
              path("M-6-4L-1-7L6-4L4 5L-3 7Z", bark, 1),
              j * 17,
              0.72 + i * 0.11
            )
          )
        )
      )
  );

  // Comparison plates depict a single example, separate from reusable mark IDs.
  const twig = path("M72 91V11", "none", 6, bark) + oval(72, 10, 4, 6, wheat);
  function compoundAt(y, side, leaves) {
    return (
      path(`M72 ${y}l${side * 10} -4`, "none", 3, pine) +
      oval(72 + side * 5, y - 6, 2.6, 4, wheat, 1) +
      at(72 + side * 10, y - 4, group("translate(-72 -90)", leaves), side * 70, 0.55)
    );
  }
  const hickory =
    path("M72 90V23", "none", 4, pine) +
    at(72, 41, blade, 0, 0.83) +
    mirror(at(71, 48, blade, -60, 0.82) + at(71, 75, blade, -60, 0.57));
  plate("compare_ash", twig + mirror(compoundAt(40, -1, compound) + compoundAt(81, -1, compound)));
  plate(
    "compare_hickory",
    twig + compoundAt(37, -1, hickory) + compoundAt(60, 1, hickory) + compoundAt(83, -1, hickory)
  );
  plate(
    "compare_viburnum",
    path("M72 8V31L30 49M71 30L106 48M72 21L60 69M72 27L93 72", "none", 4, rust) +
      [
        [30, 54],
        [56, 45],
        [81, 44],
        [110, 51],
        [59, 70],
        [90, 70]
      ]
        .map(([x, y]) => oval(x, y, 13, 14, "#343450") + dot(x - 4, y - 5, 4, "#9696b5"))
        .join("")
  );
  function threeLeaves(shape) {
    return (
      path("M72 47Q75 67 64 89", "none", 4, pine) +
      repeat(3, (i) =>
        at(72, 47, path(shape, green) + path("M0 -1V-27", "none", 1.4, pine), 120 * i)
      )
    );
  }
  plate(
    "compare_clover",
    threeLeaves("M0 0C-18-5 -24-32 -10-39Q0-43 10-39C24-32 18-5 0 0Z") +
      repeat(3, (i) => at(72, 47, path("M-13-28L0-19L13-28", "none", 4, cream), 120 * i))
  );
  plate("compare_sorrel", threeLeaves("M0 0C-42-29 -15-58 0-30C15-58 42-29 0 0Z"));
  function rayFlower(n, color, radius, width) {
    return (
      repeat(n, (i) => at(72, 48, oval(0, -28, width, 16, color, 0.9), (i * 360) / n)) +
      dot(72, 48, radius, amber, 2) +
      repeat(13, (i) => at(72, 48, dot(0, -radius + 4, 1.4, bark), (i * 360) / 13))
    );
  }
  plate("compare_fleabane", rayFlower(84, "#fffefa", 17, 1.35));
  plate("compare_aster", rayFlower(34, "#b088d6", 14, 3.6));
  function raisedDisk(color, dome, spikes) {
    return (
      path("M72 48V94", "none", 5, pine) +
      repeat(11, (i) =>
        at(
          72,
          46,
          oval(0, 34, 7, 29, color, 1.3),
          i * 16 - 80,
          1 - Math.sin((i * Math.PI) / 10) * 0.34
        )
      ) +
      path(dome, spikes ? rust : "#59372a") +
      repeat(9, (i) =>
        at(
          72,
          48,
          path("M0-13V-27", "none", 2.6, spikes ? amber : bark),
          i * 16 - 64,
          spikes ? 1.18 : 0.7
        )
      )
    );
  }
  plate("compare_susan", raisedDisk(amber, "M49 45Q50 23 72 23Q94 23 95 45Q72 54 49 45Z", false));
  plate(
    "compare_coneflower",
    raisedDisk("#d98cb4", "M43 45L53 23Q72-3 91 23L101 45Q72 55 43 45Z", true)
  );
  plate(
    "compare_sunflower",
    path("M72 48V94", "none", 6, pine) +
      repeat(13, (i) =>
        at(
          72,
          51,
          oval(0, -46, 6, 20, amber, 1.3),
          i * 15 - 90,
          1 - Math.sin((i * Math.PI) / 12) * 0.5
        )
      ) +
      oval(72, 48, 43, 12, "#65442e") +
      repeat(12, (i) => dot(39 + i * 6, 47 + Math.sin(i * 3) * 3, 1.7, wheat))
  );

  plate(
    "compare_bumble",
    path("M47 48L34 73L15 78M58 51L53 79L32 84M66 56L86 82L106 87M31 48Q15 24 5 29", "none", 3) +
      oval(94, 50, 34, 26, ink) +
      path("M80 27Q94 49 81 73", "none", 10, amber) +
      repeat(54, (i) =>
        at(
          94,
          50,
          path("M0-25L2-29", "none", 2),
          (i * 360) / 54,
          1 + 0.24 * Math.abs(Math.sin((i * 2 * Math.PI) / 54))
        )
      ) +
      dot(55, 48, 24, "#e5b94b", 2) +
      repeat(35, (i) => at(55, 48, path("M0-19L2-27", "none", 2, bark), (i * 360) / 35)) +
      oval(28, 51, 15, 16, ink) +
      oval(23, 48, 5, 8, blue) +
      dot(22, 44, 2, cream) +
      path("M57 34Q70-6 117 10Q126 30 57 34Z", "#e1ecd9") +
      path("M63 31L95 15L117 13")
  );
  const shortBill = (color) => path("M85 37Q107 35 119 48L86 59Z", color) + path("M84 47L118 48");
  const finchStreaks = path("M49 64L55 71M58 61L65 70M44 72L50 79M61 74L68 81", "none", 3, bark);
  plate("compare_finch", head(shortBill(bark), "#ac8e6c") + finchStreaks);
  plate("compare_male_finch", head(shortBill(bark), "#c65047") + finchStreaks);
  plate(
    "compare_cardinal",
    head(shortBill("#ff7c38"), "#cf4936", true) +
      path("M52 40Q68 47 83 33L85 59L70 75L53 59L68 49Z", ink)
  );
  plate(
    "compare_sparrow",
    head(shortBill(wheat), "#b59a77") +
      path("M36 31Q52 21 72 29L74 33Q50 31 33 42Z", cream, 1) +
      path("M35 49L62 40", "none", 4, bark)
  );
  plate(
    "compare_crown",
    head(shortBill("#ebb086"), "#a9a49b") +
      path("M33 39Q43 3 79 20L91 36Q62 23 33 39Z", ink) +
      path("M40 29Q55 10 78 22", "none", 5, "#fff") +
      path("M36 39Q59 24 86 34", "none", 5, "#fff") +
      path("M33 49L62 40", "none", 5)
  );
  plate(
    "compare_tail",
    path("M72 21Q25-9 11 28C-4 72 58 94 77 79C126 90 151 29 114 16Q92 6 72 21Z", cream) +
      [ink, wheat, "#696b65", cream, bark, ink, wheat, bark]
        .map((color, i) =>
          at(
            72,
            26,
            path("M-55 5Q-53 49 0 47Q55 45 55 4Q38-16 0 2Q-38-14-55 5Z", color, 1),
            0,
            1 - i * 0.1
          )
        )
        .join("")
  );
  plate(
    "compare_varnish",
    path("M12 63Q4 19 72 20Q138 12 132 57Q117 91 48 81Q17 80 12 63Z", cream) +
      path("M13 54Q4 16 72 13Q132 6 132 49Q113 77 54 70Q17 69 13 54Z", amber) +
      path("M19 46Q9 17 72 13Q132 6 125 43Q112 68 47 60Q27 59 19 46Z", "#983621") +
      path("M32 38Q43 22 89 21M51 47L69 46", "none", 5, cream)
  );

  // Field Guide expansion. Shared silhouettes keep paired traits at the same scale.
  function flowerFace(n, color, split = false) {
    return (
      repeat(n, (i) =>
        at(
          72,
          48,
          path(
            split
              ? "M0 0C-31-22-18-50-9-40L0-25L9-40C18-50 31-22 0 0Z"
              : "M0 0C-23-14-21-42 0-42C21-42 23-14 0 0Z",
            color,
            1.6
          ) + path("M0-6V-21", "none", 1.4, bark),
          (360 * i) / n
        )
      ) +
      dot(72, 48, 10, amber, 2) +
      repeat(7, (i) => at(72, 48, dot(0, -6, 1.6), (i * 360) / 7))
    );
  }
  plate("yellow_five", flowerFace(5, "#fada45"));
  plate("white_five", flowerFace(5, "#fff"));
  plate("white_four", flowerFace(4, "#fff"));
  plate("blue_five", flowerFace(5, "#989be6"));
  plate("purple_four", flowerFace(4, "#ba81c9"));
  plate("three_petals", flowerFace(3, "#9793ea"));
  plate("notched_petals", flowerFace(5, "#fff", true));
  plate(
    "funnel_bloom",
    path("M72 88V65", "none", 5, pine) +
      path("M20 24Q61 44 66 80L78 80Q84 44 124 24Z", "#fff") +
      oval(72, 25, 52, 17, "#fff") +
      oval(72, 28, 26, 10, "#994352", 0) +
      oval(72, 28, 8, 5, amber)
  );
  plate(
    "flower_spur",
    path("M55 17Q85 5 116 24L110 30Q74 12 74 32", "none", 4, pine) +
      path("M29 43Q66 3 93 36Q126 73 111 76Q97 80 98 67Q112 74 92 53Q68 79 27 61Z", amber) +
      oval(33, 52, 15, 20, rust) +
      path("M37 68Q12 81 14 59Q26 63 40 57Z", amber) +
      repeat(6, (i) => dot(51 + i * 5, 40 + (i % 2) * 10, 2, rust))
  );
  const pinna =
    path("M0 0L-5-9L-11-5Q-36-12-51-3Q-37 4-4 3Z", green, 1.3) +
    path("M-2 0L-43-3", "none", 1, pine);
  const fern =
    path("M72 93V10", "none", 3, pine) +
    at(72, 18, blade, 0, 0.29) +
    mirror(repeat(8, (i) => at(72, 20 + i * 9, pinna, 11, 0.29 + 0.095 * i)));
  plate("fern_frond", fern);
  plate(
    "edge_sori",
    at(17, 48, blade, 90, 2.45) +
      repeat(
        7,
        (i) =>
          dot(37 + i * 11, 48 - 24 * Math.sin(((i + 1) * Math.PI) / 8), 3, bark) +
          dot(37 + i * 11, 48 + 24 * Math.sin(((i + 1) * Math.PI) / 8), 3, bark)
      )
  );
  plate(
    "single_needles",
    path("M72 88V10", "none", 7, bark) +
      mirror(
        repeat(8, (i) =>
          at(72, 29 + i * 8, path("M0 0Q-24 0-40-19Q-38-23 0-6Z", green, 1.3), i * 3 - 17)
        )
      )
  );
  plate(
    "forked_bracts",
    repeat(3, (i) =>
      at(
        41 + i * 32,
        10 + (i % 2) * 19,
        path("M-23 0H23V27Q0 48-23 27Z", bark) +
          path("M-6 9L-13 48L-4 38L0 62L4 38L13 48L6 9Z", wheat)
      )
    )
  );
  plate(
    "ribbed_cactus",
    path("M32 87V44C32-8 112-8 112 44V87Z", green) +
      mirror(path("M51 87V41Q51 14 70 7", "none", 3, pine)) +
      [40, 59, 83, 102]
        .map((x) =>
          repeat(4, (i) =>
            at(x, 27 + 16 * i, path("M-5-6L0 0L6-5M0 0V-8", "none", 1.4) + dot(0, 0, 2, cream, 1))
          )
        )
        .join("")
  );

  const coil =
    path("M15 66C51-31 89 128 130 27", "none", 29) +
    path("M15 66C51-31 89 128 130 27", "none", 25, "#776744");
  plate("snake_stripe", coil + path("M15 66C51-31 89 128 130 27", "none", 5, "#fbd973"));
  plate(
    "snake_bands",
    coil +
      path(
        "M11 45L31 59M34 22L42 46M65 30L51 52M86 71L98 50M109 78L105 54M131 57L113 41",
        "none",
        8
      )
  );
  const shell =
    oval(72, 48, 58, 40, pine) +
    oval(72, 48, 49, 33, green) +
    path(
      "M28 34L46 42L60 29H83L98 42L116 34M28 62L46 54L60 67H83L98 54L116 62M46 42V54M98 42V54M60 29V15M83 29V15M60 67V81M83 67V81M60 29L65 48L60 67M83 29L78 48L83 67M65 48H78"
    );
  plate("turtle_shell", shell);
  plate(
    "turtle_rim",
    shell +
      repeat(18, (i) =>
        at(
          72 + 53 * Math.cos((i * Math.PI) / 9),
          48 + 36 * Math.sin((i * Math.PI) / 9),
          oval(0, 0, 4, 3, "#ee5634", 1),
          i * 20 + 90
        )
      )
  );
  plate(
    "slider_patch",
    path("M120 42Q94 44 73 30Q25 7 12 48Q19 68 59 66L120 83Z", pine) +
      path("M16 49L88 59L119 70M26 59L68 63M46 26L92 44", "none", 3, amber) +
      dot(36, 39, 8, amber, 2) +
      dot(36, 39, 4) +
      path("M53 40L86 51", "none", 10, "#de442b")
  );
  plate(
    "toe_pads",
    path("M85 88L65 60M65 60L18 42M65 60L46 14M65 60L89 14M65 60L125 48", "none", 9, pine) +
      [
        [18, 42],
        [46, 14],
        [89, 14],
        [125, 48]
      ]
        .map(([x, y]) => dot(x, y, 10, green, 2))
        .join("")
  );
  const frogBack = mirror(
    path("M72 10Q41 10 48 44L29 30L37 51L49 55Q21 48 32 78L52 89L50 72Q61 86 72 82", green) +
      dot(53, 21, 6, ink, 2)
  );
  plate("back_cross", frogBack + path("M53 32L88 70M53 70L91 32", "none", 6, bark));
  const newt =
    path(
      "M37 44L26 23L41 17M42 52L31 74L45 82M82 50L91 76L103 82M79 43L91 25L84 15",
      "none",
      7,
      bark
    ) +
    path(
      "M12 47Q19 32 37 39Q72 32 91 42Q125 56 132 15Q137 71 84 56Q68 64 37 55Q19 62 12 47Z",
      bark
    ) +
    dot(24, 41, 3, amber) +
    dot(24, 53, 3, amber);
  plate("salamander_tail", newt);
  plate(
    "grainy_skin",
    newt +
      repeat(32, (i) =>
        dot(36 + (i % 11) * 4.7, 41 + Math.floor(i / 11) * 6 + Math.sin(i * 43), 1.9, wheat, 1)
      )
  );
  plate("smooth_skin", newt + path("M22 47Q70 42 95 50", "none", 6, "#da653b"));

  function web(zig) {
    return (
      repeat(12, (i) => at(72, 48, path("M0 0V-65", "none", 1.3, bark), i * 30)) +
      repeat(5, (i) => dot(72, 48, 9 * i + 7, "none", 1.2)) +
      (zig
        ? path("M66 14L78 20L66 26L78 32L66 38M66 58L78 64L66 70L78 76L66 82", "none", 5, blue)
        : "")
    );
  }
  plate("orb_web", web(false));
  plate("zigzag_silk", web(true));
  plate(
    "spider_eyes",
    oval(72, 48, 55, 37, bark) +
      mirror(
        dot(53, 41, 17, ink, 2) +
          dot(48, 36, 5, cream) +
          dot(26, 39, 7, ink, 1) +
          oval(59, 72, 10, 14, pine)
      )
  );
  function spider(round) {
    return (
      mirror(
        path(
          "M67 47L35 32L16 9M67 46L35 45L12 32M67 43L39 57L17 66M67 42L47 73L29 87",
          "none",
          round ? 3 : 6
        )
      ) +
      oval(72, round ? 30 : 28, round ? 27 : 16, round ? 25 : 20, bark) +
      oval(72, round ? 61 : 52, round ? 13 : 22, 14, ink) +
      mirror(dot(65, round ? 66 : 58, 3, cream))
    );
  }
  plate("spider_jump", spider(false));
  plate("spider_round", spider(true));
  plate(
    "elbowed_antennae",
    mirror(
      path("M60 66L34 23L11 44", "none", 5) + repeat(4, (i) => dot(13 + i * 5, 42 - i * 5, 3, bark))
    ) +
      oval(72, 66, 29, 24, bark) +
      mirror(dot(51, 61, 6))
  );
  plate(
    "bee_shine",
    oval(72, 18, 16, 11, ink) +
      oval(72, 42, 25, 21, amber) +
      oval(72, 66, 24, 24, ink) +
      oval(79, 65, 6, 14, blue, 0) +
      mirror(path("M53 35C0 39 10 89 30 72Z", "#dfecdf"))
  );
  plate(
    "folded_wings",
    path("M14 45L131 56", "none", 6, blue) +
      oval(28, 47, 13, 8, pine) +
      dot(14, 43, 7, blue, 2) +
      path("M26 44Q108-2 113 24Q110 34 26 44Z", "#cce0da") +
      path("M26 44L110 21M21 51L10 69M28 52L32 68M34 52L51 71")
  );
  plate(
    "leaf_legs",
    path("M28 13L98 34L41 78L13 86", "none", 6, bark) +
      path("M98 34Q105 62 41 78Q44 41 98 34Z", bark) +
      path("M95 37L44 76", "none", 2, wheat)
  );
  const monarchWing =
    mirror(
      path("M69 51C-10 24 28 108 56 82Q72 73 69 51Z", "#f39830", 4) +
        path("M69 52C-9 65 20 8 11 9Q53 10 69 52Z", "#f39830", 5) +
        path("M69 52L22 15M69 52L39 79M69 52L25 66M69 52L59 80M17 31L45 20M38 43L18 40M47 34L45 19")
    ) + oval(72, 48, 5, 25, ink);
  plate("compare_monarch", monarchWing);
  plate("viceroy_line", monarchWing + mirror(path("M26 55Q52 53 61 78", "none", 3.5)));
  plate(
    "wing_eyes",
    mirror(
      path("M69 47Q13 37 26 70C34 92 66 91 69 47Z", bark, 3) +
        path("M69 53Q8 65 13 12Q51 8 69 53Z", bark, 3) +
        path("M16 44L43 23", "none", 7, wheat) +
        path("M45 32L54 28M50 39L59 35", "none", 3, amber) +
        dot(55, 73, 5, amber, 2)
    ) +
      oval(72, 48, 5, 25, ink) +
      mirror(
        dot(42, 64, 12, amber, 2) +
          dot(42, 64, 8, ink) +
          dot(44, 62, 3, cream) +
          dot(27, 32, 8, amber, 2) +
          dot(27, 32, 4)
      )
  );
  plate(
    "seven_spots",
    oval(72, 22, 22, 14, ink) +
      oval(72, 55, 37, 35, "#d64429") +
      path("M72 20V90") +
      dot(72, 31, 6) +
      mirror(dot(50, 40, 6) + dot(58, 59, 6) + dot(48, 72, 5))
  );
  plate(
    "grasping_legs",
    path("M21 78L42 22L113 70L56 38L26 43", "none", 7, pine) +
      path("M44 22Q87 23 115 72Z", green) +
      repeat(5, (i) => at(61 + i * 9, 34 + i * 6, path("M0 0L-8 4")))
  );
  plate(
    "clear_wings",
    mirror(
      path("M72 53Q39 49 24 64Q23 82 72 62M72 49Q28 11 12 24Q7 58 72 55", paper, 6, bark) +
        path("M68 51L19 29M68 51L32 47M72 44L59 18")
    ) +
      oval(72, 54, 10, 30, rust) +
      oval(72, 42, 14, 14, pine)
  );

  plate(
    "egret_foot",
    path("M57 9L66 63", "none", 8) +
      path("M66 63L18 70M66 63L120 53M66 63L126 69M66 63L105 86", "none", 6, amber)
  );
  function soaring(tips) {
    return (
      path(tips ? "M62 54L61 73H83L82 54Z" : "M63 51L56 87H88L81 51Z", ink) +
      mirror(
        path("M72 32L20 17L6 12L12 23L5 21L13 31L6 30L13 40L8 41Q18 60 68 60Z", ink) +
          path(tips ? "M12 21L27 27L34 51L15 44Z" : "M12 30L63 43L65 58Q18 56 12 30Z", "#b7bbc0")
      ) +
      oval(72, 40, 9, 24, ink) +
      dot(72, 19, 6, tips ? ink : rust, 1)
    );
  }
  plate("vulture_tip", soaring(true));
  plate("vulture_edge", soaring(false));
  const owl = (tufts) =>
    oval(72, 52, 47, 40, bark) +
    mirror(
      (tufts ? path("M29 8L58 25L36 40Z", bark) : "") +
        oval(53, 50, 22, 25, wheat) +
        dot(53, 47, 12, tufts ? amber : ink, 2) +
        dot(53, 47, 6) +
        dot(50, 44, 2, cream)
    ) +
    path("M66 55L78 55L72 70Z", amber);
  plate("owl_tufts", owl(true));
  plate("owl_round", owl(false));
  plate("spear_bill", head(path("M85 38L141 47L85 54Z", amber) + path("M86 46L140 47"), bark));
  plate(
    "compare_hook_tip",
    head(path("M85 38L126 39Q140 44 128 57L124 50L85 53Z", amber) + path("M86 46L124 44"), ink)
  );
  plate(
    "chip_stripes",
    oval(72, 48, 60, 30, rust) +
      repeat(5, (i) => at(72, 30 + 9 * i, path("M-45 0Q-6-5 45 0", "none", 5), 0, 1))
  );
  function brush(dark) {
    return (
      path("M12 66Q29 9 85 30Q111 42 134 26Q117 77 71 69Q28 62 12 82Z", dark ? "#8e887c" : rust) +
      path("M88 32Q115 40 134 26Q123 61 91 67L99 58L86 56L100 48L90 43Z", dark ? ink : cream) +
      (dark ? path("M25 50Q48 17 100 38", "none", 6) : "")
    );
  }
  plate("fox_white", brush(false));
  plate("fox_black", brush(true));
  plate(
    "smooth_shelf",
    path("M17 25Q61 36 106 12Q147 79 79 84Q21 89 17 25Z", amber) +
      path("M19 34Q88 51 112 23Q142 73 77 80Q28 85 19 34Z", wheat)
  );
  plate(
    "blunt_ridges",
    path("M17 13Q34 53 58 59L57 87H87V59Q117 50 127 13Q61 23 17 13Z", amber) +
      mirror(path("M65 72Q63 40 34 25M52 39L51 25M72 61L66 27", "none", 5, rust))
  );
  plate(
    "puffball",
    path("M51 83L50 66C-16-9 160-20 95 66L92 83Z", cream) +
      repeat(5, (i) =>
        repeat(5, (j) => at(48 + j * 12, 19 + i * 10, path("M-3 3L0-3L3 3", wheat, 1)))
      )
  );

  plate(
    "compare_sumac",
    path("M72 91V29", "none", 5, bark) +
      repeat(7, (i) =>
        repeat(i + 1, (j) => dot(72 + 10 * j - i * 5, 12 + i * 10, 7, i % 2 ? rust : "#a64221", 1))
      )
  );
  plate(
    "compare_five",
    path("M72 92V34", "none", 3, pine) +
      at(72, 43, leaflet, 0, 0.86) +
      mirror(at(72, 51, leaflet, -58, 0.91) + at(72, 68, leaflet, -88, 0.64))
  );
  function cheek(bib) {
    return (
      head(bib ? path("M87 39L105 45L86 50Z", ink) : path("M87 39L140 43L86 50Z", ink), blue) +
      path("M35 40Q45 6 80 21L90 37Q55 24 35 40Z", ink) +
      path(
        bib ? "M33 42Q59 31 86 44Q66 66 33 42Z" : "M34 41Q57 24 86 42Q73 65 89 81Q40 79 34 41Z",
        "#fffdf0",
        0
      ) +
      (bib ? path("M49 54L85 48L78 72Z", ink) : "") +
      dot(69, 37, 5) +
      dot(70, 36, 1.5, cream)
    );
  }
  plate("compare_chick", cheek(true));
  plate("compare_nuthatch", cheek(false));
  plate("black_bib", cheek(true));
  plate("white_cheek", cheek(false));
  plate("pointed_bill", head(path("M87 40L128 47L87 52Z", amber) + path("M88 46L126 47"), ink));
  plate(
    "flat_flycatcher_bill",
    oval(72, 30, 34, 25, bark) +
      mirror(dot(46, 35, 6)) +
      path("M54 39Q72 33 90 39L72 85Z", ink) +
      path("M72 43V77", "none", 2, wheat)
  );
  plate(
    "shoulder_patch",
    perchingBird(ink, ink, tail) +
      path("M55 46Q66 29 82 36L78 45Z", amber) +
      path("M55 43Q71 24 82 36Z", "#d03b25")
  );
  plate(
    "wood_duck_crest",
    head(path("M85 42L126 44Q130 57 85 54Z", rust), pine) +
      path("M84 27Q46-7 11 56Q35 45 72 40Z", pine) +
      path("M13 56Q43 31 84 31M25 62L62 45L40 76", "none", 3, cream) +
      dot(69, 38, 5, rust, 1.5)
  );
  plate(
    "rush_spray",
    path("M59 91L57 7", "none", 6, pine) +
      repeat(7, (i) =>
        at(
          58,
          56,
          path("M0 0V-34", "none", 2, green) +
            repeat(4, (j) =>
              at(j % 2 ? 4 : -4, -20 - j * 5, oval(0, 0, 3, 5, bark, 1), j % 2 ? 45 : -45)
            ),
          30 + i * 14,
          0.68 + (i % 3) * 0.25
        )
      )
  );
  plate(
    "tree_heaven_wings",
    path("M28 6L76 35L108 20M45 17L37 43M71 31L74 49M107 21V39", "none", 3, bark) +
      [
        [37, 55],
        [74, 60],
        [107, 48]
      ]
        .map(([x, y]) =>
          at(
            x,
            y,
            path("M0-28Q19-13 8 4Q0 17 4 30Q-17 16-8-4Q4-14 0-28Z", wheat) + dot(0, 0, 5, rust, 1),
            15
          )
        )
        .join("")
  );
  plate(
    "compare_longtail",
    perchingBird("#504239", ink, path("M66 42L4 69L11 85L57 63Z", ink), "", "#415b65", ink) +
      dot(99, 22, 3, amber)
  );
  plate(
    "compare_square",
    perchingBird(
      wheat,
      blue,
      path("M56 44L6 65L14 83L62 62Z", blue) + path("M14 63L21 78", "none", 6)
    )
  );
  plate("compare_wedge", perchingBird(wheat, bark, path("M56 44L4 85L62 62Z", bark)));
  function back(barred) {
    return (
      oval(72, 24, 18, 17, barred ? rust : ink) +
      oval(72, 57, 32, 33, ink) +
      (barred
        ? repeat(7, (i) =>
            at(
              72,
              35 + i * 7,
              path("M-19 0L-9-2L0 1L9-2L19 0", "none", 3, cream),
              0,
              1.2 - Math.abs(i - 3) * 0.1
            )
          )
        : path("M62 30L72 81L82 30Z", cream) +
          mirror(repeat(5, (i) => dot(52, 40 + 7 * i, 2.3, cream))))
    );
  }
  plate("compare_back", back(false));
  plate("compare_bars", back(true));
  plate(
    "compare_spotted",
    perchingBird(
      wheat,
      bark,
      tail,
      path("M85 35Q96 47 107 36", "none", 6) +
        repeat(10, (i) => dot(83 + (i % 4) * 7, 51 + Math.floor(i / 4) * 8, 2))
    )
  );
  plate(
    "compare_junco",
    perchingBird(cream, blue, tail, path("M81 44Q90 55 108 46L106 33L83 33Z", blue, 0))
  );
  plate(
    "compare_lady",
    oval(72, 23, 21, 14, cream) +
      path("M55 23L64 17L72 26L80 17L89 23", "none", 5) +
      oval(72, 58, 36, 32, "#ea8827") +
      path("M72 27V89")
  );
  plate(
    "compare_groundhog",
    path("M49 53L9 67Q3 79 54 69Z", bark) +
      oval(73, 55, 43, 24, bark) +
      oval(108, 42, 22, 17, bark) +
      dot(98, 28, 7, bark, 2) +
      dot(117, 40, 3) +
      dot(128, 44, 4) +
      path("M41 66L36 78H57M97 60L99 78H114", bark)
  );
  plate(
    "compare_boneset",
    path("M72 91V75", "none", 3, pine) +
      path(
        "M72 78L54 60L57 59L49 47L54 47L51 34L56 36L56 24L60 26L72 5L84 26L88 24L88 36L93 34L90 47L95 47L87 59L90 60Z",
        green
      ) +
      path("M72 75V14", "none", 2, pine) +
      mirror(path("M72 68Q57 53 60 33M72 51L63 38", "none", 1.5, pine))
  );
  plate(
    "compare_triangle",
    path("M72 88V56", "none", 4, pine) +
      path("M72 8L53 34L57 33L42 49L47 48L30 68L72 65L114 68L97 48L102 49L87 33L91 34Z", green) +
      path("M72 65V15M72 64L54 43M72 64L90 43")
  );

  // Lesson plates show the named example, especially when a count or color is graded.
  plate(
    "horsetail_sheath",
    path("M61 91V5H83V91Z", green) +
      path("M68 90V6M76 90V6", "none", 1.5, pine) +
      mirror(path("M63 65L20 26M63 65L40 14M63 65L11 56", "none", 4, pine)) +
      path("M56 37H88L84 68H60Z", wheat) +
      repeat(4, (i) => at(56 + 8 * i, 38, path("M0 0L4-15L8 0Z", ink, 1))) +
      path("M61 64H83", "none", 3, bark)
  );
  plate(
    "compare_poison_ivy",
    path("M72 91V37M72 56L60 53M72 56L84 53", "none", 3, pine) +
      at(72, 37, leaflet, 0, 0.71) +
      mirror(at(59, 53, leaflet, -103, 0.92))
  );
  plate(
    "compare_walnut",
    path("M72 91V19", "none", 3, pine) +
      at(72, 22, leaflet, 0, 0.42) +
      mirror(repeat(7, (i) => at(71, 27 + i * 9, group("scale(.59 1)", leaflet), -70, 0.8)))
  );
  plate(
    "compare_cork",
    path("M37 4H101L111 92H29Z", "#a49680") +
      path("M53 5L48 51L52 90M89 5L93 91", "none", 3, bark) +
      repeat(7, (i) =>
        at(
          50 + (i % 2) * 36,
          14 + i * 11,
          path("M-14 2L-10-4L-2-3L5-8L14-3L12 3L2 5L-4 3L-10 6Z", "#76614c") +
            path("M-10 0L-3-1L4-4L10-2", "none", 2, wheat)
        )
      )
  );
  plate(
    "compare_sycamore",
    path(
      "M72 78L34 69L42 61L15 26L46 35L45 24L55 32L72 4L89 32L99 24L98 35L129 26L102 61L110 69Z",
      green
    ) +
      stalk +
      mirror(path("M72 77V12M72 77L23 32M50 57L42 65", "none", 2, pine))
  );
  plate(
    "compare_ivy",
    path(
      "M72 70Q46 84 17 73L39 53L17 27L55 39L72 5L89 39L127 27L105 53L127 73Q98 84 72 70Z",
      pine
    ) +
      path("M72 69V91", "none", 3, bark) +
      mirror(path("M72 70V13M72 70L27 34M72 70L27 71", "none", 2.6, cream))
  );
  const lobedFan = (color) =>
    path("M72 90L72 60", "none", 3, pine) +
    repeat(5, (i) =>
      at(
        72,
        58,
        path("M0 2L-13-27L-9-26L-13-40L-5-37L0-51L5-37L13-40L9-26L13-27Z", color, 1.5) +
          path("M0 0V-42", "none", 1.5, pine),
        i * 54 - 108
      )
    );
  plate(
    "compare_geranium",
    lobedFan(green) +
      dot(72, 58, 9, green) +
      repeat(5, (i) => at(72, 58, path("M0 0V-14", "none", 1.5, pine), i * 54 - 108))
  );
  plate(
    "compare_larkspur",
    at(48, 19, group("translate(-72 0)", lobedFan(green)), 0, 0.67) +
      at(107, 30, group("translate(-72 -48)", flowerFace(5, "#6f66bc")), 0, 0.64)
  );
  plate(
    "compare_columbine",
    path("M72 42Q86 6 121 8", "none", 3, pine) +
      repeat(5, (i) =>
        at(
          72 + (i - 2) * 11,
          48,
          path("M-6 11L-2-34Q0-39 2-34L6 11Z", "#ce4632", 1.5) + oval(0, 10, 6, 6, amber, 1.5),
          i * 10 - 20
        )
      ) +
      repeat(7, (i) => path("M72 59L" + (53 + 6 * i) + " " + (79 + (i % 3) * 4), "none", 2, amber))
  );
  plate(
    "compare_spring_beauty",
    flowerFace(5, "#fff7ef") +
      repeat(5, (i) =>
        at(72, 48, path("M0-11L0-38M-4-12L-8-32M4-12L8-32", "none", 1.9, "#c15c84"), i * 72)
      )
  );
  plate(
    "compare_trout_lily",
    path("M72 89Q15 63 72 5Q129 63 72 89Z", green) +
      repeat(9, (i) =>
        oval(59 + (i % 3) * 13, 37 + Math.floor(i / 3) * 14 + (i % 3) * 3, 5, 3, bark, 0)
      ) +
      mirror(path("M72 87V8M72 84Q41 58 72 8", "none", 1.9, pine))
  );
  plate(
    "compare_yarrow",
    path("M72 91V6", "none", 3, pine) +
      mirror(
        repeat(10, (i) =>
          at(
            72,
            19 + i * 7,
            path("M0 0L-34-8", "none", 2, pine) +
              repeat(4, (j) => at(-7 - j * 7, -j * 2, path("M-4-6L0 0L-7 2", "none", 2.5, pine))),
            26,
            0.37 + 0.47 * Math.sin((i * Math.PI) / 12)
          )
        )
      )
  );
  plate(
    "compare_skimmer",
    darner + mirror(path("M64 35L39 33L40 23L64 33ZM64 37L38 38L41 48Z", ink))
  );
  plate(
    "compare_starling",
    perchingBird("#354440", "#44364a", path("M42 50L22 61L29 70L55 64Z", ink), "", "#424052") +
      repeat(9, (i) => dot(89 + (i % 3) * 9, 42 + Math.floor(i / 3) * 10, 1.5, wheat))
  );
  plate("compare_titmouse", head(narrowBill, "#919699", true) + path("M80 26L91 40L81 43Z", ink));
  plate(
    "compare_goldfinch",
    head(shortBill("#e38943"), "#f2cb3c") + path("M41 24Q72 1 88 36Q73 21 41 24Z", ink)
  );

  // Species-specific details for the extended comparisons. Each pair's first
  // question uses the same plates as the field guide and the result card.
  function drawBirdPairs() {
    const gray = "#878783",
      sky = "#4979b2",
      snow = "#fffdf5",
      lemon = "#ffdb44";
    const tailOf = (color) => path("M48 54L9 75L16 81L57 67Z", color);
    plate(
      "bluebird",
      perchingBird(
        snow,
        sky,
        tailOf(sky),
        path("M86 35Q98 39 110 35L108 54Q91 67 69 61Z", rust, 0),
        sky,
        ink
      )
    );
    plate(
      "robin",
      perchingBird("#d46531", gray, tailOf(gray), "", "#524d49") + dot(99, 22, 7, "none", 1.2)
    );
    plate(
      "jay",
      perchingBird(cream, sky, tailOf(sky), path("M69 24Q73 47 100 45", "none", 5), sky, ink) +
        path("M96 10L56 5L74 20", sky) +
        path("M49 46L63 59M57 42L71 54M67 38L78 49", "none", 3) +
        path("M69 36L79 48", "none", 4, snow)
    );
    plate(
      "mocker",
      perchingBird(cream, gray, path("M49 51L2 74L6 81L53 60Z", ink), "", gray, ink) +
        path("M52 44L66 58M61 40L74 53M8 79L39 65", "none", 3, snow)
    );
    function raptor(light) {
      return (
        mirror(
          path("M72 43Q55 28 7 28L20 50L62 60Z", bark) +
            path("M12 34L34 45M17 41L30 48", "none", 2, ink)
        ) +
        path("M62 52L40 81Q72 97 104 81L82 52Z", light ? snow : "#cb5a31") +
        (light ? "" : path("M44 76Q72 89 100 76", "none", 3)) +
        oval(72, 39, 16, 26, bark) +
        oval(72, 17, 10, 12, light ? snow : wheat) +
        path("M69 8L72 2L75 8Z", amber)
      );
    }
    plate("redtail", raptor(false));
    plate("eagle", raptor(true));
    const wader = (fill, bill, thickness) =>
      path("M21 91Q46 79 28 56Q6 24 47 23L57 42Q32 43 46 66Q55 87 49 90Z", fill) +
      oval(46, 32, 25, 14, fill) +
      path("M64 26L139 33L64 " + (26 + thickness) + "Z", bill) +
      dot(55, 29, 4, amber, 1) +
      dot(55, 29, 2);
    plate("heron", wader("#93a8af", amber, 17) + path("M9 43Q18 16 51 21", "none", 5));
    plate("egret", wader(snow, ink, 10));
    const rump = (fill, bar) =>
      path("M59 60L52 88H92L85 60Z", ink) +
      oval(72, 43, 22, 31, gray) +
      dot(72, 15, 12, bar ? gray : ink, 2) +
      path("M56 62Q72 50 88 62L86 73H58Z", fill) +
      mirror(
        path("M58 21Q34 30 50 74Q65 57 58 21Z", "#555758") +
          (bar ? path("M46 36L57 39M45 44L56 47", "none", 3, cream) : "")
      );
    plate("warbler", rump(lemon, true));
    plate("phoebe", rump(gray, false));
    plate(
      "goose",
      path("M35 90Q51 54 32 40Q9 7 59 8Q91 10 90 39L69 48L73 90Z", ink) +
        path("M44 29Q55 12 64 31Q70 42 84 41L68 55Q52 49 44 29Z", snow) +
        dot(72, 23, 3, cream) +
        path("M87 27L116 39Q125 49 88 43Z", ink)
    );
    plate(
      "turkey",
      path("M27 91Q60 76 51 47Q47 8 76 11Q98 10 98 36L80 46Q84 77 98 91Z", "#89a9b9") +
        path("M82 42Q117 68 91 79Q75 82 74 56Z", rust) +
        path("M93 29L116 38L94 43Z", wheat) +
        dot(82, 26, 4) +
        repeat(5, (i) => dot(58 + 5 * (i % 2), 47 + 8 * i, 5, coral, 1))
    );
    plate(
      "gull",
      head(path("M84 40L133 43Q140 56 123 56L86 54Z", amber) + path("M119 44V55", "none", 6), snow)
    );
    plate("sandpiper", head(path("M86 42L135 47L86 50Z", ink), "#bec0b7"));
    plate("crow", perchingBird(ink, ink, tailOf(ink), "", ink, ink) + dot(99, 21, 2, snow));
    plate(
      "pelican",
      path("M11 90L26 35Q40-6 72 18L68 41L50 50L44 90Z", wheat) +
        path("M53 34L137 46Q47 114 53 34Z", "#a27c69") +
        path("M54 30L137 40L133 49L54 41Z", "#dbb88d") +
        dot(48, 24, 4)
    );
  }
  drawBirdPairs();

  function drawAnimalPairs() {
    const cap = (fill, form) => path("M66 87L69 42H76L79 87Z", cream) + path(form, fill, 2.5);
    plate(
      "russula",
      path("M57 82L61 46H83L87 82Z", cream) +
        path("M11 42Q25 18 49 28Q72 42 95 28Q119 18 133 42Q129 55 72 56Q15 55 11 42Z", "#fffefa") +
        path("M26 35Q70 59 118 35", "none", 3, wheat)
    );
    plate(
      "mica",
      cap("#c68c4b", "M32 63Q32 10 72 10Q112 10 112 63Q72 73 32 63Z") +
        repeat(9, (i) =>
          path("M" + (37 + i * 9) + " 61q0-10 " + (18 - i * 4.5) + "-29", "none", 1.4, bark)
        ) +
        repeat(12, (i) =>
          dot(52 + (i % 5) * 10, 21 + Math.floor(i / 5) * 9 + (i % 2) * 3, 2, cream)
        )
    );
    plate(
      "bonnet",
      cap("#ed6921", "M37 55Q53 6 72 6Q91 6 107 55Q72 72 37 55Z") +
        path("M39 54Q72 43 105 54Q72 69 39 54Z", cream) +
        repeat(7, (i) => path("M72 50L" + (47 + i * 8) + " 57", "none", 1.7, rust))
    );
    plate("darner", darner + oval(72, 34, 10, 15, green));
    plate(
      "meadowhawk",
      darner +
        oval(72, 34, 11, 14, bark) +
        mirror(path("M64 28L70 36", "none", 3, cream) + dot(69, 40, 2.4, amber)) +
        repeat(5, (i) => dot(72, 53 + i * 7, 2, cream))
    );
    const butterflyBase = (color, detail) =>
      mirror(
        path("M69 43C-1 25 24 104 54 83Q70 78 69 43Z", color, 3) +
          path("M69 50Q7 63 8 8Q54 6 69 50Z", color, 3) +
          detail
      ) + oval(72, 49, 4, 25, ink);
    plate(
      "admiral",
      butterflyBase(
        ink,
        path("M28 48L50 19M31 72Q43 88 59 75", "none", 8, "#f35322") +
          dot(17, 19, 3, cream) +
          dot(27, 15, 3, cream) +
          dot(21, 29, 3, cream)
      )
    );
    plate(
      "crescent",
      butterflyBase(
        "#f5972a",
        path(
          "M69 48L13 13M69 48L16 35M69 48L46 81M69 48L29 72M69 48L42 18M27 50Q40 43 47 20M40 53Q44 38 55 31M27 65Q45 56 58 77",
          "none",
          2.7
        )
      )
    );
    const under = (fill, details) =>
      path("M43 77Q32 11 105 6L119 55Z", fill) +
      path("M37 77Q61 27 116 39Q140 79 79 86Z", fill, 3) +
      details +
      path("M19 65L44 77L78 84M19 65Q12 49 5 54M26 69L19 84M38 72L39 86", "none", 3) +
      dot(18, 65, 5);
    plate(
      "silver_spots",
      under(
        "#cf7437",
        repeat(8, (i) =>
          oval(65 + (i % 4) * 15, 59 + Math.floor(i / 4) * 14 - (i % 4) * 3, 6, 4, "#fffdfa", 1.5)
        ) + oval(74, 28, 8, 4, cream)
      )
    );
    plate(
      "sulphur",
      under(
        "#dbd96f",
        dot(83, 57, 9, "#fffefa", 1) +
          path("M74 57a9 9 0 1 0 18 0a9 9 0 1 0-18 0", "none", 3, "#b95174") +
          dot(95, 50, 4, cream, 1)
      )
    );
    function shoulder(fork) {
      const fill = fork ? "#9fb969" : "#83c9ed";
      return (
        path("M54 47L137 44V53H54Z", fork ? ink : fill) +
        oval(49, 44, 24, 16, fill) +
        dot(17, 41, 12, fill, 2) +
        path("M34 35L67 38M42 60L27 80M54 59L63 80", "none", 3) +
        path("M34 53L45 33L69 38L62 55Z", ink) +
        path(fork ? "M45 49L51 39" : "M41 53L52 34", "none", 5, fill) +
        (fork ? dot(58, 42, 2.6, fill) : "") +
        path("M63 32Q120-12 132 13Q135 21 63 32Z", "#cee5de")
      );
    }
    plate("bluet", shoulder(false));
    plate("forktail", shoulder(true));
    const waspFace = (antenna) =>
      oval(72, 60, 31, 28, antenna === ink ? amber : "#644332") +
      mirror(
        oval(47, 57, 10, 16, ink) +
          path("M61 48Q48 15 31 12L19 18", "none", 8) +
          path("M61 48Q48 15 31 12L19 18", "none", 4, antenna)
      ) +
      path("M68 79H76", "none", 3);
    plate("yellowjacket", waspFace(ink));
    plate("paper_wasp", waspFace("#ff8229"));
    plate(
      "wasp_wings",
      path("M72 38V65", "none", 6) +
        oval(72, 19, 14, 10, amber) +
        oval(72, 39, 15, 13, ink) +
        path("M72 58C49 62 61 83 72 91C83 83 95 62 72 58Z", amber) +
        path("M61 68H83M64 78H80", "none", 5) +
        mirror(
          path("M67 14Q58 1 45 6M66 38L48 62L43 79", "none", 3) +
            path("M61 43C3 48 31 82 61 43Z", "#a7c3bd") +
            path("M61 38C-12-16-9 56 61 38Z", "#c3dbd4")
        )
    );
    plate(
      "peeper",
      frogBack.replaceAll(green, wheat) + path("M53 32L88 70M53 70L91 32", "none", 6, bark)
    );
    plate(
      "coyote",
      path("M15 16Q91 6 134 76Q101 89 59 66Q28 56 15 16Z", "#b49b77") +
        path("M108 47L101 58L93 57L97 70L88 77L133 77Z", ink)
    );
    plate(
      "raccoon",
      path("M11 20Q69 4 130 63Q144 83 114 84Q38 69 11 20Z", "#aa9680") +
        path("M37 18L27 38L39 51L52 20ZM71 25L55 62L71 69L86 33ZM107 46L90 77L105 81L121 56Z", ink)
    );
  }
  drawAnimalPairs();

  function drawPlantPairs() {
    const vein = (d, w = 3, c = pine) => path(d, "none", w, c);
    const leaf = (x, y, a = 0, s = 1) => at(x, y, blade, a, s);
    const bloom = (x, y, n, color, s = 1) =>
      at(x, y, group("translate(-72 -48)", flowerFace(n, color)), 0, s);
    const gold = "#ffdc39",
      lilac = "#9c85ce",
      orange = "#ff9340";
    const shaft = vein("M72 90V10", 5);
    const bush = vein("M72 89V18 M72 54L39 31M72 72L108 40", 5, bark);
    const sprigLeaves = leaf(39, 31, -55, 0.65) + leaf(72, 29, -16, 0.54) + leaf(102, 46, 54, 0.72);
    const berries = (x, y, color) =>
      at(
        x,
        y,
        repeat(3, (i) => at(0, 0, dot(0, 9, 9, color, 1.7) + dot(0, 12, 2), i * 120))
      );
    plate("blueberry", bush + sprigLeaves + berries(46, 50, blue) + berries(96, 24, blue));
    plate(
      "bearberry",
      vein("M9 80Q32 56  70 72T132 70M42 69L58 42M92 74L102 50", 5, bark) +
        repeat(4, (i) => leaf(20 + i * 31, 70, -19 + i * 12, 0.54)) +
        leaf(57, 43, -40, 0.75) +
        leaf(99, 50, 30, 0.8) +
        berries(74, 39, rust)
    );
    plate(
      "leaf_tuft",
      vein("M63 90L72 55", 7, bark) + repeat(5, (i) => leaf(72, 56, 65 * i - 130, 1.09))
    );
    plate(
      "barberry",
      vein("M39 88L96 12", 7, bark) +
        path("M64 58L35 72L58 55Z", wheat) +
        repeat(4, (i) => leaf(64, 55, -76 + i * 50, 1.03))
    );
    plate(
      "paired_blooms",
      vein("M72 90V27", 6, bark) +
        mirror(
          leaf(71, 62, -70, 1.2) +
            path("M70 55Q61 47 43 27Q18 34 29 20Q16 5 40 13Q57 2 52 22Q66 37 70 55Z", "#fffefa") +
            vein("M49 32L34 15", 1.4, bark)
        )
    );
    plate(
      "three_veins",
      stalk +
        path("M72 77Q16 61 72 5Q128 61 72 77Z", green) +
        mirror(vein("M72 73V14M72 69Q47 55 68 24", 2.5))
    );
    plate(
      "half_teeth",
      stalk +
        path(
          "M72 76Q41 54 42 29L49 30L46 19L55 21L57 10L65 14L72 5L79 14L87 10L89 21L98 19L95 30L102 29Q103 54 72 76Z",
          green
        ) +
        veins
    );
    plate(
      "twin_leaf",
      stalk + mirror(path("M72 76C39 67 12 30 43 14Q73 6 72 76Z", green) + vein("M72 75L45 23", 2))
    );
    plate(
      "mulberry",
      vein("M30 90L69 60L118 67", 4, bark) +
        at(
          42,
          64,
          path("M0 0C-18 15-21-11-18-20Q-12-43 0-54Q24-29 20-8Q16 11 0 0Z", green) +
            vein("M0 9V-45", 2),
          -18
        ) +
        at(
          94,
          62,
          path("M0 0Q-29 10-24-24Q-10-12-11-26L0-54L10-24Q11-13 24-25Q30 10 0 0Z", green) +
            vein("M0 5V-43M0-6L-17-14M0-6L16-14", 2),
          15
        )
    );
    plate(
      "cork_wings",
      at(
        72,
        48,
        path("M-6-42H6V42H-6Z", bark) +
          path(
            "M-6-38L-17-31L-19-4L-15-3L-18 1V35L-6 41ZM6-39L19-32V5L15 10L19 12L17 36L6 41Z",
            wheat
          ) +
          vein("M-12-26V26M12-26V26", 1, bark),
        32
      )
    );
    plate(
      "downy_twig",
      at(
        72,
        48,
        path("M-8 43L-5-36Q0-50 5-36L8 43", wheat) +
          repeat(14, (i) => at(0, -31 + 5 * i, vein("M-6 0L-14-6M6 0L14-6", 1.7, bark))) +
          path("M5 3Q21-22 18-3L6 13Z", rust),
        32
      )
    );
    plate(
      "stamen_column",
      flowerFace(5, "#ed9aa1") +
        path("M64 55L99 21L106 26L74 62Z", cream) +
        repeat(4, (i) =>
          at(81 + i * 6, 44 - i * 6, dot(-4, -4, 3.7, gold, 1.4) + dot(5, 5, 3.7, gold, 1.4))
        ) +
        dot(106, 19, 6, rust, 2)
    );
    plate(
      "currant",
      vein("M20 67Q44-32 110 80M57 13L57 35M82 28L78 54M99 52L99 72") +
        leaf(37, 33, -52, 0.65) +
        repeat(4, (i) => bloom(53 + i * 20, 36 + i * 15, 5, coral, 0.28))
    );
    const cactus = (x, y, s) =>
      at(
        x,
        y,
        path("M-15 0V-40C-15-66 15-66 15-40V0", green) +
          vein("M-6 0V-48M6 0V-48", 2) +
          repeat(5, (i) =>
            at(0, -6 - i * 10, vein("M-21-3L-13 0L-18 4M20-3L13 0L18 4M-3-4L0 0L3-4", 1.5, ink))
          ),
        0,
        s
      );
    plate(
      "hedgehog",
      cactus(42, 83, 0.95) +
        cactus(100, 83, 1.2) +
        cactus(68, 86, 1.35) +
        bloom(67, 17, 7, coral, 0.32) +
        vein("M12 86H132", 3, bark)
    );
    plate(
      "saguaro",
      path(
        "M61 89V70Q24 71 24 42V30C24 16 41 16 41 30V42Q41 54 61 54V17C61 1 83 1 83 17V42Q103 42 103 31V22C103 8 120 8 120 22V33Q120 57 83 59V89Z",
        green
      ) + vein("M69 88V14M76 88V14M61 62Q32 62 32 42V28M83 50Q112 50 112 32V20", 2)
    );
    const ear =
      path("M0 0V-24", bark) +
      repeat(6, (i) =>
        at(0, -i * 4, oval(-4, -4, 5, 2.5, wheat, 1.1) + oval(4, -4, 5, 2.5, wheat, 1.1))
      );
    plate(
      "sedge",
      shaft +
        at(72, 39, group("scale(.55 1.2)", ear)) +
        at(55, 56, ear, -20, 0.79) +
        at(91, 70, ear, 19, 0.79) +
        vein("M72 68L55 56M72 82L91 70") +
        path("M72 76L15 48L64 66ZM72 86L129 58L84 76Z", green)
    );
    plate(
      "flatsedge",
      vein("M72 91V63L33 47M72 63L72 35M72 63L112 43") +
        path("M72 63L7 73L60 67ZM72 63L132 62L83 68Z", green) +
        at(33, 47, ear, -55, 1.05) +
        at(72, 35, ear) +
        at(112, 43, ear, 47)
    );
    plate(
      "brome",
      vein("M42 90Q48 4 107 21L117 37M51 55Q71 13 89 29L96 52M46 73Q65 43 72 51L80 66") +
        repeat(3, (i) => at(80 + i * 18, 66 - i * 15, ear, 146, 0.76))
    );
    plate(
      "garlic",
      vein("M72 91V53", 5) +
        vein("M61 44C10 21 55 3 51 23M89 47C130 40 112 3 99 22M76 40C57 24 91 6 74 6") +
        repeat(10, (i) => at(72, 45, oval(0, -16, 7, 10, "#d8a2aa", 1.3), 36 * i)) +
        dot(72, 45, 10, wheat, 2)
    );
    // Show the silhouette first. Use details that remain legible at quiz size.
    const scallop =
      path("M0 0Q-26 0-17-12Q-26-26-10-24Q0-42 10-24Q26-26 17-12Q26 0 0 0Z", green) +
      vein("M0 5V-23M0-5L-11-12M0-5L11-12", 1.7);
    plate(
      "rue_anemone",
      shaft + repeat(5, (i) => at(72, 49, scallop, 72 * i, 1.2)) + bloom(72, 48, 6, "#fff", 0.36)
    );
    plate("yellow_four", flowerFace(4, gold) + vein("M65 48H79M72 41V55", 3, cream));
    plate(
      "paintbrush",
      vein("M72 90V20", 5) +
        mirror(
          leaf(72, 81, -62, 0.97) +
            repeat(4, (i) =>
              at(
                72,
                72 - i * 10,
                path("M0 0Q-13-7-9-35L-3-27L0-39L4-27L9-34Q14-6 0 0Z", i % 2 ? orange : "#da4525"),
                -55 + i * 15,
                0.99 - i * 0.087
              )
            )
        )
    );
    plate(
      "nightshade",
      repeat(5, (i) =>
        at(72, 45, path("M0 3Q-20-10-6-24L0-40Q7-27 10-18Q19-6 0 3Z", "#9966b9"), 72 * i)
      ) +
        path("M62 46Q72 30 82 46L72 85Z", gold) +
        vein("M72 45V68", 2, bark)
    );
    const lobed =
      path("M0 0L-10-14L-4-12L-13-26L-7-23L-9-33L0-42L9-33L7-23L13-26L4-12L10-14Z", green) +
      vein("M0 4V-35", 1.8);
    plate("lobed_rosette", repeat(9, (i) => at(72, 49, lobed, i * 40)) + dot(72, 49, 4, pine));
    plate(
      "deadnettle",
      shaft +
        repeat(3, (i) =>
          mirror(
            at(
              72,
              74 - i * 23,
              path(
                "M0 0Q-2-16-19-12L-29-11L-26-6L-38-5L-34 0L-46 9L-33 12L-34 16L-18 17Q1 18 0 0Z",
                [green, "#997078", "#99577a"][i]
              ) + vein("M-2 0L-39 8", 2, ink),
              i * 21,
              1.17 - i * 0.17
            )
          )
        ) +
        at(73, 36, floret)
    );
    plate(
      "speedwell",
      repeat(4, (i) =>
        at(
          72,
          48,
          path("M0 0C-39-20-18-42 0-42C18-42 39-20 0 0Z", i === 2 ? "#e3e4ff" : "#8e9ee9") +
            vein("M0-9L-9-27M0-9L9-27", 1.4, blue),
          90 * i,
          i === 2 ? 0.73 : 1
        )
      ) + dot(72, 48, 8, "#fff", 2)
    );
    const tube = (color, lip) =>
      path("M13 46Q35 43 58 26Q84 7 98 28L99 65Q74 84 54 64Q32 49 13 54Z", color) +
      at(
        90,
        46,
        repeat(5, (i) =>
          at(0, 0, oval(0, -21, 14, 18, color), 36 + 72 * i, i === 0 || i === 4 ? 0.85 : lip)
        ) +
          oval(0, 0, 13, 11, bark) +
          vein("M0 1L-3 18M4 2L9 16", 3, amber)
      );
    plate("beardtongue", tube("#fff", 0.89));
    plate("monkeyflower", tube(orange, 1.14));
    plate(
      "jumpseed",
      vein("M33 89Q47 31 115 8") +
        [
          [43, 68],
          [52, 54],
          [65, 40],
          [80, 28],
          [97, 17],
          [114, 8]
        ]
          .map(([x, y], i) => at(x, y, floret, i * 41, 0.62))
          .join("")
    );
    plate(
      "vervain",
      vein("M72 90V40M72 71L36 48M72 64L112 47") +
        repeat(3, (i) =>
          at(
            [36, 72, 112][i],
            [48, 40, 47][i],
            repeat(6, (j) => oval(j % 2 ? 4 : -4, -j * 6, 5, 7, lilac, 1.4)),
            (i - 1) * 25
          )
        )
    );
    plate(
      "buttercup",
      vein("M72 91V39", 4) + at(72, 41, lobed, 0, 0.83) + mirror(at(72, 64, lobed, -76, 1.17))
    );
    const toothed =
      path(
        "M0 0L-14-17L-10-17L-17-24L-12-24L-16-32L-10-31L-12-39L-5-36L0-43L5-36L12-39L10-31L16-32L12-24L17-24L10-17L14-17Z",
        green
      ) + vein("M0 5V-35M0-10L-9-20M0-10L9-20", 1.7);
    plate(
      "mock_strawberry",
      vein("M72 90V52", 4) + at(72, 52, toothed) + mirror(at(72, 54, toothed, -87, 1.2))
    );
    plate(
      "sword_fan",
      repeat(9, (i) =>
        at(
          72,
          84,
          path("M0 0L-7-30L0-77L7-30Z", i % 2 ? pine : green),
          i * 19 - 76,
          1 - Math.abs(i - 4) * 0.045
        )
      )
    );
    plate("globe_lily", vein("M27 88C47 20 79-12 94 30", 5) + mirrorPetals());
    function mirrorPetals() {
      return at(
        94,
        26,
        path("M0 0C-44 4-41 56 0 58Q-29 42 0 0Z", "white") +
          path("M0 0C44 4 41 56 0 58Q29 42 0 0Z", "white") +
          path("M0 0C-25 9-26 50 0 58C26 50 25 9 0 0Z", "#fff") +
          oval(0, 0, 12, 4, green)
      );
    }
    plate("white_three", flowerFace(3, "#fff"));
    plate(
      "jack",
      path("M62 89C68 62 33 51 54 20C65 0 107 12 117 44Q88 29 84 54L80 89Z", green) +
        path("M54 32Q81 11 117 44Q89 29 84 54L60 53Z", bark) +
        path("M69 59V40Q76 30 83 40L81 61Z", wheat) +
        path("M62 88L51 47Q68 58 89 48L80 88Z", green) +
        vein("M64 56L68 83M76 56V83", 2, cream)
    );
    plate(
      "coiled_bloom",
      vein("M32 89C64 60 46 15 91 19S116 73 91 58Q80 51 91 43", 4) +
        [
          [39, 69],
          [45, 48],
          [52, 28],
          [68, 15],
          [89, 12],
          [110, 16],
          [123, 31],
          [121, 49],
          [106, 62],
          [91, 54],
          [94, 42]
        ]
          .map(([x, y], i) => bloom(x, y, 5, lilac, 0.32 - i * 0.021))
          .join("")
    );
    plate(
      "poppy",
      vein("M72 90V63", 4) +
        repeat(4, (i) =>
          at(
            72,
            72,
            path("M0 0Q-14-1-22-50Q0-71 22-50Q16-9 0 0Z", i % 2 ? orange : amber),
            -37 + i * 24,
            0.96
          )
        )
    );
    const pods = (shape) =>
      shaft +
      repeat(6, (i) =>
        at(
          72,
          88 - i * 10,
          group(
            i % 2 ? "scale(-1 1)" : "scale(1)",
            vein("M0 0L21-7", 2) + at(21, -7, shape, 30, 0.78)
          )
        )
      ) +
      bloom(72, 16, 4, "#fff", 0.28);
    plate("slender_pods", pods(oval(0, -17, 3, 18, green)));
    plate("pepper_disks", pods(path("M0 0C-21-7-8-28 0-20C8-28 21-7 0 0Z", green)));
    plate(
      "iris",
      repeat(3, (i) => at(72, 53, oval(0, -23, 9, 23, gold), i * 51 - 51)) +
        repeat(3, (i) =>
          at(
            72,
            47,
            path("M0 0Q-4 7-14 21C-27 51 27 51 14 21Q4 7 0 0Z", gold) + vein("M0 6V25", 5, amber),
            i * 70 - 70
          )
        )
    );
    plate("pimpernel", flowerFace(5, orange));
    plate(
      "mullein",
      shaft +
        mirror(leaf(72, 82, -67, 1.18) + leaf(72, 82, -40, 0.9)) +
        oval(72, 34, 9, 28, pine) +
        repeat(6, (i) => bloom(i % 2 ? 67 : 77, 14 + i * 7, 5, gold, 0.145))
    );
    plate(
      "vetch",
      vein("M72 91V32Q74 6 93 14T87 30Q79 29 84 22") +
        repeat(4, (i) => mirror(leaf(72, 81 - i * 15, -74, 0.78 - i * 0.05)))
    );
    plate(
      "balloon_pod",
      vein("M24 9Q74 14 114 31M42 13V25M72 18V33M103 27V40") +
        repeat(3, (i) =>
          at(
            42 + i * 31,
            24 + i * 8,
            path("M0 0C-21 4-20 42 0 49C20 42 21 4 0 0Z", green) + vein("M0 3Q-12 23 0 46", 2)
          )
        )
    );
    plate(
      "blue_star",
      repeat(6, (i) => at(72, 48, path("M0 0Q-21-35-2-37L0-43L2-37Q21-35 0 0Z", lilac), i * 60)) +
        dot(72, 48, 11, gold, 2)
    );
    plate(
      "prickles",
      path("M9 63Q32 29 127 40Q90 83 9 63Z", green) +
        vein("M10 62L125 41", 5, cream) +
        repeat(7, (i) => at(27 + 12 * i, 58 - 2.2 * i, path("M0 0L-8-18L6-1Z", wheat)))
    );
    plate(
      "sow_leaf",
      vein("M98 90V9", 10) +
        path(
          "M12 21Q28 25 40 21L42 29L51 24L55 32Q73 29 86 43C106 9 137 41 109 56Q92 54 92 69C95 88 69 73 75 63L52 60L49 54L34 52L35 46L25 45Z",
          green
        ) +
        vein("M20 29L92 54Q106 40 111 46", 2)
    );
    plate("mustard", stalk + at(72, 74, scallop, 0, 2));
    plate(
      "bittercress",
      vein("M72 90V27") +
        repeat(3, (i) =>
          mirror(
            at(72, 81 - i * 16, oval(-21, 0, 13, 8, green) + vein("M0 0H-19", 2), 16, 1 - i * 0.08)
          )
        ) +
        oval(72, 24, 20, 18, green) +
        vein("M72 41V17", 2)
    );
    plate(
      "goldenrod",
      vein("M39 89Q59 68 56 25", 5) +
        repeat(4, (i) =>
          at(
            55,
            68 - i * 13,
            vein("M0 0Q28-26 64-8", 2) +
              repeat(9, (j) => dot(j * 7, -5 - 10 * Math.sin(j * 0.36), 4, gold, 1.2)),
            i * -7,
            1 - i * 0.06
          )
        )
    );
    const yellowHead = group("translate(-72 -48)", rayFlower(36, gold, 14, 3.5));
    plate("dandelion", vein("M72 89V26", 6) + at(72, 34, yellowHead, 0, 0.72));
    plate(
      "sowthistle",
      vein("M72 89V20M72 53L31 32M72 66L109 40", 4) +
        leaf(72, 79, -67, 0.9) +
        leaf(72, 84, 77, 1.2) +
        at(31, 29, yellowHead, 0, 0.43) +
        at(72, 20, yellowHead, 0, 0.35) +
        at(109, 36, yellowHead, 0, 0.42)
    );
    plate("beggarticks", rayFlower(8, "#fff", 18, 10));
    plate(
      "wingstem",
      shaft +
        path("M72 29L57 39L60 87L72 79L86 86L86 59L72 51Z", green) +
        leaf(61, 40, -55, 1.14) +
        leaf(85, 61, 52, 1.26) +
        vein("M72 20V87", 2.6, ink)
    );
    plate(
      "sepals",
      repeat(5, (i) => at(72, 48, path("M0 0L-8-19L0-42L8-19Z", green), 36 + i * 72)) +
        bloom(72, 48, 5, "#fff", 0.82)
    );
    plate(
      "apple_stamens",
      flowerFace(5, "#fff") +
        repeat(13, (i) =>
          at(72, 48, vein("M0 0V-17", 1.5, bark) + dot(0, -18, 3, gold, 1.2), (i * 360) / 13)
        )
    );
    const serrated = (x, y, a, s) => at(x, y, '<g data-part="leaflet">' + toothed + "</g>", a, s);
    plate(
      "wineberry",
      vein("M72 90V43", 4) + serrated(72, 48, 0, 0.98) + mirror(serrated(71, 58, -71, 1.05))
    );
    plate(
      "wild_rose",
      vein("M72 89V32", 3) +
        serrated(72, 32, 0, 0.66) +
        mirror(repeat(3, (i) => serrated(69, 40 + i * 19, -63, 0.71)))
    );
    plate(
      "trillium_node",
      vein("M72 90V15", 4) + repeat(3, (i) => at(72, 52, group("scale(1.65 1)", blade), 120 * i))
    );
    plate(
      "cleavers_node",
      repeat(8, (i) => at(72, 48, group("scale(.42 .91)", blade), 45 * i)) + dot(72, 48, 4, pine)
    );
    plate(
      "arch_stem",
      vein("M22 88Q52 19 124 45", 4) +
        leaf(37, 65, -17, 0.77) +
        leaf(55, 49, 141, 0.94) +
        leaf(76, 42, -15, 0.79) +
        leaf(101, 41, 135, 0.92) +
        leaf(119, 44, 21, 0.68)
    );
    const cluster = (x, y, s) => at(x, y, bloom(0, 0, 4, "#fff", s));
    plate(
      "privet",
      shaft +
        mirror(
          repeat(3, (i) =>
            at(
              72,
              42 + i * 19,
              vein("M0 0L-31-15M-15-7L-16-21", 2) +
                cluster(-31, -15, 0.21) +
                cluster(-16, -21, 0.2) +
                cluster(-40, -8, 0.19),
              0,
              0.73 + i * 0.26
            )
          )
        ) +
        cluster(72, 14, 0.23)
    );
    plate(
      "cherry_spray",
      shaft +
        mirror(
          repeat(6, (i) =>
            at(
              72,
              26 + i * 11,
              vein("M0 0L-14-8", 2) + bloom(-14, -8, 5, "#fff", 0.17),
              0,
              0.75 + i * 0.09
            )
          )
        ) +
        bloom(72, 12, 5, "#fff", 0.19)
    );
    const sawEdge = (rx, ry, n) =>
      path(
        repeat(2 * n, (i) => {
          const angle = (i * Math.PI) / n,
            r = i % 2 ? 0.92 : 1;
          return (
            (i ? "L" : "M") +
            (72 + r * rx * Math.sin(angle)).toFixed(1) +
            " " +
            (42 - r * ry * Math.cos(angle)).toFixed(1)
          );
        }) + "Z",
        green,
        1.6
      );
    plate("aspen", stalk + sawEdge(34, 35, 34) + veins);
    plate("spirea", stalk + sawEdge(17, 35, 28) + vein("M72 73V12", 2));
    plate(
      "river_birch",
      stalk +
        path(
          "M72 5L82 19L82 15L89 26L89 23L99 36L98 29L109 48L105 46L110 54L72 77L34 54L39 46L35 48L45 29L44 36L55 23L55 26L62 15L62 19Z",
          green
        ) +
        veins
    );
  }
  drawPlantPairs();

  window.GridWildFieldPlates = { get: (id) => plates[id], partner: (id) => partners[id] };
})();
