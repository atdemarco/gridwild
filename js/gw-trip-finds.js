// Join display copies only. Never serialize a local image into a Wildlist or report.
(function () {
  const publicPhotos = new Map();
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
  function recent() {
    const records = new Map(
      (window.GridWildRecentINat?.getRecentObservations?.() || []).map((o) => [String(o.id), o])
    );
    for (const d of drafts()) {
      const id = d.handoff?.inatObservationId;
      if (d.status !== "uploaded" || !id) continue;
      const time = d.observedAt || d.createdAt;
      const point = located(d.location) ? d.location : {};
      records.set(String(id), {
        id,
        time_observed_at: time,
        observed_on: time?.slice(0, 10),
        lat: point.lat ?? null,
        lng: point.lng ?? null,
        accuracy: point.accuracyMeters,
        uri: "https://www.inaturalist.org/observations/" + id,
        ...records.get(String(id)),
        localCopy: d.id,
        localConflict: d.localConflict,
        preview: photo(d)
      });
    }
    return [...records.values()].sort(
      (a, b) =>
        Date.parse(b.time_observed_at || b.observed_on) -
        Date.parse(a.time_observed_at || a.observed_on)
    );
  }
  function photo(d) {
    const p = d?.photos?.find((x) => x.id === d.primaryPhotoId) || d?.photos?.[0];
    return /^data:image\/(?:jpeg|png|webp|jpg);/i.test(p?.dataUrl) ? p.dataUrl : "";
  }
  function resolve(rows) {
    const me = window.GridWildAPI?.getPlayerId?.();
    const local = new Map(drafts().map((d) => [d.id, d]));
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
  window.GridWildTripFinds = { located, recent, resolve, hydrate, photo };
})();
