const { resolveFinds, readPartyEvidence } = require("./_trip-finds");
const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest } = require("./_gridwild-player-session");
const { readPartyExtras, clearActiveParty } = require("./_party-refresh");
const { requirePartyAccess } = require("./_party-access");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const body = JSON.parse(event.body || "{}");
    const { player_id, party_id, include } = body;

    if (!player_id && !party_id) {
      throw new Error("player_id or party_id is required");
    }

    let activePartyId = party_id || null;

    if (!activePartyId) {
      const { data: state, error: stateError } = await supabase
        .from("player_state")
        .select("active_party_id")
        .eq("player_id", player_id)
        .maybeSingle();

      if (stateError) throw stateError;

      activePartyId = state?.active_party_id || null;
    }

    if (!activePartyId) {
      return {
        statusCode: 200,
        body: JSON.stringify({ party: null, members: [], events: [],
          extras: await readPartyExtras(supabase, player_id, include) })
      };
    }

    const refresh = !party_id || include?.live === true;
    const { party, membership } = await requirePartyAccess(supabase, {
      partyId: activePartyId,
      playerId: player_id,
      allowPublicRead: true
    }).catch(async error => {
      // Private departures and deleted parties fail before a roster is returned.
      // Remove only the exact stale pointer we tried to read.
      if (refresh && [403,404].includes(error.statusCode)) {
        await clearActiveParty(supabase, player_id, activePartyId);
      }
      throw error;
    });

    let active_cleared;
    if (refresh && (party.status === "ended" || !membership)) {
      active_cleared = await clearActiveParty(supabase, player_id, party.id);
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
      readPartyEvidence(supabase, [activePartyId])
    ]);
    for (const result of [roster, activity]) {
      if (result.error) throw result.error;
    }
    const members = roster.data;
    const events = activity.data;
    const [evidence, extras] = await Promise.all([
      resolveFinds(supabase, finds),
      readPartyExtras(supabase, player_id, include, party, membership, members || [])
    ]);
    const progress = (evidence || []).filter((row) => row.status !== "excluded").length;

    const response = {
      party: { ...party, route_batch: true },
      members: members || [], events: events || [], evidence: evidence || [],
      progress, active_cleared, extras
    };
    let json = JSON.stringify(response);
    // Very large group trips can still use the independent paginated readers.
    if (extras && Buffer.byteLength(json) > 5_000_000) {
      delete response.extras;
      json = JSON.stringify(response);
    }
    return { statusCode: 200, body: json };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({ error: err.message })
    };
  }
};
