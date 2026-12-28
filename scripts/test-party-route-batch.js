const { test } = require("node:test");
const assert = require("node:assert/strict");
const { saveBatch } = require("../netlify/functions/_party-route-batch");
const vm = require("node:vm");
const fs = require("node:fs");

const now = Date.now(), iso = time => new Date(time).toISOString();
function fixture() {
  const party = {id:"park",status:"active",starts_at:iso(now-300000),duration_minutes:60};
  const member = {party_id:"park",player_id:"a",joined_at:iso(now-180000)};
  const saved = new Map();
  const db = {
    member, party, saved, calls:0, active:"park", markers:[],
    rpc(name,args) { db.markers.push({name,...args}); return {}; },
    from(table) {
      if (table === "party_route_points") return {
        upsert(rows, options) {
          db.calls++;
          assert.deepEqual(options,{onConflict:"id",ignoreDuplicates:true});
          for (const r of rows) if (!saved.has(r.id)) saved.set(r.id,r);
          if (db.lostReply) return {error:new Error("response lost")};
          return {};
        }
      };
      const filter = {};
      return {
        select(){return this;},
        eq(key,value){filter[key] = value; return this;},
        maybeSingle(){
          if (table === "parties") return {data:filter.id === party.id ? party : null};
          if (table === "player_state") return {data:{ active_party_id: db.active }};
          assert.equal(table,"party_members");
          return {data:filter.party_id === party.id && filter.player_id === db.member?.player_id ? db.member : null};
        }
      };
    }
  };
  return db;
}
const fix = (offset, lat=38) => ({time:now+offset, lat, lng:-77, accuracy:6});
const save = (db,points,player_id="a") => saveBatch(db, {
  player_id,party_id:"park",background_points:points
},now);

test("one atomic insert per batch, timestamps preserved, lost responses safe to replay",async () => {
  const db = fixture();
  const points = [fix(-30000),fix(-18000),fix(-1000)];
  db.lostReply = true;
  await assert.rejects(save(db,points), /response lost/);
  assert.equal(db.calls,1);
  db.lostReply = false;
  const r = await save(db,points);
  assert.equal(r.processed,3);
  assert.equal(r.through,points[2].time);
  assert.equal(r.ended,false);
  assert.equal(r.accepted.length,3);
  const retry = await save(db,[fix(-18000,37)]);
  assert.equal(retry.accepted[0].id,r.accepted[1].id);
  assert.equal(db.saved.size,3);
  assert.equal(db.saved.get(r.accepted[1].id).lat,38);
  assert.equal(db.saved.get(r.accepted[1].id).created_at,iso(now-18000));
  assert.equal(JSON.stringify(r).includes("lat"),false);
});

test("membership, start, rejoin and early ending bound the samples",async () => {
  const db = fixture();
  db.party.status = "ended";
  db.party.ended_at = iso(now-30000);
  const r = await save(db,[-310000,-200000,-180000,-30000,-29999].map(t=>fix(t)));
  assert.equal(r.ended,true);
  assert.deepEqual(r.accepted.map(row=>row.time),[now-180000,now-30000]);
  db.member = null;
  await assert.rejects(save(db,[fix(-80000)]),{statusCode:403});
  assert.equal(db.calls,1);
});

test("invalid or oversized batches never partially write",async () => {
  const db = fixture();
  const p = fix(-5000);
  for (const invalid of [[],[p,p],[p,null],[{...p,accuracy:61}],[{...p,lat:95}],
    [{...p,lng:Infinity}],[fix(80000)],Array.from({length:101},(_,i)=>fix(-i))]) {
    await assert.rejects(save(db,invalid),{statusCode:400});
  }
  assert.equal(db.calls,0);
  await assert.rejects(save(db,[p],"other"),{statusCode:403});
});

test("multiple players at the same instant have distinct route keys",async () => {
  const db = fixture();
  await save(db,[fix(-1000)]);
  db.member.player_id = "b";
  await save(db,[fix(-1000)],"b");
  assert.equal(db.saved.size,2);
});

const walk = { player_id:"a",party_id:"park",walk_id:"de123456-1212-3434-8765-123456781234",
  party_marker:true,background_points:[fix(-500),fix(-40000)] };
test("only opted-in account walks publish their freshest fix and can clear it",async () => {
  const db = fixture();
  await saveBatch(db,walk,now,false);
  await saveBatch(db,{...walk,party_marker:false},now,true);
  await saveBatch(db,{...walk,walk_id:undefined},now,true);
  assert.equal(db.markers.length,0);
  const r = await saveBatch(db,walk,now,true);
  assert.deepEqual(db.markers,[{name:"gw_walk_marker",p_player:"a",p_party:"park",
    p_walk:walk.walk_id,p_point:r.accepted[0].id}]);
  db.member=null;
  await saveBatch(db,{...walk,close_walk:true},now,true);
  assert.equal(db.markers[1].p_point,null);
});

