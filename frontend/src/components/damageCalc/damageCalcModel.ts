import {
  calculateDamage,
  type EngineMove,
  type EnginePokemon,
  type EngineStats,
} from "../../battle/engine/damage";
import { emptyField, type FieldState } from "../../battle/engine/moveEffects";
import { typeEffectiveness } from "../../battle/engine/typeChart";
import type { PokedexCatalog, PokemonProfile } from "../../types";

export const WEATHER_OPTIONS = ["none", "rain", "sun", "sandstorm", "hail", "snow"] as const;
export type WeatherSetting = (typeof WEATHER_OPTIONS)[number];

export const TERRAIN_OPTIONS = ["none", "electric", "grassy", "psychic", "misty"] as const;
export type TerrainSetting = (typeof TERRAIN_OPTIONS)[number];

export const SCREEN_OPTIONS = ["reflect", "light-screen", "aurora-veil"] as const;
export type ScreenSetting = (typeof SCREEN_OPTIONS)[number];

export const STAGE_STATS = ["attack", "defense", "sp_attack", "sp_defense"] as const;
export type StageStat = (typeof STAGE_STATS)[number];

export type AttackerStatus = "none" | "burn";

export interface SideState {
  species: string;
  level: number;
  stats: EngineStats;
  stages: Record<StageStat, number>;
  ability: string;
}

export interface MatchupOptions {
  weather: WeatherSetting;
  terrain: TerrainSetting;
  critical: boolean;
  screens: readonly ScreenSetting[];
  attackerStatus: AttackerStatus;
  attackerLowHp: boolean;
}

export interface DamageRoll {
  roll: number;
  damage: number;
}

export interface MatchupResult {
  attacker: SideState;
  defender: SideState;
  moveName: string;
  movePower: number;
  damageClass: string;
  effectiveMoveType: string;
  typeMultiplier: number;
  stab: number;
  damageMin: number;
  damageMax: number;
  minPercent: number;
  maxPercent: number;
  defenderMaxHp: number;
  koRolls: number;
  totalRolls: number;
  rolls: DamageRoll[];
  outcome: "damage" | "immune" | "none";
}

const PREFERRED_ATTACKERS = ["charizard", "blastoise", "pikachu", "garchomp", "mewtwo"];
const PREFERRED_DEFENDERS = ["venusaur", "snorlax", "gengar", "dragonite", "blissey"];
const PREFERRED_MOVES = [
  "flamethrower",
  "thunderbolt",
  "surf",
  "earthquake",
  "ice-beam",
  "psychic",
  "shadow-ball",
  "energy-ball",
  "close-combat",
  "dragon-claw",
  "sludge-bomb",
];

const FIXED_DAMAGE_MOVES = new Set([
  "dragon-rage",
  "sonic-boom",
  "seismic-toss",
  "night-shade",
  "super-fang",
  "natures-madness",
  "endeavor",
  "final-gambit",
  "fissure",
  "guillotine",
  "horn-drill",
  "sheer-cold",
]);

const WEATHER_BALL_TYPES: Record<string, string> = {
  rain: "water",
  sun: "fire",
  hail: "ice",
  snow: "ice",
  sandstorm: "rock",
};

export const DEFAULT_LEVEL = 50;
export const MIN_LEVEL = 1;
export const MAX_LEVEL = 100;

export function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return DEFAULT_LEVEL;
  return Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(level)));
}

export function clampStage(stage: number): number {
  if (!Number.isFinite(stage)) return 0;
  return Math.max(-6, Math.min(6, Math.round(stage)));
}

export function emptyStages(): Record<StageStat, number> {
  return { attack: 0, defense: 0, sp_attack: 0, sp_defense: 0 };
}

function baseStat(profile: PokemonProfile, raw: string, normalized: string): number {
  const value = Number(profile.stats?.[raw] ?? profile.stats?.[normalized] ?? 80);
  return Number.isFinite(value) ? value : 80;
}

