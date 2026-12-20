import { describe, expect, it } from "vitest";
import catalogJson from "../../public/data/catalog.json";
import type { PokedexCatalog, TeamEntryInput } from "../types";
import {
  availableMoveNames,
  clampLevel,
  DEFAULT_BUILD_LEVEL,
  growthCurveForSpecies,
  speciesIdForName,
  type LevelData,
} from "./levelData";
import {
  offlineBuildPokemon,
  offlineBuildRandomPokemon,
  offlineBuildStandardPokemon,
  offlineRecommendMoves,
} from "./offlineBuilder";
import { averageTeamLevel, generateOpponentByTier, ratePokemon } from "./teamRating";

const CATALOG = catalogJson as unknown as PokedexCatalog;
const pick0 = () => 0;

const CHARIZARD_L1 = [
  "counter",
  "crunch",
  "dragon-claw",
  "ember",
  "flare-blitz",
  "growl",
  "heat-wave",
  "leer",
  "metal-claw",
  "scratch",
  "shadow-claw",
  "smokescreen",
];
const CHARIZARD_L50 = [
  ...CHARIZARD_L1,
  "dragon-breath",
  "dragon-rage",
  "fire-fang",
  "fury-swipes",
  "rage",
  "scary-face",
  "slash",
  "flamethrower",
  "flame-burst",
  "fire-spin",
];

describe("levelData gating", () => {
  it("clamps levels to 1..100 and defaults invalid values to 50", () => {
    expect(DEFAULT_BUILD_LEVEL).toBe(50);
    expect(clampLevel(undefined)).toBe(50);
    expect(clampLevel(Number.NaN)).toBe(50);
    expect(clampLevel(0)).toBe(1);
    expect(clampLevel(-12)).toBe(1);
    expect(clampLevel(100.9)).toBe(100);
    expect(clampLevel(250)).toBe(100);
    expect(clampLevel(37.8)).toBe(37);
  });

  it("resolves species through the numeric profile id and falls back to null", () => {
    expect(speciesIdForName(CATALOG, "charizard")).toBe("6");
    expect(speciesIdForName(CATALOG, "pikachu")).toBe("25");
    expect(speciesIdForName(CATALOG, "not-a-real-mon")).toBeNull();

    const syntheticCatalog = {
      ...CATALOG,
      pokemon: {
        ...CATALOG.pokemon,
        "fake-mon": { ...CATALOG.pokemon.charizard, id: 99999, move_names: ["tackle"] },
      },
    };
    expect(speciesIdForName(syntheticCatalog, "fake-mon")).toBeNull();
    expect(availableMoveNames(syntheticCatalog, "fake-mon", 50)).toEqual(["tackle"]);
  });

  it("unlocks only learnset moves at or below the level, in level-then-name order", () => {
    expect(availableMoveNames(CATALOG, "charizard", 1)).toEqual(CHARIZARD_L1);
    expect(availableMoveNames(CATALOG, "charizard", 50)).toEqual(CHARIZARD_L50);
    expect(availableMoveNames(CATALOG, "charizard", 29)).not.toContain("flamethrower");
    expect(availableMoveNames(CATALOG, "charizard", 30)).toContain("flamethrower");
    // Level-0 evolution moves are excluded; level 100 still excludes them.
    expect(availableMoveNames(CATALOG, "charizard", 100)).not.toContain("wing-attack");
    expect(availableMoveNames(CATALOG, "charizard", 100)).toContain("inferno");
    // Non-learnset legacy move_names are not legal choices at level 50.
    expect(availableMoveNames(CATALOG, "charizard", 50)).not.toContain("earthquake");
    expect(availableMoveNames(CATALOG, "charizard", 50)).not.toContain("sacred-fire");
  });

  it("unlocks Pikachu moves at their actual levels", () => {
    const l1 = availableMoveNames(CATALOG, "pikachu", 1);
    expect(l1).toEqual([
      "charm",
      "growl",
      "nasty-plot",
      "nuzzle",
      "play-nice",
      "quick-attack",
      "sweet-kiss",
      "tail-whip",
      "thunder-shock",
    ]);
    expect(l1).not.toContain("thunder-wave");
    expect(l1).not.toContain("thunderbolt");
    const l20 = availableMoveNames(CATALOG, "pikachu", 20);
    expect(l20).toContain("thunder-wave");
    expect(l20).not.toContain("thunderbolt");
    expect(l20).not.toContain("wild-charge");
    expect(availableMoveNames(CATALOG, "pikachu", 21)).toContain("thunderbolt");
    expect(availableMoveNames(CATALOG, "pikachu", 50)).toContain("wild-charge");
  });

  it("guarantees a damaging move when the unlocked pool has none (Magikarp)", () => {
    expect(availableMoveNames(CATALOG, "magikarp", 1)).toEqual(["splash", "tackle"]);
    expect(availableMoveNames(CATALOG, "magikarp", 14)).toEqual(["splash", "tackle"]);
    expect(availableMoveNames(CATALOG, "magikarp", 15)).toEqual(["splash", "tackle"]);
    expect(availableMoveNames(CATALOG, "magikarp", 25)).toEqual(["splash", "tackle", "flail"]);
  });

  it("keeps a pure-support species on its legal support move and ignores unknown references", () => {
    expect(availableMoveNames(CATALOG, "ditto", 1)).toEqual(["transform"]);
    expect(availableMoveNames(CATALOG, "ditto", 100)).toEqual(["transform"]);
    expect(availableMoveNames(CATALOG, "not-a-real-mon", 50)).toEqual([]);

    const data: LevelData = {
      version: 1,
      maxLevel: 100,
      growthRates: { "2": { name: "medium", experience: Array.from({ length: 100 }, (_, i) => i * 10) } },
      species: {
        "9001": {
          growthRateId: 2,
          learnset: [
            [1, 1],
            [2, 5],
            [3, 5],
            [4, 30],
          ],
        },
      },
      moves: { "1": "tackle", "2": "missing-move", "3": "growl", "4": "slam" },
      evolutions: [],
      evolutionMoves: [],
    };
    const catalog = {
      ...CATALOG,
      pokemon: {
        ...CATALOG.pokemon,
        "fake-mon": { ...CATALOG.pokemon.charizard, id: 9001, move_names: ["splash"] },
      },
    };
    expect(availableMoveNames(catalog, "fake-mon", 50, data)).toEqual(["tackle", "growl", "slam"]);
    expect(availableMoveNames(catalog, "fake-mon", 1, data)).toEqual(["tackle"]);
    expect(availableMoveNames(catalog, "fake-mon", 1, { ...data, species: { "9001": { growthRateId: 2, learnset: [[1, 1]] } }, moves: { "1": "missing-move" } })).toEqual(["splash"]);
  });
});

