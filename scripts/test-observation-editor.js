const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const clone = (value) => JSON.parse(JSON.stringify(value));
const original = () => ({
  id: "draft-1",
  status: "draft",
  editorSavedAt: "2026-12-05T12:00:00Z",
  observedAt: "2026-12-05T12:01:37Z",
  location: { lat: 38.9, lng: -77, accuracyMeters: 8 },
  notes: "Saved note",
  suggestedId: { kingdom: "Unknown" },
  captiveCultivated: "unsure",
  primaryPhotoId: "photo-1",
  photos: [{ id: "photo-1", name: "leaf.jpg", dataUrl: "data:image/jpeg;base64,YQ==" }],
  handoff: { status: "not_sent", inatObservationId: null }
});
function harness(draft = original()) {
  const rows = new Map([["gw_draft_observations_v1", JSON.stringify([draft])]]),
    dialogs = [],
    messages = [],
    canvasCalls = [];
  let failStorage = false,
    decision = true,
    removed = false,
    uploaded = 0;
  const fields = {
    ".gw-obs-recovery": { style: {} },
    "#gwObsNotes": { value: draft.notes },
    "#gwObsKingdom": { value: draft.suggestedId?.kingdom || "Unknown" },
    "#gwObsCaptive": { value: draft.captiveCultivated || "unsure" }
  };
  const root = {
    querySelector: (selector) => fields[selector] || {},
    querySelectorAll: () => [],
    remove: () => {
      removed = true;
    }
  };
  const window = {
    addEventListener() {},
    newPhotos: [],
    locatedPhotos: [],
    dispatchEvent(event) {
      if (event.type === "gwPhotoObservationSaved") window.newPhotos.push(event.detail.draftId);
      if (event.type === "gwPhotoLocationConfirmed") window.locatedPhotos.push(event.detail.draftId);
    },
    clearTimeout() {},
    setTimeout() {
      return 1;
    },
    GridWildINatAuth: { refresh: async () => ({ user: { id: 42, login: "naturalist" } }) },
    showGridWildToast: (message) => messages.push(message),
    GridWildQuests: {
      openQuestConfirmDialog: async (options) => {
        dialogs.push(options);
        return decision;
      }
    }
  };
  const ctx = {
    fillRect() {},
    save() {},
    restore() {},
    translate: (...v) => canvasCalls.push(["translate", ...v]),
    rotate: (...v) => canvasCalls.push(["rotate", ...v]),
    scale: (...v) => canvasCalls.push(["scale", ...v]),
    drawImage() {}
  };
  const context = {
    window,
    document: {
      activeElement: null,
      getElementById: () => null,
      createElement: () => ({
        getContext: () => ctx,
        toDataURL: () => "data:image/jpeg;base64,Y29weQ=="
      })
    },
    localStorage: {
      getItem: (key) => rows.get(key) || null,
      setItem: (key, value) => {
        if (failStorage) throw new Error("Storage full");
        rows.set(key, value);
      }
    },
    CustomEvent: class {
      constructor(type, options) {
        this.type = type;
        this.detail = options?.detail;
      }
    },
    Image: class {
      width = 800;
      height = 600;
      set src(_value) {
        Promise.resolve().then(() => this.onload());
      }
    },
    console,
    alert: () => {
      throw Error("Native alert used");
    },
    confirm: () => {
      throw Error("Native confirm used");
    }
  };
  vm.createContext(context);
  vm.runInContext(read("js/gw-draft-observations.js"), context);
  vm.runInContext(read("js/gw-photo-gestures.js"), context);
  vm.runInContext(read("js/gw-location-repair.js"), context);
  vm.runInContext(
    read("js/gw-observation-editor.js").replace(
      "  window.GridWildObservationEditor = {",
      "  window.testEditor = { init:s=>{session=s;render=()=>{};}, persist, submit, useCurrentGps, repairLocation, readFields, flushRecovery, pauseRecovery, draftContent, gestureTransform:window.GridWildPhotoGestures.transform, neutral, isEdited };\n  window.GridWildObservationEditor = {"
    ),
    context
  );
  const api = window.GridWildDraftObservations;
  api.uploadToINaturalist = async (id) => {
    uploaded++;
    const saved = api.getDraft(id);
    saved.status = "uploaded";
    saved.handoff = { inatObservationId: 9001 };
    api.upsertDraft(saved);
  };
  const s = {
    root,
    baseline: clone(draft),
    working: clone(draft),
    transforms: new Map(),
    selectedPhotoId: draft.primaryPhotoId,
    busy: false,
    confirming: false
  };
  window.testEditor.init(s);
  api.setActiveDraftId(draft.id);
  return {
    window,
    api,
    ui: window.GridWildObservationEditor,
    core: window.testEditor,
    s,
    fields,
    rows,
    dialogs,
    messages,
    canvasCalls,
    decision: (value) => {
      decision = value;
    },
    storageFailure: (value) => {
      failStorage = value;
    },
    removed: () => removed,
    uploads: () => uploaded
  };
}

