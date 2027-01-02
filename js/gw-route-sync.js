// One in-memory snapshot of confirmed rows, scoped to the active viewer and
// party. The HUD shares the row objects and overlays its existing local outbox.
(() => {
  let saved = null;
  const revision = n => Number.isSafeInteger(n) && n >= 0;
  const matches = (viewer, party) => !!saved && saved.viewer === viewer && saved.party === party;
  function request(viewer, party) {
    return { v: 1, party_id: party, since: matches(viewer, party) ? saved.revision : null };
  }

  // Stage a complete result. A receipt, sign-out or party change while
  // awaiting a page can discard it without advancing the committed cursor.
  async function prepare(viewer, party, first, current, stillCurrent) {
    const previous = matches(viewer, party) ? saved : null;
    let page = first, points, anchor, after, catchingUp = false;
    while (stillCurrent()) {
      if (!Array.isArray(page?.route)) throw Error("Missing party route");
      const meta = page.route_sync;
      if (meta == null) {
        // Older servers always supply a full route, even on a continuation.
        return {
          rows: page.route.filter(row => !row?.party_id || row.party_id === party),
          commit: () => { saved = null; }
        };
      }
      if (meta.party_id !== party || !revision(meta.revision) || !Array.isArray(meta.removed) ||
          (meta.next !== null && (typeof meta.next !== "string" || !meta.next)) ||
          meta.removed.some(id => typeof id !== "string" || !id) ||
          page.route.some(row => typeof row?.id !== "string" || !row.id || row.party_id !== party))
        throw Error("Invalid route page");

      if (meta.base !== null) {
        const base = catchingUp ? anchor : previous?.revision;
        if (meta.base !== base || !revision(base) || meta.revision < base || meta.next || after ||
            (base === meta.revision && (meta.removed.length || page.route.length)))
          throw Error("Mismatched route revision");
        if (!catchingUp && base === meta.revision && previous.rendered === current &&
            current.length >= previous.points.size) return { unchanged: true };
        points ??= new Map(previous.points);
        for (const id of meta.removed) points.delete(id);
      } else {
        if (catchingUp || meta.removed.length || (after && meta.revision < anchor))
          throw Error("Route snapshot changed during recovery");
        points ??= new Map();
        anchor ??= meta.revision;
      }
      for (const row of page.route) points.set(row.id, row);
      if (meta.next) {
        if (meta.next !== page.route.at(-1)?.id || (after && meta.next <= after))
          throw Error("Invalid route continuation");
        after = meta.next;
        page = await window.GridWildAPI.getPartyRoute(party, {v:1,party_id:party,after});
        continue;
      }
      if (after && meta.revision > anchor) {
        // A new ID can sort before the last page already received. Replay
        // all inserts, edits and removals since page one before publishing.
        after = null;
        catchingUp = true;
        page = await window.GridWildAPI.getPartyRoute(party, {v:1,party_id:party,since:anchor});
        continue;
      }
      return {
        rows: Array.from(points.values()),
        commit(rendered) { saved = { viewer, party, revision: meta.revision, points, rendered }; }
      };
    }
    return null;
  }

  window.GridWildRouteSync = { request, prepare, clear() { saved = null; } };
})();
