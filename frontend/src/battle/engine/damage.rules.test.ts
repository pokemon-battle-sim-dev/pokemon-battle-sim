// Pure-rule tests for calculateDamage: the Gen 5+ formula, special move
// power rules, stat-stage overrides, critical hits, weather/terrain and screens.
// RNG is pinned (uniform = 1.0, random = 0.5) unless a test overrides it.

import { describe, it, expect } from "vitest";
import { calculateDamage, type EngineMove, type EnginePokemon, type EngineStats } from "./damage";
import { fixedRng, type Rng } from "./rng";
import { emptyField, type FieldState } from "./moveEffects";

const BASE_STATS: EngineStats = {
  hp: 200,
  attack: 100,
  defense: 100,
  sp_attack: 100,
  sp_defense: 100,
  speed: 100,
};

function mon(overrides: Partial<EnginePokemon> = {}): EnginePokemon {
  return {
    name: "testmon",
    level: 50,
    types: ["fighting"],
    ability: "none",
    stats: { ...BASE_STATS },
    maxHp: 200,
    statStages: {},
    status: null,
    volatileStatuses: {},
    ...overrides,
  };
}

function move(overrides: Partial<EngineMove> = {}): EngineMove {
  return { name: "test-move", power: 80, moveType: "normal", damageClass: "physical", ...overrides };
}

function field(overrides: Partial<FieldState> = {}): FieldState {
  return { ...emptyField(), ...overrides };
}

interface CalcOptions {
  a?: Partial<EnginePokemon>;
  d?: Partial<EnginePokemon>;
  m?: Partial<EngineMove>;
  aHp?: number;
  dHp?: number;
  rng?: Rng;
  critical?: boolean;
  field?: FieldState;
  powerMultiplier?: number;
}

const PINNED: Rng = fixedRng({ random: 0.5, uniform: 1.0 });

function calc(options: CalcOptions = {}): number {
  return calculateDamage({
    attacker: mon({ name: "attacker", ...options.a }),
    defender: mon({ name: "defender", types: ["normal"], ...options.d }),
    move: move(options.m),
    attackerCurrentHp: options.aHp ?? 200,
    defenderCurrentHp: options.dHp,
    rng: options.rng ?? PINNED,
    critical: options.critical,
    field: options.field,
    powerMultiplier: options.powerMultiplier,
  });
}

describe("calculateDamage baseline", () => {
  it("computes the pinned reference value (level 50, power 80, 100/100, neutral)", () => {
    expect(calc()).toBe(37);
  });

  it("applies STAB once for a matching type and never stacks on dual types", () => {
    expect(calc({ m: { moveType: "fire" }, a: { types: ["fire"] } })).toBe(55);
    expect(calc({ m: { moveType: "fire" }, a: { types: ["fire", "flying"] } })).toBe(55);
    expect(calc({ m: { moveType: "water" }, a: { types: ["fire", "flying"] } })).toBe(37);
  });

  it("applies type effectiveness multipliers", () => {
    // Water vs Fire is 2x: floor(37 * 2) = 74.
    expect(calc({ m: { moveType: "water" }, d: { types: ["fire"] } })).toBe(74);
    // Water vs Water/Grass is 0.25x: floor(37 * 0.25) = 9.
    expect(calc({ m: { moveType: "water" }, d: { types: ["water", "grass"] } })).toBe(9);
    // Electric vs Ground (immune) short-circuits to 0.
    expect(calc({ m: { moveType: "electric" }, d: { types: ["ground"] } })).toBe(0);
  });

  it("applies the random factor and floors the result", () => {
    expect(calc({ rng: fixedRng({ random: 0.5, uniform: 0.85 }) })).toBe(31);
    expect(calc({ rng: fixedRng({ random: 0.5, uniform: 0.999 }) })).toBe(36);
  });

  it("defaults random to 1.0 and criticalless when no RNG is injected", () => {
    const damage = calculateDamage({
      attacker: mon({ name: "attacker" }),
      defender: mon({ name: "defender", types: ["normal"] }),
      move: move(),
      attackerCurrentHp: 200,
    });
    expect(damage).toBe(37);
  });

  it("never drops below 1 damage when the formula floors to zero", () => {
    expect(calc({ a: { level: 1, stats: { ...BASE_STATS, attack: 1 } }, m: { power: 1 }, d: { types: ["rock", "steel"], stats: { ...BASE_STATS, defense: 9999 } } })).toBe(1);
  });

  it("returns 0 for status moves, missing power and zero/negative power", () => {
    expect(calc({ m: { name: "dragon-rage", damageClass: "status" } })).toBe(0);
    expect(calc({ m: { power: 0 } })).toBe(0);
    expect(calc({ m: { power: null } })).toBe(0);
  });

  it("applies powerMultiplier with a floor of 1", () => {
    expect(calc({ powerMultiplier: 2 })).toBe(calc({ m: { power: 160 } }));
    expect(calc({ powerMultiplier: 1.5 })).toBe(calc({ m: { power: 120 } }));
    expect(calc({ powerMultiplier: 0.5 })).toBe(37);
    expect(calc({ powerMultiplier: 0 })).toBe(37);
    expect(calc({ powerMultiplier: -3 })).toBe(37);
  });
});