/**
 * Neutral-nature stat preview with 31 IVs and 0 EVs, matching the simulator's
 * offline builder. Level changes reset stats to this baseline; every field can
 * then be edited by hand to match a custom spread.
 */
export function neutralStats(catalog: PokedexCatalog, species: string, level: number): EngineStats {
  const profile = catalog.pokemon[species];
  const l = clampLevel(level);
  const calc = (raw: string, normalized: string, isHp: boolean): number => {
    const base = baseStat(profile ?? ({ stats: {} } as PokemonProfile), raw, normalized);
    const core = Math.floor(((2 * base + 31) * l) / 100);
    return isHp ? core + l + 10 : core + 5;
  };
  return {
    hp: calc("hp", "hp", true),
    attack: calc("attack", "attack", false),
    defense: calc("defense", "defense", false),
    sp_attack: calc("special-attack", "sp_attack", false),
    sp_defense: calc("special-defense", "sp_defense", false),
    speed: calc("speed", "speed", false),
  };
}

export function abilityChoices(catalog: PokedexCatalog, species: string): string[] {
  const profile = catalog.pokemon[species];
  if (!profile) return [];
  return [...new Set([...(profile.abilities ?? []), ...(profile.hidden_abilities ?? [])])];
}

export function defaultSide(
  catalog: PokedexCatalog,
  species: string,
  level: number = DEFAULT_LEVEL
): SideState {
  const l = clampLevel(level);
  return {
    species,
    level: l,
    stats: neutralStats(catalog, species, l),
    stages: emptyStages(),
    ability: abilityChoices(catalog, species)[0] ?? "",
  };
}

function isSelectableMove(catalog: PokedexCatalog, name: string): boolean {
  const move = catalog.moves[name];
  if (!move || move.damage_class === "status") return false;
  return Number(move.power ?? 0) > 0 || FIXED_DAMAGE_MOVES.has(name);
}

export function selectableMovesFor(catalog: PokedexCatalog, species: string): string[] {
  const profile = catalog.pokemon[species];
  if (!profile) return [];
  return [...new Set(profile.move_names ?? [])]
    .filter((name) => isSelectableMove(catalog, name))
    .sort((a, b) => a.localeCompare(b));
}

export function defaultMoveFor(catalog: PokedexCatalog, species: string): string {
  const moves = selectableMovesFor(catalog, species);
  if (moves.length === 0) return "";
  const preferred = PREFERRED_MOVES.find((name) => moves.includes(name));
  if (preferred) return preferred;
  return [...moves].sort((a, b) => {
    const powerDiff = Number(catalog.moves[b]?.power ?? 0) - Number(catalog.moves[a]?.power ?? 0);
    return powerDiff !== 0 ? powerDiff : a.localeCompare(b);
  })[0];
}

export function defaultMatchup(catalog: PokedexCatalog): {
  attacker: string;
  defender: string;
  moveName: string;
} {
  const names = catalog.names ?? [];
  const pick = (preferred: string[], excluded?: string): string => {
    const found = preferred.find((name) => name !== excluded && catalog.pokemon[name]);
    if (found) return found;
    return names.find((name) => name !== excluded) ?? names[0] ?? "";
  };
  const attacker = pick(PREFERRED_ATTACKERS);
  const defender = pick(PREFERRED_DEFENDERS, attacker);
  return { attacker, defender, moveName: defaultMoveFor(catalog, attacker) };
}

function buildField(options: MatchupOptions): FieldState {
  const field = emptyField();
  if (options.weather !== "none") field.weather = { name: options.weather, turns: 5 };
  if (options.terrain !== "none") field.terrain = { name: options.terrain, turns: 5 };
  for (const screen of options.screens) field.screens[screen] = 5;
  return field;
}

function effectiveMoveType(move: EngineMove, weather: WeatherSetting): string {
  if (move.name === "weather-ball" && weather !== "none") {
    return WEATHER_BALL_TYPES[weather] ?? move.moveType;
  }
  return move.moveType;
}

