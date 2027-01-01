// The atlas keeps only documented grid squares. An ID always lands in the
// same page, even when its observation date, location or identification changes.
(function (scope) {
  const PAGE_SPAN = 1048576;
  const BYTES = 32;
  const DAY = 86400000;
  const NO_DATE = -2147483648;
  const GRADES = ["", "research", "needs_id", "casual"];
  // At 20 feet per Web Mercator square, both signed axes fit in 23 bits.
  // A numeric key avoids storing a new string for each occupied square.
  const cellKey = (x, y) => x * 8388608 + y;
  // Another tab may have changed an identification without changing the count.
  // Never combine that page set with a different owner's or revision's Recent.
  function assertSnapshot(owner, meta) {
    if (
      !meta ||
      meta.migration ||
      meta.player_id !== owner.player ||
      meta.inat_id !== owner.inat ||
      meta.atlas_count !== owner.count ||
      meta.atlas_revision !== owner.revision
    )
      throw Error("Atlas history changed while reading.");
  }
  const pageFor = (id) => Math.floor(Number(id) / PAGE_SPAN);
  const size = (page) => (page?.rows?.byteLength || 0) / BYTES;
  function packedTime(day, instant) {
    // The UTC instant can be on either side of the recorded observation day.
    const seconds = Math.floor((Date.parse(instant) - day * DAY) / 1000) + 86400;
    return seconds > 0 && seconds < 262144 ? seconds : 0;
  }
  function packedFlags(day, row) {
    const time = packedTime(day, row.t);
    const photo = row.hp === true ? 1 : row.hp === false ? 2 : 0;
    const grade = Math.max(0, GRADES.indexOf(row.q));
    return time | (photo << 18) | (grade << 20) | (row.captive ? 1 << 22 : 0);
  }
  const qualityGrade = (flags) => GRADES[(flags >> 20) & 3] || null;
  function eligible(row) {
    return (
      row &&
      Number.isSafeInteger(Number(row.id)) &&
      Number(row.id) > 0 &&
      Number.isFinite(row.lat) &&
      Number.isFinite(row.lng) &&
      Math.abs(row.lat) <= 90 &&
      Math.abs(row.lng) <= 180 &&
      scope.GridWildPyriteCore.isOpenObservation(row) &&
      row.acc > 0 &&
      row.acc <= 20
    );
  }

  // Changes arrive in the same compact form as the recent cache. A null
  // tombstone removes a deleted observation or one that is no longer open.
  function groupChanges(rows, removed) {
    const pages = new Map();
    function add(id, value) {
      if (!Number.isSafeInteger(id) || id <= 0) return;
      const key = pageFor(id);
      if (!pages.has(key)) pages.set(key, new Map());
      pages.get(key).set(id, value);
    }
    for (const row of rows) add(Number(row.id), row);
    for (const id of removed) add(Number(id), null);
    return pages;
  }

  // Layout, little endian: id (f64), ix/iy/day (i32), time + flags (u32),
  // accuracy (f32), dictionary slot (u32). Each page has its own small
  // dictionary so an edit never requires reading the rest of the archive.
  function mergePage(previous, changes) {
    const old = previous ? new DataView(previous.rows) : null;
    const capacity = size(previous) + changes.size;
    const out = new DataView(new ArrayBuffer(capacity * BYTES));
    const taxa = [],
      slots = new Map();
    function intern(taxon) {
      const key = JSON.stringify(taxon);
      if (!slots.has(key)) {
        slots.set(key, taxa.length);
        taxa.push(taxon);
      }
      return slots.get(key);
    }
    let offset = 0;
    if (old) {
      const source = new Uint8Array(previous.rows);
      const target = new Uint8Array(out.buffer);
      const remap = [];
      for (let i = 0; i < old.byteLength; i += BYTES) {
        if (changes.has(old.getFloat64(i, true))) continue;
        target.set(source.subarray(i, i + BYTES), offset);
        const slot = old.getUint32(i + 28, true);
        remap[slot] ??= intern(previous.taxa[slot]);
        out.setUint32(offset + 28, remap[slot], true);
        offset += BYTES;
      }
    }
    for (const [id, row] of changes) {
      if (!eligible(row)) continue;
      const cell = scope.GridWildPyriteCore.cellForObservation(row);
      if (!cell) throw Error("The GridWild map is still loading. Try syncing again.");
      const day = Date.parse(row.d + "T00:00:00Z") / DAY;
      // Keep the local observation day separate from the instant. Offset by
      // a day to also handle observations whose UTC date is the previous day.
      const flags = packedFlags(day, row);
      out.setFloat64(offset, id, true);
      out.setInt32(offset + 8, cell.ix, true);
      out.setInt32(offset + 12, cell.iy, true);
      out.setInt32(offset + 16, Number.isFinite(day) ? day : NO_DATE, true);
      out.setUint32(offset + 20, flags, true);
      out.setFloat32(offset + 24, row.acc, true);
      out.setUint32(
        offset + 28,
        intern([
          row.tid || null,
          row.sci,
          row.com,
          row.gen,
          row.icon,
          row.r || null,
          row.ord || null
        ]),
        true
      );
      offset += BYTES;
    }
    return { rows: offset === out.byteLength ? out.buffer : out.buffer.slice(0, offset), taxa };
  }

  // The heat and activity indexes can read primitive fields without expanding
  // an entire page into observation objects or retaining the page buffer.
  function visitMapRows(page, visit) {
    const data = new DataView(page.rows);
    for (let offset = 0; offset < data.byteLength; offset += BYTES) {
      visit(
        data.getInt32(offset + 8, true),
        data.getInt32(offset + 12, true),
        data.getInt32(offset + 16, true),
        data.getFloat64(offset, true),
        data.getUint32(offset + 20, true),
        page.taxa[data.getUint32(offset + 28, true)]
      );
    }
  }

  function visitHeatRows(page, visit) {
    visitMapRows(page, (ix, iy, day, id, flags, [, sci, , gen, icon]) => {
      visit(ix, iy, day, gen, sci, icon, !!(flags & (1 << 22)), id, flags & 262143);
    });
  }

  // History needs only the local observation day and the identification.
  function visitGenusRows(page, visit) {
    const data = new DataView(page.rows);
    for (let offset = 0; offset < data.byteLength; offset += BYTES) {
      const [, sci, , genus, , rank] = page.taxa[data.getUint32(offset + 28, true)];
      visit(genus, rank, sci, data.getInt32(offset + 16, true));
    }
  }

  function observationDates(day, flags) {
    const time = flags & 262143;
    return {
      d: day === NO_DATE ? null : new Date(day * DAY).toISOString().slice(0, 10),
      t: time && day !== NO_DATE ? new Date(day * DAY + (time - 86400) * 1000).toISOString() : null
    };
  }
  const hasPhoto = (flags) => [undefined, true, false][(flags >> 18) & 3];

  function readRow(page, index) {
    const data = new DataView(page.rows, index * BYTES, BYTES);
    const day = data.getInt32(16, true),
      flags = data.getUint32(20, true);
    const [tid, sci, com, gen, icon, r, ord] = page.taxa[data.getUint32(28, true)];
    return {
      id: String(data.getFloat64(0, true)),
      ix: data.getInt32(8, true),
      iy: data.getInt32(12, true),
      ...observationDates(day, flags),
      hp: hasPhoto(flags),
      q: qualityGrade(flags),
      captive: !!(flags & (1 << 22)),
      acc: data.getFloat32(24, true),
      tid,
      sci,
      com,
      gen,
      icon,
      r,
      ord
    };
  }

  scope.GridWildPersonalAtlas = Object.freeze({
    cellKey,
    assertSnapshot,
    eligible,
    groupChanges,
    mergePage,
    packedTime,
    packedFlags,
    qualityGrade,
    observationDates,
    hasPhoto,
    visitMapRows,
    visitHeatRows,
    visitGenusRows,
    NO_DATE,
    readRow,
    pageFor,
    size
  });
})(typeof window === "undefined" ? globalThis : window);
