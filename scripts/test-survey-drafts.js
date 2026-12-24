const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");

test("painted borders preserve area, holes and diagonal islands without internal edges", () => {
  const { loops } = require("../js/gw-survey-paint");
  for (let mask = 1; mask < 512; mask++) {
    const rows = [];
    for (let i = 0; i < 9; i++)
      if (mask & (1 << i)) rows.push([(i % 3) - 2, Math.floor(i / 3) - 1]);
    const rings = loops(rows);
    let twiceArea = 0;
    for (const ring of rings) {
      assert.ok(ring.length >= 4);
      ring.forEach(([x, y], i) => {
        const [u, v] = ring[(i + 1) % ring.length];
        assert.ok((x === u) !== (y === v));
        twiceArea += x * v - y * u;
      });
    }
    assert.equal(twiceArea, rows.length * 2);
    if (mask === 511) assert.equal(rings.length, 1);
    if (mask === 495) assert.equal(rings.length, 2);
    if (mask === 273) assert.equal(rings.length, 3);
  }
});

function device() {
  let who = "one";
  const data = new Map();
  const localStorage = {
    get length() {
      return data.size;
    },
    key: (i) => Array.from(data.keys())[i],
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key)
  };
  function reload() {
    const window = { crypto: require("node:crypto"), GridWildAPI: { getPlayerId: () => who } };
    vm.runInNewContext(fs.readFileSync("js/gw-survey-drafts.js", "utf8"), { window, localStorage });
    return window.GridWildSurveyDrafts;
  }
  return {
    reload,
    login: (id) => {
      who = id;
    },
    localStorage
  };
}
const original = { id: "survey", name: "First", updatedAt: "t1", geometries: {} };
test("closing mid-request preserves the exact retry across restarts for the same player only", () => {
  const { reload, login } = device();
  const store = reload();
  const session = store.begin("server version");
  const item = store.stage(session, original);
  for (const id of ["two", null]) {
    login(id);
    assert.equal(store.list().length, 0);
    assert.throws(() => store.stage(session, original), /Account changed/);
    assert.equal(store.discard(item), false);
  }
  login("one");
  const restored = reload();
  const [pending] = restored.list();
  const retry = restored.stage(restored.begin(pending.base, pending), {
    ...original,
    updatedAt: "t2"
  });
  assert.equal(retry.base, "server version");
  assert.equal(retry.draft.updatedAt, "t1");
  assert.equal(restored.discard(retry), true);
  assert.equal(restored.list().length, 0);
});

test("a stale tab and a delayed save cannot overwrite or discard newer local edits", () => {
  const { reload } = device();
  const store = reload();
  const session = store.begin();
  const item = store.stage(session, original);
  const other = reload();
  const copy = other.read(original.id);
  const newer = other.stage(other.begin(copy.base, copy), { ...original, name: "Second" });
  assert.equal(store.discard(item), false);
  assert.throws(() => store.stage(session, original), /different local version/);
  assert.throws(() => store.stage(store.begin(), original), /different local version/);
  assert.equal(store.read(original.id).draft.name, "Second");
  assert.equal(other.discard(newer), true);
});
test("unreadable entries and a full device leave previous drafts intact", () => {
  const { reload, localStorage } = device();
  const store = reload(),
    session = store.begin();
  const before = store.stage(session, original);
  localStorage.setItem(localStorage.key(0) + "bad", "{");
  localStorage.setItem = () => {
    throw Object.assign(Error("Full"), { name: "QuotaExceededError" });
  };
  assert.throws(() => store.stage(session, { ...original, name: "Second" }), /Full/);
  assert.equal(store.list().length, 1);
  assert.equal(session.revision, before.revision);
  assert.equal(store.read(original.id).draft.name, original.name);
});

// Exercise the real handler with an in-memory substitute for the Supabase query builder.
function service() {
  let row = null,
    writes = 0,
    race = false;
  const db = {
    from(table) {
      assert.equal(table, "surveys");
      let op = "read",
        next;
      const conditions = {};
      return {
        select() {
          return this;
        },
        update(value) {
          op = "edit";
          next = value;
          return this;
        },
        insert(value) {
          op = "create";
          next = value;
          return this;
        },
        eq(field, value) {
          conditions[field] = value;
          return this;
        },
        async maybeSingle() {
          if (op === "read") return { data: row };
          if (op === "create" && (row || race)) return { error: { code: "23505" } };
          if (op === "edit") {
            assert.deepEqual(conditions, {
              id: row.id,
              owner_player_id: row.owner_player_id,
              updated_at: row.updated_at
            });
            if (race) return { data: null };
          }
          writes++;
          row = next;
          return { data: row };
        }
      };
    }
  };
  const mocks = {
    "@supabase/supabase-js": { createClient: () => db },
    "./_gridwild-player-session": {
      authorizePlayerRequest: async () => {},
      httpError: (statusCode, msg) => Object.assign(Error(msg), { statusCode })
    },
    "node:util": require("node:util"),
    "../../js/gw-survey-rules": require("../js/gw-survey-rules")
  };
  const api = {};
  vm.runInThisContext(
    "(function(exports, require, process){" +
      fs.readFileSync("netlify/functions/save-survey.js", "utf8") +
      "\n})"
  )(api, (name) => mocks[name], { env: {} });
  return {
    async save(survey, base, owner = "one") {
      const result = await api.handler({
        body: JSON.stringify({ player_id: owner, survey, expected_updated_at: base })
      });
      return result.statusCode;
    },
    get row() {
      return row;
    },
    get writes() {
      return writes;
    },
    race() {
      race = true;
    }
  };
}

test("retry after a lost response returns success without writing twice, with owner checks first", async () => {
  const server = service();
  assert.equal(await server.save(original, null), 200);
  assert.equal(await server.save(original, null), 200);
  assert.equal(await server.save(original, null, "two"), 403);
  assert.equal(server.writes, 1);
  const version = server.row.updated_at;
  const edited = { ...original, name: "Changed" };
  assert.equal(await server.save(edited, null), 409);
  assert.equal(await server.save(edited, "old"), 409);
  assert.equal(await server.save(edited, version), 200);
  assert.notEqual(server.row.updated_at, version);
  assert.equal(await server.save(original, version), 409);
  assert.equal(await server.save(edited, version), 200);
  assert.equal(server.writes, 2);
});
test("a deleted survey or concurrent write cannot be silently replaced", async () => {
  const server = service();
  assert.equal(await server.save(original, "deleted"), 409);
  assert.equal(await server.save(original, undefined), 200);
  server.race();
  assert.equal(await server.save({ ...original, name: "Late" }, server.row.updated_at), 409);
  assert.equal(server.row.name, original.name);
  const other = service();
  other.race();
  assert.equal(await other.save(original, null), 409);
});
