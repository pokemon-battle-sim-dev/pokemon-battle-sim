// Preload and persistently cache ALL local Pokémon visual assets once when the
// catalog is available: thumbnails, Gen-5 battle sprites (front + back), and
// full WebP artwork. Ensures the Service Worker is active and populates the
// exact same Cache API bucket (`pbs-offline-v4`) so disconnecting never breaks
// any Pokémon image anywhere in the app.
import { useEffect, useRef, useState } from "react";
import type { PokedexCatalog } from "../types";
import { getPokemonImage, getPokemonSprite } from "../utils/pokemonAssets";

// v4: full National Dex asset set (4100 files); matches CACHE_NAME in sw.js.
export const ASSET_CACHE_NAME = "pbs-offline-v4";

export interface ImagePreloadState {
  total: number;
  loaded: number;
  done: boolean;
}

function loadImageTag(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

async function waitForServiceWorkerReady(timeoutMs = 1500): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    await Promise.race([
      navigator.serviceWorker.ready.then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    // Non-fatal: continue warming cache directly.
  }
}

async function warmUrl(src: string, cache: Cache | null, swControlsPage: boolean): Promise<void> {
  if (cache) {
    try {
      const hit = await cache.match(src, { ignoreSearch: true });
      if (hit) return;
      const resp = await fetch(src, { credentials: "same-origin" });
      if (resp.ok && !swControlsPage) {
        await cache.put(src, resp);
      }
      return;
    } catch {
      // Fall back to standard image tag warmup.
    }
  }
  await loadImageTag(src);
}

async function loadBatch(
  urls: string[],
  concurrency: number,
  cache: Cache | null,
  swControlsPage: boolean,
  onProgress: () => void
): Promise<void> {
  let cursor = 0;
  const worker = async () => {
    while (cursor < urls.length) {
      const url = urls[cursor++];
      await warmUrl(url, cache, swControlsPage);
      onProgress();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
  );
}

function waitForIdleStart(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(
        () => resolve(),
        { timeout: 1500 }
      );
      return;
    }
    setTimeout(resolve, 1500);
  });
}

export function useImagePreload(catalog: PokedexCatalog | null): ImagePreloadState {
  const [state, setState] = useState<ImagePreloadState>({ total: 0, loaded: 0, done: false });
  const started = useRef(false);

  useEffect(() => {
    if (!catalog || !catalog.names.length || started.current) return;
    started.current = true;

    const names = catalog.names;
    const thumbs = names.map((n) => getPokemonImage(n, "thumb"));
    const frontSprites = names.map((n) => getPokemonSprite(n, "front"));
    const backSprites = names.map((n) => getPokemonSprite(n, "back"));
    const fulls = names.map((n) => getPokemonImage(n, "full"));
    const total = thumbs.length + frontSprites.length + backSprites.length + fulls.length;

    setState({ total, loaded: 0, done: false });
    let loaded = 0;
    let lastFlush = 0;
    const onProgress = () => {
      loaded += 1;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (loaded >= total || now - lastFlush >= 150) {
        lastFlush = now;
        setState({ total, loaded, done: loaded >= total });
      }
    };

    void (async () => {
      await waitForIdleStart();
      await waitForServiceWorkerReady();
      let cache: Cache | null = null;
      if (typeof caches !== "undefined") {
        try {
          cache = await caches.open(ASSET_CACHE_NAME);
        } catch {
          cache = null;
        }
      }
      const swControlsPage =
        typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller);
      // Keep background warmup polite so active UI sprites and API calls never
      // compete for browser HTTP connections on initial load.
      await loadBatch(thumbs, 3, cache, swControlsPage, onProgress);
      await loadBatch(frontSprites, 3, cache, swControlsPage, onProgress);
      await loadBatch(backSprites, 2, cache, swControlsPage, onProgress);
      await loadBatch(fulls, 2, cache, swControlsPage, onProgress);
    })();
  }, [catalog]);

  return state;
}
