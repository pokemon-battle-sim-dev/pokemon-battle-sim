// Distribution-aware individual & squad rating engine.
//
// Extends `typeCoverage.ts` so:
//   1. Each individual Pokémon receives a 10–100 rating factoring in effective
//      stats vs base expectations (so ±10% IV rolls tangibly shift the score!),
//      move quality (power/accuracy/STAB/coverage), and defensive typing.
//   2. The squad rating blends type coverage (42%), average individual rating
//      (43%), and balance/consistency (15%) — explicitly distinguishing a
//      skewed "1 Ace Carry + weak support" lineup from a balanced squad with
//      the same mean rating.
//   3. `generateOpponentByTier` constructs AI opponent squads tailored by both
//      individual Pokémon ratings and team archetype (`underdog`, `balanced-match`,
//      `ace-carry`, `elite`).

import { ALL_TYPES } from "./format";
import { analyzeTeam, rateTeam, type Grade } from "./typeCoverage";
import { offlineBuildRandomPokemon, offlineBuildStandardPokemon } from "./offlineBuilder";
import { clampLevel, DEFAULT_BUILD_LEVEL } from "./levelData";
import type { BuiltPokemon, PokedexCatalog, PokemonProfile, TeamEntryInput } from "../types";

type Chart = Record<string, Record<string, number>>;

export type IndividualTier = "S" | "A" | "B" | "C" | "D";
export type SquadArchetype = "balanced" | "ace-carry" | "skewed" | "building";
export type OpponentTeamTier = "underdog" | "balanced-match" | "ace-carry" | "elite" | "custom";

export interface IndividualRating {
  score: number;
  tier: IndividualTier;
  statScore: number;
  ivBonus: number;
  moveScore: number;
  typeScore: number;
}

export interface SquadDistributionRating {
  overallScore: number;
  coverageScore: number;
  meanIndividual: number;
  minIndividual: number;
  maxIndividual: number;
  stdDev: number;
  archetype: SquadArchetype;
  grade: Grade;
  individualRatings: IndividualRating[];
}

const STAT_KEYS: Array<keyof BuiltPokemon["stats"]> = [
  "hp",
  "attack",
  "defense",
  "sp_attack",
  "sp_defense",
  "speed",
];

function expectedStatAtLevel(baseStat: number, level: number, isHp: boolean): number {
  return isHp
    ? Math.floor(((2 * baseStat + 31) * level) / 100) + level + 10
    : Math.floor(((2 * baseStat + 31) * level) / 100) + 5;
}

function tierForScore(score: number): IndividualTier {
  if (score >= 82) return "S";
  if (score >= 70) return "A";
  if (score >= 56) return "B";
  if (score >= 42) return "C";
  return "D";
}

function gradeForScore(score: number): Grade {
  if (score === 0) return "building";
  if (score >= 82) return "excellent";
  if (score >= 66) return "solid";
  if (score >= 44) return "fair";
  return "weak";
}

/**
 * Rate a single built Pokémon in [10, 100].
 *
 * Crucially incorporates actual effective stats (`pokemon.stats`) compared
 * against neutral baseline expectations derived from `base_stats`, so higher
 * IV spreads (+10%) noticeably boost the rating and lower spreads (-10%) reduce it.
 */
