const { createClient } = require("@supabase/supabase-js");
const { requireAccountSession } = require("./_gridwild-account-session");
const { TABLE, isMissingOptionalTable } = require("./_draft-observation-mirror");
const { BUCKET, validBackup } = require("./_draft-photo-backup");
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const reply = (statusCode, body) => ({ statusCode, headers, body: JSON.stringify(body) });
exports.handler = async function (event) {
  try {
    if (event.httpMethod !== "POST") return reply(405, { error: "Method not allowed." });
    const body = JSON.parse(event.body || "{}"),
      playerId = body.player_id,
      draftId = String(body.draft_id || body.client_draft_id || "").trim();
    await requireAccountSession(supabase, { playerId, sessionToken: body.session_token });
    if (!draftId || draftId.length > 180) return reply(400, { error: "draft_id is required." });
    const existing = await supabase
      .from(TABLE)
      .select("*")
      .eq("player_id", playerId)
      .eq("client_draft_id", draftId)
      .maybeSingle();
    if (existing.error) throw existing.error;
    let row = existing.data;
    if (row && row.status !== "deleted" && body.remote_updated_at !== row.updated_at)
      return reply(409, {
        error: "The account draft changed elsewhere. Its copy and photos have been kept."
      });
    if (!row) {
      const inserted = await supabase
        .from(TABLE)
        .insert({
          player_id: playerId,
          client_draft_id: draftId,
          status: "deleted",
          photos: [],
          metadata: { deletedAt: new Date().toISOString() }
        })
        .select("*")
        .single();
      if (inserted.error?.code === "23505")
        return reply(409, { error: "The draft changed before deletion. Refresh before retrying." });
      if (inserted.error) throw inserted.error;
      row = inserted.data;
    } else if (row.status !== "deleted") {
      const marked = await supabase
        .from(TABLE)
        .update({ status: "deleted" })
        .eq("player_id", playerId)
        .eq("client_draft_id", draftId)
        .eq("updated_at", row.updated_at)
        .select("*")
        .maybeSingle();
      if (marked.error) throw marked.error;
      if (!marked.data)
        return reply(409, {
          error: "The draft changed before deletion. Its copy and photos have been kept."
        });
      row = marked.data;
    }
    const paths = (row.photos || [])
      .filter((photo) =>
        validBackup(photo.backup, playerId, draftId, photo.id, photo.contentSha256)
      )
      .map((photo) => photo.backup.path);
    if (paths.length) {
      const cleanup = await supabase.storage.from(BUCKET).remove(paths);
      if (cleanup.error)
        return reply(503, {
          error: "Private photo cleanup is pending. It will retry after reconnection."
        });
    }
    // Retain an opaque marker so stale devices cannot recreate this ID.
    const cleared = await supabase
      .from(TABLE)
      .update({
        status: "deleted",
        notes: "",
        location: null,
        suggested_id: null,
        observed_at: null,
        handoff: {},
        primary_photo_id: null,
        photos: (row.photos || []).map((photo) => ({
          id: photo.id,
          contentSha256: photo.contentSha256,
          backup: photo.backup
        })),
        metadata: { deletedAt: new Date().toISOString(), cleanupComplete: true }
      })
      .eq("player_id", playerId)
      .eq("client_draft_id", draftId)
      .eq("updated_at", row.updated_at);
    if (cleared.error) throw cleared.error;
    return reply(200, { ok: true });
  } catch (err) {
    if (isMissingOptionalTable(err)) return reply(200, { ok: true, unavailable: true });
    return reply(err.statusCode || 500, { error: err.message });
  }
};
