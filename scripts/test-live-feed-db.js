// Disposable PostgreSQL with a local capture table in place of the hosted socket service.
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const protect = "supabase/migrations/20270103010000_protect_gridwild_sessions_and_claims.sql";
const preflight = async db => (await db.query(fs.readFileSync("supabase/sql/check_walk_live_access.sql","utf8"))).rows[0];

test("client roles lose direct access to sessions and claims while server workflows keep existing rows", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table gridwild_accounts(id uuid primary key);
  `);
  const claims = fs.readFileSync("supabase/migrations/20260604001000_extend_quest_evidence_and_legacy_local_issuance.sql","utf8");
  const start = claims.indexOf("create table if not exists public.identification_claims");
  assert.ok(start >= 0);
  await db.exec(claims.slice(start, claims.indexOf(";", start) + 1));
  await db.exec(fs.readFileSync("supabase/migrations/20260607000000_gridwild_account_sessions.sql","utf8")
    .replace(/create extension.*;/i,""));
  const account = randomUUID();
  await db.exec(`
    insert into gridwild_accounts values ('${account}');
    insert into gridwild_account_sessions(account_id,token_hash,expires_at) values ('${account}','fixture',now()+interval '1 hour');
    insert into identification_claims(player_id,observation_id,taxon_id,taxon_name) values ('${account}','1',1,'Test');
    grant all on gridwild_account_sessions, identification_claims to anon, authenticated, service_role;
  `);
  const before = await preflight(db);
  assert.deepEqual(before.review_app_relations_without_rls, ["gridwild_account_sessions","identification_claims"]);
  assert.equal(before.sessions_and_claims_protected, false);
  assert.equal(before.feed_table_private, false);
  assert.equal(before.feed_rpc_server_only, false);
  await db.exec(fs.readFileSync(protect, "utf8"));
  const after = await preflight(db);
  assert.equal(after.sessions_and_claims_protected, true);
  assert.equal(after.server_access, true);
  assert.deepEqual(after.review_app_relations_without_rls, []);
  for (const table of ["gridwild_account_sessions","identification_claims"]) {
    assert.equal((await db.query("select relrowsecurity from pg_class where oid=$1::regclass",[table])).rows[0].relrowsecurity, true);
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role "+role);
      assert.equal((await db.query("select has_table_privilege($1,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') as allowed",
        [table])).rows[0].allowed, false);
      await assert.rejects(db.query("select * from "+table),{code:"42501"});
      await assert.rejects(db.query("delete from "+table),{code:"42501"});
      await db.exec("reset role");
    }
  }
  await db.exec("set role service_role");
  assert.equal((await db.query("update gridwild_account_sessions set last_seen_at=now() where token_hash='fixture' returning account_id")).rows[0].account_id, account);
  assert.equal((await db.query("update identification_claims set status='verified' where observation_id='1' returning player_id")).rows[0].player_id, account);
  await db.exec(`
    insert into gridwild_account_sessions(account_id,token_hash,expires_at) values ('${account}','new',now()+interval '1 hour');
    insert into identification_claims(player_id,observation_id,taxon_id,taxon_name) values ('${account}','2',1,'Test');
    delete from gridwild_account_sessions where token_hash='new';
    delete from identification_claims where observation_id='2';
  `);
});

test("live hints respect lease, recipient, chat, group and write boundaries", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const [a,b,c,dm,party] = Array.from({length:5}, () => randomUUID());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema realtime;
    create table realtime.messages(topic text,extension text,event text,payload jsonb,private boolean);
    alter table realtime.messages enable row level security;
    grant usage on schema realtime to anon,authenticated;
    grant select,insert on realtime.messages to anon,authenticated;
    create function realtime.topic() returns text language sql stable as
      $$ select current_setting('test.topic',true) $$;
    create function realtime.send(jsonb,text,text,boolean) returns void language sql as
      $$ insert into realtime.messages values ($3,'broadcast',$2,$1,$4) $$;
    create table players(id uuid primary key);
    create table gridwild_accounts(id uuid primary key, player_id uuid);
    create table gridwild_account_sessions(id uuid primary key,account_id uuid,token_hash text,expires_at timestamptz);
    create table identification_claims(id uuid primary key);
    create table player_interactions(sender_player_id uuid,recipient_player_id uuid,room_id uuid,type text,status text);
    create table player_blocks(blocker_player_id uuid,blocked_player_id uuid);
    create table player_state(player_id uuid,active_party_id uuid);
    create table party_members(party_id uuid,player_id uuid,joined_at timestamptz default now());
    create table parties(id uuid primary key,status text,starts_at timestamptz,created_at timestamptz,duration_minutes int,
      visibility text,name text);
    create table party_events(party_id uuid);
    create table party_evidence(party_id uuid);
    create table party_route_points(party_id uuid,player_id uuid,id uuid primary key default gen_random_uuid());
    insert into players values ('${a}'),('${b}'),('${c}');
    insert into gridwild_accounts select id,id from players;
    insert into gridwild_account_sessions select id,id,id::text,now()+interval '3 hours' from players;
    insert into parties values ('${party}','active',null,now(),60,'private','Test');
    insert into party_members values ('${party}','${a}'),('${party}','${b}');
    insert into player_state values ('${a}',null);
  `);
  for (const name of ["netlify/schema/chat_messages.sql",
    "supabase/migrations/20261229000000_chat_cues.sql",
    protect,
    "supabase/migrations/20270105000000_walk_live_hints.sql",
    "supabase/migrations/20270106000000_party_route_changes.sql"])
    await db.exec(fs.readFileSync(name,"utf8").replace(/create extension.*;/i,""));
  const privileges = await preflight(db);
  assert.equal(privileges.realtime_rls, true);
  assert.equal(privileges.feed_rpc_server_only, true);
  assert.equal(privileges.feed_table_private, true);
  assert.deepEqual(privileges.realtime_policies, ["gridwild_receive_live SELECT {anon}"]);
  const open = async (who,hash=who) =>
    (await db.query("select gw_open_live_feed($1,$2) as v",[who,hash])).rows[0].v;
  const events = async () => (await db.query("select * from realtime.messages")).rows;
  async function check(kind, ...recipients) {
    const rows = await events();
    assert.deepEqual(rows.map(r=>r.topic).sort(), recipients.sort());
    for (const row of rows) assert.deepEqual(row,{topic:row.topic,extension:"broadcast",
      event:kind,payload:{},private:true});
    await db.exec("delete from realtime.messages");
  }
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role "+role);
    await assert.rejects(open(a),/permission denied/);
    await assert.rejects(db.query("select * from gw_live.feeds"),/permission denied/);
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  assert.equal(await open(a,b),null);
  const one = await open(a), two = await open(b), outsider = await open(c);
  assert.equal((await open(b)).topic,two.topic);
  assert.notEqual(one.topic,two.topic);
  assert.ok(one.ttl <= 300 && one.ttl > 290);
  assert.ok(!one.topic.includes(a));
  await db.exec("reset role");
  await db.query("insert into player_interactions values ($1,$2,$3,'chat_request','accepted')",[a,b,dm]);
  await db.exec("set role anon");
  assert.equal((await events()).length,0);
  await db.query("select set_config('test.topic',$1,false)",["gw-"+randomUUID()]);
  assert.equal((await events()).length,0);
  await db.query("select set_config('test.topic',$1,false)",[outsider.topic]);
  assert.equal((await events()).length,0);
  await db.query("select set_config('test.topic',$1,false)",[one.topic]);
  assert.equal((await events()).length,1);
  await assert.rejects(db.query("insert into realtime.messages values ($1,'broadcast','fake','{}',true)",[one.topic]),
    /row-level security/);
  await db.exec("reset role");
  await db.exec("set role authenticated");
  assert.equal((await events()).length,0);
  await db.exec("reset role");
  await check("inbox",one.topic,two.topic);
  const chat = async (type,room) => (await db.query(
    "insert into chat_messages(room_type,room_id,sender_player_id) values ($1,$2,$3) returning id",
    [type,room,a])).rows[0].id;
  const id = await chat("direct",dm);
  await check("chat",two.topic);
  await db.query("select * from gw_chat_unread($1,$2)",[b,[id]]);
  await check("inbox",two.topic);
  await chat("party",party);
  await check("chat",two.topic);
  const route = () => db.query("insert into party_route_points select $1,$2 from generate_series(1,100)",[party,a]);
  await route();
  await check("route",two.topic);
  const read = () => db.query("select gw_party_route_page($1,$2,0,null) as page",[b,party]);
  const page = (await read()).rows[0].page;
  assert.equal(page.route_sync.revision,1);
  assert.equal(page.route.length,100);
  await db.query("insert into party_evidence select $1 from generate_series(1,41)",[party]);
  await check("party",one.topic,two.topic);
  await db.query("insert into player_blocks values ($1,$2)",[a,b]);
  await check("access",one.topic,two.topic);
  await chat("direct",dm);
  await chat("party",party);
  await route();
  await check(null);
  await db.exec("delete from player_blocks");
  await check("access",one.topic,two.topic);
  await db.query("delete from party_members where player_id=$1",[b]);
  await assert.rejects(read(),{code:"PT403"});
  await check("roster",one.topic,two.topic);
  await route();
  await check(null);
  await db.query("update player_state set active_party_id=$1",[party]);
  await check("roster",one.topic);
  await db.query("update parties set status='ended'");
  await check("roster",one.topic);
  await db.exec("update gw_live.feeds set expires_at=now()-interval '1 second'");
  await db.query("insert into realtime.messages values ($1,'broadcast','expired','{}',true)",[one.topic]);
  await db.exec("set role anon");
  assert.equal((await events()).length,0);
  await db.exec("reset role");
  await db.exec("delete from realtime.messages");
  await db.query("insert into party_events values ($1)",[party]);
  await check(null);
  assert.notEqual((await open(a)).topic,one.topic);
  await db.query("update gridwild_account_sessions set expires_at=now() where id=$1",[a]);
  assert.equal(await open(a),null);
  await db.query("insert into party_events values ($1)",[party]);
  await check(null);
  await open(b);
  await db.exec("drop function realtime.send(jsonb,text,text,boolean)");
  await db.query("insert into party_members values ($1,$2)",[party,b]);
  assert.equal((await db.query("select * from party_members")).rows.length,2);
});
