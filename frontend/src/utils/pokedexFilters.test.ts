import { describe, expect, it } from "vitest";
import {
  POKEDEX_FAVORITES_STORAGE_KEY,
  POKEDEX_GENERATIONS,
  countActivePokedexFilters,
  filterPokedexSpecies,
  generationForPokemonId,
  isPokedexGeneration,
  loadPokedexFavorites,
  parsePokedexFavorites,
  parsePokedexGeneration,
  savePokedexFavorites,
  togglePokedexFavorite,
  type PokedexFavoritesStorage,
} from "./pokedexFilters";

describe("pokedex generation ranges", () => {
  it("covers every National Dex id from 1 to 1025 with contiguous ranges", () => {
    expect(POKEDEX_GENERATIONS[0].minId).toBe(1);
    expect(POKEDEX_GENERATIONS[POKEDEX_GENERATIONS.length - 1].maxId).toBe(1025);
    POKEDEX_GENERATIONS.forEach((range, index) => {
      if (index > 0) expect(range.minId).toBe(POKEDEX_GENERATIONS[index - 1].maxId + 1);
      expect(range.maxId).toBeGreaterThanOrEqual(range.minId);
    });
  });

  it.each([
    [1, 1], [151, 1], [152, 2], [251, 2], [252, 3], [386, 3], [387, 4], [493, 4],
    [494, 5], [649, 5], [650, 6], [721, 6], [722, 7], [809, 7], [810, 8], [905, 8],
    [906, 9], [1025, 9],
  ])("maps dex #%i to generation %i", (id, generation) => {
    expect(generationForPokemonId(id)).toBe(generation);
  });

  it("returns null for invalid dex numbers and clamps above Gen IX", () => {
    expect(generationForPokemonId(0)).toBeNull();
    expect(generationForPokemonId(-3)).toBeNull();
    expect(generationForPokemonId(Number.NaN)).toBeNull();
    expect(generationForPokemonId(1026)).toBe(9);
  });

  it("validates generation select values", () => {
    expect(isPokedexGeneration("3")).toBe(true);
    expect(isPokedexGeneration(9)).toBe(true);
    expect(isPokedexGeneration("0")).toBe(false);
    expect(isPokedexGeneration("10")).toBe(false);
    expect(isPokedexGeneration("")).toBe(false);
    expect(isPokedexGeneration("all")).toBe(false);
  });

  it("parses generation select values into numeric generations", () => {
    expect(parsePokedexGeneration("1")).toBe(1);
    expect(parsePokedexGeneration(" 9 ")).toBe(9);
    expect(typeof parsePokedexGeneration("3")).toBe("number");
    expect(parsePokedexGeneration("")).toBeNull();
    expect(parsePokedexGeneration("0")).toBeNull();
    expect(parsePokedexGeneration("10")).toBeNull();
    expect(parsePokedexGeneration("9.5")).toBeNull();
    expect(parsePokedexGeneration("all")).toBeNull();
  });
});

describe("filterPokedexSpecies", () => {
  const pokemon = {
    bulbasaur: { id: 1 },
    charizard: { id: 6 },
    chikorita: { id: 152 },
    sprigatito: { id: 906 },
    missingno: undefined,
  };
  const names = ["bulbasaur", "chikorita", "charizard", "sprigatito", "missingno"];

  it("keeps incoming order when no extra filter is active", () => {
    expect(
      filterPokedexSpecies(names, pokemon, {
        generation: null,
        favoritesOnly: false,
        favorites: new Set(),
      })
    ).toEqual(["bulbasaur", "chikorita", "charizard", "sprigatito"]);
  });

  it("filters by generation", () => {
    expect(
      filterPokedexSpecies(names, pokemon, {
        generation: 1,
        favoritesOnly: false,
        favorites: new Set(),
      })
    ).toEqual(["bulbasaur", "charizard"]);
    expect(
      filterPokedexSpecies(names, pokemon, {
        generation: 9,
        favoritesOnly: false,
        favorites: new Set(),
      })
    ).toEqual(["sprigatito"]);
  });

  it("combines generation and favorites-only filters", () => {
    const favorites = new Set(["bulbasaur", "sprigatito"]);
    expect(
      filterPokedexSpecies(names, pokemon, { generation: 1, favoritesOnly: true, favorites })
    ).toEqual(["bulbasaur"]);
    expect(
      filterPokedexSpecies(names, pokemon, { generation: null, favoritesOnly: true, favorites })
    ).toEqual(["bulbasaur", "sprigatito"]);
  });

  it("counts active filters for the toolbar badge", () => {
    expect(countActivePokedexFilters({ typeFilter: null, generation: null, favoritesOnly: false })).toBe(0);
    expect(countActivePokedexFilters({ typeFilter: "fire", generation: 1, favoritesOnly: true })).toBe(3);
  });
});

describe("favorites persistence", () => {
  it("parses valid arrays, removes duplicates/non-strings, and survives corrupt data", () => {
    expect(parsePokedexFavorites('["bulbasaur","pikachu","bulbasaur","", 7, null]')).toEqual([
      "bulbasaur",
      "pikachu",
    ]);
    expect(parsePokedexFavorites("not json")).toEqual([]);
    expect(parsePokedexFavorites('{"bulbasaur":true}')).toEqual([]);
    expect(parsePokedexFavorites(null)).toEqual([]);
  });

  it("round-trips favorites through the storage key", () => {
    const store = new Map<string, string>();
    const storage: PokedexFavoritesStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    };
    expect(savePokedexFavorites(["pikachu", "pikachu", "eevee"], storage)).toBe(true);
    expect(store.get(POKEDEX_FAVORITES_STORAGE_KEY)).toBe('["pikachu","eevee"]');
    expect(loadPokedexFavorites(storage)).toEqual(["pikachu", "eevee"]);
  });

  it("degrades gracefully when storage is unavailable or throws", () => {
    const throwing: PokedexFavoritesStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(loadPokedexFavorites(null)).toEqual([]);
    expect(loadPokedexFavorites(throwing)).toEqual([]);
    expect(savePokedexFavorites(["pikachu"], throwing)).toBe(false);
    expect(savePokedexFavorites(["pikachu"], null)).toBe(false);
  });

  it("toggles a species on and off without mutating the source list", () => {
    const source = ["pikachu"];
    const added = togglePokedexFavorite(source, "eevee");
    expect(added).toEqual(["pikachu", "eevee"]);
    expect(source).toEqual(["pikachu"]);
    expect(togglePokedexFavorite(added, "pikachu")).toEqual(["eevee"]);
  });
});
