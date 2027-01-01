const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function setup() {
  const root = path.join(__dirname, "..");
  const window = {};
  const context = vm.createContext({
    window, console,
    document: { addEventListener() {} },
    fetch: async (url) => ({
      ok: true,
      json: () => JSON.parse(fs.readFileSync(path.join(root, url), "utf8"))
    })
  });
  for (const name of ["genus-accounts", "codex-media", "genus-local", "atlas-history", "genus-comparisons", "genus-codex", "field-plates", "field-marks", "id-key", "classroom", "field-courses", "knowledge"]) {
    const file = path.join(root, "js", "gw-" + name + ".js");
    vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  }
  return { context, window, codex: window.GridWildGenusCodex, marks: window.GridWildFieldMarks };
}

test("My Knowledge separates distinct genera studied from mastered lessons and field goals", () => {
  const { window } = setup();
  const { summarize, matches } = window.GridWildKnowledge;
  const progress = {
    completedLessons: {
      field_Acer_Platanus: { bestCorrect: 3 },
      field_Acer_Viburnum: { bestCorrect: 0 },
      field_Archilochus_Hemaris: { bestCorrect: 3 }
    },
    goals: { Platanus: "field_Acer_Platanus" }
  };
  const data = summarize([{genus_name:"Acer"}], progress);
  assert.equal(data.cards.length, 250);
  assert.equal(data.lessonCount, 145);
  assert.equal(data.studied, 5);
  assert.equal(data.mastered, 2);
  assert.equal(data.byGroup.get("plant").studied, 3);
  assert.equal(data.byGroup.get("plant").mastered, 1);
  assert.equal(data.byGroup.get("bird").mastered, 1);
  assert.equal(data.byGroup.get("insect").mastered, 1);
  const acer = data.index.get("Acer");
  assert.equal(acer.studied, 2);
  assert.equal(acer.mastered, 1);
  assert.equal(acer.total, 4);
  assert.ok(matches(acer, "plant", "both", "maple"));
  assert.ok(matches(acer, "", "review", ""));
  assert.ok(!matches(acer, "bird", "seen", ""));
  assert.ok(matches(data.index.get("Platanus"), "", "goals", ""));
  assert.ok(!matches(data.index.get("Viburnum"), "", "mastered", ""));
  assert.ok(data.cards.every(c => c.total > 0));
  assert.ok(!matches(data.index.get("Rubus"), "", "studied", ""));
  const fresh = summarize([], { completedLessons: {}, goals: {} });
  assert.equal(fresh.studied + fresh.seen.size + fresh.mastered, 0);
});

test("My Knowledge counts each saved genus once per month and excludes higher ranks", async () => {
  const { window } = setup();
  await window.GridWildGenusLocal.ready();
  const data = window.GridWildKnowledge.summarize([
    { genus_name:"Acer", scientific_name:"Acer", observed_on:"2025-04-15" },
    { genus_name:"Acer", scientific_name:"Acer rubrum", observed_on:"2022-04-21" },
    { genus_name:"Acer", time_observed_at:"2023-06-18T12:00:00Z" },
    { genus_name:"Lynx", taxon_rank:"genus", observed_on:"2021-04-01" },
    { genus_name:"Typha", scientific_name:"Typha latifolia" },
    { genus_name:"Insecta", taxon_rank:"class", observed_on:"2023-04-15" },
    { genus_name:"Rosaceae", scientific_name:"Rosaceae", observed_on:"2023-04-15" },
    { genus_name:"Unknown" }
  ], { completedLessons:{}, goals:{} });
  assert.equal(data.studied, 0);
  assert.equal(data.seen.size, 3);
  assert.equal(data.seen.get("Acer"), "2025-04-15");
  assert.deepEqual(Array.from(data.other), ["Lynx", "Typha"]);
  assert.deepEqual(Array.from(data.calendar, set => set.size), [0,0,0,2,0,1,0,0,0,0,0,0]);
});

