// Exercise the actual Netlify handlers without a Supabase project or an iNat account.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { httpError, parseRequestBody } = require("../netlify/functions/_gridwild-player-session");

function fixture() {
  const viewer = randomUUID(),
    member = randomUUID(),
    guest = randomUUID();
  const party = {
    id: randomUUID(),
    name: "Pond walk",
    visibility: "private",
    created_by: viewer,
    duration_minutes: 60,
    status: "active",
    created_at: new Date().toISOString()
  };
  const tables = {
    parties: [party],
    party_members: [
      { party_id: party.id, player_id: viewer, role: "leader" },
      { party_id: party.id, player_id: member, role: "member" }
    ],
    players: [{ id: viewer, display_name: "Robin" }, { id: member }, { id: guest }],
    gridwild_accounts: [{ player_id: viewer }, { player_id: member }],
    player_interactions: [],
    player_blocks: [],
    party_events: [],
    party_evidence: [],
    draft_observations: [],
    party_route_points: [], party_weather: [],
    player_presence: [], player_equipment: [], player_state: [],
    player_quests: [], gridwild_verified_achievements: [], local_niche_stewards: [],
    gridwild_player_inat_accounts: [],
    gridwild_verified_observations: [],
    gridwild_party_links: [],
    gridwild_party_messages: []
  };
  const calls = [];
  const remote = { rows: [{ inat_id: 42 }], delivery: 200, reserved: false };
  const db = {
    from(name) {
      const rows = tables[name];
      assert.ok(rows, name);
      const tests = [];
      let op, value;
      function run(one = false) {
        const matches = rows.filter((row) => tests.every((f) => f(row)));
        if (op === "insert" || op === "upsert") {
          if (Array.isArray(value)) {
            rows.push(...value);
            return { data: value };
          }
          const row =
            name === "gridwild_party_links" && rows[0]
              ? rows[0]
              : {
                  id: randomUUID(),
                  status: "pending",
                  token: randomUUID(),
                  created_at: new Date().toISOString()
                };
          Object.assign(row, value);
          if (!rows.includes(row)) rows.push(row);
          return { data: row };
        }
        if (op === "update") matches.forEach((row) => Object.assign(row, value));
        return { data: one ? matches[0] : matches, count: matches.length };
      }
      return {
        select() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        range() {
          return this;
        },
        neq(k,v) { tests.push(r => r[k] !== v); return this; },
        gte(k,v) { tests.push(r => r[k] >= v); return this; },
        lte(k,v) { tests.push(r => r[k] <= v); return this; },
        or() { return this; },
        eq(k, v) {
          tests.push((r) => r[k] === v);
          return this;
        },
        in(k, vs) {
          tests.push((r) => vs.includes(r[k]));
          return this;
        },
        upsert(v) {
          op = "upsert";
          value = v;
          return this;
        },
        insert(v) {
          op = "insert";
          value = v;
          return this;
        },
        update(v) {
          op = "update";
          value = v;
          return this;
        },
        delete() {
          op = "delete";
          return this;
        },
        async maybeSingle() {
          return run(true);
        },
        async single() {
          return run(true);
        },
        then(resolve, reject) {
          return Promise.resolve(run()).then(resolve, reject);
        }
      };
    },
    async rpc(name, args) {
      if (name === "gw_party_route_page") {
        (remote.pages ??= []).push(args);
        return remote.routePage ?? {error:{code:"PGRST202",message:"Missing gw_party_route_page"}};
      }
      if (name === "gw_save_party_walk_batch") {
        remote.walkBatches = (remote.walkBatches || 0) + 1;
        return remote.walkResult ?? {error:{code:"PGRST202",message:"Missing public.gw_save_party_walk_batch"}};
      }
      if (name === "gw_save_party_route_batch") {
        remote.batches = (remote.batches || 0) + 1;
        return remote.batchResult ?? {error:{code:"PGRST202",message:"Missing public.gw_save_party_route_batch"}};
      }
      if (name === "gw_refresh_party_taxa") {
        let n = 0;
        for (const row of args.p_rows) {
          const match = tables.party_evidence.find(e => e.player_id === row.player_id &&
            e.party_id === args.p_party && e.draft_id === row.draft_id);
          if (match) {
            Object.assign(match,{taxon:row.taxon,iconic_taxon:row.iconic_taxon});
            n++;
          }
        }
        return {data:n};
      }
      if (name === "gw_walk_nearby") {
        return { data: args.p_viewer === viewer && args.p_party === party.id ? remote.markers : [] };
      }
      if (name === "party_invite_candidates") return { data: remote.rows };
      assert.equal(name, "reserve_party_message");
      assert.equal(args.link_token, tables.gridwild_party_links[0].token);
      const duplicate = remote.reserved;
      remote.reserved = true;
      return { data: duplicate ? "duplicate" : "reserved" };
    }
  };

  function auth(playerId, token) {
    if (token !== "session") throw httpError(401, "Sign in");
    return { playerId, type: playerId === guest ? "guest" : "account" };
  }
  const session = {
    httpError,
    parseRequestBody,
    authorizePlayerRequest(_db, event) {
      const body = parseRequestBody(event);
      return auth(body.player_id, body.session_token);
    }
  };
  const account = {
    hashToken: require("../netlify/functions/_gridwild-account-session").hashToken,
    accountTableHint: (e) => e.message,
    requireAccountSession(_db, options) {
      return auth(options.playerId, options.sessionToken);
    }
  };
  const connection = {
    tokenForPlayer: async () => ({ user: { id: 1 }, api_token: "mock" }),
    configuration: () => ({ redirect: new URL("https://test.invalid/callback") }),
    json: (statusCode, data) => ({ statusCode, body: JSON.stringify(data) }),
    inatJson: async (url) => {
      if (url.pathname.endsWith("/users/autocomplete")) {
        assert.equal(url.searchParams.get("q"), "tu");
        return { results: [{ id: 42, login: "turtle" }] };
      }
      assert.equal(url.searchParams.get("following"), "yes");
      assert.ok(url.searchParams.get("fields").includes("friend_user:("));
      return {
        results: [{ friend_user: { id: 42, login: "turtle" }, following: true, trust: true }]
      };
    }
  };
  function load(name) {
    const module = { exports: {} };
    vm.runInNewContext(
      fs.readFileSync(path.join(__dirname, "../netlify/functions", name + ".js"), "utf8"),
      {
        module,
        exports: module.exports,
        process: { env: {} },
        URL,
        Buffer,
        AbortSignal: globalThis.AbortSignal,
        AbortController: globalThis.AbortController,
        setTimeout,
        clearTimeout,
        require(id) {
          if (id === "@supabase/supabase-js") return { createClient: () => db };
          if (id === "./_inat-connection") return connection;
          if (id === "./_gridwild-account-session") return account;
          if (id === "./_gridwild-player-session") return session;
          if (id === "../../js/gw-social-features") return require("../js/gw-social-features");
          if (id === "../../js/gw-survey-rules") return require("../js/gw-survey-rules");
          return id.startsWith("./") ? load(id.slice(2)) : require(id);
        },
        async fetch(url, options) {
          calls.push({ url, options });
          if (!remote.delivery) throw new Error("timeout");
          return {
            ok: remote.delivery === 200,
            status: remote.delivery,
            json: async () => ({ results: remote.observations || [] })
          };
        }
      }
    );
    return module.exports;
  }
  const cache = new Map();
  async function run(name, params, player = viewer) {
    if (!cache.has(name)) cache.set(name, load(name).handler);
    const result = await cache.get(name)({
      httpMethod: "POST",
      body: JSON.stringify({
        party_id: party.id,
        player_id: player,
        session_token: "session",
        ...params
      })
    });
    return { status: result.statusCode, ...JSON.parse(result.body) };
  }
  const social = (action, params = {}, player) =>
    run("party-social", { ...params, action }, player);
  return { run, social, viewer, member, guest, party, tables, calls, remote };
}

