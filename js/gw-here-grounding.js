// Illustrated Atlas contact lighting. No blur passes or screen-sized textures.
// Reuse the projected foundations and the light that shades the walls.
(() => {
  "use strict";
  const castCache = new WeakMap();
  const xy = p => p.xy ??= p.x.toFixed(1) + "," + p.y.toFixed(1);
  const n = value => value.toFixed(2);

  // Extrude only the edges facing away from the light. The two ends of each
  // strip stay attached to the foundation, even on sloping or concave lots.
  function castEdges(building, zAt, dx, dy) {
    const last = castCache.get(building);
    if (last && last.zAt === zAt && last.dx === dx && last.dy === dy) return last.edges;
    const { ring, winding } = building;
    const edges = [];
    const end = p => [p.ix + dx, p.iy + dy, zAt(p.ix + dx, p.iy + dy) + .025];
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length, a = ring[i], b = ring[j];
      if (winding * ((b.iy-a.iy)*dx - (b.ix-a.ix)*dy) > 0)
        edges.push({ i, j, a: end(a), b: end(b) });
    }
    castCache.set(building, { zAt, dx, dy, edges });
    return edges;
  }

  function create(art, camera, elevation) {
    const { lx, ly, daylight, shadowLength } = art;
    const { sinHeading, cosHeading, sinPitch, project } = camera;
    const light = Math.min(1, Math.hypot(lx, ly));
    const ink = daylight < .35 ? "#0c152b" : "#231d32";
    const flatten = Math.max(.22, .47 * sinPitch);
    const x = ly * sinHeading - lx * cosHeading;
    const y = (lx * sinHeading + ly * cosHeading) * flatten;
    const castAlpha = .23 * light;
    const bands = ["", "", ""], casts = ["", "", ""];
    let budget = 256;
    let trees = false, boots = false, canopy;

    function building(block, base, opacity) {
      // A narrow contact band close to the wall and a wider, lighter penumbra.
      // Batching avoids stacking darkness at adjoining row-house foundations.
      const strength = opacity * Math.min(1, base[0].scale / 22);
      if (strength < .17) return;
      const level = strength < .45 ? 0 : strength < .72 ? 1 : 2;
      bands[level] += "M" + base.map(xy).join(" ") + "Z";
      if (light < .25 || base.length > budget) return;
      budget -= base.length;
      const reach = Math.min(1.55, block.lift * shadowLength);
      for (const {i,j,a,b} of castEdges(block, elevation.zAt, -lx*reach, -ly*reach)) {
        casts[level] += "M" + xy(base[i]) + " " + xy(base[j]) + " " +
          xy(project(...b)) + " " + xy(project(...a)) + "Z";
      }
    }

    function ground() {
      let out = "";
      for (let i = 0; i < bands.length; i++) {
        if (!bands[i]) continue;
        const k = (i+1)/3;
        if (casts[i]) out += `<path d="${casts[i]}" opacity="${n(.78*castAlpha*k)}"/>`;
        out += `<defs><path id="gwFooting${i}" d="${bands[i]}" fill="none"/></defs>
          <use href="#gwFooting${i}" stroke="${ink}" stroke-width="${n(6*k)}" opacity="${n(.11*k)}"/>
          <use href="#gwFooting${i}" stroke="${ink}" stroke-width="${n(2.5*k)}" opacity="${n(.24*k)}"/>`;
      }
      return out ? `<g data-layer="ground-shade" pointer-events="none" fill="${ink}" stroke-linejoin="round">${out}</g>` : "";
    }

    // Shade the bottom of each close wall where the ground blocks skylight.
    // Interpolate along each side so the seam follows both terrain samples.
    function wall(a,b,c,d,height) {
      if (height < 5 || Math.abs(d.x-c.x) < 5) return "";
      const top = (p,q) => {
        const t = Math.min(.26, 2.6 / (p.y - q.y));
        return xy({ x:p.x+(q.x-p.x)*t, y:p.y+(q.y-p.y)*t });
      };
      return "M" + xy(d) + " " + xy(c) + " " + top(c,b) + " " + top(d,a) + "Z";
    }

    function tree(low) {
      trees = true;
      if (low) return '<ellipse rx="1.18" ry=".34" fill="url(#gwContact)"/>';
      // One ellipse per crown, just like the original. The darkest point
      // stays at the trunk as the outer edge follows the sky and camera.
      if (!canopy) {
        const dx = x*shadowLength, dy = y*shadowLength;
        const rx = 1.36 + Math.abs(dx), ry = 1.22*flatten + Math.abs(dy);
        canopy = {
          fx:n(.5 - dx/(2*rx)), fy:n(.5 - dy/(2*ry)),
          shape:`<ellipse cx="${n(dx)}" cy="${n(dy)}" rx="${n(rx)}" ry="${n(ry)}" fill="url(#gwTreeShade)"/>`
        };
      }
      return canopy.shape;
    }

    function explorer(yaw, pitch, step, feet) {
      boots = true;
      const angle = yaw*Math.PI/180, c = Math.cos(angle), s = Math.sin(angle);
      const tilt = Math.sin(pitch*Math.PI/180);
      const length = 33*shadowLength*light;
      const direction = Math.atan2(y/flatten, x)*180/Math.PI;
      // Same axes, boot centers and stride as the cached voxel pose.
      let out = `<path transform="scale(1 ${n(flatten)}) rotate(${n(direction)})"
          d="M-5 -8L${n(length*.64)} -14Q${n(length+12)} -14 ${n(length+12)} 0T${n(length*.64)} 14L-5 8Z" fill="${ink}" opacity="${n(castAlpha)}"/>
        <ellipse rx="22" ry="${n(20*flatten)}" fill="url(#gwContact)" opacity=".76"/>`;
      for (const side of [-1,1]) {
        const foot = feet?.[side<0 ? 0 : 1];
        const stride = step*side, u = side*6, v = 2 + (foot ? foot.y : stride*4);
        const opacity = foot ? n(.94-.17*foot.z) : stride < 0 ? .26 : .94;
        out += `<ellipse cx="${n(c*u-s*v)}" cy="${n((s*u+c*v)*tilt)}" rx="9" ry="${n(10*tilt)}" fill="url(#gwContact)" opacity="${opacity}"/>`;
      }
      return `<g data-layer="boot-shade">${out}</g>`;
    }
    function defs() {
      if (!trees && !boots) return "";
      const contact = `<radialGradient id="gwContact"><stop stop-color="${ink}" stop-opacity=".84"/>
        <stop offset=".48" stop-color="${ink}" stop-opacity=".48"/><stop offset="1" stop-color="${ink}" stop-opacity="0"/></radialGradient>`;
      if (!canopy) return contact;
      return contact + `<radialGradient id="gwTreeShade" fx="${canopy.fx}" fy="${canopy.fy}">
        <stop stop-color="${ink}" stop-opacity=".82"/><stop offset=".36" stop-color="${ink}" stop-opacity=".43"/>
        <stop offset=".74" stop-color="${ink}" stop-opacity="${n(.1+castAlpha*.52)}"/>
        <stop offset="1" stop-color="${ink}" stop-opacity="0"/></radialGradient>`;
    }
    return { building, wall, tree, explorer, defs, ground };
  }
  const api = { create };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereGrounding = api;
})();
