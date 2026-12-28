/* global window, document, CustomEvent */
const assert = require("node:assert/strict");

module.exports = async function checkPresence(page, webgl) {
  const disabled = new URL(page.url()).searchParams.has("presence3d");
  if (!disabled) {
    await page.locator("#walkToggle").tap();
    await page.locator("#walkExplorers").tap();
    await page.waitForFunction(() => document.querySelectorAll("#gwHereExplorers button svg path").length > 40,
      null, { timeout: 5000 });
    assert.equal(await page.locator("#gwHereExplorers .is-party").count(), 2);
    if (process.env.GW_PREVIEW) await page.screenshot({path: process.env.GW_PREVIEW});
    await page.locator("#walkToggle").tap();
    await page.locator("#walkExplorers").tap();
    await page.locator("#walkToggle").tap();
  }
  // Only this isolated browser test overrides the account and loads the real
  // poller. Never enable presence publishing in the local walking simulator.
  await page.addScriptTag({ path: "js/gw-presence.js" });
  const figures = page.locator("#gwHereExplorers button");
  const profile = page.locator(".gw-avatar-inspection-backdrop");
  await page.evaluate(async () => {
    const { lat, lng } = window.__gwLastUserLocation;
    const row = (id, extra = {}) => ({
      player_id: id, player: { display_name: id, archetype: "birder", color: "fern" },
      lat, lng, status: "online", visibility: "visible",
      last_seen_at: new Date().toISOString(), ...extra
    });
    const party = { id: "test", status: "active" };
    window.partyRow = row("Willow", { active_party: party, heading: 0 });
    window.otherRow = row("Sage", { player: { display_name: "Sage", archetype: "naturalist" } });
    window.crowd = Array.from({length: 12}, (_, i) => row("Walker " + i));
    window.mockRows = [window.otherRow, window.partyRow, row("self"),
      row("Hidden", { visibility: "hidden", active_party: party }),
      row("Offline", { status: "offline" }), row("Far", { lat: lat + 3 }),
      row("Expired", { last_seen_at: new Date(Date.now() - 121000).toISOString() })];
    window.polls = 0;
    window.GridWildPartyLive = { getActivePartyId: () => window.testParty };
    window.testParty = party.id;
    window.GridWildAccount = { isSignedIn: () => true, getSession: () => ({}) };
    window.__gwState.bootstrapReady = true;
    window.GridWildAPI = { ...window.GridWildAPI,
      getSessionToken: () => "fixture", getPlayerId: () => "self",
      getNearbyPlayerPresence: async () => { window.polls++; return { presences: window.mockRows }; },
      getPlayerInfo: async id => { window.lastProfile = id; return window.mockRows.find(p => p.player_id === id); }
    };
    window.refreshRows = async rows => {
      window.mockRows = rows;
      await window.GridWildPresence.pollNearby({force: true});
    };
    await window.refreshRows(window.mockRows);
  });
  if (disabled) {
    assert.equal(await figures.count(), 0);
    assert.equal(await page.evaluate(() => window.GridWildPresence.getNearby().length), 7);
    console.log({ webgl, disabled: true });
    return;
  }
  assert.equal(await figures.count(), 2);
  await page.waitForFunction(() => document.querySelectorAll("#gwHereExplorers button svg path").length > 20,
    null, { timeout: 5000 });
  assert.deepEqual(await figures.locator("span").allTextContents(), ["Willow", ""]);
  const stamp = await page.evaluate(async () => {
    window.originalRows = window.mockRows;
    const marker = {...window.partyRow,walk_party_id:"test",
      last_seen_at:new Date(Date.now()-185000).toISOString()};
    await window.refreshRows([marker]);
    return window.GridWildPresence.walkTime(marker);
  });
  assert.ok(stamp);
  assert.equal(await figures.locator("span").textContent(),stamp+" · Willow");
  assert.equal(await page.locator(".gw-presence-label").first().textContent(),stamp+" · Willow");
  await page.evaluate(() => {
    window.testParty = null;
    window.dispatchEvent(new CustomEvent("gwActivePartyChanged"));
  });
  assert.equal(await figures.count(),0);
  assert.equal(await page.locator(".gw-presence-label").count(),0);
  await page.evaluate(async () => {
    window.testParty = "test";
    await window.refreshRows([{...window.partyRow,walk_party_id:"test",
      last_seen_at:new Date(Date.now()-241000).toISOString()}]);
  });
  assert.equal(await figures.count(),0);
  await page.evaluate(()=>window.refreshRows(window.originalRows));
  console.log("Timed party markers on both HUDs, expiry and departure passed");
  await page.evaluate(async () => {
    const unread = (room_type, room_id, sender_player_id) =>
      ({room_type,room_id,sender_player_id,message_id:room_id,sender_name:sender_player_id});
    window.incoming = [unread("direct","dm","Sage"), unread("party","test","Willow")];
    window.GridWildAPI.getPlayerInteractions = async (seen = []) => {
      window.incoming = window.incoming.filter(row => !seen.includes(row.message_id));
      return {unread_chats:window.incoming};
    };
    await window.GridWildPlayerInteractions.refresh();
  });
  const cues = page.locator("#gwHereExplorers [data-chat-kind]");
  assert.equal(await cues.count(), 2);
  assert.equal(await page.locator(".gw-presence-marker [data-chat-kind]").count(), 2);
  assert.deepEqual(await cues.allTextContents(), ["",""]);
  await page.evaluate(() => {
    window.GridWildAPI.getChatMessages = async () => ({messages: [
      {id:"dm",body:"Hi",sender_player_id:"Sage",created_at:new Date().toISOString()}
    ]});
  });
  await page.locator('#gwHereExplorers [data-chat-kind="direct"]').tap({timeout:4000});
  await page.locator(".gw-direct-chat-modal").waitFor({timeout:4000});
  await page.waitForFunction(() => window.incoming.length === 1, null, {timeout:4000});
  assert.equal(await cues.count(),1);
  assert.equal(await cues.first().getAttribute("data-chat-kind"),"party");
  await page.evaluate(async () => {
    window.GridWildPlayerInteractions.closeDirectChat();
    window.incoming = [];
    await window.GridWildPlayerInteractions.refresh();
  });
  await cues.first().waitFor({state:"detached",timeout:4000});
  const marker = page.locator("#gwHereExplorers button.is-party");
  const dimensions = () => marker.evaluate(el => ({
    figure: el.querySelector("svg").getBoundingClientRect().width,
    label: el.querySelector("span").getBoundingClientRect().height,
    target: el.getBoundingClientRect().width
  }));
  const normal = await dimensions();
  const zoom = deltaY => page.locator("#gwHereImmersiveViewport").dispatchEvent("wheel", { deltaY });
  await zoom(500);
  await page.waitForFunction(() =>
    document.querySelector("#gwHereExplorers button.is-party svg")?.getBoundingClientRect().width < 40);
  const overview = await dimensions();
  assert.ok(overview.figure < normal.figure * 0.65);
  assert.equal(overview.label, normal.label);
  assert.equal(overview.target, normal.target);
  await zoom(-500);
  await page.waitForFunction(() =>
    document.querySelector("#gwHereExplorers button.is-party svg")?.getBoundingClientRect().width > 58);
  const boxes = await figures.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
  assert.ok(Math.abs(boxes[0].x - boxes[1].x) >= 54);
  // Initial load and three explicit fixture changes. No zoom or marker polling.
  assert.equal(await page.evaluate(() => window.polls), 4);
  const touch = box => page.touchscreen.tap(box.x + 26, box.y + 26);
  await touch(boxes[1]);
  await profile.waitFor({timeout: 4000});
  assert.equal(await page.evaluate(() => window.lastProfile), "Sage");
  await page.locator("#gwAvatarInspectionCloseBtn").tap();
  await page.evaluate(() => {
    window.testParty = null;
    window.dispatchEvent(new CustomEvent("gwActivePartyChanged"));
  });
  assert.equal(await page.locator("#gwHereExplorers .is-party").count(), 0);
  await page.evaluate(async () => {
    window.testParty = "test";
    await window.refreshRows([...window.crowd, window.partyRow]);
  });
  assert.equal(await figures.count(), 2);
  const group = page.locator("#gwHereExplorers button:has(b:not(:empty))").first();
  await touch(await group.boundingBox());
  const picker = page.locator(".gw-here-group");
  await picker.waitFor({timeout: 3000});
  assert.equal(await page.evaluate(() => window.lastProfile), "Sage", "No tap through the group picker");
  await page.evaluate(() => window.refreshRows(window.mockRows));
  assert.ok(await picker.isVisible(), "Routine polling keeps the picker open");
  await picker.locator(":scope > button").first().tap();
  await profile.waitFor({timeout: 4000});
  await page.evaluate(() => window.GridWildAvatarInspection.close());
  const moved = await page.evaluate(async () => {
    await window.refreshRows([window.partyRow]);
    const marker = document.querySelector("#gwHereExplorers button");
    const before = marker.style.transform;
    await window.refreshRows([{...window.partyRow, lat: window.partyRow.lat + 0.0005}]);
    return marker.isConnected && marker.style.transform !== before;
  });
  assert.ok(moved, "Location changes move the existing marker");
  await page.evaluate(async () => {
    await window.refreshRows([window.partyRow]);
    window.GridWildPresence.forgetPlayer("Willow");
  });
  assert.equal(await figures.count(), 0);
  await page.evaluate(() => window.refreshRows([{...window.partyRow,
    last_seen_at: new Date(Date.now() - 119000).toISOString()}]));
  assert.equal(await figures.count(), 1);
  await figures.first().waitFor({state: "detached", timeout: 4000});
  await page.evaluate(async () => {
    await window.refreshRows([window.partyRow]);
    let respond;
    window.GridWildAPI.getNearbyPlayerPresence = () => new Promise(resolve => { respond = resolve; });
    const request = window.GridWildPresence.pollNearby({force: true});
    window.GridWildPresence.clearLayer();
    respond({presences: [window.partyRow]});
    await request;
  });
  assert.equal(await figures.count(), 0);
  await page.evaluate(() => window.GridWildHerePanel.setImmersed(false));
  assert.equal(await page.locator("#gwHereExplorers").count(), 0);
  await page.evaluate(async () => {
    const api = window.GridWildAPI;
    api.getNearbyPlayerPresence = async () => ({ presences: [window.partyRow] });
    await window.GridWildPresence.pollNearby({force:true});
    const chat = {room_type:"direct",room_id:"willow",sender_player_id:"Willow",message_id:"second"};
    api.getPlayerInteractions = async (seen = []) => {
      if (seen.includes("second")) window.receivedRead = true;
      return {unread_chats:window.receivedRead ? [] : [chat]};
    };
    api.getChatMessages = async () => ({messages:[
      {id:"second",body:"Hello",sender_player_id:"Willow",created_at:new Date().toISOString()}
    ]});
    await window.GridWildPlayerInteractions.refresh();
  });
  const bubble = page.locator('.gw-presence-marker [data-chat-kind="direct"]');
  await bubble.tap({timeout:5000});
  await page.waitForFunction(() => window.receivedRead, null, {timeout:5000});
  assert.equal(await bubble.count(),0);
  await page.evaluate(async () => {
    window.GridWildPlayerInteractions.closeDirectChat();
    window.GridWildPresence.clearLayer();
    window.receivedRead = false;
    await window.GridWildPlayerInteractions.openInbox();
  });
  assert.equal(await bubble.count(),0);
  const reminder = page.locator('[data-gw-unread-chat="direct:willow"]');
  await reminder.waitFor({timeout:4000});
  await page.evaluate(async () => {
    window.receivedRead = true; // read on a different device
    await window.GridWildPlayerInteractions.refresh();
  });
  await reminder.waitFor({state:"detached",timeout:4000});
  console.log({webgl, filtered: true, grouped: true, profiles: true, cleared: true});
};
