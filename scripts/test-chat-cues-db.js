// Disposable PostgreSQL only. Run with @electric-sql/pglite on NODE_PATH.
const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");

async function test(db) {
  const [a,b,c,dm,party] = Array.from({length:5}, () => randomUUID());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table players (id uuid primary key);
    create table player_interactions (sender_player_id uuid,recipient_player_id uuid,
      room_id uuid,type text,status text);
    create table player_blocks (blocker_player_id uuid,blocked_player_id uuid);
    create table party_members (party_id uuid,player_id uuid,joined_at timestamptz default now());
    create table parties (id uuid,status text,starts_at timestamptz,created_at timestamptz,duration_minutes int);
    insert into players values ('${a}'),('${b}'),('${c}');
    insert into player_interactions values ('${a}','${b}','${dm}','chat_request','pending');
    insert into parties values ('${party}','active',null,now(),60);
    insert into party_members (party_id,player_id) values ('${party}','${a}'),('${party}','${b}');
  `);
  await db.exec(fs.readFileSync("netlify/schema/chat_messages.sql","utf8").replace(/create extension.*;/i,""));
  async function send(author, id = dm) {
    return (await db.query(
      "insert into chat_messages(room_type,room_id,sender_player_id) values ($1,$2,$3) returning id",
      [id === dm ? "direct" : "party",id,author])).rows[0].id;
  }
  async function get(who, ids = []) {
    return (await db.query("select * from gw_chat_unread($1,$2)",[who,ids])).rows;
  }
  await send(a);
  await db.exec(fs.readFileSync("supabase/migrations/20261229000000_chat_cues.sql","utf8"));
  await db.exec("set role authenticated");
  await assert.rejects(get(a), /permission denied/);
  await db.exec("reset role");
  await send(a);
  await db.exec("update player_interactions set status='accepted'");
  assert.deepEqual(await get(b),[]);
  await send(c);
  assert.deepEqual(await get(a),[]);
  const first = await send(a);
  const next = await send(a);
  assert.deepEqual((await get(b,[first])).map(r => r.message_id),[next]);
  assert.deepEqual(await get(c),[]);
  await get(a,[next]);
  assert.equal((await get(b)).length,1);
  await send(a,party);
  assert.deepEqual(await get(c),[]);
  await db.query("insert into party_members (party_id,player_id) values ($1,$2)",[party,c]);
  const last = await send(c,party);
  assert.equal((await get(b)).length,3);
  await db.exec("set role service_role");
  assert.deepEqual((await get(b,[last])).map(r => r.message_id),[next]);
  assert.deepEqual(await get(b,[next]),[]);
  assert.deepEqual(await get(b),[]);
  assert.equal((await get(a)).length,1);
  await db.exec("reset role");
  await db.query("delete from party_members where player_id=$1",[a]);
  assert.deepEqual(await get(a),[]);
  await send(b);
  await db.query("insert into player_blocks values ($1,$2)",[b,a]);
  assert.deepEqual(await get(a),[]);
  await send(a);
  assert.deepEqual(await get(b),[]);
  await send(b,party);
  assert.equal((await get(c)).length,1);
  await db.exec("update parties set created_at = now() - interval '2 hours'");
  assert.deepEqual(await get(c),[]);
  console.log("Private and party unread delivery, account isolation, blocks, stale reads and expiry passed.");
}
const db = new PGlite();
test(db).catch(err => { console.error(err.message, err.where); process.exitCode = 1; })
  .finally(() => db.close());
