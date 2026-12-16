// Playback layer types (Layer B) — explicit state model and controller shape.
//
// This is independent of React and of the battle data layer. The controller
// only coordinates *when* events are shown; it never computes battle results.

import type { BattleEvent } from "../../types";

/** Explicit playback state machine (no scattered booleans). */
export type PlaybackState =
  | "idle"
  | "queued"
  | "playing"
  | "paused"
  | "skipping"
  | "completed"
  | "cancelled"
  | "error";

export type PlaybackMode = "fast" | "normal";

/**
 * Duration source: maps an event to its display duration (ms). Injected so the
 * controller stays testable with fake timers / fixed durations.
 */
export type DurationSource = (event: BattleEvent) => number;

/** What the controller needs from the outside world. */
export interface PlaybackCallbacks {
  /** Called when an event becomes the "current" one (drive sprite FX). */
  onAdvance: (event: BattleEvent) => void;
  /** Called once the queue is fully drained or otherwise finished. */
  onComplete: () => void;
  /** Called when playback transitions to a new state (for UI status). */
  onStateChange?: (state: PlaybackState) => void;
}

export interface PlaybackController {
  /** Current explicit state. */
  readonly state: PlaybackState;
  /** Number of events still queued (not yet shown). */
  readonly remaining: number;

  /** Load events for normal playback; duplicates are ignored, order preserved. */
  enqueue(events: BattleEvent[]): void;
  /** Replace the queue and begin playing in the given mode. */
  play(events: BattleEvent[], mode: PlaybackMode): void;
  /** Pause the current playback (normal mode only). */
  pause(): void;
  /** Resume paused playback. */
  resume(): void;
  /** Finish the current event immediately and continue the queue. */
  skip(): void;
  /** Apply all remaining events at once (fast-forward) and finish. */
  fastForward(): void;
  /** Stop playback and drop remaining work (clears timers / abort signals). */
  cancel(): void;
  /** Reset for a new battle session (clears queue and state). */
  reset(): void;
}
