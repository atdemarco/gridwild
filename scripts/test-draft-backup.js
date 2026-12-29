const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { handlePhoto, photoPath } = require("../netlify/functions/_draft-photo-backup");
const {
  cleanDraftMirror,
  rowToClientDraft
} = require("../netlify/functions/_draft-observation-mirror");
const clone = (value) => JSON.parse(JSON.stringify(value));
const sha256 = "a".repeat(64);
const account = "account-a";
function database() {
  const rows = new Map(),
    files = new Map(),
    tokens = new Map(),
    calls = [];
  let version = 0,
    beforeDelete = null;
  const now = () => new Date(Date.UTC(2026, 11, 6, 12, 0, 0, ++version)).toISOString();
  function query() {
    const filters = [];
    let action = "select",
      values,
      range;
    const api = {
      select() {
        return api;
      },
      order() {
        return api;
      },
      limit() {
        return api;
      },
      range(from, to) {
        range = [from, to];
        return api;
      },
      eq(field, value) {
        filters.push([field, value]);
        return api;
      },
      neq(field, value) {
        filters.push([field, value, true]);
        return api;
      },
      in(field, values) {
        filters.push([field, values]);
        return api;
      },
      update(value) {
        action = "update";
        values = value;
        return api;
      },
      insert(value) {
        action = "insert";
        values = value;
        return api;
      },
      delete() {
        action = "delete";
        return api;
      },
      async execute() {
        if (action === "insert") {
          const key = `${values.player_id}/${values.client_draft_id}`;
          if (rows.has(key)) return { data: null, error: { code: "23505" } };
          const row = { ...clone(values), id: key, updated_at: now() };
          rows.set(key, row);
          return { data: [clone(row)], error: null };
        }
        if (
          (action === "delete" || (action === "update" && values.status === "deleted")) &&
          beforeDelete
        ) {
          beforeDelete();
          beforeDelete = null;
        }
        const selected = [...rows.entries()].filter(([, row]) =>
          filters.every(([field, value, inverse]) =>
            Array.isArray(value) ? value.includes(row[field]) : inverse ? row[field] !== value : row[field] === value
          )
        );
        if (action === "update")
          for (const [key, row] of selected)
            rows.set(key, { ...row, ...clone(values), updated_at: now() });
        if (action === "delete") for (const [key] of selected) rows.delete(key);
        return {
          data: (range && action === "select"
            ? selected.slice(range[0], range[1] + 1)
            : selected
          ).map(([key, row]) => clone(action === "update" ? rows.get(key) : row)),
          error: null
        };
      },
      async maybeSingle() {
        const result = await api.execute();
        return { ...result, data: result.data?.[0] || null };
      },
      single() {
        return api.maybeSingle();
      },
      then(resolve, reject) {
        return api.execute().then(resolve, reject);
      }
    };
    return api;
  }
  const db = {
    from: () => query(),
    storage: {
      from: () => ({
        async info(key) {
          calls.push(["info", key]);
          return files.has(key)
            ? {
                data: { size: files.get(key).length, metadata: { size: files.get(key).length } },
                error: null
              }
            : { data: null, error: { statusCode: "404" } };
        },
        async createSignedUploadUrl(key) {
          calls.push(["upload", key]);
          const token = `upload-${tokens.size}`;
          tokens.set(token, { key, action: "upload" });
          return { data: { signedUrl: `https://private.example.test/${token}` }, error: null };
        },
        async createSignedUrl(key) {
          calls.push(["download", key]);
          const token = `download-${tokens.size}`;
          tokens.set(token, { key, action: "download" });
          return { data: { signedUrl: `https://private.example.test/${token}` }, error: null };
        },
        async remove(keys) {
          calls.push(["remove", keys]);
          keys.forEach((key) => files.delete(key));
          return { data: [], error: null };
        }
      })
    }
  };
  function seed(playerId = account) {
    const row = cleanDraftMirror(
      {
        id: "draft-1",
        createdAt: "2026-12-06T12:00:00Z",
        updatedAt: "2026-12-06T12:01:00Z",
        editorSavedAt: "2026-12-06T12:01:00Z",
        photos: [
          {
            id: "photo-1",
            contentSha256: sha256,
            preview: { dataUrl: "data:image/png;base64,YQ==" }
          }
        ]
      },
      playerId
    );
    row.id = `${playerId}/draft-1`;
    row.updated_at = now();
    rows.set(row.id, row);
    return row;
  }
  return {
    db,
    rows,
    files,
    tokens,
    calls,
    seed,
    now,
    beforeDelete: (callback) => {
      beforeDelete = callback;
    }
  };
}
const fields = {
  draft_id: "draft-1",
  photo_id: "photo-1",
  sha256,
  mime_type: "image/png",
  byte_length: 3
};

