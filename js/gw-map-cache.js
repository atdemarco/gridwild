// Recent public map bytes only. Saved offline areas and the app shell have
// separate stores. Never intercept fetch or let a range stand in for a file.
(() => {
  const params = new URLSearchParams(window.location.search);
  if (params.get("gwMapCache") === "off") return;
  const MiB = 1024 * 1024;
  const pending = new Map();
  const release = /^https:\/\/assets\.gridwild\.com\/previews\/gridwild_[\w-]+_v\d+\//;
  const base = /^https:\/\/assets\.gridwild\.com\/osm\/protomaps\/[\w./-]*_v\d+_\d{8}[\w./-]*\.pmtiles$/;
  let storage, trimTimer;
  function open() {
    try {
      return storage ||= window.caches?.open("gridwild-map-recent-v1").catch(() => null);
    } catch {
      return null;
    }
  }
  function immutable(control) {
    return /\bimmutable\b/i.test(control) && !/\b(private|no-store|no-cache)\b/i.test(control);
  }

  // Cache keys are returned in insertion order. Trim once per burst, using
  // sizes in the private keys so eviction never needs to load tile bodies.
  async function trim(cache) {
    let bytes = 0, count = 0;
    const keys = await cache.keys();
    const expired = keys.reverse().filter(key => {
      const size = Number(new URL(key.url).searchParams.get("gw_bytes"));
      if (!(size > 0) || count >= 256 || bytes + size > 24 * MiB) return true;
      bytes += size;
      count++;
      return false;
    });
    await Promise.all(expired.map(key => cache.delete(key)));
  }
  function save(cache, key, data, headers) {
    if (!cache) return;
    cache.put(key, new Response(data, { headers })).then(() => {
      if (!trimTimer) trimTimer = window.setTimeout(() => {
        trimTimer = null;
        trim(cache).catch(() => {});
      }, 800);
    }).catch(() => {}); // Storage pressure must never stop a walk.
  }

  function pinned(url) {
    return release.test(url) && /\/(?:manifest|shards_manifest)(?:\.[\w-]+)?\.json$/.test(url)
      && !/[?#]/.test(url);
  }

  // The overview index can exceed the browser HTTP cache's per-file limit.
  async function overview(url, fetchIndex) {
    if (!pinned(url)) return (await fetchIndex()).json();
    const cache = await open();
    const hit = await cache?.match(url, { ignoreSearch: true }).catch(() => null);
    if (hit) {
      try { return await hit.json(); } catch { /* Fetch a clean copy. */ }
    }
    const response = await fetchIndex();
    const data = await response.arrayBuffer();
    const parsed = JSON.parse(new TextDecoder().decode(data));
    if (parsed?.shards?.length && data.byteLength <= 10 * MiB &&
        immutable(response.headers.get("Cache-Control")))
      save(cache, url + "?gw_bytes=" + data.byteLength, data, { "Content-Type": "application/json" });
    return parsed;
  }

  function exactRange(response, offset, length) {
    if (response.status !== 206) return false;
    const range = response.headers.get("Content-Range");
    if (range) return range.startsWith("bytes " + offset + "-" + (offset + length - 1) + "/");
    // The production CDN exposes Content-Length and ETag to the app, but
    // hides Content-Range on cross-origin responses. Check the body too.
    return response.type === "cors" && Number(response.headers.get("Content-Length")) === length;
  }

  async function read(source, key, offset, length, signal, expected) {
    const cache = await open();
    const hit = await cache?.match(key).catch(() => null);
    if (signal.aborted) throw signal.reason;
    if (hit) {
      const etag = hit.headers.get("ETag");
      const data = await hit.arrayBuffer().catch(() => null);
      if (data?.byteLength === length && etag && (!expected || expected === etag))
        return { data, etag, cacheControl: hit.headers.get("Cache-Control") };
    }
    const result = await source.getBytes(offset, length, signal, expected);
    const { data, etag, cacheControl, verifiedRange } = result;
    if (!signal.aborted && verifiedRange && data.byteLength === length && etag &&
        !etag.startsWith("W/") && immutable(cacheControl))
      save(cache, key, data, { ETag: etag, "Cache-Control": cacheControl });
    return result;
  }

  // A shared read belongs to every caller. A discarded Leaflet tile must
  // not cancel the same bytes still needed by the inset or 3D buildings.
  function wrap(source) {
    const url = source.getKey();
    if (!(base.test(url) && !params.has("gwBasemapCache")) &&
        !(release.test(url) && /^[^?#]+\.pmtiles$/.test(url))) return source;
    return {
      getKey: () => url,
      async getBytes(offset, length, signal, expected) {
        if (signal?.aborted) throw signal.reason;
        if (length > MiB) return source.getBytes(offset, length, signal, expected);
        const key = url + "?gw_offset=" + offset + "&gw_bytes=" + length;
        const id = key + "|" + (expected || "");
        let job = pending.get(id);
        if (!job) {
          const controller = new AbortController();
          job = { controller, users: 0, result: read(source, key, offset, length, controller.signal, expected) };
          pending.set(id, job);
        }
        job.users++;
        let cancel;
        try {
          let result = job.result;
          if (signal) {
            const aborted = new Promise((_, reject) => {
              cancel = () => reject(signal.reason);
              signal.addEventListener("abort", cancel, { once: true });
            });
            result = Promise.race([result, aborted]);
          }
          const tile = await result;
          return job.users > 1 ? { ...tile, data: tile.data.slice(0) } : tile;
        } finally {
          if (cancel) signal.removeEventListener("abort", cancel);
          if (--job.users === 0) {
            pending.delete(id);
            if (signal?.aborted) job.controller.abort();
          }
        }
      }
    };
  }
  window.GridWildMapCache = { pinned, overview, exactRange, wrap };
})();
