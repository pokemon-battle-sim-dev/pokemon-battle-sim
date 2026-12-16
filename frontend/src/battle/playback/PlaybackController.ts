// Playback controller (Layer B) — coordinates event timing, independent of
// React and of the battle data layer.
//
// It owns the queue of not-yet-shown events and a small explicit state machine.
// Every step is driven by an injected duration source (so tests can use fixed
// durations or fake timers) and reported through callbacks. It never mutates
// battle state and never computes damage/HP/status.

import type { BattleEvent } from "../../types";
import type {
  DurationSource,
  PlaybackCallbacks,
  PlaybackController,
  PlaybackMode,
  PlaybackState,
} from "./PlaybackTypes";
import { dedupeIncoming } from "./EventScheduler";

const MIN_STEP_MS = 250;

export function createPlaybackController(
  durationSource: DurationSource,
  callbacks: PlaybackCallbacks
): PlaybackController {
  let state: PlaybackState = "idle";
  let queue: BattleEvent[] = [];
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let abortController: AbortController | null = null;
  // Sequences already shown (cross-batch), so an event that arrives again via a
  // later enqueue/play (e.g. an overlapping poll response) is never replayed.
  const playedSequences = new Set<number>();

  const setState = (next: PlaybackState) => {
    state = next;
    callbacks.onStateChange?.(next);
  };

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const abortPending = () => {
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  };

  const failSafeAdvance = (event: BattleEvent) => {
    // A misbehaving effect callback must never stall the queue.
    try {
      callbacks.onAdvance(event);
    } catch {
      // Swallow; playback continues with the next event.
    } finally {
      playedSequences.add(event.sequence);
    }
  };

  /** Drop events whose sequence was already shown (duplicate-event prevention). */
  const unseenOnly = (events: BattleEvent[]): BattleEvent[] =>
    events.filter((e) => !playedSequences.has(e.sequence));

  /** Show one event and schedule the next (normal mode). */
  const step = () => {
    if (state !== "playing") return;
    const event = queue.shift();
    if (!event) {
      clearTimer();
      setState("completed");
      callbacks.onComplete();
      return;
    }
    failSafeAdvance(event);
    if (state !== "playing") return;
    if (queue.length === 0) {
      clearTimer();
      setState("completed");
      callbacks.onComplete();
      return;
    }
    const next = queue[0];
    const gap = Math.max(MIN_STEP_MS, durationSource(next));
    timerId = setTimeout(step, gap);
  };

  const beginPlayback = (mode: PlaybackMode) => {
    if (mode === "fast") {
      // Fast mode: apply every event immediately, then finish. State updates
      // are not skipped — only the visual pacing is.
      clearTimer();
      const events = queue.splice(0);
      for (const ev of events) failSafeAdvance(ev);
      setState("completed");
      callbacks.onComplete();
      return;
    }
    setState("playing");
    timerId = setTimeout(step, MIN_STEP_MS);
  };

  return {
    get state() {
      return state;
    },
    get remaining() {
      return queue.length;
    },

    enqueue(events: BattleEvent[]): void {
      const fresh = dedupeIncoming(queue, unseenOnly(events));
      if (!fresh.length) return;
      queue = [...queue, ...fresh].sort((a, b) => a.sequence - b.sequence);
      if (state === "idle") setState("queued");
    },

    play(events: BattleEvent[], mode: PlaybackMode): void {
      clearTimer();
      abortPending();
      queue = [...unseenOnly(events)].sort((a, b) => a.sequence - b.sequence);
      if (queue.length === 0) {
        setState("completed");
        callbacks.onComplete();
        return;
      }
      beginPlayback(mode);
    },

    pause(): void {
      if (state !== "playing") return;
      clearTimer();
      setState("paused");
    },

    resume(): void {
      if (state !== "paused") return;
      setState("playing");
      timerId = setTimeout(step, MIN_STEP_MS);
    },

    skip(): void {
      // Complete the current visual step immediately: advance the head event
      // (if already visible, the next one) without waiting for its timer.
      if (state !== "playing" && state !== "paused") return;
      clearTimer();
      setState("skipping");
      if (queue.length > 0) {
        const event = queue.shift()!;
        failSafeAdvance(event);
      }
      if (queue.length === 0) {
        setState("completed");
        callbacks.onComplete();
        return;
      }
      setState("playing");
      timerId = setTimeout(step, MIN_STEP_MS);
    },

    fastForward(): void {
      clearTimer();
      const events = queue.splice(0);
      for (const ev of events) failSafeAdvance(ev);
      setState("completed");
      callbacks.onComplete();
    },

    cancel(): void {
      clearTimer();
      abortPending();
      queue = [];
      setState("cancelled");
    },

    reset(): void {
      clearTimer();
      abortPending();
      queue = [];
      playedSequences.clear();
      setState("idle");
    },
  };
}
