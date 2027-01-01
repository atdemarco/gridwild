// Join display copies only. Never serialize a local image into a Wildlist or report.
(function () {
  const publicPhotos = new Map();
  // Only fill gaps in the normal recent cache. An upload may be outside its
  // seven-day window, lack coordinates, or still be waiting for indexing.
  const receipts = new Map();
  const attempts = new Map();
  let ownerKey, timer, generation = 0;
  function owner() {
    const player = window.GridWildAPI?.getPlayerId?.();
    const user = window.GridWildINatAuth?.getUser?.()?.id;
    return player && user ? player + "/" + user : "";
  }
  function reset() {
    generation++;
    clearTimeout(timer);
    timer = null;
    receipts.clear();
    attempts.clear();
    ownerKey = owner();
  }
  function acceptUploads(rows) {
    if (ownerKey !== owner()) reset();
    if (!ownerKey || !rows.length) return;
    const user = window.GridWildINatAuth.getUser().id;
    let changed = false;
    for (const raw of rows) {
      const id = String(raw.id);
      if (String(raw.user?.id) !== String(user)) continue;
      const obs = window.GridWildRecentINat?.forDisplay?.(raw);
      if (!obs) continue;
      receipts.set(id, obs);
      changed = true;
    }
    if (changed) window.dispatchEvent(new CustomEvent("gwRecentUploadsUpdated"));
  }
  // Give the existing quest evidence lookup first chance to supply details.
  // On cold start or a missed receipt, fetch visible gaps together, once plus
  // one delayed retry. No background polling or GridWild server requests.
  function ensureUploads(visible) {
    if (ownerKey !== owner()) reset();
    clearTimeout(timer);
    if (!ownerKey || window.navigator?.onLine === false) return;
    const missing = visible.filter(o => o.awaitingINat && !receipts.has(String(o.id)));
    const ids = missing.map(o => String(o.id)).filter(id => !attempts.has(id));
    const retry = !ids.length;
    if (retry) ids.push(...missing.map(o => String(o.id)).filter(id => attempts.get(id) === 1));
    if (!ids.length) return;
    const token = generation;
    timer = setTimeout(async () => {
      const current = () => token === generation && ownerKey === owner();
      if (!current() || window.navigator?.onLine === false) return;
      const batch = ids.filter(id => !receipts.has(id)).slice(0, 50);
      if (!batch.length) return;
      for (const id of batch) attempts.set(id, 2);
      try {
        const rows = await window.GridWildRecentINat.fetchObservationBatch(batch);
        if (current()) acceptUploads(rows.filter(row => batch.includes(String(row.id))));
      } catch {
        // Keep the confirmed iNaturalist link during network or indexing delays.
      }
      if (!current()) return;
      if (!retry) for (const id of batch) if (!receipts.has(id)) attempts.set(id, 1);
      ensureUploads(visible);
    }, retry ? 12000 : 1500);
  }
  window.addEventListener("gwAccountChanged", reset);
  window.addEventListener("gwINatDisconnected", reset);
  window.addEventListener("online", () => {
    attempts.clear();
    window.dispatchEvent(new CustomEvent("gwRecentUploadsUpdated"));
  });
  function located(o) {
    return [o?.lat, o?.lng].every(
      (v, i) => v != null && String(v).trim() && Math.abs(Number(v)) <= (i ? 180 : 90)
    );
  }
  function drafts() {
    const me = window.GridWildAPI?.getPlayerId?.();
    return (
      window.GridWildDraftStorage?.displayRows?.() ||
      window.GridWildDraftObservations?.loadDrafts?.() ||
      []
    ).filter((d) => !d.handoff?.gridwildPlayerId || d.handoff.gridwildPlayerId === me);
  }
  // Recent is already newest-first in the Atlas. Expand only the requested
  // page. Me usually needs just three rows, even with 10,000 in the cache.
  function recentPage(start = 0, limit = Infinity) {
    if (ownerKey !== owner()) reset();
    const user = window.GridWildINatAuth?.getUser?.()?.id;
    const recent = window.GridWildRecentINat;
    const cache = recent?.getCache?.();
    const compact = cache?.inat_id && recent?.expandCompact && cache.observations;
    const saved = compact || recent?.getRecentObservations?.() || [];
    const extra = [];
    let known;
    const links = window.GridWildDraftStorage?.uploadReceipts?.() || [];
    const player = window.GridWildAPI?.getPlayerId?.();
    for (const d of [...links, ...drafts().filter(row => row.status === "uploaded")]) {
      if (!player || d.handoff?.gridwildPlayerId !== player) continue;
      if (!user && window.navigator?.onLine !== false) continue;
      const id = String(d.handoff?.inatObservationId || "");
      if (!/^[1-9]\d*$/.test(id)) continue;
      if (user && d.handoff.inatUserId && String(d.handoff.inatUserId) !== String(user)) continue;
      known ??= new Set(saved.map(row => String(row.id)));
      if (known.has(id)) continue;
      known.add(id);
      if (receipts.has(id)) {
        extra.push(receipts.get(id));
        continue;
      }
      const time = d.observedAt || d.createdAt;
      extra.push({
        id,
        taxon: "iNaturalist #" + id,
        time_observed_at: time,
        observed_on: time?.slice(0, 10),
        uri: "https://www.inaturalist.org/observations/" + id,
        awaitingINat: true
      });
    }
    const stamp = o => Date.parse(o.time_observed_at || o.t || o.observed_on || o.d) || 0;
    // Inserting receipts can only push the tail of an ordered list farther down.
    const rows = !compact || extra.length
      ? (compact ? saved.slice(0, start + limit) : saved).concat(extra).sort((a, b) => stamp(b) - stamp(a))
      : saved;
    const items = rows.slice(start, start + limit);
    return { items: compact ? items.map(recent.expandCompact) : items, total: saved.length + extra.length };
  }
  const recent = () => recentPage().items;
  function photo(d) {
    const p = d?.photos?.find((x) => x.id === d.primaryPhotoId) || d?.photos?.[0];
    return /^data:image\/(?:jpeg|png|webp|jpg);/i.test(p?.dataUrl) ? p.dataUrl : "";
  }
  function resolve(rows) {
    const me = window.GridWildAPI?.getPlayerId?.();
    const links = window.GridWildDraftStorage?.uploadReceipts?.() || [];
    const local = new Map([...drafts(), ...links].map((d) => [d.id, d]));
    const seen = new Set();
    const copies = rows.map((o) => {
      const draft = o.draftId || o.source_observation_id;
      if (!draft) return o;
      const owner = o.playerId || o.player_id;
      const d = me && (!owner || owner === me) ? local.get(draft) : null;
      const id = String(
        o.inatObservationId ||
          o.inat_observation_id ||
          /^inat:(\d+)$/.exec(draft)?.[1] ||
          d?.handoff?.inatObservationId ||
          ""
      );
      const copy = { ...o, observedAt: o.observedAt || d?.observedAt };
      if (/^\d+$/.test(id)) {
        copy.inatObservationId = id;
        copy.uri = "https://www.inaturalist.org/observations/" + id;
      }
      const url = photo(d) || publicPhotos.get(id);
      if (url) copy.photo_medium_url = url;
      return copy;
    });
    return copies.filter((o) => {
      if (!o.inatObservationId) return true;
      const key = [o.party_id || o.partyId || "", o.playerId || o.player_id || "", o.inatObservationId].join("/");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  async function hydrate(rows, update, active) {
    const ids = [
      ...new Set(
        rows
          .filter((o) => !o.photo_medium_url && !o.photo_square_url && !o.photo_url)
          .map((o) => o.inatObservationId)
          .filter((id) => /^\d+$/.test(id))
      )
    ];
    for (let i = 0; i < ids.length && active(); i += 40) {
      const batch = ids.slice(i, i + 40);
      try {
        const photos = await window.GridWildRecentINat.fetchObservationPhotoBatch(batch);
        if (!active()) break;
        for (const [id, url] of photos) {
          if (batch.includes(id) && /^https:\/\//.test(url)) publicPhotos.set(id, url);
        }
        rows.forEach((o, j) => {
          const src = publicPhotos.get(o.inatObservationId);
          if (src && !o.photo_medium_url) update(j, src);
        });
      } catch {
        break;
      } // Offline reports retain their local previews.
    }
  }
  window.GridWildTripFinds = { located, recent, recentPage, resolve, hydrate, photo, acceptUploads, ensureUploads };
})();