describe("fixed and special damage moves", () => {
  it("deals fixed damage regardless of stats and RNG", () => {
    const low = { stats: { ...BASE_STATS, attack: 1 }, level: 5 };
    expect(calc({ m: { name: "dragon-rage", moveType: "dragon" }, a: low, rng: undefined })).toBe(40);
    expect(calc({ m: { name: "sonic-boom", moveType: "normal" }, a: low, rng: undefined })).toBe(20);
  });

  it("deals level-based damage for Seismic Toss and Night Shade", () => {
    expect(calc({ m: { name: "seismic-toss", moveType: "fighting" }, a: { level: 77 } })).toBe(77);
    expect(calc({ m: { name: "night-shade", moveType: "ghost" }, a: { level: 1 }, d: { types: ["water"] } })).toBe(1);
  });

  it("halves the defender's current HP for Super Fang family moves", () => {
    expect(calc({ m: { name: "super-fang" }, dHp: 101 })).toBe(50);
    expect(calc({ m: { name: "super-fang" }, dHp: 1 })).toBe(1);
    expect(calc({ m: { name: "super-fang" }, dHp: 0 })).toBe(0);
    expect(calc({ m: { name: "super-fang" }, dHp: undefined })).toBe(100);
    expect(calc({ m: { name: "natures-madness", moveType: "fairy" }, dHp: 150 })).toBe(75);
    expect(calc({ m: { name: "shadow-half", moveType: "ghost" }, dHp: 99, d: { types: ["water"] } })).toBe(49);
  });

  it("computes Endeavor and Final Gambit from current HP", () => {
    expect(calc({ m: { name: "endeavor" }, dHp: 120, aHp: 40 })).toBe(80);
    expect(calc({ m: { name: "endeavor" }, dHp: 30, aHp: 100 })).toBe(0);
    expect(calc({ m: { name: "endeavor" }, dHp: 80, aHp: 80 })).toBe(0);
    expect(calc({ m: { name: "final-gambit", moveType: "fighting" }, aHp: 77 })).toBe(77);
    expect(calc({ m: { name: "final-gambit", moveType: "fighting" }, aHp: 0 })).toBe(0);
  });

  it("only lets one-hit KO moves hit a defender of equal or lower level", () => {
    for (const name of ["fissure", "guillotine", "horn-drill", "sheer-cold"]) {
      expect(calc({ m: { name, moveType: "normal" }, a: { level: 50 }, d: { level: 50 }, dHp: 173 })).toBe(173);
      expect(calc({ m: { name, moveType: "normal" }, a: { level: 60 }, d: { level: 50 }, dHp: 173 })).toBe(173);
      expect(calc({ m: { name, moveType: "normal" }, a: { level: 49 }, d: { level: 50 }, dHp: 173 })).toBe(0);
    }
    expect(calc({ m: { name: "fissure", moveType: "normal" }, a: { level: 0 }, d: { level: 0 }, dHp: 50 })).toBe(50);
  });

  it("returns 0 when the defender is immune before applying fixed damage", () => {
    expect(calc({ m: { name: "dragon-rage", moveType: "dragon" }, d: { types: ["fairy"] } })).toBe(0);
    expect(calc({ m: { name: "seismic-toss", moveType: "fighting" }, d: { types: ["ghost"] } })).toBe(0);
    expect(calc({ m: { name: "fissure", moveType: "ground" }, d: { types: ["flying"] } })).toBe(0);
    expect(calc({ m: { name: "dragon-rage", moveType: "dragon" }, d: { types: ["normal"], ability: "Levitate" } })).toBe(40);
  });
});

