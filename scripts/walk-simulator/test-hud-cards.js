/* global window, document, CustomEvent */
const assert = require("node:assert/strict");

module.exports = async function checkHudCards(page, webgl) {
  const scene = page.locator("#gwHereImmersiveViewport");
  const inspect = page.locator("#gwHereInspect");
  const nav = page.locator("#gwHereNavigation");
  const here = page.locator("#gwHudInvestigateBtn");
  const tap = selector => page.locator(selector).tap({ timeout: 5000 });
  const useWheel = async button => {
    await button.evaluate(el =>
      el.dispatchEvent(new CustomEvent("gwTourHighlight", { bubbles: true })));
    await button.tap({ timeout: 5000 });
  };
  const suspended = async () => {
    assert.equal(await nav.isVisible(), false);
    assert.equal(await inspect.isVisible(), false);
  };
  const stacked = async () => {
    await nav.waitFor();
    await inspect.waitFor();
    const banner = await nav.boundingBox();
    const card = await inspect.boundingBox();
    assert.ok(card.y >= banner.y + banner.height + 6, JSON.stringify({ card, banner }));
    assert.ok(card.y + card.height <= page.viewportSize().height - 100);
    const gap = (card.y + banner.y + banner.height) / 2;
    assert.ok(await scene.evaluate((host, y) =>
      host.contains(document.elementFromPoint(window.innerWidth / 2, y)), gap
    ), "The gap between the cards passes touches to the map");
    assert.ok(await page.evaluate(() => window.beforeSheet === document.getElementById("gwHereInspect")));
    assert.ok(await scene.isVisible());
  };

  await page.evaluate(() => {
    window.GridWildQuestLayer.setSmartQuestRouteEnabled(false);
    document.getElementById("gwHudViewSwitch").click();
  });
  await scene.locator("[data-character]").first().waitFor();
  assert.equal(await scene.locator("canvas").count(), webgl ? 1 : 0);
  await tap("#walkToggle");
  await tap("#walkQuest");
  await nav.waitFor();
  await page.touchscreen.tap(180, 590);
  await inspect.waitFor();
  await page.evaluate(() => window.beforeSheet = document.getElementById("gwHereInspect"));
  await stacked();
  await tap("#gwHereNavigation .gw-nav-status");
  await page.locator("#gwQuestCloseBtn").waitFor();
  await suspended();
  await tap("#gwQuestCloseBtn");
  await stacked();

  for (const name of ["Quest", "Me", "Info", "Community"]) {
    // The simulator disables Party's launcher. Exercise the sheet without joining a party.
    if (name === "Community") await page.evaluate(() => window.GridWildSheets.open("community"));
    else await tap("#btn" + name);
    const sheet = "#sheet" + name + ".is-open";
    await page.locator(sheet).waitFor();
    await suspended();
    await tap(sheet + " [data-close-sheet]");
    await stacked();
  }
  await useWheel(here);
  await page.locator("#gwHereTitle").waitFor();
  await suspended();
  await here.tap({ timeout: 5000 });
  await stacked();
  const layers = page.locator("#gwHudGeometryToggle");
  await useWheel(layers);
  await page.locator("#gwHudTaxaFilter").waitFor();
  await suspended();
  await layers.tap({ timeout: 5000 });
  await stacked();

  await page.setViewportSize({ width: 320, height: 568 });
  await stacked();
  await tap("#btnQuest");
  await page.locator("#sheetQuest.is-open").waitFor();
  await suspended();
  await tap("#sheetQuest [data-close-sheet]");
  await stacked();
  // Guidance may disappear before inspection ends. Its space must collapse.
  const originalTop = (await inspect.boundingBox()).y;
  await tap("#walkToggle");
  await tap("#walkQuest");
  await nav.waitFor({ state: "detached" });
  assert.ok((await inspect.boundingBox()).y < originalTop);
  await tap("#gwHereInspect .close");
  await inspect.waitFor({ state: "detached" });
  console.log({ webgl, cards: "Quest Status, Quest, Me, Field, Party, Here and narrow-screen dismissal passed" });
};
