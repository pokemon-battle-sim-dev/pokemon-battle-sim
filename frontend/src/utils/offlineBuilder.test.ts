import { describe, expect, it } from "vitest";
import { createRng } from "../battle/engine/rng";
import { TYPE_CHART } from "../battle/engine/typeChart";
import type { MoveProfile, PokedexCatalog, PokemonProfile } from "../types";
import {
  offlineBuildPokemon,
  offlineBuildRandomPokemon,
  offlineBuildStandardPokemon,
  offlineRecommendMoves,
  offlineStatsPreview,
  PRESET_NATURES,
} from "./offlineBuilder";

function move(name: string, overrides: Partial<MoveProfile> = {}): MoveProfile {
  return {
    name,
    power: 0,
    accuracy: 100,
    pp: 15,
    current_pp: 15,
    move_type: "normal",
    damage_class: "status",
    effect_chance: null,
    effect_entries: [],
    priority: 0,
    ailment: null,
    stat_changes: {},
    ...overrides,
  };
}

const MOVES: Record<string, MoveProfile> = {
  flamethrower: move("flamethrower", { move_type: "fire", damage_class: "special", power: 90, accuracy: 100, pp: 15 }),
  earthquake: move("earthquake", { move_type: "ground", damage_class: "physical", power: 100, accuracy: 100, pp: 10 }),
  "quick-attack": move("quick-attack", { move_type: "normal", damage_class: "physical", power: 60, accuracy: 100, pp: 30, priority: 1 }),
  "will-o-wisp": move("will-o-wisp", { move_type: "fire", power: 0, accuracy: 85, pp: 15, ailment: "burn" }),
  "swords-dance": move("swords-dance", { move_type: "normal", power: 0, accuracy: 100, pp: 20, stat_changes: { attack: 2 } }),
  "sacred-fire": move("sacred-fire", { move_type: "fire", damage_class: "special", power: 100, accuracy: 95, pp: 10, ailment: "burn", stat_changes: { defense: -1 } }),
  splash: move("splash", { move_type: "normal", power: 0, accuracy: 100, pp: 40 }),
  teleport: move("teleport", { move_type: "psychic", power: 0, accuracy: 100, pp: 20 }),
  tackle: move("tackle", { move_type: "normal", damage_class: "physical", power: 40, accuracy: 100, pp: 35 }),
};

function profile(name: string, overrides: Partial<PokemonProfile> = {}): PokemonProfile {
  return {
    id: 1,
    name,
    weight: 50,
    height: 1,
    base_experience: 100,
    types: ["normal"],
    stats: { hp: 80, attack: 80, defense: 80, "special-attack": 80, "special-defense": 80, speed: 80 },
    abilities: ["run-away"],
    hidden_abilities: [],
    move_names: [],
    level_up_moves: [],
    ...overrides,
  };
}

const CHARIZARD: PokemonProfile = {
  // Synthetic fixture: this ID is absent from the bundled learnset, so these
  // tests keep exercising the legacy move_names pool. Real-data level gating
  // and the default gated builder are covered in levelData.test.ts.
  id: 9001,
  name: "charizard",
  weight: 90.5,
  height: 1.7,
  base_experience: 267,
  types: ["fire", "flying"],
  stats: { hp: 78, attack: 84, defense: 78, "special-attack": 109, "special-defense": 85, speed: 100 },
  abilities: ["blaze", "solar-power"],
  hidden_abilities: ["solar-power"],
  move_names: [
    "flamethrower",
    "earthquake",
    "quick-attack",
    "will-o-wisp",
    "swords-dance",
    "sacred-fire",
    "splash",
    "missing-move",
  ],
  level_up_moves: [],
};

const DITTO: PokemonProfile = {
  ...profile("ditto"),
  id: 9002,
  abilities: ["limber"],
  // Water typing: none of the three moves below gets STAB, so the two plain
  // status moves tie on score and must keep their original order.
  types: ["water"],
  move_names: ["splash", "teleport", "tackle", "missing-move"],
};

