const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  crypto = require("node:crypto");
const { Event, EventTarget, AbortController, DOMException, atob } = globalThis;
class CustomEvent extends Event {
  constructor(type, options = {}) {
    super(type);
    this.detail = options.detail;
  }
}
const clone = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const settle = async () => {
  for (let n = 0; n < 25; n++) await Promise.resolve();
};
function fixture(
  shared = {
    rows: new Map(),
    meta: new Map(),
    locks: new Set(),
    observations: new Map(),
    photos: new Map()
  },
  native = null
) {
  let now = Date.now(),
    player = "player-a",
    user = { id: 42, login: "field-tester" },
    failMeta = false,
    sender;
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  }
  const timers = new Map();
  let nextTimer = 0,
    writes = 0;
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    readyState: "complete",
    getElementById: () => null
  });
  const window = Object.assign(new EventTarget(), {
    document,
    navigator: {
      onLine: true,
      locks: {
        request: async (name, options, callback) => {
          if (shared.locks.has(name)) return callback(null);
          shared.locks.add(name);
          try {
            return await callback({ name });
          } finally {
            shared.locks.delete(name);
          }
        }
      }
    }
  });
  const owner = () => `player:${player}`,
    key = (id) => owner() + "/" + id;
  const storage = {
    owner,
    ready: async () => {},
    stableJson: JSON.stringify,
    getState: () => ({ mode: "indexeddb" }),
    list: () =>
      [...shared.rows.entries()]
        .filter(([id]) => id.startsWith(owner() + "/"))
        .map(([, value]) => clone(value)),
    get: (id) => clone(shared.rows.get(key(id))),
    put: async (draft) => {
      if (draft._storageOwner && draft._storageOwner !== owner()) throw Error("Account changed");
      const current = shared.rows.get(key(draft.id));
      if ((current?._storageRevision || 0) !== (draft._storageRevision || 0))
        throw Object.assign(Error("Stale draft"), { draftStorageConflict: true });
      const value = clone(draft);
      value._storageOwner = owner();
      value._storageRevision = (current?._storageRevision || 0) + 1;
      for (const photo of value.photos || [])
        photo.contentSha256 ||= crypto
          .createHash("sha256")
          .update(photo.dataUrl || "")
          .digest("hex");
      shared.rows.set(key(draft.id), value);
      return clone(value);
    },
    readMeta: async (name) => clone(shared.meta.get(key(name))) || null,
    changeMeta: async (name, update, expected) => {
      if (failMeta) throw new DOMException("Storage full", "QuotaExceededError");
      if (expected && storage.get(expected.id)?._storageRevision !== expected._storageRevision)
        throw Object.assign(Error("Stale draft"), { draftStorageConflict: true });
      const value = update(clone(shared.meta.get(key(name))) || null);
      shared.meta.set(key(name), clone(value));
      window.dispatchEvent(new CustomEvent("gwDraftMetaChanged", { detail: { name } }));
      return clone(value);
    }
  };
  window.GridWildDraftStorage = storage;
  window.GridWildAPI = { getPlayerId: () => player, getSessionToken: () => "session-" + player };
  sender = async (url, options) => {
    writes++;
    now += 2000;
    if (url.endsWith("/observations")) {
      const uuid = JSON.parse(options.body).observation.uuid;
      if (!shared.observations.has(uuid))
        shared.observations.set(uuid, 100 + shared.observations.size);
      return { ok: true, json: async () => ({ id: shared.observations.get(uuid) }) };
    }
    const uuid = options.body.get("observation_photo[uuid]");
    if (!shared.photos.has(uuid)) shared.photos.set(uuid, 200 + shared.photos.size);
    return { ok: true, json: async () => ({ id: shared.photos.get(uuid) }) };
  };
  window.GridWildINatAuth = {
    getUser: () => user,
    isConnected: () => !!user,
    getUsername: () => user?.login || "",
    getAPIToken: async () => "fixture-token",
    refresh: async () => (user ? { user } : null),
    apiFetch: (url, options) => {
      now += 2000;
      return sender(url, options);
    }
  };
  const context = {
    window,
    document,
    navigator: window.navigator,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    Date: Clock,
    CustomEvent,
    AbortController,
    TypeError,
    Blob: globalThis.Blob,
    FormData: globalThis.FormData,
    atob,
    console
  };
  window.setTimeout = (callback, delay) => {
    timers.set(++nextTimer, { callback, delay });
    return nextTimer;
  };
  window.clearTimeout = (id) => timers.delete(id);
  window.setInterval = window.setTimeout;
  window.clearInterval = window.clearTimeout;
  window.crypto = crypto.webcrypto;
  vm.createContext(context);
  vm.runInContext(read("js/gw-draft-observations.js"), context);
  if (native) {
    window.Capacitor = { isNativePlatform: () => true, Plugins: { GridWildUploads: native } };
    vm.runInContext(read("native/uploads.js"), context);
  }
  vm.runInContext(read("js/gw-observation-outbox.js"), context);
  const api = window.GridWildObservationOutbox;
  const add = async (id = "draft-1") =>
    window.GridWildDraftObservations.upsertDraft({
      id,
      status: "draft",
      editorSavedAt: new Clock().toISOString(),
      createdAt: new Clock().toISOString(),
      observedAt: new Clock().toISOString(),
      notes: "Reviewed field note",
      location: { lat: 38.9, lng: -77, accuracyMeters: 8, source: "gps" },
      photos: [1, 2].map((n) => ({
        id: "photo-" + n,
        name: n + ".jpg",
        dataUrl: "data:image/jpeg;base64,YQ=="
      })),
      handoff: {}
    });
  return {
    shared,
    window,
    document,
    enableWalks() {
      const prefs = new Map();
      context.localStorage = {
        getItem: (name) => prefs.get(name),
        setItem: (name, value) => prefs.set(name, value)
      };
      const offers = [],
        starts = [];
      window.GridWildPartyLive = {
        getActivePartyId: () => window.activeId,
        loadParty: async () => ({ party: null }),
        createDbPartyFromLegacyForm: (form) => starts.push(form)
      };
      window.ensureGridWildPartyLoaded = async () => ({});
      window.GridWildOnline = { isReady: () => true };
      window.GridWildQuests = {
        openQuestConfirmDialog: ({ signal }) =>
          new Promise((resolve) => offers.push({ signal, resolve }))
      };
      vm.runInContext(read("js/gw-walk-prompt.js"), context);
      return { offers, starts };
    },
    storage,
    api,
    add,
    writes: () => writes,
    advance: (ms) => (now += ms),
    setSender: (fn) => (sender = fn),
    defaultSender: (...args) => {
      const original = sender;
      return original(...args);
    },
    setUser: (value) => (user = value),
    setPlayer: (value) => {
      player = value;
      window.dispatchEvent(new CustomEvent("gwAccountChanged"));
    },
    failMeta: (value) => (failMeta = value)
  };
}
function androidFixture() {
  const native = {
    rows: new Map(), calls: [], addListener() {},
    async command(input) {
      const {action,owner,id} = input;
      this.calls.push(clone(input));
      if(action==="account") {this.owner=owner;return {wifi:true};}
      assert.equal(owner,this.owner);
      if(action==="list") return {wifi:true,rows:clone([...this.rows.values()])};
      if(action==="begin") this.rows.set(id,{id,...clone(input.job),status:"preparing"});
      const row=this.rows.get(id);
      if(action==="commit" || action==="retry") {
        assert.equal(input.session,"session-"+owner);
        row.status="queued";
      }
      if(action==="pause") row.status="paused";
      if(action==="forget") this.rows.delete(id);
      return clone(row);
    }
  };
  return native;
}
test("Android stages a reviewed offline draft, reconciles after restart and never starts a web uploader",async()=>{
  const native=androidFixture(), app=fixture(undefined,native);
  const draft=await app.add();
  app.window.navigator.onLine=false;
  const who=await app.api.submissionIdentity();
  assert.equal(native.rows.size,0);
  await app.api.enqueue(draft.id,who);
  const before=app.api.getJob(draft.id);
  assert.equal(before.nativeReady,true);
  assert.equal(app.writes(),0);
  const row=native.rows.get(before.id);
  assert.equal(row.payload.observation.uuid,app.storage.get(draft.id).handoff.observationUUID);
  assert.equal(row.payload.observation.latitude,38.9);
  assert.equal(row.payload.observation.positional_accuracy,8);
  assert.deepEqual(native.calls.filter(c=>c.action==="chunk").map(c=>c.bytes),["YQ==","YQ=="]);
  assert.equal(JSON.stringify(before).includes("session-player"),false);
  app.document.hidden=true;
  Object.assign(row,{observationId:43,uploaded:{"photo-1":56},status:"uploading"});
  const next=fixture(app.shared,native);
  let events=0;
  next.window.addEventListener("gwINatObservationUploaded",()=>events++);
  await next.api.process();
  assert.equal(next.storage.get(draft.id).handoff.uploadedPhotoIds["photo-1"],56);
  assert.equal(events,0);
  Object.assign(row,{status:"completed",completedAt:Date.now()});
  row.uploaded["photo-2"]=57;
  await Promise.all([next.api.process(),next.api.process()]);
  assert.equal(next.api.status(draft.id).status,"completed");
  assert.equal(next.storage.get(draft.id).status,"uploaded");
  assert.equal(events,1);
  assert.equal(next.writes(),0);
  assert.equal(native.rows.size,0);
  assert.equal(native.calls.filter(c=>c.action==="commit").length,1);
});
test("Android pause, uncertain receipt, explicit retry, removal and draft retention",async()=>{
  const native=androidFixture(), app=fixture(undefined,native);
  const {id}=await app.add();
  await app.api.enqueue(id,await app.api.submissionIdentity());
  const row=native.rows.get(app.api.getJob(id).id);
  await app.api.pause(id);
  assert.equal(row.status,"paused");
  row.uncertain=true;
  app.window.GridWildQuests={openQuestConfirmDialog:async()=>false};
  await app.api.retry(id);
  assert.equal(row.status,"paused");
  app.window.GridWildQuests.openQuestConfirmDialog=async()=>true;
  await app.api.retry(id);
  assert.equal(row.status,"queued");
  assert.equal(native.calls.find(c=>c.action==="retry").approved,true);
  await app.api.remove(id);
  assert.equal(native.rows.size,0);
  assert.equal(app.api.status(id),null);
  assert.equal(app.storage.get(id).photos.length,2);
});
test("a first batch submission offline offers a walk on reconnect, once per player if disabled", async () => {
  const app = fixture();
  const { offers, starts } = app.enableWalks();
  const draft = await app.add();
  await app.window.GridWildDraftObservations.upsertDraft({ ...draft, editorSavedAt: null });
  await app.api.submissionIdentity();
  app.window.navigator.onLine = false;
  await app.api.enqueue(draft.id, { id: 42 });
  assert.equal(offers.length, 0);
  app.window.navigator.onLine = true;
  app.window.dispatchEvent(new CustomEvent("gwConnectionRestored"));
  await settle();
  assert.equal(offers.length, 1);
  offers[0].resolve({ confirmed: false, checked: true });
  await settle();
  app.advance(86400000);
  const save = async () => {
    await app.add("new");
    app.window.dispatchEvent(
      new CustomEvent("gwPhotoObservationSaved", { detail: { draftId: "new" } })
    );
    await settle();
  };
  await save();
  assert.equal(offers.length, 1);
  app.setPlayer("player-b");
  await save();
  assert.equal(offers.length, 2);
  app.setPlayer("player-a");
  assert.equal(offers[1].signal.aborted, true);
  offers[1].resolve({ confirmed: true });
  await settle();
  assert.equal(starts.length, 0);
});

