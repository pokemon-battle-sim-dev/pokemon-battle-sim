import { describe, expect, it } from "vitest";
import { clampAddCount, generateScoredRandomAdditions } from "./randomTeam";
import { analyzeTeam, rateTeam } from "./typeCoverage";
import type { PokedexCatalog, TeamEntryInput } from "../types";

const MOCK_CHART: Record<string, Record<string, number>> = {
  fire: { grass: 2, water: 0.5, ice: 2, steel: 2 },
  water: { fire: 2, ground: 2, rock: 2, grass: 0.5 },
  grass: { water: 2, ground: 2, rock: 2, fire: 0.5 },
  electric: { water: 2, flying: 2, ground: 0 },
  ground: { fire: 2, electric: 2, rock: 2, poison: 2 },
  flying: { grass: 2, fighting: 2, bug: 2 },
};

const p = (id: number, name: string, types: string[], move: string) => ({
  id,
  name,
  types,
  abilities: ["none"],
  hidden_abilities: [],
  stats: { hp: 80, attack: 80, defense: 80, "special-attack": 80, "special-defense": 80, speed: 80 },
  move_names: [move],
  weight: 60,
  height: 10,
  base_experience: 120,
  level_up_moves: [],
});

const m = (name: string, move_type: string, damage_class: string, power: number) => ({
  name,
  move_type,
  damage_class,
  power,
  accuracy: 100,
  pp: 15,
  current_pp: 15,
  effect_chance: null,
  effect_entries: [],
  priority: 0,
  ailment: null,
  stat_changes: {},
});

const MOCK_CATALOG: PokedexCatalog = {
  names: ["charizard", "lapras", "venusaur", "jolteon", "gengar", "machamp", "snorlax"],
  pokemon: {
    charizard: p(6, "charizard", ["fire", "flying"], "flamethrower"),
    lapras: p(131, "lapras", ["water", "ice"], "surf"),
    venusaur: p(3, "venusaur", ["grass", "poison"], "razor-leaf"),
    jolteon: p(135, "jolteon", ["electric"], "thunderbolt"),
    gengar: p(94, "gengar", ["ghost", "poison"], "shadow-ball"),
    machamp: p(68, "machamp", ["fighting"], "brick-break"),
    snorlax: p(143, "snorlax", ["normal"], "body-slam"),
  },
  moves: {
    flamethrower: m("flamethrower", "fire", "special", 90),
    surf: m("surf", "water", "special", 90),
    "razor-leaf": m("razor-leaf", "grass", "physical", 55),
    thunderbolt: m("thunderbolt", "electric", "special", 90),
    "shadow-ball": m("shadow-ball", "ghost", "special", 80),
    "brick-break": m("brick-break", "fighting", "physical", 75),
    "body-slam": m("body-slam", "normal", "physical", 85),
  },
  type_chart: MOCK_CHART,
  missing_pokemon: [],
  missing_moves: [],
};

function stubEntry(name: string, types: string[]): TeamEntryInput {
  return {
    id: name,
    pokemon: {
      name,
      level: 50,
      types,
      ability: "none",
      stats: { hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
      max_hp: 100,
      current_hp: 100,
      moves: [],
      nickname: null,
      nature: "neutral",
      base_stats: { hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
      weight: 60,
      sprite_url: null,
      status: null,
    },
  };
}

describe("randomTeam", () => {
  it("never allows Quick Starter to exceed 6 Pokémon (4 + 3 -> adds 2)", async () => {
    expect(clampAddCount(4, 3)).toBe(2);
    expect(clampAddCount(6, 3)).toBe(0);
    expect(clampAddCount(0, 3)).toBe(3);

    const existing = [
      stubEntry("charizard", ["fire", "flying"]),
      stubEntry("lapras", ["water", "ice"]),
      stubEntry("venusaur", ["grass", "poison"]),
      stubEntry("jolteon", ["electric"]),
    ];
    let seed = 0.13;
    const rng = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    const res = await generateScoredRandomAdditions({
      count: 3,
      existing,
      catalog: MOCK_CATALOG,
      rng,
    });
    expect(res.added).toHaveLength(2);
    expect(existing.length + res.added.length).toBe(6);
    expect(res.score).toBeGreaterThan(0);
  });

  it("greedily selects the exact highest team score gain at each step", async () => {
    const existing = [stubEntry("snorlax", ["normal"])];
    const res = await generateScoredRandomAdditions({
      count: 3,
      existing,
      catalog: MOCK_CATALOG,
      rng: () => 0,
    });

    expect(res.added).toHaveLength(3);
    const working: TeamEntryInput[] = [...existing];
    for (const picked of res.added) {
      const remaining = MOCK_CATALOG.names.filter(
        (n) => !working.some((e) => e.pokemon.name === n)
      );
      let maxScore = -Infinity;
      for (const name of remaining) {
        const probe = { pokemon: { name, types: MOCK_CATALOG.pokemon[name].types } };
        const score = rateTeam(analyzeTeam([...working, probe], MOCK_CHART), working.length + 1).score;
        if (score > maxScore) maxScore = score;
      }
      const pickedScore = rateTeam(
        analyzeTeam([...working, picked], MOCK_CHART),
        working.length + 1
      ).score;
      expect(pickedScore).toBe(maxScore);
      working.push(picked);
    }
  });

  it("breaks exact score ties randomly using injected rng", async () => {
    const tieChart: Record<string, Record<string, number>> = {
      fire: { grass: 2 },
      water: { rock: 2 },
    };
    const tieCatalog: PokedexCatalog = {
      ...MOCK_CATALOG,
      names: ["alpha", "beta"],
      pokemon: {
        alpha: p(1, "alpha", ["fire"], "flamethrower"),
        beta: p(2, "beta", ["water"], "surf"),
      },
      type_chart: tieChart,
    };

    const pickFirst = await generateScoredRandomAdditions({
      count: 1,
      existing: [],
      catalog: tieCatalog,
      rng: () => 0.01,
    });
    const pickSecond = await generateScoredRandomAdditions({
      count: 1,
      existing: [],
      catalog: tieCatalog,
      rng: () => 0.99,
    });
    expect(pickFirst.added[0].pokemon.name).toBe("alpha");
    expect(pickSecond.added[0].pokemon.name).toBe("beta");
  });
});
