// Isolated walk with a virtual clock. Count only requests made by these modules.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { CustomEvent, setImmediate } = globalThis;
const { liveFeed } = require("../netlify/functions/_live-feed");

test("an inbox can return only a short-lived topic and a publishable key, with a safe optional fallback", async () => {
  const env={ GW_LIVE_UPDATES:"on", SUPABASE_URL:"https://example.supabase.co/",
    SUPABASE_PUBLISHABLE_KEY:"sb_publishable_test", SUPABASE_SERVICE_ROLE_KEY:"private" };
  const body={player_id:"me",session_token:"my-secret",live_feed:true};
  let calls=0;
  const value={topic:"gw-11111111-2222-3333-4444-555555555555",ttl:300,extra:"private"};
  const db={rpc(name,args) {
    calls++;
    assert.equal(name,"gw_open_live_feed");
    assert.equal(args.p_player,"me");
    assert.match(args.p_token_hash,/^[a-f0-9]{64}$/);
    return {abortSignal:async()=>({data:value})};
  }};
  for (const patch of [{GW_LIVE_UPDATES:"off"},{SUPABASE_URL:"https://example.com"},
    {SUPABASE_PUBLISHABLE_KEY:"sb_secret_test"},{SUPABASE_PUBLISHABLE_KEY:null}])
    assert.equal(await liveFeed(db,body,{...env,...patch}),null);
  assert.equal(await liveFeed(db,{...body,live_feed:false},env),null);
  assert.equal(calls,0);
  assert.deepEqual(await liveFeed(db,body,env),{topic:value.topic,ttl:300,
    url:"https://example.supabase.co",key:env.SUPABASE_PUBLISHABLE_KEY});
  value.ttl=3600;
  assert.equal(await liveFeed(db,body,env),null);
  assert.equal(await liveFeed({rpc(){throw Error("unavailable");}},body,env),null);
});

test("presence on empty maps, meaningful pans, stationary and visible groups", async () => {
  let now = 100000, calls = 0, tick, move, distance=500, lat=38, rows=[];
  const map={on(_,cb){move=cb;},getCenter:()=>({lat,lng:-77,distanceTo:()=>distance}),
    getBounds:()=>({getNorthEast:()=>({})})};
  let publishes=0,heading=358;
  const window={map,addEventListener(name,cb){if(name==="gwBootstrapReady") this.boot=cb;},
    GridWildCompass:{getState:()=>({heading})},
    dispatchEvent(){},GridWildAccount:{isSignedIn:()=>true},
    GridWildAPI:{getSessionToken:()=>"verified",getPlayerId:()=>"me",
      async upsertPlayerPresence(){publishes++;return {};},async getNearbyPlayerPresence(){
      calls++;return {presences:rows};
    }},
    GridWildOnline:{isReady:()=>true},
    GridWildPolling:{active:()=>true,every(ms,fn){assert.equal(ms,15000);tick=fn;return ()=>{};}}};
  const document={getElementById:id=>id==="gwPresenceStyles"?{}:null,addEventListener(){}};
  vm.runInNewContext(fs.readFileSync("js/gw-presence.js","utf8"),{
    window,document,map,console,CustomEvent,setTimeout,clearTimeout,localStorage:{getItem:()=>"visible"},
    Date:class extends Date {static now(){return now;}}
  });
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  window.boot();
  await flush();
  for (let i=0;i<3;i++) {now+=15000;lat+=0.00009;move();await tick();}
  assert.equal(calls,1);
  now+=15000;await tick();
  assert.equal(calls,2);
  const position=window.__gwLastUserLocation={lat,lng:-77,accuracyMeters:5};
  const publish=window.GridWildPresence.sendHeartbeat;
  await publish();
  now+=12000;position.lat+=0.00001;heading=1;await publish();
  assert.equal(publishes,1);
  now+=33000;await publish();
  assert.equal(publishes,2);
  now+=12000;heading=25;await publish();
  now+=12000;position.lat+=0.0001;await publish();
  assert.equal(publishes,4);
  now+=9000;lat+=0.01;move();await flush();
  assert.equal(calls,3);
  now+=9000;distance*=2;rows=[{player_id:"someone"}];move();await flush();
  assert.equal(calls,4);
  await publish();
  assert.equal(publishes,5);
  now+=15000;await tick();
  assert.equal(calls,5);
  now+=1100;await tick(true);
  assert.equal(calls,6);
});

