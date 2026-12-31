const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const { setImmediate } = require("node:timers");
const root = path.resolve(__dirname, "..");
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const playerId = "a55381c0-594c-49ea-9558-dda6687686ad";
const callback = "https://www.gridwild.com/.netlify/functions/inat-oauth-callback";

function backend() {
  const rows = new Map();
  const calls = [];
  let revoked = false;
  let conflict = false;
  const supabase = {
    from() {
      let id;
      let deleting = false;
      return {
        select() {
          return this;
        },
        eq(_key, value) {
          id = value;
          return this;
        },
        maybeSingle: async () => ({ data: rows.get(id) || null, error: null }),
        upsert: async (row) => {
          rows.set(row.player_id, row);
          return { error: null };
        },
        delete() {
          deleting = true;
          return this;
        },
        then(resolve, reject) {
          if (deleting) rows.delete(id);
          return Promise.resolve({ error: null }).then(resolve, reject);
        }
      };
    }
  };
  const accountAuth = {
    async requireAccountSession(_db, options) {
      if (!options.playerId || options.sessionToken !== "gridwild-session") {
        const error = new Error("GridWild account session is invalid.");
        error.statusCode = 401;
        throw error;
      }
      return { player_id: options.playerId };
    }
  };
  const cache = new Map();
  function load(name) {
    if (cache.has(name)) return cache.get(name);
    const module = { exports: {} };
    const localRequire = (id) => {
      if (id === "@supabase/supabase-js") return { createClient: () => supabase };
      if (id === "./_gridwild-account-session") return accountAuth;
      if (id === "./_inat-authority")
        return {
          async requireLinkedINatUser() {
            if (conflict) {
              const error = new Error("Already linked to a different iNaturalist account.");
              error.statusCode = 409;
              throw error;
            }
          }
        };
      if (id === "./_inat-connection") return load("_inat-connection");
      if (id.startsWith("./")) return require(path.join(root, "netlify/functions", id));
      return require(id);
    };
    vm.runInNewContext(
      fs.readFileSync(path.join(root, "netlify/functions", `${name}.js`), "utf8"),
      {
        module,
        exports: module.exports,
        require: localRequire,
        Buffer,
        URL,
        URLSearchParams,
        AbortSignal: globalThis.AbortSignal,
        process: {
          env: {
            SUPABASE_URL: "https://example.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY: "test-only",
            INAT_CLIENT_ID: "client-id",
            INAT_CLIENT_SECRET: "test-only-client-secret",
            INAT_REDIRECT_URI: callback
          }
        },
        fetch: async (url, options) => {
          calls.push({ url, options });
          if (revoked) return response({ error: "revoked" }, 401);
          if (url.endsWith("/oauth/token"))
            return response({ access_token: "private-oauth-grant" });
          if (url.endsWith("/users/api_token")) return response({ api_token: "api-jwt" });
          if (url.endsWith("/users/me"))
            return response({ results: [{ id: 42, login: "naturalist" }] });
          throw new Error(`Unexpected URL ${url}`);
        }
      },
      { filename: name }
    );
    cache.set(name, module.exports);
    return module.exports;
  }
  const event = (extra = {}) => ({
    httpMethod: "POST",
    headers: { origin: "https://www.gridwild.com" },
    body: JSON.stringify({ player_id: playerId, session_token: "gridwild-session" }),
    ...extra
  });
  async function start(android = false) {
    const input = event();
    if (android) input.body = JSON.stringify({ ...JSON.parse(input.body), return_to: "android" });
    const result = await load("inat-oauth-start").handler(input);
    assert.equal(result.statusCode, 200);
    return {
      result,
      state: new URL(JSON.parse(result.body).authorize_url).searchParams.get("state"),
      cookie: result.headers["Set-Cookie"].split(";")[0]
    };
  }
  const finish = (started, extra = {}) =>
    load("inat-oauth-callback").handler(
      event({
        httpMethod: "GET",
        headers: { Cookie: started.cookie },
        queryStringParameters: { code: "authorization-code", state: started.state },
        ...extra
      })
    );
  return {
    rows,
    calls,
    load,
    event,
    start,
    finish,
    setRevoked: () => {
      revoked = true;
    },
    setConflict: () => {
      conflict = true;
    }
  };
}