function recoveryHarness(draft) {
  const app = harness(draft),
    records = new Map();
  let writes = 0,
    fail = false,
    failClear = false,
    nextWrite;
  app.window.crypto = { randomUUID: () => "writer-" + Math.random() };
  app.window.GridWildEditorRecovery = {
    hash: async (text) => text,
    write: async (id, snapshot, baseHash, writer, expectedVersion, scope) => {
      if (nextWrite) {
        const work = nextWrite;
        nextWrite = null;
        await work();
      }
      if (fail) throw Error("Recovery storage full");
      if ((records.get(id)?.version || null) !== (expectedVersion || null))
        throw Error("Recovery changed in another tab");
      const version = "version-" + ++writes;
      records.set(id, { snapshot: clone(snapshot), baseHash, writer, version, scope });
      return version;
    },
    clear: async (id, writer) => {
      if (failClear) throw Error("Could not clear recovery");
      if (records.get(id)?.writer === writer) records.delete(id);
    }
  };
  app.s.recovery = {
    owner: "player:alice",
    writer: "writer-a",
    version: null,
    baseHash: app.core.draftContent(app.s.baseline)
  };
  return {
    ...app,
    records,
    writes: () => writes,
    fail: (value) => (fail = value),
    failClear: (value) => (failClear = value),
    defer: (fn) => (nextWrite = fn)
  };
}
test("a recovery checkpoint preserves working fields and transformations without saving the draft", async () => {
  const app = recoveryHarness(),
    originalRows = app.rows.get("gw_draft_observations_v1");
  app.fields["#gwObsNotes"].value = "Working note";
  app.s.transforms.set("photo-1", { ...app.core.neutral(), rotation: 30 });
  assert.equal(await app.core.flushRecovery(), true);
  assert.equal(app.records.get("draft-1").snapshot.working.notes, "Working note");
  assert.equal(app.records.get("draft-1").snapshot.transforms[0][1].rotation, 30);
  assert.equal(app.rows.get("gw_draft_observations_v1"), originalRows);
  await app.core.flushRecovery();
  assert.equal(app.writes(), 1);
});
test("edits arriving during an in-flight recovery write are captured by the following flush", async () => {
  const app = recoveryHarness();
  let finish;
  app.defer(() => new Promise((resolve) => (finish = resolve)));
  app.fields["#gwObsNotes"].value = "First working note";
  const first = app.core.flushRecovery();
  app.fields["#gwObsNotes"].value = "Newest working note";
  const second = app.core.flushRecovery();
  finish();
  await Promise.all([first, second]);
  assert.equal(app.records.get("draft-1").snapshot.working.notes, "Newest working note");
});
test("failed recovery leaves the previous checkpoint and working editor intact, then can retry", async () => {
  const app = recoveryHarness();
  app.fields["#gwObsNotes"].value = "Last checkpoint";
  await app.core.flushRecovery();
  app.fail(true);
  app.fields["#gwObsNotes"].value = "Still in editor";
  assert.equal(await app.core.flushRecovery(), false);
  assert.equal(app.records.get("draft-1").snapshot.working.notes, "Last checkpoint");
  assert.match(app.s.recovery.message, /attention/);
  app.fail(false);
  assert.equal(await app.core.flushRecovery(), true);
  assert.equal(app.records.get("draft-1").snapshot.working.notes, "Still in editor");
});
test("Cancel drains pending writes before removing recovery so it cannot reappear later", async () => {
  const app = recoveryHarness();
  let finish;
  app.fields["#gwObsNotes"].value = "Discard me";
  app.defer(() => new Promise((resolve) => (finish = resolve)));
  const write = app.core.flushRecovery(),
    cancel = app.ui.requestCancel();
  await Promise.resolve();
  finish();
  await write;
  assert.equal(await cancel, true);
  assert.equal(app.records.size, 0);
  assert.equal(await app.core.flushRecovery(), false);
  assert.equal(app.api.getDraft("draft-1").notes, "Saved note");
});
test("returning all fields and transforms to their baseline removes an unnecessary recovery", async () => {
  const app = recoveryHarness();
  app.fields["#gwObsNotes"].value = "Temporary";
  await app.core.flushRecovery();
  app.fields["#gwObsNotes"].value = "Saved note";
  await app.core.flushRecovery();
  assert.equal(app.records.size, 0);
});
test("a successful explicit save remains successful even if recovery cleanup fails", async () => {
  const app = recoveryHarness();
  app.failClear(true);
  app.fields["#gwObsNotes"].value = "Explicit save";
  await app.core.persist(app.s);
  assert.equal(app.api.getDraft("draft-1").notes, "Explicit save");
  assert.equal(app.api.getDraft("draft-1")._editorRecoveryApplied, "writer-a");
});
test("recovering separate work saves a fresh draft and never reuses provider receipt identities", async () => {
  const app = recoveryHarness(),
    before = app.rows.get("gw_draft_observations_v1");
  app.s.recovery.asCopy = true;
  app.s.working.handoff = {
    inatObservationId: 999,
    observationUUID: "old-uuid",
    photoUUIDs: { "photo-1": "old-photo" }
  };
  app.fields["#gwObsNotes"].value = "Recovered earlier work";
  await app.core.persist(app.s);
  const saved = app.s.working;
  assert.notEqual(saved.id, "draft-1");
  assert.equal(saved.recoveredFromDraftId, "draft-1");
  assert.equal(saved.handoff.inatObservationId, null);
  assert.equal(saved.handoff.observationUUID, undefined);
  assert.equal(app.api.getDraft("draft-1").notes, JSON.parse(before)[0].notes);
});
test("Cancel never deletes a never-saved draft that was edited elsewhere after opening", async () => {
  const app = harness({ ...original(), editorSavedAt: null });
  app.api.upsertDraft({ ...app.api.getDraft("draft-1"), notes: "Newer other-tab capture" });
  assert.equal(await app.ui.requestCancel(), true);
  assert.equal(app.api.getDraft("draft-1").notes, "Newer other-tab capture");
});

