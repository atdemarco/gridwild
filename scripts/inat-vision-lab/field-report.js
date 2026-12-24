const assert = require("node:assert/strict");
const fs = require("node:fs");
const groups = ["Plantae", "Insecta", "Aves", "Mammalia", "Fungi", "Animalia", "Other"];
const animals = new Set(["Aves", "Insecta", "Mammalia", "Animalia"]);
const cutoffs = [0.5, 0.65, 0.75, 0.8, 0.9, 0.95];

function summarize(rows, cutoff = 0.65, broad = false) {
  let top = 0,
    correct = 0,
    wrong = 0;
  for (const { expected, ranked } of rows) {
    const label = (k) => (broad && animals.has(k) ? "Animals" : k);
    const totals = new Map();
    for (const [key, p] of ranked) {
      const group = label(key);
      totals.set(group, (totals.get(group) || 0) + p);
    }
    const [[guess, score]] = [...totals].sort((a, b) => b[1] - a[1]);
    const match = guess === label(expected);
    if (match) top++;
    if (score >= cutoff && guess !== "Other") {
      if (match) correct++;
      else wrong++;
    }
  }
  return { n: rows.length, top, correct, wrong, uncertain: rows.length - correct - wrong };
}

function read(suite, reference) {
  const file = reference ? "reference/" + suite + ".json" : "data/" + suite + "/index.json";
  const rows = JSON.parse(fs.readFileSync(file));
  const lines = fs
    .readFileSync(
      reference ? "reference/" + suite + ".jsonl" : "results/" + suite + ".jsonl",
      "utf8"
    )
    .trim()
    .split("\n")
    .map(JSON.parse);
  const n = suite === "field" ? 120 : 10;
  assert.equal(rows.length, n);
  assert.equal(lines.length, n, "Incomplete run");
  assert.equal(new Set(rows.map((r) => r.sha256)).size, n);
  assert.equal(new Set(rows.map((r) => r.photo)).size, n);
  if (suite === "field") {
    for (const key of ["species", "observation"])
      assert.equal(new Set(rows.map((r) => r[key])).size, n);
    for (const group of groups.slice(0, 6))
      for (const month of ["02", "05", "08", "11"]) {
        assert.equal(
          rows.filter((r) => r.month === month && r.expected === group && r.license === "cc0")
            .length,
          5
        );
      }
  }
  const digest = require("node:crypto")
    .createHash("sha256")
    .update(JSON.stringify(rows, null, 2))
    .digest("hex");
  return rows.map((r, i) => {
    const result = lines[i];
    assert.equal(result.photo, r.photo);
    if (reference) assert.equal(result.sha256, r.sha256);
    else {
      assert.equal(result.version, lines[0].version);
      assert.equal(result.version.split("/").at(-1), digest);
    }
    const keys = result.ranked.map((pair) => pair[0]);
    assert.deepEqual(keys.sort(), groups.slice().sort());
    let sum = 0,
      prev = 1.001;
    for (const [, score] of result.ranked) {
      assert.ok(score >= 0 && score <= prev);
      sum += score;
      prev = score;
    }
    assert.ok(Math.abs(sum - 1) < 0.001);
    assert.ok(result.totalMs > 0);
    return { ...r, ranked: result.ranked, totalMs: result.totalMs };
  });
}

function main() {
  process.chdir(__dirname);
  const reference = process.argv.includes("--reference");
  const field = read("field", reference),
    controls = read("controls", reference);
  assert.equal(new Set([...field, ...controls].map((r) => r.sha256)).size, 130);
  for (const broad of [false, true]) {
    console.log(broad ? "Three groups" : "Six groups");
    for (const c of cutoffs)
      console.log(
        c,
        summarize(field, c, broad),
        "false suggestions",
        summarize(controls, c, broad).wrong
      );
  }
  for (const key of groups.slice(0, 6)) {
    const samples = field.filter((r) => r.expected === key);
    console.log(key, summarize(samples), "at 0.80", summarize(samples, 0.8));
  }
  for (const half of [field.slice(0, 60), field.slice(60)]) {
    console.log("Starting month", half[0].month, summarize(half), summarize(half, 0.8));
  }
  for (const k of [true, false])
    console.log("Leaf or ancestor in labels", k, summarize(field.filter((r) => r.leafMatch === k)));
  for (const r of field.filter((r) => summarize([r]).wrong))
    console.log(r.species, r.expected, r.ranked[0]);
  for (const r of controls) console.log(r.photo, r.ranked[0]);
  const times = field.map((r) => r.totalMs).sort((a, b) => a - b);
  console.log("Median and p95 (ms, nearest rank)", times[59], times[113]);
}
module.exports = { summarize };
if (require.main === module) main();