test("OAuth requires a GridWild session and checks origin, method, and state before contacting iNat", async () => {
  const b = backend();
  assert.equal((await b.load("inat-oauth-start").handler(b.event({ body: "{}" }))).statusCode, 401);
  assert.equal(
    (await b.load("inat-token").handler(b.event({ httpMethod: "GET" }))).statusCode,
    405
  );
  assert.equal(
    (
      await b
        .load("inat-token")
        .handler(b.event({ headers: { origin: "https://another.example" } }))
    ).statusCode,
    403
  );
  const started = await b.start();
  assert.match(started.result.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Lax; Max-Age=600/);
  assert.ok(!started.result.headers["Set-Cookie"].includes("gridwild-session"));
  assert.ok(!started.result.body.includes("gridwild-session"));
  const mismatch = await b.finish(started, {
    queryStringParameters: { code: "code", state: "wrong-state" }
  });
  assert.match(mismatch.headers.Location, /inat=error/);
  assert.equal(b.calls.length, 0);
  const helper = b.load("_inat-connection");
  const expired = helper.seal({ state: started.state, expiresAt: Date.now() - 1 }, "oauth-state");
  await b.finish({ ...started, cookie: `gw_inat_connect=${expired}` });
  assert.equal(b.calls.length, 0);
  await b.finish({ ...started, cookie: "" });
  assert.equal(b.calls.length, 0);
});

test("Android OAuth crosses browsers only through a sealed return and the initiating app session", async () => {
  const b = backend();
  const started = await b.start(true);
  const browser = await b.finish(started, { headers: {} });
  assert.equal(browser.statusCode, 302);
  const url = new URL(browser.headers.Location);
  assert.equal(url.origin + url.pathname, "https://www.gridwild.com/open/");
  assert.equal(url.search, "");
  const receipt = new URLSearchParams(url.hash.slice(1)).get("return");
  assert.ok(receipt);
  for (const value of ["authorization-code", started.state, "gridwild-session", playerId])
    assert.ok(!browser.headers.Location.includes(value));
  assert.equal(b.calls.length, 0);
  const finish = (token, cookie = started.cookie, extra = {}, origin = "https://www.gridwild.com") => {
    const input = b.event({ headers: { origin, Cookie: cookie } });
    input.body = JSON.stringify({ ...JSON.parse(input.body), receipt: token, ...extra });
    return b.load("inat-oauth-callback").handler(input);
  };
  assert.equal((await finish(receipt, "")).statusCode, 401);
  assert.equal((await finish(receipt, (await b.start(true)).cookie)).statusCode, 400);
  assert.equal((await finish(receipt, (await b.start()).cookie)).statusCode, 403);
  assert.equal((await finish(receipt, started.cookie, { player_id: "different" })).statusCode, 403);
  assert.equal((await finish(receipt, started.cookie, { session_token: "changed" })).statusCode, 403);
  assert.equal((await finish(receipt, started.cookie, {}, "https://other.invalid")).statusCode, 403);
  const expired = b.load("_inat-connection").seal(
    { state: started.state, code: "expired", expiresAt: Date.now() - 1 }, "android-return"
  );
  assert.equal((await finish(expired)).statusCode, 400);
  const declined = await b.finish(started, {
    headers: {}, queryStringParameters: { error: "access_denied", state: started.state }
  });
  const denial = new URL(declined.headers.Location).hash.split("=")[1];
  assert.match((await finish(denial)).body, /declined/);
  assert.equal(b.calls.length, 0);
  const done = await finish(receipt);
  assert.equal(done.statusCode, 200);
  assert.deepEqual(JSON.parse(done.body), { connected: true });
  assert.match(done.headers["Set-Cookie"], /Max-Age=0/);
  assert.ok(b.rows.has(playerId));
});

test("authorization is encrypted, bound to the player, restored, and disconnected server-side", async () => {
  const b = backend();
  const done = await b.finish(await b.start());
  assert.equal(done.headers.Location, "/?inat=connected");
  assert.ok(!JSON.stringify(done).includes("private-oauth-grant"));
  assert.match(done.multiValueHeaders["Set-Cookie"][0], /Max-Age=0/);
  const encrypted = b.rows.get(playerId).oauth_token_encrypted;
  assert.ok(!encrypted.includes("private-oauth-grant"));
  const helper = b.load("_inat-connection");
  assert.equal(helper.unseal(encrypted, "oauth-token").accessToken, "private-oauth-grant");
  assert.throws(() => helper.unseal(encrypted, "oauth-state"));
  assert.throws(() => helper.unseal(encrypted.slice(0, -4) + "xxxx", "oauth-token"));
  const restored = await b.load("inat-token").handler(b.event());
  assert.equal(restored.headers["Cache-Control"], "no-store");
  assert.equal(JSON.parse(restored.body).user.login, "naturalist");
  const otherId = crypto.randomUUID();
  assert.equal(
    JSON.parse(
      (
        await b.load("inat-token").handler(
          b.event({
            body: JSON.stringify({ player_id: otherId, session_token: "gridwild-session" })
          })
        )
      ).body
    ).connected,
    false
  );
  b.rows.set(otherId, { ...b.rows.get(playerId), player_id: otherId });
  assert.equal(
    (
      await b.load("inat-token").handler(
        b.event({
          body: JSON.stringify({ player_id: otherId, session_token: "gridwild-session" })
        })
      )
    ).statusCode,
    401
  );
  assert.equal((await b.load("inat-disconnect").handler(b.event())).statusCode, 200);
  assert.equal(JSON.parse((await b.load("inat-token").handler(b.event())).body).connected, false);
});