test("Cancel preserves every last-saved field and photo while discarding staged additions, deletions, and transforms", async () => {
  const app = harness(),
    saved = app.rows.get("gw_draft_observations_v1");
  app.fields["#gwObsNotes"].value = "Unsaved note";
  app.s.working.photos = [{ id: "new-photo", dataUrl: "new" }];
  app.s.working.primaryPhotoId = "new-photo";
  app.s.transforms.set("new-photo", { ...app.core.neutral(), rotation: 45 });
  assert.equal(await app.ui.requestCancel(), true);
  assert.equal(app.rows.get("gw_draft_observations_v1"), saved);
  assert.equal(app.removed(), true);
  assert.equal(app.dialogs[0].confirmLabel, "Discard edits");
});
test("declining discard keeps the new observation and its working edits open", async () => {
  const draft = { ...original(), editorSavedAt: null };
  const app = harness(draft);
  app.decision(false);
  app.fields["#gwObsNotes"].value = "Still editing";
  assert.equal(await app.ui.requestCancel(), false);
  assert.equal(app.removed(), false);
  assert(app.api.getDraft(draft.id));
  assert.equal(app.s.working.notes, "Still editing");
});
test("confirming Cancel deletes the entire never-saved observation and resets the capture pointer", async () => {
  const app = harness({ ...original(), editorSavedAt: null });
  assert.equal(await app.ui.requestCancel(), true);
  assert.equal(app.api.getDraft("draft-1"), null);
  assert.equal(app.api.getActiveDraftId(), null);
  assert.equal(app.dialogs[0].confirmLabel, "Discard observation");
  assert.deepEqual(app.window.newPhotos, []);
});
test("walk offers follow first successful photo saves, never edits, failed saves or empty drafts", async () => {
  const fresh = { ...original(), editorSavedAt: null };
  const app = harness(fresh);
  app.storageFailure(true);
  assert.equal(await app.ui.save(), false);
  assert.deepEqual(app.window.newPhotos, []);
  app.storageFailure(false);
  assert.equal(await app.ui.save(), true);
  assert.deepEqual(app.window.newPhotos, [fresh.id]);
  for (const draft of [original(), { ...fresh, photos: [] }]) {
    const other = harness(draft);
    assert.equal(await other.ui.save(), true);
    assert.deepEqual(other.window.newPhotos, []);
  }
});
test("adding GPS to a saved photo places it once without a new walk offer", async () => {
  const app = harness({ ...original(), location: { source:"missing" } });
  app.s.working.location = original().location;
  app.storageFailure(true);
  assert.equal(await app.ui.save(),false);
  assert.deepEqual(app.window.locatedPhotos,[]);
  app.storageFailure(false);
  assert.equal(await app.ui.save(),true);
  assert.deepEqual(app.window.locatedPhotos,[original().id]);
  assert.deepEqual(app.window.newPhotos,[]);
  const edit = harness(original());
  assert.equal(await edit.ui.save(),true);
  assert.deepEqual(edit.window.locatedPhotos,[]);
});
test("the outbox path announces the first photo only after confirmation and enqueue", async () => {
  const app = harness({ ...original(), editorSavedAt: null });
  app.window.GridWildObservationOutbox = {
    isPending: () => false,
    submissionIdentity: async () => ({ id: 42, login: "naturalist" }),
    enqueue: async () => {
      assert.deepEqual(app.window.newPhotos, []);
      assert.ok(app.api.getDraft("draft-1").editorSavedAt);
    }
  };
  app.decision(false);
  await app.core.submit();
  assert.deepEqual(app.window.newPhotos, []);
  app.decision(true);
  await app.core.submit();
  assert.deepEqual(app.window.newPhotos, ["draft-1"]);
  assert.equal(app.uploads(), 0);
});
test("unchanged legacy saved drafts close without a destructive prompt", async () => {
  const draft = original();
  delete draft.editorSavedAt;
  const app = harness(draft);
  assert.equal(await app.ui.requestCancel(), true);
  assert.equal(app.dialogs.length, 0);
  assert(app.api.getDraft(draft.id));
});
test("saving commits the working draft and uses that save as the next discard boundary", async () => {
  const app = harness({ ...original(), editorSavedAt: null });
  app.fields["#gwObsNotes"].value = "New save";
  await app.core.persist(app.s);
  assert.equal(app.api.getDraft("draft-1").notes, "New save");
  assert(app.s.baseline.editorSavedAt);
  app.fields["#gwObsNotes"].value = "Later changes";
  await app.ui.requestCancel();
  assert.equal(app.api.getDraft("draft-1").notes, "New save");
  assert.equal(app.api.getDraft("draft-1").observedAt, "2026-12-05T12:01:37Z");
});
test("save exports normalized transforms in the same order as the preview and keeps the original photo", async () => {
  const app = harness();
  app.s.transforms.set("photo-1", { zoom: 2, panX: 0.1, panY: -0.2, rotation: 90, exposure: 10 });
  await app.core.persist(app.s);
  const saved = app.api.getDraft("draft-1");
  assert.equal(saved.photos.length, 2);
  assert.equal(saved.photos[0].dataUrl, original().photos[0].dataUrl);
  assert.equal(saved.photos[1].sourcePhotoId, "photo-1");
  assert.equal(saved.primaryPhotoId, saved.photos[1].id);
  assert.deepEqual(app.canvasCalls, [
    ["translate", 480, 180],
    ["rotate", Math.PI / 2],
    ["scale", 2, 2]
  ]);
});
test("storage failure retains the working copy, and retry does not generate duplicate edited photos", async () => {
  const app = harness();
  app.s.transforms.set("photo-1", { ...app.core.neutral(), zoom: 2 });
  app.storageFailure(true);
  await assert.rejects(app.core.persist(app.s), /Storage full/);
  assert.equal(app.api.getDraft("draft-1").photos.length, 1);
  assert.equal(app.s.working.photos.length, 2);
  app.storageFailure(false);
  await app.core.persist(app.s);
  assert.equal(app.api.getDraft("draft-1").photos.length, 2);
});
test("saving cannot overwrite another window's submission receipt", async () => {
  const app = harness(),
    remote = app.api.getDraft("draft-1");
  remote.handoff.inatObservationId = 9001;
  app.api.upsertDraft(remote);
  await assert.rejects(app.core.persist(app.s), /changed elsewhere/);
  assert.equal(app.api.getDraft("draft-1").handoff.inatObservationId, 9001);
});
test("submission uses the themed confirmation, and declining it performs no save or upload", async () => {
  const app = harness(),
    saved = app.rows.get("gw_draft_observations_v1");
  app.decision(false);
  app.fields["#gwObsNotes"].value = "Unsaved";
  await app.core.submit();
  assert.equal(app.dialogs[0].title, "Submit to iNaturalist?");
  assert.equal(app.uploads(), 0);
  assert.equal(app.rows.get("gw_draft_observations_v1"), saved);
});
test("confirmed submission saves the reviewed draft first and retains the uploaded receipt", async () => {
  const app = harness({ ...original(), editorSavedAt: null });
  app.fields["#gwObsNotes"].value = "Reviewed before upload";
  await app.core.submit();
  assert.equal(app.uploads(), 1);
  assert.equal(app.api.getDraft("draft-1").notes, "Reviewed before upload");
  assert.equal(app.api.getDraft("draft-1").handoff.inatObservationId, 9001);
  assert(app.s.baseline.editorSavedAt);
  assert(app.messages.includes("Observation submitted to iNaturalist."));
  assert.deepEqual(app.window.newPhotos, ["draft-1"]);
  await app.ui.requestCancel();
  assert.equal(app.api.getDraft("draft-1").status, "uploaded");
});

