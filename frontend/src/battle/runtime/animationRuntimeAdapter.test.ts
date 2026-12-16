// Phase 2 conformance: the existing PlaybackController satisfies the
// AnimationRuntime contract (ordered processing, queue, completion, skip,
// fast-forward, error recovery, dedupe, restore).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createPlaybackController } from "../playback/PlaybackController";
import { createAnimationRuntime } from "./animationRuntimeAdapter";
import type { BattleEvent } from "../../types";

function ev(sequence: number): BattleEvent {
  return {
    type: "damage",
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: `e${sequence}`,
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

const fixed = () => 100;

describe("AnimationRuntime conformance (PlaybackController)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("processes events in monotonic order", () => {
    const seen: number[] = [];
    const controller = createPlaybackController(fixed, {
      onAdvance: (e) => seen.push(e.sequence),
      onComplete: () => {},
    });
    const rt = createAnimationRuntime(controller);
    rt.enqueue([ev(3), ev(1), ev(2)]);
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([1, 2, 3]);
  });

  it("dedupes duplicate events across batches (no double-play)", () => {
    const seen: number[] = [];
    const controller = createPlaybackController(fixed, {
      onAdvance: (e) => seen.push(e.sequence),
      onComplete: () => {},
    });
    const rt = createAnimationRuntime(controller);
    rt.enqueue([ev(1), ev(2)]);
    vi.advanceTimersByTime(1000);
    // A later batch that overlaps (ev2 already played) must skip the overlap.
    rt.enqueue([ev(2), ev(3)]);
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([1, 2, 3]);
  });

  it("fastForward drains without losing events", () => {
    const seen: number[] = [];
    const controller = createPlaybackController(fixed, {
      onAdvance: (e) => seen.push(e.sequence),
      onComplete: () => {},
    });
    const rt = createAnimationRuntime(controller);
    rt.enqueue([ev(1), ev(2), ev(3)]);
    vi.advanceTimersByTime(250);
    rt.fastForward();
    expect(seen).toEqual([1, 2, 3]);
  });

  it("reset clears pending work", () => {
    const seen: number[] = [];
    const controller = createPlaybackController(fixed, {
      onAdvance: (e) => seen.push(e.sequence),
      onComplete: () => {},
    });
    const rt = createAnimationRuntime(controller);
    rt.enqueue([ev(1), ev(2)]);
    vi.advanceTimersByTime(250);
    rt.reset();
    const before = seen.length;
    vi.advanceTimersByTime(5000);
    expect(seen.length).toBe(before);
    expect(controller.state).toBe("idle");
  });

  it("a throwing onAdvance does not block the queue (error recovery)", () => {
    const seen: number[] = [];
    const controller = createPlaybackController(fixed, {
      onAdvance: (e) => {
        if (e.sequence === 2) throw new Error("boom");
        seen.push(e.sequence);
      },
      onComplete: () => {},
    });
    const rt = createAnimationRuntime(controller);
    rt.enqueue([ev(1), ev(2), ev(3)]);
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([1, 3]);
    expect(controller.state).toBe("completed");
  });
});
