// Battle runtime contracts (Layer contracts — browser-first local runtime).
//
// These interfaces define the boundaries between the battle engine, the battle
// runtime, the animation runtime, the React UI, and the backend API. They are
// *contracts*, not implementations: Phase 3 fills in the TypeScript battle
// engine, while the existing Python engine remains the behavioral reference.
//
// Reuse over duplication: the transport types in `frontend/src/types.ts` are the
// source of truth for what crosses the HTTP boundary today. These runtime types
// describe how the in-browser runtime talks to itself, and where possible they
// alias or reuse those transport types rather than re-declaring them.
//
// Invariants (enforced by tests, see contracts.test.ts):
// - Events have deterministic order and a stable, monotonically increasing
//   `sequence`.
// - State transitions are explicit (RuntimePhase), never implicit.
// - Animation components never mutate battle state; they only consume events.
// - React components never contain battle-rule calculations.

import type {
  BattleEvent,
  BattleStateResponse,
  TeamEntryInput,
} from "../../types";

/** A player's single decision, sent to the runtime. */
export type PlayerCommand =
  | { kind: "move"; moveIndex: number }
  | { kind: "switch"; targetIndex: number };

/**
 * A battle snapshot: the minimum serializable state required to restore a
 * battle to a specific point. It is intentionally a *subset* of
 * `BattleStateResponse` (the authoritative wire shape): a local snapshot needs
 * teams, indices, turn and winner, but not the `available_actions` convenience
 * booleans (which are derived, not authoritative).
 */
export interface BattleSnapshot {
  battle_id: string;
  status: BattleStateResponse["status"];
  mode: BattleStateResponse["mode"];
  turn_count: number;
  winner: BattleStateResponse["winner"];
  player_idx: number;
  opponent_idx: number;
  player_team: TeamEntryInput[];
  opponent_team: TeamEntryInput[];
  /** Ordered events recorded so far (for replay + restoration). */
  events: BattleEvent[];
  /** Highest sequence already assigned (`-1` if none). */
  last_sequence: number;
  /** Optional serialized field conditions (weather, terrain, rooms, screens). */
  environment?: Record<string, unknown>;
}

/**
 * Explicit runtime phase. The runtime is a small state machine; every
 * transition is deliberate and observable by the UI.
 */
export type RuntimePhase =
  | "idle" // no battle loaded
  | "ready" // loaded, awaiting a command
  | "resolving" // a turn is executing (engine running)
  | "finished"; // a winner/draw was decided

/**
 * Battle engine (implemented in Phase 3). It is the only place battle rules
 * live in the browser. It takes a command in, and produces an ordered list of
 * `BattleEvent`s out — it never talks to React or the DOM directly.
 */
export interface BattleEngine {
  /** Load a snapshot (fresh battle or a restored one). */
  load(snapshot: BattleSnapshot): void;
  /** Execute a player command and return the ordered events it produced. */
  execute(command: PlayerCommand): BattleEvent[];
  /** Return the current serializable snapshot for persistence/restoration. */
  snapshot(): BattleSnapshot;
  /** Restore a previous snapshot (restarts from that point). */
  restore(snapshot: BattleSnapshot): void;
}

/**
 * Battle runtime: orchestrates the engine with the animation runtime. It owns
 * the explicit phase, forwards commands to the engine, and feeds the resulting
 * events to the animation runtime. It never recomputes battle rules itself.
 */
export interface BattleRuntime {
  readonly phase: RuntimePhase;
  /** Load a battle (fresh or restored) and become `ready`. */
  load(snapshot: BattleSnapshot): void;
  /** Submit a command; runs the engine and transitions to `resolving`, then
   * back to `ready`/`finished` once the events have been handed to animation. */
  dispatch(command: PlayerCommand): Promise<void>;
  /** Current snapshot (for saving / restoring). */
  snapshot(): BattleSnapshot;
  /** Restore a previous snapshot. */
  restore(snapshot: BattleSnapshot): void;
}

/**
 * Animation runtime: consumes ordered battle events and drives presentation.
 * This is satisfied today by the existing PlaybackController + Animation
 * executor suite (see `../playback` and `../presentation`). It must never
 * mutate battle state, only consume events.
 */
export interface AnimationRuntime {
  /** Feed events in order; the runtime dedupes and plays them. */
  enqueue(events: BattleEvent[]): void;
  /** Fast-forward through any queued events (skip only visual pacing). */
  fastForward(): void;
  /** Reset the animation runtime (e.g. on restore). */
  reset(): void;
}

/** Persistent local game data (teams, settings) — Phase 4 (IndexedDB). */
export interface PersistentGameData {
  /** Saved teams, keyed by a client-generated id. */
  teams: TeamEntryInput[][];
  /** Theme / language preference (already in localStorage; formalized here). */
  settings: { theme: string; language: string };
}
