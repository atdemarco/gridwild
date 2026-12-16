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
test("the shared month table contains exactly twelve calendar-ordered full names", () => {
  const months = fixture().seasonalityMonths;
  assert.equal(months.length, 12);
  assert.equal(months.map((m) => m.month).join(","), "1,2,3,4,5,6,7,8,9,10,11,12");
  assert.equal(months[0].label, "January");
  assert.equal(months[11].label, "December");
  assert.equal(new Set(months.map((m) => m.label)).size, 12);
  assert(Object.isFrozen(months));
  assert(months.every(Object.isFrozen));
});
test("the map uses the shared seasonal palette with blue, green, gold and rust anchors", () => {
  const lenses = fixture();
  for (const month of lenses.seasonalityMonths) {
    const actual = lenses.recipes.seasonalpulse({
      peak_month: month.month,
      seasonal_strength: 0.75
    });
    assert.equal(actual.hue, month.hue);
  }
  const months = lenses.seasonalityMonths;
  assert(months[0].hue >= 190 && months[0].hue <= 230);
  assert(months[3].hue >= 90 && months[3].hue <= 145);
  assert(months[6].hue >= 35 && months[6].hue <= 55);
  assert(months[9].hue >= 0 && months[9].hue <= 25);
  assert.equal(lenses.seasonalitySeasons.map((s) => s.id).join(","), "winter,spring,summer,fall");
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
    const sample = { peak_month: month.month, count: 12 };
    const low = lenses.recipes.seasonalpulse({ ...sample, seasonal_strength: 1 / 12 }),
      high = lenses.recipes.seasonalpulse({ ...sample, seasonal_strength: 1 });
    assert.equal(low.hue, high.hue);
    assert(high.alpha > low.alpha);
    assert(high.light < low.light);
  }
});
test("observation volume limits peak opacity without changing the monthly colors", () => {
  for (const contrast of [false, true]) {
    const lenses = fixture(contrast);
    for (const { month } of lenses.seasonalityMonths) {
      const style = (count) => lenses.compose({ peak_month: month, seasonal_strength: 1, count });
      const single = style(1);
      const typical = style(10);
      const strong = style(30);
      assert.equal(single.fillColor, strong.fillColor);
      assert(single.fillOpacity < typical.fillOpacity);
      assert(typical.fillOpacity < strong.fillOpacity);
      assert.equal(strong.fillOpacity, style(100).fillOpacity);
      assert.equal(style(0), null);
      if (!contrast) {
        assert(
          Math.abs(single.fillOpacity - lenses.recipes.dominantlife({ count: 1 }).alpha) < 0.01
        );
        assert.equal(strong.fillOpacity, 0.8);
      }
    }
  }
});
test("numeric month strings and the existing missing-month January fallback remain supported", () => {
  const lenses = fixture();
  for (const month of lenses.seasonalityMonths)
    assert.equal(lenses.recipes.seasonalpulse({ peak_month: String(month.month) }).hue, month.hue);
  for (const peak_month of [undefined, null, 0, ""])
    assert.equal(lenses.recipes.seasonalpulse({ peak_month }).hue, lenses.seasonalityMonths[0].hue);
});
