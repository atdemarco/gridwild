// Full-screen Atlas aerial perspective. The existing sky supplies the time,
// terrain samples and camera. No additional render pass or elevation reads.
(() => {
  "use strict";
  const clamp = n => Math.max(0, Math.min(1, n));
  const px = n => n.toFixed(1);
  const rgb = c => "rgb(" + c.join(",") + ")";
  const mix = (a,b,t) => a.map((v,i) => Math.round(v + (b[i]-v)*t));
  const facing = degrees => (1 + Math.cos(degrees * Math.PI/180)) * .5;

  function create(world, view, colors, night, dusk) {
    const { sun, moon, moonPhase } = world.sky;
    const { headingDeg, w, h } = view;
    const direct = view.weather?.direct ?? 1;
    const solar = facing(headingDeg - sun.azimuthDeg) ** 3 * direct;
    const lunar = facing(headingDeg - moon.azimuthDeg) ** 3 * moonPhase * clamp(moon.altitudeDeg/15) * direct;
    // Keep the afterglow concentrated toward the sun. Looking away at
    // twilight reveals the cool side of the sky instead of a second sunset.
    const back = dusk * (1-solar) * direct;
    const daylight = clamp((sun.altitudeDeg-1)/17);
    const [zenith, upper, edge, ridge, cloud, shade] = colors;
    const top = mix(zenith, [38,62,111], .35*back);
    const mid = mix(upper, [108,120,169], .74*back);
    let sky = mix(edge, [180,218,231], daylight*(.93-.48*solar)*direct);
    sky = mix(sky, [191,167,190], .9*back);
    sky = mix(sky, [124,161,198], night*lunar*.68);
    const rock = mix(mix(ridge, [67,74,114], .8*back), [29,74,108], daylight*.74*direct);
    const haze = mix(mix(sky, rock, .28 + .17*night), [160,198,211], daylight*.44*direct);
    const pearl = mix(cloud, [213,188,204], .7*back);
    const rim = mix(pearl, [171,204,231], night);
    const extent = world.groundBounds;
    // Use a stable radius as the camera rotates across a corner of the map.
    // Keep the immediate walking area clear even at short render distance.
    const reach = Math.max(32, .5 * Math.min(extent.maxIx-extent.minIx+1, extent.maxIy-extent.minIy+1));
    const radius = Math.max(24, reach*(1-.64*(view.weather?.fog || 0)));
    const uniform = [...haze.map(v => v/255), 1/radius];
    const side = body => Math.sin((body.azimuthDeg-headingDeg)*Math.PI/180);
    const lightSide = ((1-night)*side(sun) + night*side(moon)*moonPhase)*direct;

    // SVG fallback samples the same smoothstep as the WebGL ground vertices,
    // once at the center of each coarse quad. Fine lens tiles stay separate.
    function ground(color, distance) {
      const t = clamp((distance/radius - .26)/.74);
      return t ? mix(color, haze, .93*t*t*(3-2*t)) : color;
    }

    function mist(y, halo) {
      const start = y-halo*.65, end = y+halo*.94;
      if (end <= 0 || y <= 0) return "";
      const alpha = .69*clamp(y/18);
      return `<g data-layer="horizon-mist" pointer-events="none">
        <defs><linearGradient id="gwFarMist" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${px(start)}" y2="${px(end)}">
          <stop stop-color="${rgb(haze)}" stop-opacity="0"/>
          <stop offset=".28" stop-color="${rgb(haze)}" stop-opacity="${(alpha*.52).toFixed(2)}"/>
          <stop offset=".41" stop-color="${rgb(haze)}" stop-opacity="${alpha.toFixed(2)}"/>
          <stop offset=".63" stop-color="${rgb(haze)}" stop-opacity="${(alpha*.32).toFixed(2)}"/>
          <stop offset="1" stop-color="${rgb(haze)}" stop-opacity="0"/>
        </linearGradient></defs>
        <rect width="${w}" y="${px(start)}" height="${px(end-start)}" fill="url(#gwFarMist)"/>
      </g>`;
    }

    // Join consecutive uphill or downhill segments before shading. This
    // keeps the lighting tied to the slope rather than the sample spacing.
    function facets(nodes, y, far) {
      if (Math.abs(lightSide)<.05) return "";
      let lit = "", dark = "", face = "", start, end;
      const amount = clamp(Math.abs(lightSide)*2) * (1-.48*far);
      const pair = p => px(p.x)+" "+px(p.y);
      function finish() {
        if (!face) return;
        const slope = end.y-start.y;
        const low = slope>0 ? end : start, high = slope>0 ? start : end;
        const rise = low.y-high.y;
        const drop = Math.min((y-low.y)*.82, rise*1.45);
        if (drop>2 && Math.abs(end.x-start.x)>3) {
          const dx = low.x-high.x;
          const fold = [
            {x:high.x+dx*.16, y:high.y+rise*.76},
            {x:high.x+dx*.13, y:low.y+drop*.12},
            {x:high.x+dx*.67, y:low.y+drop}
          ];
          if (slope>0) fold.reverse();
          const path = face + "L" + fold.map(pair).join(" ") + "Z";
          if (lightSide*slope>0) lit+=path;
          else dark+=path;
        }
        face="";
      }
      for (let i=1; i<nodes.length-1; i++) {
        const a=nodes[i-1], b=nodes[i], c=nodes[i+1];
        if (Math.max(a.y,b.y,c.y)>=y) { finish(); continue; }
        const p = i===1 ? a : {x:(a.x+b.x)/2, y:(a.y+b.y)/2};
        const q = {x:(b.x+c.x)/2, y:(b.y+c.y)/2};
        if (face && (q.y-p.y)*(end.y-start.y)<=0) finish();
        if (!face) {
          start=p;
          face="M"+pair(p);
        }
        end=q;
        face+="Q"+pair(b)+" "+pair(q);
        if (i===nodes.length-2) { face+="L"+pair(c); end=c; }
      }
      finish();
      const wash = (d,color,a) => d ? `<path d="${d}" fill="${color}" opacity="${(a*amount).toFixed(3)}"/>` : "";
      return wash(lit,rgb(rim),.13+.04*dusk) + wash(dark,"#16223f",.15);
    }

    // Opaque crests hide the sky behind the mountains. Each band lightens
    // toward the valley floor, meeting the same air color as the terrain.
    function ridgeLayer(index, far, d, nodes, y) {
      const id = "gwRange" + index;
      const high = Math.min(...nodes.map(p=>p.y));
      const bottom = Math.max(high+1,y);
      const crest = mix(rock, sky, .04 + .53*far);
      const valley = mix(crest, haze, .5 + .18*(1-far));
      const edgeLight = .11 + .27*((1-night)*solar+night*lunar);
      return `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${px(high)}" y2="${px(bottom)}">
        <stop stop-color="${rgb(crest)}"/><stop offset=".7" stop-color="${rgb(valley)}"/>
        <stop offset="1" stop-color="${rgb(haze)}"/></linearGradient></defs>
        <path data-layer="elevation-ridge" d="${d}V${h}H${px(nodes[0].x)}Z" fill="url(#${id})"/>
        ${facets(nodes,y,far)}
        <path d="${d}" fill="none" stroke="${rgb(rim)}" stroke-width=".65" opacity="${edgeLight.toFixed(2)}"/>`;
    }
    return { palette:[top,mid,sky,rock,pearl,shade], uniform, ground, mist, ridgeLayer };
  }
  const api = { create };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereAerial = api;
})();
