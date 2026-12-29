// A locally counted photo may return from iNat as another evidence row.
// Only join via an exact receipt for this player, never by location or timestamp.
async function resolveFinds(db, rows = []) {
  const drafts = [
    ...new Set(rows.map((r) => r.draft_id).filter((id) => id && !id.startsWith("inat:")))
  ];
  const receipts = new Map();
  for (let i = 0; i < drafts.length; i += 50) {
    const ids = drafts.slice(i, i + 50);
    const players = [
      ...new Set(
        rows
          .filter((r) => ids.includes(r.draft_id))
          .map((r) => r.player_id)
          .filter(Boolean)
      )
    ];
    if (!players.length) continue;
    const { data, error } = await db
      .from("draft_observations")
      .select("player_id,client_draft_id,observed_at,inat_id:handoff->>inatObservationId")
      .in("player_id", players)
      .in("client_draft_id", ids);
    if (error) {
      console.warn("Party receipt lookup unavailable", error.code);
      continue;
    }
    for (const d of data || []) receipts.set(d.player_id + ":" + d.client_draft_id, d);
  }
  const key = (r, id) => [r.party_id, r.player_id, id].join(":");
  const imported = new Map(
    rows.filter((r) => /^inat:\d+$/.test(r.draft_id)).map((r) => [key(r, r.draft_id.slice(5)), r])
  );
  const merged = new Set();
  const result = rows.map((r) => {
    const d = receipts.get(r.player_id + ":" + r.draft_id);
    const copy = d?.inat_id && imported.get(key(r, d.inat_id));
    if (copy) merged.add(key(copy, copy.draft_id));
    if (!d) {
      const id = /^inat:([1-9]\d*)$/.exec(r.draft_id)?.[1];
      return id ? { ...r, inat_observation_id: id } : { ...r };
    }
    return {
      ...r,
      observed_at: d.observed_at || null,
      ...(copy
        ? {
            inat_observation_id: d.inat_id,
            // Prefer the public, synced ID. The original draft owns the
            // evidence key, so exclusions and existing Wildlists still work.
            taxon: copy.taxon || r.taxon,
            iconic_taxon: copy.iconic_taxon || r.iconic_taxon,
            status: copy.status === "excluded" ? "excluded" : r.status
          }
        : {})
    };
  });
  const unique = result.filter((r) => !merged.has(key(r, r.draft_id)));
  // An iNat-only observation can be imported long after the walk. Use capture
  // time from the matching verified record when available.
  const remaining = unique.filter((r) => /^inat:\d+$/.test(r.draft_id) && r.created_at);
  for (let i = 0; i < remaining.length; i += 50) {
    const batch = remaining.slice(i, i + 50);
    const { data, error } = await db
      .from("gridwild_verified_observations")
      .select("player_id,obs_id,observed_at")
      .in("player_id", [...new Set(batch.map((r) => r.player_id))])
      .in(
        "obs_id",
        batch.map((r) => r.draft_id.slice(5))
      );
    if (error) continue;
    for (const r of batch) {
      const hit = data?.find(
        (o) => o.player_id === r.player_id && String(o.obs_id) === r.draft_id.slice(5)
      );
      if (hit?.observed_at) r.observed_at = hit.observed_at;
    }
  }
  return unique;
}

function coordinate(value, limit) {
  if (
    !["string", "number"].includes(typeof value) ||
    String(value).trim() === "" ||
    Math.abs(Number(value)) > limit
  )
    return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}
function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function routeDistanceMeters(points = []) {
  let total = 0;

  const last = new Map();
  for (const point of points) {
    const prev = last.get(point.player_id);
    last.set(point.player_id, point);
    if (!prev) continue;
    const d = haversineMeters(prev, point);
    if (Number.isFinite(d) && d < 500) total += d;
  }

  return Math.round(total);
}

// PostgREST caps each response even when a higher limit is requested.
// A stable tie-breaker matters when fixes or finds arrive together.
async function readPages(query) {
  const rows = [];
  const pageSize = 1000;
  for (;;) {
    const { data, error } = await query().order("id", { ascending: true })
      .range(rows.length, rows.length + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

function readPartyRoute(db, partyId) {
  return readPages(() => db.from("party_route_points").select("*")
    .eq("party_id", partyId).order("created_at", { ascending: true }));
}
function readPartyEvidence(db, partyIds, columns = "*") {
  return readPages(() => db.from("party_evidence").select(columns)
    .in("party_id", partyIds).order("created_at", { ascending: false }));
}
module.exports = { resolveFinds, coordinate, routeDistanceMeters, readPartyRoute, readPartyEvidence };
