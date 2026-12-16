// Slice 1 differential/behavioral tests for the browser damage engine.
//
// The expected values are taken verbatim from `tests/test_correctness.py` in the
// Python backend — the same inputs must produce the same damage, with random
// decisions pinned the same way the Python tests pin them (random=0.5 => no
// crit; uniform=1.0 => rand factor 1.0).

import { describe, it, expect } from "vitest";
import { calculateDamage, type EnginePokemon, type EngineMove } from "./damage";
import { stageMultiplier, typeEffectiveness, TYPE_CHART } from "./typeChart";
import { fixedRng } from "./rng";

function makePokemon(overrides: Partial<EnginePokemon> = {}): EnginePokemon {
  return {
    name: "a",
    level: 50,
    types: ["normal"],
    ability: "none",
    stats: { hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
    maxHp: 100,
    statStages: {},
    status: null,
    volatileStatuses: {},
    ...overrides,
  };
}

function makeMove(overrides: Partial<EngineMove> = {}): EngineMove {
  return {
    name: "test-move",
    power: 80,
    moveType: "normal",
    damageClass: "physical",
    ...overrides,
  };
}

const pinned = fixedRng({ random: 0.5, uniform: 1.0 });

describe("stageMultiplier (mirrors test_correctness.py)", () => {
  it("matches the standard 13-stage multipliers", () => {
    const expected: Record<number, number> = {
      [-6]: 2 / 8, [-5]: 2 / 7, [-4]: 2 / 6, [-3]: 2 / 5, [-2]: 2 / 4, [-1]: 2 / 3,
      0: 1.0, 1: 3 / 2, 2: 4 / 2, 3: 5 / 2, 4: 6 / 2, 5: 7 / 2, 6: 8 / 2,
    };
    for (const [stage, mult] of Object.entries(expected)) {
      expect(stageMultiplier(Number(stage))).toBeCloseTo(mult, 6);
    }
  });
});

describe("typeEffectiveness (mirrors test_battle_mechanics.py)", () => {
  it("levitate grants ground immunity", () => {
    expect(typeEffectiveness("ground", ["flying"], "levitate")).toBe(0);
  });
  it("normal vs ghost is immune", () => {
    expect(typeEffectiveness("normal", ["ghost"])).toBe(0);
  });
  it("fire vs grass is super effective", () => {
    expect(typeEffectiveness("fire", ["grass"])).toBe(2);
  });
});

describe("calculateDamage (mirrors DamageFormulaCorrectnessTests)", () => {
  it("base damage formula is exact (37)", () => {
    const attacker = makePokemon({ types: ["fighting"] }); // no STAB on normal
    const defender = makePokemon({});
    const move = makeMove({ power: 80 });
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 100, rng: pinned })).toBe(37);
  });

  it("STAB + super effective + crit multiply in order (166)", () => {
    const attacker = makePokemon({ types: ["fire"] });
    const defender = makePokemon({ types: ["grass"] });
    const move = makeMove({ moveType: "fire", damageClass: "special", power: 80 });
    expect(
      calculateDamage({ attacker, defender, move, attackerCurrentHp: 100, rng: pinned, critical: true })
    ).toBe(166);
  });

  it("not very effective halves and floors (18)", () => {
    const attacker = makePokemon({ types: ["fighting"] });
    const defender = makePokemon({ types: ["rock"] }); // normal vs rock = 0.5
    const move = makeMove({ power: 80 });
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 100, rng: pinned })).toBe(18);
  });

  it("status moves deal no damage", () => {
    const move = makeMove({ damageClass: "status", power: 0 });
    expect(
      calculateDamage({ attacker: makePokemon(), defender: makePokemon(), move, attackerCurrentHp: 100, rng: pinned })
    ).toBe(0);
  });

  it("type immunity yields zero", () => {
    const attacker = makePokemon({});
    const defender = makePokemon({ types: ["ghost"] });
    const move = makeMove({ moveType: "normal", power: 80 });
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 100, rng: pinned })).toBe(0);
  });
});

describe("TYPE_CHART completeness", () => {
  it("has all 18 types", () => {
    expect(Object.keys(TYPE_CHART)).toHaveLength(18);
  });
});
