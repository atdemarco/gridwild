const { createClient } = require("@supabase/supabase-js");
const { requireAccountSession } = require("./_gridwild-account-session");
const { TABLE, isMissingOptionalTable, rowToClientDraft } = require("./_draft-observation-mirror");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== "POST") {
      return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed." }) };
    }

    const body = JSON.parse(event.body || "{}");
    const playerId = body.player_id || null;
    const offset = Math.max(0, Math.min(100000, Math.trunc(Number(body.offset) || 0)));

    await requireAccountSession(supabase, {
      playerId,
      sessionToken: body.session_token
    });

    const { data, error } = await supabase
      .from(TABLE)
      .select("*")
      .eq("player_id", playerId)
      .neq("status", "deleted")
      .order("client_updated_at", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false })
      .order("client_draft_id", { ascending: true })
      .range(offset, offset + 19);

    if (error) {
      if (isMissingOptionalTable(error)) {
        return {
          statusCode: 200,
          headers,
          body: JSON.stringify({ drafts: [], unavailable: true })
        };
      }
      throw error;
    }

    const drafts = [];
    let bytes = 0;
    for (const row of data || []) {
      const draft = rowToClientDraft(row),
        size = Buffer.byteLength(JSON.stringify(draft));
      if (drafts.length && bytes + size > 3 * 1024 * 1024) break;
      drafts.push(draft);
      bytes += size;
    }
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        drafts,
        hasMore: (data || []).length === 20 || drafts.length < (data || []).length,
        nextOffset: offset + drafts.length
      })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};
