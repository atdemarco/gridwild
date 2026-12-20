// Run only in isolated, in-memory PostgreSQL. See docs/field-courses.md.
const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const { randomUUID } = require("node:crypto");
const { scoreRuns, goalChanges } = require("../netlify/functions/classroom-progress");

test("only service role can read private best runs. Retries and lower scores never undo mastery", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role bypassrls;create table gridwild_accounts(player_id uuid primary key);"
    );
    const migration = fs.readFileSync(
      "supabase/migrations/20261220000000_classroom_progress.sql",
      "utf8"
    );
    await db.exec(migration);
    await db.exec(migration);
    const a = randomUUID(),
      b = randomUUID();
    await db.query("insert into gridwild_accounts values ($1),($2)", [a, b]);
    const exchange = async (id, runs = [], goals = []) =>
      (
        await db.query("select gridwild_sync_lessons($1,$2,$3) as result", [
          id,
          JSON.stringify(scoreRuns(runs)),
          JSON.stringify(goalChanges(goals))
        ])
      ).rows[0].result;
    const sync = async (id, runs) => (await exchange(id, runs)).scores;
    const good = {
      lesson: "field_Acer_Platanus",
      variant: 2,
      answers: ["Acer", "Platanus", "Acer"]
    };
    const wrong = { ...good, answers: ["Platanus", "Platanus", "Platanus"] };
    await db.exec("set role service_role");
    const [first] = await sync(a, [wrong]);
    assert.equal(first.correct, 1);
    assert.deepEqual(first.missed, [0, 2]);
    assert.ok(!("player_id" in first) && !("answers" in first));
    const goal = { lesson: good.lesson, genus: "Acer", active: true };
    assert.deepEqual((await exchange(a, [], [goal])).goals, {});
    const { scores: best, goals } = await exchange(a, [good], [goal]);
    assert.deepEqual(goals, { Acer: good.lesson });
    assert.deepEqual((await exchange(a, [], [goal])).goals, goals);
    assert.deepEqual((await exchange(b)).goals, {});
    assert.deepEqual((await exchange(a)).goals, goals);
    assert.deepEqual((await exchange(a, [], [{ ...goal, active: false }])).goals, {});
    assert.deepEqual((await exchange(a)).goals, {});
    assert.equal(best[0].correct, 3);
    assert.deepEqual(await sync(a, [wrong]), best);
    assert.deepEqual(await sync(a, [good]), best);
    assert.deepEqual(await sync(b), []);
    for (const role of ["anon", "authenticated"]) {
      await db.exec("reset role;set role " + role);
      await assert.rejects(sync(a), /permission denied/i);
      await assert.rejects(db.query("select * from gridwild_lesson_bests"), /permission denied/i);
      await assert.rejects(db.query("select * from gridwild_field_goals"), /permission denied/i);
    }
  } finally {
    await db.close();
  }
});
