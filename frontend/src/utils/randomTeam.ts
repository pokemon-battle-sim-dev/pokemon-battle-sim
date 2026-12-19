// Helpers for score-gated random squad generation (Quick Starter & Random Opponent).
//
// Strictly enforces MAX_TEAM_SIZE (never adds past 6) and evaluates candidate
// additions through the existing `typeCoverage.ts` scoring engine so generated
// squads clear a progressive coverage threshold.

import { analyzeTeam, rateTeam } from "./typeCoverage";
import type { BuiltPokemon, MoveProfile, PokedexCatalog, TeamEntryInput } from "../types";

export const MAX_TEAM_SIZE = 6;

export interface BuildRandomOptions {
  /** Number of Pokémon desired to add (still clamped to MAX_TEAM_SIZE - existing.length). */
  count: number;
  /** Existing team entries to avoid exceeding MAX_TEAM_SIZE or duplicating species. */
  existing: TeamEntryInput[];
  /** Catalog providing species names, profiles, moves, and type chart. */
  catalog: PokedexCatalog;
  /** Optional builder function (defaults to local offline build from catalog). */
  buildOne?: (species: string) => Promise<BuiltPokemon>;
  /** Random source returning [0, 1); injectable for deterministic tests. */
  rng?: () => number;
  /** Max random candidate probes per slot before picking best sampled score. */
  attemptsPerSlot?: number;
}

export interface BuildRandomResult {
  added: TeamEntryInput[];
  score: number;
}

function defaultMinScore(nextSize: number): number {
  return Math.min(72, 22 + nextSize * 9);
}

function buildLocalPokemon(species: string, catalog: PokedexCatalog, rng: () => number): BuiltPokemon {
  const profile = catalog.pokemon[species];
  const baseStats = profile?.stats ?? {
    hp: 80, attack: 80, defense: 80, "special-attack": 80, "special-defense": 80, speed: 80,
  };
  const scale = (base: number, isHp: boolean) => {
    const jitter = 0.9 + rng() * 0.2;
    return isHp
      ? Math.max(80, Math.floor((base * 2 + 110) * 0.5 * jitter + 45))
      : Math.max(40, Math.floor((base * 2 + 5) * 0.5 * jitter + 25));
  };
  const stats = {
    hp: scale(baseStats.hp ?? 80, true),
    attack: scale(baseStats.attack ?? 80, false),
    defense: scale(baseStats.defense ?? 80, false),
    sp_attack: scale(baseStats["special-attack"] ?? 80, false),
    sp_defense: scale(baseStats["special-defense"] ?? 80, false),
    speed: scale(baseStats.speed ?? 80, false),
  };
  const movePool = (profile?.move_names ?? [])
    .map((n) => catalog.moves[n])
    .filter((m): m is NonNullable<typeof m> => Boolean(m));
  const damaging = movePool
    .filter((m) => m.damage_class !== "status" && (m.power ?? 0) > 0)
    .sort((a, b) => (b.power ?? 0) - (a.power ?? 0));
  const picked: MoveProfile[] = [];
  const usedMoves = new Set<string>();
  const source = damaging.length >= 4 ? damaging.slice(0, 12) : movePool;
  while (picked.length < 4 && source.length > picked.length) {
    const cand = source[Math.floor(rng() * source.length)];
    if (!cand || usedMoves.has(cand.name)) continue;
    usedMoves.add(cand.name);
    picked.push({
      ...cand,
      current_pp: cand.pp ?? 15,
    });
  }
  const abilities = profile?.abilities ?? ["none"];
  const ability = abilities[Math.floor(rng() * abilities.length)] ?? "none";

  return {
    name: species,
    level: 50,
    types: profile?.types ? [...profile.types] : ["normal"],
    ability,
    stats,
    max_hp: stats.hp,
    current_hp: stats.hp,
    moves: picked,
    nickname: null,
    nature: "neutral",
    base_stats: { ...stats },
    weight: 60,
    sprite_url: null,
    status: null,
  };
}

/**
 * Compute how many Pokémon can still be added without exceeding MAX_TEAM_SIZE.
 * E.g. existing=4, requested=3 -> returns 2 (never 7 total).
 */
export function clampAddCount(existingCount: number, requestedCount: number): number {
  const remaining = Math.max(0, MAX_TEAM_SIZE - Math.max(0, existingCount));
  return Math.max(0, Math.min(remaining, requestedCount));
}

export async function generateScoredRandomAdditions(
  opts: BuildRandomOptions
): Promise<BuildRandomResult> {
  const { catalog, existing, count } = opts;
  const rng = opts.rng ?? Math.random;
  const attemptsPerSlot = opts.attemptsPerSlot ?? 20;
  const buildOne = opts.buildOne ?? (async (sp: string) => buildLocalPokemon(sp, catalog, rng));

  const toAdd = clampAddCount(existing.length, count);
  const working: TeamEntryInput[] = [...existing];
  const added: TeamEntryInput[] = [];
  const usedSpecies = new Set(existing.map((e) => e.pokemon.name));

  for (let slot = 0; slot < toAdd; slot += 1) {
    const pool = catalog.names.filter((n) => !usedSpecies.has(n));
    const candidatesSource = pool.length > 0 ? pool : catalog.names;
    if (candidatesSource.length === 0) break;

    const minScore = defaultMinScore(working.length + 1);
    let bestSpecies = candidatesSource[0];
    let bestScore = -1;

    for (let attempt = 0; attempt < attemptsPerSlot; attempt += 1) {
      const species = candidatesSource[Math.floor(rng() * candidatesSource.length)];
      const profile = catalog.pokemon[species];
      const probe = { pokemon: { name: species, types: profile?.types ?? ["normal"] } };
      const next = [...working, probe];
      const score = rateTeam(analyzeTeam(next, catalog.type_chart), next.length).score;
      if (score > bestScore) {
        bestScore = score;
        bestSpecies = species;
      }
      if (score >= minScore) {
        bestSpecies = species;
        bestScore = score;
        break;
      }
    }

    const built = await buildOne(bestSpecies);
    const entry: TeamEntryInput = {
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `rnd-${Date.now()}-${slot}`,
      pokemon: built,
    };
    usedSpecies.add(bestSpecies);
    working.push(entry);
    added.push(entry);
  }

  const finalScore = rateTeam(analyzeTeam(working, catalog.type_chart), working.length).score;
  return { added, score: finalScore };
}