test("a private recap prevents duplicate walk prompts without opting out of future walks", async () => {
  const app = fixture();
  const { offers, starts } = app.enableWalks();
  const { id } = await app.add();
  const save = () => app.window.dispatchEvent(new CustomEvent("gwPhotoObservationSaved", {detail:{draftId:id}}));
  let current = { start: 1 };
  app.window.GridWildWalkGoals = { current: () => current };
  save();
  await settle();
  assert.equal(offers.length, 0);
  current = {start: 1, end: 2};
  save();
  await settle();
  assert.equal(offers.length, 1);
  current = {start: 3};
  app.window.dispatchEvent(new CustomEvent("gwWalkFocusChanged"));
  assert.equal(offers[0].signal.aborted, true);
  offers[0].resolve({ confirmed: true });
  await settle();
  assert.equal(starts.length, 0);
});

test("starting or joining a party prevents and cancels pending walk offers", async () => {
  const app = fixture();
  const { offers, starts } = app.enableWalks();
  const { id } = await app.add();
  const saved = () =>
    app.window.dispatchEvent(
      new CustomEvent("gwPhotoObservationSaved", { detail: { draftId: id } })
    );
  app.window.activeId = "in-progress";
  saved();
  await settle();
  assert.equal(offers.length, 0);
  app.window.activeId = null;
  saved();
  saved();
  await settle();
  assert.equal(offers.length, 1);
  app.window.activeId = "pending_party_1";
  app.window.dispatchEvent(new CustomEvent("gwActivePartyChanged"));
  assert.equal(offers[0].signal.aborted, true);
  offers[0].resolve({ confirmed: true });
  await settle();
  assert.equal(starts.length, 0);
});

