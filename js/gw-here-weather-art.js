// LW12.4b. One camera-relative interpretation of the current model sample.
// Neither renderer needs the provider, a location, or a new animation loop.
(() => {
  "use strict";
  const clamp = t => Math.max(0, Math.min(1, t));
  const mix = (a,b,t) => a.map((v,i) => Math.round(v + (b[i]-v)*t));
  const px = n => n.toFixed(1);

  function plan(data, heading) {
    if (!data) return null;
    const c = data.code;
    const storm = c >= 95;
    const snow = (c >= 71 && c <= 77) || c === 85 || c === 86 || data.snowCm > 0;
    const rain = !snow && (c >= 51 || data.precipMm > 0);
    const fog = Math.max(c === 45 || c === 48 ? .78 : 0,
      clamp((5000-data.visibilityM)/4800)*(rain || snow ? .48 : 1));
    const cover = Math.max(data.cloud / 100, fog*.86, rain || snow ? .74 : 0, storm ? .98 : 0);
    const diffuse = clamp((cover-.28)/.72);
    const direct = (1-diffuse**2) * (1-fog);
    // Wind directions describe where it comes from. Positive drift is screen right.
    const wind = clamp(data.windKmh/35);
    const drift = -Math.sin((data.windDeg-heading)*Math.PI/180)*wind;
    const wet = rain || snow;
    const intensity = wet ? Math.max(storm ? 1 : .28, clamp(data.precipMm/2)) : 0;
    return { cover, fog, storm, direct, diffuse, drift, wind, intensity, snow, rain,
      shelter: wet || fog > .65 || wind > .9,
      lean: (.24+.83*wind+.65*Math.abs(drift)) * (drift < 0 ? 1 : -1) };
  }

  // Retain some of the sunset and moonlight, even under the heaviest cloud.
  const overcast = [[105,127,149],[157,177,191],[208,219,221],[81,104,120],[213,222,225],[123,146,166]];
  const midnight = [[15,24,45],[36,49,69],[81,101,122],[32,46,67],[103,126,146],[44,60,84]];
  function palette(p, colors, night) {
    if (!p?.diffuse) return colors;
    return colors.map((original,i) => {
      let target = mix(overcast[i], midnight[i], night);
      if (p.storm) target = mix(target, midnight[i], .55*(1-night));
      if (p.fog) target = mix(target, mix(overcast[2], midnight[2], night), .81*p.fog);
      return mix(original, target, .95*p.diffuse);
    });
  }

  // A cool, diffuse wash under the interactive overlays. The fog bank ends
  // before the walking focus and stays out of the lower part of the screen.
  function air(view, horizon, targetY, sky, night) {
    const p = view.weather;
    if (!p || !p.diffuse && !p.fog) return "";
    const { w,h } = view;
    const opacity = (.095*p.diffuse + .075*Number(p.storm))*(1-.65*night);
    const start = Math.max(0,horizon*.33);
    const end = Math.min(targetY-6,horizon + (targetY-horizon)*(.5+.4*p.fog));
    const haze = .60*p.fog + .13*p.intensity;
    const bank = haze && end>start ? `<defs><linearGradient id="gwWeatherBank" gradientUnits="userSpaceOnUse" x1="0" y1="${px(start)}" x2="0" y2="${px(end)}">
      <stop stop-color="${sky}" stop-opacity="0"/><stop offset=".43" stop-color="${sky}" stop-opacity="${haze.toFixed(2)}"/>
      <stop offset="1" stop-color="${sky}" stop-opacity="0"/></linearGradient></defs>
      <rect y="${px(start)}" width="${w}" height="${px(end-start)}" fill="url(#gwWeatherBank)"/>` : "";
    return `<g data-layer="weather-air" pointer-events="none" aria-hidden="true">
      <rect width="${w}" height="${h}" fill="#273e5b" opacity="${opacity.toFixed(3)}"/>${bank}</g>`;
  }

  // Repeat one band vertically. Two paths animate as a pair, even in storms.
  // Use the existing finite breeze clock so redraws resume instead of restarting.
  function precipitation(view) {
    const { w,h,weather:p,breezeMs:age } = view;
    if (!p?.intensity || age == null || age >= 8000 || view.reduceDecoration || view.walk?.active) return "";
    const snow = p.snow;
    const count = Math.min(24, Math.ceil((7 + p.intensity*12) * Math.sqrt(w*h/90000)));
    const paths = [];
    for (let layer=0; layer<2; layer++) {
      const fall = h/4;
      const dx = p.drift * (snow ? .5 : .26) * fall;
      const duration = snow ? 4000/(1+layer) : 800/(1+layer);
      const length = snow ? .12 : 4+layer*3;
      let d = "";
      for (let i=0; i<count; i++) {
        const x = ((i*.618034+layer*.37)%1) * w;
        const y = ((i*i*.137+i*.227+layer*.65)%1) * fall;
        for (let band=-1; band<4; band++) {
          // Wrap horizontally at each band, drawing a neighbor at the seam.
          const left = ((x+band*dx)%w+w)%w;
          const line = x0 => `M${px(x0)} ${px(y+band*fall)}l${px(length*dx/fall)} ${length}`;
          d += line(left);
          if (left < -dx+4) d += line(left+w);
          if (left > w-dx-4) d += line(left-w);
        }
      }
      paths.push(`<path d="${d}" stroke-width="${snow ? 1.15+layer*.7 : .52+layer*.28}"
        opacity="${snow ? .58+layer*.24 : .29+layer*.16}"
        style="--gw-fall:${px(fall)}px;--gw-drift:${px(dx)}px;animation-duration:${duration}ms;animation-iteration-count:${8000/duration};animation-delay:${-age}ms"/>`);
    }
    return `<g class="gw-precipitation" data-weather="${snow ? "snow" : "rain"}" aria-hidden="true"
      pointer-events="none" fill="none" stroke="${snow ? "#fffefa" : "#def4ff"}" stroke-linecap="round"
      style="animation-delay:${-age}ms">${paths.join("")}</g>`;
  }
  const css = `
    .gw-precipitation { opacity:0 }
    @media (prefers-reduced-motion:no-preference) {
      .gw-precipitation { animation:gwShower 8s linear }
      .gw-precipitation path { animation-name:gwFall; animation-timing-function:linear }
    }
    @keyframes gwFall { to { transform:translate(var(--gw-drift),var(--gw-fall)) } }
    @keyframes gwShower { 0%,100% { opacity:0 } 8%,83% { opacity:1 } }`;
  const api = { plan, palette, air, precipitation, css };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereWeatherArt = api;
})();
