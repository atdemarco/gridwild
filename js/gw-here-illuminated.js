// LW11.2. Finish the existing lens paint in the terrain pass. No textures,
// animation clock or extra terrain geometry. SVG uses one path per near tile.
(() => {
  const night = sky => Math.min(1, Math.max(0, -(sky?.sun?.altitudeDeg ?? 25) / 12));
  const shader = `
    uniform float tileNight;
    vec4 illuminatedHeat(vec4 original, vec2 footprint, float strength) {
      float size = 1. / (max(footprint.x,footprint.y) * pixels);
      if (size <= 3.) return original;
      vec2 q = abs(uv-.5) - .39;
      float rim = (.11 - length(max(q,0.)) - min(max(q.x,q.y),0.)) * size;
      float a = fill.a * smoothstep(-.25,.6,rim);
      vec3 base = fill.rgb / max(fill.a,.001);
      vec3 tint = clamp(mix(vec3(dot(base,vec3(.2126,.7152,.0722))),base,1.56),0.,1.);
      vec3 pearl = mix(tint,vec3(1.,1.,.94),.78);
      float light = .085 + .105 * clamp(strength,0.,1.) + .035 * tileNight;
      // Shallow bevel with a directional catch just inside the pearl rim.
      float bevel = 1. - smoothstep(.5,2.5,rim);
      light += bevel * (.16 + .11 * (uv.y-uv.x));
      vec3 c = mix(tint,pearl,light);
      c = mix(c,pearl,.74 * (1.-smoothstep(.25,1.15,rim)));
      c += .08 * (1.-smoothstep(.05,.5,length(uv-.5)));
      return mix(original,vec4(clamp(c,0.,1.)*a,a),smoothstep(3.,13.,size));
    }`;

  function point(p, next = p, t = 0) {
    return (p.x + (next.x-p.x)*t).toFixed(2) + "," + (p.y + (next.y-p.y)*t).toFixed(2);
  }
  function span(poly) {
    let size = Infinity;
    for (let i = 0; i < 4; i++) {
      const p = poly[i], q = poly[(i+1)%4];
      size = Math.min(size, Math.hypot(p.x-q.x,p.y-q.y));
    }
    return size;
  }
  function tile(poly, rgb, alpha, strength, darkness) {
    const size = span(poly);
    if (size <= 3) return "";
    const t = Math.min(1, (size-3)/10);
    const detail = t*t*(3-2*t);
    const luma = .2126*rgb[0] + .7152*rgb[1] + .0722*rgb[2];
    const light = (.085 + .105*strength + .035*darkness)*.78;
    const color = rgb.slice(0,3).map((v,i) => {
      const tint = Math.min(255,Math.max(0,v+.56*(v-luma)));
      return Math.round(v + detail*(tint + light*((i===2 ? 240 : 255)-tint) - v));
    });
    let path = "";
    for (let i = 0; i < 4; i++) {
      const p = poly[i];
      path += (i ? "L" : "M") + point(p,poly[(i+3)%4],.11*detail) +
        "Q" + point(p) + " " + point(p,poly[(i+1)%4],.11*detail);
    }
    return `<path d="${path}Z" fill="rgba(${color.join(",")},${alpha})" stroke="#fffff0" stroke-opacity="${(.14+.48*detail*alpha).toFixed(2)}" stroke-width="${(.35+.5*detail).toFixed(2)}"/>`;
  }
  function corners(poly) {
    const size = span(poly);
    if (size < 7) return "";
    const t = Math.min(.2,5/size);
    let path = "";
    for (let i = 0; i < 4; i++) {
      const p = poly[i];
      path += "M" + point(p,poly[(i+3)%4],t) + "L" + point(p) + "L" + point(p,poly[(i+1)%4],t);
    }
    return path;
  }
  const accents = d => `<path data-layer="selection-corners" d="${d}" fill="none" stroke="#fff7c8" stroke-width="2.4" stroke-linejoin="round" pointer-events="none"/>`;
  const api = { shader, night, tile, corners, accents };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.GridWildHereIlluminated = api;
})();
