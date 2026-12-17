// Run against an isolated in-memory PostgreSQL database only (see docs/party-invites.md).
const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");

test("party directory privacy, mutual friends, revocation, duplicate and burst protection", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table players (id uuid primary key);
      create table parties (id uuid primary key);
      create table party_members (party_id uuid, player_id uuid, joined_at timestamptz default now());
      create table gridwild_accounts (player_id uuid primary key, username text);
      create table gridwild_inat_connections (player_id uuid primary key, inat_user_id bigint);
    `);
    await db.exec(
      fs
        .readFileSync("netlify/schema/player_interactions.sql", "utf8")
        .replace("create extension if not exists pgcrypto;", "")
    );
    const migration = fs.readFileSync(
      "supabase/migrations/20261216000000_party_invitations.sql",
      "utf8"
    );
    await db.exec(migration);
    await db.exec(migration);
    const [me, other, blocked, party, old] = Array.from({ length: 5 }, () => randomUUID());
    await db.query("insert into players values ($1),($2),($3)", [me, other, blocked]);
    await db.query("insert into parties values ($1),($2)", [party, old]);
    await db.query(
      "insert into party_members (party_id,player_id) values ($1,$3),($2,$3),($2,$4)",
      [party, old, me, other]
    );
    await db.query("insert into gridwild_accounts values ($1,'fox'),($2,'fox_2'),($3,'fox_3')", [
      me,
      other,
      blocked
    ]);
    await db.query("insert into gridwild_inat_connections values ($1,1),($2,2),($3,3)", [
      me,
      other,
      blocked
    ]);
    await db.query(
      "insert into player_blocks (blocker_player_id,blocked_player_id) values ($1,$2)",
      [blocked, me]
    );
    const list = async (source, term = "", viewer = me) =>
      (
        await db.query("select * from party_invite_candidates($1,$2,$3,$4,$5)", [
          viewer,
          party,
          source,
          term,
          source === "inat" ? [1, 2, 3, 4] : []
        ])
      ).rows;
    assert.deepEqual(
      (await list("search", "FO")).map((x) => x.username),
      ["fox_2"]
    );
    assert.deepEqual(
      (await list("recent")).map((x) => x.username),
      ["fox_2"]
    );
    assert.deepEqual(await list("friends"), []);
    await db.query(
      "insert into player_interactions(type,sender_player_id,recipient_player_id) values ('friend_request',$1,$2)",
      [me, other]
    );
    assert.equal((await list("search", "fo"))[0].friendship, "sent");
    assert.equal(
      (await list("search", "fo", other)).find((x) => x.player_id === me).friendship,
      "received"
    );
    await assert.rejects(
      db.query(
        "insert into player_interactions(type,sender_player_id,recipient_player_id) values ('friend_request',$1,$2)",
        [other, me]
      ),
      /duplicate key/
    );
    await db.exec("update player_interactions set status='accepted'");
    assert.equal((await list("friends"))[0].player_id, other);
    assert.equal((await list("friends", "", other))[0].player_id, me);
    const users = await list("inat");
    assert.equal(users.length, 2);
    assert.equal(users.find((x) => Number(x.inat_id) === 2).username, "fox_2");
    assert.equal(users.find((x) => Number(x.inat_id) === 4).player_id, null);
    await db.query("insert into gridwild_social_preferences values ($1,false)", [other]);
    const hidden = (await list("inat")).find((x) => Number(x.inat_id) === 2);
    assert.equal(hidden.username, null);
    assert.equal(hidden.player_id, null);
    assert.equal(hidden.friendship, null);
    await db.query("insert into gridwild_party_links (party_id) values ($1)", [party]);
    const key = (await db.query("select token from gridwild_party_links")).rows[0].token;
    const reserve = async (target, token = key) =>
      (
        await db.query("select reserve_party_message($1,$2,$3,$4) as result", [
          me,
          party,
          target,
          token
        ])
      ).rows[0].result;
    assert.equal(await reserve(4), "reserved");
    assert.equal(await reserve(4), "duplicate");
    assert.equal((await list("inat")).find((x) => Number(x.inat_id) === 4).invited, true);
    for (let n = 5; n < 9; n++) assert.equal(await reserve(n), "reserved");
    assert.equal(await reserve(10), "limited");
    await db.exec("update gridwild_party_links set token=gen_random_uuid()");
    assert.equal(await reserve(11), "stale");
    await db.exec("set role anon");
    await assert.rejects(db.query("select * from gridwild_party_links"), /permission denied/);
    await assert.rejects(list("friends"), /permission denied/);
  } finally {
    await db.close();
  }
});
