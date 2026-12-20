// Pure-rule tests for move metadata and helpers in moveEffects.ts.

import { describe, it, expect } from "vitest";
import type { Rng } from "./rng";
import type { EngineMove, EnginePokemon } from "./damage";
import { emptyField, type FieldState } from "./moveEffects";
import {
  accuracyCheck,
  canActCheck,
  createStruggleMove,
  effectiveMovePriority,
  isAilmentImmune,
  isGrounded,
  rollHitCount,
} from "./moveEffects";

function mon(overrides: Partial<EnginePokemon> = {}): EnginePokemon {
  return {
    name: "testmon",
    level: 50,
    types: ["normal"],
    ability: "none",
    stats: { hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
    maxHp: 80,
    statStages: {},
    status: null,
    volatileStatuses: {},
    ...overrides,
  };
}

function move(overrides: Partial<EngineMove> = {}): EngineMove {
  return { name: "tackle", power: 40, moveType: "normal", damageClass: "physical", accuracy: 100, ...overrides };
}

function field(overrides: Partial<FieldState> = {}): FieldState {
  return { ...emptyField(), ...overrides };
}

function fixed(value: number, roll = 0): Rng {
  return { next: () => value, uniform: () => value, nextInt: () => roll };
}

function sequenceRng(nextValues: number[], rolls: number[]): Rng {
  const nextQueue = [...nextValues];
  const rollQueue = [...rolls];
  return {
    next: () => {
      if (nextQueue.length === 0) throw new Error("unexpected rng.next() call");
      return nextQueue.shift()!;
    },
    uniform: () => {
      throw new Error("unexpected rng.uniform() call");
    },
    nextInt: (min, max) => {
      if (rollQueue.length === 0) throw new Error("unexpected rng.nextInt() call");
      const value = rollQueue.shift()!;
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
      return value;
    },
  };
}

const throwingRng: Rng = {
  next: () => {
    throw new Error("rng.next should not be called");
  },
  uniform: () => {
    throw new Error("rng.uniform should not be called");
  },
  nextInt: () => {
    throw new Error("rng.nextInt should not be called");
  },
};

describe("emptyField", () => {
  it("returns a fresh all-clear field", () => {
    const a = emptyField();
    const b = emptyField();
    expect(a).toEqual({
      weather: null,
      terrain: null,
      screens: {},
      tailwind: 0,
      trickRoom: 0,
      wonderRoom: 0,
      luckyChant: 0,
    });
    a.screens.reflect = 5;
    expect(b.screens).toEqual({});
  });
});

describe("isGrounded", () => {
  it("defaults to grounded for ordinary types and abilities", () => {
    expect(isGrounded(mon())).toBe(true);
    expect(isGrounded(mon({ types: ["fire", "flying"] }))).toBe(false);
    expect(isGrounded(mon({ ability: "Levitate" }))).toBe(false);
  });

  it("respects magnet-rise and smacked-down volatiles", () => {
    expect(isGrounded(mon({ volatileStatuses: { "magnet-rise": 1 } }))).toBe(false);
    expect(isGrounded(mon({ volatileStatuses: { "magnet-rise": 0 } }))).toBe(true);
    expect(isGrounded(mon({ types: ["flying"], volatileStatuses: { "smacked-down": 1 } }))).toBe(true);
    expect(isGrounded(mon({ ability: "levitate", volatileStatuses: { "smacked-down": 1 } }))).toBe(true);
    expect(isGrounded(mon({ types: ["flying"], volatileStatuses: { "smacked-down": 0 } }))).toBe(false);
  });
});

describe("effectiveMovePriority", () => {
  it("uses the move priority by default", () => {
    expect(effectiveMovePriority(move(), mon(), field())).toBe(0);
    expect(effectiveMovePriority(move({ priority: 1 }), mon(), field())).toBe(1);
    expect(effectiveMovePriority(move({ priority: -7 }), mon(), field())).toBe(-7);
  });

  it("gives Grassy Glide +1 priority on Grassy Terrain only for grounded users", () => {
    const grassy = field({ terrain: { name: "grassy", turns: 5 } });
    expect(effectiveMovePriority(move({ name: "grassy-glide", priority: 0 }), mon(), grassy)).toBe(1);
    expect(effectiveMovePriority(move({ name: "grassy-glide", priority: 0 }), mon({ types: ["flying"] }), grassy)).toBe(0);
    expect(effectiveMovePriority(move({ name: "grassy-glide", priority: 0 }), mon({ ability: "levitate" }), grassy)).toBe(0);
    expect(
      effectiveMovePriority(
        move({ name: "grassy-glide", priority: 0 }),
        mon({ types: ["flying"], volatileStatuses: { "smacked-down": 1 } }),
        grassy
      )
    ).toBe(1);
    expect(effectiveMovePriority(move({ name: "grassy-glide", priority: 0 }), mon(), field({ terrain: { name: "electric", turns: 5 } }))).toBe(0);
    expect(effectiveMovePriority(move({ name: "quick-attack", priority: 1 }), mon(), grassy)).toBe(1);
  });
});

describe("accuracyCheck", () => {
  it("always hits when accuracy is non-positive without consuming RNG", () => {
    expect(accuracyCheck(move({ accuracy: 0 }), mon(), mon(), field(), throwingRng)).toBe(true);
    expect(accuracyCheck(move({ accuracy: -10 }), mon(), mon(), field(), throwingRng)).toBe(true);
  });

  it("rolls 1..100 against the accuracy by default", () => {
    expect(accuracyCheck(move({ accuracy: 100 }), mon(), mon(), field(), fixed(0, 100))).toBe(true);
    expect(accuracyCheck(move({ accuracy: 80 }), mon(), mon(), field(), fixed(0, 80))).toBe(true);
    expect(accuracyCheck(move({ accuracy: 80 }), mon(), mon(), field(), fixed(0, 81))).toBe(false);
    expect(accuracyCheck(move(), mon(), mon(), field(), fixed(0, 1))).toBe(true);
  });

  it("lets rain/thunder and hail/blizzard bypass accuracy, and lock-on bypass everything", () => {
    const thunder = move({ name: "thunder", accuracy: 70 });
    const hurricane = move({ name: "hurricane", accuracy: 70 });
    const blizzard = move({ name: "blizzard", accuracy: 70 });
    expect(() => accuracyCheck(thunder, mon(), mon(), field(), throwingRng)).toThrow();
    expect(accuracyCheck(thunder, mon(), mon(), field({ weather: { name: "rain", turns: 5 } }), throwingRng)).toBe(true);
    expect(accuracyCheck(hurricane, mon(), mon(), field({ weather: { name: "rain", turns: 5 } }), throwingRng)).toBe(true);
    expect(accuracyCheck(blizzard, mon(), mon(), field({ weather: { name: "hail", turns: 5 } }), throwingRng)).toBe(true);
    expect(accuracyCheck(blizzard, mon(), mon(), field({ weather: { name: "snow", turns: 5 } }), throwingRng)).toBe(true);
    expect(accuracyCheck(blizzard, mon(), mon(), field({ weather: { name: "rain", turns: 5 } }), fixed(0, 100))).toBe(false);
    expect(accuracyCheck(hurricane, mon(), mon(), field({ weather: { name: "sun", turns: 5 } }), fixed(0, 100))).toBe(false);
    const locked = mon({ volatileStatuses: { "lock-on": 1 } });
    expect(accuracyCheck(move({ accuracy: 1 }), mon(), locked, field(), throwingRng)).toBe(true);
  });

  it("applies accuracy and evasion stages with flooring and clamping", () => {
    const acc = move({ accuracy: 50 });
    // +1 accuracy: floor(50 * 4/3) = 66.
    expect(accuracyCheck(acc, mon({ statStages: { accuracy: 1 } }), mon(), field(), fixed(0, 66))).toBe(true);
    expect(accuracyCheck(acc, mon({ statStages: { accuracy: 1 } }), mon(), field(), fixed(0, 67))).toBe(false);
    // -1 accuracy: floor(50 * 3/4) = 37.
    expect(accuracyCheck(acc, mon({ statStages: { accuracy: -1 } }), mon(), field(), fixed(0, 37))).toBe(true);
    expect(accuracyCheck(acc, mon({ statStages: { accuracy: -1 } }), mon(), field(), fixed(0, 38))).toBe(false);
    // Evasion +2 acts like accuracy -2: floor(50 * 3/5) = 30.
    expect(accuracyCheck(acc, mon(), mon({ statStages: { evasion: 2 } }), field(), fixed(0, 30))).toBe(true);
    expect(accuracyCheck(acc, mon(), mon({ statStages: { evasion: 2 } }), field(), fixed(0, 31))).toBe(false);
    // Stages are clamped to +-6: +99 accuracy cannot exceed 100%.
    expect(accuracyCheck(move({ accuracy: 100 }), mon({ statStages: { accuracy: 99 } }), mon(), field(), fixed(0, 100))).toBe(true);
    // accuracy +2 vs evasion +6 clamps to -4: floor(100 * 3/7) = 42.
    expect(accuracyCheck(move({ accuracy: 100 }), mon({ statStages: { accuracy: 2 } }), mon({ statStages: { evasion: 6 } }), field(), fixed(0, 42))).toBe(true);
    expect(accuracyCheck(move({ accuracy: 100 }), mon({ statStages: { accuracy: 2 } }), mon({ statStages: { evasion: 6 } }), field(), fixed(0, 43))).toBe(false);
  });
});

describe("rollHitCount", () => {
  it("defaults to a single hit and returns fixed counts without RNG", () => {
    expect(rollHitCount(move(), throwingRng)).toBe(1);
    expect(rollHitCount(move({ minHits: 3, maxHits: 3 }), throwingRng)).toBe(3);
    expect(rollHitCount(move({ minHits: 4 }), throwingRng)).toBe(4);
    expect(rollHitCount(move({ maxHits: 2, minHits: 0 }), fixed(0, 1))).toBe(1);
    expect(rollHitCount(move({ maxHits: 2, minHits: 0 }), fixed(0, 2))).toBe(2);
    expect(rollHitCount(move({ minHits: 4, maxHits: 2 }), throwingRng)).toBe(4);
  });

  it("maps the 2-5 hit distribution 3/3/1/1 on rolls 1..8", () => {
    const multi = move({ minHits: 2, maxHits: 5 });
    const expected: Record<number, number> = { 1: 2, 2: 2, 3: 2, 4: 3, 5: 3, 6: 3, 7: 4, 8: 5 };
    for (const [roll, hits] of Object.entries(expected)) {
      expect(rollHitCount(multi, fixed(0, Number(roll)))).toBe(hits);
    }
  });

  it("uses nextInt for other multi-hit ranges", () => {
    expect(rollHitCount(move({ minHits: 2, maxHits: 4 }), fixed(0, 2))).toBe(2);
    expect(rollHitCount(move({ minHits: 2, maxHits: 4 }), fixed(0, 4))).toBe(4);
  });
});

describe("isAilmentImmune", () => {
  it("applies type immunities case-insensitively", () => {
    expect(isAilmentImmune("burn", mon({ types: ["fire"] }), field())).toBe(true);
    expect(isAilmentImmune("poison", mon({ types: ["Poison"] }), field())).toBe(true);
    expect(isAilmentImmune("poison", mon({ types: ["steel"] }), field())).toBe(true);
    expect(isAilmentImmune("paralysis", mon({ types: ["electric"] }), field())).toBe(true);
    expect(isAilmentImmune("freeze", mon({ types: ["ice"] }), field())).toBe(true);
    expect(isAilmentImmune("burn", mon({ types: ["water"] }), field())).toBe(false);
    expect(isAilmentImmune("poison", mon({ types: ["fire"] }), field())).toBe(false);
  });

  it("protects grounded targets from sleep on Electric and Misty Terrain", () => {
    const electric = field({ terrain: { name: "electric", turns: 5 } });
    const misty = field({ terrain: { name: "misty", turns: 5 } });
    const grassy = field({ terrain: { name: "grassy", turns: 5 } });
    expect(isAilmentImmune("sleep", mon(), electric)).toBe(true);
    expect(isAilmentImmune("sleep", mon(), misty)).toBe(true);
    expect(isAilmentImmune("sleep", mon(), grassy)).toBe(false);
    expect(isAilmentImmune("sleep", mon({ types: ["flying"] }), electric)).toBe(false);
    expect(isAilmentImmune("sleep", mon({ ability: "levitate" }), misty)).toBe(false);
    expect(isAilmentImmune("sleep", mon({ types: ["flying"], volatileStatuses: { "smacked-down": 1 } }), electric)).toBe(true);
    expect(isAilmentImmune("burn", mon(), electric)).toBe(false);
  });

  it("does not invent immunities for non-status ailments", () => {
    expect(isAilmentImmune("confusion", mon({ types: ["psychic"] }), field())).toBe(false);
    expect(isAilmentImmune("leech-seed", mon({ types: ["grass"] }), field())).toBe(false);
    expect(isAilmentImmune("unknown", mon({ types: ["fire"] }), field())).toBe(false);
  });
});

describe("canActCheck", () => {
  it("allows a healthy Pokemon to act without consuming RNG", () => {
    expect(canActCheck(mon(), throwingRng)).toEqual({ canAct: true, message: "" });
  });

  it("flinch prevents the action and is consumed", () => {
    const target = mon({ volatileStatuses: { flinch: 1 } });
    const result = canActCheck(target, throwingRng);
    expect(result.canAct).toBe(false);
    expect(result.message).toBe("testmon flinched and couldn't move!");
    expect(target.volatileStatuses.flinch).toBeUndefined();
  });

  it("confusion decrements, can self-hit for 1/8 max HP, and expires", () => {
    const calm = mon({ volatileStatuses: { confusion: 2 } });
    const rng = sequenceRng([0.5], []);
    expect(canActCheck(calm, rng)).toEqual({ canAct: true, message: "" });
    expect(calm.volatileStatuses.confusion).toBe(1);

    const hit = mon({ volatileStatuses: { confusion: 3 } });
    const hitResult = canActCheck(hit, sequenceRng([0.2], []));
    expect(hitResult).toEqual({ canAct: false, message: "testmon hurt itself in its confusion!", selfDamage: 10 });
    expect(hit.volatileStatuses.confusion).toBe(2);

    const weak = mon({ maxHp: 4, volatileStatuses: { confusion: 3 } });
    expect(canActCheck(weak, sequenceRng([0.3], [])).selfDamage).toBe(1);

    const expiring = mon({ volatileStatuses: { confusion: 1 } });
    expect(canActCheck(expiring, throwingRng).canAct).toBe(true);
    expect(expiring.volatileStatuses.confusion).toBeUndefined();
  });

  it("paralysis has a 25% full-paralysis chance", () => {
    const target = mon({ status: "paralysis" });
    const failed = canActCheck(target, sequenceRng([0.249], []));
    expect(failed.canAct).toBe(false);
    expect(failed.message).toBe("testmon is paralyzed! It can't move!");
    expect(target.status).toBe("paralysis");
    expect(canActCheck(mon({ status: "paralysis" }), sequenceRng([0.25], [])).canAct).toBe(true);
    expect(canActCheck(mon({ status: "paralysis" }), sequenceRng([0.9], [])).canAct).toBe(true);
  });

  it("sleep counts down and can wake when one turn remains", () => {
    const waking = mon({ status: "sleep", volatileStatuses: { "sleep-turns": 1 } });
    const woke = canActCheck(waking, sequenceRng([0.49], []));
    expect(woke.canAct).toBe(true);
    expect(woke.message).toBe("testmon woke up!");
    expect(waking.status).toBeNull();
    expect(waking.volatileStatuses["sleep-turns"]).toBeUndefined();

    const notYet = mon({ status: "sleep", volatileStatuses: { "sleep-turns": 1 } });
    const stayed = canActCheck(notYet, sequenceRng([0.5], []));
    expect(stayed).toEqual({ canAct: false, message: "testmon is fast asleep." });
    expect(notYet.status).toBe("sleep");
    expect(notYet.volatileStatuses["sleep-turns"]).toBe(0);
  });

  it("sleep with more than one turn left always fails without rolling", () => {
    const target = mon({ status: "sleep", volatileStatuses: { "sleep-turns": 3 } });
    expect(canActCheck(target, throwingRng)).toEqual({ canAct: false, message: "testmon is fast asleep." });
    expect(target.volatileStatuses["sleep-turns"]).toBe(2);
    // A missing counter defaults to one remaining turn, so it rolls for wake-up.
    const defaulted = mon({ status: "sleep" });
    expect(canActCheck(defaulted, fixed(0.1)).message).toBe("testmon woke up!");
    expect(defaulted.status).toBeNull();
  });

  it("freeze has a 20% thaw chance and otherwise blocks", () => {
    const thawed = mon({ status: "freeze" });
    const thaw = canActCheck(thawed, sequenceRng([0.19], []));
    expect(thaw.canAct).toBe(true);
    expect(thaw.message).toBe("testmon thawed out!");
    expect(thawed.status).toBeNull();

    const frozen = mon({ status: "freeze" });
    const blocked = canActCheck(frozen, sequenceRng([0.2], []));
    expect(blocked).toEqual({ canAct: false, message: "testmon is frozen solid!" });
    expect(frozen.status).toBe("freeze");
    expect(canActCheck(mon({ status: "freeze" }), sequenceRng([0.9], [])).canAct).toBe(false);
  });

  it("checks flinch before confusion and other statuses", () => {
    const target = mon({ status: "paralysis", volatileStatuses: { flinch: 1, confusion: 3 } });
    const result = canActCheck(target, throwingRng);
    expect(result.message).toBe("testmon flinched and couldn't move!");
    expect(target.volatileStatuses.confusion).toBe(3);
  });
});

describe("createStruggleMove", () => {
  it("returns a fresh Struggle move definition", () => {
    const a = createStruggleMove();
    const b = createStruggleMove();
    expect(a).toEqual({
      name: "struggle",
      power: 50,
      accuracy: 100,
      pp: 999,
      currentPp: 999,
      moveType: "normal",
      damageClass: "physical",
      priority: 0,
    });
    expect(a).not.toBe(b);
  });
});
