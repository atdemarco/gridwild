/* global module */
// Full-screen 3D only. All coordinates are in the renderer's viewBox or grid.
// A spatial fade follows the existing camera frames with no timers or retained scene.
(function () {
  function ease(t) {
    return t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);
  }

  // Distance to the filled polygon. The box alone overestimates coverage
  // at sloping eaves, diagonal streets and the inside of an L-shaped block.
  function separation(p, ring) {
    let inside = false, best = Infinity;
    for (let i = 0, a = ring[ring.length-1]; i < ring.length; i++) {
      const b = ring[i], dx = b.x-a.x, dy = b.y-a.y;
      const x = p.x-a.x, y = p.y-a.y;
      if ((a.y > p.y) !== (b.y > p.y) && x < dx*y/dy) inside = !inside;
      const t = Math.max(0, Math.min(1, (x*dx + y*dy) / (dx*dx + dy*dy || 1)));
      best = Math.min(best, (x-t*dx)**2 + (y-t*dy)**2);
      a = b;
    }
    return inside ? 0 : best;
  }

  function create(view, origin, feet, height, project, zAt) {
    const targets = [];
    function add(p, y, radius, weight) {
      if (p.x < -radius || p.x > view.w + radius || y < -radius || y > view.h + radius) return;
      targets.push({x:p.x, y, radius, weight, forward:p.forward});
    }
    // The model grows around its feet. Keep coverage stable when orbiting
    // by following the explorer's heading even when the camera looks back.
    if (feet && feet.x >= 0 && feet.x <= view.w && feet.y >= 0 && feet.y <= view.h) {
      for (const offset of [0.08, 0.47, 0.82]) add(feet, feet.y-height*offset, height*0.57, 1);
      const angle = (view.walk?.heading ?? view.headingDeg) * Math.PI / 180;
      for (const step of [0.5, 1, 1.5]) {
        const x = origin.ix + Math.sin(angle)*step, y = origin.iy + Math.cos(angle)*step;
        const p = project(x, y, zAt(x,y,0.04));
        add(p, p.y, height*0.32, 1 - step*0.16);
      }

      // The navigation module already draped the route on the terrain.
      // Don't imply a walkable path through buildings for a dashed bearing.
      const route = view.navigation?.routed && view.navigation.line;
      let last;
      for (let i = 1; i < route?.length && targets.length < 18; i++) {
        const a = route[i-1], b = route[i];
        if (b.move) { last = null; continue; }
        const dx = b.ix-a.ix, dy = b.iy-a.iy;
        if (Math.abs(a.ix-origin.ix) > 5+Math.abs(dx) || Math.abs(a.iy-origin.iy) > 5+Math.abs(dy)) continue;
        const count = Math.max(1, Math.ceil(Math.hypot(dx,dy)*2));
        for (let j = 0; j <= count && targets.length < 18; j++) {
          const t = j/count, ix = a.ix+t*dx, iy = a.iy+t*dy;
          const distance = Math.hypot(ix-origin.ix,iy-origin.iy);
          if (distance >= 5) continue;
          const p = project(ix,iy,a.z+(b.z-a.z)*t);
          if (last && Math.abs(last.x-p.x)+Math.abs(last.y-p.y) < 4) continue;
          add(p, p.y, Math.max(6, height*0.24), 0.94*ease(5-distance));
          last = p;
        }
      }
    }

    function overlap(left, top, right, bottom, closest, base, roof) {
      let result = 0;
      for (const p of targets) {
        if (result >= p.weight || closest > p.forward+0.45) continue;
        const dx = Math.max(0, left-p.x, p.x-right);
        const dy = Math.max(0, top-p.y, p.y-bottom);
        let squared = dx*dx + dy*dy;
        if (squared >= p.radius*p.radius) continue;
        if (roof) {
          squared = separation(p,roof);
          for (let i = 0; squared > 0 && i < roof.length; i++) {
            const j = (i+1) % roof.length;
            if (Math.min(base[i].forward,base[j].forward) > p.forward+0.45) continue;
            squared = Math.min(squared, separation(p,[roof[i],roof[j],base[j],base[i]]));
          }
        }
        const depth = ease((p.forward+0.45-closest)/0.6);
        const coverage = ease((1-Math.sqrt(squared)/p.radius)*1.45);
        result = Math.max(result, depth * coverage * p.weight);
        if (result === 1) break;
      }
      return result;
    }

    function tree(p, halfWidth, height) {
      return overlap(p.x-halfWidth, p.y-height, p.x+halfWidth, p.y, p.forward);
    }
    return {building:overlap, tree};
  }

  const api = {create};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereObstructions = api;
})();