test("an interrupted upload keeps its saved retry identity when the editor is cancelled", async () => {
  const app = harness({ ...original(), editorSavedAt: null });
  app.api.uploadToINaturalist = async (id) => {
    const saved = app.api.getDraft(id);
    saved.handoff = {
      inatObservationId: 9001,
      observationUUID: "retry-uuid",
      lastError: "Interrupted"
    };
    app.api.upsertDraft(saved);
    throw new Error("Upload interrupted");
  };
  await app.core.submit();
  assert.equal(app.s.baseline.handoff.observationUUID, "retry-uuid");
  assert(app.s.baseline.editorSavedAt);
  assert(app.messages.includes("Upload interrupted"));
  await app.ui.requestCancel();
  assert.equal(app.api.getDraft("draft-1").handoff.inatObservationId, 9001);
  assert.equal(app.api.getDraft("draft-1").handoff.observationUUID, "retry-uuid");
});

test("GPS repair is confirmed and staged, and cancelling preserves the last-saved location", async () => {
  const location = { lat: null, lng: null, accuracyMeters: null, source: "missing" };
  const app = harness({ ...original(), location });
  let lookups = 0;
  app.api.getCurrentGpsLocation = async () => {
    lookups++;
    return { lat: 39, lng: -76, accuracyMeters: 8, source: "gps" };
  };
  app.decision(false);
  await app.core.useCurrentGps();
  assert.equal(lookups, 0);
  app.decision(true);
  await app.core.useCurrentGps();
  assert.equal(app.s.working.location.lat, 39);
  assert.equal(app.api.getDraft("draft-1").location.lat, null);
  await app.ui.requestCancel();
  assert.equal(app.dialogs.at(-1).title, "Discard unsaved edits?");
  assert.equal(app.api.getDraft("draft-1").location.lat, null);
});

