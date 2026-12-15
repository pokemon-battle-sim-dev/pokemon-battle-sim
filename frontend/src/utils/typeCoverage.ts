//
// Team type-coverage engine, ported faithfully from the open-source reference
// project pokemonbuilder.app (github.com/ensinho/pokemonTeamBuilder) so the
// score behaves identically for the same roster. Pure frontend: it consumes the
// type chart already present in the Pokédex catalog and needs no backend.
//
// Reference mapping (our chart is `chart[attacking][defending]`, the reference
// uses `chart[type].{damageTaken, damageDealt}` keyed by capitalized types):
//   ref.chart[A].damageTaken[B]  ===  our chart[B][A]
//   ref.chart[A].damageDealt[B]  ===  our chart[A][B]

import { ALL_TYPES } from "./format";
import type { BuiltPokemon, PokemonProfile } from "../types";

type Chart = Record<string, Record<string, number>>;

// Offensive-threat priority used to break ties when picking the most relevant
// "unresisted" type for the insight list (copied verbatim from the reference).
const UNRESISTED_PRIORITY = [
  "fairy", "ground", "ice", "fighting", "ghost", "dragon",
  "fire", "water", "electric", "rock", "dark", "steel",
  "flying", "psychic", "grass", "poison", "bug", "normal",
];

export type Grade = "building" | "weak" | "fair" | "solid" | "excellent";
export type SegmentId = "resisted" | "neutral" | "unresisted" | "critical";

export interface TeamAnalysis {
  /** Defending types the team can hit for 2× (offensive coverage). */
  strengths: Set<string>;
  /** Shared weaknesses: attacking type -> number of members weak to it. */
  weaknesses: Record<string, number>;
  /** Resist/immune coverage: attacking type -> number of members resisting it. */
  defensiveCoverage: Record<string, number>;
}

export interface SuggestedSpecies {
  name: string;
  id: number;
  types: string[];
  /** Predicted score increase if added to the team. */
  gain: number;
  /** Shared weaknesses this species patches. */
  patches: string[];
}

export interface TeamCoverage {
  analysis: TeamAnalysis;
  score: number;
  grade: Grade;
  covered: number;
  total: number;
  segments: { id: SegmentId; count: number }[];
  grid: Record<string, SegmentId>;
  topWeak: [string, number] | null;
  topUnresisted: string | null;
  topResist: [string, number] | null;
  suggestedType: string | null;
  suggestions: SuggestedSpecies[];
}

interface TeamMemberLike {
  pokemon: { name: string; types: string[] };
}

function defensiveMultiplier(chart: Chart, attacking: string, types: string[]): number {
  let mult = 1;
  for (const t of types) mult *= chart[attacking]?.[t] ?? 1;
  return mult;
}

export function analyzeTeam(team: TeamMemberLike[], chart: Chart): TeamAnalysis {
  const weaknesses: Record<string, number> = {};
  const defensiveCoverage: Record<string, number> = {};
  const strengths = new Set<string>();

  // Offensive coverage: any member type that deals >1 into a defending type.
  for (const entry of team) {
    for (const type of entry.pokemon.types) {
      const dealt = chart[type] ?? {};
      for (const vs of ALL_TYPES) {
        if ((dealt[vs] ?? 1) > 1) strengths.add(vs);
      }
    }
  }

  const size = team.length;
  for (const attacking of ALL_TYPES) {
    let weakCount = 0;
    let resistanceCount = 0;
    for (const entry of team) {
      const mult = defensiveMultiplier(chart, attacking, entry.pokemon.types);
      if (mult > 1) weakCount++;
      else if (mult < 1) resistanceCount++;
    }
    // Shared weakness: at least half the team is weak AND the weak outnumber
    // the resisters (so a lone immunity is never swallowed by a weak member).
    if (weakCount > 0 && weakCount * 2 >= size && weakCount > resistanceCount) {
      weaknesses[attacking] = weakCount;
    }
    if (resistanceCount > 0) {
      defensiveCoverage[attacking] = resistanceCount;
    }
  }

  return { strengths, weaknesses, defensiveCoverage };
}

export function rateTeam(
  analysis: TeamAnalysis,
  teamSize: number
): { score: number; grade: Grade } {
  if (!teamSize) return { score: 0, grade: "building" };
  const offense = analysis.strengths.size;
  const resist = Object.keys(analysis.defensiveCoverage).length;
  const weak = Object.keys(analysis.weaknesses).length;
  const raw = 50 + offense * 2 + resist * 1.5 - weak * 7.5 + (teamSize >= 6 ? 5 : 0);
  const score = Math.round(Math.max(5, Math.min(100, raw)));
  let grade: Grade = "weak";
  if (score >= 82) grade = "excellent";
  else if (score >= 66) grade = "solid";
  else if (score >= 44) grade = "fair";
  return { score, grade };
}

