/* global window, document, DOMPoint */
const assert = require("node:assert/strict");
module.exports = async function testSegments(page, requests, mobile) {
  const tap = async (selector) => {
    await page.tap(selector);
    await page.waitForTimeout(160);
  };
  const shot = async (name) => {
    if (process.env.GW_SURVEY_PREVIEWS)
      await page.screenshot({
        path:
          process.env.GW_SURVEY_PREVIEWS +
          "/segments-" +
          name +
          (mobile ? "-mobile" : "-desktop") +
          ".png"
      });
  };
  const save = async () => {
    await tap("#gwCdSave");
    await page.waitForFunction(
      () => document.querySelector("#gwCdSaveStatus").textContent === "Saved to GridWild"
    );
    return requests.at(-1).survey.geometries;
  };
  const line = page.locator("[data-layer=map-segments] path:nth-child(2)");
  const pick = async (ratio) => {
    await line.waitFor({ state: "attached" });
    const xy = await line.evaluate((path, t) => {
      const pos = path.getPointAtLength(path.getTotalLength() * t);
      const q = new DOMPoint(pos.x, pos.y).matrixTransform(path.getScreenCTM());
      return [q.x, q.y];
    }, ratio);
    await page.touchscreen.tap(...xy);
    await page.waitForTimeout(130);
  };
  await page.evaluate(() => {
    window.map.setZoom(19, { animate: false });
    window.GridWildOsmFeaturesLayer.readPlanningFeatures = async (bounds) => {
      const center = (window.anchor ||= bounds.getCenter());
      const at = (x, y) => ({ lat: center.lat + y * 0.00005, lng: center.lng + x * 0.00005 });
      const f = (name, highway, y, id) => ({
        id,
        tags: { highway, name },
        points: [at(-2, y), at(0, y + 0.15), at(2, y)]
      });
      return {
        roads: [f("Willow Way", "residential", -1.4, 2), f("Expressway", "motorway", 0, 3)],
        trails: [f("Creek trail", "path", 1.4, 1), f("Woodland trail", "path", 0, 4)]
      };
    };
    window.GridWildSurveyDesigner.open();
  });
  await page.waitForTimeout(300);
  if (mobile) await tap("[data-panel=details]");
  await page.fill("#gwCdName", "Roads and paths");
  if (mobile) await tap("[data-panel=map]");
  await tap("[data-tool=path]");
  await tap("#gwCdSegments");
  const add = page.locator("[data-segment=add]");
  const ready = () =>
    page.locator(".gw-map-segments output").filter({ hasText: "Tap mint" }).waitFor();
  await ready();
  await pick(0.13);
  assert.ok(await add.isEnabled());
  await shot("2d");
  await pick(0.76);
  assert.match(await add.innerText(), /Add 2/);
  await tap("[data-segment=add]");
  if (mobile) await tap("[data-action=cancel]");
  await tap("#gwCdUndo");
  await tap("#gwCdRedo");
  const before = await save();
  assert.equal(before.paths.length, 2);
  assert.ok(before.paths.every((row) => row.length === 3));
  await tap("#gwCdPreview");
  await tap("[data-place=path]");
  await tap("[data-place=segments]");
  await ready();
  await pick(0.5);
  await shot("3d");
  assert.ok(await add.isEnabled());
  await tap("[data-segment=cancel]");
  await tap("[data-place=segments]");
  await ready();
  assert.ok(await add.isDisabled());
  await pick(0.5);
  await tap("[data-segment=add]");
  await page.locator("[data-place=reshape]").waitFor();
  const after = await save();
  assert.deepEqual(after.paths.slice(0, 2), before.paths);
  assert.deepEqual(after.labels.paths.slice().sort(), [
    "Creek trail",
    "Willow Way",
    "Woodland trail"
  ]);
  await tap("[data-back]");
  assert.deepEqual((await save()).paths, after.paths);
  await page.evaluate(() => {
    window.GridWildOsmFeaturesLayer.readPlanningFeatures = async (bounds) => {
      const { lat, lng } = bounds.getCenter();
      const line = (x, y) => ({
        tags: { highway: "footway", name: "Park walk" },
        points: [
          { lat, lng },
          { lat: lat + y * 0.0001, lng: lng + x * 0.0001 }
        ]
      });
      return { trails: [line(-1, 0), line(1, 0), line(0, 1)] };
    };
  });
  await tap("[data-tool=path]");
  await tap("#gwCdSegments");
  await ready();
  const center = await page.locator("#gwSurveyDesignerMap").boundingBox();
  const junction = async () => {
    await page.touchscreen.tap(center.x + center.width / 2, center.y + center.height / 2);
    await page.locator(".gw-segment-choices button").first().waitFor();
    assert.equal(await page.locator(".gw-segment-choices button").count(), 3);
  };
  await junction();
  await tap(".gw-segment-choices button:has-text('←')");
  await junction();
  await tap(".gw-segment-choices button:has-text('→')");
  await tap("[data-segment=add]");
  const fork = await save();
  assert.deepEqual(fork.labels.paths.slice(-2), ["Park walk", "Park walk · 2"]);
  assert.equal(fork.paths.length, 5);
  console.log(
    "Passed mapped section selection in 2D and 3D, cancellation, undo, redo, duplicate checks and saving",
    mobile ? "mobile" : "desktop"
  );
};
