const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest } = require("./_gridwild-player-session");
const { readPartyHistory } = require("./_party-lists");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const { player_id, limit } = JSON.parse(event.body || "{}");
    const parties = await readPartyHistory(supabase, player_id, limit);
    return { statusCode: 200, body: JSON.stringify({ parties }) };
  } catch (err) {
    return { statusCode: err.statusCode || 500, body: JSON.stringify({ error: err.message }) };
  }
};