test("250 reference accounts match the nationwide ranking and have illustrated field marks", async () => {
  const { codex, marks, window } = setup();
  await codex.load();
  const references = codex.listRecords().filter((r) => r.example);
  const ranking = fs.readFileSync(path.join(__dirname, "../docs/genus-reference-coverage.csv"), "utf8")
    .trim().split(/\r?\n/).slice(1).map(line => line.split(","));
  assert.equal(references.length, 250);
  assert.equal(ranking.filter(row => row[3] === "true").length, 25);
  assert.deepEqual(Array.from(references, r => r.genus).sort(), ranking.map(row => row[1]).sort());
  assert.deepEqual(ranking.slice(0, 89).map(row => +row[0]), Array.from({length: 89}, (_, i) => i+1));
  assert.equal(ranking.filter(row => +row[0] <= 219).length,215);
  assert.equal(ranking.filter(row => +row[0] > 219 && row[3] !== "true").length,30);
  const lanes = new Set();
  for (const record of references) {
    assert.ok(record.family);
    assert.ok(window.GridWildCodexMedia.hasPortrait(record.example.species), record.genus);
    assert.ok(record.example.species.startsWith(record.genus + " "));
    assert.equal(new URL(record.example.source).protocol, "https:");
    assert.ok(record.fieldMarks.length);
    for (const id of record.fieldMarks) {
      const mark = marks.get(id);
      assert.equal(mark?.id, id);
      assert.ok(mark.infoSheet.schematic.includes('data-field-plate="' + id + '"'), id);
      lanes.add(mark.lane);
    }
    const card = codex.renderRecordCardHtml(record);
    assert.equal((card.match(/data-field-plate=/g) || []).length, record.fieldMarks.length);
    assert.match(card, /US example/);
    assert.ok(card.includes(record.example.species));
    assert.ok(card.includes(record.example.source));
  }
  assert.deepEqual([...lanes].sort(), ["bird", "fungus", "herp", "insect", "mammal", "plant", "spider"]);
});

test("all comparisons have two named examples, paired drawings and reversible traits", async () => {
  const { codex, window } = setup();
  await codex.load();
  const compare = window.GridWildGenusComparisons;
  const keys = new Set();
  const esc = String;
  assert.equal(compare.pairs.length, 145);
  assert.equal(compare.pairs.filter(p => p.kind === "Lookalikes").length, 87);
  assert.equal(compare.pairs.filter(p => p.kind === "Beginner contrast").length, 58);
  assert.equal((compare.library(esc).match(/data-gw-compare=/g) || []).length, compare.pairs.length);
  assert.deepEqual([...new Set(compare.pairs.map(p=>p.kind))].sort(),["Beginner contrast","Lookalikes"]);
  for (const pair of compare.pairs) {
    const [a, b] = pair.genera;
    assert.notEqual(a, b);
    keys.add([a,b].sort().join(" "));
    assert.equal(compare.find(b,a), pair);
    assert.equal(pair.rows.length, 3);
    assert.notEqual(pair.art[0], pair.art[1]);
    for (const [first, second] of [[a,b],[b,a]]) {
      const rec = codex.getRecord(first);
      assert.ok(rec.example && !rec.ambiguous);
      const index = pair.genera.indexOf(first);
      const card = codex.renderRecordCardHtml(first);
      assert.ok(card.includes(`data-gw-compare="${first} ${second}"`));
      const html = compare.render([first, second], {}, "", esc);
      assert.ok(html.includes(rec.example.source));
      assert.ok(html.indexOf(rec.example.species) < html.indexOf(codex.getRecord(second).example.species));
      assert.equal((html.match(/data-field-plate=/g) || []).length, 2);
      assert.deepEqual([...html.matchAll(/data-field-plate="([^"]+)"/g)].map(m=>m[1]),
        [pair.art[index],pair.art[1-index]]);
      assert.ok(html.includes(pair.kind));
      for (const [label, ...traits] of pair.rows) {
        assert.ok(html.includes(label));
        assert.equal(traits.length, 2);
        assert.ok(traits.every(t => t && html.includes(t)));
        assert.ok(html.indexOf(traits[index]) < html.indexOf(traits[1-index]));
      }
    }
  }
  assert.equal(keys.size, compare.pairs.length);
  const beginners=compare.library(esc,{group:"Birds",kind:"Beginner contrast"});
  assert.match(beginners,/Anas Aix/);
  assert.doesNotMatch(beginners,/Strix Bubo|Quercus Acer/);
  assert.doesNotMatch(codex.renderRecordCardHtml("Unknown"), /data-gw-compare/);
});

