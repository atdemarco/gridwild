const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest } = require("./_gridwild-player-session");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const body = JSON.parse(event.body || "{}");
    const {
      player_id,
      name,
      quest_id,
      walk_starter_draft_id,
      mode = "live",
      visibility = "public",
      starts_at = null,
      duration_minutes = 60,
      target = 10,
      location_mode = "anywhere",
      location_user_id = null,
      location_label = null,
      location = null,
      resolved_location = null,
      lat = null,
      lng = null
    } = body;

    if (!player_id) throw new Error("player_id is required");

    // Only "Remember this walk?" designates a single draft at creation time.
    const creation = { quest_id: quest_id || null };
    if (
      mode === "live" &&
      visibility === "private" &&
      !starts_at &&
      !quest_id &&
      typeof walk_starter_draft_id === "string" &&
      walk_starter_draft_id.trim() &&
      walk_starter_draft_id.length <= 180
    ) {
      creation.walk_starter_draft_id = walk_starter_draft_id;
    }

    const safeLocationMode = ["anywhere", "user", "location"].includes(location_mode)
      ? location_mode
      : "anywhere";

    const locationConfig = {
      locationMode: safeLocationMode,
      locationUserId: safeLocationMode === "user" ? location_user_id || "self" : null,
      location: safeLocationMode === "location" ? location : null,
      resolvedLocation: resolved_location || null
    };

    const { data: party, error: partyError } = await supabase
      .from("parties")
      .insert({
        name: name || "New Party",
        created_by: player_id,
        visibility: visibility || "public",
        status: mode === "scheduled" ? "scheduled" : "active",
        starts_at: starts_at || null,
        duration_minutes: Number(duration_minutes || 60),
        target: Number(target || 10),
        location_mode: safeLocationMode,
        location_user_id: locationConfig.locationUserId,
        location_label:
          location_label ||
          (safeLocationMode === "anywhere"
            ? "Anywhere"
            : location?.label || resolved_location?.label || null),
        location_config: locationConfig,
        lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
        lng: Number.isFinite(Number(lng)) ? Number(lng) : null
      })
      .select("*")
      .single();

    if (partyError) throw partyError;

    const { error: memberError } = await supabase.from("party_members").insert({
      party_id: party.id,
      player_id,
      role: "leader"
    });

    if (memberError) throw memberError;

    // Only manual starts opt in. A guarded walk offer has to recheck the
    // player and active party in the browser before activating.
    const activate = body.activate === true && process.env.GW_PARTY_REFRESH !== "off";
    const [state] = await Promise.all([
      activate ? supabase.from("player_state").upsert({
        player_id, active_party_id: party.id, updated_at: new Date().toISOString()
      }, { onConflict: "player_id" }) : null,
      supabase.from("party_events").insert({
        party_id: party.id,
        player_id,
        event_type: "party_created",
        payload: creation
      })
    ]);

    return {
      statusCode: 200,
      body: JSON.stringify({ party: { ...party, route_batch: true }, activated: activate && !state.error })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({ error: err.message })
    };
  }
};