export function ratePokemon(pokemon: BuiltPokemon, chart: Chart): IndividualRating {
  const level = clampLevel(pokemon.level ?? DEFAULT_BUILD_LEVEL);
  const stats = pokemon.stats ?? {};
  const actualTotal = STAT_KEYS.reduce((sum, k) => sum + Number(stats[k] ?? 80), 0);
  const keyMap: Record<keyof BuiltPokemon["stats"], string> = {
    hp: "hp",
    attack: "attack",
    defense: "defense",
    sp_attack: "special-attack",
    sp_defense: "special-defense",
    speed: "speed",
  };

  // Normalize the stat total to the reference level 50 so low-level squads are
  // judged on their base-stat quality instead of always landing on the floor.
  // At level 50 the factor is exactly 1, leaving all existing ratings unchanged.
  let statReferenceTotal = actualTotal;
  if (pokemon.base_stats) {
    const baseAt = (targetLevel: number): number =>
      STAT_KEYS.reduce((sum, k) => {
        const rawBase = Number(
          (pokemon.base_stats as Record<string, number>)[keyMap[k]] ??
            (pokemon.base_stats as Record<string, number>)[k] ??
            80
        );
        return sum + expectedStatAtLevel(rawBase, targetLevel, k === "hp");
      }, 0);
    const expectedAtLevel = baseAt(level);
    const expectedAtReference = baseAt(DEFAULT_BUILD_LEVEL);
    if (expectedAtLevel > 0) {
      statReferenceTotal = actualTotal * (expectedAtReference / expectedAtLevel);
    }
  }

  // Calibrated so weak early-stage (~195 BST) land around 35-48 (D/C),
  // balanced mid-tier (~350-430) around 62-75 (B/A), strong competitive
  // (~490-550) around 80-92 (A/S), and elite +10% IVs reach 94-100 (S).
  const statNorm = (statReferenceTotal - 410) / 430;
  const statScore = Math.max(18, Math.min(68, 28 + statNorm * 40));

  // Explicit IV/spread delta bonus vs neutral level-50 baseline from `base_stats`.
  let ivBonus = 0;
  if (pokemon.base_stats) {
    const expectedTotal = STAT_KEYS.reduce((sum, k) => {
      const rawBase = Number(
        (pokemon.base_stats as Record<string, number>)[keyMap[k]] ??
          (pokemon.base_stats as Record<string, number>)[k] ??
          80
      );
      return sum + expectedStatAtLevel(rawBase, level, k === "hp");
    }, 0);
    if (expectedTotal > 0) {
      const ratioDelta = (actualTotal - expectedTotal) / expectedTotal;
      // A +10% IV roll gives ~+8.5 rating pts; a -10% roll gives ~-8.5 rating pts.
      ivBonus = Math.max(-12, Math.min(12, ratioDelta * 85));
    }
  }

  // Move quality (0..22 pts): power, accuracy, STAB, coverage, status/setup.
  const moves = pokemon.moves ?? [];
  let moveScore = 0;
  if (moves.length > 0) {
    const stabTypes = new Set(pokemon.types ?? []);
    const distinctMoveTypes = new Set<string>();
    let bestHits = 0;
    let hasUtility = false;
    for (const m of moves.slice(0, 4)) {
      distinctMoveTypes.add(m.move_type);
      if (m.damage_class === "status") {
        hasUtility = true;
        bestHits += 4.5;
      } else {
        const power = Math.min(130, Number(m.power ?? 0));
        const acc = Math.max(0.5, Number(m.accuracy ?? 100) / 100);
        const stab = stabTypes.has(m.move_type) ? 1.2 : 1.0;
        bestHits += (power / 100) * acc * stab * 5.0;
      }
    }
    const avgMove = bestHits / Math.min(4, moves.length);
    const coverageBonus = Math.min(4, distinctMoveTypes.size);
    moveScore = Math.max(0, Math.min(22, avgMove * 2.5 + coverageBonus + (hasUtility ? 1.5 : 0)));
  }

  // Defensive typing (-6..+10 pts).
  let typeBalance = 0;
  const defTypes = pokemon.types ?? ["normal"];
  for (const atk of ALL_TYPES) {
    const mult = defTypes.reduce((acc, dt) => acc * (chart[atk]?.[dt] ?? 1), 1);
    if (mult === 0) typeBalance += 3.0;
    else if (mult < 1) typeBalance += 0.85;
    else if (mult >= 4) typeBalance -= 2.4;
    else if (mult > 1) typeBalance -= 1.0;
  }
  const typeScore = Math.max(-5, Math.min(12, typeBalance + 2));

  const raw = statScore + ivBonus + moveScore + typeScore + 12;
  const score = Math.round(Math.max(10, Math.min(100, raw)));

  return {
    score,
    tier: tierForScore(score),
    statScore: Math.round(statScore * 10) / 10,
    ivBonus: Math.round(ivBonus * 10) / 10,
    moveScore: Math.round(moveScore * 10) / 10,
    typeScore: Math.round(typeScore * 10) / 10,
  };
}

/**
 * Evaluate a full squad combining type coverage, individual Pokémon ratings
 * (including IV spread impact), and team distribution / variance.
 */
