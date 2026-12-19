// Declarative move metadata and rule helpers for the browser battle engine.
//
// Inspired by `@pkmn/sim`'s flag/table-driven design and pinned to the Python
// engine (`src/battle_constants.py`, `src/effects.py`, `src/damage.py`).

import type { EngineMove, EnginePokemon } from "./damage";
import type { Rng } from "./rng";

export interface FieldState {
  weather: { name: string; turns: number } | null;
  terrain: { name: string; turns: number } | null;
  screens: Record<string, number>;
  tailwind: number;
  trickRoom: number;
  wonderRoom: number;
  luckyChant: number;
}

export function emptyField(): FieldState {
  return {
    weather: null,
    terrain: null,
    screens: {},
    tailwind: 0,
    trickRoom: 0,
    wonderRoom: 0,
    luckyChant: 0,
  };
}

export const SOUND_MOVES = new Set([
  "boomburst", "bug-buzz", "chatter", "clanging-scales", "clangorous-soul",
  "confide", "disarming-voice", "echoed-voice", "growl", "heal-bell", "howl",
  "hyper-voice", "metal-sound", "noble-roar", "overdrive", "parting-shot",
  "perish-song", "relic-song", "roar", "round", "screech", "sing", "snarl",
  "snore", "sparkling-aria", "supersonic", "uproar",
]);

export const PROTECT_MOVES = new Set([
  "baneful-bunker", "burning-bulwark", "detect", "kings-shield",
  "max-guard", "obstruct", "protect", "silk-trap", "spiky-shield",
]);

export const DRAIN_HALF_MOVES = new Set([
  "absorb", "bouncy-bubble", "drain-punch", "dream-eater", "giga-drain",
  "horn-leech", "leech-life", "mega-drain", "parabolic-charge",
]);

export const DRAIN_THREE_QUARTER_MOVES = new Set([
  "draining-kiss", "oblivion-wing",
]);

export const USER_HALF_HEAL_MOVES = new Set([
  "heal-order", "milk-drink", "moonlight", "morning-sun", "recover",
  "roost", "shore-up", "slack-off", "soft-boiled", "synthesis",
]);

export const WEATHER_MOVES: Record<string, string> = {
  "rain-dance": "rain",
  "sunny-day": "sun",
  sandstorm: "sandstorm",
  hail: "hail",
  snowscape: "snow",
};

export const TERRAIN_MOVES: Record<string, string> = {
  "electric-terrain": "electric",
  "grassy-terrain": "grassy",
  "misty-terrain": "misty",
  "psychic-terrain": "psychic",
};

export const HAZARD_MAX_LAYERS: Record<string, number> = {
  spikes: 3,
  "toxic-spikes": 2,
  "stealth-rock": 1,
  "sticky-web": 1,
};

export const RECOIL_FRACTIONS: Record<string, number> = {
  "brave-bird": 1 / 3,
  "double-edge": 1 / 3,
  "flare-blitz": 1 / 3,
  "head-smash": 1 / 2,
  "take-down": 1 / 4,
  "volt-tackle": 1 / 3,
  "wave-crash": 1 / 3,
  "wild-charge": 1 / 4,
  "wood-hammer": 1 / 3,
  struggle: 1 / 4,
};

export const AILMENT_TYPE_IMMUNITIES: Record<string, string[]> = {
  burn: ["fire"],
  poison: ["poison", "steel"],
  paralysis: ["electric"],
  freeze: ["ice"],
};

export function isGrounded(pokemon: EnginePokemon): boolean {
  if (pokemon.volatileStatuses["magnet-rise"] > 0) return false;
  if (pokemon.volatileStatuses["smacked-down"] > 0) return true;
  if (pokemon.types.includes("flying")) return false;
  if (pokemon.ability.toLowerCase() === "levitate") return false;
  return true;
}

export function effectiveMovePriority(
  move: EngineMove,
  attacker: EnginePokemon,
  field: FieldState
): number {
  let priority = move.priority ?? 0;
  if (
    move.name === "grassy-glide" &&
    field.terrain?.name === "grassy" &&
    isGrounded(attacker)
  ) {
    priority += 1;
  }
  return priority;
}

