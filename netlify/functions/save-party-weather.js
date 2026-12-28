const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest, httpError } = require("./_gridwild-player-session");
const { requirePartyAccess } = require("./_party-access");
const { conditions } = require("./_party-weather");
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== "POST") throw httpError(405, "POST required");
    await authorizePlayerRequest(db, event);
    const { party_id, player_id, sample } = JSON.parse(event.body || "{}");
    const data = conditions(sample, Date.now());
    if (!data) throw httpError(400, "Invalid weather sample");
    await requirePartyAccess(db, { partyId: party_id, playerId: player_id, write: true });
    const { error } = await db.from("party_weather").upsert(
      {
        party_id,
        player_id,
        sampled_at: new Date(data.time).toISOString(),
        conditions: data
      },
      { onConflict: "party_id,player_id,sampled_at", ignoreDuplicates: true }
    );
    if (error) throw error;
    return { statusCode: 200, body: '{"saved":true}' };
  } catch (err) {
    return { statusCode: err.statusCode || 500, body: '{"error":"Could not save party weather"}' };
  }
};
