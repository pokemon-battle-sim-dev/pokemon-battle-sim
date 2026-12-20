// Deterministic offline fallbacks for PokemonBuilder so disconnecting only
// impacts online battles (building, stat previews, and recommendations still work).

import type { BuiltPokemon, MoveProfile, PokedexCatalog, RecommendedMove } from "../types";
import { createRng } from "../battle/engine/rng";
import { availableMoveNames, clampLevel, DEFAULT_BUILD_LEVEL } from "./levelData";

const SUPPORTED_AILMENTS = new Set(["burn", "poison", "paralysis", "sleep", "freeze"]);

const NATURE_PAIRS: Record<string, [string, string]> = {
  "offense (+Atk, -Def)": ["attack", "defense"],
  "defense (+Def, -SpA)": ["defense", "special-attack"],
  "speed (+Spe, -SpD)": ["speed", "special-defense"],
  "special (+SpA, -Atk)": ["special-attack", "attack"],
};

const KEY_MAP: Record<string, keyof BuiltPokemon["stats"]> = {
  hp: "hp",
  attack: "attack",
  defense: "defense",
  "special-attack": "sp_attack",
  "special-defense": "sp_defense",
  speed: "speed",
};

export function offlineStatsPreview(
  catalog: PokedexCatalog,
  body: {
    name: string;
    nature: string;
    randomize_ivs: boolean;
    custom_stats?: Record<string, number> | null;
    seed?: number | null;
    level?: number;
  }
): { stats: Record<string, number>; total: number; max_hp: number } {
  const profile = catalog.pokemon[body.name];
  const base = profile?.stats ?? {
    hp: 80, attack: 80, defense: 80, "special-attack": 80, "special-defense": 80, speed: 80,
  };
  const level = body.level ?? 50;
  const rng = createRng(body.seed ?? 1);

  const stats: Record<string, number> = {};
  if (body.nature === "custom" && body.custom_stats) {
    for (const [rawKey, outKey] of Object.entries(KEY_MAP)) {
      const val = Number(body.custom_stats[rawKey] ?? base[rawKey] ?? 80);
      stats[outKey] = Math.max(1, Math.round(val));
    }
  } else {
    const pair = NATURE_PAIRS[body.nature];
    for (const [rawKey, outKey] of Object.entries(KEY_MAP)) {
      const b = Number(base[rawKey] ?? 80);
      const ivFactor = body.randomize_ivs ? rng.uniform(0.9, 1.1) : 1.0;
      let val =
        rawKey === "hp"
          ? Math.floor(((2 * b + 31) * level) / 100) + level + 10
          : Math.floor(((2 * b + 31) * level) / 100) + 5;
      if (pair && pair[0] === rawKey) val = Math.floor(val * 1.1);
      if (pair && pair[1] === rawKey) val = Math.floor(val * 0.9);
      stats[outKey] = Math.max(1, Math.floor(val * ivFactor));
    }
  }

  const total = Object.values(stats).reduce((sum, v) => sum + v, 0);
  return { stats, total, max_hp: stats.hp };
}