test("saving a draft never creates submission intent or sends a provider write", async () => {
  const app = fixture();
  await app.add();
  await settle();
  await app.api.process();
  assert.equal(app.api.getJobs().length, 0);
  assert.equal(app.writes(), 0);
});
test("offline enqueue durably saves consent and retry IDs without credentials or image data", async () => {
  const app = fixture();
  await app.add();
  await app.api.submissionIdentity();
  app.window.navigator.onLine = false;
  await app.api.enqueue("draft-1", { id: 42 });
  await app.api.process();
  assert.equal(app.writes(), 0);
  assert.equal(app.api.status("draft-1").label, "Waiting for connection");
  const saved = JSON.stringify([...app.shared.meta.values()]);
  assert(!/session-player|fixture-token|data:image/.test(saved));
  assert(app.storage.get("draft-1").handoff.observationUUID);
});
test("a fresh app instance resumes a queued submission and records every receipt", async () => {
  const first = fixture();
  await first.add();
  await first.api.enqueue("draft-1", { id: 42 });
  const next = fixture(first.shared);
  await settle();
  await next.api.process();
  assert.equal(next.api.getJob("draft-1").status, "completed");
  assert.equal(next.storage.get("draft-1").status, "uploaded");
  assert.equal(next.shared.observations.size, 1);
  assert.equal(next.shared.photos.size, 2);
});
test("a failed durable queue save cannot authorize any upload", async () => {
  const app = fixture();
  await app.add();
  await app.api.submissionIdentity();
  app.failMeta(true);
  await assert.rejects(app.api.enqueue("draft-1", { id: 42 }), /Storage full/);
  assert.equal(app.writes(), 0);
  app.failMeta(false);
  await app.api.load();
  assert.equal(app.api.getJobs().length, 0);
});
test("lost creation responses retry the same UUID without a second observation", async () => {
  const app = fixture();
  await app.add();
  await app.api.enqueue("draft-1", { id: 42 });
  let lost = true;
  const posts = [];
  app.setSender(async (url, options) => {
    if (url.endsWith("/observations")) {
      const uuid = JSON.parse(options.body).observation.uuid;
      posts.push(uuid);
      app.shared.observations.set(uuid, 501);
      if (lost) {
        lost = false;
        throw new TypeError("Connection lost after creation");
      }
      return { ok: true, json: async () => ({ id: 501 }) };
    }
    return { ok: true, json: async () => ({ id: 502 }) };
  });
  await app.api.process();
  assert.equal(app.api.getJob("draft-1").status, "queued");
  app.advance(31000);
  await app.api.process();
  assert.equal(posts.length, 2);
  assert.equal(posts[0], posts[1]);
  assert.equal(app.shared.observations.size, 1);
  assert.equal(app.api.getJob("draft-1").status, "completed");
});
test("partial photo failure resumes only the missing photo across a new app instance", async () => {
  const first = fixture();
  await first.add();
  await first.api.enqueue("draft-1", { id: 42 });
  let calls = 0;
  first.setSender(async (url) => {
    calls++;
    return url.endsWith("/observations")
      ? { ok: true, json: async () => ({ id: 601 }) }
      : calls === 3
        ? { ok: false, status: 503, json: async () => ({ error: "Interrupted photo" }) }
        : { ok: true, json: async () => ({ id: 602 }) };
  });
  await first.api.process();
  assert.equal(first.storage.get("draft-1").handoff.inatObservationId, 601);
  const next = fixture(first.shared);
  next.advance(120000);
  await next.api.process();
  assert.equal(next.writes(), 1);
  assert.equal(next.api.getJob("draft-1").status, "completed");
});
test("two tabs share a worker lock and cannot simultaneously submit the same job", async () => {
  const first = fixture();
  await first.add();
  await first.api.enqueue("draft-1", { id: 42 });
  let finish;
  first.setSender(() => new Promise((resolve) => (finish = resolve)));
  const running = first.api.process();
  while (!finish) await settle();
  const next = fixture(first.shared);
  await next.api.process();
  assert.equal(next.writes(), 0);
  await first.api.pause("draft-1");
  finish({ ok: true, json: async () => ({ id: 701 }) });
  await running;
  assert.equal(first.api.getJob("draft-1").status, "paused");
});
test("rate limiting pauses the whole outbox and honors Retry-After", async () => {
  const app = fixture();
  await app.add();
  await app.add("draft-2");
  await app.api.enqueue("draft-1", { id: 42 });
  await app.api.enqueue("draft-2", { id: 42 });
  let calls = 0;
  app.setSender(async () => {
    calls++;
    return {
      ok: false,
      status: 429,
      headers: { get: () => "120" },
      json: async () => ({ error: "Rate limited" })
    };
  });
  await app.api.process();
  assert.equal(calls, 1);
  app.advance(61000);
  await app.api.process();
  assert.equal(calls, 1);
  app.advance(61000);
  await app.api.process();
  assert.equal(calls, 2);
});
test("another iNaturalist account cannot receive a previously approved submission", async () => {
  const app = fixture();
  await app.add();
  await app.api.enqueue("draft-1", { id: 42 });
  app.setUser({ id: 99, login: "someone-else" });
  await app.api.process();
  assert.equal(app.writes(), 0);
  assert.equal(app.api.getJob("draft-1").status, "needs_attention");
  assert.match(app.api.getJob("draft-1").error, /@field-tester/);
});
test("another GridWild account cannot see or process the first account’s outbox", async () => {
  const app = fixture();
  await app.add();
  await app.api.enqueue("draft-1", { id: 42 });
  app.setPlayer("player-b");
  await settle();
  await app.api.process();
  assert.equal(app.api.getJobs().length, 0);
  assert.equal(app.writes(), 0);
});
test("changed content is held for review without any provider write", async () => {
  const app = fixture();
  await app.add();
  await app.api.enqueue("draft-1", { id: 42 });
  const changed = app.storage.get("draft-1");
  changed.notes = "Unreviewed remote edit";
  await app.storage.put(changed);
  await app.api.process();
  assert.equal(app.writes(), 0);
  assert.equal(app.api.getJob("draft-1").status, "needs_attention");
  await app.api.remove("draft-1");
  assert.equal(app.api.isPending("draft-1"), false);
  assert(app.storage.get("draft-1"));
});
test("permanent validation errors need attention while later jobs can still finish", async () => {
  const app = fixture();
  await app.add();
  await app.add("draft-2");
  await app.api.enqueue("draft-1", { id: 42 });
  await app.api.enqueue("draft-2", { id: 42 });
  let calls = 0;
  app.setSender(async () => {
    calls++;
    return calls === 1
      ? { ok: false, status: 422, json: async () => ({ error: "Invalid observation" }) }
      : { ok: true, json: async () => ({ id: 801 }) };
  });
  await app.api.process();
  assert.equal(app.api.getJob("draft-1").status, "needs_attention");
  assert.equal(app.api.getJob("draft-2").status, "completed");
});
test("a completed draft with an interrupted job acknowledgement is reconciled without reposting", async () => {
  const app = fixture();
  await app.add();
  await app.api.enqueue("draft-1", { id: 42 });
  const saved = app.storage.get("draft-1");
  saved.status = "uploaded";
  saved.handoff.inatObservationId = 901;
  await app.storage.put(saved);
  await app.api.process();
  assert.equal(app.writes(), 0);
  assert.equal(app.api.getJob("draft-1").status, "completed");
});
test("preview-only legacy mirrors cannot authorize a submission or embed images in jobs", async () => {
  const app = fixture();
  await app.add();
  const draft = app.storage.get("draft-1");
  draft.photos[0].serverPreview = true;
  delete draft.photos[0].contentSha256;
  await app.storage.put(draft);
  await assert.rejects(app.api.enqueue("draft-1", { id: 42 }), /Restore the full/);
  assert.equal(app.api.getJobs().length, 0);
  assert.equal(app.writes(), 0);
});
test("the IndexedDB lease prevents concurrent workers without Web Locks", async () => {
  const first = fixture();
  delete first.window.navigator.locks;
  await first.add();
  await first.api.enqueue("draft-1", { id: 42 });
  let finish;
  first.setSender(() => new Promise((resolve) => (finish = resolve)));
  const pending = first.api.process();
  while (!finish) await settle();
  const next = fixture(first.shared);
  delete next.window.navigator.locks;
  await next.api.process();
  assert.equal(next.writes(), 0);
  await first.api.pause("draft-1");
  finish({ ok: true, json: async () => ({ id: 951 }) });
  await pending;
  assert.equal(first.api.getJob("draft-1").status, "paused");
});
test("switching accounts during a provider response cannot upload later photos under the new account", async () => {
  const app = fixture();
  await app.add();
  await app.api.enqueue("draft-1", { id: 42 });
  let writes = 0;
  app.setSender(async () => {
    writes++;
    app.setPlayer("player-b");
    return { ok: true, json: async () => ({ id: 961 }) };
  });
  await app.api.process();
  assert.equal(writes, 1);
  assert.equal(app.api.getJobs().length, 0);
  assert.equal(app.storage.get("draft-1"), undefined);
});
module.exports = { fixture, settle };
test("a failed completion acknowledgement recovers from saved receipts without reposting", async () => {
  const app = fixture();
  await app.add();
  await app.api.enqueue("draft-1", { id: 42 });
  const original = app.storage.changeMeta;
  let fail = true;
  app.storage.changeMeta = (name, update, expected) =>
    original(
      name,
      (value) => {
        const next = update(value);
        if (fail && next.jobs.some((job) => job.status === "completed")) {
          fail = false;
          throw new DOMException("Queue acknowledgement full", "QuotaExceededError");
        }
        return next;
      },
      expected
    );
  await assert.rejects(app.api.process(), /acknowledgement full/);
  assert.equal(app.storage.get("draft-1").status, "uploaded");
  const writes = app.writes();
  await app.api.process();
  assert.equal(app.writes(), writes);
  assert.equal(app.api.getJob("draft-1").status, "completed");
});
