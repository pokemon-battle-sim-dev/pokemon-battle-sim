// Damage calculation (browser battle engine) — slice 1.
//
// Behavioral port of the standard damage path in `src/damage.py`
// `calculate_damage`. This slice covers the official Gen 5+ formula for ordinary
// damaging moves (STAB, type effectiveness, critical hit, the 0.85–1.0 random
// factor, and the low-HP starter-ability boost). The many special-case moves
// (fixed damage, variable power, weather/terrain conditionals) are deferred to
// later slices. Pin random values via `rng` to compare against the Python
// engine's `unittest.mock.patch` tests.
//
// Formula (Bulbapedia, Gen 5+):
//   base = floor( floor( floor(2*L/5)+2 ) * power * A / D / 50 ) + 2
//   damage = max(1, floor(base * STAB * type * crit * rand * ability))

import { stageMultiplier, typeEffectiveness } from "./typeChart";
import type { Rng } from "./rng";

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
}

/** The low-HP starter-ability boost (Blaze/Torrent/Overgrow/Swarm = 1.5x). */
function abilityAttackBoost(
  attacker: EnginePokemon,
  move: EngineMove,
  currentHp: number
): number {
  if (currentHp > attacker.maxHp / 3) return 1.0;
  const ability = attacker.ability.toLowerCase();
  if (ability === "blaze" && move.moveType === "fire") return 1.5;
  if (ability === "torrent" && move.moveType === "water") return 1.5;
  if (ability === "overgrow" && move.moveType === "grass") return 1.5;
  if (ability === "swarm" && move.moveType === "bug") return 1.5;
  return 1.0;
}

export interface DamageInput {
  attacker: EnginePokemon;
  defender: EnginePokemon;
  move: EngineMove;
  attackerCurrentHp: number;
  /** Overrides for random decisions; defaults to the injected RNG. */
  rng?: Rng;
  /** Force a critical hit (mirrors the Python 'laser-focus' guarantee). */
  critical?: boolean;
}

export function calculateDamage(input: DamageInput): number {
  const { attacker, defender, move, attackerCurrentHp } = input;
  const rng = input.rng;
  if (move.damageClass === "status") return 0;

  const typeMult = typeEffectiveness(move.moveType, defender.types, defender.ability);
  if (typeMult === 0) return 0;
  const power = move.power ?? 0;
  if (power <= 0) return 0;

  // Attack/defense stats by damage class (standard path; Body Press / Foul Play
  // defer to a later slice).
  let atkStat: number;
  let defStat: number;
  let attackStage: number;
  let defenseStage: number;
  if (move.damageClass === "physical") {
    attackStage = attacker.statStages["attack"] ?? 0;
    atkStat = attacker.stats.attack * stageMultiplier(attackStage);
    const defStage = defender.statStages["defense"] ?? 0;
    defStat = defender.stats.defense * stageMultiplier(defStage);
    defenseStage = defStage;
    if (attacker.status === "burn") atkStat *= 0.5;
  } else {
    attackStage = attacker.statStages["sp_attack"] ?? 0;
    atkStat = attacker.stats.sp_attack * stageMultiplier(attackStage);
    const defStage = defender.statStages["sp_defense"] ?? 0;
    defStat = defender.stats.sp_defense * stageMultiplier(defStage);
    defenseStage = defStage;
  }

  // Critical hit (default 1/24). When forced or rolled, ignore the attacker's
  // negative stage and the defender's positive stage.
  let critical = input.critical ?? false;
  if (!critical && rng) {
    critical = rng.next() < 1 / 24;
  }
  if (critical) {
    if (attackStage < 0) {
      atkStat =
        move.damageClass === "physical"
          ? attacker.stats.attack
          : attacker.stats.sp_attack;
    }
    if (defenseStage > 0) {
      defStat =
        move.damageClass === "physical"
          ? defender.stats.defense
          : defender.stats.sp_defense;
    }
  }

  // Official formula with floor at each intermediate step.
  const levelTerm = Math.floor((2 * attacker.level) / 5) + 2;
  let base = Math.floor((levelTerm * power * Math.max(1, atkStat)) / Math.max(1, defStat));
  base = Math.floor(base / 50);
  base = base + 2;

  const stab = attacker.types.includes(move.moveType) ? 1.5 : 1.0;
  const critMult = critical ? 1.5 : 1.0;
  const rand = rng ? rng.uniform(0.85, 1.0) : 1.0;
  const abilityMult = abilityAttackBoost(attacker, move, attackerCurrentHp);

  const modifier = stab * typeMult * critMult * rand * abilityMult;
  return Math.max(1, Math.floor(base * modifier));
}