export function rateSquadWithDistribution(
  team: { pokemon: BuiltPokemon }[],
  chart: Chart
): SquadDistributionRating {
  if (team.length === 0) {
    return {
      overallScore: 0,
      coverageScore: 0,
      meanIndividual: 0,
      minIndividual: 0,
      maxIndividual: 0,
      stdDev: 0,
      archetype: "building",
      grade: "building",
      individualRatings: [],
    };
  }

  const coverageAnalysis = analyzeTeam(team, chart);
  const coverageScore = rateTeam(coverageAnalysis, team.length).score;
  const individualRatings = team.map((e) => ratePokemon(e.pokemon, chart));
  const scores = individualRatings.map((r) => r.score);

  const meanIndividual = scores.reduce((a, b) => a + b, 0) / scores.length;
  const minIndividual = Math.min(...scores);
  const maxIndividual = Math.max(...scores);
  const variance =
    scores.reduce((acc, s) => acc + (s - meanIndividual) ** 2, 0) / scores.length;
  const stdDev = Math.sqrt(variance);

  // Archetype classification distinguishes carry-heavy squads from balanced ones.
  let archetype: SquadArchetype = "balanced";
  if (team.length >= 2 && maxIndividual - meanIndividual >= 16 && stdDev >= 11) {
    archetype = "ace-carry";
  } else if (stdDev >= 9.5) {
    archetype = "skewed";
  }

  // Consistency term: balanced depth is slightly more resilient than 1 carry + weak bench.
  // Recalibrated so a strong balanced squad can readily reach 86-96 (A / Excellent).
  const consistencyBonus = Math.max(30, Math.min(100, 96 - stdDev * 1.9));
  const overallRaw =
    coverageScore * 0.40 + meanIndividual * 0.45 + consistencyBonus * 0.15;
  const overallScore = Math.round(Math.max(5, Math.min(100, overallRaw)));

  return {
    overallScore,
    coverageScore,
    meanIndividual: Math.round(meanIndividual * 10) / 10,
    minIndividual,
    maxIndividual,
    stdDev: Math.round(stdDev * 10) / 10,
    archetype,
    grade: gradeForScore(overallScore),
    individualRatings,
  };
}

export interface StandardRecommendation {
  name: string;
  id: number;
  types: string[];
  /** Standard (unrandomized neutral IV) individual score. */
  standardScore: number;
  /** Team overall score delta when adding the standard (unrandomized) build. */
  gain: number;
  /** Shared weakness types this species resists or is immune to. */
  patches: string[];
}

/**
 * Always return up to `limit` recommended Pokémon scored with their STANDARD
 * (unrandomized, neutral-IV) stats. Clicking a recommendation adds a freshly
 * randomized copy whose individual & team scores are then recomputed.
 */
export function recommendStandardAdditions(
  team: { pokemon: BuiltPokemon }[],
  chart: Chart,
  pokemonIndex: Record<string, PokemonProfile>,
  catalogLike?: PokedexCatalog,
  limit = 5,
  level: number = DEFAULT_BUILD_LEVEL
): StandardRecommendation[] {
  const alreadyPresent = new Set(team.map((e) => e.pokemon.name));
  const current = rateSquadWithDistribution(team, chart);
  const weakTypes = Object.keys(analyzeTeam(team, chart).weaknesses);
  const catalog: PokedexCatalog = catalogLike ?? {
    names: Object.keys(pokemonIndex),
    pokemon: pokemonIndex,
    moves: {},
    type_chart: chart,
    missing_pokemon: [],
    missing_moves: [],
  };

  const ranked: StandardRecommendation[] = [];
  for (const [name, profile] of Object.entries(pokemonIndex)) {
    if (alreadyPresent.has(name)) continue;
    const types = profile.types ?? [];
    if (types.length === 0) continue;

    const stdMon = offlineBuildStandardPokemon(catalog, name, level);
    const stdScore = ratePokemon(stdMon, chart).score;
    const nextRating = rateSquadWithDistribution([...team, { pokemon: stdMon }], chart);
    const gain = nextRating.overallScore - current.overallScore;
    const patches = weakTypes.filter(
      (w) => types.reduce((acc, dt) => acc * (chart[w]?.[dt] ?? 1), 1) < 1
    );
    ranked.push({ name, id: profile.id, types, standardScore: stdScore, gain, patches });
  }

  ranked.sort(
    (a, b) =>
      b.gain - a.gain ||
      b.patches.length - a.patches.length ||
      b.standardScore - a.standardScore ||
      a.id - b.id
  );
  return ranked.slice(0, limit);
}

function buildPokemonWithIvRange(
  species: string,
  catalog: PokedexCatalog,
  ivMin: number,
  ivMax: number,
  rng: () => number,
  preferStrongMoves: boolean,
  level: number = DEFAULT_BUILD_LEVEL
): BuiltPokemon {
  return offlineBuildRandomPokemon(catalog, species, rng, {
    ivMin,
    ivMax,
    preferStrongMoves,
    level,
  });
}

