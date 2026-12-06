const { createClient } = require("@supabase/supabase-js");
const { requireAccountSession } = require("./_gridwild-account-session");
const { handlePhoto } = require("./_draft-photo-backup");
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
exports.handler = async function (event) {
  try {
    if (event.httpMethod !== "POST")
      return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed." }) };
    const body = JSON.parse(event.body || "{}"),
      db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const account = await requireAccountSession(db, {
      playerId: body.player_id,
      sessionToken: body.session_token
    });
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify(await handlePhoto(db, account.player_id, body))
    };
  } catch (error) {
    return {
      statusCode: error.statusCode || 500,
      headers,
      body: JSON.stringify({
        error: error.statusCode
          ? error.message
          : "Photo backup is temporarily unavailable. Your local photos have been kept."
      })
    };
  }
};
