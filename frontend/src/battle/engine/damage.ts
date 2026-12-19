// Damage calculation (browser battle engine).
//
// Behavioral port of `src/damage.py` `calculate_damage`, following the official
// Gen 5+ formula with per-step integer flooring:
//   base = floor( floor( floor(2*L/5)+2 ) * power * A / D / 50 ) + 2
//   damage = max(1, floor(base * STAB * type * crit * rand * ability * screen))
//
// Pin random values via `rng` to verify parity against Python `tests/test_correctness.py`.

import { stageMultiplier, typeEffectiveness } from "./typeChart";
import type { Rng } from "./rng";
import type { FieldState } from "./moveEffects";

export interface EngineStats {
  hp: number;
  attack: number;
  defense: number;
  sp_attack: number;
  sp_defense: number;
  speed: number;
}

export interface EnginePokemon {
  name: string;
  level: number;
  types: string[];
  ability: string;
  stats: EngineStats;
  maxHp: number;
  statStages: Record<string, number>;
  status: string | null;
  volatileStatuses: Record<string, number>;
}

export interface EngineMove {
  name: string;
  power: number | null;
  moveType: string;
  damageClass: "physical" | "special" | "status";
  accuracy?: number;
  pp?: number;
  currentPp?: number;
  priority?: number;
  effectChance?: number | null;
  ailment?: string | null;
  ailmentChance?: number | null;
  ailmentTarget?: string | null;
  statChanges?: Record<string, number>;
  statChangeTarget?: string | null;
  minHits?: number;
  maxHits?: number;
}

const FIXED_DAMAGE_MOVES: Record<string, number> = {
  "dragon-rage": 40,
  "sonic-boom": 20,
};
const LEVEL_DAMAGE_MOVES = new Set(["seismic-toss", "night-shade"]);
const HALF_CURRENT_HP_MOVES = new Set(["super-fang", "natures-madness", "shadow-half"]);
const OHKO_MOVES = new Set(["fissure", "guillotine", "horn-drill", "sheer-cold"]);

function isGroundedLocal(p: EnginePokemon): boolean {
  if ((p.volatileStatuses["magnet-rise"] ?? 0) > 0) return false;
  if ((p.volatileStatuses["smacked-down"] ?? 0) > 0) return true;
  if (p.types.includes("flying")) return false;
  if (p.ability.toLowerCase() === "levitate") return false;
  return true;
}

/** The low-HP starter-ability boost (Blaze/Torrent/Overgrow/Swarm = 1.5x). */
function abilityAttackBoost(
  attacker: EnginePokemon,
  moveType: string,
  currentHp: number
): number {
  if (currentHp > attacker.maxHp / 3) return 1.0;
  const ability = attacker.ability.toLowerCase();
  if (ability === "blaze" && moveType === "fire") return 1.5;
  if (ability === "torrent" && moveType === "water") return 1.5;
  if (ability === "overgrow" && moveType === "grass") return 1.5;
  if (ability === "swarm" && moveType === "bug") return 1.5;
  return 1.0;
}

export interface DamageInput {
  attacker: EnginePokemon;
  defender: EnginePokemon;
  move: EngineMove;
  attackerCurrentHp: number;
  defenderCurrentHp?: number;
  /** Overrides for random decisions; defaults to the injected RNG. */
  rng?: Rng;
  /** Force a critical hit (mirrors the Python 'laser-focus' guarantee). */
  critical?: boolean;
  /** Active field effects (weather, terrain, screens, Wonder Room, Lucky Chant). */
  field?: FieldState;
  /** External power multiplier (e.g. Pursuit on switch, combo moves). */
  powerMultiplier?: number;
}