test("submitting without a capture location opens Details before authorization or a submission prompt", async () => {
  const app = harness({ ...original(), location: { lat: null, lng: null, source: "missing" } });
  app.window.GridWildINatAuth.refresh = async () => {
    throw Error("Must not request authorization");
  };
  app.fields["#gwObsNotes"].value = "Keep my notes";
  await app.core.submit();
  assert.equal(app.s.tab, "details");
  assert.equal(app.s.busy, false);
  assert.equal(app.s.working.notes, "Keep my notes");
  assert.equal(app.uploads(), 0);
  assert.equal(app.dialogs.length, 0);
});

test("saving commits staged GPS, while a failed GPS lookup keeps working edits intact", async () => {
  const app = harness({ ...original(), location: { lat: null, lng: null, source: "missing" } });
  app.fields["#gwObsNotes"].value = "Keep this field note";
  app.api.getCurrentGpsLocation = async () => {
    throw new Error("GPS permission is blocked");
  };
  await app.core.useCurrentGps();
  assert.equal(app.s.busy, false);
  assert.equal(app.s.working.notes, "Keep this field note");
  assert.equal(app.s.working.location.lat, null);
  app.api.getCurrentGpsLocation = async () => ({
    lat: 39,
    lng: -76,
    source: "gps",
    accuracyMeters: 8
  });
  await app.core.useCurrentGps();
  await app.core.persist(app.s);
  assert.equal(app.api.getDraft("draft-1").location.lat, 39);
  assert.equal(app.api.getDraft("draft-1").notes, "Keep this field note");
});

