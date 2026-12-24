/* GridWild caches only its public interface, never API responses or photo transfers. */
/* global importScripts, caches, self, Request, Response */
importScripts("/offline-manifest.js");
const { version, assets } = self.GW_OFFLINE_MANIFEST;
const PREFIX = "gridwild-shell-";
const CACHE = PREFIX + version;
const paths = new Set(assets.map((asset) => asset.url));
const digest = async (response) =>
  [
    ...new Uint8Array(
      await self.crypto.subtle.digest("SHA-256", await response.clone().arrayBuffer())
    )
  ]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        // Small batches avoid competing with the map and camera on a slow connection.
        for (let offset = 0; offset < assets.length; offset += 4) {
          await Promise.all(
            assets.slice(offset, offset + 4).map(async (asset) => {
              const response = await fetch(
                new Request(asset.url, { cache: "reload", credentials: "omit" })
              );
              if (!response.ok || response.redirected || (await digest(response)) !== asset.sha256)
                throw new Error(
                  "Offline files changed or could not be saved. Retry on a stable connection."
                );
              await cache.put(asset.url, response);
            })
          );
        }
      } catch (error) {
        await caches.delete(CACHE);
        throw error;
      }
      // Updates deliberately wait for all old tabs to close; never reload an editor.
    })()
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })()
  );
});
self.addEventListener("fetch", (event) => {
  const { request } = event,
    url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    request.headers.has("Range")
  )
    return;
  const navigation = request.mode === "navigate" && ["/", "/index.html"].includes(url.pathname);
  const key = navigation ? "/index.html" : url.pathname + url.search;
  // The editor installs these public files only after confirmation. Never
  // refill an evicted file in the background or put them in the startup cache.
  if (
    /^\/assets\/offline-id\/v1\/(?:worker\.js|runtime\.js|utils\.js|litert_wasm_internal\.(?:js|wasm)|vision\.tflite|labels\.json)$/.test(
      key
    )
  ) {
    event.respondWith(
      caches
        .open("gw-photo-id-v1")
        .then(async (cache) => (await cache.match(key)) || Response.error())
    );
    return;
  }
  if (!navigation && !paths.has(key)) return;
  event.respondWith(
    (async () => {
      const cached = await (await caches.open(CACHE)).match(key);
      return cached || fetch(request);
    })()
  );
});
self.addEventListener("message", (event) => {
  if (event.data?.type !== "GRIDWILD_OFFLINE_STATUS" || !event.ports?.[0]) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE),
        keys = await cache.keys();
      const present = new Set(
        keys.map((request) => new URL(request.url).pathname + new URL(request.url).search)
      );
      event.ports[0].postMessage({
        ready: assets.every((asset) => present.has(asset.url)),
        version
      });
    })()
  );
});
