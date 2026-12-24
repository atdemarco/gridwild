// Explicit opt-in only. Exercise local functions against Supabase, never live quests or rewards.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");
const { createGuestSession } = require("../netlify/functions/_gridwild-player-session");

async function run() {
  if (!process.argv.includes("--temporary-live-survey"))
    throw Error("Live survey test requires explicit opt-in");
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const id = "survey_check_" + randomUUID();
  const players = [randomUUID(), randomUUID()].map((id) => ({
    id,
    display_name: "GridWild lifecycle check"
  }));
  const ids = players.map((p) => p.id);
  async function checked(query) {
    const { data, error } = await query;
    if (error) throw Error(error.message);
    return data;
  }
  try {
    await checked(db.from("players").insert(players).select("id"));
    const sessions = await Promise.all(ids.map((id) => createGuestSession(db, id)));
    async function call(name, i, body = {}, expected = 200) {
      const response = await require("../netlify/functions/" + name).handler({
        httpMethod: "POST",
        body: JSON.stringify({ ...body, player_id: ids[i], session_token: sessions[i].token })
      });
      const data = JSON.parse(response.body);
      assert.equal(
        response.statusCode,
        expected,
        name + " " + response.statusCode + " " + (data.error || "")
      );
      return data;
    }
    let version = null;
    const shape = [
      {
        gridCells: [
          [1, 1],
          [2, 1],
          [2, 2]
        ]
      }
    ];
    const survey = {
      id,
      name: "GridWild temporary test",
      timeRange: "permanent",
      targetTaxon: "Any",
      geometries: { boundary: shape, paths: [], denseZones: [], exclusions: [], assets: [] }
    };
    const link = { survey_id: id };
    const save = async (publicMode) => {
      const row = (
        await call("save-survey", 0, {
          survey: { ...survey, publicMode },
          expected_updated_at: version
        })
      ).survey;
      assert.equal(row.owner_player_id, ids[0]);
      assert.deepEqual(row.survey_json.geometries.boundary, shape);
      version = row.updated_at;
    };
    async function listed(i, expected, visible) {
      const data = await call("get-surveys", i);
      assert.equal(
        data.surveys.some((s) => s.id === id),
        expected
      );
      const member = data.player_surveys.find((r) => r.survey_id === id);
      if (visible !== undefined)
        assert.deepEqual([member?.joined, member?.visible], [true, visible]);
      else assert.ok(!member?.joined);
    }
    const state = (joined, visible, status) =>
      call("set-player-survey-state", 1, { ...link, joined, visible }, status);
    await save("private");
    await listed(0, true);
    await listed(1, false);
    await call("get-survey-by-id", 1, link, 403);
    await state(true, true, 403);
    await save("unlisted");
    await listed(1, false);
    await call("get-survey-by-id", 1, link);
    await call("save-survey", 1, { survey }, 403);
    await call("delete-survey", 1, link, 403);
    await state(true, true);
    await listed(1, true, true);
    await state(true, false);
    await listed(1, true, false);
    await state(true, true);
    await listed(1, true, true);
    await save("private");
    await listed(1, false);
    await save("unlisted");
    await state(false, false);
    await listed(1, false);
    await save("public");
    await listed(1, true);
    await state(true, true);
    await call("delete-survey", 0, link);
    await call("get-survey-by-id", 1, link, 404);
    await listed(1, false);
    console.log(
      "Two temporary profiles passed private, unlisted, public, link, ownership, membership, reload and delete checks."
    );
  } finally {
    const failures = [];
    for (const query of [
      db.from("player_surveys").delete().eq("survey_id", id).in("player_id", ids),
      db.from("surveys").delete().eq("id", id).eq("owner_player_id", ids[0]),
      db.from("players").delete().in("id", ids).eq("display_name", "GridWild lifecycle check")
    ]) {
      try {
        await checked(query);
      } catch (err) {
        failures.push(err.message);
      }
    }
    for (const [table, key, values] of [
      ["players", "id", ids],
      ["surveys", "id", [id]],
      ["player_surveys", "survey_id", [id]]
    ]) {
      const remaining = await checked(db.from(table).select(key).in(key, values));
      if (remaining.length) failures.push(table);
    }
    if (failures.length)
      throw Error("Check cleanup " + [id, ...ids].join(" ") + " " + failures.join(", "));
    console.log("Verified all temporary player, membership and survey rows removed.");
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
