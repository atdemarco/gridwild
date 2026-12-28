// Disposable PostgreSQL. Run with @electric-sql/pglite on NODE_PATH.
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const fs = require("node:fs");

async function test(db) {
  const [walker,viewer,other,party,walk,fix] = Array.from({length:6},()=>randomUUID());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table players (id uuid primary key);
    create table party_route_points (id uuid primary key,party_id uuid,player_id uuid,
      created_at timestamptz,lat float8,lng float8,accuracy_meters float8);
    create table player_presence (player_id uuid,visibility text,last_seen_at timestamptz);
    create table player_state (player_id uuid,active_party_id uuid);
    create table party_members (player_id uuid,party_id uuid,joined_at timestamptz);
    create table parties (id uuid,status text,starts_at timestamptz,created_at timestamptz,duration_minutes integer);
    create table player_blocks (blocker_player_id uuid,blocked_player_id uuid);
    insert into players values ('${walker}'),('${viewer}'),('${other}');
    insert into parties values ('${party}','active',now()-interval '20 minutes',now(),60);
    insert into player_state select id,'${party}' from players;
    insert into party_members select id,'${party}',now()-interval '10 minutes' from players where id<>'${other}';
    insert into player_presence values ('${walker}','visible',now()-interval '6 minutes');
    insert into party_route_points values ('${fix}','${party}','${walker}',now()-interval '3 minutes',38,-77,5);
  `);
  await db.exec(fs.readFileSync("supabase/migrations/20261230000000_party_walk_markers.sql","utf8"));
  async function mark(id=walk,point=fix) {
    await db.query("select gw_walk_marker($1,$2,$3,$4)",[walker,party,id,point]);
  }
  const read = async (who=viewer) =>
    (await db.query("select * from gw_walk_nearby($1,$2)",[who,party])).rows;
  for(const role of ["anon","authenticated"]) {
    await db.exec("set role "+role);
    await assert.rejects(mark(),/permission denied/);
    await assert.rejects(read(),/permission denied/);
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  await mark();
  assert.equal((await read())[0].lat,38);
  assert.equal((await read(other)).length,0);
  assert.equal((await read(walker)).length,0);
  await mark(randomUUID(),null);
  assert.equal((await read()).length,1);
  await db.exec("reset role");
  for (const change of [
    `insert into player_blocks values ('${walker}','${viewer}')`,
    `insert into player_blocks values ('${viewer}','${walker}')`,
    "update player_presence set visibility='hidden'",
    "update player_presence set last_seen_at=now()",
    "update parties set status='ended'",
    "update parties set duration_minutes=15",
    "update gw_walk.markers set captured=now()-interval '5 minutes'",
    ...[walker,viewer].flatMap(id=>[
      `delete from party_members where player_id='${id}'`,
      `update party_members set joined_at=now() where player_id='${id}'`,
      `update player_state set active_party_id=null where player_id='${id}'`
    ])
  ]) {
    await db.exec("begin; "+change);
    assert.equal((await read()).length,0,change);
    await db.exec("rollback");
  }
  await mark(walk,null);
  assert.equal((await read()).length,0);
  console.log("Private marker roles, visibility, membership, blocks, freshness and walk cleanup passed.");
}
const db = new PGlite();
test(db).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.close());
