const { createClient } = require("@supabase/supabase-js");
const { randomUUID } = require("node:crypto");
const { authorizePlayerRequest, httpError } = require("./_gridwild-player-session");
const { normalize } = require("../../js/gw-vista-state");
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const invalid = () => {
  throw httpError(400, "Check the Vista details and try again.");
};
const text = (s, max) => (typeof s === "string" && s.length <= max ? s.trim() : invalid());
function id(s) {
  return typeof s === "string" && uuid.test(s) ? s : invalid();
}
function coordinate(n, max) {
  return Number.isFinite(n) && Math.abs(n) <= max ? n : invalid();
}
function jpeg(url) {
  if (typeof url !== "string" || url.length > 262167 || !url.startsWith("data:image/jpeg;base64,"))
    return null;
  const b = Buffer.from(url.slice(23), "base64");
  // Accept small, baseline JPEG previews with the expected canvas dimensions.
  if (b.length < 16 || b.readUInt16BE() !== 0xffd8 || b.readUInt16BE(b.length - 2) !== 0xffd9)
    return null;
  for (let i = 2; i + 10 < b.length && b[i] === 255; ) {
    const size = b.readUInt16BE(i + 2);
    if (size < 2 || i + size + 2 > b.length) break;
    if (b[i + 1] === 192)
      return b.readUInt16BE(i + 5) === 400 && b.readUInt16BE(i + 7) === 640 ? b : null;
    i += size + 2;
  }
  return null;
}

async function handle(db, player, body) {
  const action = body.action;
  const bucket = db.storage.from("gridwild-vistas");
  const rpc = async (op, p, name = "gridwild_vistas") => {
    const { data, error } = await db.rpc(name, { p_player: player, p_action: op, p });
    if (error) throw error;
    if (!data)
      throw httpError(404, "This Vista is unavailable or has changed. Refresh the gallery.");
    return data;
  };
  const share = (p) => rpc(action, p, "gridwild_vista_share");
  if (action === "snapshot") return share({ id: id(body.id) });
  async function download(path) {
    if (!path) return null;
    try {
      const { data } = await bucket.download(path);
      return data ? Buffer.from(await data.arrayBuffer()) : null;
    } catch {
      return null;
    }
  }
  async function remove(path) {
    if (!path) return;
    try {
      const { error } = await bucket.remove([path]);
      if (error) throw error;
    } catch {
      console.warn("Vista thumbnail cleanup pending", path);
    }
  }
  if (action === "images") {
    if (!Array.isArray(body.ids) || body.ids.length > 12) invalid();
    const { paths } = await rpc("images", { ids: body.ids.map(id) });
    const images = {};
    await Promise.all(
      Object.entries(paths).map(async ([key, path]) => {
        const data = await download(path);
        if (data) images[key] = "data:image/jpeg;base64," + data.toString("base64");
      })
    );
    return { images };
  }
  if (action === "get") return rpc("get", { id: id(body.id) });
  if (action === "list") {
    const scope = body.scope;
    if (!["mine", "bookmarks", "area", "nearby", "newest", "popular"].includes(scope)) invalid();
    const p = { scope, offset: Number.isSafeInteger(body.offset) ? body.offset : 0 };
    if (scope === "nearby")
      Object.assign(p, { lat: coordinate(body.lat, 90), lng: coordinate(body.lng, 180) });
    if (scope === "area")
      for (const k of ["west", "east", "north", "south"])
        p[k] = coordinate(body[k], k === "west" || k === "east" ? 180 : 90);
    const { items } = await rpc(action, p);
    return { items: items.slice(0, 12), more: items.length > 12 };
  }
  if (!player) throw httpError(403, "Log in to GridWild to save and manage Vistas.");
  if (action === "recipients") {
    const term = text(body.term, 64).replace(/^@/, "");
    if (term && term.length < 2) throw httpError(400, "Enter at least two characters.");
    return share({ term });
  }
  if (action === "revoke") return share({ id: id(body.id) });
  if (action === "mail" || action === "link") {
    const source = body.snapshot
      ? { snapshot: id(body.snapshot) }
      : { id: id(body.id), revision: text(body.revision, 50) };
    if (!source.snapshot && !Number.isFinite(Date.parse(source.revision))) invalid();
    if (action === "mail") source.recipient = id(body.recipient);
    const result = await share(source);
    if (result.error === "recipient") throw httpError(403, "This explorer is unavailable.");
    if (result.error === "limit") throw httpError(429, "Wait a minute before sending more Vistas.");
    return result;
  }
  if (action === "bookmark") return rpc(action, { id: id(body.id), active: body.active === true });
  if (action === "report")
    return rpc(action, { id: id(body.id), reason: text(body.reason, 500) || invalid() });
  const p = {};
  if (body.id || action === "delete") {
    p.id = id(body.id);
    p.revision = text(body.revision, 50);
    if (!Number.isFinite(Date.parse(p.revision))) invalid();
  }
  if (action === "delete") {
    const result = await rpc(action, p);
    await remove(result.removed);
    return { ok: true };
  }
  if (action !== "save") invalid();
  p.visibility = body.visibility === "public" ? "public" : "private";
  p.title = text(body.title, 90) || invalid();
  p.description = text(body.description, 800);
  let bytes;
  if (body.source) {
    if (p.id) invalid();
    p.source = id(body.source);
    const source = (await rpc("get", { id: p.source })).items[0];
    p.revision = source.updated_at;
    p.visibility = "private";
    p.view = source.view_state;
    p.auto = source.auto_description;
    p.place = source.place_name;
    if (source.preview)
      bytes = await download((await rpc("images", { ids: [p.source] })).paths[p.source]);
  } else if (p.id && body.refresh === true) {
    bytes = jpeg(body.image);
    if (!bytes) invalid();
  } else if (body.view || !p.id) {
    try {
      p.view = normalize(body.view);
    } catch {
      invalid();
    }
    p.place = text(body.place, 120);
    p.auto = text(body.auto, 800);
    bytes = jpeg(body.image);
  }
  if (p.view) p.path = null;
  if (bytes) {
    const path = player + "/" + randomUUID() + ".jpg";
    try {
      const result = await bucket.upload(path, bytes, {
        contentType: "image/jpeg",
        cacheControl: "0"
      });
      if (!result.error) p.path = path;
    } catch {
      /* A missing preview must not lose the composition. */
    }
  }
  if (body.refresh === true && !p.path)
    throw httpError(503, "Could not refresh the preview. Try again later.");
  let saved;
  try {
    saved = await rpc("save", p);
  } catch (error) {
    await remove(p.path);
    throw error;
  }
  await remove(saved.removed);
  return { items: saved.items };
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
    if (!err.statusCode) console.warn("Vistas request failed", err.code);
    return {
      statusCode: err.statusCode || 500,
      headers,
      body: JSON.stringify({
        error: err.statusCode ? err.message : "Could not load Vistas. Please try again."
      })
    };
  }
};
