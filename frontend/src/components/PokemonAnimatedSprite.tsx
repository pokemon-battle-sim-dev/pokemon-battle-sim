import { useState, type ImgHTMLAttributes, type SyntheticEvent } from "react";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import type { PokemonSpriteSide } from "../utils/pokemonAssets";
import { resolvePokemonSpriteSources } from "../utils/pokemonSpriteSources";

export interface PokemonAnimatedSpriteProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError"> {
  species: string | null | undefined;
  side?: PokemonSpriteSide;
  /**
   * Called only when the static fallback also fails to load. A failed Gen-1 GIF
   * is handled internally by switching to the static sprite first.
   */
  onFinalError?: (event: SyntheticEvent<HTMLImageElement>) => void;
}

/**
 * Pixel sprite that plays the animated Gen-1 GIF when one exists, switching to
 * the static sprite if the GIF fails or the user prefers reduced motion.
 */
export function PokemonAnimatedSprite({
  species,
  side = "front",
  onFinalError,
  ...imgProps
}: PokemonAnimatedSpriteProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const sources = resolvePokemonSpriteSources(species, side, {
    reducedMotion: prefersReducedMotion,
  });
  const [failedAnimatedSrc, setFailedAnimatedSrc] = useState<string | null>(null);
  const allowAnimated = Boolean(sources.animatedSrc) && !prefersReducedMotion;
  const showingAnimated =
    allowAnimated &&
    sources.animatedSrc !== null &&
    failedAnimatedSrc !== sources.animatedSrc;

  return (
    <img
      {...imgProps}
      src={showingAnimated ? (sources.animatedSrc as string) : sources.fallbackSrc}
      data-sprite-kind={showingAnimated ? "animated" : "static"}
      onError={(event) => {
        if (showingAnimated && sources.animatedSrc) {
          // Retry once with the static sprite before bubbling the failure.
          setFailedAnimatedSrc(sources.animatedSrc);
          return;
        }
        onFinalError?.(event);
      }}
    />
  );
}
