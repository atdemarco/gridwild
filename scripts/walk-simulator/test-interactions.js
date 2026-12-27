/* global window */
const assert = require("node:assert/strict");

// These points are in the simulator's initial Rabaut Park view at 390 x 844.
module.exports = async function checkInteractions(page, webgl) {
  page.setDefaultTimeout(6000);
  const viewport = "#gwHereImmersiveViewport";
  const card = page.locator("#gwHereInspect");
  const tap = (x, y) => page.touchscreen.tap(x, y);
  await page.waitForSelector(viewport + " [data-pick^='building:']");
  await page.waitForTimeout(1100);
  assert.equal(await page.locator(viewport + " canvas").count(), webgl ? 1 : 0);
  await page.evaluate(() => {
    window.GridWildPaths.configure({ enabled: true, streets: true });
    const api = window.GridWildGrid;
    const original = api.metadataRecordsForCells;
    api.metadataRecordsForCells = (cells, ...args) => {
      if (cells.length !== 1) return original.call(api, cells, ...args);
      const key = cells[0].key;
      const records = (genus) =>
        new Map([[key, { count: 2, genera: [{ genus_name: genus, count: 2 }] }]]);
      if (!window.resolveFirst) {
        return new Promise((resolve) => {
          window.resolveFirst = () => resolve(records("Quercus"));
        });
      }
      window.noteSquare = key;
      api.metadataRecordsForCells = original;
      return Promise.resolve(records("Acer"));
    };
  });
  // Open ground beside the park. (180, 590) falls on Columbia Road's pavement.
  const check = await require("./test-feedback")(page);
  await tap(137, 526);
  await card.getByText("Grid square").waitFor();
  await check("square",{layer:"inspected-cell"});
  if (await page.evaluate(() => !!window.GridWildHereIlluminated))
    assert.ok(await page.locator(viewport+' [data-layer="selection-corners"]').first().getAttribute("d"));
  // At the Walk camera's 61° pitch, the former 48° target is Harvard Street.
  // Aim at the row of buildings above it, keeping the old framing testable.
  const walk = await page.evaluate(() => window.GridWildHerePanel.getVistaScene().view.pitchDeg > 55);
  if (walk) await tap(198, 330);
  else await tap(162, 371);
  await card.getByText("Building", { exact: true }).waitFor();
  await card.getByText("Ground square").waitFor();
  await card.getByText("Acer").waitFor();
  await page.evaluate(() => window.resolveFirst());
  assert.equal(await card.locator(".genus").innerText(), "Acer");
  await card.locator(".genus").tap();
  await page.waitForSelector(".gw-codex-backdrop");
  assert.match(await page.locator(".gw-codex-backdrop").innerText(), /Acer/i);
  await page.tap("#gwCodexBack");
  await card.getByText("Field note").tap();
  await page.fill("#gwHudFieldNoteText", "Test from a 3D tap");
  await page.tap("[data-gw-note-save]");
  await page.waitForFunction(() => window.GridWildDraftObservations.getActiveDraftId());
  const [draft, expected] = await page.evaluate(() => {
    const api = window.GridWildDraftObservations;
    return [api.getDraft(api.getActiveDraftId()), window.noteSquare];
  });
  assert.equal(draft.notes, "Test from a 3D tap");
  assert.equal(draft.location.cellKey, expected);
  await tap(120, 459);
  await card.getByText("Harvard Street Northwest", { exact: true }).waitFor();
  await tap(236, 444);
  await card.getByText("Trail", { exact: true }).waitFor();
  await card.getByText("Path details").tap();
  await page.tap("#gwPaths [data-close]");
  await page.evaluate(() => { window.feedbackLog.length = 0; });
  await tap(215, 420);
  await tap(215, 420);
  await card.getByText("Rabaut Park", { exact: true }).waitFor();
  await page.waitForSelector(viewport + ' [data-layer="patch-outline"]');
  await check("patch",{layer:"patch-outline"});
  assert.ok(
    await page.evaluate(
      () => !window.GridWildSelectionTool.getSelection() && window.__gwState.lockToLocation
    )
  );
  await card.getByText("Details").tap();
  await page.waitForSelector(".gw-patch-peek-backdrop");
  await page.tap("#gwPatchPeekCloseBtn");
  if (await page.evaluate(() => !!window.GridWildHereDiscovery)) {
    assert.ok(await page.evaluate(() => {
      const patch = window.GridWildPatches.locationPatches.previewed()
        .find(p => (p.name || p.title) === "Rabaut Park");
      return window.GridWildHerePanel.raiseLocationPatch(patch) &&
        window.GridWildHerePanel.isImmersed() && window.__gwState.lockToLocation &&
        !window.GridWildSelectionTool.getSelection();
    }), "Raising the local patch from the banner keeps GPS follow");
    await card.getByText("Rabaut Park", { exact: true }).waitFor();
  }
  await page.mouse.move(254, 573);
  await page.mouse.down();
  await page.waitForTimeout(690);
  await page.mouse.up();
  const note = page.locator('[data-gw-hud-action="field-note"]');
  await note.waitFor();
  const box = await note.boundingBox();
  assert.ok(box.y > 0 && box.y + box.height <= page.viewportSize().height);
  await page.keyboard.press("Escape");
  await page.mouse.move(175, 460);
  await page.mouse.down();
  await page.mouse.move(260, 460, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  assert.equal(await card.count(), 0);
  await page.waitForTimeout(400);
  assert.equal(await page.locator(viewport+" [data-feedback]").count(),0);
  await page.evaluate(() => { window.feedbackLog.length = 0; });
  await page.emulateMedia({reducedMotion:"reduce"});
  await tap(137,526);
  await card.waitFor();
  await page.waitForSelector(viewport+' [data-layer="inspected-cell"]');
  await check(null);
  console.log(
    webgl ? "WebGL" : "SVG",
    "3D picking, delayed metadata, field notes, paths, patches and gestures passed"
  );
};
