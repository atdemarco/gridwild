const { createClient } = require("@supabase/supabase-js");
const { friends } = require("../../js/gw-social-features");
const { accountTableHint, requireAccountSession } = require("./_gridwild-account-session");
const { liveFeed } = require("./_live-feed");
const {
  BLOCKS_TABLE,
  INTERACTIONS_TABLE,
  decorateInteraction,
  fetchPartiesById,
  fetchPlayersById,
  interactionTableHint
} = require("./_player-interactions");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

function tableHint(err) {
  return interactionTableHint({ message: accountTableHint(err) });
}

function isExpired(row) {
  const expiresAt = Date.parse(row?.expires_at || "");
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
}

async function markExpired(rows = []) {
  const expiredIds = rows.filter(isExpired).map((row) => row.id);
  if (!expiredIds.length) return;

  const { error } = await supabase
    .from(INTERACTIONS_TABLE)
    .update({
      status: "expired",
      updated_at: new Date().toISOString()
    })
    .in("id", expiredIds);

  if (error) throw error;
}

exports.handler = async function (event) {
  try {
    const body = JSON.parse(event.body || "{}");
    const playerId = body.player_id || null;

    await requireAccountSession(supabase, {
      playerId,
      sessionToken: body.session_token
    });

    const seen = Array.isArray(body.seen_messages) ? body.seen_messages.slice(0, 64).filter(
      id => typeof id === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)
    ) : [];
    const [
      pendingResult,
      declinedSentResult,
      conversationsSentResult,
      conversationsReceivedResult,
      blocksResult,
      unreadResult,
      live
    ] = await Promise.all([
      supabase
        .from(INTERACTIONS_TABLE)
        .select("*")
        .eq("recipient_player_id", playerId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from(INTERACTIONS_TABLE)
        .select("*")
        .eq("sender_player_id", playerId)
        .eq("status", "declined")
        .order("updated_at", { ascending: false })
        .limit(10),
      supabase
        .from(INTERACTIONS_TABLE)
        .select("*")
        .eq("type", "chat_request")
        .eq("status", "accepted")
        .eq("sender_player_id", playerId)
        .order("updated_at", { ascending: false })
        .limit(30),
      supabase
        .from(INTERACTIONS_TABLE)
        .select("*")
        .eq("type", "chat_request")
        .eq("status", "accepted")
        .eq("recipient_player_id", playerId)
        .order("updated_at", { ascending: false })
        .limit(30),
      supabase
        .from(BLOCKS_TABLE)
        .select("*")
        .eq("blocker_player_id", playerId)
        .order("created_at", { ascending: false }),
      supabase.rpc("gw_chat_unread", { p_player: playerId, p_seen: seen }),
      liveFeed(supabase, body)
    ]);

    [
      pendingResult,
      declinedSentResult,
      conversationsSentResult,
      conversationsReceivedResult,
      blocksResult
    ].forEach((result) => {
      if (result.error) throw result.error;
    });

    const pendingRows = pendingResult.data || [];
    await markExpired(pendingRows);

    const enabled = (row) => friends || row.type !== "friend_request";
    const activePendingRows = pendingRows.filter((row) => !isExpired(row) && enabled(row));
    const declinedRows = (declinedSentResult.data || []).filter(enabled);
    const conversationRows = [
      ...(conversationsSentResult.data || []),
      ...(conversationsReceivedResult.data || [])
    ].sort(
      (a, b) =>
        Date.parse(b.updated_at || b.created_at || "") -
        Date.parse(a.updated_at || a.created_at || "")
    );
    const blockRows = blocksResult.data || [];
    // Keep the existing inbox usable during a rolling migration.
    const unread = unreadResult.data || [];
    if (unreadResult.error && unreadResult.error.code !== "PGRST202")
      console.warn("Chat reminders unavailable", unreadResult.error.code);

    const allRows = [...activePendingRows, ...declinedRows, ...conversationRows];
    const playerIds = [
      ...unread.map(row => row.sender_player_id),
      ...allRows.flatMap((row) => [row.sender_player_id, row.recipient_player_id]),
      ...blockRows.map((row) => row.blocked_player_id)
    ];
    const partyIds = allRows.map((row) => row.party_id).filter(Boolean);
    partyIds.push(...unread.filter(row => row.room_type === "party").map(row => row.room_id));
    const [playersById, partiesById] = await Promise.all([
      fetchPlayersById(supabase, playerIds),
      fetchPartiesById(supabase, partyIds)
    ]);
    const maps = { playersById, partiesById };

    return {
      statusCode: 200,
      headers: { "Cache-Control": "private, no-store" },
      body: JSON.stringify({
        live: body.live_feed === true ? live : undefined,
        unread_chats: unreadResult.error ? undefined : unread.map(row => ({
          ...row,
          sender_name: playersById.get(row.sender_player_id)?.display_name,
          party_name: row.room_type === "party" ? partiesById.get(row.room_id)?.name : undefined
        })),
        notifications: [
          ...activePendingRows.map((row) => decorateInteraction(row, maps, playerId)),
          ...declinedRows.map((row) => decorateInteraction(row, maps, playerId))
        ],
        conversations: conversationRows.map((row) => decorateInteraction(row, maps, playerId)),
        blocks: blockRows.map((row) => ({
          ...row,
          blocked_player: playersById.get(String(row.blocked_player_id)) || null
        }))
      })
    };
  } catch (err) {
    return {
      statusCode: err.statusCode || 500,
      body: JSON.stringify({ error: tableHint(err) })
    };
  }
};
