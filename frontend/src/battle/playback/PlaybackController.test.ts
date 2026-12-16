import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createPlaybackController } from "./PlaybackController";
import { mergeEvents, maxSequence } from "./EventScheduler";
import type { BattleEvent } from "../../types";

function ev(sequence: number, type = "damage"): BattleEvent {
  return {
    type,
    actor: null,
    target: null,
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

describe("EventScheduler.mergeEvents", () => {
  it("orders by sequence and dedupes", () => {
    const out = mergeEvents([ev(1), ev(2)], [ev(3), ev(2), ev(0)]);
    expect(out.map((e) => e.sequence)).toEqual([0, 1, 2, 3]);
  });

  it("returns existing unchanged when nothing is new", () => {
    const existing = [ev(1), ev(2)];
    expect(mergeEvents(existing, [ev(2)])).toBe(existing);
  });

  it("maxSequence returns the highest or fallback", () => {
    expect(maxSequence([], -1)).toBe(-1);
    expect(maxSequence([ev(2), ev(5), ev(3)], 0)).toBe(5);
  });
});

// Fixed-duration source so no real timers are needed for the fast paths; for
// the timed paths we use vi.useFakeTimers.
const fixedDuration = () => 100;

function makeHarness() {
  const advanced: number[] = [];
  let completed = 0;
  const states: string[] = [];
  const controller = createPlaybackController(fixedDuration, {
    onAdvance: (e) => advanced.push(e.sequence),
    onComplete: () => completed++,
    onStateChange: (s) => states.push(s),
  });
  return { controller, advanced, completed: () => completed, states };
}

describe("PlaybackController", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("plays events in sequence order in normal mode", () => {
    const { controller, advanced, completed } = makeHarness();
    controller.play([ev(3), ev(1), ev(2)], "normal");
    vi.advanceTimersByTime(1000);
    expect(advanced).toEqual([1, 2, 3]);
    expect(completed()).toBe(1);
    expect(controller.state).toBe("completed");
  });

  it("does not play duplicate events twice", () => {
    const { controller, advanced } = makeHarness();
    // enqueue dedupes against what's already queued; play() with no events
    // begins playing the accumulated queue.
    controller.enqueue([ev(1), ev(2)]);
    controller.enqueue([ev(2), ev(3)]);
    expect(controller.remaining).toBe(3); // 1, 2, 3 (2 deduped)
    controller.play([ev(1), ev(2), ev(3)], "normal");
    vi.advanceTimersByTime(1000);
    expect(advanced).toEqual([1, 2, 3]);
  });

  it("fast mode applies every event immediately (no state loss)", () => {
    const { controller, advanced, completed } = makeHarness();
    controller.play([ev(1), ev(2), ev(3)], "fast");
    expect(advanced).toEqual([1, 2, 3]);
    expect(completed()).toBe(1);
    expect(controller.state).toBe("completed");
  });

  it("pause then resume continues where it stopped", () => {
    const { controller, advanced, completed } = makeHarness();
    controller.play([ev(1), ev(2), ev(3)], "normal");
    vi.advanceTimersByTime(250); // first step fires
    expect(advanced).toEqual([1]);
    controller.pause();
    vi.advanceTimersByTime(1000);
    expect(advanced).toEqual([1]); // paused, nothing advances
    controller.resume();
    vi.advanceTimersByTime(1000);
    expect(advanced).toEqual([1, 2, 3]);
    expect(completed()).toBe(1);
  });

  it("skip completes the current step immediately", () => {
    const { controller, advanced } = makeHarness();
    controller.play([ev(1), ev(2), ev(3)], "normal");
    vi.advanceTimersByTime(250); // first step (ev1) shown
    expect(advanced).toEqual([1]);
    controller.skip(); // skip ev2's wait
    vi.advanceTimersByTime(1000);
    expect(advanced).toEqual([1, 2, 3]);
  });

  it("fastForward drains the remaining queue", () => {
    const { controller, advanced, completed } = makeHarness();
    controller.play([ev(1), ev(2), ev(3)], "normal");
    vi.advanceTimersByTime(250); // ev1 shown
    controller.fastForward();
    expect(advanced).toEqual([1, 2, 3]);
    expect(completed()).toBe(1);
  });

  it("cancel stops pending work and clears the queue", () => {
    const { controller, advanced } = makeHarness();
    controller.play([ev(1), ev(2), ev(3)], "normal");
    vi.advanceTimersByTime(250);
    controller.cancel();
    const before = advanced.length;
    vi.advanceTimersByTime(5000);
    expect(advanced.length).toBe(before); // nothing more advances
    expect(controller.state).toBe("cancelled");
    expect(controller.remaining).toBe(0);
  });

  it("reset clears state for a new battle session", () => {
    const { controller, advanced } = makeHarness();
    controller.play([ev(1), ev(2)], "normal");
    vi.advanceTimersByTime(1000);
    controller.reset();
    expect(controller.state).toBe("idle");
    expect(controller.remaining).toBe(0);
    controller.play([ev(10)], "fast");
    expect(advanced).toContain(10);
  });

  it("a throwing onAdvance does not block the queue", () => {
    let calls = 0;
    const advanced: number[] = [];
    const controller = createPlaybackController(fixedDuration, {
      onAdvance: (e) => {
        calls++;
        if (e.sequence === 2) throw new Error("boom");
        advanced.push(e.sequence);
      },
      onComplete: () => {},
    });
    controller.play([ev(1), ev(2), ev(3)], "normal");
    vi.advanceTimersByTime(1000);
    expect(calls).toBe(3); // all three attempted
    expect(advanced).toEqual([1, 3]); // 2 threw but 3 still played
    expect(controller.state).toBe("completed");
  });
});
