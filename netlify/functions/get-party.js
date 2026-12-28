const { resolveFinds } = require("./_trip-finds");
const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest } = require("./_gridwild-player-session");
const { applyPartyTiming } = require("./_party-duration");
const { requirePartyAccess } = require("./_party-access");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const body = JSON.parse(event.body || "{}");
    const { player_id, party_id } = body;
    const requestedPartyId = party_id || null;
    let stateActivePartyId = null;

    if (!player_id && !party_id) {
      throw new Error("player_id or party_id is required");
    }

    let activePartyId = requestedPartyId;

    if (!activePartyId) {
      const { data: state, error: stateError } = await supabase
        .from("player_state")
        .select("active_party_id")
        .eq("player_id", player_id)
        .maybeSingle();

      if (stateError) throw stateError;

      stateActivePartyId = state?.active_party_id || null;
      activePartyId = stateActivePartyId;
    }

    if (!activePartyId) {
      return {
        statusCode: 200,
        body: JSON.stringify({ party: null, members: [], events: [] })
      };
    }

    let { data: party, error: partyError } = await supabase
      .from("parties")
      .select("*")
      .eq("id", activePartyId)
      .single();

    if (partyError) throw partyError;

    const timing = await applyPartyTiming(supabase, party, { playerId: player_id });
    party = timing.party;
    await requirePartyAccess(supabase, {
      party,
      playerId: player_id,
      allowPublicRead: true
    });

    if (
      !requestedPartyId &&
      party?.status === "ended" &&
      player_id &&
      party.id === stateActivePartyId
    ) {
      await supabase.from("player_state").upsert(
        {
          player_id,
          active_party_id: null,
          updated_at: new Date().toISOString()
        },
        {
          onConflict: "player_id"
        }
      );
    }

    // Only fan out after timing and access checks have succeeded.
    const [roster, activity, finds] = await Promise.all([
      supabase
        .from("party_members")
        .select("*, players(id, display_name, archetype, icon, color, wildpoints)")
        .eq("party_id", activePartyId)
        .order("joined_at", { ascending: true }),
      supabase
        .from("party_events")
        .select("*")
        .eq("party_id", activePartyId)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("party_evidence")
        .select("*")
        .eq("party_id", activePartyId)
        .order("created_at", { ascending: false })
    ]);
    for (const result of [roster, activity, finds]) {
      if (result.error) throw result.error;
    }
    const members = roster.data;
    const events = activity.data;
    const evidence = await resolveFinds(supabase, finds.data || []);
    const progress = (evidence || []).filter((row) => row.status !== "excluded").length;

    return {
      statusCode: 200,
      body: JSON.stringify({
        party: party ? { ...party, route_batch: true } : null,
        members: members || [],
        events: events || [],
        evidence: evidence || [],
        progress
      })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({ error: err.message })
    };
  }
};
