const { test } = require("node:test");
const assert = require("node:assert/strict");
const { candidates, pickSquares, pickGenus, dayEnd } = require("../js/gw-walk-goals");
const { summarize } = require("../js/gw-walk-review");
const { indexHistory, walkCoverage } = require("../js/gw-survey-coverage");
const { center } = require("../js/gw-survey-grid");

const start = Date.parse("2026-01-01T11:00:00Z");
const end = start + 3600000;
const when = new Date(start + 300000).toISOString();
const empty = ix => ({ix, iy:0, key:String(ix), empty:true});
const revisit = (ix, last) => ({...empty(ix), empty:false, last});

test("a forgotten recap stops at the end of the local day", () => {
  const evening = new Date(2026, 11, 31, 23, 58).getTime();
  assert.equal(dayEnd(evening), new Date(2027, 0, 1).getTime() - 1);
});

test("only mapped gaps and squares at least 365 days old qualify, excluding recent personal visits", () => {
  const pool = candidates([empty(0), empty(0), empty(1), revisit(2, "2025-01-01T11:00:00Z"),
    revisit(3, "2025-01-01T11:00:01Z"), revisit(4, null), revisit(5, "unknown"),
    revisit(6, "2022-04-04")], new Set(["1","6"]), start);
  assert.deepEqual(pool.map(c => c.ix), [0,2]);
  assert.deepEqual(pickSquares(pool), pool);
  assert.deepEqual(pickSquares([]), []);
});

test("offer both revisits and first records, spread targets and rotate through alternatives", () => {
  const pool = [empty(0), empty(1), empty(2), revisit(3, "2022-03-10"), empty(4), empty(10), empty(20)];
  const first = pickSquares(pool);
  assert.deepEqual(first.map(c => c.ix), [0,3,10]);
  const skipped = new Set(first.map(c => c.key));
  const second = pickSquares(pool, skipped);
  assert.equal(second.length, 3);
  assert.ok(second.every(c => !skipped.has(c.key)));
  const last = pickSquares(pool, new Set(pool.slice(0,-1).map(c => c.key)));
  assert.equal(last[0].ix, 20);
  assert.equal(new Set(last.map(c => c.key)).size, 3);
});

test("favor current-season gaps and goals with a matching local lesson, including December rollover", () => {
  const item = (genus, count, when) => ({genus, count, when, months:{[when]:count}});
  const entries = [item("Quercus", 50, 11), item("Acer", 4, 11), item("Pinus", 7, 0), item("Other", 99, 11)];
  const area = {month:11, next:0, entries};
  const history = {seen:new Map(), calendar:Array.from({length:12}, () => new Set())};
  const choose = goals => pickGenus(area, history, [{local:entries.slice(0,3)}], goals)?.genus;
  assert.equal(choose({}), "Quercus");
  assert.equal(choose({Acer:true, Pinus:true}), "Acer");
  history.seen.set("Quercus","2025-12-12");
  history.calendar[11].add("Quercus");
  assert.equal(choose({Pinus:true}), "Acer");
  assert.equal(pickGenus(area, history, [], {}), undefined);
});

const handoff = {gridwildPlayerId:"me", inatUserId:7, inatObservationId:43};
const draft = {id:"photo", observedAt:when, editorSavedAt:when, photos:[{},{}]};
const claim = {obs_id:43, player_id:"me", quest_id:"walk", status:"verified", payload:{target_cell_key:"2,3"}};
const review = options => summarize({
  player:"me", inat:7, start, end, drafts:[], receipts:[], records:[], evidence:[], ...options
});

test("private results distinguish pending photos, completed uploads, and verified distinct quest squares", () => {
  const result = review({
    drafts:[draft, {...draft, id:"untouched", editorSavedAt:null}, {...draft,id:"done"},
      {...draft,id:"before",observedAt:new Date(start-1).toISOString()},
      {...draft,id:"foreign",handoff:{...handoff,gridwildPlayerId:"other"}}],
    receipts:[{id:"done",observedAt:when,handoff}],
    records:[{id:43, observed_on:when, taxonName:"Acer rubrum"}, {id:44,observed_on:"2026-01-01"},
      {id:45, observed_on:when, evidencePending:true}, {id:46,observed_on:when,source:"draft"},
      {id:47, observed_on:new Date(end+1).toISOString()}],
    questId:"walk", target:3,
    evidence:[claim, {...claim,obs_id:50}, ...[
      {player_id:"other"}, {status:"pending"}, {pendingRealSubmit:true}, {mocked:true},
      {quest_id:"another"}, {source:"identification"}, {verification_status:"rejected"}
    ].map((overrides,i)=>({...claim,obs_id:60+i,payload:{target_cell_key:String(i)},...overrides}))]
  });
  assert.deepEqual(result, {
    ids:["43"], genera:["Acer"], pending:1, pendingPhotos:2, claims:2, squares:1, counted:undefined
  });
});

test("party report includes only this participant's counted finds and linked drafts", () => {
  const result = review({
    rows:[{playerId:"other",draftId:"photo",inatObservationId:42},
      {playerId:"me",draftId:"mine"}, {playerId:"me",inatObservationId:43}, {playerId:"me",draftId:"inat:43"}],
    drafts:[draft, {...draft,id:"mine"}], evidence:[claim],
    records:[{id:42,observed_on:when,genus_name:"Pinus"}, {id:43,genus_name:"Acer"}]
  });
  assert.deepEqual(result, {
    ids:["43"], genera:["Acer"], pending:1, pendingPhotos:2, claims:1, squares:1, counted:2
  });
  assert.equal(review({rows:[],drafts:[draft]}).pending,0);
});

test("survey recap counts distinct squares across joined surveys and respects history, evidence and geometry", () => {
  const cells = Array.from({length:9}, (_,i) => [i,0]);
  const survey = {name:"Spring trees", targetTaxon:"Plantae", timeRange:"custom",
    startDate:"2025-01-01",endDate:"2026-01-01",
    geometries:{boundary:[{gridCells:cells}],exclusions:[[{gridCells:[[5,0]]}]],
      assets:cells.map(([x,y])=>center(x,y))}};
  const obs = (id, x, options) => ({id, ...center(x,0), accuracy:15, observed_on:when,
    hasPhoto:true, iconic_taxon_name:"Plantae", ...options});
  const history = indexHistory([
    obs(1,0,{observed_on:"2025-08-10"}), obs(2,0), obs(3,1), obs(4,1),
    obs(5,2,{accuracy:25}), obs(6,3,{obscuredLocation:true}), obs(7,4,{hasPhoto:false}),
    obs(8,5), obs(9,6,{iconic_taxon_name:"Aves"}), obs(10,7,{observed_on:"2026-01-02"}),
    obs(11,8,{evidencePending:true}), obs(12,1,{observed_on:"2026-01-01T13:00:00Z"})
  ]);
  assert.deepEqual(walkCoverage([survey, survey],history,[2,3,4,5,6,7,8,9,10,11],start),
    {sampled:2,added:1});
});
