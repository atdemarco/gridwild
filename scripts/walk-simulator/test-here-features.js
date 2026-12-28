/* global window, document, Event, DOMPoint */
const assert = require("node:assert/strict");

module.exports = async function checkFeatures(page, webgl) {
  page.setDefaultTimeout(10000);
  const viewport = "#gwHereImmersiveViewport";
  const card = page.locator("#gwHereInspect");
  const layer = kind => page.locator(viewport + ' [data-layer="' + kind + '"]');
  const tap = (x,y) => page.touchscreen.tap(x,y);
  await page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  await page.waitForSelector(viewport + " [data-pick^='building:']");
  await page.waitForTimeout(1100);
  assert.equal(await page.locator(viewport + " canvas").count(), webgl ? 1 : 0);

  await page.evaluate(() => window.GridWildPaths.configure({ enabled: true, streets: true }));
  await tap(236, 444);
  await card.getByText("Path details").tap();
  await layer("path-ribbon").waitFor();
  const header = page.locator("#gwPaths [data-fold] small");
  await page.evaluate(() => window.GridWildUnits.setMetricEnabled(true));
  assert.match(await header.innerText(), /\d (km|m)\b/i);
  await page.evaluate(() => window.GridWildUnits.setMetricEnabled(false));
  assert.match(await header.innerText(), /\d (ft|yd|mi)\b/i);
  const colors = () => layer("path-ribbon").evaluate(el => {
    const palette = new Set(window.GridWildPaths.getRibbon().samples.map(s => s.color));
    return [...el.querySelectorAll("path")].slice(1).every(p => palette.has(p.getAttribute("stroke")));
  });
  assert.ok(await colors());
  await page.selectOption("#gwPaths [data-option=ribbon]", "off");
  await page.waitForFunction(() => document.querySelector('[data-layer="path-ribbon"] path:nth-child(2)')?.getAttribute("stroke") === "#ffedaa");
  await page.tap("#gwPaths [data-fold]");
  const ribbonPoint = await layer("path-ribbon").locator("path").first().evaluate(path => {
    let best = null, nearest = Infinity;
    for (let i = 0; i < path.getTotalLength(); i += 1) {
      const { x, y } = path.getPointAtLength(i).matrixTransform(path.getScreenCTM());
      const distance = Math.hypot(x-236, y-444);
      if (distance < nearest) {
        nearest = distance;
        best = [x,y];
      }
    }
    return best;
  });
  await tap(...ribbonPoint);
  assert.match(await card.locator(".head small").innerText(), /Selected/i, await card.innerText());
  await card.getByText("Path details").tap();
  await page.waitForSelector("#gwPaths .gp-body");
  await page.tap("#gwPaths [data-close]");
  await layer("path-ribbon").waitFor({ state: "detached" });

  await page.evaluate(async () => {
    await window.ensureGridWildLocalNichesLoaded();
    const grid = window.GridWildGrid;
    const { ix, iy } = grid.centerCell();
    const at = (x,y) => window.map.options.crs.unproject(
      window.L.point((ix+x)*grid.gridSizeM, (iy+y)*grid.gridSizeM));
    const p = at(1.5, 1.5);
    const boundary = [at(-1,0),at(3,0),at(3,3),at(-1,3)];
    const survey = { id: "test", name: "Creek watch", geometries: {
      boundary, paths: [[at(0,1.5),at(3,1.5)]],
      denseZones: [[at(1,1),at(2,1),at(2,2),at(1,2)]],
      exclusions: [[at(0,1),at(1,1),at(1,2)]],
      assets: [{ ...p, name: "Water station", icon: "W" }]
    }};
    const other = { id: "joined", name: "Imported", geometries: { boundary: [
      { geojson: { type: "Polygon", coordinates: [[...boundary, boundary[0]].map(pt => [pt.lng,pt.lat])] } }
    ]}};
    const distant = { id: "far", name: "Far away", geometries: {
      boundary: [at(500,500),at(501,500),at(501,501)], assets: [at(500,500)]
    }};
    window.__gwState.surveys = [survey, other, distant, ...["hidden","unjoined"].map(id => ({ ...survey, id }))];
    window.__gwState.playerSurveys = window.__gwState.surveys.map(({ id }) =>
      ({ survey_id: id, joined: id !== "unjoined", visible: id !== "hidden" }));
    window.__gwState.surveyDataLoaded = true;
    document.getElementById("toggleSurveyView").checked = true;
    window.dispatchEvent(new Event("gwSurveyDataReady"));
    window.GridWildLocalNiches.addRuntimeNiche({ id: "test-niche", source_key: "test-niche",
      title: "Creek edge", centroid_lat: p.lat, centroid_lng: p.lng, metrics: {},
      grid_cell_ids: [(ix+1)+","+(iy+1)] });
    const patches = window.GridWildPatches;
    const preview = { id: "preview", name: "New park", boundary };
    patches.locationPatches.previewed = () => [preview, preview];
    patches.getPatches = () => [{ id: "saved", name: "Saved park", boundary }, preview];
    patches.setVisible(true);
    window.dispatchEvent(new Event("gwPatchPreviewsChanged"));
  });
  await layer("survey-asset").waitFor();
  await layer("niches").first().waitFor();
  for (const kind of ["asset","route","exclusion","dense"]) assert.equal(await layer("survey-"+kind).count(),1,kind);
  assert.equal(await layer("survey-boundary").count(), 2);
  assert.equal(await layer("patch-outline").count(), 2);

  const [x,y] = await layer("survey-asset").locator("circle").evaluate(el => {
    const p = new DOMPoint(el.cx.baseVal.value,el.cy.baseVal.value).matrixTransform(el.getScreenCTM());
    return [p.x, p.y];
  });
  await tap(x,y);
  await card.locator(".head strong").waitFor();
  assert.equal(await card.locator(".head strong").innerText(), "Water station", JSON.stringify({x,y}));
  await card.getByText("Ground square").waitFor();
  await card.getByText("Details", { exact:true }).tap();
  await page.tap("#gwSurveyInfoClose");
  await card.locator(".matches").getByText(/Route/).tap();
  assert.match(await card.locator(".head").innerText(), /Route/i);
  const nicheTitle = await page.evaluate(() =>
    window.GridWildLocalNiches.getNiches().find(n => n.id === "test-niche").title);
  await card.locator(".matches").getByText(/^Niche ·/).tap();
  assert.equal(await card.locator(".head strong").innerText(), nicheTitle);
  await page.waitForSelector(viewport + ' [data-layer="niches"] polygon[stroke="#ffe199"]');
  await card.getByText("Details", { exact:true }).tap();
  await page.tap("#gwNicheHeaderCloseBtn");
  await page.evaluate(() => window.GridWildLocalNiches.setVisible(false));
  await layer("niches").first().waitFor({state:"detached"});
  await card.waitFor({state:"detached"});
  await page.evaluate(() => window.GridWildSurveyLayer.setSurveyViewEnabled(false));
  await layer("survey-asset").waitFor({state:"detached"});
  const patchPoint = await layer("patch-outline").first().locator("path").first().evaluate(path => {
    const point = path.getPointAtLength(path.getTotalLength() * 0.14).matrixTransform(path.getScreenCTM());
    return [point.x, point.y];
  });
  await tap(...patchPoint);
  await card.locator(".head strong").waitFor();
  if (await card.locator(".head strong").innerText() !== "New park")
    await card.locator(".matches").getByText(/New park/).tap();
  await card.getByText("Raise", { exact: true }).tap();
  await page.waitForSelector(viewport + ' [data-layer="patch-outline"][aria-label="New park"] path[stroke-width="7"]');
  await card.getByText("Ground square").waitFor();
  const raised = layer("patch-outline").locator('path[stroke-width="7"]');
  const middle = await raised.first().evaluate(path => {
    const box = path.getBoundingClientRect();
    return [box.left + box.width/2, box.top + box.height/2];
  });
  await tap(...middle);
  await page.waitForTimeout(500);
  assert.ok(await raised.count(), "Inspecting the interior keeps the patch raised");
  await tap(90, 401);
  await raised.first().waitFor({state:"detached"});
  assert.equal(await layer("patch-outline").count(), 2, "Saved outlines remain");
  await card.waitFor();
  await page.evaluate(() => {
    window.GridWildPatches.setVisible(false);
  });
  await layer("patch-outline").first().waitFor({state:"detached"});
  assert.equal(await page.locator(viewport + ' [data-layer^="survey-"]').count(),0);
  assert.ok(await page.evaluate(() => window.GridWildHerePanel.isImmersed() && window.__gwState.lockToLocation));
  console.log(webgl ? "WebGL" : "SVG", "standalone path ribbon, patches, niche and joined survey checks passed");
};
