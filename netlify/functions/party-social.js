const { createClient } = require("@supabase/supabase-js");
const {
  authorizePlayerRequest,
  httpError,
  parseRequestBody
} = require("./_gridwild-player-session");
const { requirePartyAccess, requirePartyJoinable } = require("./_party-access");
const { partyEndMs } = require("./_party-duration");
const { checkLink, getLinkToken, UUID } = require("./_party-links");
const { findNaturalists, sendInvitation } = require("./_inat-social");
const { json } = require("./_inat-connection");
const features = require("../../js/gw-social-features");

async function preferences(db, playerId, value) {
  const table = "gridwild_social_preferences";
  if (typeof value === "boolean") {
    const { error } = await db
      .from(table)
      .upsert({ player_id: playerId, inat_discoverable: value });
    if (error) throw error;
    return { discoverable: value };
  }
  const { data, error } = await db
    .from(table)
    .select("inat_discoverable")
    .eq("player_id", playerId)
    .maybeSingle();
  if (error) throw error;
  return { discoverable: data?.inat_discoverable !== false };
}

async function preview(db, partyId, playerId, inviteToken) {
  const party = await requirePartyJoinable(db, { partyId, playerId, inviteToken });
  const [host, members] = await Promise.all([
    db.from("players").select("display_name").eq("id", party.created_by).maybeSingle(),
    db
      .from("party_members")
      .select("player_id", { count: "exact", head: true })
      .eq("party_id", partyId)
  ]);
  if (host.error || members.error) throw host.error || members.error;
  return {
    name: party.name,
    host: host.data?.display_name || "A GridWild explorer",
    count: members.count,
    starts_at: party.starts_at,
    ends_at: partyEndMs(party)
  };
}

async function candidates(db, viewer, party, source, term = "", ids = []) {
  const { data, error } = await db.rpc("party_invite_candidates", {
    viewer,
    party,
    source,
    term,
    inat_ids: ids
  });
  if (error) throw error;
  return data || [];
}

async function handle(db, session, body) {
  const { action, party_id: partyId, invite_token: token } = body;
  const { playerId, type } = session;
  const account = type === "account";
  if (action === "preferences" && account && features.inatSocial)
    return preferences(db, playerId, body.discoverable);
  if (!features.invites) throw httpError(404, "Invitations are unavailable.");
  if (!UUID.test(partyId)) throw httpError(400, "Invalid party link.");
  if (action === "preview") return preview(db, partyId, playerId, token);

  const { party, isLeader } = await requirePartyAccess(db, {
    partyId,
    playerId,
    write: true,
    leader: action === "rotate"
  });
  if (action === "link" || action === "rotate") {
    return { token: await getLinkToken(db, partyId, action === "rotate"), leader: isLeader };
  }

  const term = String(body.query || "")
    .trim()
    .replace(/^@/, "")
    .slice(0, 60);
  if (["search", "naturalists"].includes(action) && term.length < 2)
    throw httpError(400, "Enter at least two characters.");
  if (
    ["search", "recent"].includes(action) ||
    (action === "friends" && features.friends && account)
  ) {
    const rows = await candidates(db, playerId, partyId, action, term);
    return { people: rows };
  }

  if (!features.inatSocial || (!account && action !== "naturalists"))
    throw httpError(403, "Sign in to use this feature.");
  if (action === "naturalists" || action === "following") {
    const users = await findNaturalists(db, playerId, action === "following", term);
    const rows = await candidates(db, playerId, partyId, "inat", "", [...users.keys()]);
    return {
      people: rows
        .map((row) => ({ ...row, login: users.get(Number(row.inat_id)) }))
        .filter((row) => row.login)
        .sort((a, b) => a.login.localeCompare(b.login))
    };
  }
  if (action === "message") {
    if (!Number.isSafeInteger(body.inat_id) || body.inat_id < 1)
      throw httpError(400, "Select one recipient.");
    await checkLink(db, partyId, token);
    // Repeat routing on the server. A stale client must not bypass blocks,
    // contact an existing member, or message a newly discoverable account.
    const [person] = await candidates(db, playerId, partyId, "inat", "", [body.inat_id]);
    if (!person || person.player_id || person.joined || person.invited)
      throw httpError(409, "Recipient unavailable or already invited. Refresh your search.");
    return sendInvitation(db, playerId, party, body);
  }
  throw httpError(400, "Unknown invitation action.");
}

exports.handler = async function (event) {
  try {
    const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const session = await authorizePlayerRequest(db, event);
    return json(200, await handle(db, session, parseRequestBody(event)));
  } catch (err) {
    const status = err.statusCode || 500;
    return json(status, {
      error: status === 500 ? "Party invitations are unavailable right now." : err.message
    });
  }
};
