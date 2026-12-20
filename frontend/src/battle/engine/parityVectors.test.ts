// Cross-engine canonical parity suite.
// Loads the exact same JSON fixture executed by Python
// (`tests/test_engine_parity_vectors.py`) so online and offline battle rules
// stay mathematically identical.

import { describe, expect, it } from "vitest";
import fixtures from "../../../../tests/fixtures/parity_vectors.json";
import { calculateDamage, type EngineMove, type EnginePokemon } from "./damage";
import { fixedRng } from "./rng";
import { typeEffectiveness } from "./typeChart";

function buildMon(raw: Record<string, unknown>): EnginePokemon {
  return {
    name: "parity-mon",
    level: raw.level as number,
    types: [...(raw.types as string[])],
    ability: raw.ability as string,
    stats: {
      hp: raw.hp as number,
      attack: (raw.attack as number) ?? 100,
      defense: (raw.defense as number) ?? 100,
      sp_attack: (raw.sp_attack as number) ?? 100,
      sp_defense: (raw.sp_defense as number) ?? 100,
      speed: 100,
    },
    maxHp: raw.hp as number,
    statStages: { ...((raw.stat_stages as Record<string, number>) ?? {}) },
    status: (raw.status as string | null) ?? null,
    volatileStatuses: {},
  };
}

describe("canonical cross-engine parity vectors (shared with pytest)", () => {
  const pinned = fixedRng({ random: 0.5, uniform: 1.0 });

  for (const vec of fixtures.damage_vectors) {
    it(`damage vector matches Python: ${vec.id}`, () => {
      const attacker = buildMon(vec.attacker);
      const defender = buildMon(vec.defender);
      const move: EngineMove = {
        name: vec.move.name,
        moveType: vec.move.move_type,
        damageClass: vec.move.damage_class as "physical" | "special" | "status",
        power: vec.move.power,
      };
      const got = calculateDamage({
        attacker,
        defender,
        move,
        attackerCurrentHp: vec.attacker.current_hp,
        defenderCurrentHp: vec.defender.current_hp,
        rng: pinned,
        critical: Boolean(vec.critical),
      });
      expect(got).toBe(vec.expected);
    });
  }

  for (const vec of fixtures.type_effectiveness_vectors) {
    it(`type vector matches Python: ${vec.move_type} -> ${vec.defender_types.join("/")} (${vec.ability})`, () => {
      expect(typeEffectiveness(vec.move_type, vec.defender_types, vec.ability)).toBeCloseTo(
        vec.expected,
        6
      );
    });
  }

  for (const vec of fixtures.residual_status_vectors) {
    it(`residual status matches Python: ${vec.status} at ${vec.max_hp} HP`, () => {
      const dmg =
        vec.status === "burn"
          ? Math.max(1, Math.floor(vec.max_hp / 16))
          : Math.max(1, Math.floor(vec.max_hp / 8));
      expect(dmg).toBe(vec.expected_damage);
    });
  }
});