test("HUD integrates a fresh private marker once and retains all nearby restrictions", async () => {
  const { run, tables, remote, party, member, viewer } = fixture();
  const request = (extra = {}) => run("get-nearby-player-presence", {lat:38,lng:-77,radius_m:500,...extra});
  const row = {player_id:member,lat:38,lng:-77,last_seen_at:new Date(Date.now()-185000).toISOString()};
  remote.markers=[row];
  tables.player_state.push({player_id:member,active_party_id:party.id});
  assert.equal((await request({session_token:"bad"})).status,401);
  assert.equal((await request({party_id:null})).presences.length,0);
  assert.equal((await request({lat:39})).presences.length,0);
  const {presences}=await request();
  assert.equal(presences.length,1);
  assert.equal(presences[0].walk_party_id,party.id);
  assert.equal(presences[0].last_seen_at,row.last_seen_at);
  tables.player_blocks.push({blocker_player_id:member,blocked_player_id:viewer});
  assert.equal((await request()).presences.length,0);
  tables.player_blocks.length=0;
  tables.player_presence.push({...row,last_seen_at:new Date().toISOString(),visibility:"visible",status:"online"});
  const fresh=await request();
  assert.equal(fresh.presences.length,1);
  assert.equal(fresh.presences[0].walk_party_id,undefined);
});

