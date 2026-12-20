import { describe, expect, it } from "vitest";
import {
  generateOpponentByTier,
  ratePokemon,
  rateSquadWithDistribution,
  recommendStandardAdditions,
} from "./teamRating";
import { offlineBuildRandomPokemon } from "./offlineBuilder";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../types";

const CHART: Record<string, Record<string, number>> = {
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  fire: { grass: 2, ice: 2, water: 0.5 },
  water: { fire: 2, rock: 2, grass: 0.5 },
  grass: { water: 2, ground: 2, fire: 0.5 },
  electric: { water: 2, flying: 2, ground: 0 },
  rock: { fire: 2, flying: 2 },
  ground: { fire: 2, electric: 2, flying: 0 },
  flying: { grass: 2, fighting: 2 },
  fighting: { normal: 2, rock: 2 },
  ghost: { normal: 0, psychic: 2 },
};

function mon(
  name: string,
  types: string[],
  baseTotal: number,
  ivMult: number,
  power = 85
): BuiltPokemon {
  const b = Math.round(baseTotal / 6);
  const baseStats = {
    hp: b,
    attack: b,
    defense: b,
    "special-attack": b,
    "special-defense": b,
    speed: b,
  };
  const eff = (isHp: boolean) =>
    Math.floor(
      (isHp ? Math.floor(((2 * b + 31) * 50) / 100) + 60 : Math.floor(((2 * b + 31) * 50) / 100) + 5) *
        ivMult
    );
  const stats = {
    hp: eff(true),
    attack: eff(false),
    defense: eff(false),
    sp_attack: eff(false),
    sp_defense: eff(false),
    speed: eff(false),
  };
  return {
    name,
    level: 50,
    types,
    ability: "none",
    stats,
    max_hp: stats.hp,
    current_hp: stats.hp,
    moves: [
      {
        name: "signature",
        power,
        accuracy: 100,
        pp: 15,
        current_pp: 15,
        move_type: types[0],
        damage_class: "special",
        effect_chance: null,
        effect_entries: [],
      },
    ],
    nickname: null,
    nature: "neutral",
    base_stats: baseStats,
    weight: 60,
    sprite_url: null,
    status: null,
  };
}

const makeProfile = (id: number, name: string, types: string[], bst: number) => {
  const b = Math.round(bst / 6);
  return {
    id,
    name,
    types,
    abilities: ["none"],
    hidden_abilities: [],
    stats: {
      hp: b,
      attack: b,
      defense: b,
      "special-attack": b,
      "special-defense": b,
      speed: b,
    },
    move_names: ["flamethrower", "surf", "razor-leaf", "tackle"],
    weight: 60,
    height: 10,
    base_experience: 120,
    level_up_moves: [],
  };
};

const CATALOG: PokedexCatalog = {
  names: ["caterpie", "weedle", "rattata", "pidgey", "pikachu", "venusaur", "charizard", "blastoise", "dragonite", "mewtwo"],
  pokemon: {
    caterpie: makeProfile(10, "caterpie", ["normal"], 195),
    weedle: makeProfile(13, "weedle", ["normal"], 195),
    rattata: makeProfile(19, "rattata", ["normal"], 253),
    pidgey: makeProfile(16, "pidgey", ["normal", "flying"], 251),
    pikachu: makeProfile(25, "pikachu", ["electric"], 320),
    venusaur: makeProfile(3, "venusaur", ["grass"], 525),
    charizard: makeProfile(6, "charizard", ["fire", "flying"], 534),
    blastoise: makeProfile(9, "blastoise", ["water"], 530),
    dragonite: makeProfile(149, "dragonite", ["flying"], 600),
    mewtwo: makeProfile(150, "mewtwo", ["ghost"], 680),
  },
  moves: {
    flamethrower: { name: "flamethrower", power: 90, accuracy: 100, pp: 15, current_pp: 15, move_type: "fire", damage_class: "special", effect_chance: null, effect_entries: [] },
    surf: { name: "surf", power: 90, accuracy: 100, pp: 15, current_pp: 15, move_type: "water", damage_class: "special", effect_chance: null, effect_entries: [] },
    "razor-leaf": { name: "razor-leaf", power: 55, accuracy: 95, pp: 25, current_pp: 25, move_type: "grass", damage_class: "physical", effect_chance: null, effect_entries: [] },
    tackle: { name: "tackle", power: 40, accuracy: 100, pp: 35, current_pp: 35, move_type: "normal", damage_class: "physical", effect_chance: null, effect_entries: [] },
  },
  type_chart: CHART,
  missing_pokemon: [],
  missing_moves: [],
};

