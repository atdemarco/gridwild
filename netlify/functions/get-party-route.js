const { readWeather } = require("./_party-weather");
const { readPartyRoute } = require("./_trip-finds");
const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest } = require("./_gridwild-player-session");
const { requirePartyAccess } = require("./_party-access");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const body = JSON.parse(event.body || "{}");
    const { player_id, party_id } = body;

    if (!party_id) throw new Error("party_id is required");
    await requirePartyAccess(supabase, { partyId: party_id, playerId: player_id });

    const data = await readPartyRoute(supabase, party_id);

    return {
      statusCode: 200,
      body: JSON.stringify({ route: data || [], weather: await readWeather(supabase,party_id) })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({ error: err.message })
    };
  }
};