test("background routes require a valid player session and membership, including guests", async () => {
  const { run, tables, guest, party, member } = fixture();
  const name = "add-party-route-point";
  const time = Date.now();
  const payload = {background_points:[{lat:38,lng:-77,time,accuracy:8}]};
  assert.equal((await run(name,{ ...payload,session_token:"wrong" },member)).status,401);
  assert.equal((await run(name,payload,guest)).status,403);
  assert.equal(tables.party_route_points.length,0);
  tables.party_members.push({party_id:party.id,player_id:guest,joined_at:new Date(time).toISOString()});
  const receipt = await run(name,payload,guest);
  assert.equal(receipt.status,200);
  assert.equal(receipt.processed,1);
  assert.equal(tables.party_route_points[0].player_id,guest);
  assert.equal(tables.party_route_points[0].id,receipt.accepted[0].id);
  const foreground = await run(name,{lat:38,lng:-77,accuracy_meters:10},member);
  assert.equal(foreground.status,200);
  assert.equal(foreground.point.player_id,member);
});

test("signed-in batch handles an unavailable migration, rejected sessions and uncertain writes separately", async () => {
  const {run,remote,tables,member} = fixture();
  const submit = (extra={}) => run("add-party-route-point",{
    background_points:[{lat:38,lng:-77,accuracy:6,time:Date.now()}],...extra
  },member);
  assert.equal((await submit()).status,200); // schema cache miss uses the old authorizer and writer
  assert.equal(tables.party_route_points.length,1);
  remote.batchResult = {error:{code:"PT403",message:"Walk no longer active."}};
  assert.equal((await submit()).status,403);
  remote.batchResult = {error:{code:"PT401",message:"Expired session."}};
  assert.equal((await submit()).status,401);
  remote.batchResult = {error:{code:"08006",message:"Connection lost"}};
  assert.equal((await submit()).status,500);
  remote.batchResult = {data:{}};
  assert.equal((await submit()).status,500);
  remote.batchResult = {data:{ended:false,accepted:[{id:randomUUID(),time:Date.now()}]}};
  assert.equal((await submit()).status,500);
  remote.batchResult = {data:{ended:true,accepted:[]}};
  assert.equal((await submit()).ended,true);
  assert.equal((await submit({background_points:[{lat:91}]})).status,400);
  assert.equal(remote.batches,7);
  assert.equal(tables.party_route_points.length,1);
});