const CATALOG: PokedexCatalog = {
  names: ["charizard", "ditto"],
  pokemon: { charizard: CHARIZARD, ditto: DITTO },
  moves: MOVES,
  type_chart: TYPE_CHART,
  missing_pokemon: [],
  missing_moves: [],
};

const pick0 = () => 0;
/** Deterministic `() => number` source backed by the seeded mulberry32 PRNG. */
function seeded(seed: number): () => number {
  const rng = createRng(seed);
  return () => rng.next();
}

describe("offlineStatsPreview", () => {
  const neutral = {
    name: "charizard",
    nature: "neutral",
    randomize_ivs: false,
  };

  it("computes level-50 stats from base stats with a neutral nature", () => {
    expect(offlineStatsPreview(CATALOG, neutral)).toEqual({
      stats: { hp: 153, attack: 104, defense: 98, sp_attack: 129, sp_defense: 105, speed: 120 },
      total: 709,
      max_hp: 153,
    });
  });

  it("applies each preset nature's +10% / -10% floors", () => {
    const expectStats = (nature: string, changed: Record<string, number>, total: number) => {
      const result = offlineStatsPreview(CATALOG, { ...neutral, nature });
      expect(result.stats, nature).toEqual({
        hp: 153,
        attack: 104,
        defense: 98,
        sp_attack: 129,
        sp_defense: 105,
        speed: 120,
        ...changed,
      });
      expect(result.total, nature).toBe(total);
      expect(result.max_hp, nature).toBe(result.stats.hp);
      expect(result.total, nature).toBe(Object.values(result.stats).reduce((a, b) => a + b, 0));
    };

    expectStats("offense (+Atk, -Def)", { attack: 114, defense: 88 }, 709);
    expectStats("defense (+Def, -SpA)", { defense: 107, sp_attack: 116 }, 705);
    expectStats("speed (+Spe, -SpD)", { speed: 132, sp_defense: 94 }, 710);
    expectStats("special (+SpA, -Atk)", { sp_attack: 141, attack: 93 }, 710);
    // Unknown natures behave like neutral.
    expectStats("mystery-nature", {}, 709);
  });

  it("scales with level (level 100 and level 20)", () => {
    const l100 = offlineStatsPreview(CATALOG, { ...neutral, level: 100 });
    expect(l100.stats).toEqual({ hp: 297, attack: 204, defense: 192, sp_attack: 254, sp_defense: 206, speed: 236 });
    expect(l100.total).toBe(1389);
    expect(l100.max_hp).toBe(297);

    const l20 = offlineStatsPreview(CATALOG, { ...neutral, level: 20 });
    // hp: floor((2*78+31)*20/100)+20+10 = 37+30 = 67? (187*20=3740/100=37.4 → 37) + 30 = 67
    expect(l20.stats.hp).toBe(67);
    expect(l20.max_hp).toBe(67);
    // attack: floor((2*84+31)*20/100)+5 = floor(39.8)=39+5 = 44
    expect(l20.stats.attack).toBe(44);
  });

  it("falls back to 80 base stats for an unknown species", () => {
    const result = offlineStatsPreview(CATALOG, { ...neutral, name: "missingno" });
    expect(result.stats).toEqual({ hp: 155, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 });
    expect(result.total).toBe(655);
    expect(result.max_hp).toBe(155);
  });

  it("uses custom stats as-is when the nature is custom", () => {
    const result = offlineStatsPreview(CATALOG, {
      name: "charizard",
      nature: "custom",
      randomize_ivs: false,
      level: 5,
      custom_stats: { hp: 250, "special-attack": 200, attack: 50.6, speed: -10 },
    });
    // Stats not listed in custom_stats fall back to the *raw base* values (not level-scaled).
    expect(result.stats).toEqual({ hp: 250, attack: 51, defense: 78, sp_attack: 200, sp_defense: 85, speed: 1 });
    expect(result.max_hp).toBe(250);
    expect(result.total).toBe(250 + 51 + 78 + 200 + 85 + 1);
  });

  it("ignores custom_stats unless the nature is exactly 'custom'", () => {
    const withCustom = offlineStatsPreview(CATALOG, {
      ...neutral,
      custom_stats: { hp: 250, "special-attack": 200 },
    });
    expect(withCustom.stats.hp).toBe(153);
    expect(withCustom.stats.sp_attack).toBe(129);
    // Nature "custom" without custom_stats also falls through to the normal formula.
    const noStats = offlineStatsPreview(CATALOG, { ...neutral, nature: "custom" });
    expect(noStats.stats.hp).toBe(153);
    expect(noStats.stats.attack).toBe(104);
  });

  it("randomizes IVs deterministically within the ±10% band and keeps hp as max_hp", () => {
    const a = offlineStatsPreview(CATALOG, { ...neutral, randomize_ivs: true, seed: 42 });
    const b = offlineStatsPreview(CATALOG, { ...neutral, randomize_ivs: true, seed: 42 });
    expect(a).toEqual(b);

    const neutralStats = offlineStatsPreview(CATALOG, neutral).stats;
    for (const [key, baseVal] of Object.entries(neutralStats)) {
      const value = a.stats[key];
      expect(Number.isInteger(value), key).toBe(true);
      expect(value, key).toBeGreaterThanOrEqual(Math.floor(baseVal * 0.9));
      expect(value, key).toBeLessThanOrEqual(Math.floor(baseVal * 1.1));
    }
    expect(a.max_hp).toBe(a.stats.hp);
    expect(a.total).toBe(Object.values(a.stats).reduce((x, y) => x + y, 0));

    // Different seeds produce a different spread.
    const c = offlineStatsPreview(CATALOG, { ...neutral, randomize_ivs: true, seed: 7 });
    expect(c.stats).not.toEqual(a.stats);
  });
});

