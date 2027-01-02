// Isolated PostgreSQL. Run with @electric-sql/pglite on NODE_PATH.
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tryAccountBatch, saveBatch } = require("../netlify/functions/_party-route-batch");
const { hashToken } = require("../netlify/functions/_gridwild-account-session");
const { authorizePlayerRequest } = require("../netlify/functions/_gridwild-player-session");

test("the signed-in batch RPC authenticates, saves, acknowledges and publishes in one round trip", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const [player, other, account, party, walk, token] = Array.from({length:6}, () => randomUUID());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table players (id uuid primary key);
    create table gridwild_accounts (id uuid primary key, player_id uuid);
    create table gridwild_account_sessions (id uuid primary key, account_id uuid,
      token_hash text, expires_at timestamptz, last_seen_at timestamptz);
    create table parties (id uuid primary key, status text, starts_at timestamptz, created_at timestamptz,
      duration_minutes integer, ended_at timestamptz, visibility text default 'private');
    create table party_members (party_id uuid, player_id uuid, joined_at timestamptz);
    create table party_route_points (id uuid primary key, party_id uuid, player_id uuid,
      created_at timestamptz, lat float8, lng float8, accuracy_meters float8);
    create table player_state (player_id uuid, active_party_id uuid);
    create table player_presence (player_id uuid, visibility text, last_seen_at timestamptz);
    create table player_blocks (blocker_player_id uuid, blocked_player_id uuid);
    create table party_evidence(party_id uuid,player_id uuid,draft_id text,taxon text,iconic_taxon text,status text);
    insert into players values ('${player}'),('${other}');
    insert into gridwild_accounts values ('${account}','${player}');
    insert into gridwild_account_sessions values
      (gen_random_uuid(),'${account}','${hashToken(token)}',now()+interval '1 hour',null);
    insert into parties values ('${party}','active',now()-interval '25 min',now(),60,null);
    insert into player_state values ('${player}','${party}');
    insert into player_presence values ('${player}','visible',null);
  `);
  for (const name of ["20261230000000_party_walk_markers","20270101000000_party_trip_summaries",
    "20270103000000_party_route_batch","20270104000000_private_walk_cadence",
    "20270106000000_party_route_changes"])
    await db.exec(fs.readFileSync("supabase/migrations/"+name+".sql","utf8"));
  const now = Date.now(), joined = now - 180000;
  const fix = (ms,lat=38) => ({time:now+ms,lat,lng:-77,accuracy:4});
  const points = [fix(-180001),fix(-180000),fix(-1000,38.001),fix(-8000),fix(2000)];
  const body = {player_id:player,party_id:party,walk_id:walk,session_token:token,
    walk_started:joined-5000,party_marker:true,background_points:points};
  const value = async sql => (await db.query(sql)).rows[0].v;
  let calls = 0;
  const api = {
    async rpc(name,p) {
      calls++;
      assert.ok(["gw_save_party_route_batch","gw_save_party_walk_batch"].includes(name));
      assert.equal(p.p_token_hash,hashToken(token));
      assert.ok(!JSON.stringify(p).includes(token));
      try {
        const res = await db.query("select "+name+"($1,$2,$3,$4,$5,$6,$7,$8) as v",
          [p.p_player,p.p_party,p.p_token_hash,p.p_walk,p.p_started,p.p_marker,p.p_now,JSON.stringify(p.p_points)]);
        return {data:res.rows[0].v};
      } catch (error) {
        if (error.code?.startsWith("PT")) return {error};
        throw error;
      }
    }
  };
  const save = (patch={}) => tryAccountBatch(api,{...body,...patch},now);
  const adaptive = {adaptive_sync:true};
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role "+role);
    await assert.rejects(save(), /permission denied/);
    await assert.rejects(save(adaptive), /permission denied/);
    await db.exec("reset role");
  }
  assert.equal(await save({player_id:other}),null); // force original authorizer
  assert.equal(await save({...adaptive,player_id:other}),null);
  await assert.rejects(save({party_id:randomUUID()}), {statusCode:404});
  await assert.rejects(save(), {statusCode:403});
  await assert.rejects(save(adaptive), {statusCode:403});
  await db.query("insert into party_members values ($1,$2,$3::timestamptz + interval '0.9 ms')",
    [party,player,new Date(joined).toISOString()]);
  await assert.rejects(save({walk_started:joined-5001}), {statusCode:403});
  await db.exec("update gridwild_account_sessions set expires_at=now()-interval '1 second'");
  await assert.rejects(save(), {statusCode:401});
  await assert.rejects(save(adaptive), {statusCode:401});
  assert.equal(await value("select count(*)::int v from party_route_points"),0);
  await db.exec("update gridwild_account_sessions set expires_at=now()+interval '1 hour'; set role service_role");
  calls = 0;
  const receipt = await save({party_id:party.toUpperCase()});
  assert.equal(calls,1);
  assert.equal(receipt.private_solo,undefined);
  assert.deepEqual(await save(adaptive),{...receipt,private_solo:true});
  assert.equal(calls,2);
  await db.exec("reset role");
  await db.query("insert into party_members values ($1,$2,now())",[party,other]);
  assert.deepEqual(await save(adaptive),{...receipt,private_solo:false});
  await db.query("delete from party_members where player_id=$1",[other]);
  assert.equal((await save(adaptive)).private_solo,true);
  await db.exec("update parties set visibility='public'");
  assert.equal((await save(adaptive)).private_solo,false);
  await db.exec("update parties set visibility=null");
  assert.equal((await save(adaptive)).private_solo,false);
  await db.exec("update parties set visibility='private'");
  assert.equal(calls,6);
  assert.equal(await value("select last_seen_at is not null as v from gridwild_account_sessions"),true);
  assert.equal(await value("select point_id v from gw_walk.markers"),receipt.accepted[1].id);
  const retry = await save({background_points:points.map(p => ({...p,lat:30}))});
  assert.deepEqual(retry,receipt);
  assert.equal(await value("select count(*)::int v from party_route_points where lat>=38"),4);

  // Compare exact IDs, timestamps, and server calls against the original save.
  let legacyCalls = 0;
  const original = {
    from(table) {
      legacyCalls++;
      return {select(){return this;},eq(){return this;},upsert(){return {};},
        update(){return this;},then(done){done();},
        maybeSingle(){return {data:{
          gridwild_accounts:{id:account,player_id:player},
          gridwild_account_sessions:{id:"session",expires_at:new Date(now+3600000).toISOString()},
          parties:{id:party,status:"active",starts_at:new Date(now-1500000).toISOString(),duration_minutes:60},
          party_members:{player_id:player,joined_at:new Date(joined).toISOString()},
          player_state:{active_party_id:party}
        }[table]};}};
    },
    rpc(){legacyCalls++;return {};}
  };
  const auth = await authorizePlayerRequest(original, {httpMethod:"POST",body:JSON.stringify(body)});
  assert.deepEqual(receipt, await saveBatch(original,body,now,auth.type==="account"));
  assert.equal(legacyCalls,8);
  console.log("Signed-in batch with marker, database requests", {separate:legacyCalls, combined:1});
  await db.exec("delete from gw_walk.markers; update player_presence set visibility='hidden'");
  await save();
  assert.equal(await value("select count(*)::int v from gw_walk.markers"),0);
  await db.exec("update player_presence set visibility='visible'");
  await save({party_marker:false});
  assert.equal(await value("select count(*)::int v from gw_walk.markers"),0);
  await db.exec("update player_state set active_party_id=null");
  await assert.rejects(save(), {statusCode:403});
  await assert.rejects(save(adaptive), {statusCode:403});
  const hud = {walk_id:null,hud_batch:true,background_points:
    Array.from({length:1200},(_,i) => ({...fix(-30000+i),accuracy:null}))};
  assert.equal((await save(hud)).accepted.length,1200);
  assert.equal(await value("select count(*)::int v from gw_walk.markers"),0);
  await db.exec("update parties set status='scheduled'");
  assert.equal(await save(),null);
  assert.equal(await save(adaptive),null);
  await db.exec("update parties set status='active', duration_minutes=1");
  assert.equal(await save(),null);
  await db.exec("update parties set status='ended', duration_minutes=60");
  await assert.rejects(save(), {statusCode:409});
  await db.query("update parties set ended_at=$1",[new Date(now).toISOString()]);
  const before = Number(await value("select route_distance_meters v from parties"));
  const late = await save({...adaptive,background_points:[fix(1),fix(-500,38.002),fix(0,38.003)]});
  assert.equal(late.private_solo,undefined);
  assert.deepEqual(late.accepted.map(p=>p.time),[now-500,now]);
  assert.equal(late.ended,true);
  assert.ok(Number(await value("select route_distance_meters v from parties")) > before);
  assert.equal(await value("select count(*)::int v from gw_walk.markers"),0);
  await db.exec(`update parties set status='active',ended_at=null;
    update player_state set active_party_id='${party}';
    alter table gw_walk.markers add constraint marker_failure check(false);`);
  const withoutMarker = await save({background_points:[fix(-700)]});
  assert.equal(withoutMarker.accepted.length,1);
  assert.equal(await value("select id v from party_route_points where id='"+withoutMarker.accepted[0].id+"'"),
    withoutMarker.accepted[0].id);
  await db.exec("delete from party_members");
  await assert.rejects(save(), {statusCode:403});
});
