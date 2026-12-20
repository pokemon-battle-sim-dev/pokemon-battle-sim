// Exhaustive sanity checks for the 18-type chart and stage math.

import { describe, it, expect } from "vitest";
import { TYPE_CHART, stageMultiplier, typeEffectiveness } from "./typeChart";

const TYPES = Object.keys(TYPE_CHART);

describe("TYPE_CHART data", () => {
  it("contains exactly the 18 official types", () => {
    expect([...TYPES].sort()).toEqual(
      [
        "normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison", "ground",
        "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy",
      ].sort()
    );
  });

  it("only maps known defender types to 0, 0.5 or 2", () => {
    for (const attack of TYPES) {
      for (const [defender, value] of Object.entries(TYPE_CHART[attack])) {
        expect(TYPES).toContain(defender);
        expect([0, 0.5, 2]).toContain(value);
      }
    }
  });

  it.each([
    ["fire", "grass", 2],
    ["fire", "water", 0.5],
    ["water", "ground", 2],
    ["electric", "ground", 0],
    ["electric", "flying", 2],
    ["grass", "water", 2],
    ["grass", "steel", 0.5],
    ["ice", "dragon", 2],
    ["fighting", "steel", 2],
    ["fighting", "ghost", 0],
    ["poison", "fairy", 2],
    ["poison", "steel", 0],
    ["ground", "flying", 0],
    ["flying", "fighting", 2],
    ["psychic", "dark", 0],
    ["bug", "psychic", 2],
    ["rock", "bug", 2],
    ["ghost", "normal", 0],
    ["ghost", "dark", 0.5],
    ["dragon", "fairy", 0],
    ["dragon", "steel", 0.5],
    ["dark", "fairy", 0.5],
    ["steel", "fairy", 2],
    ["fairy", "dragon", 2],
    ["fairy", "fire", 0.5],
  ] as const)("%s vs %s = %s", (attack, defender, expected) => {
    expect(typeEffectiveness(attack, [defender])).toBe(expected);
  });

  it("every attack type has at least one super-effective and one resisted/immune target (except Normal)", () => {
    for (const attack of TYPES) {
      const values = TYPES.map((defender) => typeEffectiveness(attack, [defender]));
      // Normal is the one type with offensive coverage that is never super effective.
      if (attack === "normal") {
        expect(values.some((v) => v === 2)).toBe(false);
        expect(values.filter((v) => v === 0.5 || v === 0)).toHaveLength(3);
      } else {
        expect(values.some((v) => v === 2)).toBe(true);
      }
      expect(values.some((v) => v === 0.5 || v === 0)).toBe(true);
    }
  });
});

describe("typeEffectiveness multipliers", () => {
  it("multiplies across dual-type defenders", () => {
    expect(typeEffectiveness("fire", ["grass", "steel"])).toBe(4);
    expect(typeEffectiveness("ice", ["dragon", "flying"])).toBe(4);
    expect(typeEffectiveness("rock", ["fire", "flying"])).toBe(4);
    expect(typeEffectiveness("ground", ["fire", "flying"])).toBe(0);
    expect(typeEffectiveness("electric", ["water", "flying"])).toBe(4);
    expect(typeEffectiveness("fire", ["water", "rock"])).toBe(0.25);
    expect(typeEffectiveness("grass", ["fire", "flying"])).toBe(0.25);
    expect(typeEffectiveness("fairy", ["dragon", "fighting"])).toBe(4);
    expect(typeEffectiveness("bug", ["fire", "flying"])).toBe(0.25);
    expect(typeEffectiveness("poison", ["grass", "fairy"])).toBe(4);
  });

  it("treats missing types and unknown move types as neutral", () => {
    expect(typeEffectiveness("normal", [])).toBe(1);
    expect(typeEffectiveness("unknown-type", ["grass"])).toBe(1);
    expect(typeEffectiveness("fire", ["mystery"])).toBe(1);
  });

  it("levitate grants a ground immunity regardless of typing or case", () => {
    expect(typeEffectiveness("ground", ["normal"], "Levitate")).toBe(0);
    expect(typeEffectiveness("ground", ["fire", "flying"], "levitate")).toBe(0);
    expect(typeEffectiveness("electric", ["water"], "levitate")).toBe(2);
    expect(typeEffectiveness("ground", ["fire"], "flash-fire")).toBe(2);
  });
});

describe("stageMultiplier", () => {
  it("clamps stages beyond the legal -6..6 range", () => {
    expect(stageMultiplier(7)).toBe(4);
    expect(stageMultiplier(99)).toBe(4);
    expect(stageMultiplier(-7)).toBe(0.25);
    expect(stageMultiplier(-99)).toBe(0.25);
  });

  it("is reciprocal for opposite stages", () => {
    for (let stage = -6; stage <= 6; stage += 1) {
      expect(stageMultiplier(stage) * stageMultiplier(-stage)).toBeCloseTo(1, 10);
    }
  });
});
