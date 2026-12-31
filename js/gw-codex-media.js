// Optional enrichment for a visible genus card. Public taxon queries only.
// No account credentials, player coordinates or searches for the rest of the deck.
(function () {
  // Reference portraits [observation ID, photo ID]. Recheck taxon, license and credit
  // against the public observation each session instead of copying image files.
  const portraits = {
    "Potentilla indica": [33388702, 52436300],
    "Parthenocissus quinquefolia": [230608148, 409483709],
    "Spinus tristis": [53187208, 84579952],
    "Achillea millefolium": [50063769, 79491887],
    "Baccharis halimifolia": [179240297, 312022705],
    "Verbena hastata": [298140268, 536997315],
    "Iris pseudacorus": [141059899, 241558996],
    "Allium vineale": [169924330, 294647300],
    "Maianthemum racemosum": [117020881, 197580900],
    "Eupatorium serotinum": [245997437, 439070807],
    "Sambucus canadensis": [67818100, 109670389],
    "Ribes sanguineum": [125045271, 212018687],
    "Veronica persica": [106574518, 179058583],
    "Phlox divaricata": [204960802, 362339394],
    "Lysimachia arvensis": [93408483, 154812375],
    "Thamnophis sirtalis": [1203887, 1520773],
    "Phidippus audax": [164065154, 283830382],
    "Claytonia virginica": [75274135, 123124369],
    "Mimus polyglottos": [101963277, 170353889],
    "Egretta thula": [149863921, 258308451],
    "Quiscalus quiscula": [150969498, 260412819],
    "Verbascum thapsus": [58282668, 93034327],
    "Libellula luctuosa": [170175061, 295118848],
    "Xylocopa virginica": [152894646, 263996725],
    "Dryophytes cinereus": [207047831, 366187457],
    "Melilotus officinalis": [29066879, 45347315],
    "Ipomoea pandurata": [14828057, 22133998],
    "Stereum complicatum": [251206699, 449437066],
    "Melospiza melodia": [267636534, 480991086],
    "Junco hyemalis": [412908006, 759860599],
    "Trachemys scripta": [4571829, 5518581],
    "Argia moesta": [309599186, 558688802],
    "Melanerpes carolinus": [286702812, 515446864],
    "Monarda fistulosa": [224042873, 397032989],
    "Larrea tridentata": [29896764, 46682014],
    "Camponotus pennsylvanicus": [127386803, 216246523],
    "Taricha torosa": [39, 5],
    "Betula nigra": [23707259, 36689323],
    "Bidens alba": [68058100, 110112602],
    "Vicia sativa": [413275122, 760600581],
    "Sayornis phoebe": [4764863, 5800053],
    "Polystichum acrostichoides": [172697176, 299826930],
    "Phytolacca americana": [34090760, 53608908],
    "Impatiens capensis": [175881587, 305711818],
    "Ligustrum sinense": [155823926, 269391414],
    "Magnolia grandiflora": [329495995, 597281227],
    "Phyciodes tharos": [182617425, 318438690],
    "Agelaius phoeniceus": [103385972, 173017753],
    "Lobelia cardinalis": [56861358, 90644093],
    "Lamium purpureum": [72293085, 117838000],
    "Cyperus strigosus": [91443580, 151257480],
    "Silene latifolia": [408453936, 750825033],
    "Ceanothus thyrsiflorus": [48613774, 77146021],
    "Picea abies": [93826475, 155561420],
    "Clematis terniflora": [95091763, 157823570],
    "Poecile atricapillus": [93952311, 155785894],
    "Euonymus alatus": [65852736, 106061738],
    "Arctostaphylos uva-ursi": [33600072, 52784430],
    "Echinocereus engelmannii": [195776898, 344509319],
    "Ageratina altissima": [33930937, 53345888],
    "Morus alba": [165625608, 286718660],
    "Packera aurea": [76769465, 125557132],
    "Hibiscus syriacus": [189225142, 331420616],
    "Dione vanillae": [68307350, 110570995],
    "Meleagris gallopavo": [13169483, 19232661],
    "Leptoglossus occidentalis": [418130328, 770320601],
    "Nannopterum auritum": [208623826, 369134793],
    "Aesculus pavia": [70278541, 114215513],
    "Aquilegia canadensis": [332208032, 602837725],
    "Astragalus trichopodus": [200970652, 354679948],
    "Verbesina alternifolia": [463743, 584718],
    "Celtis occidentalis": [37068927, 58704048],
    "Juncus effusus": [244369166, 435880230],
    "Delphinium tricorne": [272818802, 490828376],
    "Limenitis archippus": [316348437, 571549877],
    "Bromus tectorum": [368091234, 672602500],
    "Tradescantia ohiensis": [166120795, 287637918],
    "Daucus carota": [379034740, 693292735],
    "Sisyrinchium angustifolium": [289053645, 519948679],
    "Junonia coenia": [95186400, 157990772],
    "Columba livia": [80165733, 131366491],
    "Mycena leana": [77646783, 127002969],
    "Calochortus albus": [3448741, 4000838],
    "Argiope aurantia": [123310333, 208881445],
    "Fagus grandifolia": [63210673, 101410279],
    "Cathartes aura": [175138080, 304340615],
    "Centaurea stoebe": [130414005, 221782012],
    "Enallagma civile": [156569329, 270755350],
    "Carnegiea gigantea": [103557678, 173347219],
    "Juglans nigra": [188188310, 329293248],
    "Canis latrans": [2609516, 2916298],
    "Procyon lotor": [24833475, 38408348],
    "Calidris alba": [136126887, 232281217],
    "Equisetum arvense": [288072625, 517968532],
    "Eschscholzia californica": [108094155, 181928247],
    "Spiraea alba": [54326829, 86437601],
    "Pseudacris crucifer": [271983442, 489288668],
    "Geum canadense": [666145, 839390],
    "Sonchus asper": [120292735, 203440738],
    "Toxomerus marginatus": [119019505, 201150864],
    "Ischnura posita": [182115988, 317471029],
    "Erodium cicutarium": [394628854, 723486481],
    "Neoscona crucifera": [27857503, 43386092],
    "Lepidium virginicum": [330453, 411843],
    "Lactuca serriola": [4789166, 5836130],
    "Thalictrum thalictroides": [67647084, 109346476],
    "Alliaria petiolata": [44796711, 71014622],
    "Nerodia sipedon": [72186862, 117650561],
    "Dryopteris marginalis": [122409583, 207248875],
    "Sympetrum corruptum": [405836638, 745503926],
    "Hedera helix": [24846027, 38428455],
    "Malus domestica": [35253084, 55570314],
    "Diplacus aurantiacus": [27354301, 42551236],
    "Coccinella septempunctata": [212700015, 375875537],
    "Liquidambar styraciflua": [105991748, 177964678],
    "Erythronium americanum": [112742035, 190449377],
    "Arisaema triphyllum": [78812311, 129027155],
    "Pelecanus occidentalis": [198025775, 348929489],
    "Sturnus vulgaris": [78896148, 129167575],
    "Stagmomantis carolina": [33697033, 52952542],
    "Fragaria virginiana": [53885842, 85717890],
    "Coragyps atratus": [194868533, 342659116],
    "Colias eurytheme": [2017126, 2457189],
    "Chrysemys picta": [13721465, 20216362],
    "Pseudotsuga menziesii": [13835213, 20415688],
    "Ailanthus altissima": [127112855, 215759282],
    "Tamias striatus": [305997421, 551778055],
    "Vulpes vulpes": [166915295, 289085807],
    "Urocyon cinereoargenteus": [66527398, 107265523],
    "Laetiporus sulphureus": [61805691, 98944765],
    "Coprinellus micaceus": [19824193, 30558812],
    "Cantharellus cinnabarinus": [2643452, 2966339],
    "Lycoperdon perlatum": [255872820, 458636958],
    "Plethodon cinereus": [98561708, 164124431],
    "Bubo virginianus": [153342747, 264835127],
    "Strix varia": [258778023, 464374794],
    "Anhinga anhinga": [105814608, 177629323],
    "Haliaeetus leucocephalus": [142995957, 245221128],
    "Archilochus colubris": [139913607, 239401590],
    "Hemaris thysbe": [55224448, 87920191],
    "Colaptes auratus": [328381906, 595035685],
    "Hesperis matronalis": [26348390, 40906909],
    "Pyrus calleryana": [142113386, 243595167],
    "Marmota monax": [80306555, 131610251],
    "Aix sponsa": [47883634, 75956702],
    "Baeolophus bicolor": [361868671, 660441686],
    "Eristalis tenax": [48571043, 77074381],
    "Tsuga canadensis": [229114789, 406659082],
    "Sitta carolinensis": [45831168, 72686727],
    "Vespula maculifrons": [135372124, 230879600],
    "Pinus strobus": [220693666, 390760300],
    "Rubus phoenicolasius": [26347918, 40906162],
    "Solidago altissima": [185491781, 323961107],
    "Symphyotrichum novae-angliae": [188152678, 329221527],
    "Sciurus carolinensis": [104976531, 176023576],
    "Ardea herodias": [393319259, 720914738],
    "Prunus serotina": [350146201, 638824640],
    "Erigeron philadelphicus": [13709793, 20196980],
    "Viola sororia": [414260118, 762584224],
    "Anas platyrhynchos": [419964773, 774062576],
    "Carex pensylvanica": [72487734, 118191450],
    "Lonicera maackii": [361013082, 658810632],
    "Odocoileus virginianus": [94403035, 156595284],
    "Rosa multiflora": [166521021, 288375174],
    "Oenothera biennis": [57032747, 90938025],
    "Lupinus texensis": [11230983, 15938427],
    "Solanum dulcamara": [71063560, 115636170],
    "Salvia lyrata": [279325789, 501583609],
    "Cornus florida": [74190031, 121222674],
    "Euphorbia maculata": [168216379, 291498785],
    "Opuntia basilaris": [167305861, 289816855],
    "Cirsium vulgare": [19241194, 29561361],
    "Eriogonum fasciculatum": [3217076, 3724391],
    "Setophaga coronata": [156824398, 271210824],
    "Artemisia vulgaris": [63753145, 102372191],
    "Sceloporus occidentalis": [259028961, 464885261],
    "Lithobates clamitans": [329465066, 597221327],
    "Juniperus virginiana": [108546453, 182775105],
    "Ilex opaca": [107957307, 181669958],
    "Branta canadensis": [420631403, 502671387],
    "Viburnum acerifolium": [16127518, 24168640],
    "Penstemon digitalis": [216215440, 382363823],
    "Salix nigra": [121533041, 205666287],
    "Oxalis pes-caprae": [375982018, 687393128],
    "Larus delawarensis": [20332831, 31395022],
    "Persicaria virginiana": [184953455, 322926119],
    "Anaxyrus americanus": [29813766, 46547792],
    "Rhus typhina": [127788817, 216985414],
    "Anolis carolinensis": [339505480, 617623716],
    "Polistes dominula": [331153455, 600673260],
    "Toxicodendron radicans": [417563662, 769192157],
    "Castilleja indivisa": [94529966, 156820489],
    "Ranunculus repens": [214563028, 379266302],
    "Yucca filamentosa": [27024688, 42004266],
    "Zenaida macroura": [16013165, 24075595],
    "Geranium maculatum": [40986392, 64989791],
    "Sylvilagus floridanus": [115661442, 195207850],
    "Helianthus annuus": [28073080, 43735827],
    "Rumex crispus": [45827605, 72677083],
    "Vanessa atalanta": [303208639, 546478281],
    "Vaccinium corymbosum": [81073159, 132936674],
    "Populus tremuloides": [45563475, 72252411],
    "Ulmus americana": [362532507, 661687534],
    "Rudbeckia hirta": [225424883, 399670020],
    "Haemorhous mexicanus": [142298096, 243934694],
    "Russula brevipes": [35347038, 55731070],
    "Trillium grandiflorum": [25734479, 39892922],
    "Passer domesticus": [83153529, 136543105],
    "Rhododendron maximum": [295669939, 532299410],
    "Plantago lanceolata": [101027338, 168678650],
    "Smilax rotundifolia": [304608597, 549148836],
    "Corvus brachyrhynchos": [336666078, 611845379],
    "Galium aparine": [105015175, 176099067],
    "Fraxinus americana": [294444958, 529985862],
    "Carya ovata": [205593255, 363547030],
    "Phacelia tanacetifolia": [38269754, 60791396],
    "Taraxacum officinale": [43345579, 68786524],
    "Ambrosia artemisiifolia": [63410106, 101758513],
    "Hypericum perforatum": [83734062, 137549575],
    "Cylindropuntia imbricata": [49748448, 78980604],
    "Berberis thunbergii": [36736793, 58119451],
    "Zonotrichia leucophrys": [102269276, 170917741],
    "Vitis riparia": [29256006, 45647007],
    "Melanoplus differentialis": [299320022, 539238961],
    "Cardamine hirsuta": [106996349, 179866926],
    "Quercus alba": [15775921, 23571344],
    "Acer rubrum": [34643990, 54545340],
    "Liriodendron tulipifera": [84443213, 138790560],
    "Platanus occidentalis": [62728414, 100553841],
    "Asclepias syriaca": [121294586, 205234729],
    "Echinacea purpurea": [93075986, 154207793],
    "Trifolium repens": [48588712, 77103478],
    "Cercis canadensis": [72378649, 117997126],
    "Danaus plexippus": [184955820, 322926715],
    "Bombus impatiens": [303963665, 547915216],
    "Apis mellifera": [42785968, 67970909],
    "Harmonia axyridis": [305270481, 550380119],
    "Papilio glaucus": [133937446, 228216090],
    "Anax junius": [93939212, 155762126],
    "Sialia sialis": [255916177, 458714601],
    "Cardinalis cardinalis": [104353677, 174841378],
    "Cyanocitta cristata": [339251426, 617105046],
    "Turdus migratorius": [204775467, 361987379],
    "Buteo jamaicensis": [35088315, 55307530],
    "Dryobates pubescens": [65934343, 106205154],
    "Trametes versicolor": [96503798, 160331967],
    "Amanita jacksonii": [307178639, 554028658],
    "Pleurotus ostreatus": [10626741, 14823569],
    "Ganoderma tsugae": [12250427, 17610285],
    "Morchella americana": [146047984, 251002753]
  };

  const cache = new Map();
  let nextRequest = 0;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function request(card, endpoint, params, select) {
    const url =
      "https://api.inaturalist.org/v1/observations" + endpoint + "?" + new URLSearchParams(params);
    // Wait only while this particular card is on screen. Fast swipes don't build a queue.
    while (card.isConnected) {
      const now = Date.now();
      const hit = cache.get(url);
      if (hit?.until > now) return hit.value;
      if (window.navigator?.onLine === false) return null;
      if (now < nextRequest) {
        if (nextRequest - now > 2000) return null;
        await wait(nextRequest - now);
        continue;
      }
      nextRequest = now + 1200;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const entry = { until: now + 15 * 60 * 1000 };
      entry.value = fetch(url, {
        signal: controller.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer"
      })
        .then(async (response) => {
          if (response.status === 429) nextRequest = Date.now() + 60000;
          if (!response.ok) throw new Error("iNaturalist unavailable");
          return select((await response.json()).results);
        })
        .catch(() => {
          entry.until = Date.now() + 30000;
          return null;
        })
        .finally(() => clearTimeout(timer));
      cache.set(url, entry);
      if (cache.size > 96) cache.delete(cache.keys().next().value);
      return entry.value;
    }
    return null;
  }

  function selectPhoto(results, name, preferredId) {
    if (!Array.isArray(results)) return null;
    for (const obs of results) {
      const taxon = obs.taxon?.name;
      if (taxon !== name && (!taxon?.startsWith(name + " ") || /[×]|\sx\s/.test(taxon))) continue;
      for (const photo of obs.photos || []) {
        if (preferredId && photo.id !== preferredId) continue;
        if (photo.license_code !== "cc0" && photo.license_code !== "cc-by") continue;
        if (!Number.isSafeInteger(photo.id)) continue;
        if (
          !/^https:\/\/(?:inaturalist-open-data\.s3\.amazonaws\.com|static\.inaturalist\.org)\/photos\/\d+\/square\.(?:jpe?g|png|webp)$/i.test(
            photo.url
          )
        )
          continue;
        const by = photo.license_code === "cc-by";
        const credit = by
          ? photo.attribution
              ?.replace(/^\(c\)\s*/i, "")
              .replace(/, some rights reserved \(CC BY\)$/i, "")
          : "";
        if (by && !credit?.trim()) continue;
        return {
          taxon,
          url: photo.url.replace("/square.", "/small."),
          source: "https://www.inaturalist.org/photos/" + photo.id,
          credit: credit || obs.user?.login || "iNaturalist",
          license: by ? "CC BY" : "CC0",
          terms: by
            ? "https://creativecommons.org/licenses/by/4.0/"
            : "https://creativecommons.org/publicdomain/zero/1.0/"
        };
      }
    }
    return null;
  }

  function link(url, text) {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = text;
    return a;
  }

  async function showPhoto(card, record) {
    const name = record.example?.species || record.genus;
    const portrait = portraits[name];
    const photo = await request(
      card,
      "",
      {
        taxon_name: name,
        quality_grade: "research",
        photos: "true",
        photo_license: "cc0,cc-by",
        ...(portrait ? { id: portrait[0], per_page: 1 } : { order_by: "votes", per_page: 4 })
      },
      (results) => selectPhoto(results, name, portrait?.[1])
    );
    if (!card.isConnected) return;
    function unavailable() {
      const status = card.querySelector('.gw-codex-thumb[role="status"]');
      if (status) status.textContent = "Photo unavailable";
    }
    if (!photo) return unavailable();
    const image = new Image();
    image.onerror = unavailable;
    image.alt = photo.taxon + " on iNaturalist";
    image.referrerPolicy = "no-referrer";
    image.decoding = "async";
    image.onload = () => {
      if (!card.isConnected) return;
      const frame = link(photo.source, "");
      frame.append(image);
      frame.title = "View " + photo.taxon + " on iNaturalist";
      card.querySelector(".gw-codex-thumb").replaceChildren(frame);
      const caption = card.querySelector(".gw-codex-credit");
      caption.replaceChildren(
        link(photo.source, photo.taxon),
        " · ",
        photo.credit,
        " · ",
        link(photo.terms, photo.license)
      );
    };
    image.src = photo.url;
  }

  function monthCounts(results) {
    const histogram = results?.month_of_year;
    if (!histogram || Array.isArray(histogram)) return null;
    const counts = Array.from({ length: 12 }, (_, i) => histogram[i + 1] ?? 0);
    return counts.every((n) => Number.isSafeInteger(n) && n >= 0) && counts.some(Boolean)
      ? counts
      : null;
  }

  async function showNationalSeason(card, genus, renderSeason) {
    const region = card.querySelector("[data-gw-us-season]");
    if (!region) return;
    const months = await request(
      card,
      "/histogram",
      {
        taxon_name: genus,
        place_id: 1,
        quality_grade: "research",
        interval: "month_of_year",
        date_field: "observed"
      },
      monthCounts
    );
    if (!card.isConnected || !months) return;
    region.innerHTML = renderSeason(
      genus,
      months,
      months.reduce((sum, n) => sum + n, 0),
      false
    );
  }

  async function activate(card, record, renderSeason) {
    if (window.GridWildRegions?.metadata && window.GridWildOfflineMap.preferSaved()) return;
    if (record.ambiguous || !record.genus || record.genus === "Unknown") return;
    await wait(250);
    if (!card.isConnected) return;
    await Promise.all([
      showPhoto(card, record),
      showNationalSeason(card, record.genus, renderSeason)
    ]);
  }

  window.GridWildCodexMedia = { activate, showPhoto, selectPhoto, monthCounts, hasPortrait: name => Object.hasOwn(portraits, name) };
})();
