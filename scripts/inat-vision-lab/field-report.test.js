const test = require("node:test");
const assert = require("node:assert/strict");
const { summarize } = require("./field-report");
test("Thresholds can only remove displayed suggestions", () => {
  const rows = [0.5, 0.65, 0.67, 0.8, 0.94].map((score) => ({
    expected: score === 0.67 ? "Insecta" : "Fungi",
    ranked: [
      ["Fungi", score],
      ["Insecta", 1 - score]
    ]
  }));
  let prev = summarize(rows, 0);
  for (const c of [0.5, 0.65, 0.75, 0.8, 0.9, 0.95]) {
    const next = summarize(rows, c);
    assert.equal(next.correct + next.wrong + next.uncertain, rows.length);
    assert.ok(
      next.correct <= prev.correct && next.wrong <= prev.wrong && next.uncertain >= prev.uncertain
    );
    prev = next;
  }
});
test("Score cutoffs include ties and never suggest the catch-all class", () => {
  const rows = [
    {
      expected: "Aves",
      ranked: [
        ["Aves", 0.65],
        ["Other", 0.35]
      ]
    },
    {
      expected: "Fungi",
      ranked: [
        ["Other", 0.98],
        ["Fungi", 0.02]
      ]
    },
    {
      expected: "Plantae",
      ranked: [
        ["Insecta", 0.9],
        ["Plantae", 0.1]
      ]
    },
    {
      expected: "Plantae",
      ranked: [
        ["Plantae", 0.64],
        ["Fungi", 0.36]
      ]
    }
  ];
  assert.deepEqual(summarize(rows), { n: 4, top: 2, correct: 1, wrong: 1, uncertain: 2 });
});
test("Broad animal scores combine across the four animal groups", () => {
  const ranked = [
    ["Fungi", 0.33],
    ["Animalia", 0.28],
    ["Aves", 0.2],
    ["Mammalia", 0.1],
    ["Insecta", 0.09]
  ];
  const animal = { expected: "Insecta", ranked };
  assert.equal(summarize([animal]).uncertain, 1);
  assert.deepEqual(summarize([animal, { expected: null, ranked }], 0.65, true), {
    n: 2,
    top: 1,
    correct: 1,
    wrong: 1,
    uncertain: 0
  });
});
