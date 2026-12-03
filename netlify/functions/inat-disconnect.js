const { TABLE, requestAccount, json, failure } = require("./_inat-connection");

exports.handler = async (event) => {
  try {
    const { supabase, playerId } = await requestAccount(event);
    const { error } = await supabase.from(TABLE).delete().eq("player_id", playerId);
    if (error) throw error;
    const response = json(200, { connected: false });
    response.headers = {
      ...response.headers,
      "Set-Cookie": "inat_oauth=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
    };
    return response;
  } catch (error) {
    return failure(error);
  }
};
