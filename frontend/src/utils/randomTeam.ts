// Helpers for greedy max-score random squad generation (Quick Starter & Random Opponent).
//
// Strictly enforces MAX_TEAM_SIZE (never adds past 6). For each slot, evaluates
// every unused species via `typeCoverage.ts` and picks the candidate delivering
// the highest team score gain (breaking exact ties randomly via `rng`).

import { analyzeTeam, rateTeam } from "./typeCoverage";
import { offlineBuildRandomPokemon } from "./offlineBuilder";
import { clampLevel, DEFAULT_BUILD_LEVEL } from "./levelData";
import type { BuiltPokemon, PokedexCatalog, TeamEntryInput } from "../types";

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
  /** Level for the default local builder; ignored when `buildOne` is supplied. */
  level?: number;
  /** @deprecated Full-catalog greedy scan now evaluates every unused candidate. */
  attemptsPerSlot?: number;
}

export interface BuildRandomResult {
  added: TeamEntryInput[];
  score: number;
}

function buildLocalPokemon(
  species: string,
  catalog: PokedexCatalog,
  rng: () => number,
  level: number
): BuiltPokemon {
  return offlineBuildRandomPokemon(catalog, species, rng, { level });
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
  const level = clampLevel(opts.level ?? DEFAULT_BUILD_LEVEL);
  const buildOne = opts.buildOne ?? (async (sp: string) => buildLocalPokemon(sp, catalog, rng, level));

  const toAdd = clampAddCount(existing.length, count);
  const working: TeamEntryInput[] = [...existing];
  const added: TeamEntryInput[] = [];
  const usedSpecies = new Set(existing.map((e) => e.pokemon.name));

  for (let slot = 0; slot < toAdd; slot += 1) {
    const pool = catalog.names.filter((n) => !usedSpecies.has(n));
    const candidatesSource = pool.length > 0 ? pool : catalog.names;
    if (candidatesSource.length === 0) break;

    let bestScore = -Infinity;
    let bestCandidates: string[] = [];

    for (const species of candidatesSource) {
      const profile = catalog.pokemon[species];
      const probe = { pokemon: { name: species, types: profile?.types ?? ["normal"] } };
      const next = [...working, probe];
      const score = rateTeam(analyzeTeam(next, catalog.type_chart), next.length).score;
      if (score > bestScore) {
        bestScore = score;
        bestCandidates = [species];
      } else if (score === bestScore) {
        bestCandidates.push(species);
      }
    }

    const pickIdx = Math.min(
      bestCandidates.length - 1,
      Math.max(0, Math.floor(rng() * bestCandidates.length))
    );
    const bestSpecies = bestCandidates[pickIdx] ?? candidatesSource[0];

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
