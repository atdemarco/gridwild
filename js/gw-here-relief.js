/* global module, createImageBitmap, AbortController, Response, caches, DecompressionStream */
// Optional Mapzen Terrarium source. No credentials, player IDs or GPS query strings.
// GridWild coordinates are EPSG:3857 metres divided by the grid size.
(function () {
  const WORLD = 2 * Math.PI * 6378137;
  const packed =
    typeof window !== "undefined" &&
    typeof DecompressionStream === "function" &&
    new URLSearchParams(window.location.search).get("relief3d") !== "png";
  const grouped =
    packed && new URLSearchParams(window.location.search).get("relief3d") !== "single";
  const preview = grouped && ["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? window.GridWildPreviewTerrain : null;
  const pilot = preview === true;
  const BASE = preview === "us"
    ? window.location.origin + "/map-data/terrain/preview-us-m1-g2-v1/"
    : "https://assets.gridwild.com/terrain/" +
      (pilot ? "pilot-m1-g2-v1/" : grouped ? "us-m1-g2-v1/" : packed ? "us-m1-v1/" : "us-v1/");
  const INDEX = BASE + "coverage.json";
  function covered(rows, key) {
    const [z, x, y] = key.split("/").map(Number);
    const spans = rows[z]?.[y] || [];
    for (let i = 0; i < spans.length; i += 2) if (x >= spans[i] && x <= spans[i + 1]) return true;
    return false;
  }
  const CACHE = preview === "us" ? "gw-relief-us-preview-m1-g2-v1"
    : pilot ? "gw-relief-dc-pilot-m1-g2-v1" : grouped ? "gw-relief-m1-g2-v1" : packed ? "gw-relief-m1-v1" : "gw-relief-v1",
    KEY = preview === "us" ? "gw_relief_us_preview_budget_v1" : "gw_relief_budget_v1";
  const MAX_BYTES = 256 * 1024,
    MAX_DAILY = 12;
  const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const address = (z, x, y) => z + "/" + ((x + 2 ** z) % 2 ** z) + "/" + y;
  function plan(origin, size) {
    const keys = [];
    // At most four near and four regional tiles, independent of zoom/heading.
    for (const [z, radius] of [
      [13, 200],
      [11, 1480]
    ]) {
      const n = 2 ** z,
        scale = (n * size) / WORLD,
        r = radius * scale;
      const x = n / 2 + origin.ix * scale,
        y = n / 2 - origin.iy * scale;
      if (!Number.isFinite(x + y) || y < 0 || y >= n) continue;
      const local = [];
      for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++)
        for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(n - 1, Math.floor(y + r)); j++)
          local.push({ key: address(z, i, j), d: (i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2 });
      keys.push(...local.sort((a, b) => a.d - b.d).map((t) => t.key));
    }
    return keys;
  }

  // Pixel centres are half a sample inside the tile. Bilinear interpolation
  // reads the adjacent PNG at a seam and clamps only if the neighbour is absent.
  function level(tiles, size, z) {
    const n = 2 ** z,
      k = (n * size) / WORLD,
      half = n * 128;
    let lastX, lastY, last;
    function pixel(x, y, base) {
      const i = Math.floor(x / 256),
        j = Math.floor(y / 256);
      const other = tiles.get(address(z, i, j));
      if (other) return other[(y & 255) * 256 + (x & 255)];
      return base[
        Math.max(0, Math.min(255, y - lastY * 256)) * 256 +
          Math.max(0, Math.min(255, x - lastX * 256))
      ];
    }
    return (ix, iy) => {
      const x = half + ix * k * 256,
        y = half - iy * k * 256;
      const i = Math.floor(x / 256),
        j = Math.floor(y / 256);
      if (i !== lastX || j !== lastY) {
        lastX = i;
        lastY = j;
        last = tiles.get(address(z, i, j));
      }
      if (!last) return null;
      const a = Math.floor(x - 0.5),
        b = Math.floor(y - 0.5),
        u = x - 0.5 - a,
        v = y - 0.5 - b;
      const p = a - i * 256,
        q = b - j * 256;
      if (p < 0 || q < 0 || p >= 255 || q >= 255)
        return (
          (1 - v) * ((1 - u) * pixel(a, b, last) + u * pixel(a + 1, b, last)) +
          v * ((1 - u) * pixel(a, b + 1, last) + u * pixel(a + 1, b + 1, last))
        );
      const idx = q * 256 + p;
      return (
        (1 - v) * ((1 - u) * last[idx] + u * last[idx + 1]) +
        v * ((1 - u) * last[idx + 256] + u * last[idx + 257])
      );
    };
  }

  // Keep nearby slopes legible and give more vertical space to distant peaks.
  // No artificial hills on level ground. Large drops taper before hiding the trail.
  function height(delta, dx, dy) {
    const z = delta / 5.5;
    const limit = (z < 0 ? 4 : 5.5) + Math.min(18, 0.18 * Math.sqrt(dx * dx + dy * dy));
    return z / Math.sqrt(1 + (z / limit) ** 2);
  }

  function sampler(tiles, size, origin) {
    const fine = level(tiles, size, 13),
      coarse = level(tiles, size, 11);
    const anchor = fine(origin.ix, origin.iy) ?? coarse(origin.ix, origin.iy);
    if (anchor == null) return null;
    return (x, y) => {
      const d = Math.max(Math.abs(x - origin.ix), Math.abs(y - origin.iy));
      const near = d < 196 ? fine(x, y) : null;
      if (near != null && d < 120) return near;
      const far = coarse(x, y);
      if (near == null) return far;
      // With only the fine tiles cached, ease back to the local base.
      if (far == null) return near + (anchor - near) * smooth((d - 120) / 76);
      return near + (far - near) * smooth((d - 120) / 76);
    };
  }

  function unpack(data) {
    const values = new Float32Array(65536);
    for (let i = 0, j = 0; i < values.length; i++, j += 4)
      values[i] = data[j] * 256 + data[j + 1] + data[j + 2] / 256 - 32768;
    return values;
  }
  // Each GWH1 tile contains independent 256 x 256 integer heights. The gzip
  // stream checks its own CRC. Bound expansion before reconstructing samples.
  async function decodePacked(blob, units = 1) {
    if (blob.size > MAX_BYTES || blob.size < 26) throw Error("Bad terrain size");
    const header = new DataView(await blob.slice(0, 8).arrayBuffer());
    if (
      header.getUint32(0) !== 0x47574831 ||
      header.getUint32(4, true) !== units ||
      ![1, 10].includes(units)
    )
      throw Error("Bad terrain format");
    const reader = blob.slice(8).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    const bytes = new Uint8Array(65536 * 4);
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        await reader.cancel();
        throw Error("Oversized terrain data");
      }
      bytes.set(value, length);
      length += value.length;
    }
    const values = new Float32Array(65536);
    let j = 0;
    for (let i = 0; i < values.length; i++) {
      let n = 0,
        shift = 0,
        b;
      do {
        if (j >= length || shift > 21) throw Error("Invalid terrain residual");
        b = bytes[j++];
        n |= (b & 127) << shift;
        shift += 7;
      } while (b & 128);
      const d = (n >>> 1) ^ -(n & 1);
      const v =
        d +
        (i & 255 ? values[i - 1] : 0) +
        (i >= 256 ? values[i - 256] : 0) -
        (i & 255 && i >= 256 ? values[i - 257] : 0);
      if (Math.abs(v) > 32768 * units) throw Error("Elevation out of range");
      values[i] = v;
    }
    if (j !== length) throw Error("Trailing terrain data");
    if (units !== 1) for (let i = 0; i < values.length; i++) values[i] /= units;
    return values;
  }
  async function decodePNG(blob) {
    if (blob.size > MAX_BYTES || !blob.size) throw Error("Invalid terrain tile");
    const image = await createImageBitmap(blob, { colorSpaceConversion: "none" });
    try {
      if (image.width !== 256 || image.height !== 256) throw Error("Invalid DEM size");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      return unpack(ctx.getImageData(0, 0, 256, 256).data);
    } finally {
      image.close();
    }
  }
  function groupAddress(key) {
    const [z, x, y] = key.split("/").map(Number);
    return { path: z + "/" + (x >> 1) + "/" + (y >> 1), slot: (y & 1) * 2 + (x & 1) };
  }
  // GWG1 stores four independent GWH1 streams in NW, NE, SW, SE order.
  // A zero length is an omitted border tile. Only inflate the requested tile.
  async function groupPart(blob, slot) {
    if (blob.size < 20 || blob.size > MAX_BYTES) throw Error("Bad terrain group size");
    const header = new DataView(await blob.slice(0, 20).arrayBuffer());
    if (header.getUint32(0) !== 0x47574731) throw Error("Bad terrain group format");
    let offset = 20,
      part = null;
    for (let i = 0; i < 4; i++) {
      const length = header.getUint32(4 + i * 4, true);
      if (length && length < 26) throw Error("Bad group member");
      if (i === slot && length) part = blob.slice(offset, offset + length);
      offset += length;
    }
    if (offset !== blob.size) throw Error("Bad terrain group offsets");
    return part;
  }
  function reserve(storage, now) {
    // Conservative reservations count interrupted requests too. If storage is
    // unavailable, don't silently start a fresh allowance on every page load.
    try {
      const day = Math.floor(now / 86400000);
      const old = JSON.parse(storage.getItem(KEY) || "null");
      const used = old?.day === day ? old.used : 0;
      if (!Number.isInteger(used) || used < 0 || used >= MAX_DAILY) return false;
      storage.setItem(KEY, JSON.stringify({ day, used: used + 1 }));
      return true;
    } catch {
      return false;
    }
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      covered,
      height,
      unpack,
      plan,
      sampler,
      reserve,
      level,
      decodePacked,
      decodePNG,
      groupAddress,
      groupPart
    };
    return;
  }

  const decode = packed ? decodePacked : decodePNG;
  const groups = new Map();
  const memory = new Map(),
    failed = new Map(),
    targets = new Map();
  let timer,
    running = false,
    pending,
    notify,
    cachePromise;
  function changed(resumed = false) {
    clearTimeout(notify);
    notify = setTimeout(() => window.dispatchEvent(
      new CustomEvent("gwReliefReady", { detail: { resumed } })
    ), 140);
  }
  // Publish coverage last. Back off for 30 minutes if the release is missing.
  let rows,
    retryAt = 0;
  const canFetch = () => navigator.onLine !== false && !navigator.connection?.saveData;
  const options = (signal) => ({
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error"
  });
  async function coverage(cache, signal) {
    if (rows) return rows;
    if (Date.now() < retryAt) return {};
    try {
      const hit = await cache?.match(INDEX).catch(() => null);
      if (!hit && !canFetch()) return {};
      const response = hit || (await fetch(INDEX, options(signal)));
      if (!response.ok) throw Error("Release not ready");
      const index = await response.json();
      if (
        (grouped && index.groupSize !== 2) ||
        (packed && (index.format !== "GWH1" || index.unitsPerMetre !== 1)) ||
        index.version !== 1 ||
        !index.rows?.[11] ||
        !index.rows?.[13]
      )
        throw Error("Wrong coverage");
      rows = index.rows;
      if (cache && !hit)
        await cache.put(INDEX, new Response(JSON.stringify(index))).catch(() => {});
      return rows;
    } catch {
      if (!signal.aborted) retryAt = Date.now() + 30 * 60000;
      return {};
    }
  }
  async function read(key, signal) {
    const group = grouped ? groupAddress(key) : null;
    const url =
      BASE +
      (group
        ? "groups/" + group.path + ".bin"
        : packed
          ? "height/" + key + ".bin"
          : "terrarium/" + key + ".png");
    const unpackBlob = async (blob) => {
      if (!group) return decode(blob);
      const part = await groupPart(blob, group.slot);
      if (!part) return null;
      const values = await decodePacked(part);
      groups.set(url, blob);
      if (groups.size > 8) groups.delete(groups.keys().next().value);
      return values;
    };
    cachePromise ||= window.caches ? caches.open(CACHE).catch(() => null) : Promise.resolve(null);
    const cache = await cachePromise;
    const hit = groups.get(url) || (await cache?.match(url).catch(() => null));
    if (hit) {
      try {
        return await unpackBlob(groups.get(url) || (await hit.blob()));
      } catch {
        groups.delete(url);
        await cache?.delete(url).catch(() => {});
      }
    }
    const saved = await window.GridWildRegions?.terrain(url);
    if (saved) return unpackBlob(new Blob([saved]));
    if (signal.aborted || !canFetch() || !covered(await coverage(cache, signal), key)) return null;
    const charge = () => !signal.aborted && reserve(window.localStorage, Date.now());
    if (!(await (navigator.locks ? navigator.locks.request(KEY, charge) : charge()))) return null;
    const response = await fetch(url, options(signal));
    if (!response.ok || Number(response.headers.get("content-length")) > MAX_BYTES) {
      await response.body?.cancel();
      throw Error("Terrain tile unavailable");
    }
    const blob = await response.blob(),
      values = await unpackBlob(blob);
    if (cache) {
      try {
        await cache.put(url, new Response(blob));
        const keys = (await cache.keys()).filter((k) => k.url !== INDEX);
        for (const old of keys.slice(0, Math.max(0, keys.length - 48))) await cache.delete(old);
      } catch {
        /* memory-only on devices with limited disk space */
      }
    }
    return values;
  }

  function wanted() {
    return [...new Set(Array.from(targets.values()).flat())];
  }
  function stop(owner) {
    targets.delete(owner);
    if (pending && !wanted().includes(pending.key)) pending.controller.abort();
  }
  async function pump() {
    if (running || document.hidden) return;
    running = true;
    try {
      while (!document.hidden) {
        const keys = wanted();
        const key = keys.find((k) => !memory.has(k) && !(failed.get(k) > Date.now()));
        if (!key) break;
        const controller = new AbortController();
        pending = { key, controller };
        const timeout = setTimeout(() => controller.abort(), 8000);
        try {
          const data = await read(key, controller.signal);
          if (!data) throw Error("No tile");
          memory.set(key, data);
          if (memory.size > 16) {
            const discard = [...memory.keys()].find((k) => !keys.includes(k));
            if (discard) memory.delete(discard);
          }
          // Only redraw when a complete resolution becomes available.
          const prefix = key.slice(0, 3);
          if (
            [...targets.values()].some(
              (group) =>
                group.includes(key) &&
                (group.every((k) => !k.startsWith(prefix) || memory.has(k)) ||
                  group.every((k) => memory.has(k) || failed.get(k) > Date.now()))
            )
          )
            changed();
        } catch {
          if (wanted().includes(key)) {
            failed.set(key, Date.now() + 5 * 60000);
            if (failed.size > 64) failed.delete(failed.keys().next().value);
            if (
              [...targets.values()].some(
                (group) =>
                  group.includes(key) &&
                  group.every((k) => memory.has(k) || failed.get(k) > Date.now())
              )
            )
              changed();
          }
        } finally {
          clearTimeout(timeout);
          pending = null;
        }
      }
    } finally {
      running = false;
    }
  }
  function request(owner, origin, size) {
    const keys = plan(origin, size);
    if (keys.join() !== targets.get(owner)?.join()) {
      targets.set(owner, keys);
      if (pending && !wanted().includes(pending.key)) pending.controller.abort();
      clearTimeout(timer);
      timer = setTimeout(pump, 350);
    } else if (
      !running &&
      keys.some((k) => !memory.has(k) && failed.has(k) && failed.get(k) <= Date.now())
    ) {
      pump();
    }
    // Capture one immutable set for the mesh, overlays and picking. A partially
    // decoded tile must never change the ground under a retained WebGL buffer.
    const waiting = keys.some((k) => !memory.has(k) && !(failed.get(k) > Date.now()));
    // Don't expose seams or cliffs at a partially downloaded tile boundary.
    // If one level is incomplete, use the other level or the classic fallback.
    const usable = new Map();
    for (const z of ["13/", "11/"]) {
      const group = keys.filter((k) => k.startsWith(z));
      if (group.every((k) => memory.has(k))) for (const k of group) usable.set(k, memory.get(k));
    }
    const source = sampler(usable, size, origin);
    return { source, waiting };
  }
  window.addEventListener("online", () => {
    failed.clear();
    retryAt = 0;
    targets.clear();
    changed();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      targets.clear();
      pending?.controller.abort();
    } else changed(true);
  });
  window.addEventListener("gwReliefChange", () => {
    targets.clear();
    pending?.controller.abort();
  });
  window.GridWildHereRelief = { request, height, stop,
    offline: grouped && !preview ? { base: BASE, index: INDEX, covered, groupAddress, groupPart, decodePacked } : null
  };
})();
