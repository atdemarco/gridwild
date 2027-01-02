const { readPartyRoute } = require("./_trip-finds");
const { httpError } = require("./_gridwild-player-session");

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Call only after authentication and party membership checks. A cursor is
// a position in a particular party's history, never permission to read it.
async function readLiveRoute(db, player, party, sync) {
  if (sync?.v === 1 && party.status === "active" && process.env.GW_PARTY_ROUTE_SYNC !== "off") {
    const scoped = sync.party_id === party.id;
    const after = scoped && uuid.test(sync.after) ? sync.after : null;
    const since = scoped && !sync.after && Number.isSafeInteger(sync.since) && sync.since >= 0
      ? sync.since : null;
    const { data, error } = await db.rpc("gw_party_route_page", {
      p_player: player, p_party: party.id, p_since: since, p_after: after
    });
    if (error?.code === "PT403") throw httpError(403, "Join this party to access it.");
    if (error && error.code !== "PGRST202") throw error;
    if (!error && data?.route_sync?.party_id === party.id && Array.isArray(data.route)) return data;
  }
  // Compatible with older clients, a rolling migration and completed walks.
  return { route: await readPartyRoute(db, party.id) };
}

module.exports = { readLiveRoute };
