// One screen-space label layout per 3D view. Never measure the DOM on a camera frame.
/* global module */
(function () {
  const short = {
    street: "St", road: "Rd", avenue: "Ave", drive: "Dr", boulevard: "Blvd",
    highway: "Hwy", place: "Pl", court: "Ct", lane: "Ln", northwest: "NW",
    northeast: "NE", southwest: "SW", southeast: "SE", parkway: "Pkwy"
  };
  const compact = name => name.replace(/\b[a-z]+\b/gi, word =>
    Object.hasOwn(short, word.toLowerCase()) ? short[word.toLowerCase()] : word);
  const key = name => compact(name).toLowerCase().replace(/[.\s]+/g, " ").trim();

  // Approximate bold sans-serif advances. Pin the resulting width with SVG
  // textLength so the collision boxes hold even when the device font varies.
  function widthOf(text, size) {
    let em = 0;
    for (const ch of text) {
      em += /[ ilI.,'!|]/.test(ch) ? 0.29 : /[MWmw@…]|[^\x00-\xff]/.test(ch) ? 0.9 :
        /[A-Z]/.test(ch) ? 0.71 : /[rtf-]/.test(ch) ? 0.4 : 0.57;
    }
    return size * em;
  }

  function create(view, large, esc, clip) {
    const { w, h } = view;
    const scale = view.screenScale || (large ? 1.5 : 1);
    const unit = Math.max(0.48, Math.min(large ? 0.85 : 1.45, 1 / scale));
    const font = (large ? 12.5 : 10.5) * unit;
    const boxes = [], names = new Set();
    const limit = large ? 9 : 4;
    function reserve(x, y, halfW, halfH) {
      boxes.push({ x, y, halfW, halfH });
    }

    // Keep names clear of the tool wheel, dock, compact Field Map and quest HUD.
    if (large) {
      const px = 1 / scale;
      reserve(0, h / 2, 66 * px, 120 * px);
      reserve(w / 2, 0, w / 2, (view.navigation ? 122 : 59) * px);
      reserve(w / 2, h, w / 2, 94 * px);
      reserve(w, h, 120 * px, 216 * px);
      view.presence?.reserveLabels?.(reserve, scale);
    } else {
      reserve(w, 0, 29 / scale, 29 / scale);
      reserve(0, h, 91 / scale, 35 / scale);
    }

    function line(text, size, x, y, fill, transform) {
      return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" transform="${transform}" text-anchor="middle" font-family="Arial, sans-serif" font-size="${size.toFixed(2)}" font-weight="700" fill="${fill}" stroke="#201911" stroke-opacity=".94" stroke-width="${(size * 0.26).toFixed(2)}" stroke-linejoin="round" paint-order="stroke" textLength="${widthOf(text,size).toFixed(1)}" lengthAdjust="spacingAndGlyphs">${esc(text)}</text>`;
    }

    function put(layer, name, text, size, fill, ref, x, y, angle = 0, stats = "") {
      const id = key(name);
      if (!id || names.has(id) || names.size >= limit) return "";
      const sub = font * 0.9;
      const width = Math.max(widthOf(text, size), widthOf(stats, sub)) / 2 + 2.6;
      const height = size * 0.68 + (stats ? sub * 0.6 : 0) + 1.6;
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
      const hw = width * c + height * s, hh = width * s + height * c;
      if (!(x >= hw && x <= w-hw && y >= hh && y <= h-hh)) return "";
      if (boxes.some(b => Math.abs(x-b.x) < hw + b.halfW && Math.abs(y-b.y) < hh + b.halfH)) return "";
      reserve(x, y, hw, hh);
      names.add(id);
      // The existing SVG hit tester reads rotation from each text node.
      const transform = `rotate(${(angle*180/Math.PI).toFixed(2)} ${x.toFixed(1)} ${y.toFixed(1)})`;
      return `<g data-layer="${layer}"${ref} aria-label="${esc(name)}">` +
        line(text, size, x, y + size * 0.34 - (stats ? sub * 0.6 : 0), fill, transform) +
        (stats ? line(stats, sub, x, y + size * 0.91, "#fff1cf", transform) : "") + "</g>";
    }

    function landmark(name, p, kind, ref = "", fill, stats = "") {
      if (!name || names.size >= limit || names.has(key(name)) || !p || p.depth <= 0) return "";
      const patch = kind === "patch";
      const size = font * (patch ? 1.16 : 1.05);
      const ink = fill || (kind === "water" ? "#c8f3ff" : kind === "habitat" ? "#dcf8ad" : "#fff3d9");
      const layer = patch ? "patch-label" : "osm-place-label";
      let text = name;
      if (widthOf(text, size) > w * 0.65) {
        let prefix = "";
        for (const ch of name) {
          if (widthOf(prefix + ch + "…", size) > w * 0.65) break;
          prefix += ch;
        }
        text = prefix.trim() + "…";
      }
      for (const dy of [0, -size*1.65, size*1.65]) {
        const at = detail => put(layer, name, text, size, ink, ref, p.x, p.y + dy, 0, detail);
        const result = (stats && stats !== "Patch" && widthOf(stats, font*0.9) <= w*0.65 && at(stats)) || at("");
        if (result) return result;
      }
      return "";
    }

    function roads(candidates) {
      const area = { minIx: 0, maxIx: w, minIy: 0, maxIy: h };
      const segments = [];
      for (const candidate of candidates) {
        const { a, b, cls, distance } = candidate;
        const segment = clip({ix:a.x, iy:a.y}, {ix:b.x, iy:b.y}, area, 0);
        if (!segment) continue;
        const { a: start, b: end } = segment;
        const dx = end.ix-start.ix, dy = end.iy-start.iy;
        const length = Math.hypot(dx, dy);
        if (length < font * 3) continue;
        const score = length + (cls === "major" ? 24 : cls === "street" ? 14 : 0) - distance * 1.8;
        segments.push({ candidate, start, dx, dy, length, score, trail: cls === "trail" });
      }
      segments.sort((a,b) => b.trail - a.trail || b.score - a.score);
      let markup = "", count = 0;
      for (const { candidate, start, dx, dy, length, trail } of segments) {
        if (names.size >= limit || count >= (large ? 5 : 2)) break;
        const { name, ref } = candidate;
        if (names.has(key(name))) continue;
        const text = widthOf(name, font) <= length - 5 ? name : compact(name);
        const width = widthOf(text, font);
        if (width > length - 5) continue;
        const sign = dx < 0 ? -1 : 1;
        const angle = Math.atan2(dy * sign, dx * sign);
        const offset = font * 0.78;
        const inset = (width / 2 + 3) / length;
        for (const t of [0.5, inset, 1-inset]) {
          const x = start.ix + dx*t + dy*sign/length*offset;
          const y = start.iy + dy*t - dx*sign/length*offset;
          const result = put("osm-road-label", name, text, font, trail ? "#ffe493" : "#fff3d9", ref, x, y, angle);
          if (result) {
            markup += result;
            count++;
            break;
          }
        }
      }
      return markup;
    }

    return { reserve, landmark, roads };
  }
  const api = { create };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.GridWildHereLabels = api;
})();
