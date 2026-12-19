// Lightweight Service Worker for offline-ready app shell & static artwork.
//
// Strategy:
// - /api/ requests are always network-only (never serve stale battle state).
// - Immutable artwork (/pokemon_webp/, /pokemon_thumbnails/, /pokemon_sprites/,
//   /assets/) uses cache-first so sprites and Vite bundles load instantly offline.
// - Navigation requests (index.html) use network-first with cached shell fallback.

const CACHE_NAME = "pbs-offline-v1";
const IMMUTABLE_PREFIXES = [
  "/assets/",
  "/pokemon_webp/",
  "/pokemon_thumbnails/",
  "/pokemon_sprites/",
  "/pokemon/",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(["/", "/index.html"]).catch(() => undefined))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (IMMUTABLE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const resp = await fetch(req);
        if (resp.ok) cache.put(req, resp.clone());
        return resp;
      })
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("/index.html", copy));
          }
          return resp;
        })
        .catch(async () => (await caches.match("/index.html")) || Response.error())
    );
  }
});