describe("growthCurveForSpecies", () => {
  it("returns the XP-to-next-level entry for the species growth curve", () => {
    expect(growthCurveForSpecies(CATALOG, "charizard", 50)).toEqual({
      id: "4",
      name: "medium-slow",
      experienceForLevel: 117360,
      maxLevel: 100,
    });
    expect(growthCurveForSpecies(CATALOG, "charizard", 100)?.experienceForLevel).toBe(1059860);
    expect(growthCurveForSpecies(CATALOG, "pikachu", 50)).toEqual({
      id: "2",
      name: "medium",
      experienceForLevel: 125000,
      maxLevel: 100,
    });
    expect(growthCurveForSpecies(CATALOG, "pikachu", 1)?.experienceForLevel).toBe(0);
  });

  it("clamps the requested level and returns null without species data", () => {
    expect(growthCurveForSpecies(CATALOG, "charizard", 500)?.experienceForLevel).toBe(1059860);
    expect(growthCurveForSpecies(CATALOG, "not-a-real-mon", 50)).toBeNull();
  });
});

describe("level-gated builder integration", () => {
  it("recommends only unlocked moves and respects the level argument", () => {
    const l20 = offlineRecommendMoves(CATALOG, "charizard", "均衡型", 99, 20);
    const legal20 = availableMoveNames(CATALOG, "charizard", 20);
    expect(l20.moves.length).toBeGreaterThan(0);
    expect(l20.moves.every((move) => legal20.includes(move.name))).toBe(true);
    expect(l20.moves.map((move) => move.name)).not.toContain("flamethrower");

    const l50 = offlineRecommendMoves(CATALOG, "charizard", "均衡型", 99, 50);
    const legal50 = availableMoveNames(CATALOG, "charizard", 50);
    expect(l50.moves.every((move) => legal50.includes(move.name))).toBe(true);
    expect(l50.moves.map((move) => move.name)).toContain("flamethrower");
  });

  it("uses the gated pool by default for random and standard builds", () => {
    const legal50 = availableMoveNames(CATALOG, "charizard", 50);
    const random = offlineBuildRandomPokemon(CATALOG, "charizard", pick0);
    expect(random.moves).toHaveLength(4);
    for (const move of random.moves) expect(legal50).toContain(move.name);

    const legal20 = availableMoveNames(CATALOG, "charizard", 20);
    const standard = offlineBuildStandardPokemon(CATALOG, "charizard", 20);
    expect(standard.level).toBe(20);
    expect(standard.moves).toHaveLength(4);
    for (const move of standard.moves) expect(legal20).toContain(move.name);
    expect(standard.moves.map((move) => move.name)).not.toContain("flamethrower");
  });

  it("keeps the legacy pool available when learnset gating is explicitly disabled", () => {
    const legacy = offlineBuildRandomPokemon(CATALOG, "charizard", pick0, { respectLearnset: false });
    const profileMoves = CATALOG.pokemon.charizard.move_names;
    expect(legacy.moves).toHaveLength(4);
    for (const move of legacy.moves) expect(profileMoves).toContain(move.name);
  });

  it("keeps explicit move overrides unfiltered", () => {
    const built = offlineBuildPokemon(
      CATALOG,
      { name: "charizard", level: 5, randomize_ivs: false, moves: ["flamethrower", "earthquake"] },
      pick0
    );
    expect(built.level).toBe(5);
    expect(built.moves.map((move) => move.name)).toEqual(["flamethrower", "earthquake"]);
  });
});

