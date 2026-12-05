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
    dispatchEvent() {},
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
    CustomEvent: class {},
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
  vm.runInContext(
    read("js/gw-observation-editor.js").replace(
      "  window.GridWildObservationEditor = {",
      "  window.testEditor = { init:s=>{session=s;render=()=>{};}, persist, submit, gestureTransform, neutral, isEdited };\n  window.GridWildObservationEditor = {"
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