export function accuracyCheck(
  move: EngineMove,
  attacker: EnginePokemon,
  defender: EnginePokemon,
  field: FieldState,
  rng: Rng
): boolean {
  const weather = field.weather?.name;
  if (
    ((move.name === "thunder" || move.name === "hurricane") && weather === "rain") ||
    (move.name === "blizzard" && (weather === "hail" || weather === "snow")) ||
    (defender.volatileStatuses["lock-on"] ?? 0) > 0
  ) {
    return true;
  }
  const baseAcc = move.accuracy ?? 100;
  if (baseAcc <= 0) return true;
  const accStage = attacker.statStages["accuracy"] ?? 0;
  const evaStage = defender.statStages["evasion"] ?? 0;
  const stage = Math.max(-6, Math.min(6, accStage - evaStage));
  const mod = stage >= 0 ? (3 + stage) / 3 : 3 / (3 - stage);
  const acc = Math.max(0, Math.min(100, Math.floor(baseAcc * mod)));
  return rng.nextInt(1, 100) <= acc;
}

export function rollHitCount(move: EngineMove, rng: Rng): number {
  const minHits = Math.max(1, move.minHits ?? 1);
  const maxHits = Math.max(minHits, move.maxHits ?? minHits);
  if (minHits === maxHits) return minHits;
  if (minHits === 2 && maxHits === 5) {
    // 2/3/4/5 weights: 3/3/1/1 (modern standard distribution).
    const roll = rng.nextInt(1, 8);
    if (roll <= 3) return 2;
    if (roll <= 6) return 3;
    if (roll === 7) return 4;
    return 5;
  }
  return rng.nextInt(minHits, maxHits);
}

export function isAilmentImmune(ailment: string, target: EnginePokemon, field: FieldState): boolean {
  if (ailment === "sleep" && (field.terrain?.name === "electric" || field.terrain?.name === "misty") && isGrounded(target)) {
    return true;
  }
  const immuneTypes = AILMENT_TYPE_IMMUNITIES[ailment];
  if (!immuneTypes) return false;
  return target.types.some((t) => immuneTypes.includes(t.toLowerCase()));
}

export function canActCheck(
  pokemon: EnginePokemon,
  rng: Rng
): { canAct: boolean; message: string; selfDamage?: number } {
  if ((pokemon.volatileStatuses["flinch"] ?? 0) > 0) {
    delete pokemon.volatileStatuses["flinch"];
    return { canAct: false, message: `${pokemon.name} flinched and couldn't move!` };
  }
  if ((pokemon.volatileStatuses["confusion"] ?? 0) > 0) {
    pokemon.volatileStatuses["confusion"] -= 1;
    if (pokemon.volatileStatuses["confusion"] <= 0) {
      delete pokemon.volatileStatuses["confusion"];
    } else if (rng.next() < 1 / 3) {
      const selfDmg = Math.max(1, Math.floor(pokemon.maxHp / 8));
      return { canAct: false, message: `${pokemon.name} hurt itself in its confusion!`, selfDamage: selfDmg };
    }
  }
  if (pokemon.status === "paralysis" && rng.next() < 0.25) {
    return { canAct: false, message: `${pokemon.name} is paralyzed! It can't move!` };
  }
  if (pokemon.status === "sleep") {
    if ((pokemon.volatileStatuses["sleep-turns"] ?? 1) <= 1 && rng.next() < 0.5) {
      pokemon.status = null;
      delete pokemon.volatileStatuses["sleep-turns"];
      return { canAct: true, message: `${pokemon.name} woke up!` };
    }
    pokemon.volatileStatuses["sleep-turns"] = Math.max(0, (pokemon.volatileStatuses["sleep-turns"] ?? 2) - 1);
    return { canAct: false, message: `${pokemon.name} is fast asleep.` };
  }
  if (pokemon.status === "freeze") {
    if (rng.next() < 0.2) {
      pokemon.status = null;
      return { canAct: true, message: `${pokemon.name} thawed out!` };
    }
    return { canAct: false, message: `${pokemon.name} is frozen solid!` };
  }
  return { canAct: true, message: "" };
}

export function createStruggleMove(): EngineMove {
  return {
    name: "struggle",
    power: 50,
    accuracy: 100,
    pp: 999,
    currentPp: 999,
    moveType: "normal",
    damageClass: "physical",
    priority: 0,
  };
}
