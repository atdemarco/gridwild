// Presentation only. Never write interpolated fixes back into GPS, fog or quests.
/* global module */
(function () {
  const unit = (n) => Math.max(0, Math.min(1, n));
  const wrap = (n) => ((n % 360) + 360) % 360;
  const turn = (from, to) => wrap(to - from + 180) - 180;
  const ease = (t) => t * t * (3 - 2 * t);

  function create() {
    let start,
      target,
      reference,
      course = null,
      compass = null;
    let movedAt = 0,
      duration = 0,
      distance = 0,
      travel = 0;
    let facing = null,
      desired = null,
      turnedAt = 0,
      turnMs = 0;
    let orbit = null,
      released = null,
      walked = 0,
      returning = null;

    function progress(now) {
      return duration ? unit((now - movedAt) / duration) : 1;
    }
    function position(now) {
      if (!target) return null;
      const t = progress(now);
      return {
        ix: start.ix + (target.ix - start.ix) * t,
        iy: start.iy + (target.iy - start.iy) * t
      };
    }
    function direction(now) {
      if (desired === null || !turnMs) return desired;
      return wrap(facing + turn(facing, desired) * ease(unit((now - turnedAt) / turnMs)));
    }
    function aim(now, immediate) {
      const next = compass ?? course;
      if (next === desired) return;
      facing = direction(now) ?? 0;
      desired = next;
      turnedAt = now;
      turnMs =
        immediate || next === null ? 0 : Math.min(480, 140 + Math.abs(turn(facing, next)) * 2);
    }
    function heading(value, now, immediate = false) {
      const previous = desired;
      compass = Number.isFinite(value) ? wrap(value) : null;
      aim(now, immediate);
      return desired !== previous;
    }
    function fix(point, accuracy, metersPerCell, now, reduced = false) {
      if (!Number.isFinite(point?.ix) || !Number.isFinite(point?.iy) || !(metersPerCell > 0))
        return false;
      const error = Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 5;
      if (error > 40) return false;
      const separation = (a, b) => Math.hypot(a.ix - b.ix, a.iy - b.iy) * metersPerCell;
      const delta = target ? separation(point, target) : Infinity;
      const elapsed = now - movedAt;
      if (delta < Math.max(0.65, error * 0.18)) return false;
      // Teleports, stale fixes and wakeups must not animate across the map.
      if (!target || delta > 25 || elapsed > 8000) {
        start = target = reference = point;
        movedAt = now;
        travel = duration = distance = walked = 0;
        course = null;
        aim(now, true);
        return true;
      }
      if (separation(reference, point) >= Math.max(2, error * 0.45)) {
        course = wrap(
          (Math.atan2(point.ix - reference.ix, point.iy - reference.iy) * 180) / Math.PI
        );
        reference = point;
        aim(now, reduced);
      }
      if (orbit !== null && released !== null && returning === null) {
        // Only count intervals spent moving after the gesture ended.
        // Slow GPS watches may report less often than every two seconds.
        // Bound the credit per fix by the distance actually covered.
        walked += Math.max(0, Math.min(elapsed, now - released, delta * 1200, 1800));
        if (walked >= 3000 && desired !== null) returning = now;
      }
      start = position(now);
      travel += progress(now) * distance;
      distance = separation(start, point);
      target = point;
      movedAt = now;
      duration = reduced ? 0 : Math.max(250, Math.min(1150, elapsed * 1.1));
      return true;
    }
    function look(yaw) {
      orbit = wrap(yaw);
      released = returning = null;
      walked = 0;
    }
    function release(now) {
      if (orbit !== null) released = now;
    }
    function recenter() {
      orbit = released = returning = null;
      walked = 0;
    }
    function sample(now, reduced = false) {
      const angle = reduced ? desired : direction(now);
      const t = reduced ? 1 : progress(now);
      let yaw = angle ?? 0;
      if (returning !== null && (reduced || now - returning >= 850)) recenter();
      if (orbit !== null) {
        const weight = returning === null ? 0 : ease(unit((now - returning) / 850));
        yaw = wrap(orbit + turn(orbit, yaw) * weight);
      }
      // A planted boot, passing pose, opposite boot and passing pose.
      const phase = Math.floor((travel + distance * t) / 0.39) % 4;
      return {
        point: reduced ? target : position(now),
        yaw,
        heading: angle,
        step: t < 1 ? [1, 0, -1, 0][phase] : 0,
        moving: t < 1,
        active: !reduced && (t < 1 || now < turnedAt + turnMs || returning !== null)
      };
    }
    return { heading, fix, look, release, recenter, sample };
  }

  // Resolve the gesture once, allowing the two pointer events to arrive separately.
  function gesture(dx, dy, spread) {
    const motion = Math.hypot(dx, dy);
    if (Math.abs(spread) >= 10 && Math.abs(spread) > motion * 1.25) return "zoom";
    if (motion >= 12 && motion > Math.abs(spread)) return "pan";
    return null;
  }

  // Invert the ground-plane projection at the camera focus for a two-finger drag.
  function pan(view, depth, dx, dy, width) {
    const angle = (view.headingDeg * Math.PI) / 180;
    const pitch = (view.pitchDeg * Math.PI) / 180;
    const scale = (width * 0.5 * view.zoom) / (Math.tan((view.fovDeg * Math.PI) / 360) * depth);
    const right = -dx / (scale * 0.72);
    const forward = dy / (scale * 0.34 * Math.sin(pitch));
    return {
      ix: right * Math.cos(angle) + forward * Math.sin(angle),
      iy: -right * Math.sin(angle) + forward * Math.cos(angle)
    };
  }
  const api = { create, gesture, pan };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWalk = api;
})();
