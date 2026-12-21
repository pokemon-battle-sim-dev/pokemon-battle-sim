/**
 * Pure helpers for the Pokédex catalogue controls.
 *
 * The catalogue has no generation field: every species stores its National
 * Pokédex number, which is enough to place it in one of the nine generations.
 * Favorites are a local, device-only convenience stored as a JSON array of
 * species keys – they never affect battles or account data.
 */

export type PokedexGeneration = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface PokedexGenerationRange {
  id: PokedexGeneration;
  roman: string;
  minId: number;
  maxId: number;
}

/** National Pokédex boundaries for generations I–IX (the bundled catalogue). */
export const POKEDEX_GENERATIONS: readonly PokedexGenerationRange[] = [
  { id: 1, roman: "I", minId: 1, maxId: 151 },
  { id: 2, roman: "II", minId: 152, maxId: 251 },
  { id: 3, roman: "III", minId: 252, maxId: 386 },
  { id: 4, roman: "IV", minId: 387, maxId: 493 },
  { id: 5, roman: "V", minId: 494, maxId: 649 },
  { id: 6, roman: "VI", minId: 650, maxId: 721 },
  { id: 7, roman: "VII", minId: 722, maxId: 809 },
  { id: 8, roman: "VIII", minId: 810, maxId: 905 },
  { id: 9, roman: "IX", minId: 906, maxId: 1025 },
];

export const POKEDEX_FAVORITES_STORAGE_KEY = "pbs.pokedexFavorites.v1";

export interface PokedexFilterState {
  generation: PokedexGeneration | null;
  favoritesOnly: boolean;
  favorites: ReadonlySet<string>;
}

export interface PokedexActiveFilters {
  typeFilter: string | null;
  generation: PokedexGeneration | null;
  favoritesOnly: boolean;
}

export interface PokedexFavoritesStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isPokedexGeneration(value: unknown): value is PokedexGeneration {
  const numeric = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return (
    typeof numeric === "number" &&
    Number.isInteger(numeric) &&
    numeric >= 1 &&
    numeric <= POKEDEX_GENERATIONS.length
  );
}

/** Convert a generation `<select>` value to a numeric generation (or null for "all"). */
export function parsePokedexGeneration(raw: string): PokedexGeneration | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const numeric = Number(trimmed);
  return Number.isInteger(numeric) && isPokedexGeneration(numeric) ? numeric : null;
}

/** National Dex number → generation. Out-of-range dex numbers beyond Gen IX clamp to IX. */
export function generationForPokemonId(id: number): PokedexGeneration | null {
  if (!Number.isFinite(id) || id <= 0) return null;
  const range = POKEDEX_GENERATIONS.find((candidate) => id >= candidate.minId && id <= candidate.maxId);
  return range ? range.id : POKEDEX_GENERATIONS[POKEDEX_GENERATIONS.length - 1].id;
}

/**
 * Filter an already search/type/sort-ordered species list by generation and
 * favorites. Keeps the incoming order so sort controls stay authoritative.
 */
export function filterPokedexSpecies(
  species: readonly string[],
  pokemon: Record<string, { id: number } | undefined>,
  filters: PokedexFilterState
): string[] {
  return species.filter((name) => {
    const entry = pokemon[name];
    if (!entry) return false;
    if (filters.generation !== null && generationForPokemonId(entry.id) !== filters.generation) {
      return false;
    }
    if (filters.favoritesOnly && !filters.favorites.has(name)) return false;
    return true;
  });
}

export function countActivePokedexFilters(filters: PokedexActiveFilters): number {
  return (filters.typeFilter !== null ? 1 : 0) + (filters.generation !== null ? 1 : 0) + (filters.favoritesOnly ? 1 : 0);
}

/** Lenient JSON parser: corrupt/legacy localStorage values degrade to an empty list. */
export function parsePokedexFavorites(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Set<string>();
    for (const item of parsed) {
      if (typeof item === "string" && item.trim()) unique.add(item);
    }
    return [...unique];
  } catch {
    return [];
  }
}

function defaultFavoritesStorage(): PokedexFavoritesStorage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPokedexFavorites(
  storage: PokedexFavoritesStorage | null | undefined = undefined
): string[] {
  const target = storage === undefined ? defaultFavoritesStorage() : storage;
  if (!target) return [];
  try {
    return parsePokedexFavorites(target.getItem(POKEDEX_FAVORITES_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function savePokedexFavorites(
  favorites: Iterable<string>,
  storage: PokedexFavoritesStorage | null | undefined = undefined
): boolean {
  const target = storage === undefined ? defaultFavoritesStorage() : storage;
  if (!target) return false;
  try {
    target.setItem(POKEDEX_FAVORITES_STORAGE_KEY, JSON.stringify([...new Set(favorites)]));
    return true;
  } catch {
    return false;
  }
}

export function togglePokedexFavorite(favorites: readonly string[], name: string): string[] {
  return favorites.includes(name) ? favorites.filter((item) => item !== name) : [...favorites, name];
}
