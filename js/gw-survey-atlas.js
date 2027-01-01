// Private, read-only survey index. Built in the coverage worker only when
// the Atlas extends beyond Recent. Never convert a saved square into a GPS fix.
/* global module */
(function () {
  async function read(owner, precise, walkIds, scope = globalThis) {
    const atlas = scope.GridWildPersonalAtlas;
    const cell = atlas.cellKey;
    const rules = scope.GridWildSurveyRules;
    const store = scope.GridWildObservationStore;
    const heads = new Map(),
      slots = new Map(),
      taxa = [];
    const trip = new Set(walkIds?.map(Number));
    const tripIds = new Map(),
      tripKeys = new Set();
    let rows,
      offset = 0,
      scanned = 0;

    // Keep just the fields understood by the survey rules. Different species
    // from the same group and order can share a slot.
    function slot([id, name, , , icon, , ord]) {
      const order =
        ord || rules.orders.find((taxon) => rules.taxonMatches({ taxon }, { id, name }));
      const key = (icon || "") + "|" + (order || "");
      if (!slots.has(key)) {
        slots.set(key, taxa.length);
        taxa.push({ iconic_taxon_name: icon, surveyOrder: order });
      }
      return slots.get(key);
    }

    function add(ix, iy, day, id, flags, taxon) {
      scanned++;
      // Even an out-of-bounds or newly disqualified precise record supersedes
      // the old square. Missing photo evidence stays available for verification.
      if (precise.has(id) || atlas.hasPhoto(flags) === false) return;
      const key = cell(ix, iy);
      rows[offset] = heads.get(key) ?? -1;
      rows[offset + 1] = day;
      rows[offset + 2] = flags;
      rows[offset + 3] = slot(taxon);
      heads.set(key, offset);
      if (trip.has(id)) {
        tripKeys.add(scope.GridWildSurveyGrid.key(ix, iy));
        tripIds.set(offset, id);
      }
      offset += 4;
    }

    await store.visitAtlasPages(
      [owner.player, owner.inat],
      (meta) => {
        atlas.assertSnapshot(owner, meta);
        rows = new Int32Array(owner.count * 4);
      },
      (page) => atlas.visitMapRows(page, add)
    );
    if (!rows || scanned !== owner.count) throw Error("Incomplete survey history.");

    // Expand only the few rows in a queried square. The original page buffers
    // and dictionaries can be released as the IndexedDB cursor advances.
    function get(key) {
      const comma = key.indexOf(",");
      const head = heads.get(cell(Number(key.slice(0, comma)), Number(key.slice(comma + 1))));
      if (head == null) return null;
      const result = [];
      for (let i = head; i >= 0; i = rows[i]) {
        const flags = rows[i + 2];
        const { d, t } = atlas.observationDates(rows[i + 1], flags);
        result.push({
          ...taxa[rows[i + 3]],
          id: tripIds.get(i),
          observed_on: d,
          time_observed_at: t,
          hasPhoto: atlas.hasPhoto(flags)
        });
      }
      return result;
    }
    return { get, tripKeys };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { read };
  else globalThis.GridWildSurveyAtlas = { read };
})();