function walk(bundled = false, visibility = "public", live = false, { deferParty = false } = {}) {
  let time = Date.UTC(2026, 11, 28, 16), token = 0;
  const timers = new Map(), storage = new Map(), saved = [], events = new Map();
  const calls = { party: 0, route: 0, writes: 0, history: 0, nearby: 0, achievements: 0 };
  const included = {route:0, history:0, nearby:0};
  const state = { bootstrapReady: true, activePartyId: "walk" };
  const party = {id:"walk",status:"active",visibility,created_at:new Date(time).toISOString(),duration_minutes:60};
  const members = [{ party_id: "walk", player_id: "me" }];
  const api = {
    getPlayerId: () => "me",
    async getParty(id, include) {
      calls.party++;
      const result = { party: { ...party }, members: members.map(m=>({...m})) };
      if (bundled && include) {
        const extras = result.extras = {};
        if (include.route === "live" || (include.route === "shared" && members.length > 1))
          extras.route = saved.slice();
        if (include.history) extras.history = [];
        if (include.nearby) extras.nearby = [];
        for (const key of Object.keys(extras)) included[key]++;
      }
      return result;
    },
    async getPartyRoute() { calls.route++; return { route: saved.slice() }; },
    async getPartyHistory() { calls.history++; return { parties: [] }; },
    async getNearbyParties() { calls.nearby++; return { parties: [] }; },
    async upsertPlayerAchievements() { calls.achievements++; return { achievements: [] }; },
    async syncBackgroundPartyRoute(owner, id, points) {
      calls.writes++;
      const accepted = points.map(p => {
        const row = { id: String(p.time), party_id: id, player_id: owner, lat: p.lat,
          lng: p.lng, created_at: new Date(p.time).toISOString() };
        saved.push(row);
        return { id: row.id, time: p.time };
      });
      return { processed: points.length, through: points.at(-1).time, accepted };
    }
  };
  const document = {
    readyState: "loading", getElementById: id =>
      id === "sheetCommunity" && document.partyOpen ? {classList:{contains:s=>s==="is-open"}} : null,
    addEventListener(name, cb) { events.set(name, cb); }
  };
  const bus = new EventTarget();
  const window = {
    __gwState: state, GridWildAPI: api, GridWildOnline: { isReady: () => true },
    GridWildPolling: { active: () => !document.hidden, every: () => () => {} },
    dispatchEvent: e => bus.dispatchEvent(e),
    addEventListener: (...args) => bus.addEventListener(...args),
    setTimeout(cb, delay) {
      if (cb.name === "renderActivePartyHud") return;
      timers.set(++token, { cb, due: time + delay });
      return token;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(cb, delay) {
      timers.set(++token, { cb, due: time + delay, delay });
      return token;
    },
    clearInterval(id) { timers.delete(id); }
  };
  const context = vm.createContext({
    window, document, navigator: { onLine: true }, console, CustomEvent,
    setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [time])); }
      static now() { return time; }
    },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }
  });
  const sockets = [];
  const modules = ["gw-route-sync", "gw-party-live", "gw-party", "gw-achievements"];
  if (live) {
    api.getSessionToken = () => "fixture";
    window.GridWildRealtime = {RealtimeClient: class {
      constructor(url, opts) { this.opts=opts; sockets.push(this); }
      channel() { return this; }
      on(_, filter, cb) { this.notify=event=>cb({event}); return this; }
      subscribe(cb) { this.status=cb; cb("SUBSCRIBED"); }
      isConnected() { return !this.closed; }
      async removeAllChannels() { this.closed=true; }
    }};
    modules.unshift("gw-foreground-polling","gw-live");
  }
  function loadModule(name) {
    const path = "js/" + name + ".js";
    vm.runInContext(fs.readFileSync(path, "utf8"), context, { filename: path });
  }
  for (const name of modules) if (!deferParty || name !== "gw-party") loadModule(name);
  async function advance(ms) {
    time += ms;
    for (const [id, job] of [...timers]) {
      if (job.due > time) continue;
      if (!timers.has(id)) continue;
      if (job.delay) job.due += (1 + Math.floor((time - job.due) / job.delay)) * job.delay;
      else timers.delete(id);
      job.cb();
      await new Promise(resolve => setImmediate(resolve));
    }
  }
  const poll = () => window.GridWildPartyLive.loadParty({ automatic: true });
  const fix = step => window.GridWildParty.recordPartyPosition(38 + step * 0.00009, -77, 4);
  const renew = () => window.GridWildLive.request()?.({url:"https://fixture.supabase.co",key:"sb_publishable_test",
    topic:"gw-11111111-2222-3333-4444-555555555555",ttl:300});
  return { calls, included, advance, state, window, document, events, saved, members, poll, fix, api, party, sockets, renew,
    context, loadModule };
}

