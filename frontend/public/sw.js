// Service Worker for full offline-first app shell, static catalog, and artwork.
//
// Strategy:
// - /api/ requests are strictly network-only (never serve stale online battle state).
// - Static catalog (/data/), Vite bundles (/assets/), and all Pokémon artwork
//   (/pokemon_webp/, /pokemon_thumbnails/, /pokemon_sprites/, /pokemon/) use
//   cache-first so disconnecting only affects online battles.
// - Navigation requests (index.html) use network-first with cached shell fallback.

const CACHE_NAME = "pbs-offline-v2";
const PRECACHE_URLS = ["/", "/index.html", "/data/catalog.json"];
const CACHE_FIRST_PREFIXES = [
  "/data/",
  "/assets/",
  "/pokemon_webp/",
  "/pokemon_thumbnails/",
  "/pokemon_sprites/",
  "/pokemon/",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)))
      )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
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

  if (CACHE_FIRST_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const resp = await fetch(req);
        if (resp.ok) {
          cache.put(req, resp.clone());
        }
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
