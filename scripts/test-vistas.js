// Local only. Same Netlify action handler, Postgres migration and role grants,
// with in-memory substitutes for Supabase Storage and the session boundary.
const assert = require("node:assert/strict");
const { Blob } = require("node:buffer");
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { handle } = require("../netlify/functions/vistas");
const { normalize } = require("../js/gw-vista-state");
const alice = "11111111-1111-4111-8111-111111111111",
  bob = "22222222-2222-4222-8222-222222222222";
async function fixture() {
  const db = new PGlite();
  await db.exec(`create schema storage;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
 create table public.players(id uuid primary key, display_name text, archetype text default 'naturalist',color text default 'fern');
 create table public.gridwild_accounts(player_id uuid primary key, username text);
 create table parties(id uuid primary key);
 create table party_members(party_id uuid,player_id uuid,joined_at timestamptz);
 create table gridwild_inat_connections(player_id uuid primary key,inat_user_id bigint);
 create role anon; create role authenticated; create role service_role bypassrls;
 grant select on public.players to service_role;
 insert into players(id,display_name) values ('${alice}','Alice'),('${bob}','Bob');
 insert into gridwild_accounts select id,lower(display_name) from players;`);
  await db.exec(
    fs
      .readFileSync("netlify/schema/player_interactions.sql", "utf8")
      .replace("create extension if not exists pgcrypto;", "")
  );
  await db.exec(
    fs.readFileSync("supabase/migrations/20261216000000_party_invitations.sql", "utf8")
  );
  await db.exec("grant select,insert,update,delete on all tables in schema public to service_role");
  await db.exec(fs.readFileSync("supabase/migrations/20261226000000_vistas.sql", "utf8"));
  await db.exec(fs.readFileSync("supabase/migrations/20261226010000_vista_sharing.sql", "utf8"));
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from public.vista_snapshots"), /permission denied/);
  await assert.rejects(
    db.query("select public.gridwild_vista_share(null,'snapshot','{}')"),
    /permission denied/
  );
  await assert.rejects(db.query("select * from public.vistas"), /permission denied/);
  await assert.rejects(
    db.query("select public.gridwild_vistas(null,'list','{}')"),
    /permission denied/
  );
  await db.exec("set role service_role");
  const files = new Map();
  const api = {
    storage: {
      from: () => ({
        async download(path) {
          return { data: files.has(path) ? new Blob([files.get(path)]) : null };
        },
        async upload(path, bytes) {
          files.set(path, bytes);
          return {};
        },
        async remove(paths) {
          paths.forEach((p) => files.delete(p));
          return {};
        }
      })
    },
    async rpc(name, { p_player, p_action, p }) {
      assert.ok(["gridwild_vistas", "gridwild_vista_share"].includes(name));
      const result = await db.query(`select public.${name}($1,$2,$3) as data`, [
        p_player,
        p_action,
        JSON.stringify(p)
      ]);
      return result.rows[0];
    }
  };
  return { db, run: (player, data) => handle(api, player, data), files, close: () => db.close() };
}
module.exports = { fixture, alice, bob };
if (require.main === module)
  require("node:test")(
    "Vista access, geography, images, independent copies and revocation",
    async () => {
      const { run, files, close } = await fixture();
      try {
        const view = {
          version: 1,
          lat: 39,
          lng: -77,
          zoom: 18,
          mode: "3d",
          cameraZoom: 0.43,
          bearing: -39,
          pitch: 54,
          seasonal: true,
          taxa: ["Aves", "other"],
          player: { id: bob }
        };
        assert.throws(() => normalize({ ...view, lat: 95 }));
        const image =
          "data:image/jpeg;base64," +
          Buffer.from("ffd8ffc00011080190028003012200021101031101ffd9", "hex").toString("base64");
        const payload = {
          action: "save",
          title: "Birds",
          description: "Watch",
          auto: "Look",
          place: "Park",
          view,
          image
        };
        await assert.rejects(run(null, payload));
        const item = (await run(alice, payload)).items[0],
          id = item.id;
        assert.equal(item.visibility, "private");
        assert.equal(item.view_state.player, undefined);
        assert.equal(item.view_state.bearing, 321);
        assert.deepEqual(item.view_state.taxa, ["Aves"]);
        assert.equal(files.size, 1);
        const images = { action: "images", ids: [id] };
        assert.equal((await run(alice, images)).images[id], image);
        await assert.rejects(run(bob, { action: "get", id }));
        assert.deepEqual((await run(bob, images)).images, {});
        const change = {
          action: "save",
          id,
          title: "Edited",
          description: "New text",
          revision: item.updated_at,
          visibility: "public"
        };
        await assert.rejects(run(bob, change));
        await assert.rejects(run(bob, { action: "delete", id, revision: item.updated_at }));
        const shared = (await run(alice, change)).items[0];
        assert.deepEqual(shared.view_state, item.view_state);
        assert.equal((await run(null, images)).images[id], image);
        await assert.rejects(run(alice, change));
        await run(bob, { action: "bookmark", id, active: true });
        await run(bob, { action: "report", id, reason: "Test" });
        const list = async (scope, options = {}) =>
          (await run(bob, { action: "list", scope, ...options })).items;
        assert.equal((await list("bookmarks"))[0].creator, "Alice");
        assert.equal((await list("popular"))[0].saves, 1);
        assert.equal(
          (await list("area", { north: 40, south: 38, west: -78, east: -76 })).length,
          1
        );
        assert.equal(
          (await list("area", { north: 40, south: 38, west: 179, east: -179 })).length,
          0
        );
        assert.equal((await list("nearby", { lat: 39, lng: -77 }))[0].distance, 0);
        const copy = (
          await run(bob, {
            action: "save",
            source: id,
            title: "Copy",
            description: "New",
            visibility: "public"
          })
        ).items[0];
        assert.equal(copy.visibility, "private");
        assert.equal(copy.credit, "Alice");
        assert.equal(files.size, 2);
        const hidden = (
          await run(alice, { ...change, visibility: "private", revision: shared.updated_at })
        ).items[0];
        assert.equal((await list("bookmarks")).length, 0);
        assert.equal((await list("newest")).length, 0);
        await assert.rejects(run(null, { action: "get", id }));
        assert.deepEqual((await run(bob, images)).images, {});
        const updated = (
          await run(alice, { ...payload, id, revision: hidden.updated_at, image: null })
        ).items[0];
        assert.equal(files.size, 1);
        assert.equal(updated.preview, false);
        await run(alice, { action: "delete", id, revision: updated.updated_at });
        assert.equal((await list("mine"))[0].id, copy.id);
        await run(bob, { action: "delete", id: copy.id, revision: copy.updated_at });
        assert.equal(files.size, 0);
        for (let i = 0; i < 15; i++)
          await run(alice, { ...payload, title: "Saved " + i, image: null, visibility: "public" });
        const page = await run(null, { action: "list", scope: "newest" });
        assert.equal(page.items.length, 12);
        assert.equal(page.more, true);
        const end = await run(null, { action: "list", scope: "newest", offset: 12 });
        assert.equal(end.more, false);
        assert.equal(new Set([...page.items, ...end.items].map((i) => i.id)).size, 15);
      } finally {
        await close();
      }
    }
  );