function bstOf(species: string, catalog: PokedexCatalog): number {
  const s = catalog.pokemon[species]?.stats;
  if (!s) return 400;
  return Object.values(s).reduce((sum, v) => sum + Number(v ?? 0), 0);
}

/** Mean squad level rounded to the nearest integer; 50 for an empty squad. */
export function averageTeamLevel(team: { pokemon: { level?: number } }[]): number {
  if (team.length === 0) return DEFAULT_BUILD_LEVEL;
  const mean = team.reduce((sum, entry) => sum + clampLevel(entry.pokemon.level), 0) / team.length;
  return clampLevel(Math.round(mean));
}

/**
 * Generate an AI opponent team matching the player's squad size and the
 * requested difficulty archetype using both individual and team ratings.
 */
export function generateOpponentByTier(
  tier: Exclude<OpponentTeamTier, "custom">,
  playerTeam: TeamEntryInput[],
  catalog: PokedexCatalog,
  rng: () => number = Math.random,
  level?: number
): { entries: TeamEntryInput[]; rating: SquadDistributionRating } {
  const size = Math.max(1, Math.min(6, playerTeam.length || 3));
  const targetLevel = clampLevel(level ?? averageTeamLevel(playerTeam));
  const sortedByBst = [...catalog.names].sort((a, b) => bstOf(a, catalog) - bstOf(b, catalog));
  const n = sortedByBst.length;

  const pickUnique = (pool: string[], used: Set<string>): string => {
    const fresh = pool.filter((sp) => !used.has(sp));
    const src = fresh.length > 0 ? fresh : pool.length > 0 ? pool : catalog.names;
    const picked = src[Math.min(src.length - 1, Math.floor(rng() * src.length))];
    used.add(picked);
    return picked;
  };

  const used = new Set<string>();
  const built: BuiltPokemon[] = [];

  if (tier === "underdog") {
    const lowPool = sortedByBst.slice(0, Math.max(1, Math.floor(n * 0.4)));
    for (let i = 0; i < size; i += 1) {
      built.push(
        buildPokemonWithIvRange(pickUnique(lowPool, used), catalog, 0.88, 0.96, rng, false, targetLevel)
      );
    }
  } else if (tier === "ace-carry") {
    const bossPool = sortedByBst.slice(Math.floor(n * 0.82));
    const weakPool = sortedByBst.slice(0, Math.max(1, Math.floor(n * 0.32)));
    // Lead slot is the high-IV Boss Ace; remaining slots are noticeably weaker support.
    built.push(
      buildPokemonWithIvRange(pickUnique(bossPool, used), catalog, 1.05, 1.1, rng, true, targetLevel)
    );
    for (let i = 1; i < size; i += 1) {
      built.push(
        buildPokemonWithIvRange(pickUnique(weakPool, used), catalog, 0.86, 0.95, rng, false, targetLevel)
      );
    }
  } else if (tier === "elite") {
    const elitePool = sortedByBst.slice(Math.floor(n * 0.72));
    for (let i = 0; i < size; i += 1) {
      built.push(
        buildPokemonWithIvRange(pickUnique(elitePool, used), catalog, 1.03, 1.1, rng, true, targetLevel)
      );
    }
  } else {
    // "balanced-match": match the player's mean individual rating with tight variance.
    const playerRating = rateSquadWithDistribution(playerTeam, catalog.type_chart);
    const targetBst =
      playerTeam.length > 0
        ? playerTeam.reduce((sum, e) => sum + bstOf(e.pokemon.name, catalog), 0) / playerTeam.length
        : 450;
    const band = sortedByBst.filter((sp) => Math.abs(bstOf(sp, catalog) - targetBst) <= 85);
    const matchPool = band.length >= size ? band : sortedByBst.slice(Math.floor(n * 0.35), Math.floor(n * 0.75));
    const ivBase = playerRating.meanIndividual >= 72 ? 1.0 : playerRating.meanIndividual >= 55 ? 0.96 : 0.92;
    for (let i = 0; i < size; i += 1) {
      built.push(
        buildPokemonWithIvRange(
          pickUnique(matchPool, used),
          catalog,
          Math.max(0.88, ivBase - 0.04),
          Math.min(1.1, ivBase + 0.05),
          rng,
          playerRating.meanIndividual >= 60,
          targetLevel
        )
      );
    }
  }

  const entries: TeamEntryInput[] = built.map((pokemon, idx) => ({
    id:
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `ai-${tier}-${Date.now()}-${idx}`,
    pokemon,
  }));

  return {
    entries,
    rating: rateSquadWithDistribution(entries, catalog.type_chart),
  };
}
