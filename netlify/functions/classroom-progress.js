const { createClient } = require("@supabase/supabase-js");
const { requireAccountSession } = require("./_gridwild-account-session");
const { lessons, courses } = require("../../js/gw-duo-classroom");

function invalid() {
  throw Object.assign(new Error("Invalid classroom result."), { statusCode: 400 });
}

function scoreRuns(runs) {
  if (!Array.isArray(runs) || runs.length > Object.keys(lessons).length) invalid();
  const seen = new Set();
  return runs.map((run) => {
    const id = run?.lesson;
    if (typeof id !== "string" || !Object.hasOwn(lessons, id) || seen.has(id)) invalid();
    seen.add(id);
    const lesson = lessons[id];
    const variant = run.variant ?? 0;
    if (!Number.isInteger(variant) || (lesson.pair ? variant < 1 || variant > 6 : variant !== 0))
      invalid();
    const items = lesson.pair ? courses.questions(lesson.pair, variant) : lesson.items;
    if (!Array.isArray(run.answers) || run.answers.length !== items.length) invalid();
    const missed = [];
    items.forEach((item, i) => {
      const answer = run.answers[i];
      if (!item.choices.some((c) => c.id === answer)) invalid();
      if (item.answer !== answer) missed.push(i);
    });
    return {
      lesson_id: id,
      questions: items.length,
      correct: items.length - missed.length,
      missed
    };
  });
}

// Only deliberate changes travel to the server. Never send the local sighting history.
function goalChanges(changes) {
  if (!Array.isArray(changes) || changes.length > courses.track.lessons.length * 2) invalid();
  const seen = new Set();
  return changes.map((change) => {
    const { genus, lesson, active } = change || {};
    if (
      typeof lesson !== "string" ||
      !Object.hasOwn(lessons, lesson) ||
      !lessons[lesson].pair?.genera.includes(genus) ||
      seen.has(genus) ||
      typeof active !== "boolean"
    )
      invalid();
    seen.add(genus);
    return { genus, lesson_id: lesson, active };
  });
}

const headers = { "Content-Type": "application/json", "Cache-Control": "private, no-store" };
exports.goalChanges = goalChanges;
exports.scoreRuns = scoreRuns;
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, headers, body: "{}" };
  try {
    const body = JSON.parse(event.body || "{}");
    const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const account = await requireAccountSession(db, {
      playerId: body.player_id,
      sessionToken: body.session_token
    });
    const scores = scoreRuns(body.runs || []);
    const { data, error } = await db.rpc("gridwild_sync_lessons", {
      p_player: account.player_id,
      p_scores: scores,
      p_goals: goalChanges(body.goals ?? [])
    });
    if (error) throw error;
    return { statusCode: 200, headers, body: JSON.stringify(data) };
  } catch (err) {
    return {
      statusCode: err.statusCode || (err instanceof SyntaxError ? 400 : 500),
      headers,
      body: JSON.stringify({
        error:
          err.statusCode === 401 ? "Sign in to sync lessons." : "Could not sync classroom progress."
      })
    };
  }
};