if (require.main === module)
  require("node:test")(
    "Shared revisions, inbox privacy, deduplication and revocation",
    async () => {
      const { run, db, close } = await fixture();
      try {
        const save = {
          action: "save",
          title: "Original",
          description: "The original view",
          place: "Park",
          auto: "Park",
          view: { version: 1, lat: 39, lng: -77, zoom: 18, mode: "2d" }
        };
        const row = (await run(alice, save)).items[0];
        const source = { id: row.id, revision: row.updated_at };
        const mail = { action: "mail", recipient: bob, ...source };
        const link = { action: "link", ...source };
        const recipients = { action: "recipients", term: "bo" };
        const inbox = async () =>
          (await db.query("select * from player_interactions where type='vista_share'")).rows;
        const snapshot = (player, id) =>
          run(player, { action: "snapshot", id }).then((r) => r.items[0]);
        assert.deepEqual((await run(alice, recipients)).items, [{ id: bob, username: "bob" }]);
        await assert.rejects(run(null, mail));
        await assert.rejects(run(bob, link));
        await assert.rejects(run(alice, { ...mail, recipient: alice }));
        await db.query("insert into player_blocks values($1,$2)", [bob, alice]);
        assert.equal((await run(alice, recipients)).items.length, 0);
        await assert.rejects(run(alice, mail));
        await db.query("delete from player_blocks");
        assert.ok((await run(alice, mail)).sent);
        assert.equal((await run(alice, mail)).sent, false);
        const [msg] = await inbox();
        assert.equal(msg.recipient_player_id, bob);
        const mid = msg.vista_snapshot_id;
        assert.equal((await snapshot(bob, mid)).forwardable, false);
        await assert.rejects(snapshot(null, mid));
        await assert.rejects(snapshot(alice, mid));
        await assert.rejects(run(bob, { action: "link", snapshot: mid }));
        const { token } = await run(alice, link);
        assert.notEqual(token, mid);
        assert.equal(token, (await run(alice, link)).token);
        await assert.rejects(snapshot(null, mid));
        assert.equal((await run(null, { action: "list", scope: "newest" })).items.length, 0);
        const edited = (
          await run(alice, {
            ...save,
            ...source,
            title: "Edited",
            view: { ...save.view, zoom: 16 }
          })
        ).items[0];
        await assert.rejects(run(alice, link));
        assert.equal((await snapshot(null, token)).title, "Original");
        assert.deepEqual((await snapshot(bob, mid)).view_state, row.view_state);
        await assert.rejects(run(bob, { action: "revoke", id: row.id }));
        await run(alice, { action: "revoke", id: row.id });
        await assert.rejects(snapshot(null, token));
        assert.equal((await inbox()).length, 0);
        const pub = (
          await run(alice, {
            ...save,
            id: row.id,
            revision: edited.updated_at,
            visibility: "public"
          })
        ).items[0];
        const second = (await run(bob, { ...link, revision: pub.updated_at })).token;
        assert.equal((await snapshot(null, second)).forwardable, true);
        await run(alice, { ...save, id: row.id, revision: pub.updated_at, visibility: "private" });
        await assert.rejects(snapshot(null, second));
      } finally {
        await close();
      }
    }
  );
