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
 create table public.gridwild_accounts(player_id uuid primary key);
 create role anon; create role authenticated; create role service_role bypassrls;
 grant select on public.players to service_role;
 insert into players(id,display_name) values ('${alice}','Alice'),('${bob}','Bob');
 insert into gridwild_accounts select id from players;`);
  await db.exec(fs.readFileSync("supabase/migrations/20261226000000_vistas.sql", "utf8"));
  await db.exec("set role authenticated");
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
      const result = await db.query("select public.gridwild_vistas($1,$2,$3) as data", [
        p_player,
        p_action,
        JSON.stringify(p)
      ]);
      return result.rows[0];
    }
  };
  return { run: (player, data) => handle(api, player, data), files, close: () => db.close() };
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