describe("teamRating (IV-sensitive individual & distribution-aware squad rating)", () => {
  it("increases individual Pokémon rating when IV spread is higher on the same species", () => {
    const lowIv = ratePokemon(mon("charizard", ["fire", "flying"], 534, 0.9), CHART);
    const neutralIv = ratePokemon(mon("charizard", ["fire", "flying"], 534, 1.0), CHART);
    const highIv = ratePokemon(mon("charizard", ["fire", "flying"], 534, 1.1), CHART);

    expect(highIv.score).toBeGreaterThan(neutralIv.score);
    expect(neutralIv.score).toBeGreaterThan(lowIv.score);
    expect(highIv.ivBonus).toBeGreaterThan(0);
    expect(lowIv.ivBonus).toBeLessThan(0);
  });

  it("distinguishes 1 Ace Carry + weak support from a balanced squad", () => {
    const aceCarry = [
      { pokemon: mon("mewtwo", ["ghost"], 680, 1.1, 100) },
      { pokemon: mon("caterpie", ["normal"], 195, 0.9, 30) },
      { pokemon: mon("weedle", ["normal"], 195, 0.9, 30) },
      { pokemon: mon("rattata", ["normal"], 253, 0.9, 40) },
    ];
    const balanced = [
      { pokemon: mon("pikachu", ["electric"], 340, 1.0, 80) },
      { pokemon: mon("venusaur", ["grass"], 340, 1.0, 80) },
      { pokemon: mon("charizard", ["fire"], 340, 1.0, 80) },
      { pokemon: mon("blastoise", ["water"], 340, 1.0, 80) },
    ];

    const carryRating = rateSquadWithDistribution(aceCarry, CHART);
    const balancedRating = rateSquadWithDistribution(balanced, CHART);

    expect(carryRating.archetype).toBe("ace-carry");
    expect(balancedRating.archetype).toBe("balanced");
    expect(carryRating.stdDev).toBeGreaterThan(balancedRating.stdDev);
    expect(balancedRating.overallScore).not.toBe(carryRating.overallScore);
  });

  it("generates opponent squads matching player team size and chosen tier archetype", () => {
    const player: TeamEntryInput[] = [
      { id: "1", pokemon: mon("venusaur", ["grass"], 525, 1.0) },
      { id: "2", pokemon: mon("charizard", ["fire", "flying"], 534, 1.0) },
      { id: "3", pokemon: mon("blastoise", ["water"], 530, 1.0) },
      { id: "4", pokemon: mon("pikachu", ["electric"], 320, 1.0) },
    ];
    let s = 17;
    const rng = () => {
      s = (s * 48271) % 2147483647;
      return s / 2147483647;
    };

    const underdog = generateOpponentByTier("underdog", player, CATALOG, rng);
    const ace = generateOpponentByTier("ace-carry", player, CATALOG, rng);
    const elite = generateOpponentByTier("elite", player, CATALOG, rng);

    expect(underdog.entries).toHaveLength(4);
    expect(ace.entries).toHaveLength(4);
    expect(elite.entries).toHaveLength(4);
    expect(elite.rating.meanIndividual).toBeGreaterThan(underdog.rating.meanIndividual);
    expect(ace.rating.individualRatings[0].score).toBeGreaterThan(
      ace.rating.individualRatings[1].score
    );
    expect(ace.rating.stdDev).toBeGreaterThan(elite.rating.stdDev);
  });

  it("always returns standard (unrandomized) recommendations and lets strong balanced teams reach >= 82", () => {
    const strongBalanced = [
      { pokemon: mon("venusaur", ["grass"], 525, 1.0, 90) },
      { pokemon: mon("charizard", ["fire", "flying"], 534, 1.0, 90) },
      { pokemon: mon("blastoise", ["water"], 530, 1.0, 90) },
    ];
    const rating = rateSquadWithDistribution(strongBalanced, CHART);
    // Partial mock chart (10 types) + 1 move each already reaches B+/Solid (>=75);
    // full 18-type chart + 4 moves pushes this core into 86-96 (A / Excellent).
    expect(rating.meanIndividual).toBeGreaterThanOrEqual(82);
    expect(rating.overallScore).toBeGreaterThanOrEqual(75);

    const recs = recommendStandardAdditions(strongBalanced, CHART, CATALOG.pokemon, CATALOG, 5);
    expect(recs.length).toBeGreaterThan(0);
    expect(recs.every((r) => !strongBalanced.some((m) => m.pokemon.name === r.name))).toBe(true);
    // Calling twice yields identical standard scores (unrandomized).
    const recs2 = recommendStandardAdditions(strongBalanced, CHART, CATALOG.pokemon, CATALOG, 5);
    expect(recs2).toEqual(recs);

    // Clicking a recommendation produces randomized IVs/ability/nature/moves.
    const r1 = offlineBuildRandomPokemon(CATALOG, recs[0].name, () => 0.05);
    const r2 = offlineBuildRandomPokemon(CATALOG, recs[0].name, () => 0.95);
    expect(r1.stats.hp).not.toBe(r2.stats.hp);
    expect(r1.nature).not.toBe(r2.nature);
  });
});
