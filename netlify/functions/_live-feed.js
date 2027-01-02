// This hook runs only after get-player-interactions authenticates the account.
// A deployment with no Realtime setup keeps the existing polling contract.
const { hashToken } = require("./_gridwild-account-session");

async function liveFeed(db, body, env = process.env) {
  if (body.live_feed !== true || env.GW_LIVE_UPDATES !== "on") return null;
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  const url = env.SUPABASE_URL?.replace(/\/$/, "");
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key) ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) return null;
  try {
    const query = db.rpc("gw_open_live_feed", {
      p_player: body.player_id, p_token_hash: hashToken(body.session_token)
    });
    const { data, error } = await query.abortSignal(AbortSignal.timeout(2500));
    if (!error && /^gw-[a-f0-9-]{36}$/.test(data?.topic) &&
        Number.isInteger(data.ttl) && data.ttl > 15 && data.ttl <= 300)
      return { url, key, topic: data.topic, ttl: data.ttl };
  } catch {
    // An unavailable socket must never interrupt the inbox.
  }
  return null;
}

module.exports = { liveFeed };