test("denied, conflicting, and revoked authorizations never claim success", async () => {
  const b = backend();
  const started = await b.start();
  const denied = await b.finish(started, {
    queryStringParameters: { state: started.state, error: "access_denied" }
  });
  assert.match(denied.headers.Location, /inat=error/);
  assert.equal(b.calls.length, 0);
  b.setConflict();
  assert.match((await b.finish(started)).headers.Location, /inat=error/);
  assert.equal(b.rows.size, 0);
  const other = backend();
  await other.finish(await other.start());
  other.setRevoked();
  assert.equal((await other.load("inat-token").handler(other.event())).statusCode, 401);
});

function browser(script, fetch) {
  const storage = new Map();
  const listeners = new Map();
  const deadlines = new Map();
  let timerId = 0;
  const localStorage = {
    getItem: (key) => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key)
  };
  let session = "gridwild-session";
  const window = {
    crypto,
    location: { search: "", pathname: "/", hash: "", assign() {} },
    history: { replaceState() {} },
    GridWildAPI: { getSessionToken: () => session, getPlayerId: () => playerId },
    addEventListener(name, listener) {
      // The account panel and outbox both observe the same sign-out event.
      const previous = listeners.get(name);
      listeners.set(name, (event) => {
        previous?.(event);
        return listener(event);
      });
    },
    dispatchEvent() {},
    setTimeout: (fn, delay) => {
      if (delay >= 10000) {
        const id = ++timerId;
        deadlines.set(id, { fn, delay });
        return id;
      }
      fn();
      return 0;
    },
    clearTimeout: (id) => deadlines.delete(id)
  };
  const document = { readyState: "loading", addEventListener() {} };
  const context = {
    window,
    document,
    localStorage,
    fetch,
    URL,
    URLSearchParams,
    AbortController: globalThis.AbortController,
    console,
    CustomEvent: class {
      constructor(type) {
        this.type = type;
      }
    },
    Blob: globalThis.Blob,
    FormData: globalThis.FormData,
    Uint8Array,
    atob: globalThis.atob,
    alert() {},
    setTimeout: window.setTimeout
  };
  vm.createContext(context);
  const run = (name) =>
    vm.runInContext(fs.readFileSync(path.join(root, "js", name), "utf8"), context, {
      filename: name
    });
  if (script) run(script);
  return {
    window,
    storage,
    listeners,
    run,
    context,
    deadlines,
    expire(delay) {
      const entry = [...deadlines].find(([, timer]) => timer.delay === delay);
      assert(entry, `No ${delay}ms deadline is active`);
      entry[1].fn();
    },
    setSession: (value) => {
      session = value;
    }
  };
}

const authResponse = () =>
  response({
    connected: true,
    api_token: "memory-only-api-token",
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    user: { id: 42, login: "naturalist" }
  });

function explorerPanel(fetch) {
  const b = browser("gw-inat-auth.js", fetch);
  const stats = () => {
    const card = {};
    return {
      card,
      closest: () => card,
      innerHTML: "",
      // Clearing textContent removes the rendered stats in a real element.
      set textContent(value) { this.innerHTML = value; },
      querySelector(selector) {
        return selector === ".gw-list" && this.innerHTML.includes('class="gw-list"');
      }
    };
  };
  const panels = {
    gwUserProgressBody: stats(),
    gwUserExtraStats: stats(),
    gwRecentINatActions: { style: {} },
    gwRecentINatList: {}
  };
  b.context.document.getElementById = (id) => panels[id] || null;
  b.window.dispatchEvent = (event) => b.listeners.get(event.type)?.(event);
  b.window.GridWildAccount = {
    isSignedIn: () => !!b.window.GridWildAPI.getSessionToken(),
    getAccount: () => ({ username: "fieldmouse" })
  };
  b.storage.set("gw_inat_username", "previous_explorer");
  b.run("gw-inat-recent.js");
  b.run("mobilepanels.js");
  return { ...b, panels };
}