export function calculateDamage(input: DamageInput): number {
  const { attacker, defender, move, attackerCurrentHp, field } = input;
  const rng = input.rng;
  if (move.damageClass === "status") return 0;

  const weatherName = field?.weather?.name ?? null;
  const terrainName = field?.terrain?.name ?? null;

  let effectiveMoveType = move.moveType;
  if (move.name === "weather-ball" && weatherName) {
    const map: Record<string, string> = {
      rain: "water",
      sun: "fire",
      hail: "ice",
      snow: "ice",
      sandstorm: "rock",
    };
    if (map[weatherName]) effectiveMoveType = map[weatherName];
  }

  const typeMult =
    move.name === "thousand-arrows"
      ? 1.0
      : typeEffectiveness(effectiveMoveType, defender.types, defender.ability);
  if (typeMult === 0) return 0;

  const currentDefHp =
    input.defenderCurrentHp === undefined
      ? defender.maxHp
      : Math.max(0, input.defenderCurrentHp);

  if (FIXED_DAMAGE_MOVES[move.name] !== undefined) {
    return FIXED_DAMAGE_MOVES[move.name];
  }
  if (LEVEL_DAMAGE_MOVES.has(move.name)) return attacker.level;
  if (HALF_CURRENT_HP_MOVES.has(move.name)) {
    return currentDefHp > 0 ? Math.max(1, Math.floor(currentDefHp / 2)) : 0;
  }
  if (move.name === "endeavor") return Math.max(0, currentDefHp - Math.max(0, attackerCurrentHp));
  if (move.name === "final-gambit") return Math.max(0, attackerCurrentHp);
  if (OHKO_MOVES.has(move.name)) {
    return attacker.level >= defender.level ? currentDefHp : 0;
  }

  let power = move.power ?? 0;
  if (power <= 0) return 0;

  power *= Math.max(1, input.powerMultiplier ?? 1);
  if (move.name === "facade" && attacker.status !== null) power *= 2;
  else if (move.name === "hex" && defender.status !== null) power *= 2;
  else if (move.name === "venoshock" && defender.status === "poison") power *= 2;
  else if (move.name === "brine" && currentDefHp <= Math.floor(defender.maxHp / 2)) power *= 2;
  else if (move.name === "rising-voltage" && terrainName === "electric" && isGroundedLocal(defender)) power *= 2;
  else if (move.name === "weather-ball" && weatherName && ["rain", "sun", "hail", "snow", "sandstorm"].includes(weatherName)) power *= 2;
  else if ((move.name === "solar-beam" || move.name === "solar-blade") && weatherName && ["rain", "sandstorm", "hail", "snow"].includes(weatherName)) {
    power = Math.max(1, Math.floor(power * 0.5));
  } else if (move.name === "stored-power" || move.name === "power-trip") {
    const raised = Object.values(attacker.statStages).reduce((sum, s) => sum + Math.max(0, s), 0);
    power = 20 + 20 * raised;
  }

  if (weatherName === "rain") {
    if (effectiveMoveType === "water") power *= 1.5;
    else if (effectiveMoveType === "fire") power *= 0.5;
  } else if (weatherName === "sun") {
    if (effectiveMoveType === "fire") power *= 1.5;
    else if (effectiveMoveType === "water") power *= 0.5;
  }

  if (isGroundedLocal(attacker)) {
    if (terrainName === "electric" && effectiveMoveType === "electric") power *= 1.3;
    else if (terrainName === "grassy" && effectiveMoveType === "grass") power *= 1.3;
    else if (terrainName === "psychic" && effectiveMoveType === "psychic") power *= 1.3;
  }
  if (terrainName === "misty" && effectiveMoveType === "dragon" && isGroundedLocal(defender)) {
    power *= 0.5;
  }
  if ((attacker.volatileStatuses["charged"] ?? 0) > 0 && effectiveMoveType === "electric") {
    power *= 2;
  }

  const critStage = Math.min(3, Math.max(0, attacker.volatileStatuses["critical-stage"] ?? 0));
  const critRates = [1 / 24, 1 / 8, 1 / 2, 1.0];
  let critical = input.critical ?? false;
  if (!critical && (field?.luckyChant ?? 0) <= 0) {
    if ((attacker.volatileStatuses["laser-focus"] ?? 0) > 0) {
      critical = true;
    } else if (rng) {
      critical = rng.next() < critRates[critStage];
    }
  }

  // Attack / defense stats (handles Body Press, Foul Play, Psyshock, Wonder Room).
  let atkStat: number;
  let defStat: number;
  let attackStage: number;
  let defenseStage: number;
  if (move.damageClass === "physical") {
    if (move.name === "body-press") {
      attackStage = attacker.statStages["defense"] ?? 0;
      atkStat = attacker.stats.defense * stageMultiplier(attackStage);
    } else if (move.name === "foul-play") {
      attackStage = defender.statStages["attack"] ?? 0;
      atkStat = defender.stats.attack * stageMultiplier(attackStage);
    } else {
      attackStage = attacker.statStages["attack"] ?? 0;
      atkStat = attacker.stats.attack * stageMultiplier(attackStage);
    }
    const defKey = (field?.wonderRoom ?? 0) > 0 ? "sp_defense" : "defense";
    defenseStage = defender.statStages[defKey] ?? 0;
    defStat = defender.stats[defKey] * stageMultiplier(defenseStage);
    if (attacker.status === "burn" && move.name !== "facade") atkStat *= 0.5;
  } else {
    attackStage = attacker.statStages["sp_attack"] ?? 0;
    atkStat = attacker.stats.sp_attack * stageMultiplier(attackStage);
    let defKey: "defense" | "sp_defense" =
      move.name === "psyshock" || move.name === "psystrike" || move.name === "secret-sword"
        ? "defense"
        : "sp_defense";
    if ((field?.wonderRoom ?? 0) > 0) {
      defKey = defKey === "defense" ? "sp_defense" : "defense";
    }
    defenseStage = defender.statStages[defKey] ?? 0;
    defStat = defender.stats[defKey] * stageMultiplier(defenseStage);
  }

  if (critical) {
    if (attackStage < 0) {
      atkStat =
        move.damageClass === "physical"
          ? move.name === "body-press"
            ? attacker.stats.defense
            : move.name === "foul-play"
              ? defender.stats.attack
              : attacker.stats.attack
          : attacker.stats.sp_attack;
    }
    if (defenseStage > 0) {
      const defKey =
        move.damageClass === "physical"
          ? (field?.wonderRoom ?? 0) > 0
            ? "sp_defense"
            : "defense"
          : move.name === "psyshock" || move.name === "psystrike" || move.name === "secret-sword"
            ? (field?.wonderRoom ?? 0) > 0
              ? "sp_defense"
              : "defense"
            : (field?.wonderRoom ?? 0) > 0
              ? "defense"
              : "sp_defense";
      defStat = defender.stats[defKey];
    }
  }

  // Official Gen 5+ formula with floor at each intermediate step.
  const levelTerm = Math.floor((2 * attacker.level) / 5) + 2;
  let base = Math.floor((levelTerm * power * Math.max(1, atkStat)) / Math.max(1, defStat));
  base = Math.floor(base / 50);
  base = base + 2;

  const stab = attacker.types.includes(effectiveMoveType) ? 1.5 : 1.0;
  const critMult = critical ? 1.5 : 1.0;
  const rand = rng ? rng.uniform(0.85, 1.0) : 1.0;
  const abilityMult = abilityAttackBoost(attacker, effectiveMoveType, attackerCurrentHp);
  const screens = field?.screens ?? {};
  const screenActive =
    (screens["aurora-veil"] ?? 0) > 0 ||
    (move.damageClass === "physical" && (screens["reflect"] ?? 0) > 0) ||
    (move.damageClass === "special" && (screens["light-screen"] ?? 0) > 0);
  const screenMult = screenActive && !critical ? 0.5 : 1.0;

  const modifier = stab * typeMult * critMult * rand * abilityMult * screenMult;
  return Math.max(1, Math.floor(base * modifier));
}