describe("offlineRecommendMoves", () => {
  const namesFor = (style: string, count = 6) =>
    offlineRecommendMoves(CATALOG, "charizard", style, count).moves.map((m) => m.name);
  const scoreFor = (style: string, name: string) =>
    offlineRecommendMoves(CATALOG, "charizard", style).moves.find((m) => m.name === name);

  it("ranks by score with a default (unrecognised) style: damaging +8, STAB +18, status +18, stat change +14", () => {
    expect(namesFor("均衡型")).toEqual([
      "sacred-fire",
      "flamethrower",
      "earthquake",
      "will-o-wisp",
      "quick-attack",
      "swords-dance",
    ]);
    const result = offlineRecommendMoves(CATALOG, "charizard", "均衡型");
    expect(result.style).toBe("均衡型");
    expect(result.ability).toBe("blaze");
    expect(result.moves[0]).toMatchObject({
      name: "sacred-fire",
      reason: "STAB · Status · Stat change",
      current_pp: 10,
    });
    expect(scoreFor("均衡型", "flamethrower")).toMatchObject({ reason: "STAB", current_pp: 15 });
    expect(scoreFor("均衡型", "earthquake")).toMatchObject({ reason: "Direct damage", current_pp: 10 });
    expect(scoreFor("均衡型", "will-o-wisp")).toMatchObject({ reason: "STAB · Status", current_pp: 15 });
    expect(scoreFor("均衡型", "swords-dance")).toMatchObject({ reason: "Stat change", current_pp: 20 });
    // Splash is pure support and ranks last (outside the default top 6).
    const all = offlineRecommendMoves(CATALOG, "charizard", "均衡型", 99).moves;
    expect(all[all.length - 1]).toMatchObject({ name: "splash", reason: "Support", current_pp: 40 });
  });

  it("物理强攻 favours physical attacks and penalises special attacks", () => {
    expect(namesFor("物理强攻")).toEqual([
      "sacred-fire",
      "earthquake",
      "quick-attack",
      "will-o-wisp",
      "flamethrower",
      "swords-dance",
    ]);
  });

  it("特殊强攻 favours special attacks and penalises physical attacks", () => {
    expect(namesFor("特殊强攻")).toEqual([
      "sacred-fire",
      "flamethrower",
      "will-o-wisp",
      "earthquake",
      "swords-dance",
      "quick-attack",
    ]);
  });

  it("高速压制 rewards damaging moves and priority", () => {
    expect(namesFor("高速压制")).toEqual([
      "sacred-fire",
      "flamethrower",
      "quick-attack",
      "earthquake",
      "will-o-wisp",
      "swords-dance",
    ]);
  });

  it("耐久防守 favours status moves", () => {
    expect(namesFor("耐久防守")).toEqual([
      "sacred-fire",
      "flamethrower",
      "will-o-wisp",
      "earthquake",
      "quick-attack",
      "swords-dance",
    ]);
    expect(namesFor("耐久防守", 99)).toContain("splash");
  });

  it("异常控制 favours ailment and stat-change moves, penalises damaging moves", () => {
    expect(namesFor("异常控制")).toEqual([
      "sacred-fire",
      "will-o-wisp",
      "flamethrower",
      "swords-dance",
      "earthquake",
      "quick-attack",
    ]);
  });

  it("honours the count limit and keeps the input style string", () => {
    const top2 = offlineRecommendMoves(CATALOG, "charizard", "特殊强攻", 2);
    expect(top2.moves.map((m) => m.name)).toEqual(["sacred-fire", "flamethrower"]);
    expect(top2.style).toBe("特殊强攻");
    expect(offlineRecommendMoves(CATALOG, "charizard", "均衡型", 0).moves).toEqual([]);
  });

  it("breaks score ties by original move order", () => {
    const result = offlineRecommendMoves(CATALOG, "ditto", "均衡型");
    expect(result.moves.map((m) => m.name)).toEqual(["tackle", "splash", "teleport"]);
    expect(result.moves[1].reason).toBe("Support");
    expect(result.moves[2].reason).toBe("Support");
    expect(result.ability).toBe("limber");
  });

  it("skips unknown move references and returns nothing for an unknown species", () => {
    expect(namesFor("均衡型", 99)).not.toContain("missing-move");
    expect(offlineRecommendMoves(CATALOG, "missingno", "均衡型")).toEqual({ style: "均衡型", moves: [], ability: "none" });
  });

  it("does not mutate the catalog's moves", () => {
    const before = JSON.stringify(MOVES);
    offlineRecommendMoves(CATALOG, "charizard", "物理强攻", 99);
    expect(JSON.stringify(MOVES)).toBe(before);
    expect(MOVES.flamethrower.current_pp).toBe(15);
  });
});