/**
 * Run the real browser battle engine across the 16 standard damage rolls
 * (85%..100%, inclusive). The roll is pinned via the engine's RNG seam rather
 * than duplicating the formula in this page.
 */
export function calculateMatchup(
  catalog: PokedexCatalog,
  attackerState: SideState,
  defenderState: SideState,
  moveName: string,
  options: MatchupOptions
): MatchupResult | null {
  const attackerProfile = catalog.pokemon[attackerState.species];
  const defenderProfile = catalog.pokemon[defenderState.species];
  const moveProfile = catalog.moves[moveName];
  if (!attackerProfile || !defenderProfile || !moveProfile) return null;

  const field = buildField(options);
  const status = options.attackerStatus === "burn" ? "burn" : null;
  const defenderMaxHp = Math.max(1, Math.round(defenderState.stats.hp));

  const attacker: EnginePokemon = {
    name: attackerState.species,
    level: clampLevel(attackerState.level),
    types: attackerProfile.types,
    ability: attackerState.ability,
    stats: { ...attackerState.stats },
    maxHp: Math.max(1, Math.round(attackerState.stats.hp)),
    statStages: { ...attackerState.stages },
    status,
    volatileStatuses: {},
  };
  const defender: EnginePokemon = {
    name: defenderState.species,
    level: clampLevel(defenderState.level),
    types: defenderProfile.types,
    ability: defenderState.ability,
    stats: { ...defenderState.stats },
    maxHp: defenderMaxHp,
    statStages: { ...defenderState.stages },
    status: null,
    volatileStatuses: {},
  };
  const move: EngineMove = {
    name: moveName,
    power: Number(moveProfile.power ?? 0),
    moveType: moveProfile.move_type,
    damageClass: moveProfile.damage_class as EngineMove["damageClass"],
  };
  const attackerCurrentHp = options.attackerLowHp
    ? Math.max(1, Math.floor(attacker.maxHp / 3))
    : attacker.maxHp;

  const rolls: DamageRoll[] = [];
  for (let roll = 85; roll <= 100; roll += 1) {
    const uniform = roll / 100;
    const rng = {
      next: () => uniform,
      uniform: () => uniform,
      nextInt: (min: number) => min,
    };
    const damage = calculateDamage({
      attacker,
      defender,
      move,
      attackerCurrentHp,
      defenderCurrentHp: defenderMaxHp,
      critical: options.critical,
      field,
      rng,
    });
    rolls.push({ roll, damage: Math.max(0, Math.round(damage)) });
  }

  const damages = rolls.map((entry) => entry.damage);
  const damageMin = Math.min(...damages);
  const damageMax = Math.max(...damages);
  const effectiveType = effectiveMoveType(move, options.weather);
  const typeMultiplier =
    moveName === "thousand-arrows"
      ? 1
      : typeEffectiveness(effectiveType, defenderProfile.types, defender.ability);
  const stab = attackerProfile.types.includes(effectiveType) ? 1.5 : 1;
  const outcome: MatchupResult["outcome"] =
    typeMultiplier === 0 ? "immune" : damageMax === 0 ? "none" : "damage";

  return {
    attacker: attackerState,
    defender: defenderState,
    moveName,
    movePower: Number(moveProfile.power ?? 0),
    damageClass: moveProfile.damage_class,
    effectiveMoveType: effectiveType,
    typeMultiplier,
    stab,
    damageMin,
    damageMax,
    minPercent: (damageMin / defenderMaxHp) * 100,
    maxPercent: (damageMax / defenderMaxHp) * 100,
    defenderMaxHp,
    koRolls: rolls.filter((entry) => entry.damage >= defenderMaxHp).length,
    totalRolls: rolls.length,
    rolls,
    outcome,
  };
}

export function multiplierLabel(multiplier: number): string {
  if (multiplier === 0) return "0×";
  if (multiplier === 0.25) return "0.25×";
  if (multiplier === 0.5) return "0.5×";
  return `${Number.isInteger(multiplier) ? multiplier : multiplier.toFixed(2)}×`;
}
