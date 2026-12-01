// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Preload the local Pokémon artwork into the browser cache once the Pokédex
// catalog is ready. This is what makes the landing screen's "cache" claim
// honest: after bootstrap, every sprite is already in the browser cache (with
// the nginx immutable Cache-Control header), so browsing the Pokédex / team
// builder / battle feels instant even behind Cloudflare Tunnel.
import { useEffect, useRef, useState } from "react";
import type { PokedexCatalog } from "../types";
import { getPokemonImage } from "../utils/pokemonAssets";

export interface ImagePreloadState {
  total: number;
  loaded: number;
  done: boolean;
}

/** Load a single image URL, resolving regardless of success/failure. */
function loadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

/** Load a list of URLs with bounded concurrency, reporting progress. */
async function loadBatch(
  urls: string[],
  concurrency: number,
  onProgress: () => void
): Promise<void> {
  let cursor = 0;
  const worker = async () => {
    while (cursor < urls.length) {
      const url = urls[cursor++];
      await loadImage(url);
      onProgress();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
  );
}

/**
 * Preload every Pokémon image (thumbnails first, then full artwork) once the
 * catalog is available. Thumbnails finish almost instantly so the UI is usable
 * right away; full artwork keeps loading in the background without blocking.
 */
export function useImagePreload(catalog: PokedexCatalog | null): ImagePreloadState {
  const [state, setState] = useState<ImagePreloadState>({ total: 0, loaded: 0, done: false });
  const started = useRef(false);

  useEffect(() => {
    if (!catalog || !catalog.names.length || started.current) return;
    started.current = true;

    const names = catalog.names;
    const thumbs = names.map((n) => getPokemonImage(n, "thumb"));
    const fulls = names.map((n) => getPokemonImage(n, "full"));
    const total = thumbs.length + fulls.length;

    setState({ total, loaded: 0, done: false });
    let loaded = 0;
    const onProgress = () => {
      loaded += 1;
      setState({ total, loaded, done: loaded >= total });
    };

    void (async () => {
      await loadBatch(thumbs, 8, onProgress);
      await loadBatch(fulls, 4, onProgress);
    })();
  }, [catalog]);

  return state;
}
