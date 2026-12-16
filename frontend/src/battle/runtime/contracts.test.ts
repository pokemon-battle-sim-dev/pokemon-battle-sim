// Contract invariant tests for the browser-local battle runtime.
//
// These do not test a real engine (that arrives in Phase 3). They pin down the
// *invariants* any engine/runtime must uphold, using a minimal reference
// implementation, so that when the TypeScript engine lands it must satisfy the
// same guarantees: deterministic ordered events, stable monotonic sequences,
// snapshot round-trip, explicit phase transitions, and animation never mutating
// battle state.

import { describe, it, expect } from "vitest";
import type {
  BattleEngine,
  BattleRuntime,
  AnimationRuntime,
  BattleSnapshot,
  PlayerCommand,
  RuntimePhase,
} from "./contracts";
import type { BattleEvent, BattleStateResponse, TeamEntryInput } from "../../types";

// --- minimal reference implementations -------------------------------------

function makeEvent(sequence: number, type = "move_hit"): BattleEvent {
  return {
    type,
    actor: "player",
    target: "opponent",
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: `event ${sequence}`,
    hp_player: null,
    hp_opponent: null,
    max_hp_player: null,
    max_hp_opponent: null,
    name_player: null,
    name_opponent: null,
    species_player: null,
    species_opponent: null,
    stat_player: null,
    stat_opponent: null,
    status_player: null,
    status_opponent: null,
    volatile_status_player: null,
    volatile_status_opponent: null,
    substitute_hp_player: null,
    substitute_hp_opponent: null,
    sequence,
    turn: 0,
  };
}

function makeSnapshot(overrides: Partial<BattleSnapshot> = {}): BattleSnapshot {
  return {
    battle_id: "b-1",
    status: "waiting_for_action" as BattleStateResponse["status"],
    mode: "normal",
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: [],
    opponent_team: [],
    events: [],
    last_sequence: -1,
    ...overrides,
  };
}

class ReferenceEngine implements BattleEngine {
  private snapshotState!: BattleSnapshot;
  private nextSeq = 0;
  load(snapshot: BattleSnapshot) {
    this.snapshotState = structuredClone(snapshot);
    this.nextSeq = snapshot.last_sequence + 1;
  }
  execute(command: PlayerCommand): BattleEvent[] {
    const ev = makeEvent(this.nextSeq);
    ev.turn = this.snapshotState.turn_count + 1;
    this.nextSeq += 1;
    this.snapshotState.events = [...this.snapshotState.events, ev];
    this.snapshotState.last_sequence = ev.sequence;
    return [ev];
  }
  snapshot(): BattleSnapshot {
    return structuredClone(this.snapshotState);
  }
  restore(snapshot: BattleSnapshot) {
    this.snapshotState = structuredClone(snapshot);
    this.nextSeq = snapshot.last_sequence + 1;
  }
}

interface PhaseLogEntry {
  from: RuntimePhase;
  to: RuntimePhase;
}

class ReferenceRuntime implements BattleRuntime {
  phase: RuntimePhase = "idle";
  private engine: BattleEngine;
  private animator: AnimationRuntime;
  private log: PhaseLogEntry[] = [];

  constructor(engine: BattleEngine, animator: AnimationRuntime) {
    this.engine = engine;
    this.animator = animator;
  }

  private transition(to: RuntimePhase) {
    this.log.push({ from: this.phase, to });
    this.phase = to;
  }

  load(snapshot: BattleSnapshot) {
    this.engine.load(snapshot);
    this.transition("ready");
  }
  async dispatch(command: PlayerCommand) {
    this.transition("resolving");
    const events = this.engine.execute(command);
    this.animator.enqueue(events);
    this.transition(events.length > 0 ? "ready" : "finished");
  }
  snapshot() {
    return this.engine.snapshot();
  }
  restore(snapshot: BattleSnapshot) {
    this.engine.restore(snapshot);
    this.animator.reset();
    this.transition("ready");
  }
  transitions() {
    return this.log;
  }
}

class ReferenceAnimator implements AnimationRuntime {
  consumed: BattleEvent[] = [];
  enqueue(events: BattleEvent[]) {
    // Dedupe by sequence (duplicate-event prevention invariant).
    const seen = new Set(this.consumed.map((e) => e.sequence));
    this.consumed.push(...events.filter((e) => !seen.has(e.sequence)));
  }
  fastForward() {
    // visual skip only — no state change
  }
  reset() {
    this.consumed = [];
  }
}

// --- tests -----------------------------------------------------------------

describe("BattleRuntime contract invariants", () => {
  it("produces deterministic, monotonic sequences", () => {
    const engine = new ReferenceEngine();
    engine.load(makeSnapshot());
    const e1 = engine.execute({ kind: "move", moveIndex: 0 });
    const e2 = engine.execute({ kind: "move", moveIndex: 1 });
    expect([e1[0].sequence, e2[0].sequence]).toEqual([0, 1]);
  });

  it("snapshot round-trips losslessly via structuredClone-safe restore", () => {
    const engine = new ReferenceEngine();
    engine.load(makeSnapshot());
    engine.execute({ kind: "move", moveIndex: 0 });
    const snap = engine.snapshot();
    const engine2 = new ReferenceEngine();
    engine2.load(snap);
    expect(engine2.snapshot()).toEqual(snap);
  });

  it("restore resets the sequence cursor to the snapshot point", () => {
    const engine = new ReferenceEngine();
    engine.load(makeSnapshot());
    engine.execute({ kind: "move", moveIndex: 0 }); // seq 0
    const snap = engine.snapshot(); // last_sequence 0
    engine.restore(snap);
    const again = engine.execute({ kind: "move", moveIndex: 1 }); // seq 1 again
    expect(again[0].sequence).toBe(1);
  });

  it("transitions phase explicitly and observably", async () => {
    const engine = new ReferenceEngine();
    const animator = new ReferenceAnimator();
    const runtime = new ReferenceRuntime(engine, animator);
    runtime.load(makeSnapshot());
    await runtime.dispatch({ kind: "move", moveIndex: 0 });
    expect(runtime.transitions()).toEqual([
      { from: "idle", to: "ready" },
      { from: "ready", to: "resolving" },
      { from: "resolving", to: "ready" },
    ]);
    expect(runtime.phase).toBe("ready");
  });

  it("animation runtime dedupes duplicate events (no double-play)", () => {
    const animator = new ReferenceAnimator();
    const ev = makeEvent(0);
    animator.enqueue([ev]);
    animator.enqueue([ev, makeEvent(1)]);
    expect(animator.consumed.map((e) => e.sequence)).toEqual([0, 1]);
  });

  it("animation runtime never mutates battle state (consumes only)", () => {
    const engine = new ReferenceEngine();
    const animator = new ReferenceAnimator();
    engine.load(makeSnapshot());
    const before = engine.snapshot();
    animator.enqueue(engine.execute({ kind: "move", moveIndex: 0 }));
    // The animator holds its own copy; the engine snapshot is driven only by
    // execute(), never by the animator.
    expect(engine.snapshot().events.map((e) => e.sequence)).toEqual([0]);
    expect(before.events).toHaveLength(0);
  });

  it("fastForward changes no battle state", () => {
    const animator = new ReferenceAnimator();
    animator.enqueue([makeEvent(0), makeEvent(1)]);
    const len = animator.consumed.length;
    animator.fastForward();
    expect(animator.consumed.length).toBe(len);
  });
});
