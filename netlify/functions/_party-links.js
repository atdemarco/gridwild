const { randomUUID } = require("node:crypto");
const { httpError } = require("./_gridwild-player-session");
const { invites } = require("../../js/gw-social-features");

const TABLE = "gridwild_party_links";
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

async function getLinkToken(db, partyId, rotate = false) {
  const row = { party_id: partyId };
  if (rotate) row.token = randomUUID();
  const { error } = await db.from(TABLE).upsert(row, {
    onConflict: "party_id",
    ignoreDuplicates: !rotate
  });
  if (error) throw error;
  const result = await db.from(TABLE).select("token").eq("party_id", partyId).single();
  if (result.error) throw result.error;
  return result.data.token;
}

async function checkLink(db, partyId, token) {
  const invalid = () => httpError(410, "This invitation is no longer valid. Ask for a new link.");
  if (!invites || !UUID.test(token)) throw invalid();
  const { data, error } = await db
    .from(TABLE)
    .select("party_id")
    .eq("party_id", partyId)
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw invalid();
}

module.exports = { getLinkToken, checkLink, UUID };
