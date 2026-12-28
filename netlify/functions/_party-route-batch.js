const { createHash } = require("node:crypto");
const { httpError } = require("./_gridwild-player-session");
const { partyStartMs, partyEndMs } = require("./_party-duration");
const { requirePartyAccess } = require("./_party-access");

// The old outbox identifies a GPS fix by player, party and capture millisecond.
// Give both the native batch and a replay from the HUD the same database key.
// Nothing supplied by a client can overwrite an existing route row.
function pointId(player, party, time) {
  const hash = createHash("sha256").update("gridwild:walk:" + player + ":" + party + ":" + time)
    .digest("hex");
  return [hash.slice(0,8), hash.slice(8,12), "8"+hash.slice(13,16),
    "a"+hash.slice(17,20), hash.slice(20,32)].join("-");
}

async function saveBatch(db, body, now = Date.now(), account = false) {
  const { player_id: player, party_id: partyId, background_points: points } = body;
  const walk = body.walk_id;
  if (walk != null && (typeof walk !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(walk)))
    throw httpError(400, "Invalid walk.");
  if (body.close_walk === true && account && walk) {
    const { error } = await db.rpc("gw_walk_marker", {
      p_player: player, p_party: partyId, p_walk: walk, p_point: null
    });
    if (error) throw error;
    return { closed: true };
  }
  // The HUD can drain its whole bounded outbox. Keep locked-phone transfers
  // small, including their receipts, and never publish a HUD replay as live.
  const hud = body.hud_batch === true && !walk;
  const limit = hud ? 1200 : 100;
  if (!player || !partyId || !Array.isArray(points) || !points.length || points.length > limit)
    throw httpError(400, "Invalid route batch.");
  const times = new Set();
  for (const p of points) {
    if (!Number.isSafeInteger(p?.time) || p.time <= 0 || p.time > now + 60000 ||
        times.has(p.time) || !Number.isFinite(p.lat) || Math.abs(p.lat) > 90 ||
        !Number.isFinite(p.lng) || Math.abs(p.lng) > 180 ||
        (!(hud && p.accuracy === null) &&
          (!Number.isFinite(p.accuracy) || p.accuracy <= 0 || p.accuracy > 60)))
      throw httpError(400, "Invalid route point.");
    times.add(p.time);
  }

  const { party, membership } = await requirePartyAccess(db, { partyId, playerId: player });
  const ended = party.status === "ended";
  // A running service must still belong to this active party. Historical HUD
  // outbox replays can finish an earlier route, but never publish a marker.
  if (walk && !ended) {
    const { data, error } = await db.from("player_state").select("active_party_id")
      .eq("player_id", player).maybeSingle();
    if (error) throw error;
    if (data?.active_party_id !== party.id ||
        (Number.isSafeInteger(body.walk_started) && body.walk_started + 5000 < Date.parse(membership.joined_at)))
      throw httpError(403, "Walk no longer active.");
  }
  const start = Math.max(partyStartMs(party) ?? 0, Date.parse(membership.joined_at) || 0);
  const actualEnd = Date.parse(party.ended_at);
  if (ended && !Number.isFinite(actualEnd)) throw httpError(409, "Waiting for party end time.");
  const end = Math.min(partyEndMs(party) ?? Infinity, Number.isFinite(actualEnd) ? actualEnd : Infinity);
  const rows = points.filter(p => p.time >= start && p.time <= end).map(p => ({
    id: pointId(membership.player_id, party.id, p.time),
    player_id: membership.player_id, party_id: party.id,
    lat: p.lat, lng: p.lng, accuracy_meters: p.accuracy, created_at: new Date(p.time).toISOString()
  }));
  if (rows.length) {
    const { error } = await db.from("party_route_points")
      .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (error) throw error;
    if (account && walk && !ended && body.party_marker === true) {
      const latest = rows.reduce((best, row) => {
        const time = Date.parse(row.created_at);
        return time <= now && time > now - 240000 && (!best || row.created_at > best.created_at)
          ? row : best;
      }, null);
      if (latest) {
        // A marker failure must never cause a committed route to be resent.
        try {
          const result = await db.rpc("gw_walk_marker", {
            p_player: player, p_party: partyId, p_walk: walk, p_point: latest.id
          });
          if (result.error) throw result.error;
        } catch { console.warn("Party walk marker unavailable"); }
      }
    }
  }
  // Only acknowledge after the whole write. Out-of-window positions are terminal.
  return { processed: points.length, through: points[points.length - 1].time,
    accepted: rows.map(row => ({ id: row.id, time: Date.parse(row.created_at) })), ended };
}

module.exports = { saveBatch };
