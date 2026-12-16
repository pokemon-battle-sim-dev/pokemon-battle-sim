// Type effectiveness chart and stat-stage math (browser battle engine).
//
// Behavioral port of `src/damage.py` (TYPE_CHART, stage_multiplier,
// type_effectiveness). The 18-type chart is the official Gen 6+ chart
// (including Fairy). Kept data-identical to the Python engine so differential
// tests can compare the two directly.

export type TypeName = string;

export const TYPE_CHART: Record<TypeName, Record<TypeName, number>> = {
  normal: { rock: 0.5, ghost: 0.0, steel: 0.5 },
  fire: { fire: 0.5, water: 0.5, grass: 2.0, ice: 2.0, bug: 2.0, rock: 0.5, dragon: 0.5, steel: 2.0 },
  water: { fire: 2.0, water: 0.5, grass: 0.5, ground: 2.0, rock: 2.0, dragon: 0.5 },
  electric: { water: 2.0, electric: 0.5, grass: 0.5, ground: 0.0, flying: 2.0, dragon: 0.5 },
  grass: { fire: 0.5, water: 2.0, grass: 0.5, poison: 0.5, ground: 2.0, flying: 0.5, bug: 0.5, rock: 2.0, dragon: 0.5, steel: 0.5 },
  ice: { fire: 0.5, water: 0.5, grass: 2.0, ground: 2.0, flying: 2.0, dragon: 2.0, steel: 0.5, ice: 0.5 },
  fighting: { normal: 2.0, ice: 2.0, rock: 2.0, dark: 2.0, steel: 2.0, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, ghost: 0.0, fairy: 0.5 },
  poison: { grass: 2.0, fairy: 2.0, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0.0 },
  ground: { fire: 2.0, electric: 2.0, grass: 0.5, poison: 2.0, flying: 0.0, bug: 0.5, rock: 2.0, steel: 2.0 },
  flying: { electric: 0.5, grass: 2.0, fighting: 2.0, bug: 2.0, rock: 0.5, steel: 0.5 },
  psychic: { fighting: 2.0, poison: 2.0, psychic: 0.5, steel: 0.5, dark: 0.0 },
  bug: { fire: 0.5, grass: 2.0, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2.0, ghost: 0.5, dark: 2.0, steel: 0.5, fairy: 0.5 },
  rock: { fire: 2.0, ice: 2.0, fighting: 0.5, ground: 0.5, flying: 2.0, bug: 2.0, steel: 0.5 },
  ghost: { normal: 0.0, psychic: 2.0, ghost: 2.0, dark: 0.5 },
  dragon: { dragon: 2.0, steel: 0.5, fairy: 0.0 },
  dark: { fighting: 0.5, psychic: 2.0, ghost: 2.0, dark: 0.5, fairy: 0.5 },
  steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2.0, rock: 2.0, fairy: 2.0, steel: 0.5 },
  fairy: { fire: 0.5, fighting: 2.0, poison: 0.5, dragon: 2.0, dark: 2.0, steel: 0.5 },
};

/** Convert a stat stage in [-6, 6] to its multiplier (clamped). */
export function stageMultiplier(stage: number): number {
  const s = Math.max(-6, Math.min(6, stage));
  if (s >= 0) return (2 + s) / 2;
  return 2 / (2 + Math.abs(s));
}

/**
 * Type effectiveness: multiply the chart row for `moveType` across each of the
 * defender's types. `defenderAbility` applies ability immunities (only Levitate
 * for ground, matching the Python engine's current scope).
 */
export function typeEffectiveness(
  moveType: TypeName,
  defenderTypes: string[],
  defenderAbility = ""
): number {
  if (defenderAbility.toLowerCase() === "levitate" && moveType === "ground") {
    return 0.0;
  }
  const row = TYPE_CHART[moveType] ?? {};
  let multiplier = 1.0;
  for (const t of defenderTypes) {
    multiplier *= row[t] ?? 1.0;
  }
  return multiplier;
}
