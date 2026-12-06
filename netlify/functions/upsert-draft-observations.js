const { createClient } = require("@supabase/supabase-js");
const { requireAccountSession } = require("./_gridwild-account-session");
const { httpError } = require("./_gridwild-player-session");
const { BUCKET, validBackup } = require("./_draft-photo-backup");
const draftContent = (row) =>
  stableJson([
    row.status,
    Date.parse(row.observed_at || ""),
    row.location,
    row.notes,
    row.captive_cultivated,
    row.suggested_id,
    row.primary_photo_id,
    row.handoff,
    Date.parse(row.client_updated_at || ""),
    (row.photos || []).map((photo) => [
      photo.id,
      photo.name,
      photo.kind,
      photo.sourcePhotoId,
      photo.role,
      photo.transforms,
      photo.contentSha256
    ])
  ]);
const {
  MAX_DRAFTS_PER_SYNC,
  stableJson,
  TABLE,
  cleanDraftMirror,
  isMissingOptionalTable,
  rowToClientDraft
} = require("./_draft-observation-mirror");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

exports.handler = async function (event) {
  try {
    if (event.httpMethod !== "POST") {
      return { statusCode: 405, headers, body: JSON.stringify({ error: "Method not allowed." }) };
    }

    const body = JSON.parse(event.body || "{}");
    const playerId = body.player_id || null;

    await requireAccountSession(supabase, {
      playerId,
      sessionToken: body.session_token
    });

    const incoming = Array.isArray(body.drafts) ? body.drafts : [];
    const rows = incoming
      .slice(0, MAX_DRAFTS_PER_SYNC)
      .map((draft) => cleanDraftMirror(draft, playerId))
      .filter(Boolean);

    if (!rows.length) {
      return { statusCode: 200, headers, body: JSON.stringify({ drafts: [] }) };
    }

    const data = [];
    let error = null;
    for (const row of rows) {
      const existing = await supabase
        .from(TABLE)
        .select("*")
        .eq("player_id", playerId)
        .eq("client_draft_id", row.client_draft_id)
        .maybeSingle();
      if (existing.error) {
        error = existing.error;
        break;
      }
      const raw = incoming.find(
        (item) =>
          String(item.id || item.clientDraftId || item.client_draft_id) === row.client_draft_id
      );
      if (existing.data) {
        const current = existing.data,
          base = raw?.serverMirror?.remoteUpdatedAt || raw?.baseRemoteUpdatedAt;
        if (current.status === "deleted")
          throw httpError(
            409,
            "This account draft was deleted. Keep the device version as a separate draft to recover it."
          );
        // No timestamp guessing: a device must first read the version it intends to replace.
        if (base !== current.updated_at && draftContent(row) === draftContent(current)) {
          data.push(current);
          continue;
        }
        if (base !== current.updated_at)
          throw httpError(
            409,
            "A newer account copy exists. Refresh your drafts before backing up; your local changes have been kept."
          );
        row.photos = row.photos.map((photo) => {
          const prior = (current.photos || []).find((item) => item.id === photo.id);
          return prior?.contentSha256 && prior.contentSha256 === photo.contentSha256 && prior.backup
            ? { ...photo, backup: prior.backup }
            : photo;
        });
        const result = await supabase
          .from(TABLE)
          .update(row)
          .eq("player_id", playerId)
          .eq("client_draft_id", row.client_draft_id)
          .eq("updated_at", current.updated_at)
          .select("*")
          .maybeSingle();
        if (result.error) {
          error = result.error;
          break;
        }
        if (!result.data)
          throw httpError(
            409,
            "The account draft changed while saving. Your local changes have been kept."
          );
        data.push(result.data);
        const obsolete = (current.photos || [])
          .filter(
            (photo) =>
              validBackup(
                photo.backup,
                playerId,
                row.client_draft_id,
                photo.id,
                photo.contentSha256
              ) && !row.photos.some((next) => next.backup?.path === photo.backup.path)
          )
          .map((photo) => photo.backup.path);
        if (obsolete.length) await supabase.storage.from(BUCKET).remove(obsolete);
      } else {
        if (raw?.serverMirror?.remoteUpdatedAt || raw?.baseRemoteUpdatedAt)
          throw httpError(
            409,
            "This account draft is no longer available. Keep the device version as a separate draft."
          );
        const result = await supabase.from(TABLE).insert(row).select("*").single();
        if (result.error?.code === "23505")
          throw httpError(
            409,
            "Another device saved this draft first. Your local changes have been kept."
          );
        if (result.error) {
          error = result.error;
          break;
        }
        data.push(result.data);
      }
    }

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

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ drafts: (data || []).map(rowToClientDraft) })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};
