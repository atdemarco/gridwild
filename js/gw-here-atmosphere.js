// Illustrated Atlas sky and distance. Both renderers share the same static
// SVG sky, existing elevation bands and a narrow veil over the far ground.
(() => {
  "use strict";
  const clamp = n => Math.min(1, Math.max(0, n));
  const px = n => n.toFixed(1);
  const channel = n => Math.min(255, Math.max(0, Math.round(n)));

  function lighting(sky, daylight, warmth) {
    const moon = clamp(sky.moon.altitudeDeg / 15) * sky.moonPhase;
    const cool = (1 - daylight) * (0.8 + 0.2 * moon);
    const strength = sky.sun.altitudeDeg < -6 ? 0.18 + 0.58 * moon : 0.35 + 0.65 * daylight;
    // Preserve midtones on paths and vegetation even without a visible moon.
    return {
      strength,
      tint(r, g, b, gain) {
        return [
          channel((r * (0.41 + 0.59 * daylight) + warmth * 24 + 3 * cool) * gain),
          channel((g * (0.52 + 0.48 * daylight) + 9 * cool + 4 * warmth) * gain),
          channel((b * (0.68 + 0.32 * daylight) + 32 * cool - 12 * warmth) * gain)
        ];
      }
    };
  }

  // Zenith, upper sky, horizon, ridge, cloud light and cloud shadow.
  const stops = [
    [-16, 0x0c1836, 0x21395c, 0x5c7991, 0x1c3548, 0x869ab6, 0x243653],
    [-8, 0x26395f, 0x756d92, 0xf0a28a, 0x443f5b, 0xffbfab, 0x64587d],
    [1, 0x466b99, 0xe79a83, 0xffd596, 0x835e65, 0xffe4b2, 0xc57d7b],
    [18, 0x357abb, 0x85c5e0, 0xfff0cb, 0x4d797a, 0xfff9e5, 0x9dbfce]
  ];
  function palette(altitude) {
    const i = altitude < -8 ? 0 : altitude < 1 ? 1 : 2;
    const a = stops[i], b = stops[i+1];
    const t = clamp((altitude - a[0]) / (b[0] - a[0]));
    return a.slice(1).map((c, j) => {
      const rgb = [16, 8, 0].map(k => Math.round(((c >> k) & 255) * (1-t) + ((b[j+1] >> k) & 255) * t));
      return rgb;
    });
  }

  // Anchor to the projected ground, including tilt, orbit, zoom and panning.
  function horizon(world, camera) {
    const { focus, sinHeading: dx, cosHeading: dy, project } = camera;
    const b = world.groundBounds;
    const extent = (p, v, min, max) => Math.abs(v) < 1e-6 ? Infinity :
      ((v < 0 ? min : max + 1) - p) / v;
    const reach = Math.max(1, Math.min(extent(focus.ix, dx, b.minIx, b.maxIx),
      extent(focus.iy, dy, b.minIy, b.maxIy)));
    const x = focus.ix + reach * dx, y = focus.iy + reach * dy;
    return { y: project(x, y, world.elevation.zAt(x,y) - 0.16).y, reach };
  }

  const banks = [
    "M-55 0Q-53-4-42-5Q-39-11-28-9C-27-20-16-23-9-18C-1-33 16-28 18-15Q28-17 33-8Q46-9 51-3L60 0Z",
    "M-54 0Q-49-6-35-5Q-26-15-13-11Q-10-17 1-15C10-26 25-20 26-10Q35-12 38-6Q48-7 55 0Z"
  ];
  function clouds(w, y, heading, light, shade, night, angle, weather) {
    if (y < 20 || weather?.cover < .09) return "";
    const cover = weather?.cover ?? .5;
    const dense = weather?.diffuse || 0;
    const rows = [];
    for (let i = 0; i < (dense > .65 ? 20 : 10); i++) {
      if (cover < .35 && i%2) continue;
      const x = 0.5 + angle(heading, i * 36 + 8 + (i>=10 ? 18 : 0)) / 115;
      if (x < -0.31 || x > 1.31) continue;
      const scale = Math.min(w / 260, y / 105) * [0.91,0.49,0.71,0.56][i%4] * (1+.74*dense);
      const top = y * ([0.43,0.71,0.56,0.31,0.67][i%5] - (i>=10 ? .19 : 0));
      rows.push(`<g transform="translate(${px(x*w)} ${px(top)}) scale(${scale.toFixed(2)})">
        <path fill="${light}" d="${banks[i%2]}"/>
        <path fill="${shade}" opacity=".55" d="M-48 0Q-42-4-22-3Q-11-12 1-7Q9-13 20-6L50 0Z"/>
        <path fill="none" stroke="${light}" stroke-width="1.1" stroke-linecap="round" d="M-41 3H24M33 3H49M-14 6H13"/>
      </g>`);
    }
    const opacity = (.81-.54*night) * (1-.5*dense) * (1-.83*(weather?.fog || 0));
    return `<g data-layer="atlas-clouds" opacity="${opacity.toFixed(2)}">${rows.join("")}</g>`;
  }

  function frame(world, view, camera, stars, angle) {
    const { w, h, headingDeg } = view;
    const { sun, moon, phase, moonPhase } = world.sky;
    const night = clamp((-sun.altitudeDeg - 3) / 12);
    const dusk = clamp(1 - Math.abs(sun.altitudeDeg) / 13);
    const effects = view.weather && (typeof module !== "undefined" && module.exports
      ? require("./gw-here-weather-art") : window.GridWildHereWeatherArt);
    const direct = view.weather?.direct ?? 1;
    const base = palette(sun.altitudeDeg);
    const colors = effects ? effects.palette(view.weather,base,night) : base;
    const aerial = view.aerial && (typeof module !== "undefined" && module.exports
      ? require("./gw-here-aerial") : window.GridWildHereAerial)?.create(world, view, colors, night, dusk);
    const [top, mid, sky, ink, pearl, shade] = (aerial?.palette || colors).map(c => "rgb(" + c.join(",") + ")");
    const edge = horizon(world, camera);
    const y = Math.min(camera.targetScreenY - 1, edge.y);
    const depth = Math.max(1, camera.targetScreenY - y);
    const halo = Math.min(h * 0.18, depth * 0.68);
    const mistStart = y - halo * 0.62;
    const mistEnd = y + halo;
    const dome = Math.max(1, y);
    const pos = body => ({
      x: w * (0.5 + angle(headingDeg, body.azimuthDeg) / 115),
      y: dome * (0.86 - 0.77 * Math.pow(clamp(body.altitudeDeg / 85), 0.8))
    });
    const a = pos(sun), m = pos(moon);
    const r = Math.min(10, w * 0.035, h * 0.047);
    const solar = sun.altitudeDeg > -4 && a.x > -r && a.x < w+r;
    const lunar = moon.altitudeDeg > 0 && m.x > -r && m.x < w+r;
    const glow = (name, p, color, opacity) => `<radialGradient id="gw${name}Light" gradientUnits="userSpaceOnUse" cx="${px(p.x)}" cy="${px(p.y)}" r="${px(Math.min(w,h)*0.55)}">
        <stop stop-color="${color}" stop-opacity="${opacity.toFixed(2)}"/>
        <stop offset="1" stop-color="${color}" stop-opacity="0"/>
      </radialGradient>`;
    const defs = `<linearGradient id="gwHereSkyGradient" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${px(dome)}">
        <stop stop-color="${top}"/><stop offset=".57" stop-color="${mid}"/><stop offset="1" stop-color="${sky}"/>
      </linearGradient>${glow("Sun",a,"#fff2ab",0.36+dusk*0.48)}${glow("Moon",m,"#cdeafa",night*moonPhase*0.43)}`;
    const disc = (p, radius, color) => `<circle cx="${px(p.x)}" cy="${px(p.y)}" r="${px(radius)}" fill="${color}"/>`;
    const glowRect = name => `<rect width="${w}" height="${h}" fill="url(#gw${name}Light)"/>`;
    const moonSize = r * 0.77;
    const moonArc = Math.abs(1-2*moonPhase) * moonSize;
    const markup = `<rect width="${w}" height="${h}" fill="url(#gwHereSkyGradient)"/>
      ${direct < 1 ? `<g opacity="${direct.toFixed(2)}">` : ""}
      ${stars(w, dome * 2.24, night * 0.93, headingDeg)}
      ${sun.altitudeDeg > -12 ? glowRect("Sun") : ""}
      ${solar ? `<g data-layer="sun" aria-label="Sun" opacity="${clamp((sun.altitudeDeg+4)/5)}">
        ${disc(a,r*1.45,"rgba(255,242,165,.19)")}${disc(a,r,"#fff7c2")}</g>` : ""}
      ${lunar ? `<g data-layer="moon" aria-label="Moon">${glowRect("Moon")}
        ${disc(m,moonSize,"rgba(174,210,236,.24)")}
        <path transform="translate(${px(m.x)} ${px(m.y)})" fill="#fffbe0" opacity="${0.3+night*0.68}"
          d="M0 ${-moonSize}A${moonSize} ${moonSize} 0 0 1 0 ${moonSize}A${moonArc} ${moonSize} 0 0 ${moonPhase > 0.5 ? 1 : 0} 0 ${-moonSize}Z"/></g>` : ""}
      ${direct < 1 ? "</g>" : ""}
      ${clouds(w, dome, headingDeg, pearl, shade, night, angle, view.weather)}`;

    // One gradient over the distant map, below navigation, names and pins.
    // It ends before the explorer even when zoomed out over a small viewport.
    const mist = aerial ? aerial.mist(y, halo) : mistEnd > 0 ? `<g data-layer="horizon-mist" pointer-events="none">
      <defs><linearGradient id="gwFarMist" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${px(mistStart)}" y2="${px(mistEnd)}">
        <stop stop-color="${sky}" stop-opacity="0"/>
        <stop offset=".36" stop-color="${sky}" stop-opacity="${world.distance?.blend ? ".97" : ".78"}"/>
        <stop offset=".58" stop-color="${sky}" stop-opacity=".38"/>
        <stop offset="1" stop-color="${sky}" stop-opacity="0"/>
      </linearGradient></defs>
      <rect width="${w}" y="${px(mistStart)}" height="${px(mistEnd-mistStart)}" fill="url(#gwFarMist)"/>
    </g>` : "";

    function ridge(band, points, lo, hi, last) {
      if (y < 14 || hi - lo < 3) return "";
      const far = band.ringIndex / last;
      const detailed = world.elevation.detailed;
      const relief = clamp((hi-lo)/160);
      const rise = (detailed ? Math.min(dome * 0.31, h * 0.14) : Math.min(dome * 0.24, h * 0.1)) *
        (aerial ? .54 + .46*relief : 1);
      const scale = Math.max(1, band.distanceCells * world.gridSizeM *
        (detailed ? Math.cos((world.latitude || 0) * Math.PI / 180) : 1));
      const level = y - rise * (aerial ? .05 + far*(.42+.26*relief) : .14 + far*.89);
      const nodes = [];
      const step = w / (band.samples.length - 1);
      // Let partial profiles fade into the mist instead of drawing a vertical
      // wall at the last sample or bridging gaps with invented peaks.
      let previous = -1;
      for (const p of points) {
        if (p.index > previous + 1) {
          nodes.push({x: (previous + 1) * step, y: mistEnd});
          if (p.index > previous + 2) nodes.push({x: (p.index - 1) * step, y: mistEnd});
        }
        previous = p.index;
        const slope = Math.atan2(p.elevationM - world.elevation.baseM, scale);
        const lift = (p.elevationM - lo) / (hi - lo + 46);
        nodes.push({ x: p.index * step,
          y: level - rise * (Math.max(-0.25, Math.min(1, slope*4)) + lift * 0.6) });
      }
      if (previous < band.samples.length-1) nodes.push({ x: (previous + 1) * step, y: mistEnd });
      const first = nodes[0], end = nodes.at(-1);
      let d = "M" + px(first.x) + " " + px(first.y);
      for (let i = 1; i < nodes.length-1; i++) {
        const p = nodes[i], q = nodes[i+1];
        d += "Q" + px(p.x) + " " + px(p.y) + " " + px((p.x+q.x)/2) + " " + px((p.y+q.y)/2);
      }
      d += "L" + px(end.x) + " " + px(end.y);
      if (aerial) return aerial.ridgeLayer(band.ringIndex, far, d, nodes, y);
      d += "V" + h + "H" + px(first.x) + "Z";
      return `<path data-layer="elevation-ridge" d="${d}" fill="${ink}" opacity="${(0.34 - 0.17*far).toFixed(2)}"/>`;
    }
    const opacity = forward => (0.96 - 0.34 * clamp((forward / edge.reach - 0.27) / 0.65)).toFixed(2);
    const roads = night > 0 ? {
      pavement: `rgb(${channel(119-36*night)},${channel(117-21*night)},119)`,
      trail: `rgb(${channel(194-52*night)},${channel(142-19*night)},99)`,
      walkway: `rgb(${channel(228-58*night)},${channel(205-36*night)},170)`
    } : null;
    const reflection = view.ripples ? {
      horizon:y, sky, mid, night, dusk, direct,
      sunX:a.x, moonX:m.x, sunAltitude:sun.altitudeDeg, moonAltitude:moon.altitudeDeg, moonPhase
    } : null;
    const weatherAir = effects?.air(view, y, camera.targetScreenY, sky, night);
    const precipitation = effects?.precipitation(view);
    return { title: phase + " sky", defs, markup, mist, ridge, opacity, roads, aerial, reflection, horizon:y,
      weatherAir, precipitation };
  }
  const api = { frame, lighting };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereAtmosphere = api;
})();
