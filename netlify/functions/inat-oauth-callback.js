const crypto = require("node:crypto");
const { requireAccountSession } = require("./_gridwild-account-session");
const { requireLinkedINatUser } = require("./_inat-authority");
const { httpError, parseRequestBody } = require("./_gridwild-player-session");
const {
  TABLE,
  INAT_WEB,
  STATE_COOKIE,
  PRIVATE_HEADERS,
  json,
  failure,
  configuration,
  cookie,
  stateCookie,
  seal,
  unseal,
  supabaseClient,
  inatJson,
  exchangeApiToken
} = require("./_inat-connection");

exports.handler = async (event) => {
  let location = "/?inat=connected";
  const returning = event.httpMethod === "POST";
  try {
    if (!returning && event.httpMethod !== "GET") throw httpError(405, "Method not allowed.");
    let query = event.queryStringParameters || {};
    // The external browser has no access to the app's HttpOnly state cookie.
    // It can only deliver a short-lived envelope back to the original WebView.
    if (!returning && /^android\.[\w-]{43}$/.test(query.state || "")) {
      const receipt = seal({
        state: query.state,
        code: String(query.code || "").slice(0, 1024),
        error: !!query.error,
        expiresAt: Date.now() + 120000
      }, "android-return");
      return {
        statusCode: 302,
        headers: { ...PRIVATE_HEADERS, Location: configuration().redirect.origin + "/open/#return=" + receipt },
        body: ""
      };
    }
    const context = unseal(cookie(event, STATE_COOKIE), "oauth-state");
    if (returning) {
      const body = parseRequestBody(event);
      const origin = event.headers?.origin || event.headers?.Origin;
      if (origin !== configuration().redirect.origin || !context.android ||
          body.player_id !== context.playerId || body.session_token !== context.sessionToken)
        throw httpError(403, "Return to the GridWild account that started this request.");
      query = unseal(body.receipt, "android-return");
      if (!(query.expiresAt > Date.now())) throw httpError(400, "Return link expired. Connect again.");
    } else if (context.android) {
      throw httpError(400, "Finish connecting in the GridWild app.");
    }
    const expected = Buffer.from(String(context.state || ""));
    const received = Buffer.from(String(query.state || ""));
    if (
      !expected.length ||
      expected.length !== received.length ||
      !crypto.timingSafeEqual(expected, received) ||
      !(context.expiresAt > Date.now())
    ) {
      throw httpError(400, "The connection request expired. Please try again.");
    }
    if (query.error) throw httpError(400, "iNaturalist authorization was declined.");
    if (!query.code) throw httpError(400, "iNaturalist did not return an authorization code.");
    const supabase = supabaseClient();
    await requireAccountSession(supabase, {
      playerId: context.playerId,
      sessionToken: context.sessionToken
    });
    const config = configuration();
    const token = await inatJson(`${INAT_WEB}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code: query.code,
        grant_type: "authorization_code",
        redirect_uri: config.redirectUri
      }).toString()
    });
    if (!token?.access_token)
      throw httpError(401, "iNaturalist authorization failed. Please try again.");
    const identity = await exchangeApiToken(token.access_token);
    await requireLinkedINatUser(
      supabase,
      { headers: { "x-gridwild-inat-token": identity.api_token } },
      context.playerId,
      { apiToken: identity.api_token, user: identity.user }
    );
    const expiresIn = Number(token.expires_in);
    const { error } = await supabase.from(TABLE).upsert(
      {
        player_id: context.playerId,
        inat_user_id: identity.user.id,
        inat_login: identity.user.login,
        oauth_token_encrypted: seal(
          { playerId: context.playerId, accessToken: token.access_token },
          "oauth-token"
        ),
        oauth_expires_at:
          expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
        updated_at: new Date().toISOString()
      },
      { onConflict: "player_id" }
    );
    if (error) throw httpError(503, "Could not save the iNaturalist connection. Please try again.");
    if (returning) {
      const result = json(200, { connected: true });
      result.headers = { ...result.headers, "Set-Cookie": stateCookie("", 0) };
      return result;
    }
  } catch (error) {
    if (returning) return failure(error);
    const message =
      error.statusCode && error.statusCode < 500
        ? error.message
        : "Could not connect iNaturalist. Please try again.";
    location = `/?inat=error&message=${encodeURIComponent(message)}`;
  }
  return {
    statusCode: 302,
    headers: { ...PRIVATE_HEADERS, Location: location },
    multiValueHeaders: {
      "Set-Cookie": [
        stateCookie("", 0),
        "inat_oauth=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
      ]
    },
    body: ""
  };
};