describe("conditional move power", () => {
  it("doubles Facade when the user is statused and ignores burn's attack drop", () => {
    expect(calc({ m: { name: "facade", power: 70 } })).toBe(calc({ m: { power: 70 } }));
    expect(calc({ m: { name: "facade", power: 70 }, a: { status: "burn" } })).toBe(calc({ m: { power: 140 }, a: { status: "poison" } }));
    expect(calc({ m: { name: "facade", power: 70 }, a: { status: "paralysis" } })).toBe(calc({ m: { power: 140 }, a: { status: "poison" } }));
    expect(calc({ m: { name: "facade", power: 70 }, a: { status: "burn" } })).toBeGreaterThan(calc({ m: { power: 70 } }));
  });

  it("doubles Hex against any status and Venoshock only against poison", () => {
    expect(calc({ m: { name: "hex", power: 65, moveType: "ghost" } })).toBe(calc({ m: { power: 65, moveType: "ghost" } }));
    expect(calc({ m: { name: "hex", power: 65, moveType: "ghost" }, d: { status: "burn" } })).toBe(calc({ m: { power: 130, moveType: "ghost" }, d: { status: "burn" } }));
    expect(calc({ m: { name: "hex", power: 65, moveType: "ghost" }, d: { status: "freeze" } })).toBe(calc({ m: { power: 130, moveType: "ghost" }, d: { status: "freeze" } }));
    expect(calc({ m: { name: "venoshock", power: 65, moveType: "poison" }, d: { status: "poison" } })).toBe(calc({ m: { power: 130, moveType: "poison" }, d: { status: "poison" } }));
    expect(calc({ m: { name: "venoshock", power: 65, moveType: "poison" }, d: { status: "burn" } })).toBe(calc({ m: { power: 65, moveType: "poison" }, d: { status: "burn" } }));
  });

  it("doubles Brine only at or below half defender HP", () => {
    expect(calc({ m: { name: "brine", power: 65, moveType: "water" }, dHp: 100 })).toBe(calc({ m: { power: 130, moveType: "water" }, dHp: 100 }));
    expect(calc({ m: { name: "brine", power: 65, moveType: "water" }, dHp: 101 })).toBe(calc({ m: { power: 65, moveType: "water" }, dHp: 101 }));
    expect(calc({ m: { name: "brine", power: 65, moveType: "water" }, dHp: 0 })).toBe(calc({ m: { power: 130, moveType: "water" }, dHp: 0 }));
  });

  it("doubles Rising Voltage only on Electric Terrain against a grounded defender", () => {
    const electric = field({ terrain: { name: "electric", turns: 5 } });
    expect(calc({ m: { name: "rising-voltage", power: 70, moveType: "electric" }, field: electric })).toBe(
      calc({ m: { power: 140, moveType: "electric" }, field: electric })
    );
    expect(calc({ m: { name: "rising-voltage", power: 70, moveType: "electric" }, d: { types: ["normal", "flying"] }, field: electric })).toBe(
      calc({ m: { power: 70, moveType: "electric" }, d: { types: ["normal", "flying"] }, field: electric })
    );
    expect(calc({ m: { name: "rising-voltage", power: 70, moveType: "electric" }, field: field({ terrain: { name: "psychic", turns: 5 } }) })).toBe(
      calc({ m: { power: 70, moveType: "electric" }, field: field({ terrain: { name: "psychic", turns: 5 } }) })
    );
  });

  it("doubles Stored Power and Power Trip by 20 per positive stage and ignores negatives", () => {
    const stages = { attack: 2, defense: 1, speed: -3, evasion: 2 };
    for (const name of ["stored-power", "power-trip"]) {
      expect(calc({ m: { name, power: 20, moveType: "psychic" }, a: { statStages: stages } })).toBe(
        calc({ m: { power: 120, moveType: "psychic" }, a: { statStages: stages } })
      );
    }
    expect(calc({ m: { name: "stored-power", power: 20, moveType: "psychic" }, a: { statStages: { attack: -6 } } })).toBe(
      calc({ m: { power: 20, moveType: "psychic" }, a: { statStages: { attack: -6 } } })
    );
  });

  it.each([
    ["rain", "water", "fire", 200],
    ["sun", "fire", "grass", 200],
    ["hail", "ice", "dragon", 200],
    ["snow", "ice", "dragon", 200],
    ["sandstorm", "rock", "fire", 200],
  ] as const)("Weather Ball doubles to 200 power %s in %s and changes type", (weather, effectiveType, defenderType, power) => {
    const weatherField = field({ weather: { name: weather, turns: 5 } });
    expect(calc({ m: { name: "weather-ball", power: 100, moveType: "normal" }, d: { types: [defenderType] }, field: weatherField })).toBe(
      calc({ m: { power, moveType: effectiveType }, d: { types: [defenderType] }, field: weatherField })
    );
  });

  it("Weather Ball stays a 100-power Normal move without weather", () => {
    expect(calc({ m: { name: "weather-ball", power: 100, moveType: "normal" } })).toBe(46);
  });

  it("Weather Ball receives STAB based on its effective type", () => {
    const rain = field({ weather: { name: "rain", turns: 5 } });
    expect(calc({ m: { name: "weather-ball", power: 100, moveType: "normal" }, a: { types: ["water"] }, field: rain })).toBe(
      calc({ m: { power: 200, moveType: "water" }, a: { types: ["water"] }, field: rain })
    );
    expect(calc({ m: { name: "weather-ball", power: 100, moveType: "normal" }, a: { types: ["water"] } })).toBe(
      calc({ m: { power: 100, moveType: "normal" }, a: { types: ["water"] } })
    );
    expect(calc({ m: { name: "weather-ball", power: 100, moveType: "normal" }, a: { types: ["water"] }, d: { types: ["grass"] }, field: field({ weather: { name: "sun", turns: 5 } }) })).toBe(
      calc({ m: { power: 200, moveType: "fire" }, a: { types: ["water"] }, d: { types: ["grass"] }, field: field({ weather: { name: "sun", turns: 5 } }) })
    );
  });

  it("halves Solar Beam and Solar Blade in rain, sandstorm, hail and snow", () => {
    for (const weather of ["rain", "sandstorm", "hail", "snow"]) {
      const f = field({ weather: { name: weather, turns: 5 } });
      for (const name of ["solar-beam", "solar-blade"]) {
        expect(calc({ m: { name, power: 120, moveType: "normal" }, field: f })).toBe(
          calc({ m: { power: 60, moveType: "normal" }, field: f })
        );
      }
    }
    for (const weather of ["sun", "none"]) {
      const f = weather === "none" ? field() : field({ weather: { name: "sun", turns: 5 } });
      expect(calc({ m: { name: "solar-beam", power: 120, moveType: "normal" }, field: f })).toBe(
        calc({ m: { power: 120, moveType: "normal" }, field: f })
      );
    }
  });
});

