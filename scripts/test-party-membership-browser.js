/* global window, document, localStorage, api, GridWildAPI, GridWildParty, GridWildPartyLive, poll, confirmTitle, readAlerts */
// Two isolated mobile clients with a shared in-memory party. No production requests.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..", process.argv[2] || ".");
const party = {
  id: "walk",
  created_by: "adam",
  name: "Test walk",
  visibility: "public",
  status: "active",
  created_at: new Date().toISOString(),
  duration_minutes: 60
};
const names = { adam: "GridAdam", cain: "GridCain" };
const members = new Set(["adam"]);
const active = { adam: "walk", cain: null };
const events = [];
const writes = [];
const errors = [];
function record(player_id, event_type) {
  events.unshift({
    id: events.length + 1,
    player_id,
    event_type,
    party_id: "walk",
    created_at: new Date(Date.now() + events.length * 1000).toISOString()
  });
}
record("adam", "party_created");
async function phone(browser, me, oldEnd = false) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/*", (r) =>
    r.request().url() === "https://gridwild.test/"
      ? r.fulfill({ contentType: "text/html", body: '<div id="gwPartySheetBody"></div>' })
      : r.abort()
  );
  await page.goto("https://gridwild.test/");
  await page.exposeFunction("api", async (method, id, options) => {
    if (method === "getParty") {
      const requested = id || active[me];
      // As in get-party, a live read clears only this ended party on the server.
      if ((!id || options?.live) && requested === active[me] && party.status === "ended")
        active[me] = null;
      return requested
        ? {
            party,
            events,
            members: [...members].map((player_id) => ({
              player_id,
              party_id: "walk",
              role: player_id === "adam" ? "leader" : "member",
              players: { id: player_id, display_name: names[player_id] }
            }))
          }
        : { party: null };
    }
    if (method === "getNearbyParties")
      return { parties: party.visibility === "public" ? [party] : [] };
    if (method === "getPartyHistory") return { parties: [] };
    if (method === "getPartyRoute") return { route: [] };
    if (method === "getPlayerInfo") return { player: { display_name: names[id] } };
    if (method === "getChatMessages")
      return {
        messages: [
          {
            id: 1,
            sender: { display_name: "GridAdam" },
            body: "Welcome!",
            created_at: party.created_at
          }
        ]
      };
    writes.push([me, method, id]);
    if (method === "setActiveParty") active[me] = id;
    if (method === "leaveParty") {
      members.delete(me);
      record(me, "player_left");
    }
    if (method === "joinParty") {
      members.add(me);
      record(me, "player_joined");
    }
    return {};
  });
  await page.evaluate(
    ({ me, oldEnd }) => {
      if (oldEnd)
        localStorage.setItem(
          "gw_party_end_outbox_v1",
          JSON.stringify([{ party_id: "walk", last_error: "Only the party leader can do that." }])
        );
      window.__gwState = { bootstrapReady: true, activePartyId: null };
      window.GridWildAPI = { getPlayerId: () => me, getSessionToken: () => "test" };
      window.readAlerts = [];
      window.GridWildAlerts = {
        acknowledge: (read) => readAlerts.push(read),
        partyFinished: () => {}
      };
      for (const method of [
        "getParty",
        "getNearbyParties",
        "getPartyRoute",
        "getPartyHistory",
        "getChatMessages",
        "getPlayerInfo",
        "joinParty",
        "leaveParty",
        "setActiveParty",
        "endParty"
      ])
        GridWildAPI[method] = (id, options) => api(method, id, options);
      window.GridWildPolling = {
        active: () => true,
        every: (ms, run) => {
          if (ms === 15000) window.poll = run;
          else window.chatPoll = run;
          return () => {};
        }
      };
      window.GridWildQuests = {
        openQuestConfirmDialog: async (options) => {
          window.confirmTitle = options.title;
          return window.approve !== false;
        }
      };
    },
    { me, oldEnd }
  );
  for (const file of ["gw-links", "gw-chat", "gw-chat-cues", "gw-trip-finds", "gw-route-sync", "gw-party-live", "gw-party"])
    await page.addScriptTag({ path: path.join(root, "js", file + ".js") });
  await page.evaluate(async () => {
    await GridWildPartyLive.loadParty({ forceNearby: true });
    GridWildPartyLive.refreshPartySheet();
    GridWildParty.renderActivePartyHud();
  });
  return page;
}

// Exercise start, resume, final outbox drain and recap both before and after
// the new server endpoints roll out. An APK may be installed first.
async function walkCycle(page, bundled) {
  return page.evaluate(async (bundled) => {
    const calls = [], revisions = [];
    const live = GridWildPartyLive;
    const party = { id:"new-walk", created_by:"adam", name:"Park", route_batch:true,
      created_at:new Date(Date.now()-60000).toISOString(), duration_minutes:60, status:"active" };
    const route = [], weather = [{ player_id:"adam", conditions:{code:61} }];
    let current = null;
    Object.assign(GridWildAPI, {
      async createParty(name,quest,options) {
        calls.push("create");
        if (!bundled) return {party};
        if (options.activate) current=party.id;
        return {party,activated:!!options.activate};
      },
      async setActiveParty(id) { calls.push("set"); current=id; },
      async getParty(id, include) {
        calls.push("party");
        if (!(id || current)) return { party:null };
        if (!bundled) include = null;
        const extras = {};
        if (include?.nearby) extras.nearby=[];
        if (include?.history) extras.history=party.status==="ended"?[party]:[];
        if (include?.route==="recap") {
          if (include.route_sync) throw Error("A recap requested only route changes");
          extras.weather=weather;
          extras.route=route.slice();
        } else if (include?.route) {
          const base=include.route_sync?.since;
          revisions.push(base);
          extras.route=route.slice(base||0);
          extras.route_sync={party_id:party.id,base,revision:route.length,removed:[],next:null};
        }
        return {party:{...party},members:[{party_id:party.id,player_id:"adam",role:"leader"}],
          ...(bundled ? {extras} : {})};
      },
      async getNearbyParties() { calls.push("nearby"); return {parties:[]}; },
      async getPartyHistory() { calls.push("history"); return {parties:party.status==="ended"?[party]:[]}; },
      async getPartyRoute() { calls.push("route"); return {route:route.slice(),weather}; },
      async syncBackgroundPartyRoute(owner,id,points) {
        calls.push("upload");
        const accepted = points.map(p=> {
          route.push({party_id:id,player_id:owner,id:"p"+p.time,lat:p.lat,lng:p.lng,
            created_at:new Date(p.time).toISOString()});
          return {time:p.time,id:"p"+p.time};
        });
        return {processed:points.length,through:points.at(-1).time,accepted};
      },
      async endParty() {
        calls.push("end");
        party.status="ended";
        party.ended_at=new Date().toISOString();
        current=null;
        return bundled ? {party,active_cleared:true} : {party};
      }
    });
    window.dispatchEvent(new Event("offline"));
    await live.createDbPartyFromLegacyForm({title:party.name}, {optimistic:true});
    const start = calls.splice(0);
    window.dispatchEvent(new Event("offline"));
    await Promise.all([live.loadParty({automatic:true}),live.loadParty({passive:true})]);
    const resume = calls.splice(0);
    if (bundled && (revisions.length!==2 || revisions[0]!==null || revisions[1]!==0))
      throw Error("A resumed walk lost the initial revision: "+JSON.stringify(revisions));
    GridWildParty.recordPartyPosition(38,-77,4);
    await GridWildParty.endParty(party.id,{confirm:false});
    const recap = window.__gwState.partySnapshotsById[party.id];
    return {start,resume,finish:calls,active:live.getActivePartyId(),points:recap.route.length,
      rain:recap.weather[0]?.conditions.code,history:window.__gwState.partyHistory[0]?.id,
      open:!!document.querySelector(".gw-party-recap")};
  }, bundled);
}
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"
  });
  try {
    const a = await phone(browser, "adam");
    const action = "#gwActivePartyEndBtn";
    assert.equal(await a.textContent(action), "End");
    await a.evaluate(() => GridWildParty.openPartyCover("walk"));
    assert.equal(await a.textContent("#gwPartyLeaveCoverBtn"), "End Party");
    await a
      .locator("#gwPartyCoverChat")
      .evaluate((element) => element.scrollIntoView({ block: "center" }));
    await a.evaluate(() => window.chatPoll?.());
    await a.waitForFunction(() =>
      readAlerts.some((r) => r.owner === "adam" && r.id === "walk" && r.kind === "party_chat")
    );
    members.add("cain");
    active.cain = "walk";
    record("cain", "player_joined");
    const c = await phone(browser, "cain");
    await a.evaluate(() => poll());
    assert.match(await a.textContent("#gwPartyCoverMemberCount"), /2 joined/);
    assert.match(await a.textContent("#gwPartyCoverActivityLive"), /GridCain joined the party/);
    assert.equal(await c.textContent(action), "Leave");
    await c.evaluate(() => {
      window.ensureGridWildPartyLoaded = async () => GridWildParty;
      const cues = window.GridWildChatCues;
      cues.request().accept([{room_type:"party",room_id:"walk",sender_player_id:"adam",
        message_id:1,party_name:"Test walk",created_at:new Date().toISOString()}]);
      cues.mount(document.body,[{id:"adam"}]);
    });
    await c.tap('[data-chat-kind="party"]');
    await c.waitForFunction(() => {
      const list = document.querySelector("#gwPartyCoverChat [data-chat-messages]");
      return list?.textContent.includes("Welcome!") && list.getBoundingClientRect().bottom <= window.innerHeight
        && !window.GridWildChatCues.reminders().length;
    });
    await c.click("#gwPartyCoverRoot [data-party-close]");
    await c.evaluate(() => {
      window.approve = false;
      document.querySelector("#gwActivePartyEndBtn").click();
    });
    assert.equal(await c.evaluate(() => confirmTitle), "Leave Party?");
    assert.ok(members.has("cain"));
    await c.evaluate(() => {
      window.approve = true;
      localStorage.setItem("gw_party_route_outbox_v1",JSON.stringify([{
        id:"tail",party_id:"walk",route_owner:"cain",from_hud:true,
        lat:38,lng:-77,created_at:new Date().toISOString(),accuracy_meters:8
      }]));
      window.failedWrites=0;
      GridWildAPI.syncBackgroundPartyRoute=async()=>{window.failedWrites++;throw Error("lost signal");};
      document.querySelector("#gwActivePartyEndBtn").click();
    });
    await c.waitForSelector('[data-party-panel="live"] .gw-party-join-btn');
    assert.equal(active.cain, null);
    assert.equal(await c.evaluate(()=>window.failedWrites),1);
    assert.match(await c.textContent(".gw-party-toast"),/points may have been lost/);
    assert.match(await c.textContent("#gwLegacyPartyUI [data-route-status]"),/points may have been lost/);
    assert.equal(await c.locator("[data-route-retry]").count(),0);
    assert.equal(await c.evaluate(()=>GridWildParty.partyRouteSyncStatus("walk").pending),0);
    assert.ok(!members.has("cain"));
    await a.evaluate(() => poll());
    assert.equal(await a.textContent("#gwPartyCoverMemberCount"), "1 joined");
    assert.doesNotMatch(await a.textContent("#gwPartyCoverMembersLive"), /GridCain/);
    for (const selector of ["#gwPartyCoverActivityLive", "#gwPartyCoverChat"]) {
      const text = await a.textContent(selector);
      assert.match(text, /GridAdam created the party/);
      assert.match(text, /GridCain joined the party/);
      assert.match(text, /GridCain left the party/);
    }
    assert.match(await a.textContent("#gwPartyCoverChat"), /Welcome!/);
    await c.click('[data-party-panel="live"] .gw-party-join-btn');
    await c.waitForSelector("#gwPartyLeaveCoverBtn");
    assert.equal(await c.textContent("#gwPartyLeaveCoverBtn"), "Leave Party");
    await a.evaluate(() => poll());
    assert.equal(await a.textContent("#gwPartyCoverMemberCount"), "2 joined");
    assert.equal(await a.locator(".gw-chat-activity").count(), 4);
    assert.equal(writes.filter(([, m]) => m === "leaveParty").length, 1);
    assert.equal(writes.filter(([, m]) => m === "endParty").length, 0);
    assert.equal(active.adam, "walk");
    console.log(
      "Two phones passed leader/member controls, leave, named chat, roster refresh and public rejoin."
    );
    await c.close();
    active.cain = null;
    const upgraded = await phone(browser, "cain", true);
    await upgraded.waitForFunction(() => localStorage.gw_party_end_outbox_v1 === "[]");
    await upgraded.click('[data-party-panel="live"] .gw-party-view-btn');
    assert.equal(await upgraded.textContent("#gwPartyLeaveCoverBtn"), "Leave Party");
    await upgraded.click("#gwPartyLeaveCoverBtn");
    await upgraded.waitForSelector("#gwPartyCoverRoot", { state: "detached" });
    assert.ok(!members.has("cain"));
    assert.equal(writes.filter(([, m]) => m === "endParty").length, 0);
    assert.equal(active.adam, "walk");
    const activeWrites = () => writes.filter(([who, method]) => who === "adam" && method === "setActiveParty").length;
    const beforeEnd = activeWrites();
    party.status = "ended";
    await a.evaluate(() => GridWildPartyLive.loadParty({ forceNearby: true, forceHistory: true }));
    await a.waitForSelector(action, { state: "detached" });
    assert.equal(active.adam, null);
    assert.equal(await a.evaluate(() => GridWildPartyLive.getActivePartyId()), null);
    assert.equal(activeWrites(), beforeEnd, "refresh must not write an unconditional clear");
    await a.evaluate(() => {
      localStorage.setItem("gw_party_route_outbox_v1",JSON.stringify([{
        id:"host-tail",party_id:"walk",route_owner:"adam",from_hud:true,
        lat:38,lng:-77,created_at:new Date().toISOString(),accuracy_meters:8
      }]));
      GridWildParty.rememberPartySnapshot({
        party:{id:"walk",created_by:"adam",status:"ended",name:"Test walk",created_at:new Date().toISOString()},
        route:[]
      });
      GridWildAPI.syncBackgroundPartyRoute=async(owner,id,points)=>({
        processed:points.length,through:points.at(-1).time,
        accepted:points.map(p=>({time:p.time,id:"confirmed"}))
      });
      GridWildPartyLive.refreshPartySheet();
      GridWildParty.openPartyRecap("walk");
    });
    const recap=a.locator(".gw-party-recap [data-route-status]");
    assert.match(await recap.textContent(), /1 route point pending/);
    await recap.locator("[data-route-retry]").tap();
    await a.waitForFunction(()=>document.querySelector(".gw-party-recap [data-route-status]")?.textContent.includes("Route synced"));
    assert.match(await a.textContent("#gwLegacyPartyUI [data-route-status]"),/Route synced/);
    assert.equal(await a.evaluate(()=>GridWildParty.loadPartyRoutes().walk.length),1);
    console.log("Leave with a failed save, Party status, recap retry and route recovery passed.");
    const cycle = await walkCycle(await phone(browser,"adam"), true);
    console.log("Party lifecycle", cycle);
    assert.deepEqual(cycle, {
      start:["create","party"], resume:["party"], finish:["upload","end","party"],
      active:null,points:1,rain:61,history:"new-walk",open:true
    });
    const legacy = await walkCycle(await phone(browser,"adam"), false);
    assert.deepEqual(legacy, {
      ...cycle,
      start:["create","set","party","route","nearby","history"],
      resume:["party","route","nearby","history"],
      finish:["upload","end","set","party","nearby","history","route"]
    });
    console.log("Previous server contract returned the same final point, weather and recap.");
    assert.deepEqual(errors, []);
    console.log(
      "Older rejected End cleared, existing membership recovered and ended party dropped."
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
