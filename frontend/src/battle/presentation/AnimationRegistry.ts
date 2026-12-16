// Animation registry (Layer C — presentation).
//
// Maps battle event types to the sprite effect (and move type color) played on
// each side. Each registered type has one resolver; unregistered types fall
// back to "none". This keeps the event→effect mapping explicit and extensible
// (adding a heal/status/weather animation means registering one entry).

import type { BattleEvent, MoveInfo } from "../../types";
import type { SpriteEffect } from "../animations/spriteAnimations";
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

export type EffectResolver = (
  side: "player" | "opponent",
  event: BattleEvent,
  moves: ResolvedMoves
) => SideEffect;

/** Resolve the attacker's move metadata, if this event has a move. */
function moveMeta(event: BattleEvent, side: "player" | "opponent", moves: ResolvedMoves) {
  if (!event.move) return null;
  return moves[side].find((m) => m.name === event.move) ?? null;
}

// --- Per-type resolvers -----------------------------------------------------
// Event-field semantics (matching src/battle_events.py):
//   faint / switch_in / move_hit → `actor` is the subject
//   damage / status_damage     → `target` is the victim
const REGISTRY: Record<string, EffectResolver> = {
  faint: (side, ev) => (ev.actor === side ? { effect: "faint", attackColor: null } : NONE),

  switch_in: (side, ev) => (ev.actor === side ? { effect: "enter", attackColor: null } : NONE),

  switch_out: (side, ev) => (ev.actor === side ? { effect: "faint", attackColor: null } : NONE),

  damage: (side, ev) =>
    ev.target === side ? { effect: "hit", attackColor: null } : NONE,

  status_damage: (side, ev) =>
    ev.target === side ? { effect: "hit", attackColor: null } : NONE,

  move_hit: (side, ev, moves) => {
    if (ev.actor !== side) return NONE;
    if (ev.move?.toLowerCase() === "transform") {
      return { effect: "transform", attackColor: null };
    }
    const mv = moveMeta(ev, side, moves);
    const color = mv ? typeColor(mv.move_type) : null;
    if (mv?.damage_class === "special") return { effect: "attack-special", attackColor: color };
    if (mv?.damage_class === "status") return { effect: "attack-status", attackColor: color };
    return { effect: "attack-physical", attackColor: color };
  },

  // No dedicated motion for these yet; registered for documentation and so a
  // future effect can be slotted in without touching the resolver plumbing.
  move_start: () => NONE,
  move_miss: () => NONE,
  move_failed: () => NONE,
  heal: () => NONE,
  stat_change: () => NONE,
  status_apply: () => NONE,
  weather_change: () => NONE,
  field_change: () => NONE,
  item_effect: () => NONE,
  turn_end: () => NONE,
  battle_end: () => NONE,
};

/** Resolve the sprite effect for `side` given the event (fallback: none). */
export function resolveEffect(
  side: "player" | "opponent",
  event: BattleEvent,
  moves: ResolvedMoves
): SideEffect {
  const resolver = REGISTRY[event.type];
  if (!resolver) return NONE;
  return resolver(side, event, moves) ?? NONE;
}

/** Whether a given event type has a registered animation. */
export function hasAnimation(eventType: string): boolean {
  return eventType in REGISTRY;
}
