/* global window, document, CustomEvent */
const assert = require("node:assert/strict");

module.exports = async function checkLabels(page, webgl) {
  const viewport = "#gwHereImmersiveViewport";
  const initialRoad = page.locator(viewport + ' [data-layer="osm-road-label"][aria-label="Harvard Street Northwest"]');
  await initialRoad.waitFor();
  await page.waitForTimeout(900);
  assert.equal(await page.locator(viewport + " canvas").count(), webgl ? 1 : 0);
  async function check(host) {
    // Resolve the SVG and measure in one task. Walking replaces it on each draw.
    const rows = await page.evaluate(selector => {
      const svg = document.querySelector(selector + ' svg[role="img"]');
      const box = el => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
      };
      const scale = Math.hypot(svg.getScreenCTM().a, svg.getScreenCTM().b);
      return {
        viewport: box(svg),
        player: box(svg.querySelector("[data-character]")),
        labels: [...svg.querySelectorAll('[data-layer$="-label"]')].map(node => {
          const text = node.querySelector("text");
          return { ...box(node), name: node.getAttribute("aria-label"), kind: node.dataset.layer,
            angle: text.transform.baseVal[0].angle, px: scale * Number(text.getAttribute("font-size")) };
        })
      };
    }, host);
    assert.ok(rows.viewport.right > rows.viewport.x, "Hidden 3D view " + host);
    const names = new Set();
    const occupied = [rows.player];
    for (const row of rows.labels) {
      assert.ok(!names.has(row.name), "Duplicate " + row.name);
      names.add(row.name);
      assert.ok(row.px >= (host === viewport ? 11 : 10), JSON.stringify(row));
      if (row.kind !== "osm-road-label") assert.equal(row.angle, 0);
      else assert.ok(Math.abs(row.angle) <= 90);
      const v = rows.viewport;
      assert.ok(row.x >= v.x && row.y >= v.y && row.right <= v.right && row.bottom <= v.bottom,
        "Clipped " + JSON.stringify(row));
      for (const b of occupied) {
        assert.ok(row.right <= b.x || row.x >= b.right || row.bottom <= b.y || row.y >= b.bottom,
          "Overlap " + JSON.stringify([row, b]));
      }
      occupied.push(row);
    }
    return rows.labels;
  }
  const first = await check(viewport);
  assert.ok(first.some(r => r.name === "Rabaut Park"));
  assert.ok(first.some(r => r.angle !== 0));
  const road = await initialRoad.boundingBox();
  await page.touchscreen.tap(road.x + road.width / 2, road.y + road.height / 2);
  await page.locator("#gwHereInspect").getByText("Harvard Street Northwest", { exact: true }).waitFor({ timeout: 5000 });
  await page.locator("#gwHereInspect .close").tap();
  const counts = [];
  for (const [width, height] of [[390,844], [844,390], [320,640]]) {
    await page.setViewportSize({ width, height });
    for (const detail of [45, 128, 270, 0]) {
      await page.evaluate(value => window.dispatchEvent(new CustomEvent("gwHereHeading", {detail:value})), detail);
      await page.waitForTimeout(750);
      counts.push((await check(viewport)).length);
    }
  }
  await page.evaluate(() => window.GridWildHerePanel.setImmersed(false));
  await page.waitForSelector("#gwHereMap.is-3d [data-character]");
  const inset = await check("#gwHereMap");
  assert.ok(inset.length > 0, "Expected at least one readable name in the inset");
  console.log({ webgl, initial: first.map(r => r.name), counts, inset: inset.length });
};
