// Pokémon type color palette (no runtime dependencies, safe for unit tests).
//
// Kept separate from format.ts so animation/effect mapping code can resolve a
// move's type color without pulling in the i18n (document-bound) dependency
// graph.

export const MOVE_TYPE_COLORS: Record<string, string> = {
  normal: "#8a8f98",
  fire: "#e8754d",
  water: "#4f8edb",
  electric: "#d6a91d",
  grass: "#55a66b",
  ice: "#56aeb2",
  fighting: "#c45151",
  poison: "#9a62b3",
  ground: "#b98b45",
  flying: "#7387cf",
  psychic: "#cf5e89",
  bug: "#7b9d38",
  rock: "#988044",
  ghost: "#7564a8",
  dragon: "#6256bd",
  dark: "#5f5e68",
  steel: "#7d8a9c",
  fairy: "#c875a2",
};

export const typeColor = (t: string): string => MOVE_TYPE_COLORS[t] ?? "#77839a";