test("each field mark has a usable definition, observation tip and illustration", () => {
  const { marks } = setup();
  const all = marks.list();
  assert.equal(new Set(all.map(m => m.id)).size, all.length);
  for (const {id, lane, infoSheet: sheet} of all) {
    assert.ok(marks.laneLabels[lane], id + " has no Fieldmark Book group");
    assert.ok(sheet.eyebrow.startsWith(marks.laneLabels[lane] + " / "), id);
    for (const field of ["summary", "lookFor", "schematic"]) {
      assert.ok(sheet[field]?.trim(), id + " missing " + field);
      assert.doesNotMatch(sheet[field], /\b(?:undefined|NaN|placeholder|TBD)\b|\[object Object\]/i, id);
    }
    assert.doesNotMatch(sheet.lookFor, /roll the stem|pull a grass leaf|hold one typical|feel or/i, id);
    if (lane === "fungus") assert.match(sheet.caution, /cannot establish/, id);
  }
  assert.match(marks.infoSheet("alternate_leaves").lookFor, /one leaf.*node/i);
  assert.match(marks.infoSheet("pollen_baskets").summary, /hind legs/i);
});

test("lesson drawings show the leaflet counts taught by each named comparison", () => {
  const { window } = setup();
  const art = window.GridWildFieldPlates;
  for (const [first, second, left, right] of [
    ["Juglans", "Carya", 15, 5],
    ["Rubus", "Rosa", 3, 7],
    ["Toxicodendron", "Parthenocissus", 3, 5],
    ["Cercis", "Aesculus", 0, 5]
  ]) {
    const pair = window.GridWildGenusComparisons.find(first, second);
    const lesson = window.GridWildFieldCourses.track.lessons.find(l => l.pair === pair);
    const counts = lesson.items[0].choices.map(choice => {
      const svg = art.get(choice.plate);
      return (svg.match(/data-part="leaflet"/g) || []).length;
    });
    assert.deepEqual(Array.from(counts), [left, right], first);
  }
  for (const pair of window.GridWildGenusComparisons.pairs) {
    const drawings = pair.art.map(id => art.get(id).replace(/data-field-plate="[^"]+"/, ""));
    assert.notEqual(drawings[0], drawings[1], pair.genera.join(" / "));
    for (const [trait, a, b] of pair.rows) {
      assert.ok(trait.trim() && a.trim() && b.trim());
      assert.notEqual(a.trim(), b.trim(), trait);
    }
  }
});

test("field clues retain their scope and unreviewed excerpts don't offer foraging advice", async () => {
  const { window, codex, marks } = setup();
  await codex.load();
  for (const rec of codex.listRecords()) {
    if (!rec.example) {
      assert.doesNotMatch(rec.lore.join(" "), /\bedible\b|famine foods?|^however,/i, rec.genus);
      continue;
    }
    const lanes = new Set(rec.fieldMarks.map(id => marks.get(id).lane));
    assert.equal(lanes.size, 1, rec.genus);
    if (lanes.has("fungus")) assert.ok(codex.renderRecordCardHtml(rec).includes(marks.fungusCaution));
  }
  const pairs = window.GridWildGenusComparisons;
  assert.match(pairs.render(["Anas","Aix"], {}, "", String), /male breast in breeding plumage/i);
  assert.match(pairs.render(["Taricha","Plethodon"], {}, "", String), /breeding males/i);
  assert.match(pairs.render(["Trachemys","Chrysemys"], {}, "", String), /red-eared form/i);
  assert.ok(pairs.render(["Trametes","Pleurotus"], {}, "", String).includes(marks.fungusCaution));
  assert.doesNotMatch(codex.renderRecordCardHtml("Acer"), /whether a mushroom/);
});

test("lookalike order is local to the selection and distinguishes genus records from examples", async () => {
  const { codex } = setup();
  await codex.load();
  const rows = [{ genus_name: "Viburnum", count: 7 }, { genus_name: "Acer", count: 2 }];
  const card = codex.renderRecordCardHtml("Acer", { rows, modal: true });
  assert.ok(card.indexOf('data-gw-compare="Acer Viburnum"') < card.indexOf('data-gw-compare="Acer Platanus"'));
  assert.match(card, /7 Viburnum records in view/);
  assert.doesNotMatch(card, /7 Mapleleaf|0 Platanus/);
  const plain = codex.renderRecordCardHtml("Acer");
  assert.ok(plain.indexOf('data-gw-compare="Acer Platanus"') < plain.indexOf('data-gw-compare="Acer Viburnum"'));
  assert.doesNotMatch(plain, /records in view/);
});

test("illustrations work offline, resolve legacy IDs and have reciprocal comparisons", () => {
  const { codex, marks, window } = setup();
  const art = window.GridWildFieldPlates;
  for (const key of Object.keys(codex.fieldMarks)) {
    const mark = marks.get(key);
    assert.ok(art.get(mark.id), key);
    assert.equal(marks.infoSheet(key).schematic, art.get(mark.id));
  }
  for (const { id } of marks.list()) {
    const svg = art.get(id);
    if (!svg) continue;
    assert.match(svg, /^<svg viewBox="0 0 144 96"/);
    assert.doesNotMatch(svg, /<image|href=|<script|\sid=|NaN|undefined/);
    const partner = art.partner(id);
    if (!partner) continue;
    assert.ok(marks.get(partner) && art.get(partner), id);
    assert.equal(art.partner(partner), id);
    assert.notEqual(svg, art.get(partner));
  }
  assert.equal(art.partner("opposite_leaves"), "alternate_leaves");
  assert.equal(art.partner("gills_present"), "pores_instead_of_gills");
  assert.equal(art.partner("hooked_bill"), "conical_bill");
});

test("catalog cards hide generator text, empty sections and questionable identifications", async () => {
  const { codex, marks } = setup();
  await codex.load();
  const records = codex.listRecords();
  assert.ok(records.length > 3900);
  for (const r of records) {
    assert.notEqual(r.genus, "Unknown");
    for (const key of r.fieldMarks) assert.ok(marks.get(key), key);
    const html = codex.renderRecordCardHtml(r);
    assert.doesNotMatch(html, /placeholder|no factoids|link pending|best approached by|fixed lore|gridwild source|in this codex|mapped squares|undefined|waiting for a better|close views of .+ should capture/i);
    assert.match(html, /www\.inaturalist\.org\/taxa\/search/);
    if (!r.fieldMarks.length) assert.doesNotMatch(html, /gw-fieldmark-grid/);
  }
  assert.match(codex.renderRecordCardHtml("Canis"), /Canis latrans/);
  assert.match(codex.renderRecordCardHtml("Canis"), /narrow muzzle/);
  assert.doesNotMatch(codex.renderRecordCardHtml("Pieris"), /Pieridae|Garden Whites/);
  assert.doesNotMatch(codex.renderRecordCardHtml("Unknown"), /taxa\/search/);
  assert.match(codex.renderRecordCardHtml("Missinggenus"), /q=Missinggenus/);
});

test("field marks resolve legacy IDs and keep teaching cues in the correct group", () => {
  const { codex, marks } = setup();
  for (const key of Object.keys(codex.fieldMarks)) assert.ok(marks.get(key), key);
  assert.equal(marks.get("samara"), marks.get("winged_seed_samara"));
  assert.equal(marks.get("gills"), marks.get("gills_present"));
  assert.match(marks.infoSheet("square_stem_versus_round_stem").summary, /four-sided.+cylindrical/);
  assert.doesNotMatch(marks.infoSheet("samara").lookFor, /wings at rest/);
  assert.doesNotMatch(marks.infoSheet("clustered_versus_solitary_fruiting").summary, /twig/);
  for (const sheet of marks.infoSheets()) {
    assert.ok(sheet.summary, sheet.id);
    assert.doesNotMatch(JSON.stringify(sheet), /codex link pending|confirm the plain meaning/i);
  }
});

test("feature key uses registered marks and never infers square stems from square counts", async () => {
  const { codex, window } = setup();
  await codex.load();
  const key = window.GridWildClassroom;
  const search = (query, features = []) => key.filterRecords({
    records: codex.listRecords(), keyQuery: query, selectedFeatureKeys: features
  }).map((r) => r.genus);
  assert.equal(search("", ["square_stem_versus_round_stem"]).length, 0);
  assert.equal(search("red maple")[0], "Acer");
  assert.equal(search("", ["samara", "opposite_leaves"])[0], "Acer");
  assert.equal(search("milkweed", ["samara"]).length, 0);
  assert.ok(search("gills").includes("Pleurotus"));
  assert.ok(!search("gills").includes("Trametes"));
  assert.ok(search("pores instead of gills").includes("Trametes"));
  assert.equal(search("gills oyster")[0], "Pleurotus");
  assert.equal(search("gills maple").length, 0);
  assert.equal(search("Western fence lizard")[0], "Sceloporus");
  assert.equal(search("California buckwheat")[0], "Eriogonum");
  assert.equal(search("Texas paintbrush")[0], "Castilleja");
});

test("guide choices use registered drawings and every question has supported answers", async () => {
  const { codex, window, marks } = setup();
  await codex.load();
  const key = window.GridWildIdKey;
  const index = key.build(codex.listRecords());
  for (const mark of marks.list()) assert.equal(index.clues.get(mark.id).label, mark.label);
  for (const [lane, questions] of Object.entries(key.questions)) {
    const ranked = key.rank(index, lane, new Map());
    assert.ok(ranked.length);
    const skipped = new Set();
    while (true) {
      const question = key.next(lane, new Map(), skipped, ranked);
      if (!question) break;
      assert.ok(!skipped.has(question.id));
      skipped.add(question.id);
    }
    assert.equal(skipped.size, questions.filter(q => !q[2]).length);
    for (const [, options] of questions) {
      for (const id of options.split(" ")) {
        const clue = index.clues.get(id);
        assert.equal(clue.lane, lane);
        assert.ok(clue.linked, id);
        assert.ok(window.GridWildFieldPlates.get(clue.art), id);
        const answer = new Map([[id, true]]);
        const result = key.rank(index, lane, answer);
        assert.equal(result[0].matches[0], id);
        assert.ok(!key.next(lane, answer, new Set(), result)?.options.includes(id));
      }
    }
  }
});

test("selected-area counts break ties but never override evidence or change the US guide", async () => {
  const { codex, window } = setup();
  await codex.load();
  const key = window.GridWildIdKey;
  const index = key.build(codex.listRecords());
  const local = window.GridWildGenusLocal.analyze([
    { genus_name: "Fraxinus", count: 2 },
    { genus_name: "Asclepias", count: 999 },
    { genus_name: "Acer", count: 2000, served_rank: "family" }
  ], codex.genera, new Map());
  const clues = new Map([["opposite_leaves", true], ["winged_seed_samara", true]]);
  const localList = key.rank(index, "plant", clues, local);
  assert.deepEqual(Array.from(localList.filter(r => r.matches.length === 2), r => r.rec.genus), ["Fraxinus","Acer"]);
  assert.equal(localList[2].rec.genus, "Asclepias");
  assert.equal(localList[2].unknown[0], "winged_seed_samara");
  assert.equal(localList[2].conflicts.length, 0);
  assert.equal(key.rank(index, "plant", clues)[0].rec.genus, "Acer");
  assert.ok(key.next("plant", clues, new Set(), localList).options.includes("lobed_leaf"));
  clues.set("lobed_leaf", true);
  assert.equal(key.rank(index, "plant", clues, local)[0].rec.genus, "Acer");
});

test("negative clues require documented evidence and notes never fabricate a match", async () => {
  const { codex, window } = setup();
  await codex.load();
  const key = window.GridWildIdKey;
  const index = key.build(codex.listRecords());
  const clues = new Map([["gills_present", false], ["cap_shape", true]]);
  const list = key.rank(index, "fungus", clues);
  const find = name => list.find(r => r.rec.genus === name);
  assert.equal(find("Trametes").matches.length, 1);
  assert.equal(find("Pleurotus").conflicts.length, 1);
  assert.equal(find("Morchella").matches.length, 0);
  assert.equal(find("Morchella").unknown.length, 1);
  assert.equal(index.clues.get("square_stem_versus_round_stem").linked, 0);
  assert.equal(key.rank(index, "mammal", new Map([["tuft",true]]))[0].rec.genus, "Sylvilagus");
  const bee = new Map([["hairy_body",true]]);
  assert.ok(key.next("insect", bee, new Set(), key.rank(index, "insect", bee)).options.includes("fuzzy"));
});

test("area and player context are scoped, optional and never stored in the shared card", async () => {
  const { codex, window } = setup();
  await codex.load();
  const rows = [
    { genus_name: "Acer", count: 3, month_counts: [0,0,0,2,1,0,0,0,0,0,0,0] },
    { genus_name: "Acer", count: 1 },
    { genus_name: "Acer", family_name: "Other", count: 30 },
    { genus_name: "Bombus", count: 42 }
  ];
  window.GridWildRecentINat = { getCache: () => ({ observations: [
    { genus_name: "Acer", observed_on: "2025-06-02" },
    { genus_name: "Bombus", observed_on: "2025-09-03" }
  ] }) };
  const card = codex.renderRecordCardHtml("Acer", { modal: true, rows });
  assert.match(card, /4 mapped records/);
  assert.match(card, /3 with month data/);
  assert.match(card, /Selected area/);
  assert.doesNotMatch(card, /data-gw-us-season/);
  const [selected, personal] = card.split('<details class="gw-atlas-sightings">');
  assert.equal((selected.match(/class="gw-month"/g) || []).length, 12);
  assert.equal((personal.match(/class="gw-month"/g) || []).length, 12);
  assert.match(personal, /June \(1\)/);
  assert.match(card, /April \(2\)/);
  assert.match(card, /2025-06-02/);
  assert.doesNotMatch(card, /2025-09-03/);
  delete window.GridWildRecentINat;
  assert.doesNotMatch(codex.renderRecordCardHtml("Acer", { modal: true }), /mapped records|2025-/);
});

test("map labels resolve through served IDs and higher ranks only affect the denominator", async () => {
  const { codex, window } = setup();
  const local = window.GridWildGenusLocal;
  await Promise.all([codex.load(), local.ready()]);
  const rows = [
    { genus_name: "American Robin", served_rank: "species", served_taxon_key: "9510564", count: 6 },
    { genus_name: "Turdus", served_rank: "genus", count: 1 },
    { genus_name: "Turdus", served_rank: "family", count: 9 },
    { genus_name: "American Water Frogs", served_rank: "genus", served_taxon_key: "2427046", count: 2 },
    { genus_name: "Acer", family_name: "Other", count: 2 },
    { genus_name: "Asteraceae", served_rank: "family", count: 50 },
    { genus_name: "Unknown", count: -1 }
  ];
  const area = local.analyze(rows, codex.genera, new Map());
  assert.equal(area.total, 70);
  assert.equal(area.labels.get("American Robin"), "Turdus");
  assert.equal(area.labels.get("Turdus"), "");
  assert.equal(area.entries.length, 2);
  assert.equal(area.byGenus.get("Lithobates").count, 2);
  const html = codex.renderRecordCardHtml("Turdus", { modal: true, rows, preview: "Preview · 10 of 50 cells" });
  assert.match(html, /7 mapped records/);
  assert.match(html, /10%<\/strong> of 70/);
  assert.match(html, /Preview · 10 of 50 cells/);
  assert.doesNotMatch(html, /Undiscovered|data-gw-us-season/);
});

test("nearby opportunities span New Year and compare all saved locations without guessing missing months", async () => {
  const { codex, window } = setup();
  await codex.load();
  const local = window.GridWildGenusLocal;
  const row = (genus_name, count, dec, jan) => ({
    genus_name, count, month_counts: [jan,0,0,0,0,0,0,0,0,0,0,dec]
  });
  const rows = [row("Acer", 1, 1, 0), row("Acer", 1, 1, 0), row("Turdus", 8, 1, 7),
    row("Bombus", 1, 3, 0), { genus_name: "Quercus", count: 100 }];
  const saved = [{ genus_name: "Acer", lat: 66, lng: -151 }, { genus_name: "Bombus" }];
  const area = local.analyze(rows, codex.genera, local.history(saved), 11);
  assert.deepEqual(Array.from(area.entries, e => e.when), [11, 0, null, null]);
  assert.deepEqual(Array.from(area.unseen, e => e.genus), ["Turdus", "Quercus"]);
  const html = codex.renderRecordCardHtml("Quercus", { area, rows, modal: true });
  assert.match(html, /Undiscovered nearby/);
  assert.match(html, /Next month · 7 past January records/);
  assert.doesNotMatch(html, /data-gw-nearby="(Acer|Bombus|Quercus)"/);
  assert.equal(local.analyze([], codex.genera, new Map()).entries.length, 0);
});

test("an offline lookup keeps scientific labels, skips uncertain names and retries", async () => {
  const { context, codex, window } = setup();
  const local = window.GridWildGenusLocal;
  const fetch = context.fetch;
  context.fetch = async () => { throw new Error("offline"); };
  const rows = [
    { genus_name: "American Robin", served_rank: "species", served_taxon_key: "9510564", count: 5 },
    { genus_name: "Hedera", served_rank: "genus", served_taxon_key: "raw_genus:Hedera", count: 2 }
  ];
  await local.ready();
  const offline = local.analyze(rows, codex.genera, new Map());
  assert.equal(offline.partial, true);
  assert.deepEqual(Array.from(offline.entries, e => e.genus), ["Hedera"]);
  context.fetch = fetch;
  await local.ready();
  const recovered = local.analyze(rows, codex.genera, new Map());
  assert.equal(recovered.partial, false);
  assert.equal(recovered.byGenus.get("Turdus").count, 5);
});

test("genus seasonal charts distinguish map selections, filtered months, missing data and ties", () => {
  const { codex, window } = setup();
  const render = (months) => codex.renderRecordCardHtml("Acer", {
    modal: true, rows: [{ genus_name: "Acer", count: 4, month_counts: months }]
  });
  assert.match(codex.renderRecordCardHtml("Acer"), /data-gw-us-season/);
  assert.doesNotMatch(render([]), /class="gw-month"|data-gw-us-season/);
  assert.doesNotMatch(codex.renderRecordCardHtml("Unknown"), /data-gw-us-season/);
  const tied = [0,2,2,0,0,0,0,0,0,0,0,0];
  assert.doesNotMatch(render(tied), /Most in/);
  window.GridWildSeasonalityFilter = { isActive: () => true, activeMonthIndexes: () => [0,1,2] };
  assert.match(render(tied), /April filtered out/);
  assert.match(render(tied), /January \(0\)/);
  const media = window.GridWildCodexMedia;
  assert.deepEqual(Array.from(media.monthCounts({month_of_year: {12: 5, 1: 9}})), [9,0,0,0,0,0,0,0,0,0,0,5]);
  assert.equal(media.monthCounts({month_of_year: {2:-1}}), null);
  assert.equal(media.monthCounts({month_of_year: {}}), null);
});

test("representative photos match the named taxon and include a usable source and license", () => {
  const media = setup().window.GridWildCodexMedia;
  const photo = {
    id: 42, license_code: "cc-by", attribution: "(c) Sam, some rights reserved (CC BY)",
    url: "https://inaturalist-open-data.s3.amazonaws.com/photos/42/square.jpeg"
  };
  const select = (patch, name = "Acer rubrum") =>
    media.selectPhoto([{ taxon: { name }, photos: [{ ...photo, ...patch }] }], "Acer rubrum");
  assert.equal(select({}).credit, "Sam");
  assert.equal(select({}).source, "https://www.inaturalist.org/photos/42");
  assert.match(select({}).url, /small\.jpeg$/);
  assert.equal(media.selectPhoto([{taxon: {name: "Acer rubrum"}, photos: [photo]}], "Acer rubrum", 91), null);
  assert.equal(media.selectPhoto([{taxon: {name: "Aix sponsa × Anas platyrhynchos"}, photos: [photo]}], "Aix sponsa"), null);
  assert.equal(select({license_code: "cc0"}).license, "CC0");
  assert.equal(select({license_code: "cc-by-nc"}), null);
  assert.equal(select({attribution: ""}), null);
  assert.equal(select({url: "https://example.org/photos/42/square.jpg"}), null);
  assert.equal(select({}, "Acer saccharum"), null);
});

test("offline pilot still works and a failed catalog fetch can retry", async () => {
  const { context, codex } = setup();
  const fetch = context.fetch;
  context.fetch = async () => ({ ok: false, status: 503 });
  await assert.rejects(codex.load());
  assert.match(codex.renderRecordCardHtml("Acer"), /Acer rubrum/);
  context.fetch = fetch;
  await codex.load();
  assert.equal(codex.getRecord("Acer").family, "Sapindaceae");
});
