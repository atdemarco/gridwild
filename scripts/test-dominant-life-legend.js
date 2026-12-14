const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function fixture(highContrast = false) {
  const window = {
    __gwState: { activeLens: "dominantlife", highContrastLensEnabled: highContrast }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/gw-lenses.js"), "utf8"), {
    window
  });
  return window;
}
test("shared Dominant Life categories preserve the existing map hues and include the fallback", () => {
  const { GWLenses: lenses } = fixture(),
    expected = { Plantae: 120, Aves: 210, Insecta: 10, Fungi: 285, Mammalia: 42, Unknown: 0 };
  assert.equal(lenses.dominantLifeGroups.length, 6);
  for (const group of lenses.dominantLifeGroups) {
    assert.equal(group.hue, expected[group.iconic]);
    assert.equal(
      lenses.recipes.dominantlife({ dominant_iconic: group.iconic, count: 18 }).hue,
      expected[group.iconic]
    );
    assert(group.label && group.icon);
  }
  assert(Object.isFrozen(lenses.dominantLifeGroups));
  assert(lenses.dominantLifeGroups.every(Object.isFrozen));
});
test("unmapped and missing life groups use the legend's Other mapping", () => {
  const { GWLenses: lenses } = fixture(),
    other = lenses.dominantLifeGroups.find((g) => g.iconic === "Unknown");
  for (const iconic of ["Arachnida", "Reptilia", "Mollusca", null, undefined])
    assert.equal(
      lenses.recipes.dominantlife({ dominant_iconic: iconic, count: 18 }).hue,
      other.hue
    );
});
test("contrast changes strength but preserves the group-to-hue assignment", () => {
  const normal = fixture(),
    contrast = fixture(true);
  for (const group of normal.GWLenses.dominantLifeGroups) {
    const m = { dominant_iconic: group.iconic, count: 30 },
      a = normal.GWLenses.compose(m),
      b = contrast.GWLenses.compose(m);
    assert(a.fillColor.startsWith(`hsl(${group.hue.toFixed(1)},`));
    assert(b.fillColor.startsWith(`hsl(${group.hue.toFixed(1)},`));
    assert.notEqual(a.fillColor, b.fillColor);
  }
  assert.equal(
    normal.GWLenses.compose({ dominant_iconic: "Plantae", count: 30 }).fillColor,
    "hsl(120.0,58.0%,48.0%)"
  );
});
test("observation volume varies brightness and opacity without changing the categorical hue", () => {
  const { GWLenses: lenses } = fixture();
  for (const group of lenses.dominantLifeGroups) {
    const low = lenses.recipes.dominantlife({ dominant_iconic: group.iconic, count: 1 }),
      high = lenses.recipes.dominantlife({ dominant_iconic: group.iconic, count: 30 });
    assert.equal(low.hue, high.hue);
    assert(high.alpha > low.alpha);
    assert(high.light < low.light);
  }
});