test("Me groups both accounts and offers iNaturalist linking only during a GridWild session", async () => {
  const b = browser("gw-account.js", async () => authResponse());
  b.run("gw-inat-auth.js");
  const card = b.window.GridWildAccount.renderAccountCardHtml;
  const guest = card();
  assert.match(guest, />Accounts</);
  assert.match(guest, /Log in to GridWild to link iNaturalist/);
  assert.match(guest, /gwCreateGridWildAccountBtn/);
  assert.match(guest, /gwLoginGridWildAccountBtn/);
  assert.doesNotMatch(guest, /gw-connect-inat-btn/);

  b.storage.set("gwAccount", JSON.stringify({ username: "fieldmouse" }));
  b.storage.set("gwAccountSession", JSON.stringify({ token: "gridwild-session" }));
  assert.match(card(), /gw-connect-inat-btn/);
  await b.window.GridWildINatAuth.refresh();
  const linked = card();
  assert.match(linked, /@fieldmouse/);
  assert.match(linked, /@naturalist/);
  assert.match(linked, /Manage iNaturalist account/);

  b.storage.delete("gwAccountSession");
  assert.match(card(), /gwLoginGridWildAccountBtn/);
  assert.doesNotMatch(card(), /@naturalist|gw-connect-inat-btn/);
});

test("guest and unlinked Me sheets hide iNaturalist stats without looking up a remembered naturalist", async () => {
  const calls = [];
  const b = explorerPanel(async (url) => {
    calls.push(String(url));
    return response({ connected: false });
  });
  b.setSession("");
  b.window.refreshGridWildMePanel();
  assert.deepEqual(calls, []);
  assert.equal(b.panels.gwUserProgressBody.card.hidden, true);
  assert.equal(b.panels.gwRecentINatActions.style.display, "none");
  b.setSession("new-session");
  await b.window.GridWildINatAuth.refresh();
  assert.equal(b.panels.gwUserExtraStats.card.hidden, true);
  const recent = b.window.GridWildRecentINat;
  await assert.rejects(recent.refreshRecentObservations(), /connect|link/i);
  await assert.rejects(recent.getMoreObservations(), /connect|link/i);
  assert.deepEqual(calls, ["/.netlify/functions/inat-token"]);
});

test("a verified profile populates Field Progress and Collection and a late reply cannot undo sign-out", async () => {
  let deliver;
  const b = explorerPanel(async (url) => {
    if (String(url).endsWith("/inat-token")) return authResponse();
    if (String(url).includes("/users/")) {
      return new Promise((resolve) => {
        deliver = () => resolve(response({ results: [{ id: 42, login: "naturalist" }] }));
      });
    }
    return response({ results: [] });
  });
  b.window.refreshGridWildMePanel();
  await b.window.GridWildINatAuth.refresh();
  deliver();
  await new Promise(setImmediate);
  assert.equal(b.panels.gwUserProgressBody.card.hidden, false);
  assert.match(b.panels.gwUserProgressBody.innerHTML, /Coverage score/);
  assert.match(b.panels.gwUserExtraStats.innerHTML, /@naturalist/);
  assert.equal(b.panels.gwRecentINatActions.style.display, "grid");
  assert.equal(b.window.__gwUser.profile.login, "naturalist");
  const progress = b.panels.gwUserProgressBody.innerHTML;
  const collection = b.panels.gwUserExtraStats.innerHTML;
  deliver = null;
  b.listeners.get("gwBootstrapDetailsReady")();
  assert.equal(typeof deliver, "function");
  assert.equal(b.panels.gwUserProgressBody.innerHTML, progress);
  assert.equal(b.panels.gwUserExtraStats.innerHTML, collection);
  deliver();
  await new Promise(setImmediate);
  b.window.refreshGridWildMePanel();
  b.setSession("");
  b.listeners.get("gwAccountChanged")();
  deliver();
  await new Promise(setImmediate);
  assert.equal(b.panels.gwUserProgressBody.card.hidden, true);
  assert.equal(b.panels.gwUserExtraStats.card.hidden, true);
  assert.doesNotMatch(b.panels.gwUserExtraStats.innerHTML, /@naturalist/);
  assert.equal(b.window.__gwUser.profile, null);
  assert.equal(b.window.__gwUser.username, "");
});

