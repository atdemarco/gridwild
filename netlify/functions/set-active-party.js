const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest } = require("./_gridwild-player-session");
const { requirePartyAccess } = require("./_party-access");
const { clearActivePartyQuery } = require("./_party-refresh");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function clearParty(playerId, expectedId) {
  // Older apps send a bare null after a failed poll. In that case only
  // retire an inaccessible or ended party, never a valid active membership.
  if (!expectedId) {
    const { data: current, error } = await supabase.from("player_state")
      .select("*").eq("player_id", playerId).maybeSingle();
    if (error) throw error;
    expectedId = current?.active_party_id;
    if (!expectedId) return current;
    try {
      const { party } = await requirePartyAccess(supabase, { partyId: expectedId, playerId });
      if (party.status !== "ended") return current;
    } catch (err) {
      if (![403, 404].includes(err.statusCode)) throw err;
    }
  }
  const { data, error } = await clearActivePartyQuery(supabase, playerId, expectedId)
    .select("*").maybeSingle();
  if (error) throw error;
  return data;
}

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const body = JSON.parse(event.body || "{}");
    const { player_id, party_id, expected_party_id } = body;

    if (!player_id) {
      throw new Error("player_id is required");
    }

    const access = party_id && await requirePartyAccess(supabase, {
      partyId: party_id, playerId: player_id
    });
    if (!party_id || access.party.status === "ended") {
      const state = await clearParty(player_id, party_id || expected_party_id);
      return { statusCode: 200, body: JSON.stringify({ state }) };
    }

    const { data, error } = await supabase
      .from("player_state")
      .upsert(
        {
          player_id,
          active_party_id: party_id,
          updated_at: new Date().toISOString()
        },
        {
          onConflict: "player_id"
        }
      )
      .select("*")
      .single();

    if (error) throw error;

    return {
      statusCode: 200,
      body: JSON.stringify({ state: data })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({ error: err.message })
    };
  }
};
