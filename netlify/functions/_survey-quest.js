// Build one server-chosen target from the saved survey. Never trust a client
// boundary, weight, date, taxon or coordinate. Only the result goes in the quest.
const rules = require("../../js/gw-survey-rules");
const { httpError } = require("./_gridwild-player-session");
const grid = require("../../js/gw-survey-grid");
function choose(g, random = Math.random) {
  const { eligible, dense, paths, stations } = grid.prepare(g);
  let total = 0,
    picked;
  for (const id of eligible) {
    const weight =
      1 + (dense.has(id) ? 3 : 0) + (paths.has(id) ? 1 : 0) + (stations.has(id) ? 2 : 0);
    total += weight;
    if (random() * total < weight) picked = id;
  }
  if (!picked)
    throw httpError(422, "Every survey square is excluded. Edit the boundary or exclusions.");
  const [ix, iy] = picked.split(",").map(Number);
  return {
    mode: "specific_square",
    ix,
    iy,
    cellKey: picked,
    radiusCells: 0,
    ...grid.center(ix, iy),
    label: "Survey square"
  };
}
async function surveyQuest(db, playerId, id) {
  const { data: row, error } = await db
    .from("surveys")
    .select("owner_player_id,public_mode,survey_json")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (
    !row ||
    (row.owner_player_id !== playerId && !["public", "unlisted"].includes(row.public_mode))
  )
    throw httpError(404, "Survey unavailable.");
  const survey = row.survey_json;
  const surveyRules = rules.validate(survey);
  const target = choose(survey.geometries);
  const { taxon, startDate, endDate } = surveyRules;
  const subject = taxon === "Any" ? "any organism" : taxon;
  const dates = startDate ? " from " + startDate + " through " + endDate : "";
  return {
    title: "Survey · " + survey.name,
    description:
      "Photograph " +
      subject +
      " in the marked square" +
      dates +
      ". Use GPS accuracy of 20 m or better.",
    recipe: {
      surveyId: id,
      surveyRules,
      range: "anywhere",
      targetLocation: "specific_square",
      target,
      iconicTaxon: rules.orders.includes(taxon) ? "Insecta" : taxon,
      timeframe: "permanent",
      quantity: 1,
      difficulty: 1,
      objectiveType: "any_observation",
      evidence: "photo_gps20"
    }
  };
}
module.exports = { choose, surveyQuest };