test("cold start and warm start filter GPS jumps against the newest fix even after an unchanged route page", async () => {
  for (const deferParty of [true, false]) {
    const h = walk(true, "public", false, { deferParty });
    h.party.created_at = new Date(Date.UTC(2026,11,28,15,45)).toISOString();
    const point = (id, age, lat) => ({ id, lat, lng:-77, player_id:"me", party_id:"walk", accuracy_meters:4,
      created_at:new Date(Date.UTC(2026,11,28,16,0,-age)).toISOString() });
    const rows = [point("aa",8,38.002), point("bb",52,38.0015), point("cc",112,38.0007), point("dd",168,38)];
    const get = h.api.getParty;
    const bases = [];
    h.api.getParty = async (id, include) => {
      const result = await get(id, include);
      const base = include.route_sync.since;
      bases.push(base);
      Object.assign(result.extras, { route:base === null ? rows : [],
        route_sync:{base, revision:22, party_id:"walk", removed:[], next:null} });
      return result;
    };
    await h.poll();
    assert.deepEqual(Array.from(h.state.partyRoute, p => p.id), ["dd","cc","bb","aa"]);
    if (deferParty) h.loadModule("gw-party");
    await h.window.GridWildPartyLive.loadParty();
    assert.deepEqual(bases, [null,22]);
    h.fix(0);
    assert.equal(h.state.partyRoute.length, 4);
    assert.equal(h.state.partyRouteFilterLog.at(-1).decision, "held");
    assert.equal(h.state.partyRouteFilterLog.at(-1).distanceMeters, 222);
    h.fix(22);
    assert.equal(h.state.partyRoute.length, 5);
  }
});

function routeWalk() {
  const h=walk(true), requests=[], pages=[], get=h.api.getParty;
  const point=(id,second,lat=39)=>({id,party_id:"walk",player_id:"other",lat,lng:-77,
    created_at:new Date(Date.UTC(2026,11,28,15,59,second)).toISOString()});
  const page=(base,revision,route=[],removed=[],next=null)=>({route,
    route_sync:{party_id:"walk",base,revision,removed,next}});
  h.api.getParty=async(id,include)=>{
    requests.push(include.route_sync);
    const result=await get(id,include);
    Object.assign(result.extras,pages.shift());
    return result;
  };
  const load=async data=>{
    pages.push(data);
    await h.window.GridWildPartyLive.loadParty();
  };
  const ids=()=>Array.from(h.state.partyRoute,p=>p.id);
  return {...h,point,page,load,ids,requests};
}

