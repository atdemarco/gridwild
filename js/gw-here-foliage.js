// Optional close-up Atlas art. The vegetation layer owns all planting,
// clearance, seasonal colors, shadows and visibility decisions.
(function () {
  "use strict";

  function variant(shape, seed, radius) {
    // Leave distant silhouettes cheap. Choice at walking scale is tied to
    // the site, independent of the order in which the camera finds it.
    if (radius < 2.5 || (seed >>> 12) % 2 === 0) return shape;
    switch (shape) {
      case 0: case 4: return (seed >>> 14) & 1 ? 8 : 9;
      case 1: return 10;
      case 2: return 11;
      case 5: return 12;
      default: return shape;
    }
  }

  // Shared symbols use the same local units and light direction as gwCrown0–7.
  function symbols(mask, { shade, leaf, sun, tip, pine, pineTip, bark, ink, edge }) {
    return [
      // Forked trunk, three spreading fans of foliage.
      mask & 256 ? `<g id="gwCrown8">
        <path fill="${bark}" d="M-.18 0L-.11-.69-.86-1.52-.71-1.56 0-.99.61-1.76.76-1.67.12-.78.17 0Z"/>
        <path fill="${shade}" ${edge} d="M-1.38-1.64L-1.17-2.23-.68-2.35-.46-2.79.19-2.95.59-2.68.72-2.36 1.18-2.25 1.39-1.76 1.16-1.32.61-1.21.33-1.44-.02-1.31-.52-1.42-.94-1.21Z"/>
        <path fill="${leaf}" d="M-1.3-1.7L-1.12-2.2-.62-2.29-.39-1.9-.85-1.58ZM-.61-2.31L-.4-2.74.18-2.88.56-2.6.74-2.05.19-1.67-.32-1.84ZM.38-1.75L.78-2.31 1.14-2.2 1.32-1.75.9-1.48Z"/>
        <path fill="${sun}" d="M-.41-2.62L.19-2.85.55-2.54.28-2.22-.25-2.33ZM.67-1.93L.82-2.26 1.1-2.17 1.26-1.79Z"/>
        <path fill="${tip}" d="M-.15-2.67L.17-2.82.41-2.61Z"/>
      </g>` : "",
      // Uneven, drooping boughs with gaps between them.
      mask & 512 ? `<g id="gwCrown9">
        <path fill="${bark}" d="M-.18 0L-.08-.97-.58-1.74.05-1.37.47-1.94.1-.82.14 0Z"/>
        <path fill="${shade}" ${edge} d="M-1.26-.79L-1.14-2.09-.72-2.58-.26-2.71.07-2.97.81-2.66 1.14-2.07 1.27-.99.95-.61.69-1.31.38-1.12.24-1.67-.24-1.14-.48-1.46-.72-.65-.89-.83-1.03-.55Z"/>
        <path fill="${leaf}" d="M-1.18-1.06L-1.09-2.06-.66-2.55.07-2.89.74-2.61 1.1-2.04 1.15-1.18.86-1.54.66-2.16.43-1.49.07-2.07-.19-1.68-.51-2.16-.79-1.2-.85-1.82Z"/>
        <path fill="${sun}" d="M-.47-2.46L.09-2.85.62-2.59.35-2.07.06-2.42-.15-2.19ZM.66-2.48L1.03-2.02 1.1-1.48.79-1.99Z"/>
      </g>` : "",
      // Slender evergreen. Neither color comes from the deciduous palette.
      mask & 1024 ? `<g id="gwCrown10">
        <path fill="${bark}" d="M-.11 0L0-2 .12 0Z"/>
        <path fill="${ink}" ${edge} d="M0-3.72L-.48-2.31-.28-2.38-.68-1.56-.37-1.67-.78-.64-.14-.32.79-.59.39-1.66.67-1.58.29-2.43.45-2.35Z"/>
        <path fill="${pine}" d="M0-3.59L.37-2.43.15-2.61.59-1.67.21-1.88.7-.65.02-.48-.45-.79-.02-1.68-.34-1.81.02-2.45-.19-2.54Z"/>
        <path fill="${pineTip}" d="M0-3.53L.34-2.49.1-2.67ZM.09-2.48L.54-1.73.27-1.93ZM.18-1.76L.63-.69.32-.87Z"/>
      </g>` : "",
      mask & 2048 ? `<g id="gwCrown11">
        <path fill="${shade}" ${edge} d="M-1.2-.3L-1.02-.8-.6-.89-.3-.56.02-1.18.52-1.32.85-.92.82-.63 1.16-.49 1-.14.06-.04-.92-.08Z"/>
        <path fill="${leaf}" d="M-1.09-.37L-1-.75-.62-.84-.32-.54-.62-.28ZM-.25-.43L.05-1.12.53-1.27.78-.91.55-.47.16-.27Z"/>
        <path fill="${sun}" d="M.1-.98L.49-1.24.76-.91.42-.76ZM.52-.35L.84-.58 1.1-.45.88-.28Z"/>
      </g>` : "",
      mask & 4096 ? `<g id="gwCrown12">
        <path fill="${leaf}" d="M-.81-.07L-1.13-.96-.51-.39-.38-1.32-.1-.57.33-1.05.16-.37 1.08-.87.61-.08Z"/>
        <path stroke="${sun}" stroke-width=".12" fill="none" d="M-.18-.12L-.65-1.09M.16-.09L.64-1.21"/>
        <path fill="${tip}" d="M-.59-.97L-.97-1.23-.83-1.4-.62-1.27ZM.55-1.06L.64-1.42.95-1.54.84-1.24Z"/>
      </g>` : ""
    ].join("");
  }

  function breeze(age, flip, lean = 1) {
    if (age == null) return null;
    let remaining = 10;
    return (seed, r, low, opacity) => {
      if (!remaining || r < 3.25 || opacity < .5) return "";
      remaining--;
      const angle = Math.round(((low ? 5 : 2) + (seed >>> 10) % 3)*lean*10)/10;
      const delay = (seed >>> 5) % 600 - age;
      return ` class="gw-breeze" style="--lean:${angle}deg;--side:${flip};animation-delay:${delay}ms"`;
    };
  }

  // Animate only the use instance. Its origin is the root, outside the
  // projected shadow. Honor changes to reduced motion even during a gust.
  const css = `
    @media (prefers-reduced-motion: no-preference) {
      #gwHereImmersiveViewport .gw-breeze {
        animation: gwCanopyBreeze 4.5s ease-in-out 2;
        transform-origin: 0 0;
      }
    }
    @keyframes gwCanopyBreeze {
      0%, 100% { transform: skewX(0deg) scaleX(var(--side)); }
      23% { transform: skewX(var(--lean)) scaleX(var(--side)); }
      42% { transform: skewX(calc(var(--lean) * -.26)) scaleX(var(--side)); }
      63% { transform: skewX(calc(var(--lean) * .53)) scaleX(var(--side)); }
    }`;
  const api = { variant, symbols, breeze, css };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereFoliage = api;
})();