describe("offlineBuildRandomPokemon", () => {
  it("is deterministic for a given seed and varies with a different seed", () => {
    const a = offlineBuildRandomPokemon(CATALOG, "charizard", seeded(2024));
    const b = offlineBuildRandomPokemon(CATALOG, "charizard", seeded(2024));
    expect(a).toEqual(b);
    const c = offlineBuildRandomPokemon(CATALOG, "charizard", seeded(77));
    expect(c).not.toEqual(a);
  });

  it("produces a complete, internally consistent Pokémon", () => {
    const built = offlineBuildRandomPokemon(CATALOG, "charizard", seeded(2024));
    expect(PRESET_NATURES).toContain(built.nature);
    expect(built.name).toBe("charizard");
    expect(built.level).toBe(50);
    expect(built.types).toEqual(["fire", "flying"]);
    expect(["blaze", "solar-power"]).toContain(built.ability);
    expect(built.max_hp).toBe(built.stats.hp);
    expect(built.current_hp).toBe(built.max_hp);
    expect(built.moves).toHaveLength(4);
    expect(new Set(built.moves.map((m) => m.name)).size).toBe(4);
    for (const mv of built.moves) {
      expect(mv.current_pp).toBe(mv.pp ?? 15);
      expect(CHAIZARD_MOVES).toContain(mv.name);
    }
    expect(built.nickname).toBeNull();
    expect(built.sprite_url).toBeNull();
    expect(built.status).toBeNull();
    expect(built.weight).toBe(90.5);
    expect(built.base_stats).toEqual(CHARIZARD.stats);
    expect(built.base_stats).not.toBe(CHARIZARD.stats);

    // Every stat is the nature-adjusted base value scaled by an IV factor in [0.9, 1.1).
    const bounds: Record<string, [number, number]> = {
      hp: [137, 168],
      attack: [83, 125],
      defense: [79, 117],
      sp_attack: [104, 155],
      sp_defense: [84, 115],
      speed: [108, 145],
    };
    for (const [key, [lo, hi]] of Object.entries(bounds)) {
      expect(built.stats[key], key).toBeGreaterThanOrEqual(lo);
      expect(built.stats[key], key).toBeLessThanOrEqual(hi);
    }
  });

  it("with a zero RNG picks neutral, the first ability and the first four moves", () => {
    const built = offlineBuildRandomPokemon(CATALOG, "charizard", pick0);
    expect(built.nature).toBe("neutral");
    expect(built.ability).toBe("blaze");
    // Neutral level-50 stats × 0.9 IV factor.
    expect(built.stats).toEqual({ hp: 137, attack: 93, defense: 88, sp_attack: 116, sp_defense: 94, speed: 108 });
    expect(built.moves.map((m) => m.name)).toEqual(["flamethrower", "earthquake", "quick-attack", "will-o-wisp"]);
    expect(built.moves.map((m) => m.current_pp)).toEqual([15, 10, 30, 15]);
  });

  it("preferStrongMoves reorders the candidate pool before picking", () => {
    const strong = offlineBuildRandomPokemon(CATALOG, "charizard", pick0, { preferStrongMoves: true });
    expect(strong.moves.map((m) => m.name)).toEqual(["earthquake", "sacred-fire", "flamethrower", "quick-attack"]);
    const weak = offlineBuildRandomPokemon(CATALOG, "charizard", pick0, { preferStrongMoves: false });
    expect(weak.moves.map((m) => m.name)).toEqual(["will-o-wisp", "swords-dance", "splash", "quick-attack"]);
  });

  it("honours level, ivMin/ivMax and custom ability count bounds", () => {
    const built = offlineBuildRandomPokemon(CATALOG, "charizard", pick0, { level: 100, ivMin: 1, ivMax: 1 });
    expect(built.level).toBe(100);
    // Neutral level-100 stats with an IV factor of exactly 1.
    expect(built.stats).toEqual({ hp: 297, attack: 204, defense: 192, sp_attack: 254, sp_defense: 206, speed: 236 });
  });

  it("falls back to defaults for an unknown species", () => {
    const built = offlineBuildRandomPokemon(CATALOG, "missingno", pick0);
    expect(built.types).toEqual(["normal"]);
    expect(built.ability).toBe("none");
    expect(built.weight).toBe(60);
    expect(built.moves).toEqual([]);
    expect(built.stats).toEqual({ hp: 139, attack: 90, defense: 90, sp_attack: 90, sp_defense: 90, speed: 90 });
    expect(built.base_stats).toEqual(built.stats);
  });
});

