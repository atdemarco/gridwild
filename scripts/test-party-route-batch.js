const { test } = require("node:test");
const assert = require("node:assert/strict");
const { saveBatch } = require("../netlify/functions/_party-route-batch");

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