test("the HUD merges late points, corrections and deletes while keeping pending GPS fixes",async()=>{
  const h=routeWalk(), {page,point,load,ids,requests}=h;
  await load(page(null,1,[point("b",3),point("a",3)]));
  assert.equal(requests[0].since,null);
  assert.deepEqual(ids(),["a","b"]);
  const original=h.state.partyRoute;
  await load(page(1,1));
  assert.equal(h.state.partyRoute,original);
  h.fix(0);
  assert.equal(ids().length,3);
  assert.equal(h.state.partyRoute.at(-1).uncertain_gap_after,false);
  await h.advance(8000);
  h.fix(10000); // An implausible jump relative to this walker's own fix is still held.
  assert.equal(ids().length,3);
  h.window.dispatchEvent(new CustomEvent("offline"));
  await load(page(1,4,[point("c",1),point("b",3,40)],["a"]));
  assert.equal(requests.at(-1).since,1);
  assert.equal(ids().length,3);
  assert.deepEqual(ids().slice(0,2),["c","b"]);
  assert.equal(h.state.partyRoute[1].lat,40);
  await h.window.GridWildParty.flushPartyRouteOutbox({partyId:"walk"});
  await load(page(4,5,h.saved));
  assert.deepEqual(ids(),["c","b",h.saved[0].id]);
  h.api.getPlayerId=()=>"other";
  h.members[0].player_id="other";
  await load(page(null,5,[point("d",2)]));
  assert.equal(requests.at(-1).since,null);
  assert.deepEqual(ids(),["d"]);
  h.window.GridWildPartyLive.setActivePartyId(null,{synced:true});
  assert.equal(h.window.GridWildRouteSync.request("other","walk").since,null);
});

test("a snapshot catches writes behind the page boundary without exposing incomplete routes",async()=>{
  const h=routeWalk(), {page,point,load,ids,requests}=h;
  await load(page(null,1,[point("old",0)]));
  const follow=[];
  h.api.getPartyRoute=async (id,options)=>{
    follow.push(options);
    assert.deepEqual(ids(),["old"]);
    return options.after ? page(null,83,[point("c",3)]) : page(81,83,[point("a",1)],["b"]);
  };
  await load(page(null,81,[point("b",2)],[],"b"));
  assert.deepEqual(ids(),["a","c"]);
  assert.equal(follow.length,2);
  assert.equal(follow[0].after,"b");
  assert.equal(follow[1].since,81);
  h.api.getPartyRoute=async()=>{throw Object.assign(Error("interrupted"),{status:503});};
  await load(page(null,170,[point("d",5)],[],"d"));
  assert.deepEqual(ids(),["a","c"]);
  await load(page(null,171,[point("e",6)]));
  assert.equal(requests.at(-1).since,83);
  assert.deepEqual(ids(),["e"]);
  // Legacy server after rollback, then resume on a newer server.
  await load({route:[point("full",9)]});
  assert.deepEqual(ids(),["full"]);
  await load(page(null,191));
  assert.equal(requests.at(-1).since,null);
  assert.deepEqual(ids(),[]);
});

test("a receipt or sign-out during pagination prevents commit of a stale cursor",async()=>{
  const h=routeWalk(), {page,point,load,ids,requests}=h;
  await load(page(null,1,[point("first",1)]));
  h.fix(1);
  h.api.getPartyRoute=async()=>{
    await h.window.GridWildParty.flushPartyRouteOutbox({partyId:"walk"});
    return page(null,80,[point("c",3)]);
  };
  await load(page(null,80,[point("b",2)],[],"b"));
  assert.deepEqual(ids(),["first",h.saved[0].id]);
  await load(page(1,2,h.saved));
  assert.equal(requests.at(-1).since,1);
  assert.deepEqual(ids(),["first",h.saved[0].id]);
  h.api.getPartyRoute=async()=>{
    h.window.dispatchEvent(new CustomEvent("gwAccountChanged"));
    return page(null,90,[point("c",3)]);
  };
  await load(page(null,90,[point("b",2)],[],"b"));
  assert.equal(h.window.GridWildRouteSync.request("me","walk").since,null);
  assert.ok(!ids().includes("c"));
});

test("52-minute quiet private walk with live updates, including startup and reconciling the join gap", async () => {
  const h = walk(true,"private",true);
  await h.poll();
  h.window.GridWildPartyLive.startPartyPolling();
  for (let second=0;second<3120;second++) {
    if (second % 120 === 0) h.renew();
    if (second % 30 === 0) h.sockets[0].opts.heartbeatCallback("ok");
    if (second % 8 === 0) h.fix(second / 8);
    await h.advance(1000);
  }
  await h.window.GridWildParty.flushPartyRouteOutbox({partyId:"walk"});
  console.log("W3 quiet party",h.calls,"total requests",Object.values(h.calls).reduce((a,b)=>a+b),
    "saved points",h.saved.length);
  assert.equal(h.sockets.length,1);
  assert.equal(h.calls.writes,50);
  assert.equal(h.calls.party,27);
  assert.equal(h.calls.route+h.calls.history+h.calls.nearby,0);
  assert.equal(new Set(h.saved.map(row=>row.id)).size,390);
  assert.equal(h.state.partyRoute.length,390);
});