test("a timed-out connection check restores editor controls without losing unsaved edits", async () => {
  const app = harness();
  app.fields["#gwObsNotes"].value = "Unsaved outdoors";
  app.window.GridWildINatAuth.refresh = async () => {
    throw new Error("The iNaturalist connection check timed out.");
  };
  await app.core.submit();
  assert.equal(app.s.busy, false);
  assert.equal(app.s.working.notes, "Unsaved outdoors");
  assert.equal(app.uploads(), 0);
  assert(app.messages.at(-1).includes("timed out"));
});

test("a missing themed dialog never falls back to native confirmation or discards data", async () => {
  const app = harness({ ...original(), editorSavedAt: null });
  delete app.window.GridWildQuests;
  assert.equal(await app.ui.requestCancel(), false);
  assert.equal(app.removed(), false);
  assert(app.api.getDraft("draft-1"));
});

test("never-saved captures stay out of server mirrors until an explicit save", async () => {
  const app = harness({ ...original(), photos: [], primaryPhotoId: null, editorSavedAt: null });
  let mirrored = 0;
  app.window.GridWildAPI = {
    getPlayerId: () => "player",
    getSessionToken: () => "session",
    upsertDraftObservationMirrors: async () => {
      mirrored++;
      return {};
    }
  };
  await app.api.mirrorDraftsNow();
  assert.equal(mirrored, 0);
  await app.core.persist(app.s);
  await app.api.mirrorDraftsNow();
  assert.equal(mirrored, 1);
});
test("a failed save before resuming an upload keeps staged photos and notes in the editor", async () => {
  const draft = original();
  draft.handoff = { inatObservationId: 9001, observationUUID: "retry-uuid" };
  const app = harness(draft);
  app.fields["#gwObsNotes"].value = "Unsaved during retry";
  app.s.working.photos.push({ id: "extra", dataUrl: "extra" });
  app.storageFailure(true);
  await app.core.submit();
  assert.equal(app.uploads(), 0);
  assert.equal(app.s.working.photos.length, 2);
  assert.equal(app.s.working.notes, "Unsaved during retry");
  assert.equal(app.api.getDraft("draft-1").photos.length, 1);
});