const CHAIZARD_MOVES = ["flamethrower", "earthquake", "quick-attack", "will-o-wisp", "swords-dance", "sacred-fire", "splash"];

describe("offlineBuildStandardPokemon", () => {
  it("builds a neutral level-50 Pokémon with the top four balanced moves", () => {
    const built = offlineBuildStandardPokemon(CATALOG, "charizard");
    expect(built).toMatchObject({
      name: "charizard",
      level: 50,
      types: ["fire", "flying"],
      ability: "blaze",
      max_hp: 153,
      current_hp: 153,
      nickname: null,
      nature: "neutral",
      weight: 90.5,
      sprite_url: null,
      status: null,
    });
    expect(built.stats).toEqual({ hp: 153, attack: 104, defense: 98, sp_attack: 129, sp_defense: 105, speed: 120 });
    expect(built.moves.map((m) => m.name)).toEqual(["sacred-fire", "flamethrower", "earthquake", "will-o-wisp"]);
    expect(built.moves.map((m) => m.current_pp)).toEqual([10, 15, 10, 15]);
    expect(built.base_stats).toEqual(CHARIZARD.stats);
    expect(built.base_stats).not.toBe(CHARIZARD.stats);
    expect(built.types).not.toBe(CHARIZARD.types);
  });

  it("scales with the level argument and falls back for unknown species", () => {
    const l100 = offlineBuildStandardPokemon(CATALOG, "charizard", 100);
    expect(l100.level).toBe(100);
    expect(l100.max_hp).toBe(297);
    expect(l100.current_hp).toBe(297);
    expect(l100.stats.speed).toBe(236);

    const unknown = offlineBuildStandardPokemon(CATALOG, "missingno");
    expect(unknown).toMatchObject({
      name: "missingno",
      types: ["normal"],
      ability: "none",
      max_hp: 155,
      current_hp: 155,
      moves: [],
      weight: 60,
    });
    expect(unknown.stats).toEqual({ hp: 155, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 });
    expect(unknown.base_stats).toEqual(unknown.stats);
    expect(unknown.base_stats).not.toBe(unknown.stats);
  });

  it("does not mutate the catalog", () => {
    const before = JSON.stringify(CATALOG.pokemon);
    const built = offlineBuildStandardPokemon(CATALOG, "charizard");
    built.types.push("dragon");
    built.base_stats!.attack = 999;
    expect(JSON.stringify(CATALOG.pokemon)).toBe(before);
  });
});