test("late join interrupts solo timing, channel failure restores group polling, stale messages cannot cross accounts", async () => {
  const h = walk(true,"private",true);
  const live=h.window.GridWildLive;
  h.window.GridWildPartyLive.startPartyPolling();
  h.renew();
  const socket=h.sockets[0];
  await h.advance(1000);
  await h.advance(14000);
  assert.equal(h.calls.party,1);
  h.members.push({player_id:"other",party_id:"walk"});
  for(let i=0;i<40;i++) socket.notify("roster");
  await h.advance(1000);
  assert.equal(h.calls.party,2);
  assert.equal(h.state.partyMembers.length,2);
  socket.status("CHANNEL_ERROR");
  assert.equal(live.healthy(),false);
  assert.equal(socket.closed,true);
  await h.advance(14000);
  assert.equal(h.calls.party,3);
  assert.equal(live.request(),undefined);
  await h.advance(60000);
  h.renew();
  assert.equal(h.sockets.length,2);
  const changed=h.calls.party;
  h.api.getPlayerId=()=>"other";
  h.window.dispatchEvent(new CustomEvent("gwAccountChanged"));
  h.sockets[1].notify("roster");
  await h.advance(500);
  assert.equal(h.calls.party,changed);
  assert.equal(h.sockets[1].closed,true);
});

test("losing a private party on one phone cannot clear a new walk started on another", async () => {
  for (const status of [403,404,200]) {
    const h = walk(true, "private", true);
    let current = "walk";
    const writes = [];
    h.api.setActiveParty = async (id, previous) => { writes.push([id, previous]); current = id; };
    const get = h.api.getParty;
    h.api.getParty = async (id, include) => {
      if (id === "walk" && current === "next") {
        if (status !== 200) throw Object.assign(Error("Old party unavailable"), {status});
        return {party:{...h.party,status:"ended"}, members:h.members};
      }
      const result = await get(id, include);
      result.party.id = current;
      result.members[0].party_id = current;
      return result;
    };
    const live = h.window.GridWildPartyLive;
    live.startPartyPolling();
    h.renew();
    await h.advance(1000);
    current = "next";
    h.sockets[0].notify("roster");
    await h.advance(6000);
    assert.equal(live.getActivePartyId(), null);
    assert.equal(current, "next");
    await live.loadParty();
    assert.equal(live.getActivePartyId(), "next");
    assert.deepEqual(writes, []);
    await live.setActivePartyId(null);
    assert.deepEqual(writes, [[null, "next"]]);
  }
});

async function groupWalk(size) {
  const h = walk(true, "public", true);
  h.window.GridWildAccount = { isSignedIn:() => true };
  h.context.map = h.window.map = { getCenter:() => ({ lat:38, lng:-77 }) };
  h.document.getElementById = id => id === "gwPresenceStyles" ? {} : null;
  h.calls.presence = 0;
  h.api.getNearbyPlayerPresence = async () => {
    h.calls.presence++;
    return { presences:[{player_id:"p1"}] };
  };
  h.loadModule("gw-presence");
  for (let i = 1; i < size; i++) h.members.push({party_id:"walk", player_id:"p"+i});
  await h.poll();
  h.window.GridWildPartyLive.startPartyPolling();
  h.window.GridWildPresence.startPolling();
  await new Promise(resolve => setImmediate(resolve));
  return h;
}

