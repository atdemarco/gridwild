const { createClient } = require("@supabase/supabase-js");
const { authorizePlayerRequest, httpError } = require("./_gridwild-player-session");

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

async function handle(db, player, body) {
  const { action } = body;
  if (!["get", "share", "mine", "revoke"].includes(action)) {
    throw httpError(400, "Unknown Wildlist action.");
  }
  if (action !== "get" && !player) throw httpError(403, "Sign in to manage Wildlist links.");

  // Never forward the local collection, draft photos, notes or coordinates.
  const p = {};
  if (action === "share") {
    const { title, ids } = body;
    if (typeof title !== "string" || !title.trim() || title.length > 120 ||
        !Array.isArray(ids) || !ids.length || ids.length > 200 ||
        !ids.every(id => Number.isSafeInteger(id) && id > 0)) {
      throw httpError(400, "Check the Wildlist title and observation IDs.");
    }
    p.title = title.trim();
    p.ids = [...new Set(ids)];
  } else if (action !== "mine") {
    if (typeof body.token !== "string" || !uuid.test(body.token)) {
      throw httpError(400, "Invalid Wildlist link.");
    }
    p.token = body.token;
  }
  const { data, error } = await db.rpc("gridwild_wildlist_share", {
    p_player: player, p_action: action, p
  });
  if (error) throw error;
  if (!data || data.removed === false) throw httpError(404, "This Wildlist link is unavailable.");
  return data;
}

exports.handle = handle;
exports.handler = async (event) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "private, no-store" };
  try {
    if (event.httpMethod !== "POST") throw httpError(405, "POST required.");
    const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const body = JSON.parse(event.body || "{}");
    const session = await authorizePlayerRequest(db, event, { body });
    const data = await handle(db, session.type === "account" ? session.playerId : null, body);
    return { statusCode: 200, headers, body: JSON.stringify(data) };
  } catch (err) {
    if (!err.statusCode) console.warn("Wildlist request failed", err.code);
    return {
      statusCode: err.statusCode || 500,
      headers,
      body: JSON.stringify({
        error: err.statusCode ? err.message : "Could not load Wildlist links. Please try again."
      })
    };
  }
};