test("recent observations stay available offline only for the verified player's saved session", async () => {
  const b = browser(null, async () => authResponse());
  b.window.dispatchEvent = (event) => b.listeners.get(event.type)?.(event);
  b.storage.set("gw_recent_inat_obs_v2", JSON.stringify({ username: "naturalist" }));
  b.window.GridWildObservationStore = {
    getAll: async () => [{ id: "7", t: "animal", acc: 1, d: "2026-01-01", lat: 1, lng: 2 }]
  };
  async function openApp() {
    b.run("gw-inat-recent.js");
    b.run("gw-inat-auth.js");
    await b.window.GridWildRecentINat.ready();
  }
  const count = () => b.window.GridWildRecentINat.getRecentObservations().length;
  await openApp();
  assert.equal(count(), 0);
  await b.window.GridWildINatAuth.refresh();
  assert.equal(count(), 1);

  b.window.navigator = { onLine: false };
  await openApp();
  assert.equal(count(), 1);
  b.setSession("");
  assert.equal(count(), 0);
  b.window.GridWildAPI.getPlayerId = () => "another-player";
  b.setSession("another-session");
  assert.equal(count(), 0);
});

test("client restores login without storing JWTs and clears it on sign-out", async () => {
  const b = browser("gw-inat-auth.js", async () => authResponse());
  const auth = b.window.GridWildINatAuth;
  await auth.refresh();
  assert.equal(auth.isConnected(), true);
  assert.equal(auth.getUsername(), "naturalist");
  assert.ok(![...b.storage.values()].some((value) => value.includes("memory-only-api-token")));
  b.setSession("");
  b.listeners.get("gwAccountChanged")();
  assert.equal(auth.isConnected(), false);
  assert.equal(auth.getToken(), "");
});

test("an old login response cannot restore another account after switching accounts", async () => {
  let deliver;
  let count = 0;
  const b = browser("gw-inat-auth.js", () =>
    ++count === 1
      ? new Promise((resolve) => {
          deliver = resolve;
        })
      : Promise.resolve(response({ connected: false }))
  );
  const original = b.window.GridWildINatAuth.refresh();
  b.setSession("another-session");
  b.listeners.get("gwAccountChanged")();
  await b.window.GridWildINatAuth.refresh();
  deliver(authResponse());
  await original;
  assert.equal(b.window.GridWildINatAuth.isConnected(), false);
});

test("expired API authorization is renewed once before retrying a provider request", async () => {
  let tokenRequests = 0;
  let providerRequests = 0;
  const b = browser("gw-inat-auth.js", async (url) => {
    if (url.includes("inat-token")) {
      tokenRequests++;
      return authResponse();
    }
    return ++providerRequests === 1 ? response({}, 401) : response({ id: 1 });
  });
  const result = await b.window.GridWildINatAuth.apiFetch(
    "https://api.inaturalist.org/v1/observations"
  );
  assert.equal(result.status, 200);
  assert.equal(tokenRequests, 2);
  assert.equal(providerRequests, 2);
});

test("a stalled connection response body times out and the next connection check can succeed", async () => {
  let requests = 0;
  const b = browser("gw-inat-auth.js", async () =>
    ++requests === 1 ? { ok: true, json: () => new Promise(() => {}) } : authResponse()
  );
  const pending = b.window.GridWildINatAuth.refresh();
  const rejected = assert.rejects(pending, { code: "GRIDWILD_INAT_TIMEOUT" });
  await new Promise(setImmediate);
  b.expire(15000);
  await rejected;
  assert.equal(b.deadlines.size, 0);
  await b.window.GridWildINatAuth.refresh();
  assert.equal(b.window.GridWildINatAuth.isConnected(), true);
});

test("provider requests time out through a stalled response body without disconnecting the account", async () => {
  let stalledSignal;
  let stall = true;
  const b = browser("gw-inat-auth.js", async (url, options) => {
    if (url.includes("inat-token")) return authResponse();
    stalledSignal = options.signal;
    return stall
      ? { ...response({}), clone: () => ({ arrayBuffer: () => new Promise(() => {}) }) }
      : response({ id: 1 });
  });
  await b.window.GridWildINatAuth.refresh();
  const pending = b.window.GridWildINatAuth.apiFetch(
    "https://api.inaturalist.org/v1/observations/1"
  );
  const rejected = assert.rejects(pending, { code: "GRIDWILD_INAT_TIMEOUT" });
  await new Promise(setImmediate);
  b.expire(30000);
  await rejected;
  assert(stalledSignal.aborted);
  assert(b.window.GridWildINatAuth.isConnected());
  assert.equal(b.deadlines.size, 0);
  stall = false;
  assert.equal(
    (await b.window.GridWildINatAuth.apiFetch("https://api.inaturalist.org/v1/observations/1"))
      .status,
    200
  );
});