test("staggered GPS uploads from larger parties do not outpace regular party and nearby polling", async () => {
  // Use staggered batches and discard the first minute of startup. A 32 s
  // cadence also exercises ticks landing just before a route deadline.
  for (const [size, period, expected] of [[10,0,40], [2,30000,20], [4,30000,40],
    [6,30000,40], [10,30000,40], [4,32000,40], [4,90000,20]]) {
    const h = await groupWalk(size);
    const offsets = new Set(Array.from({length:size-1}, (_, i) => period * (i+1) / size));
    for (let t = 0; t < 660000; t += 100) {
      if (t === 60000) h.calls.party = h.calls.presence = 0;
      if (period) {
        if (t % 120000 === 0) h.renew();
        if (t % 30000 === 0) h.sockets[0].opts.heartbeatCallback("ok");
        if (offsets.has(t % period)) h.sockets[0].notify("route");
      }
      await h.advance(100);
    }
    console.log("10 min", size, "walkers", period || "polling", "party", h.calls.party, "nearby", h.calls.presence);
    assert.equal(h.calls.party, expected);
    assert.equal(h.calls.presence, 40);
  }
});

test("roster and access changes preempt queued route reads without a duplicate trailing read", async () => {
  const h = await groupWalk(4);
  h.renew();
  await h.advance(1000);
  const { party, presence } = h.calls;
  const signal = h.sockets[0].notify;
  signal("route");
  await h.advance(500);
  signal("access");
  await h.advance(500);
  signal("roster");
  await h.advance(4000);
  assert.equal(h.calls.party, party + 1);
  assert.equal(h.calls.presence, presence + 1);
  await h.advance(10000);
  assert.equal(h.calls.party, party + 1);
  assert.equal(h.calls.presence, presence + 1);
  signal("route");
  await h.advance(5000);
  assert.equal(h.calls.party, party + 2);
  assert.equal(h.calls.presence, presence + 2);
});

test("disconnect cancels a pending group refresh and only the new connection can wake it", async () => {
  const h = await groupWalk(10);
  const reads = () => [h.calls.party, h.calls.presence];
  h.renew();
  await h.advance(1000);
  const before = reads(), old = h.sockets[0];
  old.notify("route");
  h.context.navigator.onLine = false;
  h.window.dispatchEvent(new CustomEvent("offline"));
  await h.advance(18000);
  assert.equal(old.closed, true);
  assert.deepEqual(reads(), before);

  h.context.navigator.onLine = true;
  h.window.dispatchEvent(new CustomEvent("gwBootstrapReady"));
  await h.advance(250);
  h.renew();
  await h.advance(750);
  // Resume reads current data and subscription catches up on the join gap.
  const resumed = reads();
  assert.deepEqual(resumed, before.map(n => n + 2));
  old.notify("roster");
  old.notify("access");
  await h.advance(7500);
  assert.deepEqual(reads(), resumed);
  for (let i = 0; i < 100; i++) h.sockets[1].notify("route");
  await h.advance(7400);
  assert.deepEqual(reads(), resumed);
  await h.advance(300);
  assert.deepEqual(reads(), resumed.map(n => n + 1));
});

test("no push when offline, on a stale heartbeat, after expiry or during account handoff", async () => {
  const h=walk(true,"private",true), live=h.window.GridWildLive;
  const late=live.request();
  h.window.dispatchEvent(new CustomEvent("offline"));
  late({url:"https://fixture.supabase.co",key:"sb_publishable_test",
    topic:"gw-11111111-2222-3333-4444-555555555555",ttl:300});
  assert.equal(h.sockets.length,0);
  h.window.dispatchEvent(new CustomEvent("gwBootstrapReady"));
  h.renew();
  await h.advance(76000);
  assert.equal(live.healthy(),false);
  h.renew();
  for(let i=0;i<10;i++){
    h.sockets.at(-1).opts.heartbeatCallback("ok");
    await h.advance(30000);
  }
  assert.equal(live.healthy(),false);
  assert.equal(h.sockets.at(-1).closed,true);
});

