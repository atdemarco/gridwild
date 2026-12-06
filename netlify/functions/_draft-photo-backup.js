const crypto = require("node:crypto");
const { httpError } = require("./_gridwild-player-session");
const { TABLE, rowToClientDraft } = require("./_draft-observation-mirror");
const BUCKET = "gridwild-draft-photos";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MIME_EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");

function photoPath(playerId, draftId, photoId, sha256, mimeType) {
  if (!/^[a-f0-9]{64}$/.test(sha256 || "") || !MIME_EXTENSIONS[mimeType])
    throw httpError(400, "Invalid draft photo metadata.");
  return `${playerId}/${hash(draftId)}/${hash(photoId)}/${sha256}.${MIME_EXTENSIONS[mimeType]}`;
}
function validBackup(backup, playerId, draftId, photoId, sha256) {
  if (!backup || backup.sha256 !== sha256) return false;
  try {
    return (
      backup.path === photoPath(playerId, draftId, photoId, sha256, backup.mimeType) &&
      Number.isSafeInteger(backup.byteLength) &&
      backup.byteLength > 0 &&
      backup.byteLength <= MAX_PHOTO_BYTES
    );
  } catch {
    return false;
  }
}
async function getDraft(db, playerId, draftId) {
  const result = await db
    .from(TABLE)
    .select("*")
    .eq("player_id", playerId)
    .eq("client_draft_id", draftId)
    .maybeSingle();
  if (result.error) throw result.error;
  if (!result.data || result.data.status === "deleted")
    throw httpError(404, "This draft is not available in your account.");
  return result.data;
}
async function handlePhoto(db, playerId, body) {
  const draftId = String(body.draft_id || ""),
    photoId = String(body.photo_id || "");
  if (!draftId || draftId.length > 180 || !photoId || photoId.length > 160)
    throw httpError(400, "A draft and photo are required.");
  const row = await getDraft(db, playerId, draftId),
    photo = (row.photos || []).find((item) => item.id === photoId);
  if (!photo) throw httpError(404, "This photo is not available in your draft.");
  const bucket = db.storage.from(BUCKET);
  if (body.action === "download") {
    if (!validBackup(photo.backup, playerId, draftId, photoId, photo.contentSha256))
      throw httpError(404, "This draft photo has not finished backing up yet.");
    const result = await bucket.createSignedUrl(photo.backup.path, 120);
    if (result.error) throw result.error;
    return { downloadUrl: result.data.signedUrl, backup: photo.backup, expiresIn: 120 };
  }
  const sha256 = String(body.sha256 || ""),
    mimeType = String(body.mime_type || ""),
    byteLength = Number(body.byte_length);
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0 || byteLength > MAX_PHOTO_BYTES)
    throw httpError(400, "Draft photos must be between 1 byte and 5 MB.");
  if (photo.contentSha256 !== sha256)
    throw httpError(409, "This photo changed. Save the latest draft before retrying its backup.");
  const path = photoPath(playerId, draftId, photoId, sha256, mimeType);
  const info = await bucket.info(path);
  const exists = !info.error;
  if (info.error && !["404", "400"].includes(String(info.error.statusCode || info.error.status)))
    throw info.error;
  if (exists && Number(info.data.size ?? info.data.metadata?.size) !== byteLength)
    throw httpError(409, "The stored photo size does not match. Your local photo has been kept.");
  if (body.action === "prepare") {
    if (exists) return { uploaded: true };
    const signed = await bucket.createSignedUploadUrl(path);
    if (signed.error) throw signed.error;
    return { uploadUrl: signed.data.signedUrl, uploaded: false };
  }
  if (body.action !== "complete") throw httpError(400, "Unknown photo backup action.");
  if (!exists) throw httpError(409, "The photo upload is not complete. Retry its backup.");
  const backup = { path, sha256, byteLength, mimeType, backedUpAt: new Date().toISOString() };
  let current = row;
  for (let attempt = 0; attempt < 3; attempt++) {
    const currentPhoto = (current.photos || []).find((item) => item.id === photoId);
    if (currentPhoto?.contentSha256 !== sha256)
      throw httpError(
        409,
        "The draft changed while its photo was backing up. Your local photo has been kept."
      );
    const photos = current.photos.map((item) => (item.id === photoId ? { ...item, backup } : item));
    const updated = await db
      .from(TABLE)
      .update({ photos })
      .eq("player_id", playerId)
      .eq("client_draft_id", draftId)
      .eq("updated_at", current.updated_at)
      .select("*")
      .maybeSingle();
    if (updated.error) throw updated.error;
    if (updated.data) return { draft: rowToClientDraft(updated.data) };
    current = await getDraft(db, playerId, draftId);
  }
  throw httpError(409, "The draft changed elsewhere. Retry backup after reopening it.");
}
module.exports = { BUCKET, MAX_PHOTO_BYTES, photoPath, validBackup, handlePhoto };
