// Isolated PostgreSQL fixture. Run with @electric-sql/pglite on NODE_PATH.
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { routeDistanceMeters } = require("../netlify/functions/_trip-finds");

test("finished distances, late fixes, and identity-safe label refresh", async () => {
  const db = new PGlite();
  const [past, active, empty, one, two] = Array.from({length:5}, () => randomUUID());
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table parties(id uuid primary key, status text, ended_at timestamptz);
      create table party_route_points(id uuid primary key default gen_random_uuid(),
        party_id uuid references parties, player_id uuid, lat float8, lng float8, created_at timestamptz);
      create table party_evidence(party_id uuid,player_id uuid,draft_id text,taxon text,iconic_taxon text,status text);
      insert into parties values ('${past}','ended',now()), ('${active}','active',null);
      insert into party_route_points(party_id,player_id,lat,lng,created_at)
        select '${past}', v.walker::uuid, 38 + n * 0.00001, v.lon, now()+n*interval '1 sec'
        from generate_series(0,1200) n cross join (values ('${one}',-77), ('${two}',-77.003)) v(walker,lon);
      insert into party_evidence values
        ('${past}','${one}','inat:44','Life',null,'excluded'),
        ('${past}','${two}','inat:45','Life',null,'counted'),
        ('${active}','${one}','inat:44','Life',null,'counted');
    `);
    await db.exec(fs.readFileSync("supabase/migrations/20270101000000_party_trip_summaries.sql","utf8"));
    const distance = async id => (await db.query("select route_distance_meters from parties where id=$1",[id])).rows[0].route_distance_meters;
    const rows = (await db.query("select * from party_route_points order by created_at,id")).rows;
    assert.equal(await distance(past), routeDistanceMeters(rows));
    assert.equal(await distance(active), null);
    await db.exec(`
      insert into parties values ('${empty}','ended',now());
      insert into party_route_points(party_id,player_id,lat,lng,created_at) values
        ('${active}','${one}',0,0,now()), ('${active}','${one}',0,0.002,now()+interval '20 sec');
      update parties set status='ended',ended_at=now() where id='${active}';
    `);
    assert.equal(await distance(empty),0);
    assert.equal(await distance(active),222);
    await db.exec(`
      insert into party_route_points(party_id,player_id,lat,lng,created_at) values
        ('${active}','${one}',0.001,0.001,now()+interval '10 sec'),
        ('${active}','${one}',2,2,now()+interval '30 sec');
    `);
    assert.equal(await distance(active),315);
    await db.exec("update party_route_points set lat=0 where lat=0.001");
    assert.equal(await distance(active),222);
    await db.exec("delete from party_route_points where lat=0 and lng=0");
    assert.equal(await distance(active),111);
    const refresh = async () => (await db.query("select gw_refresh_party_taxa($1,$2) as changed",
      [past, JSON.stringify(["44","45"].map(id=>({player_id:one,draft_id:"inat:"+id,taxon:"Ivy",iconic_taxon:"Plantae"})))]
    )).rows[0].changed;
    assert.equal(await refresh(),1);
    assert.equal(await refresh(),0);
    const changed = (await db.query("select * from party_evidence where taxon='Ivy'")).rows;
    assert.equal(changed.length,1);
    assert.equal(changed[0].status,"excluded");
    assert.equal(changed[0].party_id,past);
    assert.equal(changed[0].player_id,one);
    assert.equal((await db.query("select has_function_privilege('anon','gw_refresh_party_taxa(uuid,jsonb)','execute') as granted")).rows[0].granted,false);
  } finally {
    await db.close();
  }
});