describe("weather, terrain and charged power modifiers", () => {
  it("boosts Water in rain and Fire in sun while halving their opposites", () => {
    const rain = field({ weather: { name: "rain", turns: 5 } });
    const sun = field({ weather: { name: "sun", turns: 5 } });
    expect(calc({ m: { moveType: "water" }, field: rain })).toBe(calc({ m: { power: 120, moveType: "water" } }));
    expect(calc({ m: { moveType: "fire" }, field: rain })).toBe(calc({ m: { power: 40, moveType: "fire" } }));
    expect(calc({ m: { moveType: "fire" }, field: sun })).toBe(calc({ m: { power: 120, moveType: "fire" } }));
    expect(calc({ m: { moveType: "water" }, field: sun })).toBe(calc({ m: { power: 40, moveType: "water" } }));
    expect(calc({ field: rain })).toBe(calc());
    expect(calc({ field: sun })).toBe(calc());
  });

  it("boosts Electric, Grassy and Psychic moves 1.3x on their terrain for grounded attackers", () => {
    const cases: Array<[string, string]> = [["electric", "electric"], ["grassy", "grass"], ["psychic", "psychic"]];
    for (const [terrain, moveType] of cases) {
      const f = field({ terrain: { name: terrain, turns: 5 } });
      const boosted = calc({ m: { moveType }, field: f });
      const neutral = calc({ m: { moveType } });
      expect(boosted).toBeGreaterThan(neutral);
      expect(calc({ m: { moveType }, a: { types: ["normal", "flying"] }, field: f })).toBe(
        calc({ m: { moveType }, a: { types: ["normal", "flying"] } })
      );
      expect(calc({ m: { moveType }, a: { ability: "levitate" }, field: f })).toBe(calc({ m: { moveType }, a: { ability: "levitate" } }));
      expect(calc({ m: { moveType }, a: { types: ["normal", "flying"], volatileStatuses: { "smacked-down": 1 } }, field: f })).toBeGreaterThan(
        calc({ m: { moveType }, a: { types: ["normal", "flying"], volatileStatuses: { "smacked-down": 1 } } })
      );
      const otherMove = moveType === "electric" ? "water" : "electric";
      expect(calc({ m: { moveType: otherMove }, field: f })).toBe(calc({ m: { moveType: otherMove } }));
    }
  });

  it("Misty Terrain halves Dragon moves against grounded defenders only", () => {
    const misty = field({ terrain: { name: "misty", turns: 5 } });
    expect(calc({ m: { moveType: "dragon" }, field: misty })).toBeLessThan(calc({ m: { moveType: "dragon" } }));
    expect(calc({ m: { moveType: "dragon" }, field: misty })).toBe(19);
    expect(calc({ m: { moveType: "dragon" }, d: { types: ["normal", "flying"] }, field: misty })).toBe(
      calc({ m: { moveType: "dragon" }, d: { types: ["normal", "flying"] } })
    );
    expect(calc({ m: { moveType: "dragon" }, d: { types: ["normal"], ability: "levitate" }, field: misty })).toBe(
      calc({ m: { moveType: "dragon" }, d: { types: ["normal"], ability: "levitate" } })
    );
    expect(calc({ m: { moveType: "water" }, field: misty })).toBe(calc({ m: { moveType: "water" } }));
  });

  it("Charge doubles Electric moves and leaves other types alone", () => {
    const charged = { volatileStatuses: { charged: 1 } };
    expect(calc({ m: { moveType: "electric" }, a: charged })).toBeGreaterThan(calc({ m: { moveType: "electric" } }));
    expect(calc({ m: { moveType: "electric" }, a: { volatileStatuses: { charge: 1 } } })).toBe(calc({ m: { moveType: "electric" } }));
    expect(calc({ m: { moveType: "water" }, a: charged })).toBe(calc({ m: { moveType: "water" } }));
  });
});

