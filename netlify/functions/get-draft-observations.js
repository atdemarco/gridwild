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

    // A second device may still hold a previously synced version. Only
    // disclose completed links for this account and those specific drafts.
    if (Array.isArray(body.receipt_ids)) {
      const ids = body.receipt_ids.filter(id => typeof id === "string" && id.length <= 180).slice(0, 30);
      const {data, error} = await supabase.from(TABLE)
        .select("client_draft_id,client_updated_at,observed_at,handoff,metadata")
        .eq("player_id", playerId).eq("status", "deleted").in("client_draft_id", ids);
      if (error) throw error;
      const receipts = data.filter(r => r.metadata?.cleanupComplete && r.handoff?.inatObservationId)
        .map(r => ({
          id: r.client_draft_id, clientUpdatedAt: r.client_updated_at, observedAt: r.observed_at,
          gridwildPlayerId: playerId, inatObservationId: r.handoff.inatObservationId,
          inatUserId: r.handoff.inatUserId, uploadedAt: r.handoff.uploadedAt
        }));
      return {statusCode: 200, headers, body: JSON.stringify({receipts})};
    }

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
        uploadCleanup: true,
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
