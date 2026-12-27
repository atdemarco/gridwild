// Presentation only. Never write interpolated fixes back into GPS, fog or quests.
/* global module */
(function () {
  const unit = (n) => Math.max(0, Math.min(1, n));
  const wrap = (n) => ((n % 360) + 360) % 360;
  const turn = (from, to) => wrap(to - from + 180) - 180;
  const ease = (t) => t * t * (3 - 2 * t);

  // Use the browser's frame clock for both scheduling and throttling. Drawing
  // time is measured separately so it isn't added to the requested interval.
  function createPacer() {
    let last = -Infinity, period = 0, carry = 0;
    let slow = 0, fast = 0, limited = false;
    function ready(now, gesture = false) {
      const hz = gesture ? (limited ? 30 : 60) : (limited ? 20 : 30);
      const interval = 1000 / hz;
      const elapsed = now - last + (period === interval ? carry : 0);
      if (elapsed < interval - 1) return false;
      // A 90 Hz screen needs alternating frame counts for 20 or 60 Hz.
      // Discard debt after a stall instead of trying to catch up.
      carry = elapsed < interval * 1.5 ? elapsed - interval : 0;
      period = interval;
      last = now;
      return true;
    }
    function record(ms) {
      // Ignore isolated spikes. Stay conservative until there's headroom
      // for full detail again, including input, layout and compositing.
      slow = ms >= 21 ? slow + 1 : Math.max(0, slow - 1);
      fast = ms <= 13 ? fast + 1 : 0;
      if (slow >= 3) limited = true;
      if (fast >= 16) limited = false;
    }
    return { ready, record, get limited() { return limited; } };
  }

  function create({ classic = false } = {}) {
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

    let entrySpeed = 0, angularSlope = 0, returnTurn = 0;
    // A short acceleration and braking ramp with constant speed in between.
    // Only travel along the segment between the displayed and accepted fixes.
    const ramp = 0.18;
    function cruise() {
      return (1 - entrySpeed * ramp / 2) / (1 - ramp);
    }
    function speed(t) {
      if (t >= 1) return 0;
      if (t < ramp) return entrySpeed + (cruise() - entrySpeed) * t / ramp;
      return cruise() * Math.min(1, (1 - t) / ramp);
    }
    function progress(now) {
      const t = duration ? unit((now - movedAt) / duration) : 1;
      if (classic || t === 1) return t;
      if (t < ramp) return (entrySpeed + speed(t)) * t / 2;
      if (t > 1 - ramp) return 1 - speed(t) * (1 - t) / 2;
      return 0.5 + (t - 0.5) * cruise() + entrySpeed * ramp / 4;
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
      const t = unit((now - turnedAt) / turnMs);
      return wrap(facing + turn(facing, desired) * (ease(t) + angularSlope * t * (1 - t) ** 2));
    }
    function aim(now, immediate) {
      const next = compass ?? course;
      if (next === desired) return;
      if (!classic && !immediate && compass !== null && desired !== null &&
          Math.abs(turn(desired, next)) < 0.75) return;
      // Carry angular velocity across frequent sensor updates. A bounded
      // Hermite tangent keeps turns monotone even when the phone reverses.
      const t = turnMs ? unit((now - turnedAt) / turnMs) : 1;
      const velocity = t < 1 ? turn(facing, desired) / turnMs *
        (1 - t) * (6 * t + angularSlope * (1 - 3 * t)) : 0;
      facing = direction(now) ?? 0;
      desired = next;
      turnedAt = now;
      turnMs =
        immediate || next === null ? 0 : Math.min(480, 140 + Math.abs(turn(facing, next)) * 2);
      const arc = turnMs && turn(facing, next);
      angularSlope = !classic && arc ? Math.max(0, Math.min(2, velocity * turnMs / arc)) : 0;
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
        if (walked >= 3000 && desired !== null) {
          returning = now;
          returnTurn = turn(orbit, direction(now));
        }
      }
      const current = position(now);
      const nextDuration = reduced ? 0 : Math.max(250, Math.min(1150, elapsed * 1.1));
      let tangent = 0;
      if (!classic && duration && elapsed < duration) {
        const dx = point.ix - current.ix, dy = point.iy - current.iy;
        const dot = dx * (target.ix - start.ix) + dy * (target.iy - start.iy);
        if (dot > 0) tangent = speed(unit(elapsed / duration)) * nextDuration / duration *
          dot / (dx * dx + dy * dy);
      }
      travel += progress(now) * distance;
      start = current;
      entrySpeed = Math.min(2, tangent);
      distance = separation(start, point);
      target = point;
      movedAt = now;
      duration = nextDuration;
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
        // Stay on the same arc if the compass crosses the opposite bearing.
        if (!classic && returning !== null) returnTurn += turn(orbit + returnTurn, yaw);
        yaw = wrap(orbit + (classic ? turn(orbit, yaw) : returnTurn) * weight);
      }
      // A planted boot, passing pose, opposite boot and passing pose.
      const travelM = travel + distance * t;
      const phase = Math.floor(travelM / 0.39) % 4;
      return {
        point: reduced ? target : position(now),
        yaw,
        heading: angle,
        travelM,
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
  function withinApron(x, y, nextX, nextY) {
    return Math.abs(x - nextX) <= 1 && Math.abs(y - nextY) <= 1;
  }
  // Plants and water share two short gusts per stop. Preserve the clock
  // across data refreshes so replacing the SVG cannot restart the animation.
  function breezeElapsed(session, now, moving) {
    if (moving) {
      session.breezeStart = null;
      return null;
    }
    session.breezeStart ??= now;
    const age = Math.round(now - session.breezeStart);
    return age < 9600 ? age : null;
  }
  const api = { create, createPacer, gesture, pan, withinApron, breezeElapsed };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWalk = api;
})();