describe("offlineBuildPokemon", () => {
  it("delegates to the random builder when there are no explicit overrides", () => {
    expect(offlineBuildPokemon(CATALOG, { name: "charizard" }, pick0)).toEqual(
      offlineBuildRandomPokemon(CATALOG, "charizard", pick0)
    );
    // randomize_ivs: false alone disables the delegation.
    const deterministic = offlineBuildPokemon(CATALOG, { name: "charizard", randomize_ivs: false }, pick0);
    expect(deterministic.nature).toBe("neutral");
    expect(deterministic.stats).toEqual({ hp: 153, attack: 104, defense: 98, sp_attack: 129, sp_defense: 105, speed: 120 });
    expect(deterministic.moves.map((m) => m.name)).toEqual([
      "flamethrower",
      "earthquake",
      "quick-attack",
      "will-o-wisp",
    ]);
  });

  it("uses explicit nature, ability and moves when provided", () => {
    const built = offlineBuildPokemon(
      CATALOG,
      {
        name: "charizard",
        level: 80,
        nature: "special (+SpA, -Atk)",
        ability: "solar-power",
        nickname: "  Blaze  ",
        moves: ["earthquake", "sacred-fire", "flamethrower", "quick-attack", "will-o-wisp", "not-a-move"],
        randomize_ivs: false,
      },
      seeded(9)
    );
    expect(built.level).toBe(80);
    expect(built.nature).toBe("special (+SpA, -Atk)");
    expect(built.ability).toBe("solar-power");
    expect(built.nickname).toBe("Blaze");
    // Order follows the request, unknown moves are dropped and the list is capped at 4.
    expect(built.moves.map((m) => m.name)).toEqual(["earthquake", "sacred-fire", "flamethrower", "quick-attack"]);
    expect(built.moves.map((m) => m.current_pp)).toEqual([10, 10, 15, 30]);
    // Level 80 special nature: hp floor((2*78+31)*80/100)+80+10 = 149+90=239 … wait: floor(149.6)=149 → 239
    expect(built.stats.hp).toBe(239);
    expect(built.max_hp).toBe(239);
    expect(built.current_hp).toBe(239);
    // attack 84 at lvl 80: floor((2*84+31)*80/100)+5 = floor(159.2)=159+5=164 → ×0.9 floor = 147
    expect(built.stats.attack).toBe(147);
    // sp_attack 109: floor((2*109+31)*80/100)+5 = floor(199.2)=199+5=204 → ×1.1 floor = 224
    expect(built.stats.sp_attack).toBe(224);
  });

  it("trims blank nicknames to null and keeps explicit fields unset when blank", () => {
    const built = offlineBuildPokemon(CATALOG, { name: "charizard", nickname: "   ", randomize_ivs: false }, pick0);
    expect(built.nickname).toBeNull();
    expect(built.ability).toBe("blaze");
    expect(built.nature).toBe("neutral");
  });

  it("applies stats_override on top of the computed stats, ignoring non-positive values", () => {
    const built = offlineBuildPokemon(
      CATALOG,
      {
        name: "charizard",
        nature: "neutral",
        randomize_ivs: false,
        stats_override: { attack: 150, speed: 99.6, hp: 0, defense: -5 },
      },
      pick0
    );
    expect(built.stats).toEqual({ hp: 153, attack: 150, defense: 98, sp_attack: 129, sp_defense: 105, speed: 100 });
    expect(built.max_hp).toBe(153);
    expect(built.current_hp).toBe(153);
  });

  it("uses stats_override as custom stats when the nature is custom", () => {
    const built = offlineBuildPokemon(
      CATALOG,
      {
        name: "charizard",
        nature: "custom",
        randomize_ivs: false,
        stats_override: { "special-attack": 222.4, hp: 0, speed: 180 },
      },
      pick0
    );
    // With nature "custom" the preview starts from raw base stats; overrides are
    // then rounded and applied only when positive.
    expect(built.stats).toEqual({ hp: 1, attack: 84, defense: 78, sp_attack: 222, sp_defense: 85, speed: 180 });
    expect(built.max_hp).toBe(1);
    expect(built.current_hp).toBe(1);
    expect(built.nature).toBe("custom");
  });

  it("honours level and falls back to defaults for an unknown species or unknown moves", () => {
    const unknown = offlineBuildPokemon(CATALOG, { name: "missingno", moves: ["not-a-move"], randomize_ivs: false }, pick0);
    expect(unknown).toMatchObject({
      name: "missingno",
      level: 50,
      types: ["normal"],
      ability: "none",
      moves: [],
      nickname: null,
      nature: "neutral",
      weight: 60,
    });
    expect(unknown.stats).toEqual({ hp: 155, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 });
    expect(unknown.base_stats).toEqual(unknown.stats);

    const l100 = offlineBuildPokemon(CATALOG, { name: "charizard", level: 100, randomize_ivs: false }, pick0);
    expect(l100.level).toBe(100);
    expect(l100.max_hp).toBe(297);
    expect(l100.stats.speed).toBe(236);
  });

  it("returns copies of the catalog's types, stats and moves", () => {
    const built = offlineBuildPokemon(CATALOG, { name: "charizard", randomize_ivs: false }, pick0);
    built.types.push("dragon");
    built.stats.attack = 1;
    built.moves[0].current_pp = 0;
    expect(CHARIZARD.types).toEqual(["fire", "flying"]);
    expect(CHARIZARD.stats.attack).toBe(84);
    expect(MOVES.flamethrower.current_pp).toBe(15);
  });

  it("scales offlineStatsPreview monotonically across level 50 with no discontinuity", () => {
    const levels = [1, 48, 49, 50, 51, 100];
    const previews = levels.map((level) =>
      offlineStatsPreview(CATALOG, {
        name: "charizard",
        nature: "neutral",
        randomize_ivs: true,
        seed: 42,
        level,
      })
    );
    for (let i = 1; i < previews.length; i += 1) {
      expect(previews[i].max_hp).toBeGreaterThan(previews[i - 1].max_hp);
      expect(previews[i].total).toBeGreaterThan(previews[i - 1].total);
      expect(previews[i].stats.speed).toBeGreaterThan(previews[i - 1].stats.speed);
    }
  });
});