test("only a confirmed opt-in Android receipt can slow a walk, and a lost receipt never triggers a second write", async () => {
  const {run,remote,member} = fixture();
  const id = randomUUID();
  const submit = (extra={}) => run("add-party-route-point",{
    adaptive_sync:true,walk_id:id,walk_started:Date.now()-60000,private_solo:true,
    background_points:[{lat:38,lng:-77,accuracy:6,time:Date.now()}],...extra
  },member);
  remote.batchResult = {data:{ended:false,accepted:[]}};
  const legacy = await submit();
  assert.equal(legacy.status,200);
  assert.equal(legacy.private_solo,undefined);
  assert.equal(remote.walkBatches,1);
  assert.equal(remote.batches,1);
  remote.walkResult = {data:{ended:false,accepted:[],private_solo:true}};
  assert.equal((await submit({adaptive_sync:false})).private_solo,undefined);
  assert.equal((await submit({walk_id:null,hud_batch:true})).private_solo,undefined);
  assert.equal(remote.walkBatches,1);
  assert.equal(remote.batches,3);
  assert.equal((await submit()).private_solo,true);
  remote.walkResult.data.private_solo = false;
  assert.equal((await submit()).private_solo,false);
  remote.walkResult.data.private_solo = "true";
  assert.equal((await submit()).private_solo,undefined);
  remote.walkResult = {data:{ended:true,accepted:[],private_solo:true}};
  assert.equal((await submit()).private_solo,undefined);
  remote.walkResult = {error:{code:"08006",message:"Connection lost"}};
  assert.equal((await submit()).status,500);
  remote.walkResult = {error:{code:"PT403",message:"Walk no longer active."}};
  assert.equal((await submit()).status,403);
  remote.walkResult = {data:{private_solo:true}};
  assert.equal((await submit()).status,500);
  assert.equal(remote.batches,3);
});

test("a joined refresh includes only due sections and public covers never get member routes or weather", async () => {
  const {run,party,tables,viewer,guest} = fixture();
  tables.party_route_points.push({id:randomUUID(),player_id:viewer,party_id:party.id,lat:38,lng:-77});
  tables.party_weather.push({party_id:party.id,player_id:viewer,conditions:{code:64}});
  const include = {route:"recap",nearby:true,history:true};
  assert.equal((await run("get-party",{include},guest)).status,403);
  assert.equal((await run("get-party",{include,session_token:"bad"})).status,401);
  party.visibility = "public";
  const cover = await run("get-party",{include},guest);
  assert.equal(cover.status,200,cover.error);
  assert.deepEqual(cover.extras.route,[]);
  assert.deepEqual(cover.extras.weather,[]);
  assert.equal(cover.extras.nearby.length,1);
  assert.equal((await run("get-party",{})).extras,undefined);
  const live = await run("get-party",{include:{route:"shared"}});
  assert.equal(live.extras.route.length,1);
  assert.equal(live.extras.weather,undefined);
  assert.equal(live.extras.nearby,undefined);
  tables.party_members.pop();
  assert.deepEqual((await run("get-party",{include:{route:"shared"}})).extras,{});
  const none = await run("get-party",{party_id:null,include});
  assert.equal(none.party,null);
  assert.equal(none.extras.nearby.length,1);
  assert.equal(none.extras.route,undefined);
  const next = randomUUID();
  tables.player_state.push({player_id:viewer,active_party_id:next});
  const ended = await run("end-party",{});
  assert.equal(ended.status,200,ended.error);
  assert.equal(tables.player_state[0].active_party_id,next);
  const recap = await run("get-party",{include});
  const route = await run("get-party-route",{});
  assert.deepEqual(recap.extras.route,route.route);
  assert.deepEqual(recap.extras.weather,route.weather);
  assert.deepEqual(recap.extras.history,(await run("get-party-history",{})).parties);
  assert.equal(recap.extras.history.length,1);
  assert.deepEqual(recap.extras.nearby,[]);
});

