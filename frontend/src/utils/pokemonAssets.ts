// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Unified local Pokémon image resolution.
//
// Every Pokémon image in the React app is served from the project's local
// static assets (copied into ``public/`` by scripts/copy-assets.mjs). This is
// the single entry point for mapping a species name to a local image path, so
// no component hand-rolls a path and nothing depends on a remote sprite CDN.

export type PokemonImageVariant = "full" | "thumb";

/**
 * Normalize a species name to the filename key used by the local assets.
 *
 * Handles display-name quirks (spaces, periods, gendered symbols) so names like
 * "Mr. Mime", "Nidoran♀", "Nidoran♂", "Farfetch'd" resolve to the on-disk
 * PokéAPI names ("mr-mime", "nidoran-f", "nidoran-m", "farfetchd").
 */
export function normalizeSpeciesName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[.']/g, "")
    .replace(/♀/g, "-f")
    .replace(/♂/g, "-m")
    .replace(/\s+/g, "-");
}

/**
 * Resolve a species name to a local image URL.
 *
 * ``variant`` selects the image set: ``"full"`` (``public/pokemon/``) or
 * ``"thumb"`` (``public/pokemon_thumbnails/``). Returns an empty string for an
 * empty name so callers can hide/placeholder the image.
 */
export function getPokemonImage(name: string | null | undefined, variant: PokemonImageVariant = "full"): string {
  if (!name) return "";
  const key = normalizeSpeciesName(name);
  // Full artwork is served as WebP (≈85% smaller than the 475×475 PNGs) so the
  // initial download over a tunnel is a few MB instead of ~21 MB. Thumbnails are
  // already tiny PNGs and stay as-is.
  return variant === "thumb" ? `/pokemon_thumbnails/${key}.png` : `/pokemon_webp/${key}.webp`;
}
