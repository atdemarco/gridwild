const test = require("node:test");
const assert = require("node:assert/strict");
const {resolveFinds, coordinate, routeDistanceMeters} = require("../netlify/functions/_trip-finds");
const {conditions} = require("../netlify/functions/_party-weather");

test("Missing fixes stay unmapped, and legitimate zero values survive", () => {
  for (const v of ["", " ", null, undefined, "NaN", false, 92]) assert.equal(coordinate(v,90),null);
  assert.equal(coordinate("0",90),0);
  assert.equal(coordinate(-92,180),-92);
});
test("Interleaved walkers contribute their own distance only", () => {
  const mk=(player_id,lat,lng)=>({player_id,lat,lng});
  assert.equal(routeDistanceMeters([mk("a",0,0),mk("b",0,.003),mk("a",.0001,0),mk("b",.0001,.003)]),22);
});
test("Only an exact receipt in this party and account collapses a duplicate",async()=>{
  const db = {from(name){
    return {select(){return this;},in(){return this;},
      data:name==="draft_observations"?
        [{client_draft_id:"first",inat_id:"45",player_id:"me",observed_at:"2026-12-28T12:00:00Z"}]:
        [{obs_id:46,player_id:"me",observed_at:"2026-12-28T12:04:00Z"}]};
  }};
  const mk=(draft_id,player_id="me",party_id="p")=>({player_id,party_id,draft_id,status:"counted",created_at:"later"});
  const rows=[mk("first"), mk("inat:45"),mk("inat:45","other"),mk("inat:45","me","elsewhere"),mk("inat:46")];
  const results=await resolveFinds(db, rows);
  assert.equal(results.length,4);
  assert.equal(results[0].inat_observation_id,"45");
  assert.equal(results[3].observed_at,"2026-12-28T12:04:00Z");
  assert.equal(rows[4].observed_at,undefined);
  assert.equal((await resolveFinds(db,[mk("first")]))[0].inat_observation_id,undefined);
});
test("Weather strips unrelated data and rejects stale or invalid samples",()=>{
  const time=Date.now();
  const sample={time,code:61,tempC:8,cloud:95,precipMm:1,snowCm:0,windKmh:7,windDeg:25,visibilityM:4000};
  assert.deepEqual(conditions({...sample,location:"private"},time),sample);
  assert.equal(conditions(sample,time+3600000),null);
  assert.equal(conditions({...sample,windDeg:null},time),null);
});
