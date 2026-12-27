// LW12.2. Optional illustration choices for the existing LW12.1 stop clock.
// The weights are art direction, not predictions of species or abundance.
(() => {
  "use strict";
  const groups = new Map();
  function register(kind, names) {
    for (const name of names.split(" ")) groups.set(name,kind);
  }
  // Prefer the actual family/order on a row. Some older cached records have
  // only a genus. Avoid treating all Lepidoptera or Odonata as one silhouette.
  register("songbird","Passeriformes Turdus Poecile Cardinalis Setophaga Zonotrichia Sialia");
  register("waterfowl","Anatidae Anas Branta Aix Aythya Cygnus Mareca Spatula");
  register("dragonfly","Libellulidae Aeshnidae Gomphidae Corduliidae Libellula Anax Sympetrum Erythemis");
  register("butterfly","Nymphalidae Pieridae Papilionidae Lycaenidae Hesperiidae Riodinidae Danaus Papilio Vanessa Junonia Pieris");
  register("moth","Sphingidae Saturniidae Geometridae Noctuidae Erebidae Actias Automeris Hemaris Manduca");
  register("fireflies","Lampyridae Photinus Photuris");

  // Sample from the focus outwards. Bounded even in unusually dense parks.
  // No fetch-capable metadata functions, personal history or data retention.
  function signals(focus, month, read) {
    const scores = Object.create(null);
    if (!read || !focus) return scores;
    const x = Math.floor(focus.ix), y = Math.floor(focus.iy);
    let remaining = 192;
    for (let r=0;r<=4;r++) {
      for (let j=-r;j<=r;j++) for (let i=-r;i<=r;i++) {
        if (Math.max(Math.abs(i),Math.abs(j)) !== r) continue;
        const rows = read(x+i,y+j)?.genera;
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          if (--remaining < 0) return scores;
          if (!(row?.count > 0)) continue;
          const kind = groups.get(row.family_name) || groups.get(row.order_name) || groups.get(row.genus_name);
          if (!kind) continue;
          const months = row.month_counts;
          const current = months?.length === 12 && months[month-1] > 0;
          // Out-of-month records alone can add at most four points.
          const weight = (current ? 6 : 2) + Math.min(2,Math.log2(row.count));
          const prior = scores[kind] || 0;
          scores[kind] = current ? Math.min(12,prior+weight) : Math.max(prior,Math.min(4,prior+weight));
        }
      }
    }
    return scores;
  }

  function choose(world, view, seed, read) {
    const { sun, month } = world.sky;
    const dusk = sun.altitudeDeg <= 2;
    if (sun.altitudeDeg < -10 || (dusk && sun.azimuthDeg <= 180)) return null;
    const plants = world.vegetation?.calendar;
    const green = plants && (world.trees.length || world.habitats.length || world.cells.some(c=>c.tree));
    // Prefer the closest mapped habitat. Broad woods and meadows can span
    // the camera, so also use the land cover of the focus square when known.
    const focus = view.walk?.focus || world.cameraCell;
    const x = Math.floor(focus.ix), y = Math.floor(focus.iy);
    const land = world.cells.find(c=>c.ix===x && c.iy===y)?.osm?.landuseClass ||
      world.habitats.find(c=>c.distance<8)?.landuse;
    const woods = land==="wood" || land==="scrub";
    const open = land==="grass" || land==="cultivated";
    const wet = world.waterArt && (world.water.length || world.habitats.some(c=>c.landuse==="wetland"));
    const warm = plants ? plants.phase===2 || plants.mix<.15 : month>=6 && month<=8;
    const insects = warm || plants?.phase===1;
    if (dusk && !(green && insects)) return null;
    const local = signals(focus,month,read);
    const choices = [];
    let total = 0;
    function add(kind, weight) {
      total += weight + (local[kind] || 0);
      choices.push({kind,total});
    }
    if (dusk) {
      if (warm) add("fireflies",land==="wetland" ? 4 : 2);
      add("moth",woods ? 4 : 2);
    } else {
      add("birds",1);
      if (green || local.songbird) add("songbird",woods ? 5 : 2);
      if (wet && world.water.some(c=>c.closed)) add("waterfowl",3);
      if (insects && sun.altitudeDeg>10) {
        if (green) add("butterfly",open ? 5 : 2);
        if (wet) add("dragonfly",land==="wetland" ? 5 : 3);
      }
      if (green && plants.phase===3 && plants.mix>=.15) add("leaf",4);
    }
    // Mix the clock's lower bits so adjacent stops can pick different art.
    const roll = (Math.imul(seed,0x9e3779b1) >>> 0) / 4294967296 * total;
    return choices.find(c=>roll<c.total).kind;
  }

  function songbird({w}, horizon, wrap, dir) {
    if (!(horizon>94)) return null;
    const span = Math.min(w*.72,340);
    return { sky:wrap(w/2-dir*span/2,horizon*.66,dir,`
      <g class="gw-air-birds" style="--gw-flight:${span.toFixed(1)}px">
        <path fill="#263844" d="M-8-2L-3-.8Q0-2 2-1Q4-3.6 5.8-1.5L8-.8 5.5-.4Q3.5 3-1 1L-3 .3-8 .6Z"/>
        <path fill="#efbc75" d="M-.5.4Q2.5.9 4-.3Q3 2.8-.5.4Z"/>
        <g class="gw-air-wings"><path fill="#2f4858" d="M-2 .5Q-6-3-7-7Q-1-6 2 0Z"/>
        <path fill="#90b5bd" d="M-4-4L0-1L-3-2Z"/></g>
      </g>`) };
  }

  const moth = `<g class="gw-air-moth">
    <g class="gw-air-fold">
      <path fill="#daccaf" stroke="#493b46" stroke-width=".8" d="M0-2Q-6-2-6 3L-3 2L-2 4L0 2L2 4L3 2L6 3Q6-2 0-2Z"/>
      <path d="M-5 1L-3 0L-1 1M1 1L3 0L5 1" fill="none" stroke="#866249" stroke-width="1"/>
    </g>
    <path d="M-2-4L0-2L2-4M0-2V3" fill="none" stroke="#514051" stroke-width="1.1"/>
  </g>`;
  const dragonfly = `<g class="gw-air-dart">
    <g class="gw-air-skitter">
      <path fill="#d8f6f5" fill-opacity=".88" stroke="#2c595c" stroke-width=".55" d="M1 0Q-2-8 3-6L2 0L3 6Q-2 8 1 0M1 0Q-4-7-4-4L0 0L-4 4Q-4 7 1 0"/>
    </g>
    <path d="M-7 0H3" stroke="#173d56" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M-6 0H2" stroke="#69ecf1" stroke-width=".85" stroke-dasharray="2 1"/>
    <circle cx="3" r="1.45" fill="#17565c"/>
  </g>`;
  const duck = `<g class="gw-air-swim">
    <path d="M-13 1L-6 .5L6 0M-8 2H2" stroke="#ddffff" stroke-width=".8" opacity=".78" fill="none"/>
    <path fill="#533d30" stroke="#30353a" stroke-width=".65" d="M-7-3L-3-2Q1-5 5-3L6-1Q-1 2-5-1Z"/>
    <path fill="#d6c8ab" d="M-5-2Q-2-4 2-2L3-.4Q-3 0-5-2"/>
    <path fill="#194841" d="M2-2V-5A2.4 2.4 0 1 1 5-3L5-1.8Z"/>
    <path stroke="#fff6cc" stroke-width=".75" d="M2-2.5L5-2.2"/>
    <path fill="#ffc762" d="M6-5L9-4 6-3.7Z"/>
    <circle cx="5" cy="-5.4" r=".45" fill="#fff3bc"/>
  </g>`;

  // Reuse projected glints, channel midpoints and reeds. Ducks need a pool.
  // A missing or offscreen anchor means a quiet stop, never a land substitute.
  function waterside({w,h,ambient},wrap) {
    const swimming = ambient.kind==="waterfowl";
    let anchor, best = Infinity;
    function water(x,y,scale,pool) {
      if ((swimming && !pool) || scale<10 || x<26 || x>w-26 ||
          y<h*.38 || y>h*.78 || Math.abs(x-w/2)<Math.min(w*.18,70)) return;
      const score = Math.abs(y/h-.6) + Math.abs(Math.abs(x/w-.5)-.28);
      if (score<best) {
        best = score;
        anchor = {x,y};
      }
    }
    function surface() {
      if (!anchor) return "";
      const {x,y} = anchor;
      return wrap(x,y-(swimming?0:5),x<w/2?1:-1,swimming?duck:dragonfly);
    }
    return {water,surface};
  }

  const css = `
    .gw-air-moth,.gw-air-dart,.gw-air-swim { opacity:0 }
    @media (prefers-reduced-motion:no-preference) {
      .gw-air-moth { animation:gwMoth 4.8s ease-in-out var(--gw-lag) }
      .gw-air-dart { animation:gwDart 4.6s ease-in-out var(--gw-lag) }
      .gw-air-skitter { animation:gwSkitter .12s linear var(--gw-lag) 38 }
      .gw-air-swim { animation:gwSwim 5.9s linear var(--gw-lag) }
    }
    @keyframes gwMoth {
      0% { opacity:0; transform:translateY(0) }
      19% { opacity:.95; transform:translate(5px,-14px) rotate(36deg) }
      41% { transform:translate(16px,-10px) rotate(95deg) }
      62% { transform:translate(9px,-5px) rotate(-50deg) }
      79% { opacity:.95; transform:translate(6px,-16px) rotate(8deg) }
      100% { opacity:0; transform:translate(20px,-26px) rotate(50deg) }
    }
    @keyframes gwDart {
      0% { opacity:0; transform:translate(-8px,3px) }
      15%,36% { opacity:1; transform:translate(1px,-2px) }
      45% { transform:translate(20px,-9px) rotate(-15deg) }
      77% { opacity:1; transform:translate(21px,-7px) }
      100% { opacity:0; transform:translate(32px,-15px) rotate(-28deg) }
    }
    @keyframes gwSkitter { 50% { transform:scaleY(.45) } }
    @keyframes gwSwim {
      0% { opacity:0; transform:translateX(-5px) }
      17%,80% { opacity:.96 }
      50% { transform:translateY(-.6px) }
      100% { opacity:0; transform:translateX(5px) }
    }`;
  const api = { choose, signals, songbird, moth, waterside, css };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWildlife = api;
})();
