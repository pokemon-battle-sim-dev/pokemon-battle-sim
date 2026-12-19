// Multi-tier opponent AI for the browser-first battle engine.
//
// Difficulty levels mirror `src/session/ai.py`:
// - `easy`:   random usable move
// - `normal`: STAB × effectiveness × accuracy + basic healing/status awareness
// - `hard`:   lethal KO estimation (prefers priority finishers), hazard timing,
//             avoids redundant boosts/immunities
// - `expert`: adds Protect stall vs chip damage, Substitute-bypassing sound
//             moves, and matchup-aware defensive switching

import { calculateDamage, type EngineMove, type EnginePokemon } from "./damage";
import {
  HAZARD_MAX_LAYERS,
  PROTECT_MOVES,
  SOUND_MOVES,
  USER_HALF_HEAL_MOVES,
  createStruggleMove,
  isAilmentImmune,
  type FieldState,
} from "./moveEffects";
import type { Rng } from "./rng";
import { typeEffectiveness } from "./typeChart";

export type AiDifficulty = "easy" | "normal" | "hard" | "expert" | "mcts";

export interface AiCombatantView {
  pokemon: EnginePokemon;
  currentHp: number;
  substituteHp: number;
  moves: EngineMove[];
}

export function scoreAiMove(
  ai: AiCombatantView,
  foe: AiCombatantView,
  move: EngineMove,
  field: FieldState,
  foeHazards: Record<string, number>,
  difficulty: AiDifficulty
): number {
  if (difficulty === "easy") return 1;

  const hpRatio = ai.currentHp / Math.max(1, ai.pokemon.maxHp);
  const foeRatio = foe.currentHp / Math.max(1, foe.pokemon.maxHp);

  if (move.damageClass !== "status") {
    const eff = typeEffectiveness(move.moveType, foe.pokemon.types, foe.pokemon.ability);
    if (eff === 0) return -50;
    const acc = (move.accuracy ?? 100) / 100;
    const stab = ai.pokemon.types.includes(move.moveType) ? 1.5 : 1.0;
    if (difficulty === "normal") {
      return (move.power ?? 0) * eff * stab * Math.max(0.3, acc);
    }
    const est = calculateDamage({
      attacker: ai.pokemon,
      defender: foe.pokemon,
      move,
      attackerCurrentHp: ai.currentHp,
      defenderCurrentHp: foe.currentHp,
      field,
    });
    let score = est * Math.max(0.4, acc);
    if (est >= foe.currentHp) {
      score += 220 + (move.priority ?? 0) * 60;
    } else if (est >= foe.currentHp * 0.5) {
      score += 45;
    }
    if (difficulty === "expert") {
      if (foe.substituteHp > 0 && SOUND_MOVES.has(move.name)) score += 65;
      if (eff >= 2) score += 25;
    }
    return score;
  }

  const name = move.name;
  if (USER_HALF_HEAL_MOVES.has(name) || name === "rest") {
    if (hpRatio < 0.35) return 150;
    if (hpRatio < 0.55 && (difficulty === "hard" || difficulty === "expert")) return 95;
    return -10;
  }
  if (PROTECT_MOVES.has(name)) {
    const hasChip =
      foe.pokemon.status === "burn" ||
      foe.pokemon.status === "poison" ||
      (foe.pokemon.volatileStatuses["leech-seed"] ?? 0) > 0;
    if (difficulty === "expert" && hasChip && (ai.pokemon.volatileStatuses["protected"] ?? 0) <= 0) {
      return 120;
    }
    return 8;
  }
  if (HAZARD_MAX_LAYERS[name] !== undefined) {
    const set = (foeHazards[name] ?? 0) > 0;
    return !set && foeRatio > 0.6 && (difficulty === "hard" || difficulty === "expert") ? 85 : -20;
  }
  if (move.ailment) {
    if (foe.pokemon.status || isAilmentImmune(move.ailment, foe.pokemon, field)) return -30;
    if (
      difficulty === "expert" &&
      move.ailment === "burn" &&
      foe.pokemon.stats.attack > foe.pokemon.stats.sp_attack
    ) {
      return 105;
    }
    return 72;
  }
  if (move.statChanges && Object.keys(move.statChanges).length > 0) {
    const useful = Object.entries(move.statChanges).some(([stat, delta]) =>
      delta > 0
        ? (ai.pokemon.statStages[stat] ?? 0) < 6
        : (foe.pokemon.statStages[stat] ?? 0) > -6
    );
    if (!useful) return -25;
    return hpRatio > 0.6 && (difficulty === "hard" || difficulty === "expert") ? 75 : 40;
  }
  return 15;
}

export function pickAiMove(
  ai: AiCombatantView,
  foe: AiCombatantView,
  field: FieldState,
  foeHazards: Record<string, number>,
  difficulty: AiDifficulty,
  rng: Rng
): EngineMove {
  const usable = ai.moves.filter((m) => (m.currentPp ?? m.pp ?? 1) > 0);
  if (usable.length === 0) return createStruggleMove();
  if (difficulty === "easy") return usable[rng.nextInt(0, usable.length - 1)];

  const scored = usable.map((move) => ({
    move,
    score: scoreAiMove(ai, foe, move, field, foeHazards, difficulty),
  }));
  const bestScore = Math.max(...scored.map((s) => s.score));
  const margin = difficulty === "normal" ? Math.max(10, Math.abs(bestScore) * 0.15) : 0;
  const top = scored.filter((s) => s.score >= bestScore - margin).map((s) => s.move);
  return top[rng.nextInt(0, top.length - 1)] ?? usable[0];
}

export function pickAiSwitch(
  reserves: Array<{ index: number; view: AiCombatantView }>,
  foe: AiCombatantView,
  difficulty: AiDifficulty
): number | null {
  if (reserves.length === 0) return null;
  if (difficulty === "easy") return reserves[0].index;

  let bestIdx = reserves[0].index;
  let bestScore = -Infinity;
  for (const r of reserves) {
    const hpFrac = r.view.currentHp / Math.max(1, r.view.pokemon.maxHp);
    const offBest = r.view.moves
      .filter((m) => m.damageClass !== "status")
      .reduce(
        (max, m) => Math.max(max, typeEffectiveness(m.moveType, foe.pokemon.types, foe.pokemon.ability)),
        1
      );
    const defWorst = foe.pokemon.types.reduce(
      (max, t) => Math.max(max, typeEffectiveness(t, r.view.pokemon.types, r.view.pokemon.ability)),
      1
    );
    const score = hpFrac * 40 + offBest * 30 - defWorst * 20;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r.index;
    }
  }
  return bestIdx;
}