test("private departures and deleted parties clear only the matching active walk on a live read", async () => {
  const {run, party, viewer, tables, member} = fixture();
  tables.party_members.shift();
  const current = {player_id:viewer, active_party_id:party.id};
  const other = {player_id:member, active_party_id:party.id};
  tables.player_state.push(current, other);
  assert.equal((await run("get-party", {})).status, 403);
  assert.equal(current.active_party_id, party.id, "opening a cover is not a live read");
  const include = {live:true};
  assert.equal((await run("get-party", {include, session_token:"bad"})).status, 401);
  assert.equal(current.active_party_id, party.id);
  assert.equal((await run("get-party", {include})).status, 403);
  assert.equal(current.active_party_id, null);
  assert.equal(other.active_party_id, party.id);
  const missing = randomUUID();
  current.active_party_id = missing;
  assert.equal((await run("get-party", {party_id:null})).status, 404);
  assert.equal(current.active_party_id, null);
  current.active_party_id = randomUUID();
  const next = current.active_party_id;
  assert.equal((await run("get-party", {include})).status, 403);
  assert.equal((await run("get-party", {include, party_id:missing})).status, 404);
  assert.equal(current.active_party_id, next);
});

test("delayed clears and legacy clients cannot overwrite another phone's newer active membership", async () => {
  const {run, party, viewer, tables} = fixture();
  const next = {...party, id:randomUUID()};
  tables.parties.push(next);
  tables.party_members.push({party_id:next.id, player_id:viewer, role:"leader"});
  const current = {player_id:viewer, active_party_id:next.id};
  tables.player_state.push(current);
  const clear = params => run("set-active-party", {party_id:null, ...params});
  party.status = "ended";
  assert.equal((await run("set-active-party", {party_id:party.id})).status, 200);
  assert.equal((await clear({expected_party_id:party.id})).status, 200);
  assert.equal((await clear()).state.active_party_id, next.id);
  assert.equal((await clear({expected_party_id:next.id, session_token:"bad"})).status, 401);
  assert.equal(current.active_party_id, next.id);
  assert.equal((await clear({expected_party_id:next.id})).state.active_party_id, null);
  current.active_party_id = party.id;
  assert.equal((await clear()).state.active_party_id, null);
  assert.equal(tables.player_state.length, 1);
});

test("active route changes are opt-in, scoped to members and distinct from complete recaps", async () => {
  const {run,party,tables,viewer,guest,remote} = fixture();
  const point = {id:randomUUID(),player_id:viewer,party_id:party.id,lat:38,lng:-77};
  tables.party_route_points.push(point);
  tables.party_weather.push({party_id:party.id,player_id:viewer,conditions:{code:64}});
  const route_sync = {v:1,party_id:party.id,since:7};
  const include = {route:"live",route_sync};
  party.visibility="public";
  assert.equal((await run("get-party",{include,session_token:"wrong"})).status,401);
  assert.deepEqual((await run("get-party",{include},guest)).extras.route,[]);
  assert.equal((await run("get-party-route",{route_sync},guest)).status,403);
  assert.deepEqual((await run("get-party-route",{})).route,[point]);
  assert.equal(remote.pages,undefined);
  const legacy = await run("get-party-route",{route_sync});
  assert.deepEqual(legacy.route,[point]);
  assert.equal(legacy.weather.length,1);
  assert.equal(legacy.route_sync,undefined);
  const data = {route:[],route_sync:{party_id:party.id,base:7,revision:7,next:null,removed:[]}};
  remote.routePage = {data};
  const fresh=await run("get-party",{include});
  assert.deepEqual(fresh.extras,data);
  assert.deepEqual({...remote.pages.at(-1)},{p_party:party.id,p_player:viewer,p_since:7,p_after:null});
  const after=randomUUID();
  const more=await run("get-party-route",{route_sync:{...route_sync,after}});
  assert.equal(remote.pages.at(-1).p_after,after);
  assert.equal(remote.pages.at(-1).p_since,null);
  assert.equal(more.weather,undefined);
  await run("get-party-route",{route_sync:{...route_sync,party_id:randomUUID()}});
  assert.equal(remote.pages.at(-1).p_since,null);
  remote.routePage={error:{code:"PT403"}};
  assert.equal((await run("get-party-route",{route_sync})).status,403);
  const pages=remote.pages.length;
  const recap=await run("get-party",{include:{route:"recap",route_sync}});
  assert.deepEqual(recap.extras.route,[point]);
  assert.equal(recap.extras.weather.length,1);
  await run("end-party",{});
  assert.deepEqual((await run("get-party-route",{route_sync})).route,[point]);
  assert.equal(remote.pages.length,pages);
});

