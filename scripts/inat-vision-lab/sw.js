/* global version, urls, self, caches, Response */
const prefix = "gw-vision-lab-";
const name = prefix + version;
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(name);
      await cache.addAll(urls);
      await self.skipWaiting();
    })()
  )
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith(prefix) && k !== name) await caches.delete(k);
      await self.clients.claim();
    })()
  )
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin === self.location.origin && urls.includes(url.pathname))
    e.respondWith(
      caches
        .open(name)
        .then((c) => c.match(url.pathname))
        .then((r) => r || Response.error())
    );
});
