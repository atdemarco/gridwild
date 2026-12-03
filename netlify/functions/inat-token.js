const { requestAccount, tokenForPlayer, json, failure } = require("./_inat-connection");

exports.handler = async (event) => {
  try {
    const { supabase, playerId } = await requestAccount(event);
    const result = await tokenForPlayer(supabase, playerId);
    return json(200, result ? { connected: true, ...result } : { connected: false });
  } catch (error) {
    return failure(error);
  }
};
