// Local PostgreSQL only. Run with @electric-sql/pglite on NODE_PATH.
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

async function setup(t) {
  const db = new PGlite();
  t.after(() => db.close());
  const [party,other,host,friend] = Array.from({length:4}, () => randomUUID());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table parties(id uuid primary key,status text);
    create table party_members(party_id uuid,player_id uuid);
    create table party_route_points(id uuid primary key default gen_random_uuid(),
      party_id uuid references parties on delete cascade, player_id uuid,
      created_at timestamptz, lat float8,lng float8,accuracy_meters float8);
    insert into parties values ('${party}','active'),('${other}','active');
    insert into party_members values ('${party}','${host}'),('${party}','${friend}'),('${other}','${host}');
  `);
  const install = () => db.exec(fs.readFileSync("supabase/migrations/20270106000000_party_route_changes.sql","utf8"));
  async function read(since=null,after=null,id=party,viewer=host) {
    return (await db.query("select gw_party_route_page($1,$2,$3,$4) as page",
      [viewer,id,since,after])).rows[0].page;
  }
  async function add(start,end) {
    await db.query(`insert into party_route_points(party_id,player_id,created_at,lat,lng,accuracy_meters)
      select $1::uuid,w.id,timestamptz '2027-01-01 12:00:00Z'+n*interval '8 seconds',38+n*0.00009,-77,4
      from (values ($2::uuid),($3::uuid)) w(id) cross join generate_series($4::int,$5::int) n`,
      [party,host,friend,start,end]);
  }
  return {db,party,other,host,friend,read,add,install};
}

test("only authorized route reads receive current points, late fixes, corrections and removals",async t => {
  const {db,party,other,friend,read,add,install} = await setup(t);
  await add(2,2); // already walking when W4 is installed
  await install();
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role "+role);
    await assert.rejects(read(),/permission denied/);
    await assert.rejects(db.query("select * from gw_routes.batches"),/permission denied/);
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  await assert.rejects(read(null,null,other,friend),{code:"PT403"});
  const first = await read();
  await db.exec("reset role");
  assert.equal(first.route.length,2);
  assert.equal(first.route_sync.revision,0);
  assert.deepEqual((await read(0)).route,[]);
  await add(1,1);
  const late = await read(0);
  assert.equal(late.route.length,2);
  assert.ok(late.route.every(r=>r.created_at<first.route[0].created_at));
  const [a,b] = first.route;
  await db.exec(`insert into party_route_points select * from party_route_points on conflict do nothing`);
  assert.equal((await read(1)).route_sync.revision,1);
  await db.query("update party_route_points set lat=39 where id=$1",[a.id]);
  await db.query("update party_route_points set lat=40 where id=$1",[a.id]);
  await db.query("delete from party_route_points where id=$1",[b.id]);
  const edited = await read(1);
  assert.deepEqual(edited.route,[{...a,lat:40}]);
  assert.deepEqual(edited.route_sync.removed,[b.id]);
  await db.query("update party_route_points set party_id=$1 where id=$2",[other,a.id]);
  const moved = await read(edited.route_sync.revision);
  assert.deepEqual(moved.route,[]);
  assert.deepEqual(moved.route_sync.removed,[a.id]);
  assert.deepEqual((await read(0,null,other)).route,[{...a,party_id:other,lat:40}]);
  assert.equal((await read(999)).route_sync.base,null);
  await db.query("delete from parties where id=$1",[other]);
  assert.deepEqual((await db.query("select * from gw_routes.batches where party_id=$1",[other])).rows,[]);
  await db.query("update parties set status='ended' where id=$1",[party]);
  await add(3,3);
  assert.equal(await read(0),null);
  assert.deepEqual((await db.query("select * from gw_routes.batches")).rows,[]);
});

test("large updates and expired history recover through ID pages, preserving identical GPS timestamps",async t=>{
  const {db,install,add,read}=await setup(t);
  await install();
  await add(0,599);
  assert.equal((await read(0)).route.length,1200);
  await add(600,1600);
  const page = await read(1);
  assert.equal(page.route_sync.base,null);
  assert.equal(page.route.length,1000);
  const ids = new Set(page.route.map(r=>r.id));
  let next=page.route_sync.next;
  for (let i=0;i<3;i++) {
    assert.ok(next);
    const part=await read(null,next);
    assert.ok(part.route.every(r=>r.id>next));
    part.route.forEach(r=>ids.add(r.id));
    next=part.route_sync.next;
  }
  assert.equal(next,null);
  assert.equal(ids.size,3202);
  for(let i=0;i<65;i++) await add(2000+i,2000+i);
  assert.equal((await db.query("select count(*)::int as n from gw_routes.batches")).rows[0].n,64);
  assert.equal((await read(2)).route_sync.base,null);
  assert.equal((await read(3)).route.length,128);
});

test("52 minutes, two walkers, one route read every 30 seconds",async t=>{
  const {install,read,add}=await setup(t);
  await install();
  const all=[];
  let previous=0,revision=0,oldBytes=0,newBytes=0,oldRows=0;
  for (let tick=1;tick<=104;tick++) {
    const count=Math.ceil(tick*30/8);
    await add(previous,count-1);
    const page=await read(tick===1?null:revision);
    assert.equal(page.route.length,(count-previous)*2);
    all.push(...page.route);
    previous=count;
    revision=page.route_sync.revision;
    oldRows+=all.length;
    oldBytes+=Buffer.byteLength(JSON.stringify({route:all}));
    newBytes+=Buffer.byteLength(JSON.stringify(page));
  }
  assert.equal(all.length,780);
  assert.deepEqual(new Set(all.map(r=>r.id)), new Set((await read()).route.map(r=>r.id)));
  assert.ok(newBytes<oldBytes*.03);
  t.diagnostic(`Uncompressed route JSON, ${oldRows} -> ${all.length} rows, ${oldBytes} -> ${newBytes} bytes`);
});