for (const [bundled,solo] of [[false,false],[true,false],[false,true],[true,true]])
  test("52-minute " + (solo ? "private" : "public") + " solo walk with " +
    (bundled ? "one combined refresh" : "separate endpoints"), async () => {
  const h = walk(bundled, solo ? "private" : "public");
  for (let second = 0; second < 3120; second++) {
    if (second % 15 === 0) await h.poll();
    if (second % 8 === 0) h.fix(second / 8);
    if (second % 76 === 0 && second < 76 * 41) {
      for (let i = 0; i < 3; i++) {
        h.window.GridWildAchievements.evaluateCurrent({ source: "draft_observation_update" });
      }
    }
    await h.advance(1000);
  }
  await h.window.GridWildParty.flushPartyRouteOutbox({ partyId: "walk" });
  console.log("Simulated walk", h.calls, "total requests", Object.values(h.calls).reduce((a,b)=>a+b),
    "saved points", h.saved.length);
  assert.equal(h.saved.length, 390);
  assert.equal(new Set(h.saved.map(p => p.id)).size, 390);
  assert.equal(h.state.partyRoute.length, 390);
  assert.equal(h.calls.party, solo ? 52 : 208);
  assert.equal(h.calls.nearby + h.included.nearby, solo ? 52 : 104);
  assert.equal(h.calls.route + h.included.route, 52);
  assert.equal(h.calls.history + h.included.history, 11);
  if (bundled) assert.equal(h.calls.nearby + h.calls.route + h.calls.history,0);
  // Initial queue recovery can flush the first fix before the batch deadline.
  assert.equal(h.calls.writes, solo ? 50 : 99);
  assert.equal(h.calls.achievements, 0);
  h.window.GridWildAchievements.evaluateCurrent({ source: "recent_inat_update" });
  assert.equal(h.calls.achievements, 1);
});

test("only quiet private solos slow down, with a fresh roster after opening, writes and resume", async () => {
  const h = walk(true, "private"), bridge = h.window.GridWildPartyLive;
  assert.equal(bridge.privateWalkInterval(),0);
  await h.poll();
  assert.equal(bridge.privateWalkInterval(),60000);
  await h.advance(15000);
  await h.poll();
  assert.equal(h.calls.party,1);
  h.document.partyOpen = true;
  await h.poll();
  assert.equal(bridge.privateWalkInterval(),0);
  h.document.partyOpen = false;
  bridge.startCoverPolling("walk");
  await h.poll();
  bridge.stopCoverPolling();
  assert.equal(h.calls.party,3);
  await bridge.loadParty({automatic:true,afterWrite:true});
  await bridge.loadParty({automatic:true,forceHistory:true});
  await h.advance(3000);
  await bridge.loadParty({automatic:true,passive:true});
  assert.equal(h.calls.party,6);
  h.window.dispatchEvent(new CustomEvent("offline"));
  assert.equal(bridge.privateWalkInterval(),0);
  await h.poll();
  assert.equal(h.calls.party,7);
  h.api.getPlayerId = () => "other";
  assert.equal(bridge.privateWalkInterval(),0);
  h.members[0].player_id = "other";
  await h.poll();
  assert.equal(h.calls.party,8);
  await h.advance(80000);
  assert.equal(bridge.privateWalkInterval(),0);
  h.party.duration_minutes = 2;
  await h.poll();
  assert.equal(bridge.privateWalkInterval(),0);
});

test("private party picks up a join on the next minute and brings the pending group write forward", async () => {
  const h = walk(true,"private");
  await h.poll();
  await h.advance(15000);
  h.members.push({party_id:"walk",player_id:"other"});
  h.fix(0);
  await h.advance(44000);
  assert.equal(h.calls.writes,0);
  await h.poll();
  await h.advance(1);
  assert.equal(h.calls.party,2);
  assert.equal(h.state.partyMembers.length,2);
  assert.equal(h.saved.length,1);
  h.fix(1);
  await h.advance(15000);
  await h.poll();
  assert.equal(h.calls.party,3);
  await h.advance(15000);
  assert.equal(h.saved.length,2);
  h.members.pop();
  h.party.visibility = "public";
  await h.poll();
  assert.equal(h.window.GridWildPartyLive.privateWalkInterval(),0);
});

test("a quiet private route still flushes immediately on backgrounding", async () => {
  const h = walk(true,"private");
  await h.poll();
  await h.advance(5000);
  h.fix(0);
  h.document.visibilityState = "hidden";
  h.events.get("visibilitychange")();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.saved.length,1);
  await h.advance(60000);
  assert.equal(h.calls.writes,1);
});