test("manual starts opt into activation and ending only clears the matching party", async () => {
  const {run,tables,viewer} = fixture();
  const manual = await run("create-party",{activate:true});
  assert.equal(manual.activated,true);
  assert.equal(tables.player_state[0].active_party_id,manual.party.id);
  await run("create-party",{activate:false});
  assert.equal(tables.player_state.length,1);
  assert.equal((await run("end-party",{party_id:manual.party.id})).active_cleared,true);
  assert.equal(tables.player_state[0].active_party_id,null);
  assert.equal(tables.player_state[0].player_id,viewer);
});

test("regular party evidence requires both creation and observation at or after the start", async () => {
  const { run, party, tables, member } = fixture();
  const start = Date.now() - 60000;
  const at = new Date(start).toISOString();
  const old = new Date(start - 1).toISOString();
  party.created_at = at;
  const valid = { draft_id: "current", draft_created_at: at, observed_at: at };
  const add = (overrides = {}, actor) =>
    run("add-party-evidence", { ...valid, ...overrides }, actor);
  assert.equal(
    (await add({ draft_created_at: old, walk_starter_draft_id: valid.draft_id })).status,
    409
  );
  assert.equal((await add({ observed_at: old })).status, 409);
  assert.equal((await add({ observed_at: null })).status, 400);
  assert.equal((await add({ draft_created_at: "invalid" })).status, 400);
  assert.equal(tables.party_evidence.length, 0);
  assert.equal((await add()).status, 200);
  party.starts_at = new Date(start + 10000).toISOString();
  assert.equal((await add({ draft_id: "before-scheduled-start" }, member)).status, 409);
  party.status = "scheduled";
  party.starts_at = new Date(Date.now() + 60000).toISOString();
  assert.equal((await add({ draft_id: "future" })).status, 409);
  assert.deepEqual(
    tables.party_evidence.map((row) => row.draft_id),
    ["current"]
  );
});

test("the walk exception is tied to the original party, creator and designated draft", async () => {
  const { run, member, tables } = fixture();
  const old = new Date(Date.now() - 60000).toISOString();
  const { party } = await run("create-party", {
    visibility: "private",
    walk_starter_draft_id: "first"
  });
  const starter = {
    party_id: party.id,
    draft_id: "first",
    draft_created_at: old,
    observed_at: old
  };
  tables.party_members.push({ party_id: party.id, player_id: member, role: "member" });
  assert.equal((await run("add-party-evidence", starter, member)).status, 409);
  assert.equal((await run("add-party-evidence", { ...starter, draft_id: "other" })).status, 409);
  const regular = await run("create-party", { visibility: "private" });
  assert.equal(
    (await run("add-party-evidence", { ...starter, party_id: regular.party.id })).status,
    409
  );
  assert.equal((await run("add-party-evidence", starter)).status, 200);
  assert.equal(tables.party_evidence.length, 1);
});

