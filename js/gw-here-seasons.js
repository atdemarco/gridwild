// LW12.3 · Illustrated Atlas walking landscape. Choose the palette once per
// scene, then reuse the existing terrain samples and plant instances.
(() => {
  "use strict";
  const summer = [[29,78,65],[52,126,78],[108,175,82],[193,219,111]];
  const spring = [[55,101,66],[109,161,75],[179,209,102],[241,233,153]];
  const autumn = [[95,69,49],[187,107,47],[233,160,59],[255,210,108]];
  const winter = [[85,83,73],[139,123,89],[187,166,112],[221,207,161]];
  const earth = [189,178,124];
  const mix = (a,b,t) => a.map((n,i) => Math.round(n+(b[i]-n)*t));
  // Northern calendar. The last three columns are fractions of deciduous
  // sites in bloom, in fall color and bare. A site keeps its threshold.
  const months = [
    [winter,[162,157,144],0,0,1],
    [winter,[165,160,143],0,0,.94],
    [spring,[175,174,123],.16,0,.54],
    [spring,[162,183,113],.44,0,.06],
    [spring,[157,181,103],.13,0,0],
    [summer,[152,173,104],0,0,0],
    [summer,[151,167,100],0,0,0],
    [summer,[166,169,104],0,0,0],
    [summer,[181,165,101],0,.25,0],
    [autumn,[191,151,93],0,.87,.04],
    [autumn,[182,151,109],0,.49,.5],
    [winter,[168,159,136],0,.06,.89]
  ];

  function create(month, latitude) {
    if (!Number.isInteger(month) || month<1 || month>12 || !Number.isFinite(latitude)) return null;
    const index = (month-1+(latitude<0 ? 6 : 0))%12;
    const [palette,soil,bloom,fall,bare] = months[index];
    // Match the vegetation calendar's latitude envelope. No weather inference.
    const strength = Math.max(0,Math.min(1,(Math.abs(latitude)-25)/16));
    if (!strength) return null;
    const foliage = summer.map((base,i)=>mix(base,palette[i],strength));
    const ground = mix(earth,soil,strength);
    const bareEnd = strength*bare;
    const bloomEnd = bareEnd+strength*bloom;
    const fallEnd = bloomEnd+strength*fall;
    const dormant = palette===winter;
    const dry = dormant || palette===autumn;
    const cover = {
      wood:mix([37,100,72],foliage[0],.8),
      scrub:mix([112,137,79],foliage[1],.74),
      grass:mix([142,169,82],foliage[2],.86),
      park:mix([90,143,89],foliage[1],.8),
      cultivated:mix([193,139,62],dry ? soil : [150,170,81],.8*strength)
    };

    // Preserve built-up areas and leave the heat layer entirely independent.
    const stoneColors = Array.from({length:7},(_,stone)=>{
      const [r,g,b] = mix(ground,earth,stone/6);
      return [r-stone*1.5,g-stone*3,b+stone*3];
    });
    function crown(shape,seed,r) {
      if (!fallEnd) return shape;
      const site = Math.imul(seed,0x9e3779b1)>>>0;
      const n = site/4294967296;
      if (n<bareEnd) return r<2.5 ? 19 : 13+((site>>>7)&1);
      if (n<bloomEnd && r>=2.5) return 15;
      if (n<fallEnd && fall && r>=2.5) return 16+((site>>>9)%3);
      return shape;
    }
    return {month,foliage,stoneColors,cover,crown,symbols,
      dark:mix([78,77,49],dormant ? [90,81,73] : foliage[0],.62*strength),
      light:mix([255,238,182],dormant ? [221,221,203] : foliage[3],.65*strength)};
  }

  // Each shape is emitted once if visible. All trees retain the same root,
  // shadow, obstruction fade, projection and wind as their summer canopy.
  function symbols(mask,color,bark,edge) {
    let defs = "";
    if (mask & (1<<19)) defs += `<g id="gwCrown19">
      <path fill="none" stroke="${bark}" stroke-width=".29" d="M0 0L0-1.2-.85-2.18M0-1.2L.73-2.12M0-1.2L.08-2.68"/>
    </g>`;
    if (mask & ((1<<13)|(1<<14))) {
      const branches = (id,d,twigs) => `<g id="gwCrown${id}" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path stroke="${color([69,57,56])}" stroke-width=".23" d="${d}"/>
        <path stroke="${color([156,121,87])}" stroke-width=".075" d="${d}"/>
        <path stroke="${bark}" stroke-width=".12" d="${twigs}"/>
      </g>`;
      if (mask & (1<<13)) defs += branches(13,
        "M0 0L-.06-1.06.18-1.78.05-2.72M-.06-1.06L-.72-1.61-.91-2.26M.1-1.53L.78-1.88 1-2.46",
        "M-.7-1.6L-1.2-1.72M-.9-2.19L-.71-2.61M.12-2.15L-.39-2.45-.51-2.88M.07-2.57L.48-2.95M.79-1.9L1.28-2.04M.93-2.25L.71-2.7");
      if (mask & (1<<14)) defs += branches(14,
        "M0 0L.09-.94-.21-1.48-.17-2.62M-.2-1.5L-.89-1.89-1.1-2.35M.09-.94L.69-1.49.68-2.29",
        "M-.84-1.86L-1.26-1.92M-.66-1.77L-.61-2.44M-.16-2.53L-.47-2.91M-.17-2.08L.23-2.39.33-2.79M.65-1.46L1.2-1.91 1.23-2.18M.68-2.11L.94-2.57");
    }
    const canopy = (id,shade,leaf,sun,tip) => `<g id="gwCrown${id}">
      <path fill="${bark}" d="M-.14 0L-.09-1.62H.08L.15 0Z"/>
      <path fill="${color(shade)}" ${edge} d="M-1.23-1.35L-1.31-2.01-.8-2.29-.61-2.74.06-3.02.69-2.72.84-2.33 1.29-2.04 1.19-1.34.64-1.06.19-1.19-.33-.91-.89-1.04Z"/>
      <path fill="${color(leaf)}" d="M-1.17-1.91L-.74-2.25-.55-2.68.05-2.91.63-2.65.79-2.24 1.19-1.96.81-1.51.35-1.64-.11-1.29-.58-1.58-.97-1.48Z"/>
      <path fill="${color(sun)}" d="M-.66-2.29L-.46-2.63.08-2.9.59-2.56.23-2.19-.25-2.04ZM.33-1.89L.75-2.24 1.12-1.95.75-1.71ZM-1.13-1.92L-.8-2.16-.61-1.85-.92-1.7Z"/>
      <path stroke="${color(tip)}" stroke-width=".23" stroke-linecap="round" d="M-.29-2.51l.08-.07M.23-2.3h.09M-.5-1.78h.06M.7-2h.12M.12-1.52h.03"/>
    </g>`;
    if (mask & (1<<15)) defs += canopy(15,[108,99,84],[203,127,134],[255,187,181],[255,245,216]);
    if (mask & (1<<16)) defs += canopy(16,[106,57,43],[187,68,39],[242,105,53],[255,165,81]);
    if (mask & (1<<17)) defs += canopy(17,[112,73,37],[211,137,32],[248,194,53],[255,228,135]);
    if (mask & (1<<18)) defs += canopy(18,[77,45,57],[153,55,64],[209,76,71],[250,136,92]);
    return defs;
  }
  const api = {create};
  if (typeof module!=="undefined" && module.exports) module.exports = api;
  else window.GridWildHereSeasons = api;
})();
