// Shared landscape art direction. Daylight and relief stay in geographic
// coordinates. Only the projected position of the highlights follows the camera.
/* global module */
(function () {
  const styles = {
    diorama: {
      sky: ["#408ab8", "#9ed9dc", "#ffe4aa"],
      earth: [115, 145, 90],
      leaves: ["#246052", "#43894f", "#80af45", "#c2d85f"],
      walls: [
        [239, 194, 127],
        [217, 155, 97],
        [245, 214, 160]
      ],
      roofs: [
        [198, 86, 48],
        [113, 96, 95],
        [166, 69, 50]
      ],
      ink: "#4b342a"
    },
    woodland: {
      sky: ["#456d86", "#a1c5c3", "#e3e0be"],
      earth: [83, 119, 88],
      leaves: ["#143f42", "#285e4b", "#578948", "#9cbf75"],
      walls: [
        [181, 149, 118],
        [187, 179, 149],
        [160, 137, 117]
      ],
      roofs: [
        [70, 94, 102],
        [111, 90, 73],
        [97, 114, 107]
      ],
      ink: "#263e3c"
    },
    atlas: {
      sky: ["#a8bba9", "#ece0b8", "#fff0bd"],
      earth: [189, 181, 126],
      leaves: ["#154c4b", "#347467", "#80a876", "#bec98c"],
      walls: [
        [243, 217, 163],
        [230, 192, 126],
        [243, 212, 149]
      ],
      roofs: [
        [154, 88, 53],
        [182, 117, 59],
        [126, 131, 115]
      ],
      ink: "#503d31"
    }
  };
  const clamp = (t) => Math.max(0, Math.min(t, 1));
  const css = (rgb) => "rgb(" + rgb.join(",") + ")";
  // Close tonal values keep adjacent blocks together behind the heat and markers.
  const masonry = {
    walls: [[218, 203, 180], [199, 174, 153], [213, 193, 164], [197, 192, 175]],
    roofs: [[129, 129, 121], [149, 124, 109], [126, 132, 134], [149, 141, 124]]
  };
  function sunlight(altitude) {
    return {
      daylight: clamp((altitude + 10) / 17),
      warmth: clamp(1 - Math.abs(altitude - 1) / 19)
    };
  }
  function create(look, sky, heading = 0, classicBuildings = false, vegetation, terrain, atmosphere, view, streetMaterials) {
    const style = Object.hasOwn(styles, look) ? look : "atlas";
    const theme = styles[style];
    const atlas = style === "atlas",
      soft = style === "woodland";
    const materials = atlas && !classicBuildings ? streetMaterials || masonry : theme;
    const altitude = sky.sun.altitudeDeg;
    const { daylight, warmth } = sunlight(altitude);
    const body = altitude < -6 ? sky.moon : sky.sun;
    const illumination = atmosphere?.lighting(sky, daylight, warmth);
    const strength = illumination?.strength ?? 1;
    const angle = (body.azimuthDeg * Math.PI) / 180;
    const lx = Math.sin(angle) * strength,
      ly = Math.cos(angle) * strength;
    const azimuth = ((body.azimuthDeg - heading) * Math.PI) / 180;
    const shadowLength = (0.26 + 0.92 * (1 - clamp(body.altitudeDeg / 78))) * strength;
    const shadowX = -Math.sin(azimuth) * shadowLength;
    const shadowY = Math.cos(azimuth) * shadowLength;
    const ink = daylight < 0.35 ? "#152435" : theme.ink;
    function tint([r, g, b], gain = 1) {
      const d = daylight;
      if (illumination) return illumination.tint(r, g, b, gain);
      return [
        r * (0.38 + 0.62 * d) + warmth * 17,
        g * (0.5 + 0.5 * d),
        b * (0.68 + 0.32 * d) + 24 * (1 - d) - warmth * 9
      ].map((channel) => Math.round(clamp((channel * gain) / 255) * 255));
    }
    // A small lookup table avoids recomputing the lighting palette for every quad.
    const shades = Array.from({ length: 41 }, (_, i) => tint(theme.earth, 0.74 + i * 0.013));
    function ground(x, y, size, a, b, c, d, near) {
      const slope = ((b - a + d - c) * lx + (c - a + d - b) * ly) / (2 * size);
      const relief = Math.max(-0.18, Math.min(0.18, -slope * 3.2));
      const grain = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
      const shade = Math.round(
        20 + relief * 70 + ((grain % 7) - 3) * 0.7 + Math.max(-3, Math.min(3, a + b + c + d))
      );
      return { rgb: shades[shade], alpha: 0.68 + near * 0.19 };
    }
    function wall(seed, dx, dy, winding) {
      const sun = ((dy * lx - dx * ly) * winding) / Math.max(1e-6, Math.hypot(dx, dy));
      if (materials !== theme)
        return css(tint(materials.walls[seed % materials.walls.length], 0.87 + sun * (0.065 + daylight * 0.065)));
      return css(tint(theme.walls[seed % 3], 0.78 + sun * (0.1 + daylight * 0.13)));
    }
    const roofs = materials.roofs.map(color => css(tint(color, 1.02)));
    const roof = (seed) => roofs[seed % roofs.length];
    const facade = materials !== theme ? {
      outline: css(tint([100, 91, 80])),
      glass: css(tint([69, 81, 83])),
      stone: css(tint([247, 231, 201])),
      glow: "#ffcf91"
    } : null;
    const leaves = theme.leaves.map((hex) =>
      css(tint([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))))
    );
    const edge = atlas ? ' stroke="' + ink + '" stroke-width="0.085" stroke-linejoin="round"' : "";
    const [dark, mid, light, tip] = leaves;
    // Reuse three crown silhouettes across the scene. Local +X faces the light.
    function symbols() {
      const round = soft
        ? `<path fill="${dark}" d="M-.88 -1.1a.64 .64 0 0 1 .05-.94Q-.72 -2.81 0 -2.7Q.68 -2.8 .78 -2.1Q1.39 -1.58 .72 -1Q-.08 -.46 -.88 -1.1"/>
        <circle cx=".22" cy="-1.9" r=".8" fill="${mid}"/><circle cx=".55" cy="-1.66" r=".53" fill="${light}"/>
        <path fill="${tip}" d="M-.3 -2.4Q.21 -3 .72 -2.23L.36 -2.28 .13 -2.14Z"/>`
        : `<path fill="${mid}" d="M-1 -1.55L-.7 -2.34 .11 -2.84 .81 -2.3 1.1 -1.54 .53 -.91 -.31 -.77 -.83 -1Z"${edge}/>
        <path fill="${dark}" d="M-1 -1.55L-.31 -.77 .53 -.91 .1 -1.47 -.41 -2.1Z"/>
        <path fill="${light}" d="M-.41 -2.1L.11 -2.84 .81 -2.3 1.1 -1.54 .1 -1.47Z"/>
        <path fill="${tip}" d="M-.41 -2.1L.11 -2.84 .81 -2.3 .16 -2.02Z"/>`;
      const pine = `<path fill="${dark}" d="M0 -3.54L-.69 -2.18H-.43L-.89 -1.51H-.58L-1 -.79Q0 -.4 1 -.79L.58 -1.51H.89L.43 -2.18H.69Z"${edge}/>
        <path fill="${mid}" d="M0 -3.54L.69 -2.18H.43L.89 -1.51H.58L1 -.79L-.12 -.91 .18 -1.6 -.16 -1.68 .14 -2.23 -.12 -2.34Z"/>
        <path fill="${light}" d="M0 -3.54L.69 -2.18 .11 -2.45ZM.43 -2.18L.89 -1.51 .25 -1.76Z"/>`;
      const bush = `<path fill="${mid}" d="M-1 -.2L-.81 -.81 -.34 -.97 .05 -1.3 .56 -1 .97 -.49 .83 -.12 -.24 0Z"${edge}/>
        <path fill="${light}" d="M-.34 -.97L.05 -1.3 .56 -1 .97 -.49 .26 -.63 .02 -.32Z"/>`;
      return [round, pine, bush]
        .map(
          (crown, i) => `<g id="gwCrown${i}">
        ${i === 2 ? "" : '<path fill="' + ink + '" d="M-.105 0L-.08 -1.3H.08L.105 0Z"/>'}${crown}</g>`
        )
        .join("");
    }
    function tree(p, cls, seed, obstructed, small, distanceFade, shade) {
      const shape =
        cls === "scrub" ? 2 : cls === "cemetery" || (cls === "wood" && seed % 3 === 1) ? 1 : 0;
      const r = Math.max(1.35, Math.min(small ? 5.2 : 8.4, p.scale * (0.105 + (seed % 6) * 0.011)));
      const flip = shadowX > 0 ? -1 : 1;
      const shadow = `<ellipse cx="${(shadowX * 0.76).toFixed(2)}" cy="${(shadowY * 0.32).toFixed(2)}" rx="1.12" ry=".32" fill="#0d2423" opacity=".32"/>`;
      const cluster = !small && r > 3 && cls === "wood" && seed % 4 === 0;
      const coverage = typeof obstructed === "function" ? obstructed(p, r * 1.4, r * 3.2) : 0;
      const opacity = obstructed === true ? 0.28 : coverage ? (0.91 * (1 - 0.84 * coverage)).toFixed(2) : 0.91;
      return `<g data-layer="tree" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${r.toFixed(2)})" opacity="${opacity}">
      ${shade ? shade.tree(shape === 2) : shadow}<g transform="scale(${flip} 1)">${cluster ? '<use href="#gwCrown0" transform="translate(-.89 -.1) scale(.64)"/>' : ""}<use href="#gwCrown${shape}"/></g></g>`;
    }
    // A few static sky shapes give the horizon depth without an animation loop.
    function clouds(w, h) {
      const shift = (((heading % 360) + 360) % 360) / 360;
      const y = Math.min(h * 0.33, h * 0.24 + w * 0.05);
      const color = daylight < 0.1 ? "#93afcf" : warmth > 0.35 ? "#ffd596" : "#fff8dc";
      const contour = soft
        ? "M-63 0 Q-50 -8 -32 -6Q-24 -21 -6 -13Q7 -33 27 -12Q43 -15 49 -7L70 0Z"
        : "M-65 0L-49 -5 -29 -6 -21 -14 -9 -12 0 -21 14 -21 26 -12 40 -11 52 -5 67 0Z";
      const shape = atlas
        ? '<path d="M-65 0H64M-46 -3H51M-27 -6H36M-9 -9H23" stroke="' +
          ink +
          '" fill="none" stroke-width=".65"/>'
        : '<path d="' +
          contour +
          '" fill="' +
          color +
          '"/><path d="M-54 0L12 -9 59 0Z" fill="#829eaf" opacity=".42"/>';
      const rows = [];
      for (let i = 0; i < 8; i++) {
        const x = (((i / 8 - shift + 1.5) % 1) - 0.5) * 3.2;
        if (Math.abs(x) > 0.93) continue;
        const scale = (w / 260) * (i % 2 ? 0.86 : 0.58);
        rows.push(
          `<g transform="translate(${(w * (x + 0.5)).toFixed(1)} ${(y - h * (i % 3) * 0.06).toFixed(1)}) scale(${scale.toFixed(3)})">${shape}</g>`
        );
      }
      return `<g opacity="${atlas ? 0.32 : 0.1 + 0.39 * daylight}">${rows.join("")}</g>`;
    }
    const plants = vegetation?.style({ color: rgb => css(tint(rgb)), ink, shadowX, shadowY, view });
    return {
      clouds,
      style,
      atlas,
      soft,
      ink,
      daylight,
      color: (rgb, opacity) => opacity == null ? css(tint(rgb)) : "rgba(" + tint(rgb).join(",") + "," + opacity + ")",
      warmth,
      sky: theme.sky,
      lx,
      ly,
      shadowLength,
      ground: terrain ? terrain.ground(tint, lx, ly, daylight, warmth) : ground,
      wall,
      roof,
      facade,
      symbols: plants?.symbols || symbols,
      tree: plants?.tree || tree
    };
  }
  // Colors produced by GWLenses and the default map styles.
  function rgb(css) {
    if (css[0] === "#") {
      const hex =
        css.length === 4
          ? css
              .slice(1)
              .split("")
              .map((c) => c + c)
              .join("")
          : css.slice(1);
      const n = parseInt(hex, 16);
      return [n >> 16, (n >> 8) & 255, n & 255];
    }
    const parts = css
      .slice(css.indexOf("(") + 1, -1)
      .split(",")
      .map(parseFloat);
    if (!css.startsWith("hsl")) return parts;
    const [h, s, l] = parts;
    const light = l / 100,
      a = (s / 100) * Math.min(light, 1 - light);
    return [0, 8, 4].map((n) => {
      const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
      return 255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    });
  }

  // Combine a lightly sunlit neutral base and the original 2D lens paint
  // into one translucent fill. The lens's contribution is exactly its alpha.
  // Leave some terrain visible and avoid a gray wash on very faint records.
  function heatLight(sky) {
    const { daylight, warmth } = sunlight(sky.sun.altitudeDeg);
    const level = 157 + daylight * 16;
    const base = [level + warmth * 6, level, level + 4 - daylight * 6 - warmth * 4];
    const paints = new Map();
    return (fill, opacity) => {
      const key = fill + "/" + opacity;
      const cached = paints.get(key);
      if (cached) return cached;
      const a = clamp(opacity);
      const under = (1 - a) * 0.78 * Math.min(1, a / 0.22);
      const alpha = a + under;
      const color = under
        ? css(rgb(fill).map((v, i) => Math.round((v * a + base[i] * under) / alpha)))
        : fill;
      const paint = { fill: color, alpha };
      paints.set(key, paint);
      return paint;
    };
  }

  const api = { create, rgb, heatLight };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereLandscape = api;
})();
