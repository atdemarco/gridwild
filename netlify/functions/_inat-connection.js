const crypto = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");
const { requireAccountSession } = require("./_gridwild-account-session");
const { httpError, parseRequestBody } = require("./_gridwild-player-session");

const TABLE = "gridwild_inat_connections";
const INAT_WEB = "https://www.inaturalist.org";
const INAT_API = "https://api.inaturalist.org/v1";
const STATE_COOKIE = "gw_inat_connect";
const PRIVATE_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer"
};

function supabaseClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function configuration() {
  const clientId = process.env.INAT_CLIENT_ID;
  const clientSecret = process.env.INAT_CLIENT_SECRET;
  const redirectUri = process.env.INAT_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri)
    throw httpError(503, "iNaturalist connection is not configured yet.");
  const redirect = new URL(redirectUri);
  const local = ["localhost", "127.0.0.1"].includes(redirect.hostname);
  if (redirect.protocol !== "https:" && !(local && redirect.protocol === "http:")) {
    throw httpError(503, "The iNaturalist callback must use HTTPS.");
  }
  return { clientId, clientSecret, redirectUri, redirect };
}

function encryptionKey() {
  const secret = process.env.INAT_TOKEN_ENCRYPTION_KEY || configuration().clientSecret;
  return crypto
    .createHash("sha256")
    .update(`GridWild iNaturalist credentials v1\0${secret}`)
    .digest();
}

function seal(value, purpose) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(purpose));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url")
  ].join(".");
}

function unseal(value, purpose) {
  try {
    const [version, iv, tag, encrypted, extra] = String(value || "").split(".");
    if (version !== "v1" || !iv || !tag || !encrypted || extra) throw new Error("Invalid envelope");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      encryptionKey(),
      Buffer.from(iv, "base64url")
    );
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(encrypted, "base64url")),
      decipher.final()
    ]);
    return JSON.parse(plaintext.toString("utf8"));
  } catch {
    throw httpError(401, "Please connect iNaturalist again.");
  }
}

function header(event, name) {
  const entry = Object.entries(event?.headers || {}).find(([key]) => key.toLowerCase() === name);
  return entry ? String(entry[1] || "") : "";
}

function cookie(event, name) {
  const match = header(event, "cookie").match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? match[1] : "";
}

function stateCookie(value, maxAge = 600) {
  const secure = configuration().redirect.protocol === "https:" ? "; Secure" : "";
  return `${STATE_COOKIE}=${value}; Path=/.netlify/functions/inat-oauth-callback; HttpOnly${secure}; SameSite=Lax; Max-Age=${maxAge}`;
}

function json(statusCode, data) {
  return { statusCode, headers: PRIVATE_HEADERS, body: JSON.stringify(data) };
}

function failure(error) {
  const status = error.statusCode || 500;
  return json(status, {
    error:
      status >= 500
        ? "iNaturalist connection is temporarily unavailable. Please try again."
        : error.message
  });
}

async function requestAccount(event) {
  if (event.httpMethod !== "POST") throw httpError(405, "Method not allowed.");
  const origin = header(event, "origin");
  if (origin && origin !== configuration().redirect.origin) {
    throw httpError(403, "Open GridWild at its configured address to connect iNaturalist.");
  }
  const body = parseRequestBody(event);
  const supabase = supabaseClient();
  const account = await requireAccountSession(supabase, {
    playerId: body.player_id,
    sessionToken: body.session_token
  });
  return { body, account, supabase, playerId: account.player_id };
}

async function inatJson(url, options = {}) {
  const response = await fetch(url, { ...options, signal: globalThis.AbortSignal.timeout(12000) });
  if (!response.ok) {
    if ([401, 403].includes(response.status))
      throw httpError(401, "Please connect iNaturalist again.");
    if (response.status === 429)
      throw httpError(429, "iNaturalist is busy. Wait a minute and try again.");
    throw httpError(502, "iNaturalist could not complete the request. Please try again.");
  }
  return response.json();
}

async function exchangeApiToken(oauthToken) {
  const data = await inatJson(`${INAT_WEB}/users/api_token`, {
    headers: { Authorization: `Bearer ${oauthToken}` }
  });
  if (!data?.api_token) throw httpError(401, "Please connect iNaturalist again.");
  const profile = await inatJson(`${INAT_API}/users/me`, {
    headers: { Authorization: `Bearer ${data.api_token}` }
  });
  const user = profile?.results?.[0] || profile;
  if (!Number.isSafeInteger(user?.id) || user.id <= 0 || !user.login)
    throw httpError(401, "Could not verify the connected iNaturalist account.");
  let expiresAt = Date.now() + 23 * 60 * 60 * 1000;
  try {
    const claims = JSON.parse(
      Buffer.from(data.api_token.split(".")[1], "base64url").toString("utf8")
    );
    if (Number.isFinite(claims.exp)) expiresAt = Math.min(expiresAt, claims.exp * 1000);
  } catch {
    // The provider verifies the token; decoding is only for cache expiration.
  }
  return {
    api_token: data.api_token,
    expires_at: new Date(expiresAt).toISOString(),
    user: { id: user.id, login: user.login, icon_url: user.icon_url || null }
  };
}

async function savedConnection(supabase, playerId) {
  const { data, error } = await supabase
    .from(TABLE)
    .select("*")
    .eq("player_id", playerId)
    .maybeSingle();
  if (error) throw httpError(503, "iNaturalist connection storage is unavailable.");
  return data;
}

async function tokenForPlayer(supabase, playerId) {
  const connection = await savedConnection(supabase, playerId);
  if (!connection) return null;
  if (connection.oauth_expires_at && Date.parse(connection.oauth_expires_at) <= Date.now())
    throw httpError(401, "Please connect iNaturalist again.");
  const credential = unseal(connection.oauth_token_encrypted, "oauth-token");
  if (credential.playerId !== playerId) throw httpError(401, "Please connect iNaturalist again.");
  const result = await exchangeApiToken(credential.accessToken);
  if (Number(result.user.id) !== Number(connection.inat_user_id))
    throw httpError(401, "The connected iNaturalist account could not be verified.");
  return result;
}

module.exports = {
  TABLE,
  INAT_WEB,
  STATE_COOKIE,
  PRIVATE_HEADERS,
  configuration,
  cookie,
  stateCookie,
  seal,
  unseal,
  json,
  failure,
  requestAccount,
  supabaseClient,
  inatJson,
  exchangeApiToken,
  savedConnection,
  tokenForPlayer
};
