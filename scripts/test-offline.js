const { test } = require("node:test");
const { Event, EventTarget, AbortController } = globalThis;
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  crypto = require("node:crypto");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");
class CustomEvent extends globalThis.Event {
  constructor(type, options = {}) {
    super(type);
    this.detail = options.detail;
  }
}
function worker(version = "new", broken = false, existing = new Map()) {
  const origin = "https://gridwild.test",
    handlers = {},
    files = new Map([
      ["/index.html", "<title>GridWild</title>"],
      ["/js/app.js", "app"],
      ["/css/app.css", "css"]
    ]);
  const manifest = {
    version,
    assets: [...files].map(([url, body]) => ({ url, sha256: sha(body) }))
  };
  const caches = {
    open: async (name) => {
      if (!existing.has(name)) existing.set(name, new Map());
      const rows = existing.get(name);
      return {
        put: async (key, res) => rows.set(new URL(key, origin).href, res.clone()),
        match: async (key) => rows.get(new URL(key, origin).href)?.clone(),
        keys: async () => [...rows.keys()].map((url) => ({ url }))
      };
    },
    keys: async () => [...existing.keys()],
    delete: async (name) => existing.delete(name)
  };
  let requests = 0;
  const context = {
    URL,
    Request: class extends globalThis.Request {
      constructor(url, options) {
        super(new URL(url, origin), options);
      }
    },
    caches,
    importScripts: () => {},
    fetch: async (request) => {
      requests++;
      const url = new URL(request.url || request, origin);
      return new globalThis.Response(
        broken ? "wrong release" : files.get(url.pathname) || "network-only"
      );
    },
    self: {
      GW_OFFLINE_MANIFEST: manifest,
      location: { origin },
      crypto: crypto.webcrypto,
      clients: { claim: async () => {} },
      addEventListener: (type, handler) => (handlers[type] = handler)
    }
  };
  vm.runInNewContext(read("gridwild-sw.js"), context);
  const install = () => {
    let job;
    handlers.install({ waitUntil: (value) => (job = value) });
    return job;
  };
  const activate = () => {
    let job;
    handlers.activate({ waitUntil: (value) => (job = value) });
    return job;
  };
  const fetch = (url, options = {}) => {
    let result;
    handlers.fetch({
      request: {
        url: new URL(url, origin).href,
        method: "GET",
        mode: "cors",
        headers: new globalThis.Headers(),
        ...options
      },
      respondWith: (value) => (result = value)
    });
    return result;
  };
  return {
    install,
    activate,
    fetch,
    existing,
    get requests() {
      return requests;
    }
  };
}
test("offline installation saves a complete coherent interface and serves cold navigation", async () => {
  const app = worker();
  await app.install();
  await app.activate();
  assert.equal(
    await (await app.fetch("/?inat=connected", { mode: "navigate" })).text(),
    "<title>GridWild</title>"
  );
  assert.equal(await (await app.fetch("/js/app.js")).text(), "app");
  assert.equal(app.requests, 3);
});
test("private, third-party, range, mutation and connectivity requests bypass the offline cache", () => {
  const app = worker();
  for (const [url, options] of [
    ["/.netlify/functions/get-bootstrap", {}],
    ["/.netlify/functions/inat-token", {}],
    ["/connection-check.json?check=1", {}],
    ["https://storage.example/photo?token=secret", {}],
    ["/js/app.js", { method: "POST" }],
    ["/js/app.js", { headers: new globalThis.Headers({ Range: "bytes=0-20" }) }],
    ["/other-page", { mode: "navigate" }]
  ])
    assert.equal(app.fetch(url, options), undefined, url);
});
test("an interrupted or mixed-release installation preserves the previous working cache", async () => {
  const old = worker("old");
  await old.install();
  const next = worker("new", true, old.existing);
  await assert.rejects(next.install());
  assert(old.existing.has("gridwild-shell-old"));
  assert(!old.existing.has("gridwild-shell-new"));
});
test("activation removes only old interface caches and keeps unrelated storage", async () => {
  const app = worker();
  app.existing.set("draft-photo-cache", new Map());
  app.existing.set("gridwild-shell-old", new Map());
  await app.install();
  await app.activate();
  assert(app.existing.has("draft-photo-cache"));
  assert(!app.existing.has("gridwild-shell-old"));
});
function connectivity({ readyState } = {}) {
  const timers = new Map();
  let counter = 0,
    requests = 0,
    boots = 0,
    resumes = 0,
    pauses = 0,
    auth = 0,
    backups = 0;
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    readyState,
    getElementById: () => null
  });
  const context = Object.assign(new EventTarget(), {
    document,
    navigator: { onLine: true },
    CustomEvent,
    AbortController,
    console,
    Date,
    setTimeout: (callback, delay) => {
      timers.set(++counter, { callback, delay });
      return counter;
    },
    clearTimeout: (id) => timers.delete(id),
    GridWildAPI: { getPlayerId: () => "player-a", getSessionToken: () => "token-a" },
    GridWildOnline: { state: () => ({}) },
    startGridWildOnlineBootstrap: async () => {
      boots++;
      return { player: { id: "player-a" } };
    },
    resumeGridWildLocation: () => resumes++,
    pauseGridWildLocation: () => pauses++,
    GridWildINatAuth: { refresh: async () => auth++ },
    GridWildDraftBackup: { schedule: () => backups++ },
    fetch: async () => {
      requests++;
      return { ok: true, json: async () => ({ gridwild: true }) };
    }
  });
  context.window = context;
  vm.runInNewContext(read("js/gw-connectivity.js"), context);
  return {
    context,
    document,
    api: context.GridWildConnectivity,
    timers,
    counters: () => ({ requests, boots, resumes, pauses, auth, backups }),
    flush: async (delay) => {
      for (const [id, row] of [...timers])
        if (row.delay === delay) {
          timers.delete(id);
          await row.callback();
        }
    }
  };
}
test("cold startup waits for later account scripts before checking the connection once", async () => {
  const fixture = connectivity({ readyState: "loading" });
  const bootstrap = fixture.context.startGridWildOnlineBootstrap;
  delete fixture.context.startGridWildOnlineBootstrap;
  await fixture.flush(0);
  assert.equal(fixture.counters().requests, 0);
  assert.equal(fixture.api.getState().status, "checking");
  fixture.context.startGridWildOnlineBootstrap = bootstrap;
  fixture.document.readyState = "interactive";
  fixture.document.dispatchEvent(new Event("DOMContentLoaded"));
  await fixture.flush(0);
  await fixture.api.check();
  assert.equal(fixture.api.getState().status, "online");
  fixture.document.dispatchEvent(new Event("DOMContentLoaded"));
  await fixture.flush(0);
  assert.equal(fixture.counters().requests, 1);
  assert.equal(fixture.counters().boots, 1);
});

