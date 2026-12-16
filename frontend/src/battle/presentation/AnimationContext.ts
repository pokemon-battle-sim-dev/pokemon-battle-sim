// Animation execution types (Layer C — presentation).
//
// The executor runs a selected animation for a single event and reports
// completion. It never touches battle state or playback scheduling; it is
// handed only the minimal context it needs to render a visual effect.

import type { BattleEvent } from "../../types";
import type { SpriteEffect } from "../animations/spriteAnimations";

/** The presentation context an animation needs to run. */
export interface AnimationContext {
  /** Which side is "attacker" / "target" for this event (mirrors event fields). */
  actorSide: string | null;
  targetSide: string | null;
  /** The event that triggers this animation. */
  event: BattleEvent;
  /** Resolved move type color (for special/status attacks), if any. */
  attackColor: string | null;
  /** The DOM element to animate (the sprite container for that side). */
  element: HTMLElement | null;
  /** Direction multiplier (enemy = -1, player = 1) for directional effects. */
  direction: 1 | -1;
}

/** A single runnable animation task. */
export interface AnimationTask {
  /** Stable id, derived from the event, for cancellation / bookkeeping. */
  id: string;
  /** The event this task visualizes. */
  event: BattleEvent;
  /** The sprite effect to play (or "none" to skip motion). */
  effect: SpriteEffect;
  /** Display duration in ms (from the per-type duration table). */
  duration: number;
  /** Run the effect; resolves when it completes or is skipped. */
  execute(context: AnimationContext): Promise<void>;
  /** Cancel the effect (cleans up timers / listeners). */
  cancel(): void;
}
