const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest, httpError } = require("./_gridwild-player-session");
const { partyStartMs } = require("./_party-duration");
const { requirePartyAccess } = require("./_party-access");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function isWalkStarter(party, playerId, draftId) {
  if (party.visibility !== "private" || party.created_by !== playerId) return false;
  const { data, error } = await supabase
    .from("party_events")
    .select("payload")
    .eq("party_id", party.id)
    .eq("player_id", playerId)
    .eq("event_type", "party_created")
    .maybeSingle();
  if (error) throw error;
  return data?.payload?.walk_starter_draft_id === draftId;
}

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const {
      party_id,
      player_id,
      draft_id,
      draft_created_at,
      observed_at,
      taxon,
      iconic_taxon,
      cell_key,
      lat,
      lng
    } = JSON.parse(event.body || "{}");

    if (!party_id) throw new Error("party_id is required");
    if (!player_id) throw new Error("player_id is required");
    if (!draft_id) throw new Error("draft_id is required");

    const { party } = await requirePartyAccess(supabase, {
      partyId: party_id,
      playerId: player_id,
      write: true
    });

    const start = partyStartMs(party);
    if (!Number.isFinite(start) || start > Date.now() || party.status !== "active") {
      throw httpError(409, "The party is not active.");
    }
    const created = Date.parse(draft_created_at || "");
    const observed = Date.parse(observed_at || "");
    if (!Number.isFinite(created) || !Number.isFinite(observed)) {
      throw httpError(400, "Draft creation and observation times are required.");
    }
    if (
      (created < start || observed < start) &&
      !(await isWalkStarter(party, player_id, draft_id))
    ) {
      throw httpError(409, "This observation or draft predates the party.");
    }

    const { data, error } = await supabase
      .from("party_evidence")
      .upsert(
        {
          party_id,
          player_id,
          draft_id,
          taxon: taxon || "Observation",
          iconic_taxon: iconic_taxon || null,
          cell_key: cell_key || null,
          lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
          lng: Number.isFinite(Number(lng)) ? Number(lng) : null,
          status: "counted"
        },
        { onConflict: "party_id,draft_id" }
      )
      .select("*")
      .single();

    if (error) throw error;

    await supabase.from("party_events").insert({
      party_id,
      player_id,
      event_type: "evidence_counted",
      payload: { taxon: taxon || "Observation" }
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ evidence: data })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({ error: err.message })
    };
  }
};
