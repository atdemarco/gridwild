// A disposable timeline over one player's compact Atlas. No photo downloads,
// server writes or persistent copy of the archive are needed. Large timelines
// use this same script as a worker so the HUD never has to sort the archive.
/* global importScripts */
(function () {
  const worker = typeof window === "undefined";
  if (worker) importScripts("gw-personal-atlas.js", "gw-observation-store.js");
  const scope = worker ? globalThis : window;
  const atlas = scope.GridWildPersonalAtlas;
  const spatial = scope.GridWildAtlasSpatial;
  const DAY = 86400000;
  const NO_DATE = atlas.NO_DATE;
  const MAX_LIST = 200;
  const dayKey = (day) => (day === NO_DATE ? "" : new Date(day * DAY).toISOString().slice(0, 10));
  const instant = (day, time) => day * DAY + (time - 86400) * 1000;
  // Older Atlas pages keep the original calendar date and a UTC instant, but
  // no source time zone. Use device time for both the clock and the map.
  function hourOf(day, time) {
    return time && day !== NO_DATE ? new Date(instant(day, time)).getHours() : -1;
  }

  // Months are 1–12. A month without a year includes that month across years.
  // The same predicate serves the interactive timeline and Me's spatial index.
  function periodMatcher({ year, month, day, hour, undated } = {}) {
    const matches = new Map();
    const target = day && Date.parse(day + "T00:00:00Z") / DAY;
    function includes(date) {
      if (undated) return date === NO_DATE;
      if (day) return date === target;
      if (!year && !month) return true;
      if (date === NO_DATE) return false;
      if (!matches.has(date)) {
        const d = new Date(date * DAY);
        matches.set(
          date,
          (!year || year === d.getUTCFullYear()) && (!month || month === d.getUTCMonth() + 1)
        );
      }
      return matches.get(date);
    }
    return (date, time) => includes(date) && (hour == null || hourOf(date, time) === hour);
  }

  function build(capacity) {
    const ids = new Float64Array(capacity);
    const dates = new Int32Array(capacity);
    // Keep quality alongside the clock in the existing word for the Codex.
    const packed = new Uint32Array(capacity);
    const timeAt = (i) => packed[i] & 262143;
    const xs = new Int32Array(capacity);
    const ys = new Int32Array(capacity);
    const slots = new Uint32Array(capacity);
    const taxa = [],
      dictionary = new Map();
    // Avoid interning the same page's dictionary entry more than once.
    const known = new WeakMap();
    let count = 0;
    function add(x, y, day, id, flags, taxon) {
      if (count >= capacity) throw Error("Activity changed while reading");
      let slot = known.get(taxon);
      if (slot == null) {
        const key = JSON.stringify(taxon);
        if (!dictionary.has(key)) {
          dictionary.set(key, taxa.length);
          taxa.push(taxon);
        }
        slot = dictionary.get(key);
        known.set(taxon, slot);
      }
      ids[count] = id;
      dates[count] = day;
      packed[count] = flags;
      xs[count] = x;
      ys[count] = y;
      slots[count++] = slot;
    }
    function recent(row) {
      if (!atlas.eligible(row)) return;
      const cell = window.GridWildPyriteCore.cellForObservation(row);
      if (!cell) throw Error("Waiting for the map grid");
      const day = Date.parse(row.d + "T00:00:00Z") / DAY;
      add(
        cell.ix,
        cell.iy,
        Number.isFinite(day) ? day : NO_DATE,
        Number(row.id),
        atlas.packedFlags(day, row),
        [row.tid, row.sci, row.com, row.gen, row.icon, row.r, row.ord]
      );
    }
    function finish() {
      dictionary.clear();
      const order = new Uint32Array(count);
      for (let i = 0; i < count; i++) order[i] = i;
      order.sort((a, b) => dates[b] - dates[a] || timeAt(b) - timeAt(a) || ids[b] - ids[a]);
      // Consecutive runs of a calendar day let filters skip entire dates.
      // Calculate device-local hours once, including daylight-saving changes.
      const clock = new Int8Array(count);
      const starts = [];
      for (let j = 0; j < count; j++) {
        const i = order[j];
        if (!j || dates[i] !== dates[order[j - 1]]) starts.push(j);
        clock[j] = hourOf(dates[i], timeAt(i));
      }
      return {
        ids,
        dates,
        packed,
        xs,
        ys,
        slots,
        taxa,
        count,
        order,
        clock,
        starts: Uint32Array.from(starts)
      };
    }
    return { add, recent, finish, size: () => count };
  }

  function timeline({ ids, dates, packed, xs, ys, slots, taxa, count, order, clock, starts }) {
    const timeAt = (i) => packed[i] & 262143;
    const days = new Map(),
      years = new Map();
    const months = new Uint32Array(12);
    let undated = 0;
    for (let k = 0; k < starts.length; k++) {
      const start = starts[k],
        day = dates[order[start]];
      const length = (starts[k + 1] ?? count) - start;
      if (day === NO_DATE) {
        undated = length;
        continue;
      }
      const d = new Date(day * DAY);
      const year = d.getUTCFullYear(),
        month = d.getUTCMonth();
      days.set(day, { key: dayKey(day), count: length });
      if (!years.has(year)) years.set(year, new Uint32Array(12));
      years.get(year)[month] += length;
      months[month] += length;
    }
    const calendar = new Map(Array.from(days.values(), (d) => [d.key, d.count]));
    // Stream in observation-day order. Undated finds count last, so they
    // cannot supply a fictitious date for a milestone.
    function visitOldest(start, end, visit) {
      const dated = count - undated;
      for (let j = start; j < Math.min(end, count); j++) {
        const i = order[j < dated ? dated - 1 - j : j];
        const t = timeAt(i);
        visit(
          xs[i],
          ys[i],
          dates[i],
          t ? instant(dates[i], t) : null,
          taxa[slots[i]],
          atlas.qualityGrade(packed[i])
        );
      }
    }
    function select(period = {}) {
      const inPeriod = periodMatcher({ ...period, hour: null });
      const hours = new Uint32Array(24);
      const all =
        !period.year && !period.month && !period.day && !period.undated && period.hour == null;
      const matching = all ? order : new Uint32Array(count);
      let n = 0,
        unknown = 0,
        activeDays = 0;
      let west = Infinity,
        south = Infinity,
        east = -Infinity,
        north = -Infinity;
      for (let k = 0; k < starts.length; k++) {
        const start = starts[k],
          day = dates[order[start]];
        if (!all && !inPeriod(day)) continue;
        const end = starts[k + 1] ?? count,
          before = n;
        for (let j = start; j < end; j++) {
          const hour = clock[j];
          if (hour < 0) unknown++;
          else hours[hour]++;
          if (period.hour != null && period.hour !== hour) continue;
          const i = order[j];
          if (!all) matching[n] = i;
          n++;
          west = Math.min(west, xs[i]);
          east = Math.max(east, xs[i]);
          south = Math.min(south, ys[i]);
          north = Math.max(north, ys[i]);
        }
        if (n > before && day !== NO_DATE) activeDays++;
      }
      return {
        hours,
        unknown,
        activeDays,
        rows: matching.subarray(0, n),
        bounds: n ? { west, east, south, north, x: xs[matching[0]], y: ys[matching[0]] } : null
      };
    }
    function row(i) {
      const [tid, sci, com, gen, icon, r, ord] = taxa[slots[i]];
      return {
        id: String(ids[i]),
        d: days.get(dates[i])?.key || null,
        t: timeAt(i) ? new Date(instant(dates[i], timeAt(i))).toISOString() : null,
        ix: xs[i],
        iy: ys[i],
        tid,
        sci,
        com,
        gen,
        icon,
        r,
        ord
      };
    }
    function wildlist(indices) {
      if (!indices.length || indices.length > MAX_LIST) throw Error("Choose up to 200 finds.");
      const selected = Array.from(indices, row);
      const wanted = new Set(selected.map((item) => item.id));
      const recent = window.GridWildRecentINat;
      const precise = new Map();
      for (const item of recent.getCache().observations || [])
        if (wanted.has(String(item.id))) precise.set(String(item.id), item);
      return selected.map((item) => ({
        ...recent.expandCompact(precise.get(item.id) || item),
        cell_key: item.ix + "," + item.iy
      }));
    }
    return { count, undated, years, calendar, months, select, row, wildlist, visitOldest };
  }

  async function archived(owner, active) {
    const index = build(owner.count);
    await scope.GridWildObservationStore.visitAtlasPages(
      [owner.player, owner.inat],
      (meta) => {
        if (!active()) return false;
        atlas.assertSnapshot(owner, meta);
      },
      (page) => {
        if (!active()) return false;
        atlas.visitMapRows(page, index.add);
      }
    );
    if (!active()) return null;
    if (index.size() !== owner.count) throw Error("Incomplete Activity snapshot");
    return index.finish();
  }

  if (worker) {
    scope.onmessage = async ({ data }) => {
      try {
        const rows = await archived(data, () => true);
        const buffers = Object.values(rows)
          .filter(ArrayBuffer.isView)
          .map((item) => item.buffer);
        scope.postMessage({ rows }, buffers);
      } catch (error) {
        scope.postMessage({ error: error.message });
      }
    };
    return;
  }

  // Concurrent Activity and Codex opens can use one read. Release the worker
  // and the shared promise as soon as the typed arrays change hands.
  let pending;
  function readArchive(owner, active) {
    if (!window.Worker) return archived(owner, active);
    if (pending && spatial.matches(pending.owner, window.GridWildRecentINat.getCache()))
      return pending.result;
    pending?.cancel();
    let task;
    try {
      task = new window.Worker("js/gw-atlas-activity.js");
    } catch {
      return archived(owner, active);
    }
    const job = (pending = { owner });
    job.result = new Promise((resolve, reject) => {
      job.cancel = () => resolve(null);
      task.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.rows));
      task.onerror = () => reject(Error("Activity worker unavailable"));
      const { player, inat, count, revision } = owner;
      task.postMessage({ player, inat, count, revision });
    }).finally(() => {
      task.terminate();
      if (job === pending) pending = null;
    });
    return job.result;
  }
  for (const event of [
    "gwAccountChanged",
    "gwINatDisconnected",
    "gwRecentINatUpdated",
    "gwINatAuthChanged"
  ])
    window.addEventListener?.(event, () => {
      if (pending && !spatial.matches(pending.owner, window.GridWildRecentINat.getCache()))
        pending.cancel();
    });

  async function read(active = () => true) {
    const recent = window.GridWildRecentINat;
    await recent.ready();
    if (!active()) return null;
    const cache = recent.getCache();
    if (cache.migration) throw Error("Atlas migration in progress");
    const owner = spatial.identity(cache);
    const valid = () => spatial.matches(owner, recent.getCache());
    const rows = cache.observations || [];
    if (!cache.username) return null;
    const size = cache.atlas_count ?? rows.length;
    let snapshot;
    if (size <= rows.length) {
      const index = build(size);
      for (let i = 0; i < rows.length; i++) {
        if (i && i % 1024 === 0 && window.scheduler?.yield) {
          await window.scheduler.yield();
          if (!active() || !valid()) return null;
        }
        index.recent(rows[i]);
      }
      snapshot = index.finish();
    } else {
      if (!owner.player || !owner.inat) throw Error("Missing Atlas owner");
      snapshot = await readArchive(owner, () => active() && valid());
    }
    if (!snapshot || !active() || !valid()) return null;
    if (cache.atlas_count != null && size !== snapshot.count)
      throw Error("Incomplete Activity snapshot");
    return { ...timeline(snapshot), valid, owner };
  }
  window.GridWildAtlasActivity = Object.freeze({ read, periodMatcher, MAX_LIST });
})();
