const { createClient } = require("@supabase/supabase-js");
const { isDeepStrictEqual } = require("node:util");
const { validate } = require("../../js/gw-survey-rules");
const { authorizePlayerRequest, httpError } = require("./_gridwild-player-session");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

exports.handler = async function (event) {
  try {
    await authorizePlayerRequest(supabase, event);
    const body = JSON.parse(event.body || "{}");

    const { player_id, survey, expected_updated_at: base } = body;

    if (!player_id) throw new Error("player_id required");
    if (!survey?.id) throw new Error("survey.id required");

    const { data: existing, error: existingError } = await supabase
      .from("surveys")
      .select("*")
      .eq("id", survey.id)
      .maybeSingle();

    if (existingError) throw existingError;
    if (existing && existing.owner_player_id !== player_id) {
      throw httpError(403, "Only the survey owner can update this survey.");
    }
    // A lost response can leave an already committed edit in the device queue.
    if (existing && isDeepStrictEqual(existing.survey_json, survey)) {
      return { statusCode: 200, body: JSON.stringify({ survey: existing }) };
    }
    const conflict = () =>
      httpError(409, "This survey changed elsewhere. Keep your edits as a private copy.");
    // New clients send null for a create and the exact server version for an edit.
    // Older editors omit the field. Still guard against races after this read.
    if (base !== undefined && base !== (existing?.updated_at ?? null)) throw conflict();
    validate(survey);

    const row = {
      id: survey.id,
      owner_player_id: player_id,
      name: survey.name || "Untitled Survey",
      description: survey.description || "",
      time_range: survey.timeRange || "permanent",
      target_taxon: survey.targetTaxon || "Any",
      public_mode: survey.publicMode || "private",
      survey_json: survey,
      updated_at: new Date(
        Math.max(Date.now(), (Date.parse(existing?.updated_at) || 0) + 1)
      ).toISOString()
    };

    const write = existing
      ? supabase
          .from("surveys")
          .update(row)
          .eq("id", survey.id)
          .eq("owner_player_id", player_id)
          .eq("updated_at", existing.updated_at)
      : supabase.from("surveys").insert(row);
    const { data, error } = await write.select("*").maybeSingle();

    if (error?.code === "23505" || (!error && !data)) throw conflict();
    if (error) throw error;

    return {
      statusCode: 200,
      body: JSON.stringify({
        survey: data
      })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({
        error: err.message
      })
    };
  }
};
