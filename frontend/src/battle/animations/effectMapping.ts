// Pure mapping from battle events to sprite effects (Layer C — presentation).
//
// This module has no React or DOM dependencies so it can be unit-tested
// directly. It translates a BattleEvent into the sprite effect (and move type
// color) that should play on each side.

import type { BattleEvent, MoveInfo } from "../../types";
import type { SpriteEffect } from "./spriteAnimations";
import { typeColor } from "../../utils/typeColors";

export interface ResolvedMoves {
  player: MoveInfo[];
  opponent: MoveInfo[];
}

export interface SideEffect {
  effect: SpriteEffect;
  attackColor: string | null;
}

const NONE: SideEffect = { effect: "none", attackColor: null };

/**
 * Resolve the sprite effect that should play on `side` for the given event.
 *
 * Event-field semantics (matching src/battle_events.py):
 * - `faint`: the fainted side is `actor`.
 * - `switch_in`: the entrant is `actor`.
 * - `damage` / `status_damage`: the victim is `target`.
 * - `move_hit`: the mover is `actor` (special / status / physical by class).
 */
export function effectFor(
  side: "player" | "opponent",
  ev: BattleEvent,
  moves: ResolvedMoves
): SideEffect {
  const t = ev.type;
  const isActor = ev.actor === side;
  const isTarget = ev.target === side;

  if (t === "faint" && isActor) return { effect: "faint", attackColor: null };
  if (t === "switch_in" && isActor) return { effect: "enter", attackColor: null };
  if ((t === "damage" || t === "status_damage") && isTarget) {
    return { effect: "hit", attackColor: null };
  }

  if (t === "move_hit" && isActor && ev.move) {
    // Transform is a special move that swaps the actor's form.
    if (ev.move.toLowerCase() === "transform") {
      return { effect: "transform", attackColor: null };
    }
    const mv = moves[side].find((m) => m.name === ev.move);
    const color = mv ? typeColor(mv.move_type) : null;
    if (mv?.damage_class === "special") return { effect: "attack-special", attackColor: color };
    if (mv?.damage_class === "status") return { effect: "attack-status", attackColor: color };
    return { effect: "attack-physical", attackColor: color };
  }
  return NONE;
}
