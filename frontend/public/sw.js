// Service Worker for full offline-first app shell, static catalog, and artwork.
//
// Strategy:
// - /api/ requests are strictly network-only (never serve stale online battle state).
// - Static catalog (/data/), Vite bundles (/assets/), and ALL Pokémon artwork
//   (/pokemon_webp/, /pokemon_thumbnails/, /pokemon_sprites/, /pokemon/) use
//   cache-first with `{ ignoreSearch: true }` so disconnecting only affects
//   online battles.
// - Navigation requests (index.html) use network-first with cached shell fallback.

// v4: full National Dex (1025 species) catalog + sprite sets. Bumping the
// version drops the old 151-species offline cache on activate.
const CACHE_NAME = "pbs-offline-v4";
const PRECACHE_URLS = ["/", "/index.html", "/data/catalog.json", "/favicon.svg"];
const CACHE_FIRST_PREFIXES = [
  "/data/",
  "/assets/",
  "/pokemon_webp/",
  "/pokemon_thumbnails/",
  "/pokemon_sprites/",
  "/pokemon/",
];

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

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
      .then(() => self.clients.claim())
  );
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
        const cached = await cache.match(req, { ignoreSearch: true });
        if (cached) return cached;
        try {
          const resp = await fetch(req);
          if (resp && resp.ok) {
            await cache.put(url.pathname, resp.clone());
          }
          return resp;
        } catch {
          return (await cache.match(url.pathname)) || Response.error();
        }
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