test("cancelling during a connection check cannot issue a late provider write", async () => {
  let deliver;
  let writes = 0;
  const b = browser("gw-inat-auth.js", (url) => {
    if (url.includes("inat-token"))
      return new Promise((resolve) => {
        deliver = resolve;
      });
    writes++;
    return response({ id: 1 });
  });
  const controller = new globalThis.AbortController();
  const pending = b.window.GridWildINatAuth.apiFetch(
    "https://api.inaturalist.org/v1/observations",
    { method: "POST", signal: controller.signal }
  );
  const rejected = assert.rejects(pending, { name: "AbortError" });
  await new Promise(setImmediate);
  controller.abort();
  await rejected;
  deliver(authResponse());
  await new Promise(setImmediate);
  assert.equal(writes, 0);
  assert.equal(b.deadlines.size, 0);
});

function draft(id = "draft-1") {
  return {
    id,
    status: "draft",
    observedAt: "2026-12-01T15:00:00Z",
    location: { lat: 38.9, lng: -77, accuracyMeters: 8 },
    captiveCultivated: "unsure",
    photos: [1, 2].map((n) => ({
      id: `photo-${n}`,
      name: `${n}.jpg`,
      dataUrl: "data:image/jpeg;base64,YQ=="
    })),
    handoff: {}
  };
}

async function uploader(apiFetch, drafts = [draft()]) {
  const b = browser(null, async () => {
    throw new Error("Unexpected network request");
  });
  b.window.GridWildINatAuth = {
    getAPIToken: async () => "api-jwt",
    getUser: () => ({ id: 42 }),
    isConnected: () => true,
    apiFetch
  };
  b.storage.set("gw_draft_observations_v1", JSON.stringify(drafts));
  b.run("gw-draft-observations.js");
  return { ...b, api: b.window.GridWildDraftObservations };
}

test("a reviewed broad ID is sent as a taxon ID, while Unknown stays unidentified", async () => {
  const chosen = draft();
  chosen.suggestedId = { kingdom: "Plantae", iconicTaxon: "Plantae" };
  let payload;
  const app = await uploader(
    async (url, options) => {
      if (url.endsWith("/observations")) {
        payload = JSON.parse(options.body).observation;
        return response({ id: 901 });
      }
      return response({ id: 1 });
    },
    [chosen]
  );
  await app.api.uploadToINaturalist(chosen.id);
  assert.equal(payload.taxon_id, 47126);
  assert.equal(payload.species_guess, "Plantae");
  const unknown = draft("unknown");
  unknown.suggestedId = { kingdom: "Unknown" };
  const other = await uploader(
    async (url, options) => {
      if (url.endsWith("/observations")) {
        payload = JSON.parse(options.body).observation;
        return response({ id: 902 });
      }
      return response({ id: 2 });
    },
    [unknown]
  );
  await other.api.uploadToINaturalist(unknown.id);
  assert.equal("taxon_id" in payload, false);
});

test("partial photo failure resumes the same observation, skips completed photos, and serializes duplicate clicks", async () => {
  let creates = 0;
  let photos = 0;
  let fail = true;
  const b = await uploader(async (url) => {
    if (url.endsWith("/observations")) {
      creates++;
      return response([{ id: 123 }]);
    }
    photos++;
    if (photos === 2 && fail) return response({ error: "photo interrupted" }, 503);
    return response({ id: 500 + photos });
  });
  const first = b.api.uploadToINaturalist("draft-1");
  assert.equal(first, b.api.uploadToINaturalist("draft-1"));
  await assert.rejects(first, /photo interrupted/);
  assert.equal(b.api.getDraft("draft-1").handoff.inatObservationId, 123);
  assert.equal(b.api.getDraft("draft-1").handoff.uploadedPhotoIds["photo-1"], 501);
  fail = false;
  await b.api.uploadToINaturalist("draft-1");
  assert.equal(creates, 1);
  assert.equal(photos, 3);
  assert.equal(b.api.getDraft("draft-1").status, "uploaded");
  await b.api.uploadToINaturalist("draft-1");
  assert.equal(creates, 1);
  assert.equal(photos, 3);
});

