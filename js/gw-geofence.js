/* global module */
// Pure dwell / hysteresis tracker. Call again at nextCheckMs even for a stationary fix.
// The caller supplies containment and distance so quests can use their own zone shapes.
(function (root) {
  function create({ enterMs = 1200, exitMs = 2400, maxAccuracyM = 60 } = {}) {
    const active = new Set();
    const pending = new Map();
    function update(zones, accuracyM, now = Date.now()) {
      const tolerance = Math.min(18, Math.max(4, (accuracyM || 0) * 0.5));
      const seen = new Set();
      let nextCheckMs = Infinity;
      for (const { id, inside, distanceM } of zones) {
        seen.add(id);
        const present = active.has(id);
        const target = inside || (present && distanceM <= tolerance);
        if (accuracyM > maxAccuracyM || present === target) {
          pending.delete(id);
          continue;
        }
        if (!pending.has(id)) pending.set(id, now);
        const remaining = pending.get(id) + (present ? exitMs : enterMs) - now;
        if (remaining > 0) {
          nextCheckMs = Math.min(nextCheckMs, remaining);
          continue;
        }
        pending.delete(id);
        if (target) active.add(id);
        else active.delete(id);
      }
      // Removing a zone from the data set isn't a GPS exit.
      for (const id of active) if (!seen.has(id)) active.delete(id);
      for (const id of pending.keys()) if (!seen.has(id)) pending.delete(id);
      return { ids: [...active], nextCheckMs };
    }
    return {
      update,
      has: (id) => active.has(id),
      reset() {
        active.clear();
        pending.clear();
      }
    };
  }
  root.GridWildGeofence = { create };
})(typeof window === "undefined" ? module.exports : window);