export function offlineRecommendMoves(
  catalog: PokedexCatalog,
  name: string,
  style: string,
  count = 6,
  level: number = DEFAULT_BUILD_LEVEL
): { style: string; moves: RecommendedMove[]; ability: string } {
  const profile = catalog.pokemon[name];
  const types = new Set(profile?.types ?? []);
  const scored: { score: number; idx: number; rec: RecommendedMove }[] = [];

  availableMoveNames(catalog, name, level).forEach((mvName, idx) => {
    const mv = catalog.moves[mvName];
    if (!mv) return;
    const damaging = mv.damage_class === "physical" || mv.damage_class === "special";
    const power = Number(mv.power ?? 0);
    const acc = Number(mv.accuracy ?? 100);
    let score = damaging ? Math.min(power, 150) * 0.28 + acc * 0.08 : 0;
    const reasons: string[] = [];

    if (types.has(mv.move_type)) {
      score += 18;
      reasons.push("STAB");
    }
    if (mv.ailment && SUPPORTED_AILMENTS.has(mv.ailment)) {
      score += 18;
      reasons.push("Status");
    }
    if (mv.stat_changes && Object.keys(mv.stat_changes).length > 0) {
      score += 14;
      reasons.push("Stat change");
    }

    if (style === "物理强攻") {
      score += mv.damage_class === "physical" ? 28 : damaging ? -18 : 0;
    } else if (style === "特殊强攻") {
      score += mv.damage_class === "special" ? 28 : damaging ? -18 : 0;
    } else if (style === "高速压制") {
      score += damaging ? 18 : 0;
      if ((mv.priority ?? 0) > 0) score += 16;
    } else if (style === "耐久防守") {
      score += mv.damage_class === "status" ? 16 : 8;
    } else if (style === "异常控制") {
      score += mv.ailment && SUPPORTED_AILMENTS.has(mv.ailment) ? 24 : 0;
      score += mv.stat_changes && Object.keys(mv.stat_changes).length > 0 ? 16 : 0;
      score -= damaging ? 8 : 0;
    } else {
      score += damaging ? 8 : 0;
    }

    if (!reasons.length) reasons.push(damaging ? "Direct damage" : "Support");
    scored.push({
      score,
      idx,
      rec: {
        ...mv,
        current_pp: mv.pp ?? 15,
        reason: reasons.join(" · "),
      },
    });
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return {
    style,
    moves: scored.slice(0, count).map((s) => s.rec),
    ability: profile?.abilities?.[0] ?? "none",
  };
}

export const PRESET_NATURES = [
  "neutral",
  "offense (+Atk, -Def)",
  "defense (+Def, -SpA)",
  "speed (+Spe, -SpD)",
  "special (+SpA, -Atk)",
] as const;

export function offlineBuildStandardPokemon(
  catalog: PokedexCatalog,
  name: string,
  level: number = DEFAULT_BUILD_LEVEL
): BuiltPokemon {
  const targetLevel = clampLevel(level);
  const profile = catalog.pokemon[name];
  const preview = offlineStatsPreview(catalog, {
    name,
    nature: "neutral",
    randomize_ivs: false,
    seed: 1,
    level: targetLevel,
  });
  const recommended = offlineRecommendMoves(catalog, name, "均衡型", 4, targetLevel).moves.map((m) => ({
    ...m,
    current_pp: m.pp ?? 15,
  }));
  return {
    name,
    level: targetLevel,
    types: profile?.types ? [...profile.types] : ["normal"],
    ability: profile?.abilities?.[0] ?? "none",
    stats: { ...preview.stats },
    max_hp: preview.stats.hp,
    current_hp: preview.stats.hp,
    moves: recommended,
    nickname: null,
    nature: "neutral",
    base_stats: profile?.stats ? { ...profile.stats } : { ...preview.stats },
    weight: profile?.weight ?? 60,
    sprite_url: null,
    status: null,
  };
}

export function offlineBuildRandomPokemon(
  catalog: PokedexCatalog,
  name: string,
  rng: () => number = Math.random,
  opts: {
    ivMin?: number;
    ivMax?: number;
    preferStrongMoves?: boolean;
    level?: number;
    /** Daily Challenge passes false to preserve its calibrated golden vectors. */
    respectLearnset?: boolean;
  } = {}
): BuiltPokemon {
  const profile = catalog.pokemon[name];
  const level = clampLevel(opts.level);
  const ivMin = opts.ivMin ?? 0.9;
  const ivMax = opts.ivMax ?? 1.1;
  const nature = PRESET_NATURES[Math.min(PRESET_NATURES.length - 1, Math.floor(rng() * PRESET_NATURES.length))];
  const base = profile?.stats ?? {
    hp: 80, attack: 80, defense: 80, "special-attack": 80, "special-defense": 80, speed: 80,
  };
  const pair = NATURE_PAIRS[nature];
  const stats: Record<string, number> = {};
  for (const [rawKey, outKey] of Object.entries(KEY_MAP)) {
    const b = Number(base[rawKey] ?? 80);
    const ivFactor = ivMin + rng() * (ivMax - ivMin);
    let val =
      rawKey === "hp"
        ? Math.floor(((2 * b + 31) * level) / 100) + level + 10
        : Math.floor(((2 * b + 31) * level) / 100) + 5;
    if (pair && pair[0] === rawKey) val = Math.floor(val * 1.1);
    if (pair && pair[1] === rawKey) val = Math.floor(val * 0.9);
    stats[outKey] = Math.max(1, Math.floor(val * ivFactor));
  }

  const abilities = profile?.abilities ?? ["none"];
  const ability = abilities[Math.min(abilities.length - 1, Math.floor(rng() * abilities.length))] ?? "none";

  const moveNames =
    opts.respectLearnset === false
      ? profile?.move_names ?? []
      : availableMoveNames(catalog, name, level);
  const pool = moveNames
    .map((n) => catalog.moves[n])
    .filter((m): m is MoveProfile => Boolean(m));
  let moveSource = pool;
  if (opts.preferStrongMoves !== undefined) {
    const sorted = [...pool].sort((a, b) => {
      const pA = a.damage_class === "status" ? 30 : (a.power ?? 0);
      const pB = b.damage_class === "status" ? 30 : (b.power ?? 0);
      return opts.preferStrongMoves ? pB - pA : pA - pB;
    });
    moveSource = sorted.slice(0, Math.max(4, Math.min(12, sorted.length)));
  }
  const poolCopy = [...moveSource];
  const targetMoves = Math.min(4, poolCopy.length);
  const picked: MoveProfile[] = [];
  for (let i = 0; i < targetMoves; i += 1) {
    const pickIdx = Math.min(poolCopy.length - 1, Math.max(0, Math.floor(rng() * poolCopy.length)));
    const [cand] = poolCopy.splice(pickIdx, 1);
    if (cand) picked.push({ ...cand, current_pp: cand.pp ?? 15 });
  }

  return {
    name,
    level,
    types: profile?.types ? [...profile.types] : ["normal"],
    ability,
    stats,
    max_hp: stats.hp,
    current_hp: stats.hp,
    moves: picked,
    nickname: null,
    nature,
    base_stats: profile?.stats ? { ...profile.stats } : { ...stats },
    weight: profile?.weight ?? 60,
    sprite_url: null,
    status: null,
  };
}

export function offlineBuildPokemon(
  catalog: PokedexCatalog,
  body: {
    name: string;
    level?: number;
    nature?: string;
    nickname?: string;
    ability?: string;
    moves?: string[];
    randomize_ivs?: boolean;
    stats_override?: Record<string, number>;
    /** Daily Challenge opts out to keep its deterministic golden movesets. */
    respectLearnset?: boolean;
  },
  rng: () => number = Math.random
): BuiltPokemon {
  // When called for a fresh generation with no explicit overrides, randomize
  // IV spread (±10%), ability, nature, AND moves.
  if (
    !body.nature &&
    !body.ability &&
    (!body.moves || body.moves.length === 0) &&
    !body.stats_override &&
    body.randomize_ivs !== false
  ) {
    return offlineBuildRandomPokemon(catalog, body.name, rng, {
      level: body.level ?? DEFAULT_BUILD_LEVEL,
      respectLearnset: body.respectLearnset,
    });
  }

  const profile = catalog.pokemon[body.name];
  const level = clampLevel(body.level ?? DEFAULT_BUILD_LEVEL);
  const nature =
    body.nature ?? PRESET_NATURES[Math.min(PRESET_NATURES.length - 1, Math.floor(rng() * PRESET_NATURES.length))];
  const preview = offlineStatsPreview(catalog, {
    name: body.name,
    nature,
    randomize_ivs: Boolean(body.randomize_ivs),
    custom_stats: body.stats_override ?? null,
    seed: Math.floor(rng() * 1e9),
    level,
  });
  const stats = { ...preview.stats };
  if (body.stats_override) {
    for (const [rawKey, outKey] of Object.entries(KEY_MAP)) {
      const overrideVal = body.stats_override[rawKey];
      if (typeof overrideVal === "number" && overrideVal > 0) {
        stats[outKey] = Math.round(overrideVal);
      }
    }
  }

  const generatedPoolNames =
    body.respectLearnset === false
      ? profile?.move_names ?? []
      : availableMoveNames(catalog, body.name, level);
  const pool = generatedPoolNames
    .map((n) => catalog.moves[n])
    .filter((m): m is MoveProfile => Boolean(m));
  let moves: MoveProfile[] = [];
  if (body.moves?.length) {
    moves = body.moves
      .map((n) => catalog.moves[n])
      .filter((m): m is MoveProfile => Boolean(m))
      .slice(0, 4)
      .map((m) => ({ ...m, current_pp: m.pp ?? 15 }));
  } else {
    const poolCopy = [...pool];
    const target = Math.min(4, poolCopy.length);
    for (let i = 0; i < target; i += 1) {
      const pickIdx = Math.min(poolCopy.length - 1, Math.max(0, Math.floor(rng() * poolCopy.length)));
      const [cand] = poolCopy.splice(pickIdx, 1);
      if (cand) moves.push({ ...cand, current_pp: cand.pp ?? 15 });
    }
  }

  const abilities = profile?.abilities ?? ["none"];
  const pickedAbility =
    body.ability || abilities[Math.min(abilities.length - 1, Math.floor(rng() * abilities.length))] || "none";

  return {
    name: body.name,
    level,
    types: profile?.types ? [...profile.types] : ["normal"],
    ability: pickedAbility,
    stats,
    max_hp: stats.hp,
    current_hp: stats.hp,
    moves,
    nickname: body.nickname?.trim() || null,
    nature,
    base_stats: profile?.stats ? { ...profile.stats } : { ...stats },
    weight: profile?.weight ?? 60,
    sprite_url: null,
    status: null,
  };
}
