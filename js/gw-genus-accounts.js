// Field marks and coaching refer to the named example, not every member of its genus.
(function () {
  const accounts = Object.create(null);
  // Three genera have no regional record to supply their family.
  const families = { Eriogonum: "Polygonaceae", Sceloporus: "Phrynosomatidae", Castilleja: "Orobanchaceae" };
  function example(common, name, species, marks, recognition, fieldTip, source, family) {
    const genus = species.split(" ")[0];
    if (accounts[genus]) throw new Error("Duplicate reference genus " + genus);
    accounts[genus] = { common, name, species, family: family || families[genus], fieldMarks: marks.split(" "), recognition, fieldTip, source };
  }
  const plant = (slug) => "https://plants.ces.ncsu.edu/plants/" + slug + "/";
  const bird = (slug) => "https://www.allaboutbirds.org/guide/" + slug + "/id";
  const fungus = (slug) => "https://www.mushroomexpert.com/" + slug + ".html";

  example("Oaks", "White oak", "Quercus alba", "lobed_leaf alternate_leaves acorn_nut",
    "Follow the edge of a leaf with your eye. Each lobe ends in a rounded tip without a bristle.",
    "Check the ground for acorns. Photograph the scaly cup as well as the nut.", plant("quercus-alba"));
  example("Maples", "Red maple", "Acer rubrum", "opposite_leaves palmate_veins winged_seed_samara",
    "Look for leaves in pairs across the twig. Several main veins fan out from the base of each blade.",
    "In early spring, check bare twigs for tiny red flowers. Later, look for pairs of winged fruits.", plant("acer-rubrum"));
  example("Tulip trees", "Tulip tree", "Liriodendron tulipifera", "notched_leaf_tip lobed_leaf alternate_leaves",
    "The four lobes make a distinctive silhouette. The tip looks as though someone snipped off the point.",
    "Look up into the canopy for greenish flowers with a band of orange near the base.", plant("liriodendron-tulipifera"));
  example("Plane trees", "American sycamore", "Platanus occidentalis", "tree_bark_texture alternate_leaves palmate_veins",
    "Scan the upper branches for patches of pale bark where darker flakes have peeled away.",
    "In winter, look for round seed balls hanging from thin stalks along the branches.", plant("platanus-occidentalis"));
  example("Milkweeds", "Common milkweed", "Asclepias syriaca", "opposite_leaves umbel_flower_cluster milkweed_style_silky_seeds",
    "Broad leaves grow in opposite pairs below rounded clusters of pinkish flowers.",
    "In fall, look for a bumpy pod splitting along one seam. Each seed carries a tuft of silk.", plant("asclepias-syriaca"));
  example("Coneflowers", "Purple coneflower", "Echinacea purpurea", "daisy_like_composite_flower rough_sandpapery_leaf_surface",
    "Purple rays surround a spiky orange-brown center that rises above them.",
    "Take a side view to show the height of the cone. Include a close view of the rough leaf surface.", plant("echinacea-purpurea"));
  example("Clovers", "White clover", "Trifolium repens", "trifoliate_leaf mat_forming_creeping_habit pea_shaped_flower",
    "Trace a three-part leaf back to a creeping stem. It can take root at each joint.",
    "Zoom in on one white flower head to see the individual pea-shaped flowers packed together.", plant("trifolium-repens"));
  example("Redbuds", "Eastern redbud", "Cercis canadensis", "heart_shaped_leaf pea_shaped_flower pod_legume",
    "In spring, small pink flowers often emerge directly from old branches or the trunk before the leaves open.",
    "Revisit the tree in summer for heart-shaped leaves and flat pods.", plant("cercis-canadensis"));

  example("Milkweed butterflies", "Monarch", "Danaus plexippus", "scaly_wings wing_venation_pattern",
    "Black veins divide the orange wings into panels. Rows of white spots follow the dark outer margins.",
    "Try to capture the entire hindwing. On nearby milkweed, check the leaves for striped caterpillars.",
    "https://www.butterfliesandmoths.org/species/Danaus-plexippus");
  example("Bumble bees", "Common eastern bumble bee", "Bombus impatiens", "hairy_body pollen_baskets",
    "Look for a round, fuzzy bee with a yellow thorax. Most of the abdomen is black behind its first yellow band.",
    "Photograph the back and the hind legs. A foraging worker may carry a bright lump of pollen on each hind leg.",
    "https://minnesotabeeatlas.umn.edu/species-guide/bees/bombus/bombus-impatiens");
  example("Honey bees", "Western honey bee", "Apis mellifera", "hairy_body pollen_baskets",
    "The hairy thorax gives way to a tapered, banded abdomen. Compare the outline with a rounder bumble bee.",
    "Watch a worker from the side as it visits a flower. Check the outside of each hind leg for packed pollen.", "https://animaldiversity.org/accounts/Apis_mellifera/");
  example("Lady beetles", "Multicolored Asian lady beetle", "Harmonia axyridis",
    "hard_wing_covers_elytra beetle_elytra_meeting_in_straight_line body_color_pattern",
    "The wing covers can be yellow, orange or red, and some individuals have no spots at all.",
    "Look just behind the head for a dark M on a pale background. The M can break into separate marks.",
    "https://apps.extension.umn.edu/garden/diagnose/insect/trees-shrubs/beetles/medium/multicoloredasianladybeetle.html");
  example("Swallowtails", "Eastern tiger swallowtail", "Papilio glaucus", "wing_spots_bands scaly_wings",
    "Look for dark stripes running inward from the front edge of each yellow forewing.",
    "Some females are dark. Try a second angle to catch the faint stripes and the blue on the hindwings.",
    "https://www.butterfliesandmoths.org/species/Papilio-glaucus");
  example("Darners", "Common green darner", "Anax junius", "eyes_meeting_on_top_of_head dragonfly_wings_held_open elongated_abdomen",
    "Watch for a green thorax and a long, narrow abdomen as this dragonfly patrols a pond.",
    "When it perches, try a view from above to show where the large eyes meet.",
    "https://mdc.mo.gov/discover-nature/field-guide/common-green-darner");

  example("Bluebirds", "Eastern Bluebird", "Sialia sialis", "bird_breast_color bird_wing_pattern",
    "Look for a rusty chest against a white belly. Females can look gray above, with blue most visible on the wings and tail.",
    "Scan fences beside open grass. Watch for a bird dropping from a perch to the ground.", bird("Eastern_Bluebird"));
  example("Cardinals", "Northern Cardinal", "Cardinalis cardinalis", "conical_bill bird_crest",
    "Both sexes have a pointed crest and a thick triangular bill. The female is mostly warm brown with red accents.",
    "Look along the edges of dense shrubs. A side view shows the shape of the bill and crest.", bird("Northern_Cardinal"));
  example("Jays", "Blue Jay", "Cyanocitta cristata", "bird_crest bird_wing_pattern",
    "A black necklace curls up around the pale face. The blue wings have bold black bars and white patches.",
    "Watch the silhouette for a moment. The bird can flatten its crest against its head.", bird("Blue_Jay"));
  example("Thrushes", "American Robin", "Turdus migratorius", "bird_breast_color",
    "The warm orange breast contrasts with a darker head and gray-brown back.",
    "Watch a robin pause between short runs across a lawn. When it flies, check for white under the base of the tail.", bird("American_Robin"));
  example("Broad-winged hawks", "Red-tailed Hawk", "Buteo jamaicensis", "hooked_bill bird_tail_pattern",
    "Look for broad, rounded wings and a short, wide tail on a soaring hawk. Adults often show a rusty tail from above.",
    "A young bird can have a brown, finely barred tail. Photograph the spread wings and belly as well.", bird("Red-tailed_Hawk"));
  example("Woodpeckers", "Downy Woodpecker", "Dryobates pubescens", "bird_bill_length bird_wing_pattern",
    "A white stripe runs down the back between black wings dotted with white.",
    "Get a side view. The bill looks short beside the head, a useful comparison with the longer-billed Hairy Woodpecker.", bird("Downy_Woodpecker"));

  example("Bracket fungi", "Turkey tail", "Trametes versicolor", "shelf_bracket_fungus_form pores_instead_of_gills",
    "Thin fans overlap on dead wood. Narrow bands of contrasting colors trace the curves of each fan.",
    "Photograph the pale underside close up. Tiny pores help separate turkey tail from smooth-bottomed lookalikes.", fungus("trametes_versicolor"));
  example("Amanitas", "Jackson’s slender amanita", "Amanita jacksonii", "gills_present volva_cup_at_base ring_on_stalk",
    "The red-orange cap has fine grooves around its edge. Look underneath for yellow to orange gills.",
    "Include the whole stalk in your photo if visible. Look for a ring high up and a white sac at ground level.", fungus("amanita_jacksonii"));
  example("Oyster mushrooms", "Oyster mushroom", "Pleurotus ostreatus", "gills_present gills_decurrent_down_stalk",
    "Look for tiers of fan-shaped caps growing from wood. The pale gills run down toward the point of attachment.",
    "Photograph the cluster from below to show how the gills meet the short, often off-center stalk.", fungus("pleurotus_ostreatus"));
  example("Varnish shelves and relatives", "Hemlock varnish shelf", "Ganoderma tsugae", "pores_instead_of_gills shelf_bracket_fungus_form",
    "A glossy reddish shelf contrasts with the pale pore surface below.",
    "Step back for a picture of the host tree. Hemlock wood is a useful clue when comparing similar shiny brackets.", fungus("ganoderma_tsugae"));
  example("Morels", "American yellow morel", "Morchella americana", "cap_shape fruiting_body",
    "Deep pits and raised ridges give the yellowish cap a honeycomb texture.",
    "Photograph where the cap meets the stalk. The linked guide uses the name Morchella esculentoides.",
    "https://mdc.mo.gov/discover-nature/field-guide/yellow-morel-common-morel");

  // Most frequently recorded US genera outside the original 25, in descending
  // order of observation count. See scripts/rank-genus-accounts.sql.
  example("Pines", "Eastern white pine", "Pinus strobus", "needle_bundle_number cone",
    "Five soft needles share a small sheath at the base. Together they give the ends of branches a feathery outline.",
    "Find an intact bundle on a low branch and count the needles where they join. Look for long, narrow cones nearby.", plant("pinus-strobus"));
  example("Brambles", "Wineberry", "Rubus phoenicolasius", "trifoliate_leaf aggregate_fruit",
    "Red bristles give the arching canes a fuzzy outline. The leaves often have three leaflets with pale undersides.",
    "Photograph a fruit cluster from the side. Look for bristly sepals curling away from the ripening red fruit.", plant("rubus-phoenicolasius"));
  example("Goldenrods", "Tall goldenrod", "Solidago altissima", "alternate_leaves panicle_flower_cluster",
    "Small yellow flower heads crowd onto curved branches near the top of a tall, leafy stem.",
    "Include the middle of the stem in a close-up. Fine hairs and the three strong veins on many leaves help narrow the choice among goldenrods.", plant("solidago-altissima"));
  example("American asters", "New England aster", "Symphyotrichum novae-angliae", "daisy_like_composite_flower alternate_leaves",
    "Many slim purple or pink rays surround a yellow center. The leaves clasp a rough, hairy stem.",
    "Look behind a flower head for narrow green bracts that spread outward. Photograph those bracts and the leaf bases together.", plant("symphyotrichum-novae-angliae"));
  example("Tree squirrels", "Eastern gray squirrel", "Sciurus carolinensis", "mammal_tail mammal_ears",
    "Look for a gray back, pale belly and bushy tail edged with white. Some individuals have very dark fur.",
    "Wait for a squirrel to sit upright. A side view can show the belly and the long guard hairs around the tail.", "https://www.depts.ttu.edu/nsrl/mammals-of-texas-online-edition/Accounts_Rodentia/Sciurus_carolinensis.php");
  example("Large herons", "Great Blue Heron", "Ardea herodias", "bird_bill_length bird_neck",
    "A long, dagger-shaped bill extends from a narrow head above a folded neck. The legs trail far behind the body in flight.",
    "Watch a bird take off. The neck draws into an S while the legs stay outstretched.", "https://www.allaboutbirds.org/guide/Great_Blue_Heron");
  example("Cherries and plums", "Black cherry", "Prunus serotina", "serrated_toothed_margin raceme_flower_cluster",
    "Long, drooping clusters of small white flowers give way to dark fruits. Mature trunks have dark, flaky plates of bark.",
    "Check the underside of a leaf along the base of the midrib for a line of fine, often rusty hairs.", plant("prunus-serotina"));
  example("Fleabanes", "Philadelphia fleabane", "Erigeron philadelphicus", "daisy_like_composite_flower alternate_leaves",
    "A fringe of very fine white or pink rays surrounds each yellow disk. Several heads often share one stem.",
    "Follow the flower stalk down to an upper leaf. Look for a broad base that wraps partway around the stem.", "https://mdc.mo.gov/discover-nature/field-guide/philadelphia-fleabane");
  example("Violets", "Common blue violet", "Viola sororia", "heart_shaped_leaf rosette_growth_form",
    "Heart-shaped leaves and separate flower stalks rise from the ground. The five petals often have darker lines near the throat.",
    "Get down to flower level for a view of the hairs on the two side petals. Include the base of the plant in a second shot.", plant("viola-sororia"));
  example("Dabbling ducks", "Mallard", "Anas platyrhynchos", "bird_wing_pattern bird_bill_shape",
    "Check for a blue-violet wing patch bordered in white. It can be visible on brown birds as well as green-headed males.",
    "Watch for a stretch or a wing flap. On a resting duck, the folded feathers may hide the patch.", "https://www.allaboutbirds.org/guide/Mallard");
  example("Sedges", "Pennsylvania sedge", "Carex pensylvanica", "linear_leaf spikelet_arrangement",
    "Low tufts of narrow, arching leaves can form loose carpets under trees. In spring a slender upper spike stands above shorter ones.",
    "Look along the base of a flowering stem for reddish sheaths. Include the whole series of spikes in a close photo.", plant("carex-pensylvanica"));
  example("Honeysuckles", "Amur honeysuckle", "Lonicera maackii", "opposite_leaves tubular_flower",
    "Pairs of white flowers turn yellow as they age. They sit close to the twig where opposite leaves meet it.",
    "Look at a leaf tip in profile. It tapers to a long point. Later in the year check for red fruits in pairs.", plant("lonicera-maackii"));
  example("Deer", "White-tailed deer", "Odocoileus virginianus", "mammal_tail mammal_ears",
    "A tail held upright exposes a bright white underside. At rest, the darker upper surface can blend into the back.",
    "From a distance, watch the tail as the deer moves. A rear view helps distinguish the broad white flag from a narrow, dark-tipped tail.", "https://mdc.mo.gov/discover-nature/field-guide/white-tailed-deer");
  example("Roses", "Multiflora rose", "Rosa multiflora", "pinnately_compound_leaf serrated_toothed_margin",
    "Arching canes carry sprays of small white flowers and leaves divided into toothed leaflets.",
    "Zoom in at the base of a leaf stalk. The little leafy structures on either side have comb-like fringes.", plant("rosa-multiflora"));
  example("Evening primroses", "Common evening primrose", "Oenothera biennis", "rosette_growth_form number_of_petals",
    "Four yellow petals open near the top of an upright stalk, often around dusk. Long capsules line the stem below.",
    "Look into the flower for a cross-shaped stigma. A side view shows the slender tube beneath the petals.", plant("oenothera-biennis"));
  example("Lupines", "Texas bluebonnet", "Lupinus texensis", "palmately_compound_leaf pea_shaped_flower",
    "Blue pea flowers crowd a vertical spike with a pale tip. Leaflets radiate from one point like fingers on a hand.",
    "Compare fresh blossoms near the top with older ones below. The pale spot on the upper petal can turn reddish.", "https://www.wildflower.org/plants/result.php?id_plant=lute");
  example("Nightshades", "Bittersweet nightshade", "Solanum dulcamara", "berry_like_fruit alternate_leaves",
    "Purple petals sweep back from a pointed yellow center. This scrambling vine can carry flowers and red berries together.",
    "Photograph several leaves on one stem. Some have a pair of small lobes near the base while others have none.", plant("solanum-dulcamara"));
  example("Sages", "Lyreleaf sage", "Salvia lyrata", "rosette_growth_form lobed_leaf tubular_flower",
    "A low circle of deeply cut leaves surrounds a flowering stem with pale blue to purple tubes.",
    "Look straight down before framing the flowers. The broad end lobe and smaller side lobes give the leaves their lyre shape.", plant("salvia-lyrata"));
  example("Dogwoods", "Flowering dogwood", "Cornus florida", "opposite_leaves showy_bracts_versus_true_petals",
    "Four large pale bracts surround a compact cluster of tiny flowers. Each bract often has a notch at its tip.",
    "After flowering, look at a leaf against the light. Side veins curve forward toward the tip.", plant("cornus-florida"));
  example("Spurges", "Spotted spurge", "Euphorbia maculata", "opposite_leaves mat_forming_creeping_habit",
    "Slender reddish stems spread over bare ground. Small paired leaves often have a dark blotch near the center.",
    "Look closely at the stem for fine hairs. Capture a few leaf pairs since the dark blotch can be faint or missing.", plant("euphorbia-maculata"));
  example("Prickly pears", "Beavertail prickly pear", "Opuntia basilaris", "cactus_pads succulent_fleshy_plant",
    "Low clusters of flattened blue-gray pads can bear vivid pink flowers along their upper edges.",
    "Use the camera zoom to look for regularly spaced tufts of tiny bristles on the pads. Long spines are often absent.", "https://www.wildflower.org/plants/result.php?id_plant=OPBA2");
  example("Thistles", "Bull thistle", "Cirsium vulgare", "spiny_margin lobed_leaf",
    "Large purple flower heads sit above deeply cut, spiny leaves. Ridges armed with spines run down the stems.",
    "Photograph a leaf where it meets the stem. Follow the spiny edges down to see the wings they form.", plant("cirsium-vulgare"));
  example("Wild buckwheats", "California buckwheat", "Eriogonum fasciculatum", "linear_leaf rolled_under_margin",
    "Small bundles of narrow leaves line woody stems. Rounded clusters of tiny white or pink flowers age to rusty brown.",
    "Show the branching stalks beneath the flower clusters. A close view of a leaf edge can reveal how tightly it rolls under.", "https://landscapeplants.oregonstate.edu/plants/eriogonum-fasciculatum");
  example("Wood-warblers", "Yellow-rumped Warbler", "Setophaga coronata", "bird_tail_pattern bird_wing_pattern",
    "A bright yellow patch just above the tail stands out even on a bird in dull winter plumage.",
    "Watch a bird turn or fly out after an insect. Look for yellow on the sides of the chest as well as on the rump.", "https://www.allaboutbirds.org/guide/Yellow-rumped_Warbler");
  example("Mugworts and sagebrushes", "Common mugwort", "Artemisia vulgaris", "lobed_leaf silvery_underside",
    "Green leaves have a striking silvery underside. Lower leaves are usually more deeply divided than the ones near the flower heads.",
    "Look for a breeze to turn the leaves. Try to include both surfaces in a single frame.", plant("artemisia-vulgaris"));
  example("Spiny lizards", "Western fence lizard", "Sceloporus occidentalis", "keeled_scales",
    "Dark crossbars break up a gray or brown back. The individual scales look pointed and overlap like shingles.",
    "Look for a sunlit fence or rock and take a side view. Adult males may show blue along the belly or throat.", "https://www.californiaherps.com/lizards/pages/s.o.occidentalis.html");
  example("American water frogs", "Green frog", "Lithobates clamitans", "frog_folds frog_ear",
    "Two raised lines start behind the eyes and run partway down the back. The head can be green even when the body is brown.",
    "A bullfrog has a ridge that curves around the ear disk. Check whether the ridge continues down the back instead.", "https://mdc.mo.gov/discover-nature/field-guide/north-american-green-frog");
  example("Junipers", "Eastern red cedar", "Juniperus virginiana", "scale_like_leaf cone",
    "Mature sprays have tiny overlapping scales. On female trees, look for round, dusty blue cones that resemble berries.",
    "Include a close view of a twig. Young shoots can have prickly needles alongside the flattened sprays.", plant("juniperus-virginiana"));
  example("Hollies", "American holly", "Ilex opaca", "spiny_margin alternate_leaves",
    "Thick evergreen leaves have stiff points along the edge. Red fruit can persist on female trees into winter.",
    "Look up into the crown as well as at low branches. The upper leaves may have fewer sharp points.", plant("ilex-opaca"));
  example("Black geese", "Canada Goose", "Branta canadensis", "bird_neck bird_face",
    "A white chin strap crosses under a black head. The long black neck meets a much paler chest.",
    "Look for a side view beside other geese. A very short neck and stubby bill are reasons to compare Cackling Goose.", "https://www.allaboutbirds.org/guide/canada_goose");
  example("Viburnums", "Mapleleaf viburnum", "Viburnum acerifolium", "opposite_leaves lobed_leaf",
    "Paired leaves have three main lobes and a toothed outline. Flat clusters of white flowers appear above the foliage.",
    "Check the shrub for clusters of blue-black fruits. A maple would carry winged fruits.", plant("viburnum-acerifolium"));
  example("Beardtongues", "Foxglove beardtongue", "Penstemon digitalis", "opposite_leaves tubular_flower",
    "White tubes flare into two upper lobes and three lower ones. Opposite leaves climb the flowering stem.",
    "Aim the camera into a flower. A fuzzy sterile stamen lies along the floor of the tube.", plant("penstemon-digitalis"));
  example("Willows", "Black willow", "Salix nigra", "alternate_leaves serrated_toothed_margin catkin",
    "Long, narrow leaves taper to fine points and often curve slightly to one side. Tiny teeth line the edges.",
    "Along a muddy bank, photograph a leafy twig and the deeply furrowed bark of an older trunk.", plant("salix-nigra"));
  example("Wood sorrels", "Bermuda buttercup", "Oxalis pes-caprae", "trifoliate_leaf number_of_petals",
    "Three heart-shaped leaflets meet at the end of a long stalk. Bright yellow flowers rise above the foliage in loose clusters.",
    "Look for the notch at the outer end of each leaflet. A flat view of a flower shows five overlapping petals.", "https://ipm.ucanr.edu/weeds-identification-gallery/bermuda-buttercup-buttercup-oxalis/");
  example("Large gulls", "Ring-billed Gull", "Larus delawarensis", "bird_bill_shape bird_wing_pattern",
    "On an adult, a black band crosses a yellow bill near its tip. Look for a light gray back and yellowish legs.",
    "Watch a bird stretch to see the black wingtips with small white spots. Young birds can have mottled brown wings.", "https://www.allaboutbirds.org/guide/Ring-billed_Gull/overview");
  example("Smartweeds", "Virginia jumpseed", "Persicaria virginiana", "alternate_leaves spike_flower_cluster",
    "A thin, wiry stalk carries tiny, widely separated flowers. Broad leaves sometimes have a dark chevron.",
    "Look at a joint on the stem for a sheath around it. Include a long section of the flower stalk to show the gaps.", plant("persicaria-virginiana"));
  example("North American toads", "American toad", "Anaxyrus americanus", "toad_glands",
    "Look behind each eye for an elongated gland. Dark spots on the back often surround just one or two large warts.",
    "Take a sharp overhead photo showing the ridges behind the eyes, both glands and several dark spots.", "https://mdc.mo.gov/discover-nature/field-guide/american-toad");
  example("Sumacs", "Staghorn sumac", "Rhus typhina", "pinnately_compound_leaf serrated_toothed_margin",
    "Long leaves carry many paired, toothed leaflets. Dense hairs cover the thick young twigs.",
    "Look for a red, upright cone of fruits on female plants. Zoom in on the velvety twig below it.", plant("rhus-typhina"));
  example("Anoles", "Green anole", "Anolis carolinensis", "dewlap",
    "A narrow pointed snout and widened toe pads help identify this slender climber. Its color can change between green and brown.",
    "Watch quietly from the side. A displaying male may extend a pink or reddish throat fan for just a moment.", "https://animaldiversity.org/accounts/Anolis_carolinensis/");
  example("Paper wasps", "European paper wasp", "Polistes dominula", "wasp_waist antennae_length",
    "A slim black-and-yellow wasp with orange antennae and a narrow waist. Long legs often hang below it in flight.",
    "Watch a flower visitor from the side. A clear view of the antennae helps separate it from similarly colored yellowjackets.", "https://extension.psu.edu/european-paper-wasp");
  example("Poison ivies and relatives", "Eastern poison ivy", "Toxicodendron radicans", "trifoliate_leaf alternate_leaves",
    "Leaves consist of three leaflets. The middle one usually has a longer stalk than the two at its sides.",
    "Use zoom from a distance. Photograph the branching pattern and any hairy roots clinging to a trunk without touching the vine.", plant("toxicodendron-radicans"));
  example("Paintbrushes", "Texas paintbrush", "Castilleja indivisa", "showy_bracts_versus_true_petals",
    "Scarlet or orange-red bracts form a bright brush at the stem tip. The true flowers are narrow and partly hidden.",
    "Look between the colored bracts for the flower tubes. Include the narrow leaves farther down the stem.", "https://www.wildflower.org/plants/result.php?id_plant=CAIN13");
  example("Buttercups", "Creeping buttercup", "Ranunculus repens", "trifoliate_leaf mat_forming_creeping_habit",
    "Shiny yellow flowers rise above leaves divided into three lobed leaflets. The middle leaflet has its own stalk.",
    "Trace a horizontal runner along the ground. Look for a new set of roots and leaves where it touches down.", "https://kingcounty.gov/en/dept/dnrp/nature-recreation/environment-ecology-conservation/noxious-weeds/identification-control/creeping-buttercup");
  example("Yuccas", "Adam’s needle", "Yucca filamentosa", "rosette_growth_form bell_shaped_flower",
    "Stiff, sword-shaped leaves radiate from the base. Fine white threads curl away from their edges.",
    "Photograph a leaf margin against a dark background. In bloom, step back to show the tall stalk of nodding white bells.", plant("yucca-filamentosa"));
  example("Doves", "Mourning Dove", "Zenaida macroura", "bird_tail_pattern bird_wing_pattern",
    "A small head and long, pointed tail frame a plump body. Black spots mark the folded wings.",
    "Watch for a bird coming in to land. Its spread tail shows bright white tips on the outer feathers.", "https://www.allaboutbirds.org/guide/mourning_dove/overview");
  example("Cranesbills", "Wild geranium", "Geranium maculatum", "lobed_leaf palmate_veins number_of_petals",
    "Five pink to lavender petals have darker veins. The leaves are cut into deep, radiating lobes.",
    "Revisit a flower patch after the petals drop. Look for a slender beak projecting from the center of each developing fruit.", plant("geranium-maculatum"));
  example("Cottontails", "Eastern cottontail", "Sylvilagus floridanus", "mammal_tail mammal_ears",
    "Mottled brown fur blends into grass and brush. A short tail flashes white underneath as the rabbit bounds away.",
    "From the edge of cover, look for a rusty patch behind the ears. A side view shows ear length relative to the head.", "https://www.depts.ttu.edu/nsrl/mammals-of-texas-online-edition/Accounts_Lagomorpha/Sylvilagus_floridanus.php");
  example("Sunflowers", "Common sunflower", "Helianthus annuus", "daisy_like_composite_flower rough_sandpapery_leaf_surface",
    "A broad disk of tiny flowers sits inside a ring of yellow rays. The large, coarse leaves often have three prominent veins from the base.",
    "Photograph the back of a head to show the pointed green bracts. Include a few leaves and the rough stem.", plant("helianthus-annuus"));
  example("Docks", "Curly dock", "Rumex crispus", "wavy_margin rosette_growth_form",
    "Long, narrow leaves have strongly rippled edges. A tall stalk carries dense whorls of fruits that turn rusty brown.",
    "Look low on the plant for the longest leaves. A side view makes their curled margins stand out.", plant("rumex-crispus"));
  example("Admirals and painted ladies", "Red admiral", "Vanessa atalanta", "wing_spots_bands scaly_wings",
    "A red-orange stripe cuts across each dark forewing below a cluster of white spots. Another orange band follows the hindwing edge.",
    "Wait for a perched butterfly to open its wings. The patterned underside can conceal most of the bright bands.", "https://www.butterfliesandmoths.org/species/vanessa-atalanta");
  example("Blueberries and relatives", "Highbush blueberry", "Vaccinium corymbosum", "bell_shaped_flower berry_like_fruit",
    "Pale, urn-shaped flowers hang in clusters. Each ripening berry has a small crown at the end opposite the stalk.",
    "Aim at the tips of the berries to show the five-pointed crown. Include the shape and spacing of the leaves.", plant("vaccinium-corymbosum"));
  example("Poplars and aspens", "Quaking aspen", "Populus tremuloides", "round_leaf serrated_toothed_margin",
    "Nearly round leaves with fine teeth flutter on flattened stalks. Pale trunks often carry dark scars left by old branches.",
    "Watch the leaves in a light breeze. A close side view shows the narrow edge of the leaf stalk.", plant("populus-tremuloides"));
  example("Elms", "American elm", "Ulmus americana", "unequal_leaf_base double_toothed_margin",
    "One side of the leaf blade meets the stalk lower than the other. Large teeth along the edge carry smaller teeth of their own.",
    "Frame the whole leaf base, then zoom in on the series of straight side veins running toward the teeth.", plant("ulmus-americana"));
  example("Coneflowers and Susans", "Black-eyed Susan", "Rudbeckia hirta", "daisy_like_composite_flower rough_sandpapery_leaf_surface",
    "Golden rays spread around a raised, dark brown disk. Stiff hairs cover the stems and leaves.",
    "Try a side view with light behind the stem. It can show both the domed center and the fringe of hairs.", plant("rudbeckia-hirta"));
  example("House finches and relatives", "House Finch", "Haemorhous mexicanus", "conical_bill streaked_breast",
    "Brown streaks run down the flanks below a stout, curved bill. Adult males often have red on the forehead and upper chest.",
    "Check the sides of a colorful male. Brown streaks remain visible below the red. On a brown bird, look for a relatively plain face.", "https://www.allaboutbirds.org/guide/House_Finch/overview");
  example("Brittlegills", "Short-stemmed russula", "Russula brevipes", "gills_present cap_shape",
    "A broad, whitish cap with a depressed center sits on a short, thick stalk. Leaf litter often sticks to the top.",
    "Photograph the crowded gills and the cap edge. Several pale russulas look similar, so a genus identification can be a good stopping point.", "https://www.mushroomexpert.com/russula_brevipes.html");
  example("Trilliums", "Large-flowered trillium", "Trillium grandiflorum", "whorled_leaves number_of_petals",
    "A single large white flower rises above three broad, leaflike bracts. The three petals often turn pink with age.",
    "Take a side view to show the short stalk lifting the flower clear of the green whorl.", plant("trillium-grandiflorum"));
  example("Old World sparrows", "House Sparrow", "Passer domesticus", "conical_bill bird_face",
    "Look for a bulky head and stout bill. Males have a black bib and gray crown. Females have a pale stripe behind the eye.",
    "Compare birds in the same flock. Look for the combination of a plain chest and a strongly patterned brown back.", "https://www.allaboutbirds.org/guide/house_sparrow/");
  example("Rhododendrons and azaleas", "Great rhododendron", "Rhododendron maximum", "simple_leaf smooth_leaf_margin",
    "Long, leathery evergreen leaves cluster near the ends of woody branches. Rounded flower clusters range from white to pale pink.",
    "Look at the upper lobe of an open flower for small yellowish or greenish spots. Include a full leaf for scale.", plant("rhododendron-maximum"));
  example("Plantains", "Ribwort plantain", "Plantago lanceolata", "rosette_growth_form parallel_veins spike_flower_cluster",
    "Narrow leaves with strong lengthwise ribs form a low rosette. Slender bare stalks hold short, dark flower heads.",
    "Look for a pale ring of projecting stamens around the head. Its position changes as flowers open up the spike.", plant("plantago-lanceolata"));
  example("Greenbriers", "Roundleaf greenbrier", "Smilax rotundifolia", "tendril_climbing_habit round_leaf",
    "A climbing stem bears broad leaves with several curved veins starting near the base. Stout prickles often line the stem.",
    "Look for a pair of curling tendrils where a leaf stalk meets the vine. A close photo can show both tendrils and veins.", plant("smilax-rotundifolia"));
  example("Crows and ravens", "American Crow", "Corvus brachyrhynchos", "bird_tail_pattern bird_bill_length",
    "Black from bill to feet, this crow shows a broad fan at the end of its tail in flight.",
    "Watch several wingbeats and listen for a clear caw. A call recording is particularly useful where Fish Crows also occur.", "https://www.allaboutbirds.org/guide/American_Crow/overview");
  example("Bedstraws", "Cleavers", "Galium aparine", "whorled_leaves",
    "Look for star-shaped rings along the scrambling stem. Each ring includes two opposite leaves and several leaflike stipules.",
    "Photograph a whole ring, then zoom in on the hooked hairs covering the paired fruits.", plant("galium-aparine"));
  example("Ashes", "White ash", "Fraxinus americana", "opposite_leaves pinnately_compound_leaf winged_seed_samara",
    "Opposite twigs bear compound leaves, often with seven leaflets. The leaflet undersides are noticeably paler.",
    "Trace a whole leaf to its bud. In fruiting trees, look for hanging bunches of single winged fruits.", plant("fraxinus-americana"));
  example("Hickories", "Shagbark hickory", "Carya ovata", "tree_bark_texture pinnately_compound_leaf",
    "Long strips of gray bark lift away from the trunk at one or both ends. Leaves usually have five leaflets.",
    "Check the size of the last three leaflets against the smaller pair near the base. The bark is easiest to recognize on mature trees.", plant("carya-ovata"));
  example("Phacelias", "Lacy phacelia", "Phacelia tanacetifolia", "deeply_divided_leaf prominent_stamens",
    "Finely cut leaves grow below coiled clusters of lavender flowers. Long stamens give each cluster a feathery outline.",
    "Photograph a cluster from the side to show the curled tip with unopened buds and the open flowers farther back.", plant("phacelia-tanacetifolia"));
  example("Dandelions", "Common dandelion", "Taraxacum officinale", "rosette_growth_form lobed_leaf daisy_like_composite_flower",
    "A single yellow head sits on a leafless stalk. The toothed leaves form a low rosette, often with lobes angled back toward the base.",
    "Look under the yellow head for a row of green bracts bending downward. A whole-plant view helps distinguish branched lookalikes.", plant("taraxacum-officinale"));
  example("Ragweeds", "Common ragweed", "Ambrosia artemisiifolia", "deeply_divided_leaf spike_flower_cluster",
    "Deeply divided green leaves give the plant a lacy appearance. Rows of tiny greenish flower heads rise above them.",
    "Zoom in on the spike for nodding pollen-bearing heads. Look just below it for smaller flowers tucked into the leaf joints.", plant("ambrosia-artemisiifolia"));
  example("St. John’s worts", "Common St. John’s wort", "Hypericum perforatum", "opposite_leaves number_of_petals prominent_stamens",
    "Five bright yellow petals surround a dense spray of stamens. Small leaves grow in opposite pairs.",
    "Photograph a leaf against the light. Tiny translucent glands appear as pinpricks across the blade.", plant("hypericum-perforatum"));
  example("Chollas", "Tree cholla", "Cylindropuntia imbricata", "cactus_stems",
    "Cylindrical joints branch from an upright woody trunk. Raised knobs along the green stems carry clusters of spines.",
    "Use a distant side view to show the branching outline. Look for yellow fruits that can remain at the tips after flowering.", "https://www.wildflower.org/plants/result.php?id_plant=cyimi");
  example("Barberries", "Japanese barberry", "Berberis thunbergii", "smooth_leaf_margin berry_like_fruit",
    "Small, spoon-shaped leaves grow in clusters along slender branches. Oval red fruits often persist after the leaves fall.",
    "Zoom in on the base of a leaf cluster. Look for a single sharp spine and check whether the leaf edges are smooth.", plant("berberis-thunbergii"));
  example("Crowned sparrows", "White-crowned Sparrow", "Zonotrichia leucophrys", "bird_face conical_bill",
    "Bold black and white stripes run lengthwise over an adult’s head. Younger birds have a similar pattern in brown and tan.",
    "Look for a pale bill above a relatively plain gray chest. A slightly raised angle reveals the central crown stripe.", "https://www.allaboutbirds.org/guide/White-crowned_Sparrow");
  example("Grapes", "Riverbank grape", "Vitis riparia", "tendril_climbing_habit palmate_veins serrated_toothed_margin",
    "Large toothed leaves have several veins fanning out from the stalk. Forked tendrils often grow across the stem from a leaf.",
    "Include the full junction of leaf, tendril and stem. A backlit leaf shows the long, sharply pointed teeth.", plant("vitis-riparia"));
  example("Spur-throated grasshoppers", "Differential grasshopper", "Melanoplus differentialis", "jumping_hind_legs body_color_pattern",
    "A row of bold black chevrons crosses the thick upper section of each hind leg. Body color ranges from green to brown.",
    "Photograph the insect squarely from the side so that the entire row of marks is visible on one leg.", "https://mdc.mo.gov/discover-nature/field-guide/differential-grasshopper");
  example("Bittercresses", "Hairy bittercress", "Cardamine hirsuta", "rosette_growth_form pinnately_compound_leaf",
    "Small, rounded leaflets form a low rosette. Narrow upright pods can reach above the tiny white flowers.",
    "Look for a larger terminal leaflet and take a close view into a flower. Four stamens are a useful clue.", plant("cardamine-hirsuta"));

  // Nationwide expansion. Keep each teaching example tied to its family and guide.
  example("Cinquefoils", "Mock strawberry", "Potentilla indica", "trifoliate_leaf serrated_toothed_margin yellow_five",
    "A yellow flower rises above three toothed leaflets. Red fruits stand upright.",
    "Try a side view of the leafy collar below a fruit.", "https://plants.ces.ncsu.edu/plants/potentilla-indica/", "Rosaceae");
  example("Woodbines", "Virginia creeper", "Parthenocissus quinquefolia", "palmately_compound_leaf tendril_climbing_habit",
    "Five leaflets spread from one point like fingers on a hand.",
    "Look for little adhesive disks at the ends of the tendrils.", "https://plants.ces.ncsu.edu/plants/parthenocissus-quinquefolia/", "Vitaceae");
  example("Goldfinches and siskins", "American goldfinch", "Spinus tristis", "conical_bill bird_wing_pattern",
    "A breeding male wears a black forehead patch above a bright yellow body.",
    "Check for pale bars on dark wings even when the body turns drab.", "https://www.allaboutbirds.org/guide/American_Goldfinch/id", "Fringillidae");
  example("Yarrows", "Common yarrow", "Achillea millefolium", "deeply_divided_leaf alternate_leaves",
    "Dozens of tiny flower heads form a nearly level landing platform.",
    "Zoom in on one leaf to see how the fine segments divide again.", "https://plants.ces.ncsu.edu/plants/achillea-millefolium/", "Asteraceae");
  example("Baccharis shrubs", "Groundsel tree", "Baccharis halimifolia", "alternate_leaves simple_leaf",
    "Broad teeth often occupy just the outer half of a leaf.",
    "In fall, look for white seed plumes covering female shrubs.", "https://plants.ces.ncsu.edu/plants/baccharis-halimifolia/", "Asteraceae");
  example("Vervains", "Blue vervain", "Verbena hastata", "opposite_leaves spike_flower_cluster serrated_toothed_margin",
    "Thin flower spikes branch like the arms of a candelabrum.",
    "Find the narrow ring of open purple flowers partway up each spike.", "https://plants.ces.ncsu.edu/plants/verbena-hastata/", "Verbenaceae");
  example("Irises", "Yellow flag iris", "Iris pseudacorus", "linear_leaf parallel_veins",
    "Yellow outer flower parts bend down around three upright inner ones.",
    "Include the fan of overlapping sword blades below the blooms.", "https://plants.ces.ncsu.edu/plants/iris-pseudacorus/", "Iridaceae");
  example("Onions and garlics", "Wild garlic", "Allium vineale", "linear_leaf umbel_flower_cluster",
    "A globe of small bulbs can sprout green curls high above the narrow leaves.",
    "Frame the bulb cluster and the papery wrapper beside it.", "https://plants.ces.ncsu.edu/plants/allium-vineale/", "Amaryllidaceae");
  example("False Solomon’s seals", "False Solomon’s seal", "Maianthemum racemosum", "alternate_leaves parallel_veins panicle_flower_cluster",
    "Leaves step along an arching stem that ends in a plume of small white flowers.",
    "Trace the veins as they curve toward the leaf tip.", "https://plants.ces.ncsu.edu/plants/maianthemum-racemosum/", "Asparagaceae");
  example("Thoroughworts", "Late boneset", "Eupatorium serotinum", "opposite_leaves serrated_toothed_margin",
    "Flat sprays of fuzzy white heads rise above pairs of pointed leaves.",
    "Check a lower leaf for three strong veins starting near its base.", "https://mdc.mo.gov/discover-nature/field-guide/late-boneset-late-flowering-thoroughwort", "Asteraceae");
  example("Elders", "American elderberry", "Sambucus canadensis", "opposite_leaves pinnately_compound_leaf berry_like_fruit",
    "Broad clusters of dark fruit droop from a shrub with paired compound leaves.",
    "Count leaflets along one stalk, then find the matching stalk opposite it.", "https://plants.ces.ncsu.edu/plants/sambucus-canadensis/", "Viburnaceae");
  example("Currants and gooseberries", "Red flowering currant", "Ribes sanguineum", "lobed_leaf raceme_flower_cluster",
    "Dangling strings of pink flowers hang below rounded, shallowly lobed leaves.",
    "Look into a flower for the tiny petals inside the larger colored sepals.", "https://plants.ces.ncsu.edu/plants/ribes-sanguineum/", "Grossulariaceae");
  example("Speedwells", "Persian speedwell", "Veronica persica", "serrated_toothed_margin simple_leaf",
    "Three blue lobes and a paler lower lobe surround a white center.",
    "Look for one long flower stalk emerging beside a leaf.", "https://plants.ces.ncsu.edu/plants/veronica-persica/", "Plantaginaceae");
  example("Phloxes", "Woodland phlox", "Phlox divaricata", "opposite_leaves tubular_flower blue_five",
    "Five spreading lobes hide a slender flower tube when seen head-on.",
    "Take a second picture from the side to show the length of the tube.", "https://plants.ces.ncsu.edu/plants/phlox-divaricata/", "Polemoniaceae");
  example("Loosestrifes", "Scarlet pimpernel", "Lysimachia arvensis", "opposite_leaves simple_leaf",
    "Small orange or blue flowers sit on thin stalks above paired oval leaves.",
    "Look for paired leaves sitting directly on the stem without stalks.", "https://mdc.mo.gov/discover-nature/field-guide/scarlet-pimpernel-poor-mans-weatherglass", "Primulaceae");
  example("Garter and ribbon snakes", "Common garter snake", "Thamnophis sirtalis", "keeled_scales snake_stripe",
    "Many have three pale lines running the length of a checkered body.",
    "Use zoom to follow the center stripe from neck toward tail.", "https://animaldiversity.org/accounts/Thamnophis_sirtalis/", "Colubridae");
  example("Jumping spiders", "Bold jumping spider", "Phidippus audax", "spider_eyes spider_jump",
    "Two large eyes face forward above mouthparts that can flash metallic green.",
    "Check the back for a large pale or orange spot and two smaller ones.", "https://animaldiversity.org/accounts/Phidippus_audax/", "Salticidae");
  example("Spring beauties", "Virginia spring beauty", "Claytonia virginica", "opposite_leaves linear_leaf",
    "Five pale petals carry fine pink veins toward the flower center.",
    "Include the pair of narrow leaves below the flowers.", "https://plants.ces.ncsu.edu/plants/claytonia-virginica/", "Montiaceae");
  example("Mockingbirds", "Northern mockingbird", "Mimus polyglottos", "bird_tail_pattern bird_wing_pattern",
    "A gray bird with a long tail flashes large white patches in flight.",
    "Watch for white along both outer edges of the spread tail.", "https://www.allaboutbirds.org/guide/Northern_Mockingbird/id", "Mimidae");
  example("Small egrets", "Snowy egret", "Egretta thula", "bird_neck bird_bill_length egret_foot",
    "On an adult, bright yellow feet contrast sharply with black legs.",
    "Watch a walking bird lift a foot clear of the water.", "https://www.allaboutbirds.org/guide/Snowy_Egret/id", "Ardeidae");
  example("Grackles", "Common grackle", "Quiscalus quiscula", "bird_tail_pattern bird_face",
    "Pale eyes stand out against the glossy dark heads of adults.",
    "Watch the long tail fold into a shallow keel during flight.", "https://www.allaboutbirds.org/guide/Common_Grackle/id", "Icteridae");
  example("Mulleins", "Common mullein", "Verbascum thapsus", "rosette_growth_form spike_flower_cluster",
    "A thick wand of yellow flowers rises from a circle of woolly leaves.",
    "Look for leaf bases extending down the flowering stem like wings.", "https://plants.ces.ncsu.edu/plants/verbascum-thapsus/", "Scrophulariaceae");
  example("Skimmer dragonflies", "Widow skimmer", "Libellula luctuosa", "dragonfly_wings_held_open wing_spots_bands",
    "All four wings have large dark patches next to the body.",
    "In mature males, look for a second band of milky white farther out.", "https://www.nps.gov/miss/learn/nature/widowskimmer.htm", "Libellulidae");
  example("Large carpenter bees", "Eastern carpenter bee", "Xylocopa virginica", "hairy_body bee_shine",
    "A thick coat of yellow hair ends abruptly at a shiny black abdomen.",
    "Look down on the bee as it lands to see the smooth central patch.", "https://animaldiversity.org/accounts/Xylocopa_virginica/", "Apidae");
  example("Treefrogs", "American green treefrog", "Dryophytes cinereus", "frog_ear toe_pads",
    "A pale stripe often runs from the lip along a smooth green flank. Older guides call this frog Hyla cinerea.",
    "Photograph the tips of the toes against a window or leaf.", "https://animaldiversity.org/accounts/Hyla_cinerea/", "Hylidae");
  example("Sweetclovers", "Yellow sweetclover", "Melilotus officinalis", "trifoliate_leaf raceme_flower_cluster pea_shaped_flower",
    "Small yellow flowers line long, slender wands above three-part leaves.",
    "Look for a short stalk on the middle leaflet.", "https://plants.ces.ncsu.edu/plants/melilotus-officinalis/", "Fabaceae");
  example("Morning glories", "Wild potato vine", "Ipomoea pandurata", "heart_shaped_leaf funnel_bloom",
    "A wine-colored throat sits deep inside a broad white funnel.",
    "Follow the twining stem to an unbroken heart-shaped leaf.", "https://plants.ces.ncsu.edu/plants/ipomoea-pandurata/", "Convolvulaceae");
  example("False turkey tails", "Crowded parchment", "Stereum complicatum", "shelf_bracket_fungus_form smooth_shelf",
    "Thin orange-brown fans overlap in rippled rows along fallen branches.",
    "Use side light to check the underside. It can wrinkle but lacks the tiny pores of turkey tail.", "https://www.mushroomexpert.com/stereum_complicatum.html", "Stereaceae");
  example("Song and swamp sparrows", "Song sparrow", "Melospiza melodia", "conical_bill streaked_breast",
    "Coarse streaks often gather into one dark spot in the middle of the breast.",
    "Include the heavy dark stripes framing the pale throat.", "https://www.allaboutbirds.org/guide/Song_Sparrow/id", "Passerellidae");
  example("Juncos", "Dark-eyed junco", "Junco hyemalis", "conical_bill bird_tail_pattern",
    "A pale pink bill and white outer tail feathers unite several different color forms.",
    "Watch the tail flash white as the bird leaves the ground.", "https://www.allaboutbirds.org/guide/Dark-eyed_Junco/id", "Passerellidae");
  example("Sliders", "Pond slider", "Trachemys scripta", "turtle_shell slider_patch",
    "Red-eared sliders usually have a red streak behind each eye. It can be hard to see on older, darker males.",
    "Other pond sliders can lack the red mark. Use zoom to check the head and neck stripes.", "https://animaldiversity.org/accounts/Trachemys_scripta/", "Emydidae");
  example("Dancer damselflies", "Powdered dancer", "Argia moesta", "elongated_abdomen folded_wings",
    "Mature males look dusted with pale blue-gray powder from shoulder to tail.",
    "Check how high the perched insect holds its wings above its back.", "https://dnr.illinois.gov/education/wildaboutpages/wildaboutinvertebrates/wildaboutdamselflies/family-coenagrionidae/wadfpowdereddancer.html", "Coenagrionidae");
  example("Red-headed woodpeckers and relatives", "Red-bellied woodpecker", "Melanerpes carolinus", "bird_wing_pattern bird_face",
    "Look for narrow black and white bars across the back. Adults have a bright red nape.",
    "Watch the bird turn to see whether red extends across the crown.", "https://www.allaboutbirds.org/guide/Red-bellied_Woodpecker/id", "Picidae");
  example("Bee balms", "Wild bergamot", "Monarda fistulosa", "opposite_leaves tubular_flower",
    "A shaggy crown of lavender tubes opens above paired toothed leaves.",
    "Frame one curved flower from the side to see its extended stamens.", "https://plants.ces.ncsu.edu/plants/monarda-fistulosa/", "Lamiaceae");
  example("Creosote bushes", "Creosote bush", "Larrea tridentata", "opposite_leaves yellow_five",
    "Each tiny glossy leaf divides into two leaflets angled like open book covers.",
    "Look among the yellow blooms for fuzzy white fruits.", "https://plants.ces.ncsu.edu/plants/larrea-tridentata/", "Zygophyllaceae");
  example("Carpenter ants", "Black carpenter ant", "Camponotus pennsylvanicus", "elbowed_antennae wasp_waist",
    "Golden hairs catch the light on the rear of a large black worker.",
    "Use a side view to check the even curve of the middle body section.", "https://animaldiversity.org/accounts/Camponotus_pennsylvanicus/", "Formicidae");
  example("Western newts", "California newt", "Taricha torosa", "salamander_tail grainy_skin",
    "On land, look for a bumpy brown back, orange belly and pale lower eyelids. Breeding males develop smoother skin in water.",
    "Use a distant side view to show the eyelid and the tail together.", "https://animaldiversity.org/accounts/Taricha_torosa/", "Salamandridae");
  example("Birches", "River birch", "Betula nigra", "double_toothed_margin tree_bark_texture catkin",
    "Curling papery bark on young trunks reveals patches of salmon and cream.",
    "Look for diamond-shaped leaves with small teeth along larger ones.", "https://plants.ces.ncsu.edu/plants/betula-nigra/", "Betulaceae");
  example("Beggarticks", "White beggarticks", "Bidens alba", "opposite_leaves daisy_like_composite_flower",
    "A handful of broad white rays surrounds a yellow disk.",
    "Look for dark narrow fruits bearing a pair of sharp barbs.", "https://www.nparks.gov.sg/florafaunaweb/flora/3/6/3616", "Asteraceae");
  example("Vetches", "Common vetch", "Vicia sativa", "pinnately_compound_leaf pea_shaped_flower pod_legume",
    "A pink-purple flower sits close to the base of a leaf made of paired leaflets.",
    "Follow the central stalk beyond the last pair to find a tendril.", "https://plants.ces.ncsu.edu/plants/vicia-sativa/", "Fabaceae");
  example("Phoebes", "Eastern phoebe", "Sayornis phoebe", "flat_flycatcher_bill bird_tail_pattern",
    "A dark cap blends into a gray back above a much paler belly.",
    "Watch for repeated downward dips of the tail between short flights.", "https://www.allaboutbirds.org/guide/Eastern_Phoebe/id", "Tyrannidae");
  example("Shield ferns", "Christmas fern", "Polystichum acrostichoides", "fern_frond",
    "Each glossy leaflet has a little upward-pointing ear near its base.",
    "Compare the narrow fertile leaflets near the tip with the broader ones below.", "https://plants.ces.ncsu.edu/plants/polystichum-acrostichoides/", "Dryopteridaceae");
  example("Pokeweeds", "American pokeweed", "Phytolacca americana", "alternate_leaves berry_like_fruit raceme_flower_cluster",
    "Dark purple berries hang in long strings on vivid pink stems.",
    "Include both the red fruit stalk and a full smooth-edged leaf.", "https://plants.ces.ncsu.edu/plants/phytolacca-americana/", "Phytolaccaceae");
  example("Jewelweeds", "Spotted jewelweed", "Impatiens capensis", "alternate_leaves serrated_toothed_margin flower_spur",
    "Orange flowers dangle like small bags with a curled spur behind them.",
    "Look under the leaf canopy for darker speckles inside the opening.", "https://plants.ces.ncsu.edu/plants/impatiens-capensis/", "Balsaminaceae");
  example("Privets", "Chinese privet", "Ligustrum sinense", "opposite_leaves panicle_flower_cluster berry_like_fruit",
    "Small paired leaves frame dense sprays of white flowers or dark fruit.",
    "Check the underside of a young twig for fine hairs.", "https://plants.ces.ncsu.edu/plants/ligustrum-sinense/", "Oleaceae");
  example("Magnolias", "Southern magnolia", "Magnolia grandiflora", "alternate_leaves smooth_leaf_margin prominent_stamens",
    "Huge white flowers surround a stout cone of tightly packed floral parts.",
    "Look for a rusty felted surface on the underside of mature leaves.", "https://plants.ces.ncsu.edu/plants/magnolia-grandiflora/", "Magnoliaceae");
  example("Crescents", "Pearl crescent", "Phyciodes tharos", "scaly_wings wing_spots_bands",
    "Fine black lines divide the orange upper wings into many small windows.",
    "Check the underside of the hindwing for a pale crescent in a darker patch.", "https://animaldiversity.org/accounts/Phyciodes_tharos/", "Nymphalidae");
  example("Marsh blackbirds", "Red-winged blackbird", "Agelaius phoeniceus", "shoulder_patch pointed_bill",
    "A displaying male lifts bright red shoulder patches edged with yellow.",
    "Watch the shoulder as the wing folds. Most of the red may disappear.", "https://www.allaboutbirds.org/guide/Red-winged_Blackbird/id", "Icteridae");
  example("Lobelias", "Cardinal flower", "Lobelia cardinalis", "alternate_leaves tubular_flower raceme_flower_cluster",
    "Tall red flower spikes draw the eye along damp streambanks.",
    "Count two narrow upper lobes and three spreading lower ones on a single bloom.", "https://plants.ces.ncsu.edu/plants/lobelia-cardinalis/", "Campanulaceae");
  example("Dead-nettles", "Purple dead-nettle", "Lamium purpureum", "opposite_leaves tubular_flower serrated_toothed_margin",
    "Crowded upper leaves often turn purple around tiny pink hoods.",
    "Check for short leaf stalks even on the uppermost pairs.", "https://plants.ces.ncsu.edu/plants/lamium-purpureum/", "Lamiaceae");
  example("Flatsedges", "Straw-colored flatsedge", "Cyperus strigosus", "linear_leaf spikelet_arrangement",
    "Straw-colored spikelets point outward like the bristles of a bottle brush.",
    "Show the long leaflike bracts radiating beneath the entire cluster.", "https://harvest.cals.ncsu.edu/plantguidedb/index.cfm?ViewPlantID=10600", "Cyperaceae");
  example("Campions", "White campion", "Silene latifolia", "opposite_leaves notched_petals",
    "Each of five white petals splits deeply enough to look like two.",
    "Photograph the striped green tube holding the petals together.", "https://www.minnesotawildflowers.info/flower/white-campion", "Caryophyllaceae");
  example("California lilacs", "Blueblossom", "Ceanothus thyrsiflorus", "alternate_leaves simple_leaf",
    "A cloud of powder blue resolves into hundreds of tiny flowers.",
    "Look at the underside of a leaf for three veins rising together from its base.", "https://plants.ces.ncsu.edu/plants/ceanothus-thyrsiflorus/", "Rhamnaceae");
  example("Spruces", "Norway spruce", "Picea abies", "cone single_needles",
    "Long hanging cones and drooping side branchlets give the tree a layered outline.",
    "Zoom in on the woody pegs beneath individual needles.", "https://plants.ces.ncsu.edu/plants/picea-abies/", "Pinaceae");
  example("Clematis vines", "Sweet autumn clematis", "Clematis terniflora", "opposite_leaves compound_leaf smooth_leaf_margin",
    "A climbing mass of small white stars gives way to feathery seed heads.",
    "Look for smooth edges on most mature leaflets.", "https://plants.ces.ncsu.edu/plants/clematis-terniflora/", "Ranunculaceae");
  example("Chickadees", "Black-capped chickadee", "Poecile atricapillus", "black_bib",
    "A black cap and bib frame a clean white cheek.",
    "Check a folded wing for pale feather edges against the gray back.", "https://www.allaboutbirds.org/guide/Black-capped_Chickadee/id", "Paridae");
  example("Spindle trees", "Winged burning bush", "Euonymus alatus", "opposite_leaves serrated_toothed_margin tree_bark_texture",
    "Flat corky ridges often run lengthwise along young twigs.",
    "Look along a twig from its tip to see the wings project on several sides.", "https://plants.ces.ncsu.edu/plants/euonymus-alatus/", "Celastraceae");
  example("Manzanitas", "Common bearberry", "Arctostaphylos uva-ursi", "mat_forming_creeping_habit bell_shaped_flower berry_like_fruit",
    "Trailing woody stems carry small paddle-shaped leaves and pink urns.",
    "Follow one stem along the ground to its cluster of red fruits.", "https://plants.ces.ncsu.edu/plants/arctostaphylos-uva-ursi/", "Ericaceae");
  example("Hedgehog cacti", "Engelmann’s hedgehog cactus", "Echinocereus engelmannii", "ribbed_cactus prominent_stamens",
    "Several stout spiny cylinders cluster together beneath large magenta flowers.",
    "Zoom into a bloom for a green star surrounded by yellow stamens.", "https://www.wildflower.org/plants/result.php?id_plant=ECEN", "Cactaceae");
  example("Snakeroots", "White snakeroot", "Ageratina altissima", "opposite_leaves serrated_toothed_margin",
    "Loose clusters of white tufts spread above triangular, sharply toothed leaves.",
    "Trace three prominent veins from the base of a broad leaf.", "https://plants.ces.ncsu.edu/plants/ageratina-altissima/", "Asteraceae");
  example("Mulberries", "White mulberry", "Morus alba", "alternate_leaves serrated_toothed_margin lobed_leaf",
    "Lobed and unlobed leaves can share one twig. Bumpy fruits may ripen white or dark.",
    "Find a glossy leaf and trace the main veins back to its base.", "https://plants.ces.ncsu.edu/plants/morus-alba/", "Moraceae");
  example("Ragworts", "Golden ragwort", "Packera aurea", "heart_shaped_leaf daisy_like_composite_flower",
    "Yellow heads rise above a patch of rounded, heart-based leaves.",
    "Compare a basal leaf with the deeply cut leaves higher up.", "https://plants.ces.ncsu.edu/plants/packera-aurea/", "Asteraceae");
  example("Rose mallows", "Rose of Sharon", "Hibiscus syriacus", "alternate_leaves lobed_leaf prominent_stamens",
    "A column dusted with pollen projects from a broad five-petaled flower.",
    "Look at the split tips above the column and the leaf shape below.", "https://plants.ces.ncsu.edu/plants/hibiscus-syriacus/", "Malvaceae");
  example("Longwing butterflies", "Gulf fritillary", "Dione vanillae", "scaly_wings wing_spots_bands",
    "The wings flash orange above. When they close, look for large silvery spots underneath.",
    "Try for the underside as it pauses on a flower.", "https://pmc.ncbi.nlm.nih.gov/articles/PMC8481520/", "Nymphalidae");
  example("Turkeys", "Wild turkey", "Meleagris gallopavo", "bird_tail_pattern bird_face",
    "A small bare head tops a broad body covered in overlapping bronze feathers.",
    "Watch the tail open and look for a dark band near its edge.", "https://www.allaboutbirds.org/guide/Wild_Turkey/id", "Phasianidae");
  example("Leaf-footed bugs", "Western conifer seed bug", "Leptoglossus occidentalis", "leaf_legs antennae_length",
    "A pale zigzag crosses folded brown wings above expanded hind legs.",
    "Try a view from above with both rear legs visible.", "https://extension.psu.edu/western-conifer-seed-bug", "Coreidae");
  example("Cormorants", "Double-crested cormorant", "Nannopterum auritum", "bird_neck hooked_bill",
    "A long neck ends in orange facial skin and a bill that hooks down at the tip.",
    "Check for the kink in the neck of a swimming bird.", "https://www.allaboutbirds.org/guide/Double-crested_Cormorant/id", "Phalacrocoracidae");
  example("Buckeyes", "Red buckeye", "Aesculus pavia", "opposite_leaves palmately_compound_leaf tubular_flower",
    "Five leaflets usually fan out beneath an upright cluster of red tubes.",
    "Look for a second fan attached across the twig.", "https://plants.ces.ncsu.edu/plants/aesculus-pavia/", "Sapindaceae");
  example("Columbines", "Eastern red columbine", "Aquilegia canadensis", "flower_spur prominent_stamens",
    "Five red spurs point up while a yellow skirt opens toward the ground.",
    "Look up into a nodding flower to see dangling stamens.", "https://plants.ces.ncsu.edu/plants/aquilegia-canadensis/", "Ranunculaceae");
  example("Milkvetches", "Ocean locoweed", "Astragalus trichopodus", "pinnately_compound_leaf pea_shaped_flower pod_legume",
    "Pale pea flowers give way to inflated pods grouped on an upright stalk.",
    "Look for a hanging, balloon-like pod. In the variety shown in the guide, the pod stays closed at maturity.", "https://www.smmflowers.org/mobile/ANF-descriptions/Astragalus_trichopodus_lonchus_UCLA_SantaMonicas.pdf#page=2", "Fabaceae");
  example("Crownbeards", "Wingstem", "Verbesina alternifolia", "alternate_leaves daisy_like_composite_flower",
    "Sparse yellow rays hang from a projecting center above a stem with green ridges.",
    "Trace a leaf base downward to see the flat wing it forms.", "https://plants.ces.ncsu.edu/plants/verbesina-alternifolia/", "Asteraceae");
  example("Hackberries", "Common hackberry", "Celtis occidentalis", "unequal_leaf_base tree_bark_texture berry_like_fruit",
    "Corky warts and ridges interrupt otherwise gray bark.",
    "Compare the two sides of the leaf base and look for a single round fruit.", "https://plants.ces.ncsu.edu/plants/celtis-occidentalis/", "Cannabaceae");
  example("Rushes", "Soft rush", "Juncus effusus", "rush_spray",
    "A spray of tiny brown flowers seems to burst out of the side of a round green stem.",
    "Show the long bract continuing above the flower cluster.", "https://plants.ces.ncsu.edu/plants/juncus-effusus/", "Juncaceae");
  example("Larkspurs", "Dwarf larkspur", "Delphinium tricorne", "deeply_divided_leaf flower_spur",
    "A single spur extends behind each blue-purple bloom above deeply cut leaves.",
    "Take a side view so the upper spur clears the petals.", "https://plants.ces.ncsu.edu/plants/delphinium-tricorne/", "Ranunculaceae");
  example("Admirals and viceroys", "Viceroy", "Limenitis archippus", "scaly_wings wing_spots_bands viceroy_line",
    "A curved black line cuts across the veins of each orange hindwing.",
    "Check both hindwings before comparing it with a monarch.", "https://animaldiversity.org/accounts/Limenitis_archippus/", "Nymphalidae");
  example("Brome grasses", "Cheatgrass", "Bromus tectorum", "linear_leaf spikelet_arrangement panicle_flower_cluster",
    "Long bristles trail from drooping spikelets in a loose, nodding head.",
    "Frame the whole head against the sky to show the branches.", "https://www.fs.usda.gov/pnw/pubs/pnw_gtr817.pdf#page=77", "Poaceae");
  example("Spiderworts", "Ohio spiderwort", "Tradescantia ohiensis", "linear_leaf parallel_veins three_petals",
    "Three blue petals surround bright yellow anthers on fuzzy filaments.",
    "Visit in the morning when fresh flowers have opened above the folded buds.", "https://plants.ces.ncsu.edu/plants/tradescantia-ohiensis/", "Commelinaceae");
  example("Carrots", "Wild carrot", "Daucus carota", "deeply_divided_leaf umbel_flower_cluster",
    "Small white flower clusters form a broad lace disk, sometimes with a dark center.",
    "Photograph the forked leafy bracts from below without handling the plant.", "https://plants.ces.ncsu.edu/plants/daucus-carota/", "Apiaceae");
  example("Blue-eyed grasses", "Narrowleaf blue-eyed grass", "Sisyrinchium angustifolium", "linear_leaf parallel_veins",
    "A tiny six-pointed violet star with a yellow eye sits above grasslike leaves.",
    "Look for a small point at the end of each blue segment.", "https://plants.ces.ncsu.edu/plants/sisyrinchium-angustifolium/", "Iridaceae");
  example("Buckeye butterflies", "Common buckeye", "Junonia coenia", "scaly_wings wing_spots_bands wing_eyes",
    "Large eyespots and orange bars stand out on warm brown wings.",
    "Watch a basking butterfly open its wings to reveal two unequal hindwing eyespots.", "https://animaldiversity.org/accounts/Junonia_coenia/", "Nymphalidae");
  example("Pigeons", "Rock pigeon", "Columba livia", "bird_wing_pattern bird_neck",
    "The familiar gray form has two black wing bars and a neck with green and purple sheen.",
    "Watch departing flocks for a dark tail band and contrasting rump.", "https://www.allaboutbirds.org/guide/Rock_Pigeon/id", "Columbidae");
  example("Bonnets", "Orange mycena", "Mycena leana", "cap_shape gills_present",
    "Look for clusters of small orange bells on decaying hardwood. Some guides spell the name Mycena leaiana.",
    "Look under a cap for a bright orange edge on each paler gill.", "https://www.mushroomexpert.com/mycena_leaiana.html", "Mycenaceae");
  example("Mariposa lilies", "White globe lily", "Calochortus albus", "linear_leaf parallel_veins three_petals",
    "White petals curve inward to make a hanging globe with three narrow outer sepals.",
    "Use a low angle to see the fringe of hairs inside the flower.", "https://www.calflora.org/app/taxon?crn=1264", "Liliaceae");
  example("Writing spiders", "Yellow garden spider", "Argiope aurantia", "orb_web zigzag_silk",
    "A long black abdomen with bold yellow patches hangs head down in a circular web.",
    "Look for a thick zigzag of white silk near the center.", "https://animaldiversity.org/accounts/Argiope_aurantia/", "Araneidae");
  example("Beeches", "American beech", "Fagus grandifolia", "alternate_leaves pinnate_veins serrated_toothed_margin",
    "Straight side veins each end in a tooth above smooth gray bark.",
    "In winter, check twigs for long, slender copper-colored buds.", "https://plants.ces.ncsu.edu/plants/fagus-grandifolia/", "Fagaceae");
  example("Turkey vultures", "Turkey vulture", "Cathartes aura", "hooked_bill vulture_edge",
    "Two-toned wings rock in a shallow V as this dark bird glides.",
    "Look up at the silvery flight feathers along the entire trailing edge.", "https://www.allaboutbirds.org/guide/Turkey_Vulture/id", "Cathartidae");
  example("Knapweeds", "Spotted knapweed", "Centaurea stoebe", "deeply_divided_leaf alternate_leaves",
    "Black-tipped bracts make a spotted basket beneath a tuft of pink florets.",
    "Photograph a fresh flower head from the side to show the fringed scales.", "https://www.minnesotawildflowers.info/flower/spotted-knapweed", "Asteraceae");
  example("Bluet damselflies", "Familiar bluet", "Enallagma civile", "elongated_abdomen folded_wings",
    "A blue male has black bands along the abdomen and a blue patch near the tip.",
    "Use a close side view of the terminal segments to compare similar bluets.", "https://dnr.illinois.gov/education/wildaboutpages/wildaboutinvertebrates/wildaboutdamselflies/family-coenagrionidae/wadffamiliarbluet.html", "Coenagrionidae");
  example("Giant cacti", "Saguaro", "Carnegiea gigantea", "ribbed_cactus",
    "Deep vertical pleats run along a giant trunk that may carry several upturned arms.",
    "Check the tips for a crown of white blooms or red fruits.", "https://www.nps.gov/articles/saguaro-cactus-facts.htm", "Cactaceae");
  example("Walnuts", "Black walnut", "Juglans nigra", "alternate_leaves pinnately_compound_leaf",
    "Long leaves have many narrow toothed leaflets and often a tiny or missing end leaflet.",
    "Look for round green husks under the canopy and include a complete leaf.", "https://plants.ces.ncsu.edu/plants/juglans-nigra/", "Juglandaceae");
  example("Wolves and coyotes", "Coyote", "Canis latrans", "mammal_ears mammal_tail",
    "A narrow muzzle and tall triangular ears give the face a sharp outline.",
    "Watch from a distance for the bushy tail hanging low as the animal trots.", "https://animaldiversity.org/accounts/Canis_latrans/", "Canidae");
  example("Raccoons", "Northern raccoon", "Procyon lotor", "mammal_tail mammal_ears",
    "A black mask spans both eyes above a pointed pale muzzle.",
    "Check the alternating dark and light rings along the tail.", "https://animaldiversity.org/accounts/Procyon_lotor/", "Procyonidae");
  example("Sandpipers", "Sanderling", "Calidris alba", "bird_bill_length bird_wing_pattern",
    "A compact pale shorebird in winter runs on black legs at the edge of the surf.",
    "Watch a retreating wave for birds racing out to probe wet sand.", "https://www.allaboutbirds.org/guide/Sanderling/id", "Scolopacidae");
  example("Horsetails", "Field horsetail", "Equisetum arvense", "horsetail_sheath whorled_leaves",
    "Green summer stems carry tiers of fine branches like little umbrellas.",
    "Zoom in on a joint. The tiny leaves form a sheath with dark teeth. The long green spokes are branches.", "https://plants.ces.ncsu.edu/plants/equisetum-arvense/", "Equisetaceae");
  example("California poppies", "California poppy", "Eschscholzia californica", "deeply_divided_leaf number_of_petals",
    "Four silky orange or yellow petals rise from finely divided blue-green foliage.",
    "Look below an open flower for a circular rim around the stalk.", "https://plants.ces.ncsu.edu/plants/eschscholzia-californica/", "Papaveraceae");
  example("Meadowsweets", "White meadowsweet", "Spiraea alba", "alternate_leaves serrated_toothed_margin panicle_flower_cluster",
    "A tapering plume of tiny white flowers stands above narrow toothed leaves.",
    "Zoom in on one bloom for a ring of stamens around five petals.", "https://plants.ces.ncsu.edu/plants/spiraea-alba/", "Rosaceae");
  example("Chorus frogs", "Spring peeper", "Pseudacris crucifer", "toe_pads back_cross",
    "A dark X often crosses the tan back of this tiny frog.",
    "Compare the crossing lines with the dark stripe running through the eye.", "https://animaldiversity.org/accounts/Pseudacris_crucifer/", "Hylidae");
  example("Avens", "White avens", "Geum canadense", "alternate_leaves white_five",
    "Five white petals alternate with pointed green sepals on a slender branching stem.",
    "Look at the top of the plant for round burrs full of hooked tips.", "https://plants.ces.ncsu.edu/plants/geum-canadense/", "Rosaceae");
  example("Sowthistles", "Prickly sowthistle", "Sonchus asper", "spiny_margin alternate_leaves rosette_growth_form",
    "Glossy prickly leaves curl around a stalk topped by small yellow flower heads.",
    "Photograph the rounded ears that clasp the stem at each leaf base.", "https://plants.ces.ncsu.edu/plants/sonchus-asper/", "Asteraceae");
  example("Flower flies", "Margined calligrapher", "Toxomerus marginatus", "fly_halteres body_color_pattern",
    "Small yellow dashes and black loops decorate a broad, flattened abdomen.",
    "Check for a narrow yellow border running along each side of the thorax.", "https://www.insectidentification.org/insect-description.php?identification=Flower-Fly-Toxomerus-Marginatus", "Syrphidae");
  example("Forktail damselflies", "Fragile forktail", "Ischnura posita", "elongated_abdomen folded_wings",
    "A short stripe and a separate spot often form an exclamation mark on each shoulder.",
    "Frame the side of the thorax as well as the dark end of the abdomen.", "https://dnr.illinois.gov/education/wildaboutpages/wildaboutinvertebrates/wildaboutdamselflies/family-coenagrionidae/wadffragileforktail.html", "Coenagrionidae");
  example("Storksbills", "Redstem filaree", "Erodium cicutarium", "pinnately_compound_leaf rosette_growth_form",
    "Long, needlelike fruits stand above a rosette of finely divided leaves.",
    "Look for a coiled tail on a fallen seed beside the plant.", "https://calflora.org/app/taxon?crn=3448", "Geraniaceae");
  example("Spotted orbweavers", "Spotted orbweaver", "Neoscona crucifera", "orb_web spider_round",
    "A plump brown abdomen often bears a dark leaf-shaped marking down the middle.",
    "Check an outdoor light after dusk for a newly built circular web.", "https://mdc.mo.gov/discover-nature/field-guide/spotted-orbweaver", "Araneidae");
  example("Pepperweeds", "Virginia pepperweed", "Lepidium virginicum", "alternate_leaves raceme_flower_cluster",
    "Small flat disks line the stem beneath a cluster of minute white flowers.",
    "Look closely for a shallow notch at the top of each fruit.", "https://www.minnesotawildflowers.info/flower/virginia-peppergrass", "Brassicaceae");
  example("Lettuces", "Prickly lettuce", "Lactuca serriola", "lobed_leaf alternate_leaves",
    "A row of short prickles follows the underside of the pale central vein.",
    "Look edge-on for leaves turning nearly vertical along the stem.", "https://www.minnesotawildflowers.info/flower/prickly-lettuce", "Asteraceae");
  example("Meadow-rues", "Rue anemone", "Thalictrum thalictroides", "lobed_leaf prominent_stamens",
    "White or pink blooms float above a collar of rounded three-lobed leaflets.",
    "Check a top view for several flowers sharing the same leafy collar.", "https://plants.ces.ncsu.edu/plants/thalictrum-thalictroides/", "Ranunculaceae");
  example("Garlic mustards", "Garlic mustard", "Alliaria petiolata", "serrated_toothed_margin rosette_growth_form white_four",
    "Round scalloped leaves low down give way to pointed triangles on the flowering stalk.",
    "Look for four tiny white petals and long upright pods together.", "https://plants.ces.ncsu.edu/plants/alliaria-petiolata/", "Brassicaceae");
  example("Watersnakes", "Common watersnake", "Nerodia sipedon", "keeled_scales snake_bands",
    "Dark bands near the head separate into alternating blotches farther back.",
    "Use zoom from a safe distance to include the neck and middle of the body.", "https://animaldiversity.org/accounts/Nerodia_sipedon/", "Colubridae");
  example("Wood ferns", "Marginal wood fern", "Dryopteris marginalis", "fern_frond edge_sori",
    "Blue-green fronds arch outward from a central crown.",
    "Look beneath a fertile frond for round spore clusters lined up near the edges.", "https://plants.ces.ncsu.edu/plants/dryopteris-marginalis/", "Dryopteridaceae");
  example("Meadowhawks", "Variegated meadowhawk", "Sympetrum corruptum", "dragonfly_wings_held_open elongated_abdomen",
    "A chain of pale spots follows the lower edge of a patterned abdomen.",
    "Check the side of the thorax for two yellow dots below pale stripes.", "https://mynpn.usanpn.org/npnapps/species/Sympetrum/corruptum", "Libellulidae");
  example("Ivies", "English ivy", "Hedera helix", "alternate_leaves lobed_leaf palmate_veins",
    "Pale veins spread across dark, lobed leaves on climbing juvenile stems.",
    "Find the mat of short rootlets that anchors the vine to bark.", "https://plants.ces.ncsu.edu/plants/hedera-helix/", "Araliaceae");
  example("Apples", "Domestic apple", "Malus domestica", "alternate_leaves serrated_toothed_margin white_five",
    "Pink buds open into five-petaled flowers, often white tinged with pink. Look for soft hairs beneath the leaves.",
    "Include the star of dried flower parts at the bottom of a fruit.", "https://plants.ces.ncsu.edu/plants/malus-domestica/", "Rosaceae");
  example("Monkeyflowers", "Sticky monkeyflower", "Diplacus aurantiacus", "opposite_leaves tubular_flower",
    "Orange flowers flare into two uneven lips above narrow paired leaves.",
    "Look for a folded edge on the leaves and darker lines inside the throat.", "https://calflora.org/app/taxon?crn=13456", "Phrymaceae");
  example("Lady beetles", "Seven-spotted lady beetle", "Coccinella septempunctata", "hard_wing_covers_elytra seven_spots",
    "Each red wing cover carries three black spots with one more shared across the seam.",
    "Count from directly above, including the shared spot behind the black shield.", "https://animaldiversity.org/accounts/Coccinella_septempunctata/", "Coccinellidae");
  example("Sweetgums", "American sweetgum", "Liquidambar styraciflua", "alternate_leaves palmate_veins lobed_leaf",
    "A star with five sharp points is a common leaf outline on this tree.",
    "Check the ground for a hard spiky ball with paired openings.", "https://plants.ces.ncsu.edu/plants/liquidambar-styraciflua/", "Altingiaceae");
  example("Trout lilies", "Yellow trout lily", "Erythronium americanum", "parallel_veins simple_leaf",
    "Brown mottling breaks up the surface of broad green leaves beneath a nodding yellow flower.",
    "Look for six segments curling back from the dangling stamens.", "https://plants.ces.ncsu.edu/plants/erythronium-americanum/", "Liliaceae");
  example("Jack-in-the-pulpits", "Jack-in-the-pulpit", "Arisaema triphyllum", "trifoliate_leaf showy_bracts_versus_true_petals",
    "A striped or green hood bends over a short upright club.",
    "Photograph the opening from the side and the three leaflets from above.", "https://plants.ces.ncsu.edu/plants/arisaema-triphyllum/", "Araceae");
  example("Pelicans", "Brown pelican", "Pelecanus occidentalis", "bird_bill_length bird_neck",
    "A long bill and expandable throat pouch dominate a heavy coastal silhouette.",
    "Watch for the sudden folding of wings before a plunge into the water.", "https://www.allaboutbirds.org/guide/Brown_Pelican/id", "Pelecanidae");
  example("Starlings", "European starling", "Sturnus vulgaris", "short_tail pointed_bill",
    "Look for a pointed bill and short tail. Adults have a glossy sheen, while juveniles are plain brown.",
    "In fresh fall plumage, check for pale spots at the ends of dark feathers.", "https://www.allaboutbirds.org/guide/European_Starling/id", "Sturnidae");
  example("Mantises", "Carolina mantis", "Stagmomantis carolina", "grasping_legs antennae_length",
    "The triangular head turns above a long narrow thorax and folded spiny forelegs.",
    "On an adult female, check how much of the broad abdomen projects beyond the wings.", "https://animaldiversity.org/accounts/Stagmomantis_carolina/", "Mantidae");
  example("Strawberries", "Virginia strawberry", "Fragaria virginiana", "trifoliate_leaf serrated_toothed_margin white_five",
    "Five white petals surround a yellow center above three toothed leaflets.",
    "Zoom in on a ripe fruit to see the tiny seedlike dots sitting in pits.", "https://plants.ces.ncsu.edu/plants/fragaria-virginiana/", "Rosaceae");
  example("Black vultures", "Black vulture", "Coragyps atratus", "hooked_bill vulture_tip short_tail",
    "Pale panels near the ends of broad wings flash as the bird flaps.",
    "Compare the very short tail with the width of a wing.", "https://www.allaboutbirds.org/guide/Black_Vulture/id", "Cathartidae");
  example("Sulphurs", "Orange sulphur", "Colias eurytheme", "scaly_wings wing_spots_bands",
    "Many show a flash of orange above and yellow-green below. Some females are white above.",
    "Check the lower hindwing for a silver spot ringed in pink.", "https://animaldiversity.org/accounts/Colias_eurytheme/", "Pieridae");
  example("Painted turtles", "Painted turtle", "Chrysemys picta", "turtle_shell turtle_rim",
    "Red strokes brighten the rim of a smooth dark shell.",
    "Zoom in on the pale spot behind the eye and the stripes along the neck.", "https://animaldiversity.org/accounts/Chrysemys_picta/", "Emydidae");
  example("Douglas-firs", "Douglas-fir", "Pseudotsuga menziesii", "cone single_needles forked_bracts",
    "Three-pointed bracts stick out like tiny tails between the scales of a hanging cone.",
    "Look under the tree for a fallen cone with its scales still attached.", "https://plants.ces.ncsu.edu/plants/pseudotsuga-menziesii/", "Pinaceae");
  example("Trees of heaven", "Tree of heaven", "Ailanthus altissima", "alternate_leaves pinnately_compound_leaf tree_heaven_wings",
    "Long compound leaves carry mostly smooth leaflets with a few large teeth near the base.",
    "Look beneath a basal tooth for a small raised gland.", "https://plants.ces.ncsu.edu/plants/ailanthus-altissima/", "Simaroubaceae");
  example("Chipmunks", "Eastern chipmunk", "Tamias striatus", "mammal_tail mammal_ears chip_stripes",
    "Five dark stripes run down a small rusty body and end before the tail.",
    "Look for pale lines above and below the eye when it turns sideways.", "https://animaldiversity.org/accounts/Tamias_striatus/", "Sciuridae");
  example("True foxes", "Red fox", "Vulpes vulpes", "mammal_ears fox_white",
    "Black lower legs contrast with a long bushy tail that usually ends in white.",
    "Watch the tail tip as the fox turns away, even on dark color forms.", "https://animaldiversity.org/accounts/Vulpes_vulpes/", "Canidae");
  example("Gray foxes", "Gray fox", "Urocyon cinereoargenteus", "mammal_ears fox_black",
    "Grizzled gray fur covers the back above warm orange flanks.",
    "Look for a dark ridge along the top of the tail ending in black.", "https://animaldiversity.org/accounts/Urocyon_cinereoargenteus/", "Canidae");
  example("Sulphur shelves", "Chicken of the woods", "Laetiporus sulphureus", "shelf_bracket_fungus_form pores_instead_of_gills",
    "Broad overlapping fans show orange above and sulfur yellow along fresh edges.",
    "Photograph the yellow pore surface beneath a young shelf.", "https://www.mushroomexpert.com/laetiporus_sulphureus.html", "Laetiporaceae");
  example("Ink caps", "Mica cap", "Coprinellus micaceus", "cap_shape gills_present",
    "Clusters of honey-brown bells often rise from buried wood.",
    "Look early for tiny shiny granules that rain can wash off.", "https://www.mushroomexpert.com/coprinellus_micaceus.html", "Psathyrellaceae");
  example("Chanterelles", "Cinnabar chanterelle", "Cantharellus cinnabarinus", "blunt_ridges cap_shape",
    "Small red-orange caps often dip at the center and develop wavy edges.",
    "Look underneath for blunt, branching folds continuing down the stem.", "https://www.mushroomexpert.com/cantharellus_cinnabarinus.html", "Hydnaceae");
  example("Puffballs", "Common puffball", "Lycoperdon perlatum", "puffball",
    "A pear-shaped white body is studded with short cones surrounded by tiny beads.",
    "Look for a net of scars where the larger spines have fallen away.", "https://www.mushroomexpert.com/lycoperdon_perlatum.html", "Lycoperdaceae");
  example("Woodland salamanders", "Eastern red-backed salamander", "Plethodon cinereus", "salamander_tail smooth_skin",
    "The striped form has a long brick-colored band down a dark back.",
    "Look for fine vertical grooves along the flanks, including on unstriped individuals.", "https://animaldiversity.org/accounts/Plethodon_cinereus/", "Plethodontidae");
  example("Horned owls", "Great horned owl", "Bubo virginianus", "hooked_bill owl_tufts",
    "Two tall feather tufts frame a broad face with yellow eyes.",
    "Use binoculars to check the white throat from a distance.", "https://www.allaboutbirds.org/guide/Great_Horned_Owl/id", "Strigidae");
  example("Wood owls", "Barred owl", "Strix varia", "hooked_bill owl_round",
    "Dark eyes sit in a round face enclosed by fine concentric lines.",
    "Compare the horizontal bars high on the chest with vertical streaks lower down.", "https://www.allaboutbirds.org/guide/Barred_Owl/id", "Strigidae");
  example("Darters", "Anhinga", "Anhinga anhinga", "bird_neck spear_bill bird_tail_pattern",
    "A long thin neck carries a straight pointed bill above a fan-shaped tail.",
    "Check a perched bird for silvery streaks across the folded wings.", "https://www.allaboutbirds.org/guide/Anhinga/id", "Anhingidae");
  example("Sea eagles", "Bald eagle", "Haliaeetus leucocephalus", "hooked_bill bird_tail_pattern",
    "A mature bird shows a white head and tail framing a dark body.",
    "Look for the heavy yellow bill on adults. Young birds can be mottled brown.", "https://www.allaboutbirds.org/guide/Bald_Eagle/id", "Accipitridae");
  example("Small hummingbirds", "Ruby-throated hummingbird", "Archilochus colubris", "bird_bill_length bird_wing_pattern",
    "A straight needlelike bill projects from a tiny bird with a green back.",
    "Watch a hovering male turn until the dark throat flashes red.", "https://www.allaboutbirds.org/guide/Ruby-throated_Hummingbird/id", "Trochilidae");
  example("Clearwing moths", "Hummingbird clearwing", "Hemaris thysbe", "long_butterfly_moth_proboscis clear_wings",
    "A furry olive and burgundy body hangs between wings with clear windows.",
    "Look for paired antennae above a long flexible feeding tube.", "https://animaldiversity.org/accounts/Hemaris_thysbe/", "Sphingidae");
  example("Flickers", "Northern flicker", "Colaptes auratus", "bird_wing_pattern bird_breast_color",
    "A black crescent tops a spotted breast on this large brown woodpecker.",
    "Watch for a white rump as the bird flies up from the lawn.", "https://www.allaboutbirds.org/guide/Northern_Flicker/id", "Picidae");
  example("Rocket flowers", "Dame’s rocket", "Hesperis matronalis", "alternate_leaves serrated_toothed_margin purple_four",
    "Each fragrant purple or white bloom opens into a cross of four petals.",
    "Trace the narrow leaves down the stem to see them alternate.", "https://plants.ces.ncsu.edu/plants/hesperis-matronalis/", "Brassicaceae");
  example("Pears", "Callery pear", "Pyrus calleryana", "alternate_leaves white_five",
    "Clusters of white blooms often cover bare twigs before the glossy leaves expand.",
    "Look into a flower for dark anthers and check later for small round fruits.", "https://plants.ces.ncsu.edu/plants/pyrus-calleryana/", "Rosaceae");
  example("Marmots", "Groundhog", "Marmota monax", "mammal_ears mammal_tail",
    "A broad blunt nose and small rounded ears rise above a heavy, low body.",
    "Watch the short furry tail as the animal walks back toward its burrow.", "https://animaldiversity.org/accounts/Marmota_monax/", "Sciuridae");
  example("Wood ducks", "Wood duck", "Aix sponsa", "wood_duck_crest",
    "In breeding plumage, a male has white lines sweeping through a glossy green crest. Females have a broad white eye patch.",
    "Look for the squared tail behind a compact swimming body.", "https://www.allaboutbirds.org/guide/Wood_Duck/id", "Anatidae");
  example("Titmice", "Tufted titmouse", "Baeolophus bicolor", "bird_crest bird_face",
    "A gray crest can rise to a point or lie flat. Look for a black forehead patch on adults.",
    "Watch for peach-colored sides beneath the wings at a feeder.", "https://www.allaboutbirds.org/guide/Tufted_Titmouse/id", "Paridae");
  example("Drone flies", "Common drone fly", "Eristalis tenax", "fly_halteres hairy_body",
    "A broad honeybee mimic has large eyes and a single working pair of wings.",
    "Look in a close photo for two vertical bands of hairs on each eye.", "https://www.naturespot.org/species/common-drone-fly", "Syrphidae");
  example("Hemlocks", "Eastern hemlock", "Tsuga canadensis", "single_needles cone",
    "Short flat needles show two pale bands underneath. Tiny cones hang from slender twigs.",
    "Look down on a spray for a few shorter needles pointing forward along the twig.", "https://plants.ces.ncsu.edu/plants/tsuga-canadensis/", "Pinaceae");
  example("Nuthatches", "White-breasted nuthatch", "Sitta carolinensis", "white_cheek short_tail",
    "A dark cap borders a white face that blends into the throat.",
    "Watch for a long pointed bill as the bird works headfirst down a trunk.", "https://www.allaboutbirds.org/guide/White-breasted_Nuthatch/id", "Sittidae");
  example("Yellowjackets", "Eastern yellowjacket", "Vespula maculifrons", "wasp_waist body_color_pattern",
    "A compact wasp carries sharp black and yellow bands on a nearly hairless abdomen.",
    "Use a zoom lens at flowers to study the black marks on the first yellow segments.", "https://animaldiversity.org/accounts/Vespula_maculifrons/", "Vespidae");

  /* global module */
  if (typeof window === "undefined") module.exports = accounts;
  else window.GridWildGenusAccounts = accounts;
})();
