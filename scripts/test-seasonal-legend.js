const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
function fixture(contrast = false) {
  const window = { __gwState: { activeLens: "seasonalpulse", highContrastLensEnabled: contrast } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/gw-lenses.js"), "utf8"), {
    window
  });
  return window.GWLenses;
}
test("the shared month table contains exactly twelve calendar-ordered initials and full names", () => {
  const months = fixture().seasonalityMonths;
  assert.equal(months.length, 12);
  assert.equal(months.map((m) => m.initial).join(" "), "J F M A M J J A S O N D");
  assert.equal(months.map((m) => m.month).join(","), "1,2,3,4,5,6,7,8,9,10,11,12");
  assert.equal(months[0].label, "January");
  assert.equal(months[11].label, "December");
  assert.equal(new Set(months.map((m) => m.label)).size, 12);
  assert(Object.isFrozen(months));
  assert(months.every(Object.isFrozen));
});
test("each month preserves the map's original hue and matches the shared palette", () => {
  const lenses = fixture();
  for (const month of lenses.seasonalityMonths) {
    const actual = lenses.recipes.seasonalpulse({
      peak_month: month.month,
      seasonal_strength: 0.75
    });
    assert.equal(actual.hue, month.hue);
    assert(Math.abs(actual.hue - ((month.month - 1) / 12) * 360) < 1e-9);
  }
});
test("all twelve colors remain distinct and month-correct in normal and high contrast", () => {
  for (const contrast of [false, true]) {
    const lenses = fixture(contrast),
      colors = [];
    for (const month of lenses.seasonalityMonths) {
      const style = lenses.compose({ peak_month: month.month, seasonal_strength: 0.75, count: 18 });
      assert(style.fillColor.startsWith(`hsl(${month.hue.toFixed(1)},`));
      colors.push(style.fillColor);
    }
    assert.equal(new Set(colors).size, 12);
  }
});
test("seasonal strength changes brightness and opacity without changing the month hue", () => {
  const lenses = fixture();
  for (const month of lenses.seasonalityMonths) {
    const low = lenses.recipes.seasonalpulse({ peak_month: month.month, seasonal_strength: 0 }),
      high = lenses.recipes.seasonalpulse({ peak_month: month.month, seasonal_strength: 1 });
    assert.equal(low.hue, high.hue);
    assert(high.alpha > low.alpha);
    assert(high.light < low.light);
  }
});
test("numeric month strings and the existing missing-month January fallback remain supported", () => {
  const lenses = fixture();
  for (const month of lenses.seasonalityMonths)
    assert.equal(lenses.recipes.seasonalpulse({ peak_month: String(month.month) }).hue, month.hue);
  for (const peak_month of [undefined, null, 0, ""])
    assert.equal(lenses.recipes.seasonalpulse({ peak_month }).hue, 0);
});