function handler(name, fixture) {
  const context = {
    module: { exports: {} },
    exports: {},
    process: {
      env: { SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "fixture-only" }
    },
    console,
    Buffer: globalThis.Buffer,
    require(id) {
      if (id === "@supabase/supabase-js") return { createClient: () => fixture.db };
      if (id === "./_gridwild-account-session")
        return {
          requireAccountSession: async (_db, options) => {
            if (options.sessionToken !== `session:${options.playerId}`) {
              const error = new Error("Account session required");
              error.statusCode = 401;
              throw error;
            }
            return { player_id: options.playerId };
          }
        };
      return require(path.join(__dirname, "../netlify/functions", id));
    }
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../netlify/functions", name), "utf8"),
    context
  );
  return async (body, playerId = account, token = `session:${playerId}`) => {
    const result = await context.exports.handler({
      httpMethod: "POST",
      body: JSON.stringify({ player_id: playerId, session_token: token, ...body })
    });
    return { status: result.statusCode, headers: result.headers, data: JSON.parse(result.body) };
  };
}
if (require.main === module) {
  test("account draft recovery is paginated and never includes another account's rows", async () => {
    const fixture = database(),
      row = fixture.seed();
    fixture.rows.clear();
    for (let i = 0; i < 21; i++) {
      const item = clone(row);
      item.client_draft_id = `draft-${i}`;
      item.id = `${account}/${item.client_draft_id}`;
      fixture.rows.set(item.id, item);
    }
    fixture.seed("account-b");
    const run = handler("get-draft-observations.js", fixture),
      first = await run({ offset: 0 }),
      second = await run({ offset: 20 });
    assert.equal(first.status, 200);
    assert.equal(first.data.drafts.length, 20);
    assert.equal(first.data.hasMore, true);
    assert.equal(first.headers["Cache-Control"], "no-store");
    assert.equal(second.data.drafts.length, 1);
    assert.equal(second.data.hasMore, false);
    assert.equal(second.data.nextOffset, 21);
  });
  test("photo access requires an account session and never signs another account's objects", async () => {
    const fixture = database();
    fixture.seed();
    const run = handler("draft-photo.js", fixture);
    assert.equal(
      (await run({ ...fields, action: "prepare" }, account, "wrong-session")).status,
      401
    );
    assert.equal((await run({ ...fields, action: "prepare" }, "account-b")).status, 404);
    assert.equal(fixture.calls.length, 0);
  });
  test("a backup is confirmed only after its full object exists at the expected size", async () => {
    const fixture = database();
    fixture.seed();
    const prepared = await handlePhoto(fixture.db, account, { ...fields, action: "prepare" });
    assert(prepared.uploadUrl);
    await assert.rejects(handlePhoto(fixture.db, account, { ...fields, action: "complete" }), {
      statusCode: 409
    });
    const key = photoPath(account, "draft-1", "photo-1", sha256, "image/png");
    fixture.files.set(key, Buffer.from("abc"));
    const completed = await handlePhoto(fixture.db, account, { ...fields, action: "complete" });
    assert.equal(completed.draft.photos[0].backup.sha256, sha256);
    assert((await handlePhoto(fixture.db, account, { ...fields, action: "prepare" })).uploaded);
    const download = await handlePhoto(fixture.db, account, { ...fields, action: "download" });
    assert(download.downloadUrl);
    assert.equal(download.expiresIn, 120);
  });
  test("changed hashes, wrong sizes, and forged backup paths cannot become valid private backups", async () => {
    const fixture = database(),
      row = fixture.seed();
    await assert.rejects(
      handlePhoto(fixture.db, account, { ...fields, action: "prepare", sha256: "b".repeat(64) }),
      { statusCode: 409 }
    );
    fixture.files.set(
      photoPath(account, "draft-1", "photo-1", sha256, "image/png"),
      Buffer.from("wrong-size")
    );
    await assert.rejects(handlePhoto(fixture.db, account, { ...fields, action: "complete" }), {
      statusCode: 409
    });
    row.photos[0].backup = {
      path: "account-b/private.png",
      sha256,
      mimeType: "image/png",
      byteLength: 3
    };
    await assert.rejects(handlePhoto(fixture.db, account, { ...fields, action: "download" }), {
      statusCode: 404
    });
  });
  test("metadata retries are idempotent and stale edits cannot overwrite the account copy", async () => {
    const fixture = database(),
      row = fixture.seed(),
      run = handler("upsert-draft-observations.js", fixture);
    const draft = rowToClientDraft(row);
    draft.notes = "New note";
    draft.location = { lat: 38.9, lng: -77, accuracyMeters: 8 };
    draft.updatedAt = "2026-12-06T12:02:00Z";
    const first = await run({ drafts: [draft] });
    assert.equal(first.status, 200);
    const stored = fixture.rows.get(`${account}/draft-1`);
    stored.location = Object.fromEntries(Object.entries(stored.location).reverse());
    stored.client_updated_at = stored.client_updated_at.replace(/Z$/, "+00:00");
    if (stored.observed_at) stored.observed_at = stored.observed_at.replace(/Z$/, "+00:00");
    const retry = await run({ drafts: [draft] });
    assert.equal(retry.status, 200);
    draft.notes = "Stale device overwrite";
    assert.equal((await run({ drafts: [draft] })).status, 409);
    assert.equal(fixture.rows.get(`${account}/draft-1`).notes, "New note");
  });
  test("a metadata save cannot forge a photo backup or discard an existing verified one", async () => {
    const fixture = database(),
      row = fixture.seed(),
      run = handler("upsert-draft-observations.js", fixture);
    const key = photoPath(account, "draft-1", "photo-1", sha256, "image/png");
    row.photos[0].backup = { path: key, sha256, mimeType: "image/png", byteLength: 3 };
    const draft = clone(rowToClientDraft(row));
    draft.photos[0].backup.path = "account-b/forged";
    draft.updatedAt = "2026-12-06T12:02:00Z";
    const result = await run({ drafts: [draft] });
    assert.equal(result.status, 200);
    assert.equal(result.data.drafts[0].photos[0].backup.path, key);
  });
  test("deleting a stale or concurrently changed draft keeps its private photos", async () => {
    const fixture = database(),
      row = fixture.seed(),
      run = handler("delete-draft-observation.js", fixture);
    const key = photoPath(account, "draft-1", "photo-1", sha256, "image/png");
    row.photos[0].backup = { path: key, sha256, mimeType: "image/png", byteLength: 3 };
    fixture.files.set(key, Buffer.from("abc"));
    assert.equal((await run({ draft_id: "draft-1", remote_updated_at: "old" })).status, 409);
    fixture.beforeDelete(() => {
      row.updated_at = fixture.now();
    });
    assert.equal(
      (await run({ draft_id: "draft-1", remote_updated_at: row.updated_at })).status,
      409
    );
    assert(fixture.files.has(key));
    assert.equal(
      (await run({ draft_id: "draft-1", remote_updated_at: row.updated_at })).status,
      200
    );
    assert(!fixture.files.has(key));
    assert.equal(fixture.rows.get(`${account}/draft-1`).status, "deleted");
    assert.equal((await handler("get-draft-observations.js", fixture)({})).data.drafts.length, 0);
    assert.equal(
      (await handler("upsert-draft-observations.js", fixture)({ drafts: [rowToClientDraft(row)] }))
        .status,
      409
    );
  });
  test("upload cleanup removes private photos, preserving just the trip link across retries", async () => {
    const fixture = database(), row = fixture.seed(), run = handler("delete-draft-observation.js", fixture);
    const path = photoPath(account, "draft-1", "photo-1", sha256, "image/png");
    row.photos[0].backup = {path, sha256, mimeType:"image/png", byteLength:3};
    fixture.files.set(path, Buffer.from("abc"));
    const receipt = {gridwildPlayerId:account, inatObservationId:515, inatUserId:12,
      uploadedAt:"2026-12-06T12:00:00.000Z", observedAt:"2026-12-06T11:00:00.000Z", notes:"private"};
    const payload = {draft_id:"draft-1", remote_updated_at:row.updated_at, receipt};
    assert.equal((await run({...payload,receipt:{...receipt,gridwildPlayerId:"other"}})).status,400);
    assert(fixture.files.has(path));
    assert.equal((await run(payload)).status,200);
    assert.equal((await run({draft_id:"draft-1"})).status,200);
    const deleted = fixture.rows.get(`${account}/draft-1`);
    assert(!fixture.files.has(path));
    assert.deepEqual(deleted.photos,[]);
    assert.equal(deleted.notes,"");
    assert.equal(deleted.location,null);
    assert.equal(deleted.observed_at,receipt.observedAt);
    assert.deepEqual(deleted.handoff,{inatObservationId:"515",inatUserId:"12",uploadedAt:receipt.uploadedAt});
  });
  test("failed photo deletion retains references for retry and blocks stale draft resurrection", async () => {
    const fixture = database(),
      row = fixture.seed(),
      run = handler("delete-draft-observation.js", fixture);
    const key = photoPath(account, "draft-1", "photo-1", sha256, "image/png");
    row.photos[0].backup = { path: key, sha256, mimeType: "image/png", byteLength: 3 };
    fixture.files.set(key, Buffer.from("abc"));
    const original = fixture.db.storage.from;
    fixture.db.storage.from = () => ({
      ...original(),
      remove: async () => ({ error: new Error("offline") })
    });
    assert.equal(
      (await run({ draft_id: "draft-1", remote_updated_at: row.updated_at })).status,
      503
    );
    assert.equal(fixture.rows.get(`${account}/draft-1`).photos[0].backup.path, key);
    fixture.db.storage.from = original;
    assert.equal(
      (await run({ draft_id: "draft-1", remote_updated_at: row.updated_at })).status,
      200
    );
    assert(!fixture.files.has(key));
    assert.equal((await run({ draft_id: "never-backed-up" })).status, 200);
    assert.equal(
      (
        await handler(
          "upsert-draft-observations.js",
          fixture
        )({ drafts: [{ id: "never-backed-up" }] })
      ).status,
      409
    );
  });
}
module.exports = { database, handler };
