const crypto = require("node:crypto");
const {
  configuration,
  requestAccount,
  seal,
  stateCookie,
  json,
  failure
} = require("./_inat-connection");

exports.handler = async (event) => {
  if (event.httpMethod === "GET") {
    return {
      statusCode: 302,
      headers: { Location: "/?inat=connect", "Cache-Control": "no-store" }
    };
  }
  try {
    const { body, playerId } = await requestAccount(event);
    const config = configuration();
    const android = body.return_to === "android";
    const state = (android ? "android." : "") + crypto.randomBytes(32).toString("base64url");
    const context = seal(
      { state, android, playerId, sessionToken: body.session_token, expiresAt: Date.now() + 600000 },
      "oauth-state"
    );
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: "write",
      state
    });
    const response = json(200, {
      authorize_url: `https://www.inaturalist.org/oauth/authorize?${params}`
    });
    response.headers = { ...response.headers, "Set-Cookie": stateCookie(context) };
    return response;
  } catch (error) {
    return failure(error);
  }
};