function buildCoverageInsight(analysis: TeamAnalysis, chart: Chart) {
  const { strengths, weaknesses, defensiveCoverage } = analysis;

  const grid: Record<string, SegmentId> = {};
  let critical = 0;
  let resisted = 0;
  let neutral = 0;
  let unresisted = 0;
  const unresistedTypes: string[] = [];

  for (const type of ALL_TYPES) {
    const isWeak = (weaknesses[type] ?? 0) > 0;
    const resistCount = defensiveCoverage[type] ?? 0;
    const isStrongOff = strengths.has(type);
    let seg: SegmentId;
    if (isWeak) {
      seg = "critical";
      critical++;
    } else if (resistCount > 0) {
      seg = "resisted";
      resisted++;
    } else if (isStrongOff) {
      seg = "neutral";
      neutral++;
    } else {
      seg = "unresisted";
      unresisted++;
    }
    grid[type] = seg;
    if (resistCount === 0) unresistedTypes.push(type);
  }

  // 1. Most severe shared weakness.
  const weakEntries = Object.entries(weaknesses)
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const topWeak: [string, number] | null = weakEntries[0] ?? null;

  // 2. Most relevant unresisted type (prefer ones the team also can't hit back).
  const topWeakType = topWeak?.[0] ?? null;
  const unresistedPool = unresistedTypes
    .filter((t) => t !== topWeakType)
    .sort((a, b) => {
      const aUnc = strengths.has(a) ? 1 : 0;
      const bUnc = strengths.has(b) ? 1 : 0;
      if (aUnc !== bUnc) return aUnc - bUnc;
      return UNRESISTED_PRIORITY.indexOf(a) - UNRESISTED_PRIORITY.indexOf(b);
    });
  const topUnresisted = unresistedPool[0] ?? (!topWeak ? unresistedTypes[0] : null) ?? null;

  // 3. Best defensively covered type.
  const resistEntries = Object.entries(defensiveCoverage)
    .filter(([t, c]) => c > 0 && !weaknesses[t])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const topResist: [string, number] | null =
    resistEntries[0] ??
    Object.entries(defensiveCoverage)
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ??
    null;

  // 4. Recommended counter type to add next (scored across weaknesses,
  // unresisted gaps and missing offensive coverage).
  let suggestedType: string | null = null;
  let bestScore = 0;
  for (const candidate of ALL_TYPES) {
    let score = 0;
    for (const [wType, wCount] of weakEntries) {
      const mult = chart[wType]?.[candidate] ?? 1; // candidate takes damage from wType
      if (mult === 0) score += wCount * 5;
      else if (mult < 1) score += wCount * 4;
      else if (mult > 1) score -= wCount * 3;
    }
    for (const uType of unresistedTypes) {
      if ((chart[uType]?.[candidate] ?? 1) < 1) score += 1.5;
    }
    for (const tType of ALL_TYPES) {
      if (!strengths.has(tType) && (chart[candidate]?.[tType] ?? 1) > 1) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      suggestedType = candidate;
    }
  }

  return {
    covered: resisted + neutral,
    total: ALL_TYPES.length,
    segments: (
      [
        { id: "resisted" as const, count: resisted },
        { id: "neutral" as const, count: neutral },
        { id: "unresisted" as const, count: unresisted },
        { id: "critical" as const, count: critical },
      ]
    ).filter((s) => s.count > 0),
    grid,
    topWeak,
    topUnresisted,
    topResist,
    suggestedType,
  };
}

function recommendSpecies(
  team: TeamMemberLike[],
  chart: Chart,
  pokemonIndex: Record<string, PokemonProfile>,
  analysis: TeamAnalysis,
  currentScore: number
): SuggestedSpecies[] {
  const inTeam = new Set(team.map((e) => e.pokemon.name));
  const weaknessTypes = Object.keys(analysis.weaknesses);
  const results: SuggestedSpecies[] = [];

  for (const [name, profile] of Object.entries(pokemonIndex)) {
    if (inTeam.has(name)) continue;
    const types = profile.types ?? [];
    if (!types.length) continue;
    // Simulate adding this species and re-rate the team.
    const entry: TeamMemberLike = { pokemon: { name, types } };
    const next = analyzeTeam([...team, entry], chart);
    const { score } = rateTeam(next, team.length + 1);
    const gain = score - currentScore;
    if (gain <= 0) continue;
    const patches = weaknessTypes.filter((w) => defensiveMultiplier(chart, w, types) < 1);
    results.push({ name, id: profile.id, types, gain, patches });
  }

  results.sort((a, b) => b.gain - a.gain || a.id - b.id);
  return results.slice(0, 5);
}

export function computeTeamCoverage(
  team: { pokemon: BuiltPokemon }[],
  chart: Chart,
  pokemonIndex?: Record<string, PokemonProfile>
): TeamCoverage {
  const analysis = analyzeTeam(team, chart);
  const { score, grade } = rateTeam(analysis, team.length);

  if (team.length === 0) {
    return {
      analysis,
      score,
      grade,
      covered: 0,
      total: ALL_TYPES.length,
      segments: [],
      grid: {},
      topWeak: null,
      topUnresisted: null,
      topResist: null,
      suggestedType: null,
      suggestions: [],
    };
  }

  const insight = buildCoverageInsight(analysis, chart);
  const suggestions = pokemonIndex
    ? recommendSpecies(team, chart, pokemonIndex, analysis, score)
    : [];

  return { analysis, score, grade, ...insight, suggestions };
}
