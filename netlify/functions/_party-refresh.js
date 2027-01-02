const { readNearbyParties, readPartyHistory } = require("./_party-lists");
const { readPartyRoute } = require("./_trip-finds");
const { readLiveRoute } = require("./_party-route-sync");
const { readWeather } = require("./_party-weather");

// The caller has already authenticated this player. A public cover never
// grants permission to read the walkers' route or recorded weather.
async function readPartyExtras(db, player, include, party, membership, members = []) {
  if (!include || process.env.GW_PARTY_REFRESH === "off") return undefined;
  const extras = {};
  const tasks = [];
  function add(key, read) {
    tasks.push(read().then(rows => { extras[key] = rows; }).catch(() => {
      // Omit failed sections so the client can recover them independently.
      console.warn("Party refresh section unavailable", key);
    }));
  }
  const joined = membership && members.some(m => m.player_id === player && m.party_id === party.id);
  const ended = party?.status === "ended";
  const recap = include.route === "recap";
  if (include.nearby === true || (include.live === true && party && (ended || !joined)))
    add("nearby", () => readNearbyParties(db));
  if (include.history === true || (include.live === true && ended))
    add("history", () => readPartyHistory(db, player));
  if (party && !joined && include.route) {
    extras.route = [];
    extras.weather = [];
  } else if (party && joined && (recap || (!ended &&
      (include.route === "live" || (include.route === "shared" && members.length > 1))))) {
    if (recap) {
      add("route", () => readPartyRoute(db, party.id));
      add("weather", () => readWeather(db, party.id));
    } else {
      tasks.push(readLiveRoute(db, player, party, include.route_sync)
        .then(page => Object.assign(extras, page))
        .catch(() => console.warn("Party route unavailable in combined refresh")));
    }
  }
  await Promise.all(tasks);
  return extras;
}

// An offline End or Leave can arrive after another party has been activated.
function clearActivePartyQuery(db, player, party) {
  return db.from("player_state")
    .update({ active_party_id: null, updated_at: new Date().toISOString() })
    .eq("player_id", player).eq("active_party_id", party);
}

async function clearActiveParty(db, player, party) {
  const { error } = await clearActivePartyQuery(db, player, party);
  return !error;
}

module.exports = { readPartyExtras, clearActiveParty, clearActivePartyQuery };