test("a lost creation response reuses its saved UUID and omits an unknown wild-status vote", async () => {
  const payloads = [];
  let first = true;
  const b = await uploader(async (url, options) => {
    if (!url.endsWith("/observations")) return response({ id: 200 });
    payloads.push(JSON.parse(options.body).observation);
    if (first) {
      first = false;
      throw new TypeError("connection lost");
    }
    return response({ results: [{ id: 123 }] });
  });
  await assert.rejects(b.api.uploadToINaturalist("draft-1"), /connection lost/);
  await b.api.uploadToINaturalist("draft-1");
  assert.equal(payloads[0].uuid, payloads[1].uuid);
  assert.equal(payloads[0].captive_flag, undefined);
  assert.equal(payloads[0].observed_on_string, "2026-12-01T15:00:00Z");
});

test("uploads reject missing coordinates, another iNat owner, and preview-only media before posting", async () => {
  let writes = 0;
  const examples = [
    { ...draft("no-location"), location: { lat: null, lng: null } },
    { ...draft("wrong-owner"), handoff: { inatUserId: 99 } },
    { ...draft("preview"), photos: [{ ...draft().photos[0], serverPreview: true }] }
  ];
  const b = await uploader(async () => {
    writes++;
    return response({ id: 1 });
  }, examples);
  await assert.rejects(b.api.uploadToINaturalist("no-location"), /confirmed capture location/);
  await assert.rejects(b.api.uploadToINaturalist("wrong-owner"), /different iNaturalist account/);
  await assert.rejects(b.api.uploadToINaturalist("preview"), /only draft previews/);
  assert.equal(writes, 0);
});

test("capture never uses the map center when GPS is missing, stale, or invalid", () => {
  const b = browser("gw-draft-observations.js", async () => response({}));
  b.context.document.getElementById = () => ({ click() {} });
  b.context.map = {
    getCenter() {
      throw Error("The map center is not capture GPS");
    }
  };
  for (const fix of [
    null,
    { latitude: 39, longitude: -76, accuracy: 8, timestamp: Date.now() - 120000 },
    { latitude: null, longitude: -76, accuracy: 8, timestamp: Date.now() }
  ]) {
    b.context.lastFix = fix;
    b.window.GridWildDraftObservations.startCaptureForNewObservation();
    const capture = b.window.GridWildDraftObservations.getDraft(
      b.window.GridWildDraftObservations.getActiveDraftId()
    );
    assert.equal(capture.location.lat, null);
    assert.equal(capture.location.lng, null);
    assert.equal(capture.location.accuracyMeters, null);
    assert.equal(capture.location.source, "missing");
  }
  b.context.lastFix = { latitude: 0, longitude: 0, accuracy: 8, timestamp: Date.now() };
  b.window.GridWildDraftObservations.startCaptureForNewObservation();
  const fresh = b.window.GridWildDraftObservations.getDraft(
    b.window.GridWildDraftObservations.getActiveDraftId()
  );
  assert.equal(fresh.location.lat, 0);
  assert.equal(fresh.location.lng, 0);
  assert.equal(fresh.location.source, "gps");
});

test("unconfirmed legacy locations cannot upload and unknown GPS accuracy never becomes zero", async () => {
  const legacy = draft("legacy");
  legacy.location.accuracyMeters = null;
  const gps = draft("gps");
  gps.location = { ...gps.location, source: "gps", accuracyMeters: null };
  let payload,
    writes = 0;
  const b = await uploader(
    async (url, options) => {
      writes++;
      if (url.endsWith("/observations")) payload = JSON.parse(options.body).observation;
      return response({ id: writes });
    },
    [legacy, gps]
  );
  await assert.rejects(b.api.uploadToINaturalist("legacy"), /confirmed capture location/);
  assert.equal(writes, 0);
  await b.api.uploadToINaturalist("gps");
  assert.equal(payload.positional_accuracy, null);
});

test("explicit GPS lookup rejects denied or stale fixes, times out, and requests an uncached position", async () => {
  const b = browser("gw-draft-observations.js", async () => response({}));
  const api = b.window.GridWildDraftObservations;
  let options, deliver;
  b.window.navigator = {
    geolocation: {
      getCurrentPosition(success, failure, settings) {
        options = settings;
        success({ coords: { latitude: 39, longitude: -76, accuracy: 65 }, timestamp: Date.now() });
      }
    }
  };
  const location = await api.getCurrentGpsLocation();
  assert.equal(location.accuracyMeters, 65);
  assert.equal(location.source, "gps");
  assert.equal(options.maximumAge, 0);
  assert.equal(b.deadlines.size, 0);
  b.window.navigator.geolocation.getCurrentPosition = (success) =>
    success({ coords: { latitude: 39, longitude: -76 }, timestamp: Date.now() - 120000 });
  await assert.rejects(api.getCurrentGpsLocation(), /fresh, usable/);
  b.window.navigator.geolocation.getCurrentPosition = (_, failure) => failure({ code: 1 });
  await assert.rejects(api.getCurrentGpsLocation(), /permission is blocked/);
  b.window.navigator.geolocation.getCurrentPosition = (success) => {
    deliver = success;
  };
  const pending = api.getCurrentGpsLocation();
  const rejected = assert.rejects(pending, /GPS did not respond in time/);
  b.expire(15000);
  await rejected;
  deliver({ coords: { latitude: 1, longitude: 2 }, timestamp: Date.now() });
  assert.equal(b.deadlines.size, 0);
});

