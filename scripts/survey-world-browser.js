/* global window, document */
const assert = require("node:assert/strict");
module.exports = async function testWorld(page, requests, mobile) {
  const stage = page.locator(".gw-plan-viewport");
  const wait = () => page.waitForTimeout(155);
  const shot = async (tag) => {
    if (process.env.GW_SURVEY_PREVIEWS)
      await page.screenshot({
        path:
          process.env.GW_SURVEY_PREVIEWS +
          "/survey-" +
          tag +
          (mobile ? "-mobile" : "-desktop") +
          ".png"
      });
  };
  const tap = async (s) => {
    await page.tap(s);
    await wait();
  };
  const action = (k) => tap("[data-place=" + k + "]");
  const pos = async (x, y) => {
    const box = await stage.boundingBox();
    return [box.x + box.width * x, box.y + box.height * y];
  };
  const point = async (x, y) => {
    await page.touchscreen.tap(...(await pos(x, y)));
    await wait();
  };
  const save = async () => {
    await tap("#gwCdSave");
    await page.waitForFunction(
      () => document.querySelector("#gwCdSaveStatus").textContent === "Saved to GridWild"
    );
    return requests.at(-1).survey.geometries;
  };
  await page.evaluate(() => window.GridWildSurveyDesigner.open());
  await wait();
  if (mobile) await tap("[data-panel=details]");
  await page.fill("#gwCdName", "Creekside census");
  if (mobile) await tap("[data-panel=map]");
  await tap("#gwCdPreview");
  await action("area");
  const count = () => page.locator(".gw-plan-hint").evaluate((el) => parseInt(el.textContent));
  const [x, y] = await pos(0.22, 0.52),
    [right] = await pos(0.78, 0.52);
  if (mobile) {
    const session = await page.context().newCDPSession(page);
    const touch = (type, a) =>
      session.send("Input.dispatchTouchEvent", { type, touchPoints: a ? [{ x: a, y }] : [] });
    await touch("touchStart", x);
    await touch("touchMove", right);
    await touch("touchEnd");
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(right, y, { steps: 4 });
    await page.mouse.up();
  }
  await wait();
  const initial = await count();
  assert.ok(initial >= 3, "expected several crossed cells, got " + initial);
  await action("erase");
  await point(0.5, 0.52);
  assert.equal(await count(), initial - 1);
  await action("undo");
  assert.equal(await count(), initial);
  await action("orbit");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 65, y);
  await page.mouse.up();
  await wait();
  assert.equal(await stage.locator('[data-layer="survey-drawing"] path').count(), 2);
  await action("orbit");
  await shot("brush");
  await action("done");
  await tap("#gwGeomEditSave");
  await action("reshape");
  await point(0.6, 0.63);
  await action("cancel");
  await action("deselect");
  await action("path");
  await point(0.29, 0.48);
  await point(0.55, 0.6);
  await point(0.7, 0.48);
  await action("done");
  await action("reshape");
  await point(0.38, 0.52);
  await action("done");
  await action("edit");
  await page.fill("#gwGeomLabel", "Stream transect");
  await tap("#gwGeomEditSave");
  await action("deselect");
  await action("area");
  await action("outline");
  await point(0.2, 0.55);
  await point(0.65, 0.4);
  await point(0.69, 0.58);
  await action("done");
  await page.selectOption("#gwGeomType", "exclusion");
  await tap("#gwGeomEditSave");
  await action("deselect");
  await action("asset");
  assert.equal(await page.locator("[data-model]").count(), 6);
  await tap("[data-model=camera_trap]");
  await shot("library");
  await point(0.5, 0.45);
  await action("move");
  await point(0.57, 0.46);
  await action("edit");
  assert.equal(await page.inputValue("#gwAssetEditType"), "camera_trap");
  await page.fill("#gwAssetEditName", "Creek camera");
  await tap("#gwAssetEditSave");
  await shot("models");
  const g = await save();
  assert.equal(g.assets[0].name, "Creek camera");
  assert.equal(g.paths[0].length, 4);
  assert.equal(g.labels.paths[0], "Stream transect");
  assert.equal(g.exclusions[0].length, 3);
  assert.equal(g.boundary[0].gridCells.length, initial);
  await action("delete");
  assert.equal(await stage.locator("[data-layer=survey-asset]").count(), 0);
  await action("undo");
  assert.equal(await stage.locator("[data-layer=survey-asset]").count(), 1);
  await tap("[data-back]");
  if (mobile) {
    await tap("[data-panel=objects]");
    await page
      .locator(".gw-cd-object-list button")
      .filter({ hasText: /^Boundary/ })
      .first()
      .tap();
    await tap("[data-action=repaint]");
    assert.match(await page.textContent(".gw-brush output"), new RegExp("· " + initial + " "));
    await page.touchscreen.tap(90, 225);
    await tap(".gw-brush button:text-is('Done')");
    const edited = await save();
    assert.equal(edited.boundary[0].gridCells.length, initial + 1);
    await tap("#gwCdPreview");
    await action("reshape");
    assert.equal(await count(), initial + 1);
    await action("cancel");
  } else assert.deepEqual(await save(), g);
  console.log(
    (mobile ? "Mobile" : "Desktop") +
      " 3D paint, reshape, station models, edit, undo, save and 2D round trip passed."
  );
};