describe("team level helpers", () => {
  it("averages squad levels and defaults empty squads to level 50", () => {
    expect(averageTeamLevel([])).toBe(50);
    expect(averageTeamLevel([{ pokemon: { level: 20 } }, { pokemon: { level: 30 } }])).toBe(25);
    expect(averageTeamLevel([{ pokemon: { level: 1 } }, { pokemon: { level: 100 } }, { pokemon: {} }])).toBe(50);
    expect(averageTeamLevel([{ pokemon: { level: 500 } }])).toBe(100);
  });

  it("generates opponents at the squad's average level unless an explicit level is given", () => {
    const team: TeamEntryInput[] = [
      { id: "a", pokemon: offlineBuildRandomPokemon(CATALOG, "pikachu", pick0, { level: 20 }) },
      { id: "b", pokemon: offlineBuildRandomPokemon(CATALOG, "bulbasaur", pick0, { level: 30 }) },
    ];
    const generated = generateOpponentByTier("underdog", team, CATALOG, () => 0.5);
    expect(generated.entries).toHaveLength(2);
    expect(generated.entries.every((entry) => entry.pokemon.level === 25)).toBe(true);

    const explicit = generateOpponentByTier("underdog", team, CATALOG, () => 0.5, 75);
    expect(explicit.entries.every((entry) => entry.pokemon.level === 75)).toBe(true);
  });

  it("normalizes stat ratings for low-level Pokémon instead of punishing their level", () => {
    const chart = CATALOG.type_chart;
    const l50 = offlineBuildRandomPokemon(CATALOG, "pikachu", pick0, { level: 50, ivMin: 1, ivMax: 1 });
    const l20 = offlineBuildRandomPokemon(CATALOG, "pikachu", pick0, { level: 20, ivMin: 1, ivMax: 1 });
    const r50 = ratePokemon(l50, chart);
    const r20 = ratePokemon(l20, chart);
    expect(Math.abs(r20.statScore - r50.statScore)).toBeLessThanOrEqual(1);
    expect(Math.abs(r20.score - r50.score)).toBeLessThanOrEqual(1);
  });
});