test("shared photo gestures rebase smoothly from one finger to two and back", () => {
  const app = harness(),
    listeners = new Map(),
    captured = new Set(),
    states = [];
  let value = { ...app.core.neutral() };
  const frame = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => {
      if (listeners.get(name) === fn) listeners.delete(name);
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
    focus() {},
    setPointerCapture: (id) => captured.add(id),
    hasPointerCapture: (id) => captured.has(id),
    releasePointerCapture: (id) => captured.delete(id)
  };
  const binding = app.window.GridWildPhotoGestures.bind(frame, {
    getTransform: () => value,
    setTransform: (next) => {
      value = next;
    },
    onInteractionChange: (active) => states.push(active)
  });
  const send = (type, id, x, y) =>
    listeners.get(type)?.({
      pointerId: id,
      clientX: x,
      clientY: y,
      pointerType: "touch",
      preventDefault() {},
      stopPropagation() {}
    });
  send("pointerdown", 1, 10, 20);
  send("pointermove", 1, 30, 30);
  assert.equal(value.panX, 0.1);
  assert.equal(value.panY, 0.1);
  send("pointerdown", 2, 70, 30);
  send("pointermove", 2, 110, 30);
  assert.equal(value.zoom, 2);
  send("pointerup", 1, 30, 30);
  const before = { ...value };
  send("pointermove", 2, 130, 40);
  assert(Math.abs(value.panX - before.panX - 0.1) < 1e-9);
  assert(Math.abs(value.panY - before.panY - 0.1) < 1e-9);
  assert.equal(value.zoom, 2);
  send("pointercancel", 2, 130, 40);
  assert.equal(binding.isActive(), false);
  assert.deepEqual(states, [true, false]);
  send("pointerdown", 3, 50, 50);
  binding.destroy();
  assert.equal(listeners.size, 0);
  assert.equal(captured.has(3), false);
});

test("shared keyboard reset preserves the observation editor's brightness reset", () => {
  const app = harness(),
    listeners = new Map();
  let value = { ...app.core.neutral(), zoom: 2, exposure: 30 };
  const frame = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener() {}
  };
  app.window.GridWildPhotoGestures.bind(frame, {
    getTransform: () => value,
    setTransform: (next) => {
      value = next;
    },
    resetTransform: app.core.neutral
  });
  listeners.get("keydown")({ key: "0", preventDefault() {}, stopPropagation() {} });
  assert.equal(value.zoom, 1);
  assert.equal(value.exposure, 0);
});

test("one-finger dragging pans proportionally to the photo frame", () => {
  const app = harness(),
    t = app.core.gestureTransform(app.core.neutral(), [{ x: 20, y: 30 }], [{ x: 70, y: 10 }], {
      left: 0,
      top: 0,
      width: 200,
      height: 100
    });
  assert.equal(t.panX, 0.25);
  assert.equal(t.panY, -0.2);
  assert.equal(t.zoom, 1);
  assert.equal(t.rotation, 0);
});
test("pinch and twist keep the photo anchored beneath the moving two-finger midpoint", () => {
  const app = harness(),
    base = { zoom: 1, panX: 0, panY: 0, rotation: 0, exposure: 0 };
  const rect = { left: 0, top: 0, width: 200, height: 200 };
  const t = app.core.gestureTransform(
    base,
    [
      { x: 100, y: 100 },
      { x: 150, y: 100 }
    ],
    [
      { x: 120, y: 60 },
      { x: 120, y: 160 }
    ],
    rect
  );
  assert.equal(t.zoom, 2);
  assert.equal(t.rotation, 90);
  // The initial midpoint is 25px to the right of center; after rotation and zoom it is 50px down.
  assert(Math.abs(t.panX * 200 + 100 - 120) < 1e-9);
  assert(Math.abs(t.panY * 200 + 100 + 50 - 110) < 1e-9);
});
test("pinch zoom clamps to six times and angle wraparound avoids a rotation jump", () => {
  const app = harness();
  const point = (degrees) => ({
    x: 100 + Math.cos((degrees * Math.PI) / 180) * 50,
    y: 100 + Math.sin((degrees * Math.PI) / 180) * 50
  });
  const t = app.core.gestureTransform(
    { ...app.core.neutral(), zoom: 6 },
    [{ x: 100, y: 100 }, point(179)],
    [{ x: 100, y: 100 }, point(-179)],
    { left: 0, top: 0, width: 200, height: 200 }
  );
  assert.equal(t.zoom, 6);
  assert(Math.abs(t.rotation - 2) < 1e-9);
});

