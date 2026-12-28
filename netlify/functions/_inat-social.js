const { configuration, inatJson, tokenForPlayer } = require("./_inat-connection");
const { httpError } = require("./_gridwild-player-session");

const API = "https://api.inaturalist.org/v2";

async function connectedAccount(db, playerId) {
  const auth = await tokenForPlayer(db, playerId);
  if (!auth) throw httpError(403, "Link iNaturalist first.");
  return auth;
}

async function findNaturalists(db, viewer, following, query) {
  // Public username autocomplete needs no account grant. Only fetch a user's
  // private following list with the OAuth identity verified for this player.
  const auth = following ? await connectedAccount(db, viewer) : null;
  const url = new URL(API + (following ? "/relationships" : "/users/autocomplete"));
  if (following) {
    url.searchParams.set("following", "yes");
    url.searchParams.set("fields", "(following:!t,friend_user:(id:!t,login:!t))");
  } else {
    url.searchParams.set("per_page", "20");
    url.searchParams.set("fields", "id,login");
  }
  if (query) url.searchParams.set("q", query);
  const data = await inatJson(
    url,
    auth ? { headers: { Authorization: "Bearer " + auth.api_token } } : {}
  );
  const users = new Map();
  for (const row of data.results || []) {
    const user = following ? row.friend_user : row;
    if (row.following === false || !user?.login || !Number.isSafeInteger(user.id)) continue;
    if (user.id !== auth?.user.id) users.set(user.id, user.login);
  }
  return users;
}

async function sendInvitation(db, viewer, party, body) {
  const recipient = body.inat_id;
  const note = String(body.note || "").trim();
  if (!note || note.length > 500 || body.confirmed !== true)
    throw httpError(400, "Review and confirm your message first.");
  const auth = await connectedAccount(db, viewer);
  if (body.sender_inat_id !== auth.user.id)
    throw httpError(409, "Your iNaturalist account changed. Reopen Invite to start again.");
  if (auth.user.id === recipient) throw httpError(400, "Choose another naturalist.");
  const link = new URL("/open/", configuration().redirect.origin);
  link.searchParams.set("party", party.id);
  link.hash = "invite=" + body.invite_token;
  // Older installed clients may still show the original homepage link.
  if (body.reviewed_link === link.origin + "/" + link.search + link.hash) link.pathname = "/";
  if (body.reviewed_link !== link.href)
    throw httpError(
      409,
      "Open GridWild at its configured iNaturalist address to message this person."
    );
  const { data, error } = await db.rpc("reserve_party_message", {
    viewer,
    party: party.id,
    target: recipient,
    link_token: body.invite_token
  });
  if (error) throw error;
  if (data === "duplicate")
    throw httpError(409, "An invitation was already attempted for this person.");
  if (data === "limited") throw httpError(429, "Invitation limit reached. Try again later.");
  if (data !== "reserved")
    throw httpError(409, "The link changed. Reopen Invite and review it again.");

  // Never retry a write after an ambiguous timeout, even when the app wakes up.
  let response;
  try {
    response = await fetch(API + "/messages", {
      method: "POST",
      signal: globalThis.AbortSignal.timeout(12000),
      headers: { Authorization: "Bearer " + auth.api_token, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          to_user_id: recipient,
          subject: "GridWild Field Party invitation",
          body: note + "\n\nJoin the Field Party on GridWild\n" + link.href
        }
      })
    });
  } catch {
    throw httpError(504, "Delivery is uncertain. Check your iNaturalist sent messages.");
  }
  if (response.ok) return { sent: true };
  if (response.status >= 500 || response.status === 408)
    throw httpError(502, "Delivery is uncertain. Check your iNaturalist sent messages.");
  // A definite rejection can be corrected and tried again.
  await db
    .from("gridwild_party_messages")
    .delete()
    .eq("party_id", party.id)
    .eq("sender_id", viewer)
    .eq("recipient_id", recipient);
  if (response.status === 429)
    throw httpError(429, "iNaturalist is busy. Please wait before trying again.");
  throw httpError(
    422,
    "iNaturalist declined this message. Check messaging eligibility or copy the invitation link."
  );
}

module.exports = { findNaturalists, sendInvitation };
