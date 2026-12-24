/* global window, document */
const assert = require("node:assert/strict");

module.exports = async function checkQuestStart(page) {
  const toggle = () => page.evaluate(() => document.getElementById("gwHudViewSwitch").click());
  const nav = page.locator("#gwHereNavigation .gw-nav-status");
  const chip = page.locator(".gw-active-quest-chip");
  const tab = page.locator(".gw-hud-raise-tab-quest");
  const close = page.locator("#gwQuestCloseBtn");
  await toggle();
  await page.waitForSelector("#gwHereImmersiveViewport svg");
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const api = window.GridWildAPI;
    let row;
    api.createQuest = data => new Promise(resolve => {
      row = {...data, id:"walk-grid", player_quests:[]};
      window.saveQuest = () => resolve({quest: row});
    });
    api.getQuests = async () => ({quests:[]}); // Simulate the list lagging the save.
    api.acceptQuest = async () => ({player_quest:{status:"active",accepted_at:new Date().toISOString()}});
    api.setActiveQuest = async id => ({state:{active_quest_id:id}});
  });
  await page.mouse.move(254, 573);
  await page.mouse.down();
  await page.waitForTimeout(690);
  await page.mouse.up();
  await page.locator('[data-gw-hud-action="start-quest"]').tap();
  await nav.tap({timeout:15000});
  await page.locator("[data-pending-quest]").waitFor({timeout:4000});
  assert.equal(await page.locator("#gwQuestCompleteBtn").count(), 0);
  await page.evaluate(() => window.dispatchEvent(new window.Event("gwQuestDataReady")));
  assert.ok(await page.evaluate(() => window.GridWildQuestLayer.getActiveQuest()?._optimistic));
  await page.evaluate(() => window.saveQuest());
  await page.locator('[data-quest-status-id="walk-grid"]').waitFor({timeout:6000});
  await close.tap();
  await nav.tap({timeout:6000});
  await close.tap();
  await toggle();
  assert.ok(await chip.isVisible());
  await chip.locator(".gw-active-quest-collapse-btn").tap({timeout:5000});
  await toggle();
  await nav.waitFor({timeout:5000});
  await toggle();
  await tab.tap({timeout:5000});
  assert.ok(await chip.isVisible());
  console.log("Long-press grid quest, pending and saved status, 2D chip and collapsed tab passed");
};