test("a saved observation receipt can resume remaining photos even when legacy capture GPS is unknown", async () => {
  const partial = draft("legacy-partial");
  partial.location = { lat: null, lng: null, accuracyMeters: null };
  partial.handoff = { inatObservationId: 123, uploadedPhotoIds: { "photo-1": 456 } };
  let writes = 0;
  const b = await uploader(
    async (url, options) => {
      writes++;
      assert(url.endsWith("/observation_photos"));
      assert.equal(options.body.get("observation_photo[observation_id]"), "123");
      return response({ id: 457 });
    },
    [partial]
  );
  await b.api.uploadToINaturalist("legacy-partial");
  assert.equal(writes, 1);
  assert.equal(b.api.getDraft("legacy-partial").status, "uploaded");
});

test("a timed-out photo response retains retry identities and skips confirmed photos on retry", async () => {
  const photos = new Map();
  let photoCalls = 0,
    creates = 0,
    stall = true;
  const b = browser("gw-inat-auth.js", async (url, options) => {
    if (url.includes("inat-token")) return authResponse();
    if (url.endsWith("/observations")) {
      creates++;
      return response({ id: 123 });
    }
    photoCalls++;
    const uuid = options.body.get("observation_photo[uuid]");
    if (!photos.has(uuid)) photos.set(uuid, 500 + photos.size);
    const result = response({ id: photos.get(uuid) });
    return photoCalls === 2 && stall
      ? { ...result, clone: () => ({ arrayBuffer: () => new Promise(() => {}) }) }
      : result;
  });
  b.storage.set("gw_draft_observations_v1", JSON.stringify([draft()]));
  b.run("gw-draft-observations.js");
  const api = b.window.GridWildDraftObservations;
  const pending = api.uploadToINaturalist("draft-1");
  const rejected = assert.rejects(pending, { code: "GRIDWILD_INAT_TIMEOUT" });
  for (let n = 0; photoCalls < 2; n++) {
    assert(n < 20);
    await new Promise(setImmediate);
  }
  b.expire(60000);
  await rejected;
  const partial = api.getDraft("draft-1");
  assert.equal(partial.handoff.status, "incomplete");
  assert.equal(partial.handoff.inatObservationId, 123);
  assert.equal(Object.keys(partial.handoff.uploadedPhotoIds).length, 1);
  const retryUuid = partial.handoff.photoUUIDs["photo-2"];
  stall = false;
  await api.uploadToINaturalist("draft-1");
  assert.equal(api.getDraft("draft-1").handoff.photoUUIDs["photo-2"], retryUuid);
  assert.equal(creates, 1);
  assert.equal(photos.size, 2);
  assert.equal(photoCalls, 3);
  assert.equal(api.getDraft("draft-1").status, "uploaded");
});

test("batch submission retains failures and continues with other selected observations", async () => {
  let creates = 0;
  const b = await uploader(
    async (url) => {
      if (url.endsWith("/observations"))
        return ++creates === 1
          ? response({ error: "invalid observation" }, 422)
          : response({ id: 123 });
      return response({ id: 200 });
    },
    [draft("one"), draft("two")]
  );
  const results = await b.api.uploadDraftsToINaturalist(["one", "two", "two"]);
  assert.equal(results.length, 2);
  assert.equal(results[0].ok, false);
  assert.equal(results[1].ok, true);
  assert.equal(b.api.getDraft("one").status, "draft");
  assert.equal(b.api.getDraft("two").status, "uploaded");
});

test("queued submissions cannot run under a newly signed-in GridWild account", async () => {
  let writes = 0;
  const b = await uploader(async () => {
    writes++;
    return response({ id: 1 });
  });
  const upload = b.api.uploadToINaturalist("draft-1");
  b.setSession("another-session");
  await assert.rejects(upload, /account changed/);
  assert.equal(writes, 0);
});
