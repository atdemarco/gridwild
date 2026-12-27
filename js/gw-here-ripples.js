// Illustrated Atlas water for the walking camera. Reuse projected river and
// lake paths as the clip, including where a river meets a mapped water area.
(() => {
  "use strict";
  const clamp = t => Math.max(0, Math.min(1, t));
  const px = n => n.toFixed(1);

  // Follow the same projected discs as the sky, fading out smoothly as the
  // camera turns away. A low sun makes a wider, warmer reflection.
  function light(sky, w) {
    if (!sky) return null;
    const moon = sky.sunAltitude < -5;
    const x = moon ? sky.moonX : sky.sunX;
    const strength = moon
      ? sky.night * sky.moonPhase * clamp(sky.moonAltitude / 9)
      : clamp((sky.sunAltitude + 5) / 6) * (.5 + .5 * sky.dusk);
    const power = strength * (sky.direct ?? 1) * clamp((w * .72 - Math.abs(x - w/2)) / (w * .23));
    if (power < .01) return null;
    return { x, power, tint:moon ? "#d3edff" : sky.dusk > .45 ? "#ffe2a0" : "#fffbda" };
  }

  // A broken column of sky light. Spacing and width increase toward the
  // viewer. No reflected scene, textures or additional elevation samples.
  function streaks(bands, source, top, w, h) {
    for (let i=0; i<42; i++) {
      const t = (i+.5)/42;
      const y = top + (h-top) * (.18*t + .82*t*t);
      const width = (3 + t * 17) * Math.min(1.5,w/260);
      const x = source.x + (Math.sin(i*7.5)+.58*Math.sin(i*2.12))*width*.81;
      const spread = width * (.23 + .49 * (i*17%23)/23);
      bands[i%3] += "M"+px(x-spread)+" "+px(y)+"l"+px(spread*.79)+" -.3 "+px(spread*1.21)+" .3";
      if (i%3) bands[(i+1)%3] += "M"+px(x+width*(i%2?1.2:-1.4))+" "+px(y+1.4)+"h"+px(width*.48);
    }
  }

  function draw({water, streams, narrow, shores, highlights, project, view, art, sky,
                 bank, shallow, base, stroke, moving, channelSites, waterSite}) {
    const {w,h} = view;
    const detail = !moving && !view.reduceDecoration && view.zoom >= .6;
    const age = detail ? view.breezeMs : null;
    const source = light(sky,w);
    const top = Math.max(0,sky?.horizon ?? h*.36);
    const far = sky?.sky || art.color([120,186,196]);
    const near = sky?.mid || art.color([52,116,145]);
    const shape = (id,d) => d ? `<path id="${id}" d="${d}"/>` : "";
    const pool = water ? '<use href="#gwLakeSurface"/>' : "";
    const river = streams ? '<use href="#gwChannelSurface"/>' : "";
    const rim = (color,width,alpha) => shores ?
      `<use href="#gwBankLine" fill="none" stroke="${color}" stroke-width="${width}" opacity="${alpha}"/>` : "";
    const small = stroke(narrow,bank,2.2) + stroke(narrow,base,1.1);
    if (!water && !streams) return small;

    // The river ribbon includes round caps on each segment. Draw its banks
    // behind a solid fill to hide all interior joins. Real banks come from
    // the water layer, which already rejects tile and scene cuts.
    const defs = `<defs>
      ${shape("gwLakeSurface",water)}${shape("gwChannelSurface",streams)}${shape("gwBankLine",shores)}
      <clipPath id="gwWetSurface">${river}${pool}</clipPath>
      <linearGradient id="gwBasinDepth" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${px(top)}" y2="${h}">
        <stop stop-color="${art.color([102,170,181])}"/>
        <stop offset=".42" stop-color="${base}"/>
        <stop offset="1" stop-color="${art.color([28,91,112])}"/>
      </linearGradient>
      <linearGradient id="gwReflectedSky" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${px(top)}" y2="${h}">
        <stop stop-color="${far}" stop-opacity=".52"/>
        <stop offset=".42" stop-color="${near}" stop-opacity=".2"/>
        <stop offset="1" stop-color="${near}" stop-opacity=".07"/>
      </linearGradient>
      ${source ? `<linearGradient id="gwWaterLight" gradientUnits="userSpaceOnUse" x1="${px(source.x-w*.22)}" x2="${px(source.x+w*.22)}" y1="0" y2="0">
        <stop stop-color="${source.tint}" stop-opacity="0"/>
        <stop offset=".5" stop-color="${source.tint}" stop-opacity="${(.45*source.power).toFixed(2)}"/>
        <stop offset="1" stop-color="${source.tint}" stop-opacity="0"/>
      </linearGradient>` : ""}
    </defs>`;
    const wash = id => `<rect width="${w}" height="${h}" fill="url(#${id})"/>`;
    const ripples = ["","",""], specular = ["","",""];
    if (detail) {
      for (let i=0; i<channelSites.length; i++) {
        const {x,y,size} = channelSites[i];
        ripples[i%3] += "M"+px(x-size)+" "+px(y)+"l"+px(size)+" -.3 "+px(size)+" .3";
      }
      // Reproject the existing seeded highlight sites. Only the small wave
      // strokes shift. Their anchors stay put when the user orbits.
      for (const site of highlights) {
        const p = project(site,.035);
        if (p.scale < 6 || p.x < -12 || p.x > w+12 || p.y < 0 || p.y > h) continue;
        waterSite?.(p.x,p.y,p.scale,true);
        const s = Math.min(4,p.scale*.09) * (.7 + site.seed%7/12);
        const band = site.seed%3;
        ripples[band] += "M"+px(p.x-1.7*s)+" "+px(p.y)+"l"+px(s)+" -.4 "+px(1.7*s)+" .4";
        ripples[(band+1)%3] += "M"+px(p.x+.4*s)+" "+px(p.y+.85*s)+"h"+px(1.2*s);
      }
      if (source) streaks(specular,source,top,w,h);
    }
    const waves = ripples.map((d,i) => {
      if (!d && !specular[i]) return "";
      const animation = age == null ? "" :
        ` class="gw-water-wave" style="animation-delay:${i*270-age}ms;--drift:${i===1?-2:1+i*.5}px"`;
      return `<g${animation}>` +
        stroke(d,"#c1f2e9",.74,` opacity="${(.21+.28*art.daylight).toFixed(2)}"`) +
        stroke(specular[i],source?.tint,.94,` opacity="${((source?.power||0)*.88).toFixed(2)}"`) +
        "</g>";
    }).join("");

    return `${defs}${small}
      ${streams ? '<use href="#gwChannelSurface" stroke="'+bank+'" stroke-width="2.1" fill="none"/>' : ""}
      ${rim(bank,4,.8)}
      <g fill="url(#gwBasinDepth)">${river}${pool}</g>
      <g data-layer="water-reflection" clip-path="url(#gwWetSurface)" pointer-events="none">
        ${wash("gwReflectedSky")}${source ? wash("gwWaterLight") : ""}
        ${rim(shallow,9,.2)}${rim(shallow,4,.42)}
        ${waves}
      </g>
      ${rim(art.color([212,233,192]),.82,.78)}`;
  }

  const css = `
    @media (prefers-reduced-motion: no-preference) {
      #gwHereImmersiveViewport .gw-water-wave { animation: gwWaterWave 4.5s ease-in-out 2; }
    }
    @keyframes gwWaterWave {
      0%,100% { transform: translate(0,0); opacity:1; }
      31% { transform: translate(var(--drift),-.6px); opacity:.46; }
      71% { transform: translate(calc(var(--drift) * -.7),.5px); opacity:.78; }
    }`;
  const api = { draw, css };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereRipples = api;
})();