test("a remote switch or rejoin stops old services before saving",async () => {
  const db = fixture();
  db.active="other";
  await assert.rejects(saveBatch(db,walk,now,true),{statusCode:403});
  db.active="park";
  await assert.rejects(saveBatch(db,{...walk,walk_started:now-250000},now,true),{statusCode:403});
  assert.equal(db.calls,0);
  db.party.status="ended";
  db.party.ended_at=iso(now-9000);
  const r=await saveBatch(db,walk,now,true);
  assert.equal(r.ended,true);
  assert.equal(r.accepted.length,1);
  assert.equal(db.markers.length,0);
});

// Run the real HUD queue against the server's batch writer with isolated storage.
function hud() {
  const db=fixture();
  const calls=[];
  const key="gw_party_route_outbox_v1";
  const storage=new Map();
  const state={partyRoutePartyId:"park",partyRoute:[],bootstrapReady:true};
  const window={__gwState:state,addEventListener(){},setTimeout(){},clearTimeout(){}};
  vm.runInNewContext(fs.readFileSync("js/gw-api.js","utf8"),{
    window,AbortController:globalThis.AbortController,
    async fetch(url,options) {
      assert.equal(url,"/.netlify/functions/add-party-route-point");
      const payload=JSON.parse(options.body);
      assert.equal(payload.session_token,"test-session");
      calls.push(payload.background_points.length);
      const receipt=await saveBatch(db,payload,now);
      return {ok:true,json:async()=>receipt};
    }
  });
  const api=window.GridWildAPI;
  api.getPlayerId=()=>"a";
  api.getPlayerSessionToken=()=>"test-session";
  vm.runInNewContext(fs.readFileSync("js/gw-party.js","utf8"),{
    window,document:{addEventListener(){},readyState:"loading"},console:{warn(){}},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}
  });
  const rows=()=>JSON.parse(storage.get(key)||"[]");
  const append=(idx,extra={})=>{
    const item={id:"row"+idx,party_id:"park",lat:38,lng:-77,accuracy_meters:5,
      created_at:iso(now-10000+idx),...extra};
    storage.set(key,JSON.stringify([...rows(),item]));
  };
  const flush=()=>window.GridWildParty.flushPartyRouteOutbox({partyId:"park",noRetry:true});
  return {db,calls,api,state,append,rows,flush,fill(items){storage.set(key,JSON.stringify(items));}};
}

test("a full HUD queue takes one route request and one database insert",async()=>{
  const h=hud();
  h.fill(Array.from({length:1200},(_,i)=>({id:"p"+i,party_id:"park",lat:38,lng:-77,
    accuracy_meters:i===0?null:6,created_at:iso(now-150000+i*100),uncertain_gap_after:i===1})));
  assert.equal((await h.flush()).synced,1200);
  assert.deepEqual(h.calls,[1200]);
  assert.equal(h.db.calls,1);
  assert.equal(h.rows().length,0);
  assert.equal(h.state.partyRoute.length,1200);
  assert.equal(h.state.partyRoute[1].uncertain_gap_after,true);
  assert.equal(h.state.partyRoute[0].accuracy_meters,null);
  assert.equal(h.db.markers.length,0);
  await assert.rejects(saveBatch(h.db,{player_id:"a",party_id:"park",hud_batch:true,
    background_points:Array.from({length:1201},(_,i)=>fix(-i))},now),{statusCode:400});
});

test("mixed imports preflight once, merge same-time samples and survive a lost receipt",async()=>{
  const h=hud();
  let reads=0;
  h.api.getParty=async()=>{reads++;return {party:h.db.party,members:[h.db.member]};};
  h.append(1);
  h.append(2,{route_owner:"a",native_batch:false});
  h.append(3,{route_owner:"a",native_batch:true});
  h.append(4,{created_at:iso(now-9997)});
  h.append(5,{route_owner:"another-player"});
  h.append(6,{party_id:"different-party"});
  h.db.lostReply=true;
  assert.equal((await h.flush()).pending,4);
  assert.equal(reads,1);
  assert.equal(h.rows().length,6);
  h.db.lostReply=false;
  assert.equal((await h.flush()).pending,0);
  assert.deepEqual(h.calls,[3,3]);
  assert.equal(h.db.saved.size,3);
  assert.equal(h.state.partyRoute.length,3);
  assert.equal(h.rows().length,2);
});

test("End waits for the final point queued during an earlier save",async()=>{
  const h=hud();
  h.append(1);
  const first=h.flush();
  h.append(2);
  await Promise.all([first,h.flush()]);
  assert.deepEqual(h.calls,[1,1]);
  assert.equal(h.rows().length,0);
  assert.equal(h.db.saved.size,2);
});

test("a malformed receipt keeps all queued points for retry",async()=>{
  const h=hud();
  h.append(1);
  h.append(2);
  h.api.syncBackgroundPartyRoute=async()=>({processed:2,through:now-9998,accepted:[{time:now,id:"bad"}]});
  assert.equal((await h.flush()).pending,2);
  assert.equal(h.state.partyRoute.length,0);
});