test("iNaturalist recap skips pre-start observations, even within five minutes", async () => {
  const { run, party, tables, viewer, remote, calls } = fixture();
  const start = Date.now() - 60000;
  party.created_at = new Date(start - 3600000).toISOString();
  party.starts_at = new Date(start).toISOString();
  tables.gridwild_player_inat_accounts.push({
    player_id: viewer,
    inat_user_id: 42,
    inat_login: "robin"
  });
  remote.observations = [-1, 0, 1000, null].map((offset, index) => ({
    id: index + 1,
    geojson: { coordinates: [-77, 38] },
    time_observed_at: offset === null ? null : new Date(start + offset).toISOString(),
    created_at: new Date().toISOString()
  }));
  const result = await run("sync-party-inat-observations", {});
  assert.equal(result.status, 200, result.error);
  assert.equal(result.skipped.outside_window, 1);
  assert.equal(result.skipped.missing_exact_time, 1);
  assert.deepEqual(
    result.evidence.map((row) => row.draft_id),
    ["inat:2", "inat:3"]
  );
  party.starts_at = new Date(Date.now() + 60000).toISOString();
  party.status = "scheduled";
  assert.equal((await run("sync-party-inat-observations", {})).skipped.future_party, true);
  assert.equal(calls.length, 1);
});

test("Sync refreshes existing public IDs without importing twice or resetting exclusions", async () => {
  const {run, viewer, party, tables, remote} = fixture();
  const t = Date.now() - 120000;
  party.created_at = new Date(t).toISOString();
  tables.gridwild_player_inat_accounts.push({player_id:viewer,inat_user_id:42,inat_login:"robin"});
  tables.draft_observations.push({player_id:viewer,client_draft_id:"a",inat_id:"7"});
  const base = {party_id:party.id,player_id:viewer,status:"counted",taxon:"Unknown"};
  tables.party_evidence.push({...base,draft_id:"a"}, {...base,draft_id:"inat:7",taxon:"Life"},
    {...base,draft_id:"inat:8",status:"excluded"}, {...base,draft_id:"inat:9"});
  remote.observations = [7,8,9].map(id=>({id, user:{id:42}, geojson:{coordinates:[-77,38]},
    time_observed_at:new Date(t+1000).toISOString(), obscured:id===9,
    taxon:{name:"Hedera helix",preferred_common_name:"Common ivy",iconic_taxon_name:"Plantae"}}));
  const result = await run("sync-party-inat-observations",{});
  assert.equal(result.status,200,result.error);
  assert.equal(result.updated,2);
  assert.equal(result.imported,0);
  assert.equal(result.evidence.length,3);
  assert.equal(result.evidence.find(e=>e.draft_id==="a").taxon,"Common ivy");
  assert.equal(result.evidence.find(e=>e.draft_id==="a").inat_observation_id,"7");
  assert.equal(result.evidence.find(e=>e.draft_id==="inat:8").status,"excluded");
  assert.equal(result.evidence.find(e=>e.draft_id==="inat:9").taxon,"Unknown");
  assert.equal((await run("sync-party-inat-observations",{})).updated,0);
});

test("History reads the saved trip distance without downloading raw GPS points", async () => {
  const {run,party,tables} = fixture();
  delete tables.party_route_points;
  Object.assign(party,{status:"ended",ended_at:new Date().toISOString(),route_distance_meters:3918});
  const history = await run("get-party-history",{});
  assert.equal(history.status,200,history.error);
  assert.equal(history.parties[0].route_distance_meters,3918);
});

test("only members obtain links, only hosts rotate, guest membership requires an unexpired token", async () => {
  const { social, run, member, guest, party, tables } = fixture();
  assert.equal((await social("link", { session_token: "" })).status, 401);
  assert.equal((await social("link", {}, guest)).status, 403);
  const { token } = await social("link", {}, member);
  assert.equal((await social("rotate", {}, member)).status, 403);
  assert.equal((await social("preview", { invite_token: token }, guest)).count, 2);
  assert.equal((await run("join-party", {}, guest)).status, 403);
  const rotated = await social("rotate");
  assert.notEqual(token, rotated.token);
  assert.equal((await run("join-party", { invite_token: token }, guest)).status, 410);
  assert.equal((await run("join-party", { invite_token: rotated.token }, guest)).status, 200);
  assert.equal((await run("join-party", { invite_token: rotated.token })).member.role, "leader");
  assert.equal(tables.party_members.length, 3);
  party.status = "ended";
  assert.equal((await social("preview", { invite_token: rotated.token }, guest)).status, 409);
});

