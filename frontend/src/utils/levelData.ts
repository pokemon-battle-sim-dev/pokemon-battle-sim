// Static level-up learnsets and growth curves (t35 data, bundled offline).
// Learnset gating keeps generated and recommended movesets legal for the
// Pokémon's level; growth curves describe XP-to-level and are surfaced in the
// builder without changing the stat formula.

import rawLevelData from "../../public/data/learnset.json";
import type { PokedexCatalog, PokemonProfile } from "../types";

export interface GrowthRateData {
  name: string;
  experience: number[];
}

export interface LevelSpeciesData {
  growthRateId: number;
  learnset: [number, number][];
}

export interface LevelEvolution {
  from: number;
  to: number;
  minLevel: number;
  trigger?: string;
}

export interface LevelData {
  version: number;
  maxLevel: number;
  growthRates: Record<string, GrowthRateData>;
  species: Record<string, LevelSpeciesData>;
  moves: Record<string, string>;
  evolutions: LevelEvolution[];
  evolutionMoves: [number, number][];
}

export const LEVEL_DATA = rawLevelData as unknown as LevelData;
export const DEFAULT_BUILD_LEVEL = 50;

export function clampLevel(level: number | undefined | null): number {
  const value = Number.isFinite(level) ? Math.floor(level as number) : DEFAULT_BUILD_LEVEL;
  return Math.min(100, Math.max(1, value));
}

export function speciesIdForName(
  catalog: PokedexCatalog,
  name: string,
  data: LevelData = LEVEL_DATA
): string | null {
  // `catalog.names` is an ordered name list, not an id map; the profile's
  // numeric species id is the only reliable key into the static learnset.
  const profile = catalog.pokemon[name] as (PokemonProfile & { id?: number | string }) | undefined;
  if (profile?.id !== undefined && data.species[String(profile.id)]) return String(profile.id);
  return null;
}

export function levelSpeciesData(
  catalog: PokedexCatalog,
  name: string,
  data: LevelData = LEVEL_DATA
): LevelSpeciesData | null {
  const id = speciesIdForName(catalog, name, data);
  return id ? data.species[id] ?? null : null;
}

/**
 * Level-gated move pool for a species.
 *
 * - Only level-up moves with `1 <= minLevel <= level` are included; evolution
 *   moves (`minLevel === 0`) are intentionally ignored.
 * - When the unlocked pool has no damaging move, the lowest-level damaging move
 *   from the species' full level-up learnset is added, so a low-level set is
 *   never Struggle-only.
 * - If the species has no learnset data (e.g. synthetic catalogs or unknown
 *   forms), fall back to the legacy `move_names` pool.
 */
export function availableMoveNames(
  catalog: PokedexCatalog,
  name: string,
  level: number = DEFAULT_BUILD_LEVEL,
  data: LevelData = LEVEL_DATA
): string[] {
  const profile = catalog.pokemon[name];
  if (!profile) return [];
  const entry = levelSpeciesData(catalog, name, data);
  if (!entry) return [...(profile.move_names ?? [])];

  const targetLevel = clampLevel(level);
  const legal: { name: string; minLevel: number }[] = [];
  for (const [moveId, minLevel] of entry.learnset) {
    if (minLevel < 1) continue;
    const slug = data.moves[String(moveId)];
    if (!slug || !catalog.moves[slug]) continue;
    if (!legal.some((move) => move.name === slug)) legal.push({ name: slug, minLevel });
  }
  legal.sort((a, b) => a.minLevel - b.minLevel || a.name.localeCompare(b.name));
  // Sort by minimum level then name so the unlocked pool keeps a stable,
  // deterministic order for score ties.
  const unlocked = legal.filter((move) => move.minLevel <= targetLevel).map((move) => move.name);

  const isDamaging = (moveName: string): boolean => {
    const move = catalog.moves[moveName];
    if (!move) return false;
    return Boolean(Number(move.power ?? 0) > 0) && move.damage_class !== "status";
  };

  if (!unlocked.some(isDamaging)) {
    const earliest = legal.find((move) => isDamaging(move.name));
    if (earliest && !unlocked.includes(earliest.name)) unlocked.push(earliest.name);
  }
  if (unlocked.length === 0) return [...(profile.move_names ?? [])];
  return unlocked;
}

export interface GrowthCurveInfo {
  id: string;
  name: string;
  experienceForLevel: number;
  maxLevel: number;
}

export function growthCurveForSpecies(
  catalog: PokedexCatalog,
  name: string,
  level: number = DEFAULT_BUILD_LEVEL,
  data: LevelData = LEVEL_DATA
): GrowthCurveInfo | null {
  const entry = levelSpeciesData(catalog, name, data);
  if (!entry) return null;
  const curve = data.growthRates[String(entry.growthRateId)];
  if (!curve || !Array.isArray(curve.experience)) return null;
  const targetLevel = clampLevel(level);
  const exp = curve.experience[Math.min(curve.experience.length - 1, targetLevel - 1)];
  return {
    id: String(entry.growthRateId),
    name: curve.name,
    experienceForLevel: Number(exp ?? 0),
    maxLevel: data.maxLevel,
  };
}
