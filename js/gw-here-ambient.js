// LW12.1. One decorative encounter during an existing breeze, then silence.
// No observation data, pick geometry, polling, render loop or asset requests.
(() => {
  "use strict";
  const cooldown = 18000;
  const end = 7900;
  function choose(sky, calendar, seed) {
    const altitude = sky.sun.altitudeDeg;
    const warm = calendar && (calendar.phase === 2 || calendar.mix < .15);
    if (altitude < -10) return null;
    if (altitude <= 2) return warm && sky.sun.azimuthDeg > 180 ? "fireflies" : null;
    if (calendar?.phase === 3 && calendar.mix >= .15 && seed%3 !== 0) return "leaf";
    if (altitude > 10 && (warm || calendar?.phase === 1) && seed%3 === 0) return "butterfly";
    return "birds";
  }

  // Start times belong to the walking session. A replacement SVG seeks to
  // the same instant, even when its map data arrives partway through a stop.
  function plan(session, world, view, preview, wildlife, cachedRecord) {
    const start = session.breezeStart;
    if (start == null || view.breezeMs == null || view.breezeMs >= end ||
        view.zoom < .65 || view.reduceDecoration || view.walk?.active ||
        world.detail.lightweightMotion || world.look === "woodland" || world.look === "diorama") return null;
    if (session.ambient?.start !== start) {
      if (!preview && session.ambient && start-session.ambient.start < cooldown) return null;
      const cell = world.cameraCell;
      const seed = (Math.imul(cell.ix,73856093) ^ Math.imul(cell.iy,19349663) ^ Math.floor(start)) >>> 0;
      const kind = preview || (wildlife
        ? wildlife.choose(world, view, seed, cachedRecord)
        : choose(world.sky, world.vegetation?.calendar, seed));
      if (!kind) return null;
      session.ambient = { start, seed, kind };
    }
    return session.ambient;
  }

  function frame(view, horizon, wildlife) {
    const { kind, seed } = view.ambient;
    const { w, h, breezeMs: age } = view;
    if (age == null || age >= end || view.walk?.active || view.reduceDecoration || view.zoom < .65) return null;
    const sign = seed%2 ? 1 : -1;
    const delay = 1250 + seed%450 - age;
    const wrap = (x,y,dir,content) =>
      `<g data-ambient="${kind}" aria-hidden="true" pointer-events="none" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${dir} 1)" style="--gw-lag:${delay}ms">${content}</g>`;

    if (kind === "dragonfly" || kind === "waterfowl") return wildlife?.waterside(view,wrap);
    if (kind === "songbird") return wildlife?.songbird(view,horizon,wrap,sign);
    if (kind === "birds") {
      if (!(horizon > 94)) return null;
      const y = Math.min(horizon-28, Math.max(72, horizon*(.42 + (seed%17)/100)));
      const bird = '<path fill="#283242" d="M-6-2.4Q-2-2.8 0-.55Q2-2.8 6-2.4Q2.8-1.9.6.65L0 1.25-.6.65Q-2.8-1.9-6-2.4Z"/>';
      const flock = `<g class="gw-air-birds" style="--gw-flight:${Math.min(w*.64,320).toFixed(1)}px">
        <g class="gw-air-wings">${bird}</g>
        <g transform="translate(-16 6) scale(.72)"><g class="gw-air-wings" style="--gw-beat:390ms">${bird}</g></g>
      </g>`;
      return { sky: wrap(w/2-sign*Math.min(w*.32,160),y,sign,flock) };
    }

    // Pick one already-visible, unobstructed plant away from the avatar.
    // Score it during the normal tree pass, without another projection.
    let anchor, best = Infinity;
    function plant(p, size, opacity, conifer, low, siteSeed) {
      if (opacity < .57 || size < 3 || (kind === "leaf" && (conifer || low)) ||
          p.x < 32 || p.x > w-32 || p.y < h*.41 || p.y > h*.78 ||
          Math.abs(p.x-w/2) < Math.min(w*.22,85)) return;
      const score = Math.abs(p.y/h-.62) + ((siteSeed^seed) & 255)/1500 +
        (kind === "butterfly" && !low ? .1 : 0);
      if (score >= best) return;
      best = score;
      anchor = { x:p.x, y:p.y, size };
    }
    function foreground() {
      if (!anchor) return "";
      const { x,y,size } = anchor;
      const dir = x < w/2 ? 1 : -1;
      if (kind === "moth") return wildlife ? wrap(x,y-size,dir,wildlife.moth) : "";
      if (kind === "leaf") return wrap(x,y-size*2.3,dir,
        `<g class="gw-air-leaf" style="--gw-drop:${(size*2.3).toFixed(1)}px">
          <path d="M-4-2Q3-4 4 1Q-1 4-4-2Z" fill="#e6a045" stroke="#784521" stroke-width=".7"/>
          <path d="M-3-1.5L5 1.6" stroke="#ffdb80" stroke-width=".65"/>
        </g>`);
      if (kind === "butterfly") return wrap(x,y-size,dir,`
        <g class="gw-air-flutter"><g class="gw-air-fold">
          <path d="M0-1Q-3-5-5-4Q-6 0-3 .4Q-5 3-2 3L0 1L2 3Q5 3 3 .4Q6 0 5-4Q3-5 0-1Z" fill="#ffb43e" stroke="#523223" stroke-width="1"/>
          <path d="M-4-3L-2-2M4-3L2-2" stroke="#fff3bd" stroke-width="1.2"/>
        </g><path d="M0-2V2" stroke="#372631" stroke-width="1.2"/></g>`);
      return wrap(x,y-size,dir,[0,1,2].map(i =>
        `<g transform="translate(${i*10-7} ${i===1?-9:0})"><g class="gw-air-glow" style="--gw-offset:${i*730}ms">
          <circle r="4.2" fill="#d2ff78" opacity=".14"/><circle r="2.3" fill="#edff86" opacity=".36"/><circle r="1.1" fill="#ffffbc"/>
        </g></g>`).join(""));
    }
    return { plant, foreground };
  }

  // The outer animation always starts and finishes invisible. Nested wing
  // motions share its offset and also finish within the existing 9.6 s gust.
  const css = `
    #gwHereImmersiveViewport [data-ambient] { display:none }
    .gw-air-birds,.gw-air-flutter,.gw-air-leaf,.gw-air-glow { opacity:0 }
    @media (prefers-reduced-motion:no-preference) {
      body:not(.gw-painting-3d) #gwHereImmersiveViewport [data-ambient] { display:inline }
      .gw-air-birds { animation:gwAirFly 6s linear var(--gw-lag) }
      .gw-air-wings { animation:gwAirBeat 1.45s ease-in-out calc(var(--gw-lag) + var(--gw-beat,0ms)) 4 }
      .gw-air-flutter { animation:gwAirFlutter 4.8s ease-in-out var(--gw-lag) }
      .gw-air-fold { animation:gwAirFold .22s ease-in-out var(--gw-lag) 22 }
      .gw-air-leaf { animation:gwAirLeaf 3.9s ease-in-out var(--gw-lag) }
      .gw-air-glow { animation:gwAirGlow 4.5s ease-in-out calc(var(--gw-lag) + var(--gw-offset)) }
    }
    @keyframes gwAirFly {
      0% { opacity:0; transform:translate(0,4px) }
      14%,82% { opacity:.76 }
      100% { opacity:0; transform:translate(var(--gw-flight),-9px) }
    }
    @keyframes gwAirBeat {
      0%,40%,100% { transform:scaleY(1) }
      16% { transform:scaleY(-.62) }
    }
    @keyframes gwAirFlutter {
      0% { opacity:0; transform:translate(0,0) rotate(-20deg) }
      16% { opacity:1; transform:translate(8px,-11px) rotate(16deg) }
      33% { transform:translate(19px,-8px) rotate(38deg) }
      51% { transform:translate(25px,-19px) rotate(6deg) }
      68% { transform:translate(19px,-24px) rotate(-24deg) }
      82% { opacity:1; transform:translate(26px,-28px) rotate(22deg) }
      100% { opacity:0; transform:translate(37px,-33px) rotate(34deg) }
    }
    @keyframes gwAirFold { 50% { transform:scaleX(.25) } }
    @keyframes gwAirLeaf {
      0% { opacity:0; transform:translate(0,0) rotate(8deg) }
      25% { opacity:1; transform:translate(10px,4px) rotate(60deg) }
      52% { transform:translate(3px,8px) rotate(-24deg) }
      80% { opacity:.95; transform:translate(16px,var(--gw-drop)) rotate(38deg) }
      100% { opacity:0; transform:translate(19px,var(--gw-drop)) rotate(12deg) }
    }
    @keyframes gwAirGlow {
      0% { opacity:0; transform:translate(0,0) }
      23% { opacity:.95; transform:translate(5px,-4px) }
      47% { opacity:.08; transform:translate(7px,-8px) }
      72% { opacity:.9; transform:translate(2px,-12px) }
      100% { opacity:0; transform:translate(7px,-17px) }
    }`;
  const api = { plan, frame, css };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereAmbient = api;
})();
