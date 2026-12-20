// Traits apply to the two named US examples on the reference cards. The order
// here controls the pair browser. Opening from a genus always puts it first.
(function () {
  const pairs = [];
  function pair(group, a, b, artA, artB, tip, ...rows) {
    pairs.push({ group, kind: "Lookalikes", genera: [a, b], art: [artA, artB], tip, rows });
  }

  function contrast(...args) {
    pair(...args);
    pairs[pairs.length - 1].kind = "Beginner contrast";
  }

  pair(
    "Trees & shrubs",
    "Acer",
    "Platanus",
    "opposite_leaves",
    "alternate_leaves",
    "Both have lobed leaves. Follow two or three leaf stalks back to the twig.",
    [
      "Leaf arrangement",
      "Stalks meet in pairs across the twig.",
      "One stalk at a time, switching sides."
    ],
    ["Fruit", "Two wings joined at the base.", "A round ball on a long, thin stalk."],
    ["Upper branches", "Smooth gray bark on young branches.", "Flaking bark exposes pale patches."]
  );
  pair(
    "Trees & shrubs",
    "Acer",
    "Viburnum",
    "winged_seed_samara",
    "compare_viburnum",
    "Both have opposite, lobed leaves. Look beyond the leaf shape for fruit or flowers.",
    [
      "Fruit",
      "Paired wings spin as they fall.",
      "Clusters of small, round fruits ripen blue-black."
    ],
    [
      "Flowers",
      "Small reddish clusters early in spring, before the leaves expand.",
      "Flat clusters of white flowers above the leaves."
    ],
    ["Habit", "Can grow into a tall canopy tree.", "A woodland shrub, often with several stems."]
  );
  pair(
    "Trees & shrubs",
    "Fraxinus",
    "Carya",
    "compare_ash",
    "compare_hickory",
    "Find a bud where the whole leaf joins the twig. The smaller leaflets have no bud at their base.",
    ["Whole leaves", "Opposite pairs on the twig.", "One at each joint, alternating sides."],
    [
      "Leaflets",
      "Usually seven, pale underneath.",
      "Usually five, with the three end leaflets much larger."
    ],
    [
      "Fruit",
      "Clusters of single-winged seeds.",
      "A nut inside a thick husk that splits into four sections."
    ]
  );
  contrast(
    "Trees & shrubs",
    "Pinus",
    "Juniperus",
    "needle_bundle_number",
    "scale_like_leaf",
    "Check older foliage. Young red cedar shoots can have pointed, needle-like leaves.",
    [
      "Mature foliage",
      "Five soft, slender needles share one base.",
      "Small overlapping scales hug the twig."
    ],
    [
      "Seed cones",
      "Long woody cones hang down.",
      "On female trees, round blue cones resemble berries."
    ],
    [
      "Bark",
      "Deep furrows and broad ridges on older trees.",
      "Reddish bark peels in narrow strips."
    ]
  );

  pair(
    "Vines & herbs",
    "Vitis",
    "Smilax",
    "serrated_toothed_margin",
    "round_leaf",
    "Both vines climb with tendrils. Find the point where a tendril meets the stem.",
    [
      "Leaf edge",
      "Sharp teeth along a broad, often lobed blade.",
      "Usually smooth around a rounded blade."
    ],
    [
      "Tendrils",
      "Often forked, across the stem from a leaf.",
      "A pair grows from the base of the leaf stalk."
    ],
    ["Stem", "Woody, without prickles.", "Often lined with stout prickles."]
  );
  pair(
    "Vines & herbs",
    "Trifolium",
    "Oxalis",
    "compare_clover",
    "compare_sorrel",
    "Look at the outer end of each of the three leaflets, then find a flower.",
    [
      "Leaflets",
      "Rounded, often marked with a pale chevron.",
      "Heart-shaped, with a deep notch at the wide end."
    ],
    [
      "Flowers",
      "Tiny white pea flowers form a dense globe.",
      "Open yellow flowers with five petals."
    ],
    [
      "Growth",
      "Creeping stems root where they touch the ground.",
      "Leaf stalks rise in a loose cluster from a bulb."
    ]
  );
  pair(
    "Vines & herbs",
    "Ambrosia",
    "Artemisia",
    "deeply_divided_leaf",
    "silvery_underside",
    "Photograph the underside of a leaf as well as the upper surface.",
    [
      "Leaves",
      "Deep, often repeated cuts give a lacy outline.",
      "Lobed blades with a distinctly silvery underside."
    ],
    [
      "Lower stem",
      "Lower leaves often paired, upper ones alternate.",
      "Leaves alternate up the stem."
    ],
    [
      "Flower clusters",
      "Small nodding heads line upright spikes.",
      "Tiny heads form branching sprays."
    ]
  );
  contrast(
    "Cacti",
    "Opuntia",
    "Cylindropuntia",
    "cactus_pads",
    "cactus_stems",
    "Use a side view from a distance. A flat pad seen edge-on can look narrow.",
    ["Stem joints", "Broad flat pads, often blue-gray.", "Cylindrical segments with raised knobs."],
    ["Outline", "Low clumps of spreading pads.", "Branches rise from a woody trunk."],
    [
      "Surface",
      "Tiny bristles in dots, usually no long spines.",
      "Conspicuous clusters of long spines."
    ]
  );

  pair(
    "Flower heads",
    "Erigeron",
    "Symphyotrichum",
    "compare_fleabane",
    "compare_aster",
    "Both can have a yellow center and many rays. Zoom in on one flower head.",
    [
      "Rays",
      "A very fine fringe of white to pale pink threads.",
      "Broader rays, usually violet or purple."
    ],
    ["Head width", "Often about ½ to ¾ inch across.", "Often around 1½ inches across."],
    ["Typical bloom", "Spring into early summer.", "Late summer into fall."]
  );
  pair(
    "Flower heads",
    "Rudbeckia",
    "Helianthus",
    "compare_susan",
    "compare_sunflower",
    "Both can have yellow rays and dark centers. Compare a side view with a face-on view.",
    ["Center", "A rounded dark dome rises above the rays.", "A broad disk, often relatively flat."],
    ["Leaves", "Often narrow above, with stiff hairs.", "Large, broad blades with coarse teeth."],
    [
      "Lower leaves",
      "Alternate along the stem.",
      "Usually paired low on the stem, alternate above."
    ]
  );
  pair(
    "Flower heads",
    "Rudbeckia",
    "Echinacea",
    "compare_susan",
    "compare_coneflower",
    "Garden varieties vary in color. Look at the center in profile, too.",
    ["Center", "A dark brown, rounded button.", "A tall orange-brown cone with stiff points."],
    ["Rays", "Usually yellow to golden orange.", "Usually pink-purple, often drooping."],
    [
      "Upper leaves",
      "Often narrow and nearly stalkless.",
      "Usually broader, with several strong veins."
    ]
  );

  pair(
    "Flower visitors",
    "Apis",
    "Bombus",
    "hairy_body",
    "compare_bumble",
    "Both can carry pollen on the hind legs. Compare the hair on the rear half of the body.",
    [
      "Abdomen",
      "Bands show through relatively short hairs.",
      "Dense fur, usually black behind one yellow band."
    ],
    ["Build", "Longer outline that tapers toward the tip.", "Stocky, with a rounded rear."],
    [
      "Behind the head",
      "Short golden-brown hair.",
      "A thick yellow coat, often with a dark central spot."
    ]
  );
  contrast(
    "Flower visitors",
    "Apis",
    "Polistes",
    "hairy_body",
    "wasp_waist",
    "Watch a flower visitor from the side. Look at the waist and the legs as it lifts off.",
    ["Waist", "Mostly hidden by a thick, hairy body.", "A long, narrow connection is easy to see."],
    [
      "Surface",
      "Fuzzy chest and muted amber or brown bands.",
      "Smooth, bold yellow and black markings."
    ],
    [
      "Legs",
      "Workers may carry a lump of pollen on each hind leg.",
      "Long legs often trail below in flight."
    ]
  );

  pair(
    "Birds",
    "Haemorhous",
    "Passer",
    "compare_finch",
    "compare_sparrow",
    "For two brown birds, start with the face. Then check the sides of the breast.",
    ["Female face", "Fairly plain brown around the eye.", "Broad pale stripe behind the eye."],
    ["Underparts", "Brown streaks run down the sides.", "Mostly plain gray-buff underneath."],
    [
      "Adult male",
      "Often rosy around the face and upper chest.",
      "Gray crown, white cheeks and a black bib."
    ]
  );
  pair(
    "Birds",
    "Passer",
    "Zonotrichia",
    "compare_sparrow",
    "compare_crown",
    "A pale eyebrow can be misleading. Look across the top of the head, too.",
    [
      "Head",
      "Female has a pale eyebrow and a plain brown crown.",
      "Bold stripes across the crown, brown and tan in young birds."
    ],
    ["Bill", "Deep, stout triangle.", "Smaller and often pale pink or yellow."],
    ["Posture", "Compact, with a broad chest.", "Often stands tall with a relatively long tail."]
  );
  pair(
    "Birds",
    "Haemorhous",
    "Cardinalis",
    "compare_male_finch",
    "compare_cardinal",
    "For a red bird at a feeder, look at head shape before judging the amount of red.",
    [
      "Profile",
      "Rounded crown and a short, curved bill.",
      "Pointed crest and a deep triangular bill."
    ],
    [
      "Adult male",
      "Red concentrated on face, chest and rump.",
      "Red over most of the body, black around the bill."
    ],
    [
      "Female",
      "Brown streaks on the chest and flanks.",
      "Warm brown with red in wings, crest and tail."
    ]
  );

  contrast(
    "Fungi",
    "Trametes",
    "Pleurotus",
    "pores_instead_of_gills",
    "gills_present",
    "Both can grow in tiers on wood. Aim the camera up at the underside of a shelf.",
    [
      "Underside",
      "Tiny pores across a pale surface.",
      "Pale gills radiate from the attachment point."
    ],
    ["Top", "Narrow stripes follow the fan-shaped edge.", "Usually a more even gray or brown."],
    [
      "Profile",
      "Thin, often tightly overlapping fans.",
      "Fleshier caps, sometimes with a short side stem."
    ]
  );
  pair(
    "Fungi",
    "Trametes",
    "Ganoderma",
    "compare_tail",
    "compare_varnish",
    "Both have pores underneath. Look at the upper surface in light from the side.",
    [
      "Surface",
      "Velvety bands in contrasting colors.",
      "A shiny red-brown surface that looks lacquered."
    ],
    ["Edge", "Thin, with a narrow pale rim.", "Thick and often white along a growing margin."],
    ["Wood", "Common on dead hardwood.", "Usually on conifers, especially hemlock."]
  );

  contrast(
    "Trees & shrubs",
    "Quercus",
    "Acer",
    "alternate_leaves",
    "opposite_leaves",
    "Find two intact nodes before judging a lobed leaf.",
    ["Twig", "One leaf at a time.", "Paired leaves face each other."],
    ["Veins", "Side veins branch off a midrib.", "Several major veins start together."],
    ["Fruit", "An acorn in a scaly cup.", "A pair of winged fruits."]
  );
  pair(
    "Trees & shrubs",
    "Liquidambar",
    "Acer",
    "alternate_leaves",
    "opposite_leaves",
    "Both trees can turn brilliant red in fall. Check the twig.",
    ["Nodes", "One stalk per node.", "Two stalks per node."],
    ["Leaf outline", "Usually five narrow star points.", "Often three broad main lobes."],
    ["Seed structure", "A spiky brown ball.", "Pairs of thin wings."]
  );
  pair(
    "Trees & shrubs",
    "Liriodendron",
    "Platanus",
    "notched_leaf_tip",
    "compare_sycamore",
    "Look at the very top of the leaf first.",
    ["Tip", "A broad notch between two corners.", "A pointed central lobe."],
    ["Bark", "Mature trunks have long furrows.", "Upper branches peel in pale patches."],
    ["Fruit", "A cone of overlapping winged seeds.", "A dangling fuzzy ball."]
  );
  contrast(
    "Trees & shrubs",
    "Quercus",
    "Fagus",
    "lobed_leaf",
    "serrated_toothed_margin",
    "These relatives both produce nuts. Check the leaf edge.",
    ["Edge", "Rounded lobes.", "Small teeth at the ends of veins."],
    ["Bark", "Pale gray with loose scales on older trunks.", "Smooth gray even on large trunks."],
    ["Fruit", "A nut with a shallow cap.", "Triangular nuts in a prickly husk."]
  );
  pair(
    "Trees & shrubs",
    "Ailanthus",
    "Rhus",
    "tree_heaven_wings",
    "compare_sumac",
    "Photograph fruit on a female tree and check several leaflets.",
    ["Fruit", "Twisted wings in loose clusters.", "Dense upright cones of fuzzy red fruit."],
    ["Leaflet", "Mostly smooth with teeth near the base.", "Teeth run along most of the edge."],
    ["Twig", "Stout and relatively smooth.", "Covered in short velvety hairs."]
  );
  pair(
    "Trees & shrubs",
    "Juglans",
    "Carya",
    "compare_walnut",
    "compare_five",
    "Count leaflets on one complete leaf.",
    ["Leaflet count", "Often fifteen or more.", "Usually five with three large ones at the tip."],
    ["Bark", "Deep furrows form a diamond pattern.", "Long loose strips peel away."],
    ["Husk", "A continuous green outer layer.", "Thick sections split apart along seams."]
  );
  pair(
    "Trees & shrubs",
    "Ulmus",
    "Celtis",
    "double_toothed_margin",
    "compare_cork",
    "Both often have uneven leaf bases. Check teeth and bark together.",
    ["Best clue", "Large teeth edged with smaller teeth.", "Corky warts and ridges on gray bark."],
    ["Fruit", "Flat papery wings around a seed.", "Small round fruit on a slender stalk."],
    [
      "Veins",
      "Many parallel side veins reach the margin.",
      "Three prominent veins rise near the base."
    ]
  );
  pair(
    "Trees & shrubs",
    "Cornus",
    "Pyrus",
    "showy_bracts_versus_true_petals",
    "white_five",
    "Look into the center of one white spring display.",
    [
      "White parts",
      "Four broad bracts around tiny flowers.",
      "Five petals form part of one flower."
    ],
    ["Leaf arrangement", "Opposite pairs.", "Alternate leaves."],
    ["Fruit", "Glossy red fruits clustered together.", "Little brownish pears on long stalks."]
  );
  pair(
    "Trees & shrubs",
    "Sambucus",
    "Phytolacca",
    "pinnately_compound_leaf",
    "simple_leaf",
    "Dark berries can hang on very different plants. Use photos only.",
    ["Leaf", "Several leaflets share one stalk.", "One broad blade per stalk."],
    ["Fruit cluster", "Broad and branched.", "A narrow string along one axis."],
    ["Growth", "Woody shrub with paired leaves.", "Thick herbaceous shoots with alternate leaves."]
  );
  contrast(
    "Trees & shrubs",
    "Cercis",
    "Aesculus",
    "heart_shaped_leaf",
    "palmately_compound_leaf",
    "Spring flowers can appear before the canopy fills out.",
    ["Leaf", "One heart-shaped blade.", "Usually five leaflets spread like fingers."],
    ["Flowers", "Small pink pea flowers on older wood.", "Red tubes in upright clusters."],
    ["Fruit", "Thin flat pods.", "Round capsules with large shiny seeds."]
  );
  pair(
    "Trees & shrubs",
    "Picea",
    "Pinus",
    "single_needles",
    "needle_bundle_number",
    "Check how the needles attach before looking up at the crown.",
    ["Needle base", "Each sits on its own woody peg.", "Five needles share a base."],
    [
      "Texture",
      "Short stiff needles radiate around the twig.",
      "Long soft needles form loose tufts."
    ],
    ["Shoot", "Pegs leave a rough bare twig.", "Needle bundles cluster near shoot tips."]
  );
  pair(
    "Trees & shrubs",
    "Tsuga",
    "Pseudotsuga",
    "cone",
    "forked_bracts",
    "Compare intact cones beneath evergreen branches.",
    [
      "Cone",
      "Small rounded scales with no projecting tails.",
      "Three-pronged bracts project between scales."
    ],
    ["Size", "Cones about as long as a thumbnail.", "Cones often several inches long."],
    ["Bud", "Small rounded brown buds.", "Long sharply pointed buds."]
  );
  pair(
    "Vines & herbs",
    "Toxicodendron",
    "Parthenocissus",
    "compare_poison_ivy",
    "palmately_compound_leaf",
    "Use zoom and avoid contact. Young Virginia creeper leaves can also have three leaflets. Check how the vine climbs.",
    [
      "Leaflets",
      "Three with a longer stalk on the middle one.",
      "Usually five meeting at one point."
    ],
    ["Climbing", "Hairlike roots line the stem.", "Tendrils end in sticky disks."],
    ["Fruit", "Pale waxy clusters.", "Dark blue berries on red stalks."]
  );
  pair(
    "Vines & herbs",
    "Hedera",
    "Vitis",
    "compare_ivy",
    "serrated_toothed_margin",
    "Inspect the climbing attachment and a juvenile leaf.",
    ["Blade edge", "Smooth edges around angular lobes.", "Coarse sharp teeth around the blade."],
    ["Attachment", "Rows of short clinging rootlets.", "Tendrils curling around supports."],
    ["Winter", "Leaves usually persist.", "Bare woody vines."]
  );
  pair(
    "Vines & herbs",
    "Fragaria",
    "Potentilla",
    "white_five",
    "yellow_five",
    "Both send out runners. Flower color settles many spring puzzles.",
    ["Flower", "Five white petals.", "Five yellow petals."],
    ["Fruit posture", "Usually hangs down.", "Usually faces up."],
    ["Fruit surface", "Tiny dots set in pits.", "Raised dots stand above the surface."]
  );
  pair(
    "Vines & herbs",
    "Phlox",
    "Hesperis",
    "blue_five",
    "purple_four",
    "Count the tips on an undamaged flower and check a node.",
    ["Bloom", "Five lobes meet in a long tube.", "Four petals form a cross."],
    ["Leaves", "Opposite pairs.", "Alternate along the stem."],
    ["Fruit", "A short capsule.", "Long narrow pods."]
  );
  contrast(
    "Vines & herbs",
    "Aquilegia",
    "Delphinium",
    "compare_columbine",
    "compare_larkspur",
    "Check a side view of a spring woodland flower.",
    ["Fast clue", "Several long red spurs.", "Deeply cut handlike leaves below blue flowers."],
    ["Spur count", "Five on one bloom.", "One on one bloom."],
    ["Posture", "Flowers hang face down.", "Blooms face outward along a stalk."]
  );
  pair(
    "Vines & herbs",
    "Monarda",
    "Lobelia",
    "opposite_leaves",
    "alternate_leaves",
    "Both have tubes visited by hummingbirds. Compare stems and flower clusters.",
    ["Leaves", "Pairs across the stem.", "Single leaves at successive heights."],
    ["Flower cluster", "A shaggy rounded head.", "A tall spike of separate blooms."],
    ["Color", "Usually lavender to pink.", "Usually vivid scarlet."]
  );
  pair(
    "Vines & herbs",
    "Geranium",
    "Erodium",
    "compare_geranium",
    "pinnately_compound_leaf",
    "Both make beaked fruits. Look at the overall leaf first.",
    ["Leaf", "One blade with several spreading lobes.", "Many small divisions along an axis."],
    ["Habit", "Upright woodland clumps.", "Low spreading rosettes on open ground."],
    [
      "Flowers",
      "Broad pink-purple petals on fairly large blooms.",
      "Small pink blooms above finely cut foliage."
    ]
  );
  pair(
    "Vines & herbs",
    "Claytonia",
    "Erythronium",
    "compare_spring_beauty",
    "compare_trout_lily",
    "These brief spring flowers often share a woodland floor.",
    ["First clue", "Five pale petals striped with pink.", "Mottled leaves with lengthwise veins."],
    ["Flower", "Opens upward in a small loose cluster.", "A single nodding yellow bloom."],
    ["Leaf", "Two slender green blades.", "One or two wide spotted blades."]
  );
  pair(
    "Vines & herbs",
    "Polystichum",
    "Dryopteris",
    "fern_frond",
    "edge_sori",
    "Look for mature fertile fronds to see where the spores develop.",
    [
      "First clue",
      "Single row of ear-shaped leaflets on each side.",
      "Round spore clusters near the edges of smaller divisions."
    ],
    ["Fertile section", "Often narrowed near the frond tip.", "Fertile leaflets remain broad."],
    ["Division", "Major leaflets usually stay whole.", "Major leaflets divide again."]
  );
  contrast(
    "Vines & herbs",
    "Ipomoea",
    "Clematis",
    "heart_shaped_leaf",
    "compound_leaf",
    "Compare how these vines hold onto a fence.",
    ["Leaf", "A single heart-shaped blade.", "Several leaflets on one stalk."],
    ["Flowers", "Large white funnels with wine-colored centers.", "Small white stars in masses."],
    ["Support", "The stem itself coils around supports.", "Leaf stalks wrap around supports."]
  );
  pair(
    "Flower heads",
    "Achillea",
    "Daucus",
    "compare_yarrow",
    "umbel_flower_cluster",
    "Both have finely cut leaves. Look underneath the white flower cluster.",
    [
      "Fast clue",
      "A featherlike leaf with many tiny cuts.",
      "Spokes radiate from a central point."
    ],
    [
      "Flower units",
      "Tiny daisies with a central disk.",
      "Small five-petaled flowers in miniature umbrellas."
    ],
    ["After bloom", "Clusters stay broad and level.", "The flower head often curls into a nest."]
  );
  pair(
    "Flower heads",
    "Cirsium",
    "Centaurea",
    "spiny_margin",
    "deeply_divided_leaf",
    "Compare the leaves below a pink-purple flower head.",
    ["Leaves", "Lobes end in stiff spines.", "Deep divisions lack stout prickles."],
    [
      "Flower base",
      "Long sharp tips spread from green bracts.",
      "Dark fringes make a spotted pattern."
    ],
    ["Stem", "Spiny green wings.", "Slender branches without spiny wings."]
  );
  pair(
    "Flower heads",
    "Eupatorium",
    "Ageratina",
    "compare_boneset",
    "compare_triangle",
    "Both have paired toothed leaves. Compare the width and stalk length.",
    [
      "First clue",
      "Long tapered leaves with coarse teeth.",
      "Broad opposing triangles with distinct stalks."
    ],
    [
      "Base",
      "Usually narrows or rounds toward the stalk.",
      "Often flat or shallowly heart-shaped."
    ],
    ["Setting", "Sunny moist openings and roadsides.", "Often in woodland shade."]
  );
  pair(
    "Birds",
    "Cathartes",
    "Coragyps",
    "vulture_edge",
    "vulture_tip",
    "Watch a glide from below and compare where the wings look pale.",
    ["Underwing", "Silver along the entire trailing edge.", "Silver mostly at the outer tips."],
    ["Tail", "Long and rounded.", "Short and squared off."],
    ["Glide", "Wings often rock in a shallow V.", "Flatter wings with quick bursts of flapping."]
  );
  pair(
    "Birds",
    "Strix",
    "Bubo",
    "owl_round",
    "owl_tufts",
    "Use binoculars and check eye color if the tufts lie flat.",
    ["Outline", "Smooth rounded crown.", "Two raised feather tufts."],
    ["Eyes", "Very dark brown.", "Bright yellow."],
    [
      "Chest",
      "Horizontal bars above long vertical streaks.",
      "Fine horizontal bars across the lower breast."
    ]
  );
  pair(
    "Birds",
    "Anhinga",
    "Nannopterum",
    "spear_bill",
    "compare_hook_tip",
    "Both perch with wings spread. Focus on the bill tip.",
    ["Bill", "Straight and sharply pointed.", "Ends in a small downward hook."],
    ["Tail", "Long and fanlike.", "Relatively short and stiff."],
    ["Wings", "Silvery streaks on the upper surface.", "Adults have mostly dark wings."]
  );
  pair(
    "Birds",
    "Poecile",
    "Sitta",
    "compare_chick",
    "compare_nuthatch",
    "Check where the white cheek ends on a black-capped bird.",
    ["Throat", "Black bib separates cheek from chest.", "White cheek runs down into the throat."],
    ["Bill", "Very short and stubby.", "Long straight point."],
    ["Movement", "Often hangs from fine twigs.", "Often walks headfirst down a trunk."]
  );
  pair(
    "Birds",
    "Sturnus",
    "Quiscalus",
    "compare_starling",
    "compare_longtail",
    "Dark glossy birds can share a lawn. Start with proportions.",
    ["Tail", "Short and almost hidden by folded wings.", "Long and often folded into a keel."],
    ["Adult eye", "Dark against the face.", "Pale yellow against the face."],
    ["Bill", "Slender and yellow in breeding plumage.", "Longer and dark throughout the year."]
  );
  pair(
    "Birds",
    "Columba",
    "Zenaida",
    "compare_square",
    "compare_wedge",
    "Watch the outline of the tail as the bird lands.",
    ["Tail", "Broad with a nearly square end.", "Long with a pointed middle."],
    [
      "Pattern",
      "Common gray form has two black wing bars.",
      "Separate round black dots on tan wings."
    ],
    ["Build", "Stocky body with a thick neck.", "Slim neck and a small round head."]
  );
  pair(
    "Birds",
    "Dryobates",
    "Melanerpes",
    "compare_back",
    "compare_bars",
    "Look at the middle of the back on a climbing woodpecker.",
    [
      "Back",
      "A large white stripe runs down the center.",
      "Black and white bars run across the back."
    ],
    ["Adult head", "Bold stripes of black and white.", "Pale face with a broad red nape."],
    ["Bill", "Shorter than half the head length.", "Long sturdy chisel."]
  );
  contrast(
    "Birds",
    "Colaptes",
    "Turdus",
    "compare_spotted",
    "bird_breast_color",
    "Both forage on lawns. Look at an adult facing you.",
    ["Breast", "Black spots below a black crescent.", "Broad rusty orange field."],
    [
      "When startled",
      "A white rump flashes in flight.",
      "White appears at the corners of the tail."
    ],
    ["Feeding", "Probes repeatedly for ants.", "Runs a few steps and pauses upright."]
  );
  pair(
    "Birds",
    "Melospiza",
    "Junco",
    "streaked_breast",
    "compare_junco",
    "Watch a ground-feeding adult turn toward you.",
    [
      "Chest",
      "Bold streaks often meet at a dark spot.",
      "Usually plain above a pale belly. Hood color varies by region."
    ],
    ["Tail", "Rounded and usually plain brown.", "White outer feathers flash in flight."],
    ["Bill", "Usually dark above and paler below.", "Small and usually pink all over."]
  );
  contrast(
    "Birds",
    "Baeolophus",
    "Spinus",
    "compare_titmouse",
    "compare_goldfinch",
    "Start with the crest and bill. Goldfinches can look brown in winter.",
    ["Head", "Raised pointed crest.", "Smooth crown above a deep seed bill."],
    ["Flanks", "Warm peach below gray wings.", "Yellow on a breeding male."],
    ["Wings", "Mostly plain gray.", "Dark with pale bars."]
  );
  contrast(
    "Birds",
    "Anas",
    "Aix",
    "bird_bill_shape",
    "wood_duck_crest",
    "Compare adult males in breeding plumage on a pond.",
    ["First clue", "Broad yellow bill.", "Swept-back green crest with white lines."],
    ["Male breast in breeding plumage", "Solid chestnut.", "Chestnut sprinkled with white dots."],
    ["Breeding male tail", "Curled black feathers above the tail.", "Straight dark squared tail."]
  );
  pair(
    "Flower visitors",
    "Bombus",
    "Xylocopa",
    "compare_bumble",
    "bee_shine",
    "Watch from above when a large bee lands.",
    [
      "Abdomen",
      "Furry with a yellow band nearest the wings.",
      "Mostly shiny black with a bare central patch."
    ],
    [
      "Female hind leg",
      "Smooth pollen basket bordered by hairs.",
      "Pollen carried in a brush of hairs."
    ],
    ["Nest", "Often in a cavity underground.", "Holes bored in wood."]
  );
  pair(
    "Flower visitors",
    "Apis",
    "Eristalis",
    "pollen_baskets",
    "fly_halteres",
    "A drone fly imitates a honeybee. Use a close photograph.",
    [
      "Behind the wings",
      "Worker has flattened pollen baskets on the hind legs.",
      "Small balancing knobs replace the hindwings."
    ],
    ["Antennae", "Long and bent at an elbow.", "Short with a fine bristle."],
    ["Eyes", "Separated widely on workers.", "Very large and nearly touching in males."]
  );
  pair(
    "Flower visitors",
    "Archilochus",
    "Hemaris",
    "bird_bill_length",
    "clear_wings",
    "Both hover beside flowers. A paused photo helps.",
    [
      "Feeding visitor",
      "A narrow rigid bill extends from a feathered head.",
      "Clear patches show between the wing veins."
    ],
    ["Head", "Smooth crown without antennae.", "Two obvious antennae above the eyes."],
    ["Tail", "A fan of individual feathers.", "A short brush of hairs."]
  );
  pair(
    "Insects",
    "Danaus",
    "Limenitis",
    "compare_monarch",
    "viceroy_line",
    "Inspect the hindwing just inside its border.",
    [
      "Black lines",
      "Veins reach the border without a crossline.",
      "A curved line crosses the hindwing veins."
    ],
    ["Size", "Usually the larger butterfly.", "Usually smaller and more compact."],
    ["Flight", "Long glides between slow beats.", "Often alternates quick flaps with short glides."]
  );
  contrast(
    "Insects",
    "Papilio",
    "Junonia",
    "wing_spots_bands",
    "wing_eyes",
    "Look at both hindwings of a basking adult.",
    ["Pattern", "Black tiger stripes on the yellow form.", "Large ringed eyespots on brown wings."],
    [
      "Outline",
      "A narrow tail projects on each hindwing.",
      "Rounded wings without trailing tails."
    ],
    ["Forewing", "Bold dark bars from the leading edge.", "Two orange bars and a pale band."]
  );
  pair(
    "Insects",
    "Harmonia",
    "Coccinella",
    "compare_lady",
    "seven_spots",
    "Count spots and then check the shield just behind the head.",
    [
      "Wing covers",
      "Spot count varies from none to many.",
      "Seven spots including one shared at the seam."
    ],
    ["Shield", "Often a dark M on a broad pale patch.", "Mostly black with pale front corners."],
    ["Color", "Ranges from yellow to red or black.", "Usually red with black spots."]
  );
  contrast(
    "Insects",
    "Libellula",
    "Argia",
    "compare_skimmer",
    "folded_wings",
    "Find a perched individual and wait for its wings to settle.",
    [
      "Resting wings",
      "Four wings usually held out to the sides.",
      "Narrow wings often held together above the abdomen."
    ],
    ["Wing base", "Broad with large dark patches.", "Clear and narrow at the base."],
    ["Eyes", "Meet on top of the head.", "Widely spaced on the sides."]
  );
  contrast(
    "Insects",
    "Stagmomantis",
    "Melanoplus",
    "grasping_legs",
    "jumping_hind_legs",
    "Compare which pair of legs does most of the work.",
    [
      "Specialized legs",
      "Spiny front legs fold like pocketknives.",
      "Huge rear thighs power a jump."
    ],
    [
      "Head",
      "Wide triangular face on a long necklike segment.",
      "Deep face close to the shoulders."
    ],
    ["Behavior", "Waits to seize moving prey.", "Often jumps away from vegetation."]
  );
  contrast(
    "Spiders",
    "Phidippus",
    "Argiope",
    "spider_eyes",
    "zigzag_silk",
    "Compare a moving hunter with a spider waiting in silk.",
    ["Fast clue", "Two large forward-facing eyes.", "Dense zigzag of silk near the hub."],
    ["Body", "Compact with short sturdy legs.", "Long abdomen and long banded legs."],
    ["Hunting", "Stalks and jumps onto prey.", "Waits head down in an orb web."]
  );
  pair(
    "Spiders",
    "Argiope",
    "Neoscona",
    "zigzag_silk",
    "spider_round",
    "Check both the web center and the shape of its occupant.",
    [
      "Fast clue",
      "A thick white zigzag often crosses the hub.",
      "Rounded brown abdomen rises above the legs."
    ],
    ["Pattern", "Bold yellow patches on black.", "Often a dark leaf-shaped mark on brown."],
    ["Timing", "Frequently visible at the center by day.", "Often comes to the center after dusk."]
  );
  pair(
    "Reptiles & amphibians",
    "Thamnophis",
    "Nerodia",
    "snake_stripe",
    "snake_bands",
    "Use a distant photo. Pattern alone cannot establish that a snake is safe.",
    [
      "Body pattern",
      "Long pale stripes often run along the body.",
      "Dark bands cross the neck and front of the body."
    ],
    ["Build", "Often slender with a long tapering tail.", "Often thick through the middle."],
    ["Side view", "Dark checks may flank a pale stripe.", "Bands often break into offset blotches."]
  );
  pair(
    "Reptiles & amphibians",
    "Trachemys",
    "Chrysemys",
    "slider_patch",
    "turtle_rim",
    "Compare a red-eared slider with a painted turtle basking nearby.",
    ["Red markings", "A broad red patch behind the eye.", "Red accents around the shell rim."],
    [
      "Head",
      "Usually a red stripe behind the eye in the red-eared form.",
      "A yellow spot behind the eye."
    ],
    [
      "Shell",
      "Often shows fine concentric lines on raised plates.",
      "Usually smoother and darker above."
    ]
  );
  contrast(
    "Reptiles & amphibians",
    "Dryophytes",
    "Anaxyrus",
    "toe_pads",
    "toad_glands",
    "Check a side view that includes the toes and head.",
    ["First clue", "Broad disks at the ends of the toes.", "Large raised glands behind the eyes."],
    [
      "Skin",
      "Usually smooth green with a pale side stripe.",
      "Warty and often brown with dark spots."
    ],
    [
      "Position",
      "Often clings to stems above the ground.",
      "Often sits low among leaves on the ground."
    ]
  );
  contrast(
    "Reptiles & amphibians",
    "Taricha",
    "Plethodon",
    "grainy_skin",
    "smooth_skin",
    "Compare two regional examples from photos without handling either animal.",
    [
      "Skin",
      "Bumpy on land. Breeding males grow smoother in water.",
      "Smooth surface with fine side grooves."
    ],
    ["Color", "Orange belly and pale skin below the eyes.", "Often a red stripe on a dark back."],
    ["Range", "California woodlands and streams.", "Eastern North American forests."]
  );
  pair(
    "Mammals",
    "Vulpes",
    "Urocyon",
    "fox_white",
    "fox_black",
    "Both may show red fur. Watch the tail as the fox moves away.",
    ["Tail tip", "Usually a white brush.", "A black tip with a dark ridge above."],
    ["Lower legs", "Often black like dark stockings.", "Usually reddish or tan."],
    ["Back", "Often rusty orange.", "Usually grizzled gray."]
  );
  contrast(
    "Mammals",
    "Tamias",
    "Sciurus",
    "chip_stripes",
    "mammal_tail",
    "Compare the back as well as the tail on a ground-feeding squirrel.",
    [
      "First clue",
      "Several dark stripes down the back.",
      "A broad plume of a tail without back stripes."
    ],
    ["Face", "Light stripes border the eye.", "Usually a pale ring around the eye."],
    ["Proportions", "Small body with a narrower tail.", "Larger body with a tail nearly as long."]
  );
  contrast(
    "Mammals",
    "Sylvilagus",
    "Marmota",
    "key_tuft",
    "compare_groundhog",
    "Both graze at the edge of a lawn. Check the outline from behind.",
    ["Tail", "Short puff with a white underside.", "Longer dark furry tail carried low."],
    ["Ears", "Long and upright with rounded tips.", "Small and barely above the head."],
    ["Movement", "Bounds on long hind feet.", "Walks with a rolling gait."]
  );
  pair(
    "Fungi",
    "Trametes",
    "Stereum",
    "pores_instead_of_gills",
    "smooth_shelf",
    "Similar bands on top can hide a very different surface below.",
    [
      "Underside",
      "Tiny openings cover a whitish surface.",
      "Smooth or wrinkled without tiny pores."
    ],
    [
      "Texture above",
      "Velvety bands alternate with smoother ones.",
      "Thin leathery fans often curl at the edge."
    ],
    ["Color below", "Usually white to pale cream when fresh.", "Often warm ocher to orange."]
  );
  contrast(
    "Fungi",
    "Laetiporus",
    "Pleurotus",
    "pores_instead_of_gills",
    "gills_present",
    "Look under overlapping shelves on a log without disturbing them.",
    ["Underside", "A yellow surface full of tiny holes.", "Radiating blade-like gills."],
    ["Fresh color", "Bright orange with yellow margins.", "Pale gray to brown with white below."],
    [
      "Outline",
      "Thick tiers with broad wavy edges.",
      "Individual oyster-shaped caps with offset attachment."
    ]
  );
  pair(
    "Fungi",
    "Cantharellus",
    "Mycena",
    "blunt_ridges",
    "gills_present",
    "Small orange mushrooms can grow close together. Check the substrate.",
    ["Under cap", "Blunt forked folds continue down the stalk.", "Thin gills with orange edges."],
    ["Cap", "Often depressed at the center.", "Rounded to bell-shaped."],
    ["Substrate", "Grows from soil.", "Clusters on decaying hardwood."]
  );
  contrast(
    "Fungi",
    "Lycoperdon",
    "Morchella",
    "puffball",
    "key_morel",
    "Compare the surface of an intact fruiting body.",
    ["Surface", "Small cones stand out from a pale ball.", "Deep pits lie between raised ridges."],
    ["Outline", "Rounded top narrowing toward the base.", "Taller cap on a visible pale stalk."],
    ["At maturity", "A small pore opens at the top.", "The pitted surface remains exposed."]
  );

  // These comparisons complete the 250-account guide. Keep the original
  // pairs first within each group and preserve the order of scored clues.
  contrast(
    "Birds",
    "Sialia",
    "Turdus",
    "bluebird",
    "robin",
    "Both hunt on lawns. Follow the orange color down to the belly and check the back.",
    ["Adult breast", "Rust ends above a white belly.", "Orange extends well down the belly."],
    [
      "Adult back",
      "Blue on males, often gray with blue wings on females.",
      "Mostly gray-brown above a warm orange breast."
    ],
    [
      "Hunting",
      "Often drops from a low perch to catch prey.",
      "Often runs across the ground and pauses upright."
    ]
  );
  contrast(
    "Birds",
    "Cyanocitta",
    "Mimus",
    "jay",
    "mocker",
    "A flash of white can come from either bird. Wait for a side view of the folded wing.",
    ["Upper wing", "Black bars across blue feathers.", "Two white bars on a gray wing."],
    [
      "Head",
      "Black necklace and a crest that can lie flat.",
      "Gray crown with no crest or black necklace."
    ],
    [
      "In flight",
      "Blue above with a white band at the tail tip.",
      "Large white wing patches and white outer tail feathers."
    ]
  );
  pair(
    "Birds",
    "Buteo",
    "Haliaeetus",
    "redtail",
    "eagle",
    "Compare mature birds from above or behind. Young birds of both species can have brown tails.",
    [
      "Adult tail",
      "Often rusty red above, with a fine dark band near the tip.",
      "Broad white tail on a dark brown body."
    ],
    [
      "Head of a mature bird",
      "Usually brown with a relatively small hooked bill.",
      "White head and a very large yellow bill."
    ],
    [
      "Soaring outline",
      "Broad wings with rounded ends and a head that projects only a little.",
      "Long, broad wings held nearly flat, with a prominent head and bill."
    ]
  );
  pair(
    "Birds",
    "Ardea",
    "Egretta",
    "heron",
    "egret",
    "Compare a typical gray-blue adult with a white egret. Watch a bird lift one foot in shallow water.",
    [
      "Adult bill",
      "Heavy, pointed and mostly yellow to orange.",
      "Slender, pointed and usually black."
    ],
    ["Legs and feet", "Very long legs with dark feet.", "Black legs with contrasting yellow feet."],
    [
      "Adult plumage",
      "Usually blue-gray with a dark stripe over the eye. A white form also occurs.",
      "White throughout, sometimes with wispy plumes on the head and back."
    ]
  );
  contrast(
    "Birds",
    "Setophaga",
    "Sayornis",
    "warbler",
    "phoebe",
    "Check the area just above the tail on a small bird that flies out after insects.",
    ["Rump", "A bright yellow patch above the tail.", "Plain gray-brown above the tail."],
    [
      "Folded wing",
      "Usually two pale bars across the wing.",
      "Usually lacks strong wing bars as an adult."
    ],
    [
      "Other clues",
      "Yellow patches often show at the sides of the chest.",
      "Often dips its tail repeatedly while perched."
    ]
  );
  contrast(
    "Birds",
    "Branta",
    "Meleagris",
    "goose",
    "turkey",
    "Two large birds can share a grassy field. Start with the skin and feathers on the head.",
    [
      "Head",
      "Black feathers with a broad white chin strap.",
      "Small head with exposed skin that can change color."
    ],
    [
      "Body",
      "Long black neck meets a paler breast.",
      "Heavy body with overlapping bronze-toned feathers."
    ],
    [
      "Display or movement",
      "Often swims in a line with other birds.",
      "A displaying male spreads his broad tail into a fan."
    ]
  );
  contrast(
    "Birds",
    "Larus",
    "Calidris",
    "gull",
    "sandpiper",
    "Watch a pale bird at the waterline. Compare an adult gull with a shorebird in winter plumage.",
    ["Bill", "Yellow with a dark ring near the tip.", "Straight, slender and black."],
    ["Legs", "Usually yellowish on adults.", "Short and black, even in winter."],
    [
      "Wing and behavior",
      "Gray wings with dark tips. Often glides above the shore.",
      "A white wing stripe flashes as small birds lift off by the surf."
    ]
  );
  pair(
    "Birds",
    "Corvus",
    "Agelaius",
    "crow",
    "shoulder_patch",
    "For a black bird, check the bill and shoulders before relying on color. Compare adults, using a male blackbird.",
    [
      "Shoulder",
      "Black like the rest of the bird.",
      "A displaying male shows a red patch edged with yellow."
    ],
    [
      "Bill profile",
      "Stout black bill with a slightly curved top.",
      "Slender, sharply pointed bill."
    ],
    [
      "Another clue",
      "Broad fan-shaped tail and a familiar caw.",
      "Often sings with wings partly spread on a reed or shrub."
    ]
  );
  contrast(
    "Birds",
    "Pelecanus",
    "Nannopterum",
    "pelican",
    "compare_hook_tip",
    "Both coastal birds can fish together. Compare the profile of the bill before the bird dives.",
    [
      "Profile",
      "A huge pouch hangs beneath a very long bill.",
      "Orange skin at the base of a slim bill with a hooked tip."
    ],
    [
      "Fishing",
      "Often folds its wings and plunges from above.",
      "Usually dives from the surface and swims after fish."
    ],
    [
      "On the water",
      "Heavy body rides high with the bill resting over the chest.",
      "Often rides low with a kink in the long neck."
    ]
  );
  contrast(
    "Fungi",
    "Amanita",
    "Russula",
    "volva_cup_at_base",
    "russula",
    "Use photos of intact specimens. A hidden stalk base leaves an important question unanswered.",
    [
      "Shape",
      "A white sac surrounds the stalk base.",
      "A broad pale cap often dips in the middle."
    ],
    [
      "Cap surface",
      "Red-orange with fine grooves near the edge.",
      "Whitish, often with leaf litter stuck on top."
    ],
    [
      "Below the cap",
      "Yellow to orange gills and often a ring high on the stalk.",
      "Crowded pale gills above a short thick stalk."
    ]
  );
  pair(
    "Fungi",
    "Coprinellus",
    "Mycena",
    "mica",
    "bonnet",
    "Small bells can crowd together on wood. Check young caps and the edges of mature gills.",
    [
      "Fresh cap",
      "Honey-brown with shiny grains that can wash off.",
      "Bright orange, often with a smooth glossy surface."
    ],
    [
      "Gills",
      "Pale at first, then darken toward inky black.",
      "Thin bright orange edges on paler gills."
    ],
    [
      "Substrate",
      "Can appear to grow from soil over buried wood.",
      "Often bright clusters directly on fallen hardwood."
    ]
  );
  contrast(
    "Reptiles & amphibians",
    "Sceloporus",
    "Anolis",
    "keeled_scales",
    "dewlap",
    "Use a zoomed side view. Green anoles can turn brown, so look beyond body color.",
    [
      "Detail",
      "Pointed overlapping scales with raised ridges.",
      "A displaying male can extend a pink throat fan."
    ],
    [
      "Body pattern",
      "Often gray or brown with dark crossbars.",
      "Can shift from green to brown and often looks fairly plain."
    ],
    [
      "Display",
      "Adult males can show blue on the belly or throat.",
      "A narrow snout and broad toe pads help identify a climber."
    ]
  );
  contrast(
    "Reptiles & amphibians",
    "Lithobates",
    "Pseudacris",
    "frog_folds",
    "peeper",
    "Look from above without moving the frog. Follow any lines back from the head.",
    [
      "Back",
      "Two raised folds run partway down the sides of the back.",
      "A dark X often crosses a tan back."
    ],
    [
      "Head",
      "Often green around a conspicuous round ear disk.",
      "A dark stripe usually passes through the eye."
    ],
    [
      "Adult build",
      "A relatively large, sturdy frog often at the water’s edge.",
      "A tiny frog with small round pads at the toe tips."
    ]
  );
  pair(
    "Insects",
    "Anax",
    "Sympetrum",
    "darner",
    "meadowhawk",
    "Compare the side of the thorax just behind the head on two pond dragonflies.",
    [
      "Thorax",
      "A broad area of green with little striping.",
      "Pale diagonal stripes with yellow spots near their lower ends."
    ],
    [
      "Abdomen",
      "Very long and slender, often blue on mature males.",
      "A row of pale marks along the lower sides."
    ],
    [
      "Flight and perch",
      "Often patrols for long stretches without landing.",
      "Often returns to low perches between short flights."
    ]
  );
  pair(
    "Insects",
    "Vanessa",
    "Phyciodes",
    "admiral",
    "crescent",
    "For an orange and black butterfly, check whether orange forms a band or fills many little windows.",
    [
      "Open forewing",
      "Red-orange band across a dark background.",
      "Fine black lines divide a broad orange field."
    ],
    [
      "Hindwing",
      "Open wings show an orange band around the dark hindwing edge.",
      "Look underneath for a pale crescent in a darker outer patch."
    ],
    [
      "Other clues",
      "White spots stand out near the black forewing tip.",
      "Smaller butterfly with a network of fine dark lines on orange."
    ]
  );
  contrast(
    "Insects",
    "Camponotus",
    "Vespula",
    "elbowed_antennae",
    "wasp_wings",
    "Compare workers from a distance. Avoid nests and follow the antennae from their bases.",
    [
      "Worker profile",
      "An obvious elbow bends each antenna.",
      "A narrow waist leads into a yellow and black abdomen."
    ],
    [
      "Worker wings",
      "Workers walk on six legs without wings.",
      "Workers have two pairs of wings folded at rest."
    ],
    [
      "Worker abdomen",
      "Black, often with fine golden hairs.",
      "Bold dark bands across yellow, with few obvious hairs."
    ]
  );
  contrast(
    "Insects",
    "Leptoglossus",
    "Melanoplus",
    "leaf_legs",
    "jumping_hind_legs",
    "Check which part of the back leg is wide. Follow it outward from the body.",
    [
      "Hind leg",
      "A flat leaflike expansion on the lower segment.",
      "A thick muscular upper segment for jumping."
    ],
    [
      "Pattern",
      "A pale zigzag across the folded brown wings.",
      "Bold black chevrons on the upper hind legs."
    ],
    [
      "Head",
      "Long, slender antennae and a piercing beak folded underneath.",
      "Shorter antennae and chewing jaws on a deep head."
    ]
  );
  pair(
    "Insects",
    "Dione",
    "Colias",
    "silver_spots",
    "sulphur",
    "Wait for an orange butterfly to close its wings. The hindwing below is more useful than the flash of orange.",
    [
      "Lower hindwing",
      "Many large, mirrorlike silver patches.",
      "A central silver spot, often with a smaller companion, ringed in pink."
    ],
    [
      "Ground color below",
      "Orange-brown around bright silvery patches.",
      "Usually yellow-green around the central spot."
    ],
    [
      "Upper surface",
      "Bright orange with separate dark spots.",
      "Usually orange-yellow with dark margins. Some females are white."
    ]
  );
  pair(
    "Insects",
    "Enallagma",
    "Ischnura",
    "bluet",
    "forktail",
    "Compare adult males. Look at the shoulders and tail tip together, since other damselflies can share either clue.",
    [
      "Shoulder",
      "Blue with a continuous black stripe.",
      "A short pale stripe and a dot often form an exclamation mark."
    ],
    [
      "Abdomen",
      "Often shows much blue between black marks.",
      "Mostly dark and very slender behind a greenish thorax."
    ],
    [
      "Near the tip",
      "A bright blue patch just before the dark tip.",
      "Dark to the tip without a bright blue patch."
    ]
  );
  pair(
    "Flower visitors",
    "Toxomerus",
    "Vespula",
    "fly_halteres",
    "wasp_waist",
    "Watch from a distance at flowers. A fly can wear wasp colors. Try to see the antennae as well as the wings.",
    [
      "Wings",
      "One working pair with tiny balancing knobs behind it.",
      "Two working pairs and a narrow waist."
    ],
    ["Antennae", "Short with a fine bristle.", "Long and conspicuous above the face."],
    [
      "Abdomen",
      "Flattened with variable yellow dashes and loops along a dark back.",
      "Compact with bold black bands across yellow."
    ]
  );
  pair(
    "Flower visitors",
    "Vespula",
    "Polistes",
    "yellowjacket",
    "paper_wasp",
    "Compare flower visitors from a distance. Check antenna color and leg position in flight.",
    ["Antennae", "Mostly black above a yellow face.", "Prominently orange against a dark head."],
    ["Build", "Compact with a relatively broad abdomen.", "Slender body with a long narrow waist."],
    ["In flight", "Legs usually tucked close to the body.", "Long legs often trail below the body."]
  );
  contrast(
    "Mammals",
    "Odocoileus",
    "Sylvilagus",
    "key_flag",
    "key_tuft",
    "At the edge of a clearing, notice the shape of the white flash as an animal moves away.",
    ["Tail", "A broad white flag when lifted.", "A small rounded puff with a white underside."],
    [
      "Movement",
      "Long, slender legs carry it in high bounds.",
      "Powerful hind feet drive a low, bounding escape."
    ],
    [
      "At rest",
      "The brown upper surface of a lowered tail can blend into the back.",
      "Look for a rusty patch behind long upright ears on a small crouching animal."
    ]
  );
  pair(
    "Mammals",
    "Canis",
    "Vulpes",
    "coyote",
    "fox_white",
    "Watch a distant animal turn away. Compare the tail tip and lower legs before judging size.",
    [
      "Tail tip",
      "A bushy tail often ends in dark hairs.",
      "A full brush usually ends in white, even in dark color forms."
    ],
    [
      "Legs",
      "Long legs, typically tawny or grayish below.",
      "Lower legs often look like black stockings."
    ],
    [
      "Profile",
      "Tall, long-legged animal with a long muzzle, often trotting with tail low.",
      "Smaller, lower profile with a brush nearly as long as the body."
    ]
  );
  contrast(
    "Mammals",
    "Procyon",
    "Urocyon",
    "raccoon",
    "fox_black",
    "Look for the direction of dark markings on the tail of a gray animal at dusk.",
    [
      "Tail pattern",
      "Alternating rings cross the tail.",
      "A dark ridge runs along the top to a black tip."
    ],
    [
      "Face",
      "A dark mask across both eyes and a pale muzzle.",
      "A pointed face with rusty color near the sides of the neck."
    ],
    [
      "Body",
      "Stocky with a rounded back and handlike front feet.",
      "Slender with grizzled gray above warm orange flanks."
    ]
  );
  contrast(
    "Flower heads",
    "Asclepias",
    "Solidago",
    "umbel_flower_cluster",
    "goldenrod",
    "Watch where the little flower stalks meet on a summer pollinator plant.",
    [
      "Cluster",
      "Pinkish flowers radiate from one point into a rounded ball.",
      "Tiny yellow heads crowd curving branches in a plume."
    ],
    [
      "Leaves",
      "Broad blades meet in opposite pairs.",
      "One narrow leaf per node, often with three strong veins."
    ],
    [
      "Fruit",
      "Large bumpy pods split to release seeds with silky tufts.",
      "Many small dry fruits with fine hairs form a fluffy spray."
    ]
  );
  pair(
    "Flower heads",
    "Taraxacum",
    "Sonchus",
    "dandelion",
    "sowthistle",
    "Follow one yellow head all the way back to the ground. Include the entire stalk in a photo.",
    [
      "Flower stalk",
      "One head on a bare stalk.",
      "Several smaller heads on branches above leafy stems."
    ],
    [
      "Leaves",
      "A low rosette with lobes often pointing toward the base.",
      "Glossy prickly leaves with rounded ears clasping the stem."
    ],
    [
      "Below the head",
      "Outer green bracts usually bend back toward the stalk.",
      "Green bracts usually lie close against the base of the head."
    ]
  );
  pair(
    "Flower heads",
    "Bidens",
    "Erigeron",
    "beggarticks",
    "compare_fleabane",
    "Zoom in on the white rays around each yellow disk. Check a middle leaf on the same stem.",
    ["Rays", "A few broad white rays.", "A fringe of many thin white or pinkish rays."],
    ["Leaf position", "Leaves in pairs across the stem.", "Leaves alternate up the stem."],
    [
      "After flowering",
      "Narrow dark fruits usually have two barbed tips.",
      "Tiny fruits have fine bristles that form a pale tuft."
    ]
  );
  pair(
    "Flower heads",
    "Verbesina",
    "Packera",
    "wingstem",
    "heart_shaped_leaf",
    "Two yellow-flowering plants reward a look well below the heads.",
    [
      "Leaf base",
      "Green wings run down the tall stem from the leaves.",
      "Rounded basal blades have a heart-shaped notch."
    ],
    [
      "Heads",
      "A few long rays hang around a projecting disk.",
      "Neater rings of short rays surround small golden disks."
    ],
    [
      "Leaf outline",
      "Long toothed blades alternate up the stem.",
      "Upper leaves are much more divided than the rounded basal ones."
    ]
  );
  pair(
    "Trees & shrubs",
    "Rubus",
    "Rosa",
    "wineberry",
    "wild_rose",
    "On arching canes, count the leaflets of one whole leaf. Keep clear of the prickles.",
    [
      "Leaf",
      "Often three leaflets, pale underneath.",
      "Usually several toothed leaflets along a shared axis."
    ],
    [
      "Close view",
      "Dense reddish bristles outline the canes.",
      "Comb-like fringes border the little flaps at the base of a leaf stalk."
    ],
    [
      "Fruit",
      "Small red beads cluster together in one fruit.",
      "Small smooth red hips hang together in sprays."
    ]
  );
  pair(
    "Trees & shrubs",
    "Lonicera",
    "Ligustrum",
    "paired_blooms",
    "privet",
    "Both shrubs have opposite leaves. Check whether flowers sit at the leaf joints or above the twig.",
    [
      "Flowers",
      "Pairs of tubes sit close to the twig at leaf joints.",
      "Tiny white flowers crowd branching sprays."
    ],
    [
      "Fruit",
      "Red fruits often sit in pairs along the twig.",
      "Dark fruits form branched clusters."
    ],
    [
      "Leaf shape",
      "A broad blade usually drawn out to a long fine point.",
      "Small oval leaves often have a short or rounded tip."
    ]
  );
  contrast(
    "Trees & shrubs",
    "Eriogonum",
    "Ceanothus",
    "rolled_under_margin",
    "three_veins",
    "On these western shrubs, compare the underside of one leaf and the color of a fresh cluster.",
    [
      "Leaf",
      "Narrow blades have tightly rolled edges.",
      "Three strong veins rise together near the leaf base."
    ],
    [
      "Fresh flowers",
      "Tiny white or pink flowers in rounded bunches.",
      "Dense sprays of tiny powder-blue flowers."
    ],
    [
      "Foliage",
      "Small bundles of narrow leaves line the stems.",
      "Broader glossy blades, sometimes with small teeth."
    ]
  );
  contrast(
    "Trees & shrubs",
    "Ilex",
    "Berberis",
    "spiny_margin",
    "barberry",
    "A red fruit on a woody plant is only a start. Use zoom to locate the sharp points.",
    [
      "Sharp points",
      "Stiff teeth often project from the leaf edge.",
      "A single spine usually sits below a cluster of smooth leaves."
    ],
    [
      "Winter",
      "Thick evergreen leaves usually stay on the tree.",
      "Slender branches often hold red fruits after the leaves fall."
    ],
    ["Fruit shape", "Round fruits on female trees.", "Small oval fruits along arching twigs."]
  );
  contrast(
    "Trees & shrubs",
    "Salix",
    "Populus",
    "linear_leaf",
    "aspen",
    "Watch a breeze move the leaves, then inspect the stalk of a single blade.",
    [
      "Blade",
      "Long, narrow and tapering, often curved to one side.",
      "Almost round with fine teeth."
    ],
    [
      "Leaf stalk",
      "A short stalk below a much longer blade.",
      "A flattened stalk allows the blade to flutter easily."
    ],
    [
      "Trunk",
      "Deep furrows develop on older dark bark.",
      "Pale bark often shows dark scars where branches fell."
    ]
  );
  pair(
    "Trees & shrubs",
    "Vaccinium",
    "Arctostaphylos",
    "blueberry",
    "bearberry",
    "Both have little urn-shaped flowers. Check the branch height and mature fruit.",
    [
      "Habit",
      "An upright shrub with fruit clusters above ground.",
      "Trailing woody stems form a low mat."
    ],
    [
      "Ripe fruit",
      "Blue with a small crown opposite the stalk.",
      "Round and red among evergreen leaves."
    ],
    [
      "Leaves",
      "Deciduous with pointed or tapering tips.",
      "Small, leathery and paddle-shaped, usually rounded at the tip."
    ]
  );
  contrast(
    "Trees & shrubs",
    "Rhododendron",
    "Magnolia",
    "leaf_tuft",
    "alternate_leaves",
    "Two broadleaf evergreens can have long glossy leaves. Compare how the leaves crowd the twig.",
    [
      "Foliage",
      "Leathery leaves crowd near the branch tip.",
      "Large leaves step along the twig one at a time."
    ],
    [
      "Flowers",
      "Many pale blooms make one rounded cluster.",
      "One very large white bloom surrounds a stout central cone."
    ],
    [
      "Close view",
      "Look for small greenish or yellow spots inside the upper flower lobe.",
      "Look for rusty felt beneath a mature leaf."
    ]
  );
  pair(
    "Trees & shrubs",
    "Baccharis",
    "Spiraea",
    "half_teeth",
    "spirea",
    "White plumes on a shrub can be flowers or seed heads. Check the leaf edge too.",
    [
      "Leaf teeth",
      "Coarse teeth often occur only toward the outer end.",
      "Fine teeth run along much of a narrow leaf."
    ],
    [
      "White plume",
      "Female plants produce fluffy seed tufts in fall.",
      "An upright tapering cluster of tiny flowers in summer."
    ],
    [
      "Close view",
      "Look for fine white hairs spreading from each small fruit.",
      "Count five petals and a ring of stamens in one tiny bloom."
    ]
  );
  contrast(
    "Trees & shrubs",
    "Larrea",
    "Eriogonum",
    "twin_leaf",
    "rolled_under_margin",
    "In dry western scrub, magnify one leaf before comparing whole shrubs.",
    [
      "Leaves",
      "Two small glossy leaflets open like a book.",
      "Narrow blades have edges curled underneath."
    ],
    [
      "Bloom",
      "Five yellow petals around the center.",
      "Many tiny white or pink flowers crowd into rounded heads."
    ],
    [
      "Later in the season",
      "White fuzzy balls develop where the flowers were.",
      "Old flower heads often dry to rusty brown."
    ]
  );
  pair(
    "Trees & shrubs",
    "Betula",
    "Morus",
    "river_birch",
    "mulberry",
    "Both trees can have toothed leaves. Look at the teeth, then compare several leaves on one twig.",
    [
      "Blade",
      "Small teeth sit on larger teeth around a diamond shape.",
      "Lobed and unlobed blades may share a twig."
    ],
    [
      "Best close view",
      "Young bark often peels in salmon and cream curls.",
      "On a glossy leaf, several strong veins rise near the base."
    ],
    [
      "Reproductive clue",
      "Hanging catkins can form long before spring.",
      "Bumpy fruits may ripen white or dark."
    ]
  );
  pair(
    "Trees & shrubs",
    "Euonymus",
    "Ligustrum",
    "cork_wings",
    "downy_twig",
    "On an opposite-leaved shrub, follow a young twig and check the leaf edges.",
    [
      "Close view",
      "Flat corky wings often project along the twig.",
      "Fine hairs often cover young twigs."
    ],
    ["Margin", "Fine teeth border the leaves.", "Usually no teeth along the leaf edge."],
    [
      "Fruit",
      "Pinkish capsules split to reveal bright orange coverings around the seeds.",
      "Tight branching clusters of dark fleshy fruits."
    ]
  );
  contrast(
    "Trees & shrubs",
    "Hibiscus",
    "Malus",
    "stamen_column",
    "apple_stamens",
    "Look into the center of a five-petaled flower and check how the stamens are arranged.",
    [
      "Flower center",
      "A long column carries pollen-bearing tips.",
      "Many separate stamens rise inside five pale petals."
    ],
    [
      "Leaf",
      "Often three shallow lobes on a toothed blade.",
      "Usually an oval toothed blade with soft hairs beneath."
    ],
    [
      "Fruit",
      "A dry capsule that splits into sections.",
      "A fleshy fruit with a dry star at the bottom."
    ]
  );
  pair(
    "Trees & shrubs",
    "Ribes",
    "Prunus",
    "currant",
    "cherry_spray",
    "Both produce hanging strings of flowers. Check the leaves above a cluster.",
    [
      "Bloom",
      "Pink to red flowers hang in a short drooping spray.",
      "Many tiny white flowers along a long central stalk."
    ],
    ["Blade", "Rounded with several shallow lobes.", "Elongated with small teeth and no lobes."],
    [
      "Look closer",
      "Tiny petals sit inside much larger colored sepals.",
      "Look for fine rusty hairs under a leaf near the base of its midrib."
    ]
  );
  contrast(
    "Cacti",
    "Echinocereus",
    "Carnegiea",
    "hedgehog",
    "saguaro",
    "Start with the whole plant. Young saguaros may have no arms, so compare flowers when available.",
    [
      "Growth",
      "Several low spiny cylinders grow together.",
      "A tall pleated trunk may bear upright arms."
    ],
    [
      "Bloom",
      "Large magenta flowers with a green center.",
      "White flowers cluster near the tips of the stems."
    ],
    [
      "Where to look",
      "Check the flower center for a green star among yellow stamens.",
      "Check the crown for red fruits after the flowers fade."
    ]
  );
  pair(
    "Grasslike plants",
    "Carex",
    "Cyperus",
    "sedge",
    "flatsedge",
    "Photograph the whole flowering cluster and the leaves directly below it.",
    [
      "Spikes",
      "A slender spike stands above shorter ones.",
      "Spreading branches carry bottlebrush clusters of spikelets."
    ],
    [
      "Bracts and sheaths",
      "Check for reddish sheaths down at the stem base.",
      "Long leaflike bracts radiate below the flower cluster."
    ],
    [
      "Typical setting",
      "Low loose carpets of arching leaves under trees.",
      "Often found in wet open ground with straw-colored spikes."
    ]
  );
  contrast(
    "Grasslike plants",
    "Allium",
    "Juncus",
    "garlic",
    "rush_spray",
    "On a round green stalk, find the cluster and trace what continues above it.",
    [
      "Cluster",
      "A ball of tiny bulbs can sprout green curls at the top.",
      "A spray of small brown flowers seems to emerge from the side."
    ],
    [
      "Above the cluster",
      "Look for a papery wrapper around the bulb cluster.",
      "One green bract looks like a continuation of the stem."
    ],
    [
      "Growth",
      "Slender hollow leaves rise from bulbs, often in lawns.",
      "Dense tufts of round stems often grow in wet soil."
    ]
  );
  contrast(
    "Grasslike plants",
    "Bromus",
    "Cyperus",
    "brome",
    "flatsedge",
    "A side view shows how the spikelets hang or spread. Avoid brushing against the bristles.",
    [
      "Outline",
      "A loose branching head nods to one side.",
      "Several bottlebrush clusters spread like spokes."
    ],
    [
      "Close detail",
      "Long straight bristles extend beyond the drooping spikelets.",
      "Short straw-colored spikelets project outward in dense groups."
    ],
    [
      "Below the head",
      "A slender grass stalk supports the nodding branches.",
      "Several long green bracts spread below the whole cluster."
    ]
  );
  contrast(
    "Vines & herbs",
    "Viola",
    "Thalictrum",
    "heart_shaped_leaf",
    "rue_anemone",
    "Look below the blooms of a spring woodland plant. Follow one leaf stalk to its base.",
    ["Foliage", "A single heart-shaped blade.", "A collar of rounded three-lobed leaflets."],
    [
      "Flowers",
      "One bloom per stalk rising from ground level.",
      "Several blooms can share one leafy collar."
    ],
    [
      "Close view",
      "Dark lines often lead into a blue-purple throat between five petals.",
      "White or pink petal-like sepals surround a tuft of stamens."
    ]
  );
  pair(
    "Vines & herbs",
    "Oenothera",
    "Hypericum",
    "yellow_four",
    "yellow_five",
    "Count the petals on one fresh yellow flower and look at the center.",
    ["Petals", "Four broad yellow petals.", "Five yellow petals."],
    [
      "Flower center",
      "A cross-shaped stigma projects between the stamens.",
      "A dense spray of long stamens fills the center."
    ],
    [
      "Leaves",
      "A basal rosette in the first year, then alternate leaves on a tall stalk.",
      "Small opposite leaves show translucent pinpricks when backlit."
    ]
  );
  contrast(
    "Vines & herbs",
    "Lupinus",
    "Castilleja",
    "palmately_compound_leaf",
    "paintbrush",
    "Two Texas wildflowers can bloom side by side. Decide which parts make the display colorful.",
    [
      "Detail",
      "Leaflets spread from one point like fingers.",
      "Red or orange bracts make a bright brush."
    ],
    [
      "Flowers",
      "A spike of blue pea flowers with a pale tip.",
      "Narrow flower tubes partly hidden among the colored bracts."
    ],
    [
      "Closer look",
      "A pale spot on a petal can turn reddish with age.",
      "Narrow undivided leaves occur below the bright upper cluster."
    ]
  );
  contrast(
    "Vines & herbs",
    "Solanum",
    "Impatiens",
    "nightshade",
    "flower_spur",
    "A side view separates a flower with swept-back petals from a dangling pouch.",
    [
      "Profile",
      "Purple petals sweep back from a pointed yellow center.",
      "An orange pouch ends in a curled spur."
    ],
    ["Habit", "Scrambling or climbing vine.", "Upright herb with branching fleshy stems."],
    [
      "Close view",
      "Red berries sometimes share a stem with purple flowers.",
      "Look inside the flower opening for darker orange speckles."
    ]
  );
  pair(
    "Vines & herbs",
    "Salvia",
    "Lamium",
    "lobed_rosette",
    "deadnettle",
    "Compare the upper and lower leaves on a purple-flowered plant with a square stem.",
    [
      "Leaves",
      "Deeply lobed blades spread in a basal circle.",
      "Crowded upper leaves often turn purple."
    ],
    [
      "Leaf detail",
      "A large end lobe sits beyond smaller side lobes.",
      "Short stalks carry the upper pairs of toothed leaves."
    ],
    [
      "Bloom",
      "Pale blue to purple tubes spaced up a tall stalk.",
      "Tiny pink hoods nestle among crowded upper leaves."
    ]
  );
  pair(
    "Vines & herbs",
    "Euphorbia",
    "Veronica",
    "opposite_leaves",
    "speedwell",
    "Zoom in on low weeds in open ground. A dark leaf spot can be faint or absent.",
    [
      "Detail",
      "Small leaves in opposite pairs along the stem.",
      "A tiny flower with three blue lobes and a paler fourth."
    ],
    [
      "Leaves",
      "Tiny oblong blades often have a dark central blotch.",
      "Scalloped or toothed leaves that usually look much wider near the base."
    ],
    [
      "Flowers",
      "Minute inconspicuous clusters stay close to the reddish stems.",
      "A thin stalk carries a single blue flower away from the leaves."
    ]
  );
  contrast(
    "Vines & herbs",
    "Penstemon",
    "Diplacus",
    "beardtongue",
    "monkeyflower",
    "Check the lip and throat of a tubular flower. These examples come from different regions.",
    [
      "Flower",
      "White tube with two lobes above and three below.",
      "Orange tube with spreading uneven lips."
    ],
    [
      "Look closer",
      "A fuzzy sterile stamen lies along the floor of the tube.",
      "Dark lines lead into the throat above narrow, often rolled leaves."
    ],
    [
      "Growth",
      "Upright herb with a tall flowering stalk.",
      "A branching western shrub with a woody base."
    ]
  );
  contrast(
    "Vines & herbs",
    "Persicaria",
    "Verbena",
    "jumpseed",
    "vervain",
    "Look at the space between flowers before judging the color of a spike.",
    [
      "Flower stalk",
      "Widely spaced tiny flowers on a thin wand.",
      "Several dense spikes branch like a candelabrum."
    ],
    [
      "Leaves",
      "Broad alternate blades sometimes show a dark chevron.",
      "Paired blades have conspicuous teeth."
    ],
    [
      "Close view",
      "A sheath wraps the stem at each joint.",
      "A narrow band of open purple flowers moves up each spike."
    ]
  );
  pair(
    "Vines & herbs",
    "Ranunculus",
    "Potentilla",
    "buttercup",
    "mock_strawberry",
    "Yellow flowers and creeping stems occur in both. Check one whole leaf and the developing fruit.",
    [
      "Leaflets",
      "Three lobed divisions with a distinct stalk on the middle one.",
      "Three broad toothed leaflets with a wedge-shaped base on the middle one."
    ],
    ["Fruit", "A rounded cluster of small dry fruits.", "An upright red fruit with raised dots."],
    [
      "Beneath the flower",
      "Shiny yellow petals above a green calyx.",
      "A prominent extra collar of broad, toothed green bracts."
    ]
  );
  contrast(
    "Vines & herbs",
    "Yucca",
    "Calochortus",
    "sword_fan",
    "globe_lily",
    "Both can have nodding white flowers. Step back to see what supports them.",
    [
      "First clue",
      "A dense rosette of stiff sword-shaped leaves.",
      "Three white petals curve inward into a hanging globe."
    ],
    [
      "Inflorescence",
      "Many bell-shaped blooms along a tall branched stalk.",
      "A few globe-shaped blooms on a delicate stem."
    ],
    [
      "Fine detail",
      "White threads curl away from the leaf edges.",
      "A fringe of hairs lies inside each petal."
    ]
  );
  pair(
    "Vines & herbs",
    "Rumex",
    "Plantago",
    "wavy_margin",
    "parallel_veins",
    "Look low for a circle of leaves, then follow the veins toward the blade tip.",
    [
      "Blade",
      "Long blade with strongly rippled edges.",
      "Narrow blade with strong lengthwise ribs."
    ],
    [
      "Flowering stem",
      "Leafy stalk that branches into many slender clusters.",
      "A slender bare stalk holds one short dense head."
    ],
    [
      "Close view",
      "Dense whorls of fruits turn rusty brown.",
      "A pale ring of stamens can circle a dark head."
    ]
  );
  contrast(
    "Vines & herbs",
    "Trillium",
    "Arisaema",
    "white_three",
    "jack",
    "Count what you see in threes. A single leaf can divide into three leaflets.",
    [
      "Bloom",
      "Three broad white petals spread outward.",
      "A green or striped hood arches over a short club."
    ],
    [
      "Foliage",
      "Three leaflike bracts meet in a whorl below the flower.",
      "Each large leaf divides into three leaflets."
    ],
    [
      "Later clue",
      "Older white petals often turn pink.",
      "A tight upright cluster of berries can ripen red."
    ]
  );
  contrast(
    "Vines & herbs",
    "Galium",
    "Equisetum",
    "cleavers_node",
    "horsetail_sheath",
    "Both seem to have green spokes. Examine the joint at the center of one ring.",
    [
      "Node",
      "Several narrow leaflike blades form a star.",
      "A sleeve with tiny dark teeth encircles the stem."
    ],
    [
      "Spokes",
      "Two true leaves and several similar-looking stipules.",
      "Slender jointed branches above a ring of tiny leaves."
    ],
    [
      "Other structures",
      "Paired round fruits covered in hooked hairs.",
      "Separate pale spring shoots can carry a spore cone."
    ]
  );
  contrast(
    "Vines & herbs",
    "Phacelia",
    "Eschscholzia",
    "coiled_bloom",
    "poppy",
    "Feathery leaves can lead to very different flowers. Look at the bud arrangement.",
    [
      "Bloom",
      "Many lavender blooms along a coiled cluster.",
      "A single cup of four silky orange or yellow petals."
    ],
    [
      "Center",
      "Long stamens project well beyond each small flower.",
      "Many stamens sit inside the broad petal cup."
    ],
    [
      "Where to zoom",
      "The curled end holds a sequence of unopened buds.",
      "A circular rim sits just beneath each open flower."
    ]
  );
  pair(
    "Vines & herbs",
    "Cardamine",
    "Lepidium",
    "slender_pods",
    "pepper_disks",
    "Check the fruits below tiny white flowers. One narrow stem may carry many of them.",
    ["Fruit", "Long narrow pods point up beside the stem.", "Small flat disks on short stalks."],
    [
      "Leaf",
      "Rounded leaflets surround a larger end leaflet in a low rosette.",
      "Narrow toothed upper leaves alternate up the stem."
    ],
    [
      "Closer look",
      "Pods can overtop the open flowers.",
      "A shallow notch cuts into the top of each flat fruit."
    ]
  );
  contrast(
    "Vines & herbs",
    "Iris",
    "Tradescantia",
    "iris",
    "three_petals",
    "For a clump with long blades, count the colored parts on one open flower.",
    [
      "Flower",
      "Three yellow outer segments bend down around three upright ones.",
      "Three blue petals spread around the center."
    ],
    [
      "Fine detail",
      "Look for dark streaks near the bases of the drooping yellow segments.",
      "Bright yellow anthers stand on fuzzy filaments."
    ],
    [
      "Leaves",
      "Stiff, overlapping sword blades in a fan.",
      "Narrow arching leaves with bases wrapped around the stem."
    ]
  );
  contrast(
    "Vines & herbs",
    "Maianthemum",
    "Trillium",
    "arch_stem",
    "trillium_node",
    "Trace the leaves along a flowering stem on the woodland floor.",
    [
      "Leaf position",
      "One leaf after another up an arching stem.",
      "Three broad green blades meet at the same height."
    ],
    [
      "Bloom",
      "Many tiny white flowers form a branched plume.",
      "One large white flower stands above the green whorl."
    ],
    [
      "Later clue",
      "Several small berries can ripen along the branched tip.",
      "Aging petals can turn pink around a single developing fruit."
    ]
  );
  pair(
    "Vines & herbs",
    "Lysimachia",
    "Veronica",
    "pimpernel",
    "speedwell",
    "Both can have small blue flowers. Count the colored lobes and inspect the leaf stalk.",
    [
      "Bloom",
      "Five lobes, often orange but sometimes blue.",
      "Four lobes, usually blue with a paler lower one."
    ],
    [
      "Leaf attachment",
      "Paired oval leaves sit directly on the stem.",
      "Lower leaves usually have distinct short stalks."
    ],
    ["Blade edge", "Usually smooth all the way around.", "Clearly scalloped or toothed."]
  );
  pair(
    "Vines & herbs",
    "Verbascum",
    "Oenothera",
    "mullein",
    "yellow_four",
    "Look at a tall yellow-flowered stalk by a path. Check the rosette before counting petals.",
    [
      "First clue",
      "A thick wand rises from a woolly rosette.",
      "Four yellow petals spread around a cross-shaped stigma."
    ],
    [
      "Flowers",
      "Five yellow lobes on blooms packed along a thick spike.",
      "Four petals often unfold near dusk above a long narrow tube."
    ],
    [
      "Stem",
      "Leaf bases extend down the stem as flat wings.",
      "Long upright capsules line the stalk below the flowers."
    ]
  );
  contrast(
    "Vines & herbs",
    "Melilotus",
    "Vicia",
    "trifoliate_leaf",
    "vetch",
    "Find one complete leaf on a plant with pea-shaped flowers. Follow it to the tip.",
    ["Leaf", "Three leaflets.", "Pairs of leaflets ending in a tendril."],
    [
      "Flower position",
      "Many tiny yellow flowers along long narrow wands.",
      "One or two pink-purple flowers close to a leaf base."
    ],
    [
      "Support",
      "Branching upright stems with a stalk on the middle leaflet.",
      "Weak stems climb with curling tendrils."
    ]
  );
  pair(
    "Vines & herbs",
    "Silene",
    "Geum",
    "notched_petals",
    "sepals",
    "Count the petal bases on a white flower. A deep notch can make one petal look like two.",
    [
      "Petal tips",
      "Five white petals split deeply into pairs of lobes.",
      "Five white petals alternate with pointed green sepals."
    ],
    ["Leaves", "Opposite pairs up the flowering stem.", "Alternate leaves up the flowering stem."],
    ["Fruit", "A dry capsule inside a striped tube.", "A round burr with many tiny hooked tips."]
  );
  contrast(
    "Vines & herbs",
    "Astragalus",
    "Vicia",
    "balloon_pod",
    "vetch",
    "Both have pea flowers and many leaflets. Check the end of a leaf and a mature pod.",
    ["First clue", "A cluster of inflated hanging pods.", "Paired leaflets ending in a tendril."],
    [
      "Bloom",
      "Pale flowers clustered on an upright stalk.",
      "Pink to purple flowers tucked near the leaf base."
    ],
    [
      "Fruit shape",
      "Swollen and balloon-like in the illustrated variety.",
      "Long and narrow with several seeds in a row."
    ]
  );
  pair(
    "Vines & herbs",
    "Sisyrinchium",
    "Tradescantia",
    "blue_star",
    "three_petals",
    "On these grasslike plants, count the colored segments on one open flower.",
    ["Flower", "Six points around a yellow eye.", "Three rounded blue petals."],
    [
      "Close detail",
      "A tiny point extends from the end of each violet segment.",
      "Yellow anthers sit on conspicuously hairy filaments."
    ],
    [
      "Plant shape",
      "A low tuft of narrow blades with small starry blooms.",
      "Usually taller with clusters of buds above arching leaves."
    ]
  );
  pair(
    "Vines & herbs",
    "Lactuca",
    "Sonchus",
    "prickles",
    "sow_leaf",
    "Inspect the central vein from below and the point where the leaf clasps the stem.",
    [
      "Clue",
      "Short prickles line the underside of the midrib.",
      "Rounded ear-like lobes wrap around the stem."
    ],
    [
      "Leaf bases",
      "Pointed lobes often clasp the stalk.",
      "Broad rounded lobes curl back against the stalk."
    ],
    [
      "Blade",
      "Often held nearly vertical with lobes angled backward.",
      "Often glossy and wavy with a prickly edge."
    ]
  );
  pair(
    "Vines & herbs",
    "Alliaria",
    "Cardamine",
    "mustard",
    "bittercress",
    "Both have tiny white flowers and narrow pods. Compare the leaf blades near the ground.",
    [
      "Basal leaf",
      "One rounded blade with a scalloped margin.",
      "A large terminal leaflet beyond smaller side leaflets."
    ],
    [
      "Growth habit",
      "A leafy upright stalk rises in the second year.",
      "Usually a short tuft with slender stalks close to the ground."
    ],
    [
      "Flowering stem",
      "Upper leaves often form broad pointed triangles.",
      "Narrow pods can extend above the topmost open flowers."
    ]
  );

  // Preserve lesson IDs and keep all pairs for each group together.
  const groups = [...new Set(pairs.map((p) => p.group))];
  pairs.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));

  function matches(genus, area) {
    const count = (name) => area?.byGenus?.get(name)?.count || 0;
    return pairs
      .filter((p) => p.genera.includes(genus))
      .map((p) => {
        const other = p.genera.find((g) => g !== genus);
        return { other, count: count(other) };
      })
      .sort((a, b) => b.count - a.count);
  }

  function find(first, second) {
    return pairs.find(
      (p) => first !== second && p.genera.includes(first) && p.genera.includes(second)
    );
  }

  function links(genus, area, esc) {
    const list = matches(genus, area);
    if (!list.length) return "";
    return (
      `<div class="gw-codex-section-title">Compare with</div>` +
      list
        .map(({ other, count }) => {
          const example = window.GridWildGenusAccounts[other];
          return `<div class="gw-study-option"><button class="gw-nearby-row" type="button" data-gw-compare="${genus} ${other}">
          <span><strong>${esc(example.name)}</strong> · <i>${other}</i><small>${find(genus, other).kind}</small>
          ${count ? `<small>${count.toLocaleString()} ${other} ${count === 1 ? "record" : "records"} in view</small>` : ""}</span>
          <span aria-hidden="true">›</span></button>
          ${window.GridWildFieldLearning?.practice(find(genus, other), esc) || ""}</div>`;
        })
        .join("")
    );
  }

  function filters(current = {}) {
    const select = (key, label, values) => `<select data-pair-filter="${key}" aria-label="${label}">
      <option value="">${label}</option>
      ${values.map((value) => `<option ${value === current[key] ? "selected" : ""}>${value}</option>`).join("")}
    </select>`;
    return `<div class="gw-pair-filters">${select("group", "All groups", groups)}${select("kind", "Both types", ["Lookalikes", "Beginner contrast"])}</div>`;
  }
  function includes(pair, current) {
    return (
      (!current?.group || current.group === pair.group) &&
      (!current?.kind || current.kind === pair.kind)
    );
  }
  function library(esc, current = {}) {
    let group = "";
    const visible = pairs.filter((p) => includes(p, current));
    return `<div class="gw-codex-card gw-discovery">
      <div class="gw-codex-meta">Field marks · ${visible.length} of ${pairs.length} pairs</div>
      <div class="gw-codex-genus">Lookalikes</div>
      <p>Start with a clear contrast or compare two lookalikes side by side.</p>
      ${filters(current)}
      ${
        visible
          .map((p) => {
            const heading =
              group === p.group ? "" : `<div class="gw-codex-section-title">${esc(p.group)}</div>`;
            group = p.group;
            const names = p.genera.map((g) => esc(window.GridWildGenusAccounts[g].name));
            return `${heading}<button type="button" class="gw-nearby-row" data-gw-compare="${p.genera.join(" ")}">
          <span><strong>${names[0]}</strong> &amp; ${names[1]}<small>${p.kind}</small></span><span aria-hidden="true">›</span></button>`;
          })
          .join("") || "<p>No pairs fit both filters. Try another group or type.</p>"
      }
      <div class="gw-codex-actions"><button type="button" class="gw-codex-btn primary" id="gwCodexBack">Close</button></div>
    </div>`;
  }

  function render(names, area, preview, esc) {
    const pair = find(...names);
    const columns = names.map((g) => ({
      genus: g,
      index: pair.genera.indexOf(g),
      example: window.GridWildGenusAccounts[g],
      count: area.byGenus?.get(g)?.count
    }));
    const both = (fn) => columns.map(fn).join("");
    return `<div class="gw-codex-card gw-comparison">
      <div class="gw-codex-meta">${pair.kind} · ${esc(pair.group)}</div>
      <p class="gw-compare-tip">${esc(pair.tip)}</p>
      ${pair.group === "Fungi" ? `<p class="gw-codex-lore">${esc(window.GridWildFieldMarks.fungusCaution)}</p>` : ""}
      <table class="gw-compare-table">
        <thead><tr>${both(({ example }) => `<th scope="col">${esc(example.name)}<i>${esc(example.species)}</i></th>`)}</tr></thead>
        ${pair.rows
          .map(
            (
              [trait, ...values],
              i
            ) => `<tbody><tr><th scope="rowgroup" colspan="2">${esc(trait)}</th></tr>
          <tr>${both(({ index }) => `<td>${i === 0 ? window.GridWildFieldPlates.get(pair.art[index]) : ""}${esc(values[index])}</td>`)}</tr></tbody>`
          )
          .join("")}
      </table>
      ${window.GridWildFieldLearning?.practice(pair, esc) || ""}
      ${
        area.byGenus
          ? `<div class="gw-codex-section-title">Genus records · ${esc(preview || "Selected area")}</div>
        <div class="gw-compare-grid">${both(({ genus, count }) => `<span>${genus} · ${count ? count.toLocaleString() : "No match"}</span>`)}</div>`
          : ""
      }
      <details class="gw-compare-photos">
        <summary>Compare iNaturalist photos</summary>
        <div class="gw-compare-grid">${both(
          ({ genus, example }) => `<div data-gw-portrait="${genus}">
          <strong>${esc(example.name)}</strong>
          <div class="gw-codex-thumb" role="status">Loading…</div><div class="gw-codex-credit"></div>
        </div>`
        )}</div>
      </details>
      <div class="gw-compare-grid">${both(
        ({ genus, example }) => `<div>
        <button type="button" class="gw-nearby-more" data-gw-nearby="${genus}">${genus} ›</button>
        <a href="${esc(example.source)}" target="_blank" rel="noopener noreferrer">Species reference ↗</a>
      </div>`
      )}</div>
      <div class="gw-codex-actions">
        <button type="button" class="gw-codex-btn secondary" data-gw-previous>‹ Back</button>
        <button type="button" class="gw-codex-btn primary" id="gwCodexBack">Close</button>
      </div>
    </div>`;
  }

  function activate(root) {
    const photos = root.querySelector(".gw-compare-photos");
    photos.addEventListener("toggle", () => {
      if (!photos.open) return;
      for (const el of photos.querySelectorAll("[data-gw-portrait]")) {
        if (el.dataset.requested) continue;
        el.dataset.requested = "true";
        const genus = el.dataset.gwPortrait;
        window.GridWildCodexMedia.showPhoto(el, {
          genus,
          example: window.GridWildGenusAccounts[genus]
        });
      }
    });
  }

  /* global module */
  if (typeof window === "undefined") module.exports = { pairs };
  else
    window.GridWildGenusComparisons = {
      pairs,
      matches,
      find,
      links,
      library,
      render,
      activate,
      filters,
      includes
    };
})();