test("passive opens reuse a refresh while new evidence, forced lists and a new account bypass it", async () => {
  const h = walk(true), bridge = h.window.GridWildPartyLive;
  await Promise.all([h.poll(), bridge.loadParty({passive:true}), bridge.loadParty({passive:true})]);
  await h.advance(800);
  await bridge.loadParty({passive:true});
  assert.equal(h.calls.party,1);
  await bridge.loadParty({afterWrite:true});
  assert.equal(h.calls.party,2);
  h.members.push({party_id:"walk",player_id:"other"});
  await h.poll();
  assert.equal(h.included.route,3);
  await bridge.loadParty({forceNearby:true,forceHistory:true});
  assert.equal(h.included.history,2);
  assert.equal(h.included.nearby,2);
  h.api.getPlayerId=()=>"other";
  await bridge.loadParty({passive:true});
  assert.equal(h.included.history,3);
});

test("a late bundled route cannot replace a receipt or resurrect an ended party", async () => {
  const h = walk(true);
  const first = {id:"early",party_id:"walk",player_id:"me",lat:38,lng:-77,
    created_at:new Date(2025,0,1).toISOString()};
  h.saved.push(first);
  await h.poll();
  assert.equal(h.state.partyRoute[0].id,"early");
  let release;
  const original = h.api.getParty;
  h.api.getParty = (...args) => {
    const snapshot = original(...args);
    return new Promise(resolve => { release=()=>resolve(snapshot); });
  };
  const pending = h.window.GridWildPartyLive.loadParty();
  h.fix(1);
  await h.window.GridWildParty.flushPartyRouteOutbox({partyId:"walk"});
  release();
  await pending;
  assert.equal(h.state.partyRoute.length,2);
  const stale = h.window.GridWildPartyLive.loadParty();
  h.window.GridWildPartyLive.setActivePartyId(null,{synced:true});
  release();
  await stale;
  assert.equal(h.state.party,null);
  assert.equal(h.state.partyRoute.length,0);
});

test("concurrent evidence updates get one trailing refresh and a failed optional read retries alone", async () => {
  const h = walk(true);
  const bridge = h.window.GridWildPartyLive;
  const original = h.api.getParty;
  let finds = 0;
  h.api.getParty = async (...args) => {
    const count = finds;
    const result = await original(...args);
    result.evidence = Array.from({length:count}, () => ({party_id:"walk", status:"counted"}));
    delete result.extras.history;
    return result;
  };
  const change = () => { finds++; return bridge.loadParty({afterWrite:true}); };
  await Promise.all([change(),change(),change(),change()]);
  assert.equal(h.calls.party,2);
  assert.equal(h.state.partyProgress,4);
  assert.equal(h.calls.history,1);
  assert.equal(h.calls.route+h.calls.nearby,0);
});

test("joins, explicit refresh, account changes and background flush bypass solo delays", async () => {
  const h = walk();
  await h.poll();
  h.fix(0);
  await h.advance(8000);
  h.fix(1);
  assert.equal(h.calls.writes, 0);
  h.members.push({ party_id: "walk", player_id: "other" });
  await h.poll();
  assert.equal(h.calls.route, 2);
  assert.equal(h.state.partyRoute.length, 2);
  h.members.pop();
  await h.window.GridWildPartyLive.loadParty();
  assert.equal(h.calls.route, 3);
  h.document.visibilityState = "hidden";
  h.events.get("visibilitychange")();
  await h.advance(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.saved.length, 2);
  await h.advance(31000);
  assert.equal(h.calls.writes, 1);
  h.api.getPlayerId = () => "other";
  h.members[0].player_id = "other";
  h.api.getPartyRoute = async () => ({ route: [] });
  await h.poll();
  assert.equal(h.state.partyRoute.length, 0);
  assert.equal(h.calls.history, 2);
});

test("a late route download cannot roll back a confirmed batch", async () => {
  const h = walk();
  await h.poll();
  h.fix(0);
  let resolve;
  h.api.getPartyRoute = () => new Promise(done => { resolve = done; });
  const loading = h.window.GridWildPartyLive.loadParty();
  await new Promise(done => setImmediate(done));
  await h.window.GridWildParty.flushPartyRouteOutbox({ partyId: "walk" });
  resolve({ route: [] });
  await loading;
  assert.equal(h.state.partyRoute.length, 1);
  assert.equal(h.state.partyRoute[0].id, h.saved[0].id);
});
