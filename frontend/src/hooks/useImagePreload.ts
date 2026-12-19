// Preload and persistently cache ALL local Pokémon visual assets once when the
// catalog is available: thumbnails, Gen-5 battle sprites (front + back), and
// full WebP artwork. Disconnecting later never breaks Pokédex cards, team
// builder portraits, or local battle sprites.
import { useEffect, useRef, useState } from "react";
import type { PokedexCatalog } from "../types";
import { getPokemonImage, getPokemonSprite } from "../utils/pokemonAssets";

const ASSET_CACHE_NAME = "pbs-offline-v2";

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

async function warmUrl(src: string, cache: Cache | null): Promise<void> {
  if (cache) {
    try {
      const hit = await cache.match(src);
      if (hit) return;
      const resp = await fetch(src);
      if (resp.ok) {
        await cache.put(src, resp);
        return;
      }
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
  onProgress: () => void
): Promise<void> {
  let cursor = 0;
  const worker = async () => {
    while (cursor < urls.length) {
      const url = urls[cursor++];
      await warmUrl(url, cache);
      onProgress();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
  );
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
    const onProgress = () => {
      loaded += 1;
      setState({ total, loaded, done: loaded >= total });
    };

    void (async () => {
      let cache: Cache | null = null;
      if (typeof caches !== "undefined") {
        try {
          cache = await caches.open(ASSET_CACHE_NAME);
        } catch {
          cache = null;
        }
      }
      await loadBatch(thumbs, 10, cache, onProgress);
      await loadBatch(frontSprites, 10, cache, onProgress);
      await loadBatch(backSprites, 10, cache, onProgress);
      await loadBatch(fulls, 6, cache, onProgress);
    })();
  }, [catalog]);

  return state;
}