describe("critical hits, burn and stat-stage overrides", () => {
  it("applies a 1.5x critical multiplier", () => {
    expect(calc({ critical: true, rng: fixedRng({ random: 0.99, uniform: 1.0 }) })).toBe(55);
    expect(calc({ critical: false, rng: fixedRng({ random: 0.99, uniform: 1.0 }) })).toBe(37);
  });

  it("critical hits ignore the attacker's negative Attack stage and defender's positive Defense stage", () => {
    const weakAttacker = { statStages: { attack: -2 } };
    const toughDefender = { statStages: { defense: 2 } };
    expect(calc({ a: weakAttacker })).toBeLessThan(37);
    expect(calc({ d: toughDefender })).toBeLessThan(37);
    expect(calc({ a: weakAttacker, critical: true })).toBe(55);
    expect(calc({ d: toughDefender, critical: true })).toBe(55);
    expect(calc({ m: { damageClass: "special" }, d: { statStages: { sp_defense: 3 } } })).toBeLessThan(37);
    expect(calc({ m: { damageClass: "special" }, d: { statStages: { sp_defense: 3 } }, critical: true })).toBe(55);
  });

  it("critical hits ignore screens", () => {
    const reflect = field({ screens: { reflect: 5 } });
    const lightScreen = field({ screens: { "light-screen": 5 } });
    const veil = field({ screens: { "aurora-veil": 5 } });
    expect(calc({ field: reflect })).toBe(18);
    expect(calc({ field: reflect, critical: true })).toBe(55);
    expect(calc({ field: lightScreen, m: { damageClass: "special" } })).toBe(18);
    expect(calc({ field: lightScreen, m: { damageClass: "special" }, critical: true })).toBe(55);
    expect(calc({ field: veil })).toBe(18);
    expect(calc({ field: veil, critical: true })).toBe(55);
  });

  it("only the matching screen reduces the matching damage class", () => {
    const reflect = field({ screens: { reflect: 5 } });
    const lightScreen = field({ screens: { "light-screen": 5 } });
    const special = { damageClass: "special" as const };
    expect(calc({ m: special, field: reflect })).toBe(37);
    expect(calc({ field: lightScreen })).toBe(37);
  });

  it("laser-focus guarantees a critical hit unless Lucky Chant is active", () => {
    const noCrit = fixedRng({ random: 0.99, uniform: 1.0 });
    const alwaysCrit = fixedRng({ random: 0.0, uniform: 1.0 });
    expect(calc({ a: { volatileStatuses: { "laser-focus": 1 } }, rng: noCrit })).toBe(55);
    expect(calc({ a: { volatileStatuses: { "laser-focus": 1 } }, rng: noCrit, field: field({ luckyChant: 1 }) })).toBe(37);
    expect(calc({ rng: alwaysCrit })).toBe(55);
    expect(calc({ rng: alwaysCrit, field: field({ luckyChant: 1 }) })).toBe(37);
  });

  it.each([
    [0, 1 / 24, 0.04, 55, 0.05, 37],
    [1, 1 / 8, 0.12, 55, 0.13, 37],
    [2, 1 / 2, 0.49, 55, 0.5, 37],
    [3, 1.0, 0.999, 55, 1.0, 37],
  ] as const)("critical-stage %s uses rate %s", (stage, _rate, critRoll, critExpected, missRoll, missExpected) => {
    expect(calc({ a: { volatileStatuses: { "critical-stage": stage } }, rng: fixedRng({ random: critRoll, uniform: 1 }) })).toBe(critExpected);
    expect(calc({ a: { volatileStatuses: { "critical-stage": stage } }, rng: fixedRng({ random: missRoll, uniform: 1 }) })).toBe(missExpected);
  });

  it("clamps critical stages into 0..3", () => {
    expect(calc({ a: { volatileStatuses: { "critical-stage": 99 } }, rng: fixedRng({ random: 0.99, uniform: 1 }) })).toBe(55);
    expect(calc({ a: { volatileStatuses: { "critical-stage": -5 } }, rng: fixedRng({ random: 0.04, uniform: 1 }) })).toBe(55);
    expect(calc({ a: { volatileStatuses: { "critical-stage": -5 } }, rng: fixedRng({ random: 0.05, uniform: 1 }) })).toBe(37);
  });

  it("burn halves physical attack but not special attack", () => {
    expect(calc({ a: { status: "burn" } })).toBe(19);
    expect(calc({ a: { status: "burn" }, m: { damageClass: "special" } })).toBe(37);
    expect(calc({ a: { status: "poison" } })).toBe(37);
  });

  it("applies positive and negative Attack/Defense stages", () => {
    expect(calc({ a: { statStages: { attack: 1 } } })).toBeGreaterThan(37);
    expect(calc({ a: { statStages: { attack: -1 } } })).toBeLessThan(37);
    expect(calc({ d: { statStages: { defense: 1 } } })).toBeLessThan(37);
    expect(calc({ d: { statStages: { defense: -1 } } })).toBeGreaterThan(37);
    expect(calc({ m: { damageClass: "special" }, a: { statStages: { sp_attack: 2 } } })).toBeGreaterThan(37);
    expect(calc({ m: { damageClass: "special" }, d: { statStages: { sp_defense: 2 } } })).toBeLessThan(37);
  });

  it("Body Press uses the user's Defense stat and Defense stage", () => {
    const bodyPress = { name: "body-press", moveType: "fighting" };
    expect(calc({ m: bodyPress, a: { stats: { ...BASE_STATS, attack: 1 } } })).toBe(calc({ m: bodyPress, a: { stats: { ...BASE_STATS, attack: 999 } } }));
    expect(calc({ m: bodyPress, a: { stats: { ...BASE_STATS, defense: 200 } } })).toBeGreaterThan(calc({ m: bodyPress }));
    expect(calc({ m: bodyPress, a: { statStages: { defense: 1 } } })).toBeGreaterThan(calc({ m: bodyPress }));
    expect(calc({ m: bodyPress, a: { statStages: { attack: 2 } } })).toBe(calc({ m: bodyPress }));
  });

  it("Foul Play uses the target's Attack stat and Attack stage", () => {
    const foulPlay = { name: "foul-play", moveType: "dark" };
    expect(calc({ m: foulPlay, a: { stats: { ...BASE_STATS, attack: 1 } } })).toBe(calc({ m: foulPlay, a: { stats: { ...BASE_STATS, attack: 999 } } }));
    expect(calc({ m: foulPlay, d: { stats: { ...BASE_STATS, attack: 200 } } })).toBeGreaterThan(calc({ m: foulPlay }));
    expect(calc({ m: foulPlay, d: { statStages: { attack: 1 } } })).toBeGreaterThan(calc({ m: foulPlay }));
    expect(calc({ m: foulPlay, a: { statStages: { attack: 2 } } })).toBe(calc({ m: foulPlay }));
  });

  it("Psyshock, Psystrike and Secret Sword hit the defender's physical Defense", () => {
    const physicalDefender = { stats: { ...BASE_STATS, defense: 200, sp_defense: 50 } };
    const specialDefender = { stats: { ...BASE_STATS, defense: 50, sp_defense: 200 } };
    const special = { name: "test-special", damageClass: "special" as const };
    const psyshock = calc({ m: { name: "psyshock", moveType: "psychic", damageClass: "special" }, d: physicalDefender });
    expect(psyshock).toBeLessThan(calc({ m: special, d: physicalDefender }));
    expect(psyshock).toBe(calc({ m: special, d: specialDefender }));
    for (const name of ["psystrike", "secret-sword"]) {
      expect(calc({ m: { name, moveType: "psychic", damageClass: "special" }, d: physicalDefender })).toBe(psyshock);
    }
  });
});