function repairHarness() {
  const app = harness({ ...original(), location: {source:"missing"} });
  const target = app.s.working;
  const at = Date.parse(target.observedAt);
  const iso = seconds => new Date(at + 1000 * seconds).toISOString();
  const photo = (id, seconds, lat, accuracyMeters = 10) => ({
    ...original(), id, observedAt:iso(seconds),
    location:{lat,lng:-77,source:"gps",accuracyMeters,recordedAt:iso(seconds)}
  });
  const rows = [photo("after",30,38.90006),target,photo("before",-90,38.9)];
  app.window.GridWildAPI={getPlayerId:()=>"me"};
  app.window.getCellKeyForLatLng=()=>"test-cell";
  app.api.loadDrafts=()=>rows;
  const repair=app.window.GridWildLocationRepair;
  return {app,repair,target,rows,iso};
}

test("A completed upload can still bracket a location repair without keeping its photo",()=>{
  const {app,repair,target,rows}=repairHarness();
  const [after,,before]=rows;
  app.window.GridWildDraftStorage={
    uploadReceipts:()=>[{id:after.id,observedAt:after.observedAt,location:after.location}],
    hasUploadReceipt:id=>id===after.id
  };
  assert.ok(repair.neighbors(target,[before]));
});

test("Repair requires two recent independent GPS photos from this player",()=>{
  const {repair,target,rows,iso}=repairHarness();
  const [after,,before]=rows;
  assert.ok(repair.neighbors(target));
  assert.equal(repair.neighbors(target,[before]),null);
  for (const changes of [
    {observedAt:iso(500)},
    {editorSavedAt:null},
    {handoff:{gridwildPlayerId:"other"}},
    ...[{source:"estimated"},{lat:null},{accuracyMeters:null},{lat:39},{accuracyMeters:80},
      {recordedAt:iso(-1)}].map(patch=>({location:{...after.location,...patch}}))
  ]) assert.equal(repair.neighbors(target,[before,{...after,...changes}]),null);
  for(const changes of [{status:"uploaded"},{handoff:{observationUUID:"sent"}},{location:before.location}])
    assert.equal(repair.neighbors({...target,...changes}),null);
});

test("Repair uses time and accuracy, ignores other walkers, and rejects conflicting tracks",()=>{
  const {repair,target,iso}=repairHarness();
  const pair=repair.neighbors(target);
  const photos=repair.estimate(pair);
  assert.ok(Math.abs(photos.lat-38.900045)<1e-8);
  assert.ok(photos.accuracyMeters>=75);
  const row={created_at:iso(1),player_id:"me",lat:38.9,lng:-77,accuracy_meters:12};
  assert.equal(repair.estimate(pair,[{...row,player_id:"other"}]).track,false);
  assert.equal(repair.estimate(pair,[{...row,lat:39}]),null);
  assert.equal(repair.estimate(pair,[row]).accuracyMeters,14);
  assert.equal(repair.estimate(pair,[{...row,accuracy_meters:28}]).accuracyMeters,30);
});

test("A repair requires confirmation and saving, with uncertainty included in iNat submission",async()=>{
  const {app,repair,target}=repairHarness();
  app.fields["#gwObsNotes"].value="Seen in grass";
  repair.review=async()=>false;
  await app.core.repairLocation();
  assert.equal(target.location.source,"missing");
  repair.review=async()=>true;
  await app.core.repairLocation();
  assert.equal(target.location.source,"estimated");
  assert.equal(target.location.cellKey,"test-cell");
  assert.equal(app.api.getDraft(target.id).location.source,"missing");
  await app.core.persist(app.s);
  const saved = app.api.getDraft(target.id);
  assert.equal(saved.notes,"Seen in grass");
  assert.equal(saved.location.source,"estimated");
  assert.equal(app.api.submissionPayload(saved).observation.positional_accuracy,saved.location.accuracyMeters);
  assert.equal(app.uploads(),0);
  assert.deepEqual(app.window.locatedPhotos,[target.id]);
  app.fields["#gwObsObservedAt"]={value:"2026-12-06T15:30"};
  app.core.readFields();
  assert.equal(app.s.working.location.source,"missing");
});
