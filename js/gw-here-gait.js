// Optional voxel poses for the walking explorer. 1..8 span a complete
// left/right stride, 0 is rest, and -1 and -2 are the two gesture poses.
(function () {
  "use strict";
  const reach = [5, 3, 0, -3, -5, -3, 0, 3];
  const lift = [0, 0, 0, 0, 0, 2, 4, 2];
  const sway = [0, 1, 1, 1, 0, -1, -1, -1];

  function pose(frame, animal) {
    if (!Number.isInteger(frame) || !frame || frame < -2 || frame > 8) return null;
    const i = frame - 1;
    const walking = i >= 0;
    const gesture = walking ? 0 : -frame;
    const swing = walking ? sway[i] : 0;
    const rise = walking && i%4 === 2 ? 1 : 0;
    // Keep at least one boot on the ground. The tool follows the right
    // paw (-X) while the other arm counters the planted foot.
    const feet = [-1,1].map(side => {
      const index = side < 0 ? (i+4)%8 : i;
      return { y:walking ? reach[index] : 0, z:walking ? lift[index] : 0 };
    });
    const hand = { y:walking ? Math.round(reach[i]*.64) : 0, z:0 };
    let tail = swing*2, ears = 0, wings = swing*2, look = swing;
    if (walking) hand.z = Math.abs(hand.y) === 3 ? 1 : 0;
    else switch (animal) {
      case "naturalist": tail = gesture*5; ears = gesture; break;
      case "bug_hunter": hand.y = gesture*2; hand.z = gesture*3; look = -gesture; break;
      case "birder": tail = gesture*2; look = gesture*2; break;
      case "fungus_friend": ears = gesture*2; tail = gesture*3; look = -gesture; break;
      case "urban_ranger": hand.y = gesture*3; hand.z = gesture*4; look = -gesture; break;
      case "night_moth_seeker": wings = gesture*4; break;
    }
    return {feet,hand,tail,ears,wings,look,rise};
  }

  // Only arm after a walk. The pause tolerates gaps between GPS fixes.
  // Timers update the figure alone and never request a camera redraw.
  function create(show, clock = globalThis) {
    let timer = null, armed = false, gesture = 0, previous = 0;
    const sequence = [[800,-1],[135,-2],[320,-1],[135,0]];
    function cancel() {
      if (timer !== null) clock.clearTimeout(timer);
      timer = null;
      armed = false;
      if (gesture) show(0);
      gesture = 0;
    }
    function schedule(index) {
      const [delay, frame] = sequence[index];
      timer = clock.setTimeout(() => {
        timer = null;
        if (!show(frame)) { cancel(); return; }
        gesture = frame;
        if (frame) schedule(index+1);
      },delay);
    }
    function update(walk, enabled) {
      const distance = walk.travelM;
      const reset = !(distance > 0) || distance < previous;
      previous = distance;
      if (!enabled || reset) cancel();
      if (!enabled) return 0;
      if (walk.moving) {
        if (timer !== null) cancel();
        armed = true;
        return Math.floor(distance/.195)%8+1;
      }
      if (armed) {
        armed = false;
        schedule(0);
      }
      return gesture;
    }
    return {update,cancel};
  }
  const api = {pose,create};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereGait = api;
})();