describe("Wonder Room and starter abilities", () => {
  it("Wonder Room swaps Defense and Sp. Def for physical, special and Psyshock moves", () => {
    const wonder = field({ wonderRoom: 5 });
    const skewed = { stats: { ...BASE_STATS, defense: 200, sp_defense: 50 } };
    const special = { name: "test-special", damageClass: "special" as const };
    const psyshock = { name: "psyshock", moveType: "psychic", damageClass: "special" as const };

    // Physical normally uses Defense (200, low damage); under Wonder Room it uses Sp. Def (50, high damage).
    const physicalOut = calc({ d: skewed });
    const physicalIn = calc({ d: skewed, field: wonder });
    expect(physicalIn).toBeGreaterThan(physicalOut);
    // Regular special normally uses Sp. Def (50, high damage); under Wonder Room it uses Defense (200, low damage).
    const specialOut = calc({ m: special, d: skewed });
    const specialIn = calc({ m: special, d: skewed, field: wonder });
    expect(specialIn).toBeLessThan(specialOut);
    // Psyshock normally uses Defense (200, low); under Wonder Room it uses Sp. Def (50, high).
    const psyshockOut = calc({ m: psyshock, d: skewed });
    const psyshockIn = calc({ m: psyshock, d: skewed, field: wonder });
    expect(psyshockIn).toBeGreaterThan(psyshockOut);
    expect(physicalOut).toBe(psyshockOut);
    expect(physicalIn).toBe(psyshockIn);
  });

  it.each([
    ["blaze", "fire"],
    ["torrent", "water"],
    ["overgrow", "grass"],
    ["swarm", "bug"],
  ] as const)("%s boosts %s moves by 1.5x at or below one third HP", (ability, moveType) => {
    expect(calc({ m: { moveType }, a: { ability }, aHp: 66 })).toBe(55);
    expect(calc({ m: { moveType }, a: { ability }, aHp: 67 })).toBe(37);
    expect(calc({ m: { moveType }, a: { ability }, aHp: 200 })).toBe(37);
    expect(calc({ m: { moveType: ability === "blaze" ? "water" : "fire" }, a: { ability }, aHp: 10 })).toBe(37);
    expect(calc({ m: { moveType }, a: { ability: ability.toUpperCase() }, aHp: 10 })).toBe(55);
  });

  it("uses the exact maxHp/3 threshold for starter abilities", () => {
    expect(calc({ m: { moveType: "fire" }, a: { ability: "blaze", maxHp: 99 }, aHp: 33 })).toBe(55);
    expect(calc({ m: { moveType: "fire" }, a: { ability: "blaze", maxHp: 99 }, aHp: 34 })).toBe(37);
    expect(calc({ m: { moveType: "fire" }, a: { ability: "none", maxHp: 99 }, aHp: 1 })).toBe(37);
  });
});

describe("Thousand Arrows", () => {
  it("hits Flying types and Levitate users for neutral damage", () => {
    expect(calc({ m: { name: "thousand-arrows", moveType: "ground", power: 80 }, d: { types: ["normal", "flying"] } })).toBe(37);
    expect(calc({ m: { name: "thousand-arrows", moveType: "ground", power: 80 }, d: { types: ["normal"], ability: "levitate" } })).toBe(37);
    expect(calc({ m: { moveType: "ground", power: 80 }, d: { types: ["normal", "flying"] } })).toBe(0);
    // Thousand Arrows forces neutral type effectiveness, so it does not become super effective vs Fire.
    expect(calc({ m: { name: "thousand-arrows", moveType: "ground", power: 80 }, d: { types: ["fire", "flying"] } })).toBe(37);
    expect(calc({ m: { moveType: "ground", power: 80 }, d: { types: ["fire"] } })).toBe(74);
  });
});