test("offline startup makes no network calls and keeps local functions accessible", async () => {
  const fixture = connectivity();
  fixture.context.navigator.onLine = false;
  await fixture.api.check();
  assert.equal(fixture.api.getState().status, "offline");
  assert.equal(fixture.counters().requests, 0);
});
test("Wi-Fi without a reachable GridWild response is interrupted, never connected", async () => {
  const fixture = connectivity();
  fixture.context.fetch = async () => ({
    ok: true,
    json: async () => ({ login: "captive portal" })
  });
  await fixture.api.check();
  assert.equal(fixture.api.getState().status, "limited");
  assert.equal(fixture.counters().boots, 0);
});
test("reconnection coalesces checks, refreshes identity, and wakes existing queues once", async () => {
  const fixture = connectivity();
  await Promise.all([fixture.api.check(), fixture.api.check(), fixture.api.check()]);
  assert.deepEqual(fixture.counters(), {
    requests: 1,
    boots: 1,
    resumes: 0,
    pauses: 0,
    auth: 1,
    backups: 1
  });
  assert.equal(fixture.api.getState().status, "online");
});
test("sleep stops GPS and wake events restart it once without reloading the editor", async () => {
  const fixture = connectivity();
  fixture.document.hidden = true;
  fixture.document.dispatchEvent(new Event("visibilitychange"));
  fixture.document.hidden = false;
  fixture.document.dispatchEvent(new Event("visibilitychange"));
  fixture.context.dispatchEvent(new Event("focus"));
  fixture.context.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await fixture.flush(250);
  assert.equal(fixture.counters().pauses, 1);
  assert.equal(fixture.counters().resumes, 1);
  assert.equal(fixture.counters().boots, 1);
});
test("expired login is distinct from offline and never signs out or clears drafts", async () => {
  const fixture = connectivity();
  fixture.context.startGridWildOnlineBootstrap = async () => null;
  fixture.context.GridWildOnline.state = () => ({ lastError: { status: 401 } });
  await fixture.api.check();
  assert.equal(fixture.api.getState().status, "signin");
  assert.equal(fixture.counters().backups, 0);
});
test("a late response after an account switch cannot wake another account’s queues", async () => {
  const fixture = connectivity();
  let finish;
  fixture.context.startGridWildOnlineBootstrap = () => new Promise((resolve) => (finish = resolve));
  const pending = fixture.api.check();
  while (!finish) await Promise.resolve();
  fixture.context.dispatchEvent(new CustomEvent("gwAccountChanged"));
  finish({ player: { id: "player-a" } });
  await pending;
  assert.equal(fixture.counters().backups, 0);
  assert.equal(fixture.counters().auth, 0);
});
function api() {
  const stored = new Map([["gwPlayerId", "player-a"]]);
  const context = Object.assign(new EventTarget(), {
    CustomEvent,
    AbortController,
    console,
    Date,
    JSON,
    localStorage: {
      getItem: (key) => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, String(value)),
      removeItem: (key) => stored.delete(key)
    },
    setTimeout,
    clearTimeout,
    navigator: { onLine: true },
    fetch: async () => ({ ok: true, json: async () => ({ player: { id: "player-a" } }) })
  });
  context.window = context;
  vm.runInNewContext(read("js/gw-api.js"), context);
  return { context, stored };
}
test("bootstrap coalesces forced calls and rejects an old account response before saving identity", async () => {
  const fixture = api();
  let finish,
    calls = 0;
  fixture.context.fetch = () => {
    calls++;
    return new Promise((resolve) => (finish = resolve));
  };
  const first = fixture.context.GridWildAPI.getBootstrap({ force: true }),
    second = fixture.context.GridWildAPI.getBootstrap({ force: true });
  fixture.stored.set("gwPlayerId", "player-b");
  finish({ ok: true, json: async () => ({ player: { id: "player-a" } }) });
  await assert.rejects(first, /account changed/);
  await assert.rejects(second, /account changed/);
  assert.equal(calls, 1);
  assert.equal(fixture.stored.get("gwPlayerId"), "player-b");
});
test("a stalled bootstrap body times out and releases the request for a later retry", async () => {
  const fixture = api();
  fixture.context.fetch = async (url, { signal }) => ({
    ok: true,
    clone: () => ({
      arrayBuffer: () =>
        new Promise((resolve, reject) =>
          signal.addEventListener(
            "abort",
            () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            { once: true }
          )
        )
    })
  });
  await assert.rejects(
    fixture.context.GridWildAPI.getBootstrap({ force: true, timeoutMs: 5 }),
    (error) => error.code === "GRIDWILD_API_TIMEOUT"
  );
  fixture.context.fetch = async () => ({
    ok: true,
    json: async () => ({ player: { id: "player-a" } })
  });
  assert.equal(
    (await fixture.context.GridWildAPI.getBootstrap({ force: true })).player.id,
    "player-a"
  );
});
test("GPS resume keeps one watch, rejects late callbacks, and clears stale capture fixes", () => {
  const callbacks = new Map(),
    cleared = [];
  let id = 0;
  const context = {
    navigator: {
      geolocation: {
        watchPosition: (callback) => {
          callbacks.set(++id, callback);
          return id;
        },
        clearWatch: (value) => cleared.push(value)
      }
    },
    Date,
    setUserLocation: () => {},
    setLockButtonVisual: () => {},
    updateHeadingFromGps: () => {},
    updateGpsHealthBadge: () => {},
    stopCompassTracking: () => {},
    syncCompassTracking: () => {},
    CustomEvent
  };
  context.window = Object.assign(new EventTarget(), {});
  vm.createContext(context);
  const source = read("js/location.js");
  vm.runInContext(
    "let lastFix=null, locationWatchId=null, locationWatchGeneration=0;" +
      source.slice(
        source.indexOf("function startWatchingLocation()"),
        source.indexOf("function normalizeHeading(")
      ),
    context
  );
  assert.equal(context.startWatchingLocation(), 1);
  assert.equal(context.startWatchingLocation(), 1);
  callbacks.get(1)({
    coords: { latitude: 38, longitude: -77, accuracy: 8 },
    timestamp: Date.now() - 120000
  });
  context.resumeGridWildLocation();
  assert.deepEqual(cleared, [1]);
  assert.equal(id, 2);
  assert.equal(vm.runInContext("lastFix", context), null);
  callbacks.get(1)({ coords: { latitude: 99, longitude: 99 }, timestamp: Date.now() });
  assert.equal(vm.runInContext("lastFix", context), null);
});