test("Player Info returns the mutual friendship and the same removal ID on both sides",async()=>{
  const {run,viewer,member}=fixture();
  const profile=(actor,target)=>run("get-player-info",{target_player_id:target},actor);
  assert.equal((await profile(viewer,member)).friendship,null);
  const {interaction}=await run("create-player-interaction",{type:"friend_request",target_player_id:member});
  assert.equal((await profile(viewer,member)).friendship,"sent");
  assert.equal((await profile(member,viewer)).friendship,"received");
  await run("respond-player-interaction",{interaction_id:interaction.id,response:"accept"},member);
  for(const [who,target] of [[viewer,member],[member,viewer]]) {
    const result=await profile(who,target);
    assert.equal(result.friendship,"friends");
    assert.equal(result.request_id,interaction.id);
  }
  await run("respond-player-interaction",{interaction_id:interaction.id,response:"dismiss"},viewer);
  assert.equal((await profile(member,viewer)).friendship,null);
});

test("only the recipient accepts a mutual friend request, duplicate requests coalesce, blocks win", async () => {
  const { run, member, viewer, tables } = fixture();
  const request = { type: "friend_request", target_player_id: member };
  const first = await run("create-player-interaction", request);
  assert.equal(first.status, 200);
  const accept = { interaction_id: first.interaction.id, response: "accept" };
  await run("create-player-interaction", { ...request, target_player_id: viewer }, member);
  assert.equal(tables.player_interactions.length, 1);
  assert.equal((await run("respond-player-interaction", accept)).status, 403);
  assert.equal(
    (await run("respond-player-interaction", accept, member)).interaction.status,
    "accepted"
  );
  await run("create-player-interaction", { type: "block", target_player_id: viewer }, member);
  assert.equal(tables.player_interactions[0].status, "dismissed");
  assert.equal((await run("create-player-interaction", request)).status, 403);
});

test("reviewed iNat invites recheck account, blocks, duplicates, link, and exact destination", async () => {
  const { social, guest, member, party, calls, remote } = fixture();
  const { token } = await social("link");
  const reviewed_link = "https://test.invalid/open/?party=" + party.id + "#invite=" + token;
  const msg = {
    invite_token: token,
    reviewed_link,
    inat_id: 42,
    sender_inat_id: 1,
    confirmed: true,
    note: "Meet at the pond!"
  };
  assert.equal((await social("following", {}, guest)).status, 403);
  assert.deepEqual((await social("naturalists", { query: "@tu" })).people, [
    { inat_id: 42, login: "turtle" }
  ]);
  assert.deepEqual((await social("following")).people, [{ inat_id: 42, login: "turtle" }]);
  for (const override of [
    { confirmed: false },
    { sender_inat_id: 12 },
    { reviewed_link: "https://elsewhere.invalid" },
    { invite_token: randomUUID() },
    { inat_id: [42, 43] }
  ]) {
    assert.ok((await social("message", { ...msg, ...override })).status >= 400);
  }
  for (const rows of [[], [{ joined: true }], [{ invited: true }], [{ player_id: member }]]) {
    remote.rows = rows;
    assert.equal((await social("message", msg)).status, 409);
  }
  assert.equal(calls.length, 0);
  remote.rows = [{ inat_id: 42 }];
  assert.equal((await social("message", msg)).sent, true);
  assert.equal((await social("message", msg)).status, 409);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.inaturalist.org/v2/messages");
  assert.equal(calls[0].options.method, "POST");
  const { message } = JSON.parse(calls[0].options.body);
  assert.equal(message.to_user_id, 42);
  assert.equal(message.body, msg.note + "\n\nJoin the Field Party on GridWild\n" + reviewed_link);
  remote.delivery = 0;
  remote.reserved = false;
  const olderClient = { ...msg, reviewed_link: reviewed_link.replace("/open/", "/") };
  assert.equal((await social("message", olderClient)).status, 504);
  assert.equal((await social("message", msg)).status, 409);
  assert.equal(calls.length, 2);
});
