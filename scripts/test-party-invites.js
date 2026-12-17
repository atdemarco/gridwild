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
          const row =
            name === "gridwild_party_links" && rows[0]
              ? rows[0]
              : { id: randomUUID(), status: "pending", token: randomUUID() };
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
        AbortSignal: globalThis.AbortSignal,
        require(id) {
          if (id === "@supabase/supabase-js") return { createClient: () => db };
          if (id === "./_inat-connection") return connection;
          if (id === "./_gridwild-account-session") return account;
          if (id === "./_gridwild-player-session") return session;
          if (id === "../../js/gw-social-features") return require("../js/gw-social-features");
          return id.startsWith("./") ? load(id.slice(2)) : require(id);
        },
        async fetch(url, options) {
          calls.push({ url, options });
          if (!remote.delivery) throw new Error("timeout");
          return { ok: remote.delivery === 200, status: remote.delivery };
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
  const reviewed_link = "https://test.invalid/?party=" + party.id + "#invite=" + token;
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
  assert.equal((await social("message", msg)).status, 504);
  assert.equal((await social("message", msg)).status, 409);
  assert.equal(calls.length, 2);
});
