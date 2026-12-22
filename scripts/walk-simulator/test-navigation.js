/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkNavigation(page, webgl) {
  const hud = page.locator("#gwHereNavigation");
  const scene = page.locator("#gwHereImmersiveViewport");
  const layer = (kind) => scene.locator('[data-layer="quest-' + kind + '"]');
  const smart = (value) => page.evaluate((enabled) =>
    window.GridWildQuestLayer.setSmartQuestRouteEnabled(enabled), value);
  const demo = async () => {
    await page.locator("#walkToggle").tap();
    await page.locator("#walkQuest").tap();
  };
  await page.evaluate(() => {
    const fetch = window.fetch;
    window.routeRequests = 0;
    window.fetch = (url, options) => {
      if (String(url).startsWith("https://routing.openstreetmap.de/")) window.routeRequests++;
      return fetch(url, options);
    };
  });
  await smart(false);
  await demo();
  await layer("bearing").waitFor();
  assert.equal(await layer("target-tether").count(), 0);
  assert.equal(await layer("target-beacon").count(), 1);
  assert.equal(await page.locator(".gw-active-quest-chip").isVisible(), false);
  await hud.locator(".gw-nav-status").tap();
  await page.locator("#gwQuestCloseBtn").tap();
  assert.equal(await scene.isVisible(), true);
  await smart(true);
  await layer("route").waitFor({ state: "attached", timeout: 12000 });
  assert.equal(await layer("bearing").count(), 0);
  const angle = () => hud.locator("svg").evaluate((svg) => svg.style.transform);
  const before = await angle();
  await page.mouse.move(165, 430);
  await page.mouse.down();
  await page.mouse.move(285, 430, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction((prior) =>
    document.querySelector("#gwHereNavigation svg").style.transform !== prior, before);
  const requests = await page.evaluate(() => window.routeRequests);
  assert.equal(requests, 1);
  await smart(false);
  await layer("bearing").waitFor();
  await page.locator("#walkSpeed").evaluate((select) => {
    select.value = "12";
    select.dispatchEvent(new window.Event("change"));
  });
  await page.keyboard.down("w");
  try {
    await hud.locator(".gw-nav-action").waitFor();
  } finally {
    await page.keyboard.up("w");
  }
  assert.match(await hud.innerText(), /Arrived/);
  assert.equal(await layer("bearing").count(), 0);
  await page.evaluate(() => {
    window.GridWildDraftObservations.startCaptureForNewObservation = () => window.cameraCalled = true;
  });
  await hud.locator(".gw-nav-action").tap();
  await page.waitForFunction(() => window.cameraCalled, null, { timeout: 4000 });
  await demo();
  await hud.waitFor({ state: "detached" });
  await layer("target-beacon").waitFor({ state: "detached" });
  await page.evaluate(() => {
    const cell = window.GridWildGrid.currentUserCell();
    window.testDestination = (target, type) => {
      const quest = { id: "alternate", title: "Walk test", status: "active", quest_type: type,
        recipe: { target, targetLocation: target.mode } };
      window.__gwState.quests = [quest];
      window.GridWildQuestLayer.embark(quest, { restore: true });
    };
    window.testDestination({ mode: "specific_square", ix: cell.ix + 200, iy: cell.iy + 500 });
  });
  // A horizontal or vertical SVG path can have a zero-height or zero-width
  // bounding box even with a visible stroke. Check the projected line itself.
  await layer("bearing").waitFor({ state: "attached" });
  assert.match(await layer("bearing").locator("path").first().getAttribute("d"), /^M.+L/);
  assert.equal(await layer("target-beacon").count(), 0);
  await page.evaluate(() => {
    const { ix, iy } = window.GridWildGrid.currentUserCell();
    window.GridWildQuestEvidence.getClaimedTargetCellKeys = () => new Set([ix + "," + iy]);
    window.testDestination({
      mode: "target_set",
      cells: [{ ix, iy }, { ix: ix + 1, iy: iy + 4 }, { ix: ix - 12, iy }]
    });
  });
  await layer("target-region").first().waitFor({ state: "attached", timeout: 8000 });
  assert.equal(await hud.locator(".gw-nav-action").isVisible(), false);
  assert.equal(await page.evaluate(() => {
    const { origin, destination, inside } = window.GridWildQuestLayer.getNavigation();
    return !inside && destination.lng > origin.lng && destination.lat > origin.lat;
  }), true);
  await page.evaluate(() => window.testDestination({ mode: "anywhere" }));
  await hud.waitFor({ state: "detached" });
  await layer("bearing").waitFor({ state: "detached" });
  assert.equal(await page.locator(".gw-active-quest-chip").isVisible(), true);
  await page.evaluate(() => {
    const { lat, lng } = window.__gwLastUserLocation;
    const rings = [[[-1,-1],[-1,1],[1,1],[1,-1]].map(([x,y]) =>
      ({ lat: lat + y * 0.00025, lng: lng + x * 0.00025 }))];
    window.testDestination({ mode: "patch_polygon", rings }, "identify");
    window.GridWildIdentify.openIdentifyDialog = (quest) => window.identifyCalled = quest.id;
  });
  await layer("patch").waitFor();
  await hud.getByText("Identify", { exact: true }).tap();
  await page.waitForFunction(() => window.identifyCalled === "alternate", null, { timeout: 4000 });
  await page.evaluate(() => window.GridWildHerePanel.setImmersed(false));
  assert.equal(await hud.count(), 0);
  assert.equal(await page.locator(".gw-active-quest-chip").isVisible(), true);
  console.log({ webgl, requests, arrival: "Observe and Identify", restored: true });
};
