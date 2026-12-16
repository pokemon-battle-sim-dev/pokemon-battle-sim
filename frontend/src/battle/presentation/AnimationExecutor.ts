// Animation executor (Layer C — presentation).
//
// Runs AnimationTasks and reports completion. It is independent of playback
// scheduling and battle state. It guarantees:
//   - a missing task / element / motion never rejects or blocks,
//   - a task can be cancelled mid-run,
//   - completion is reported exactly once (finish, cancel, or failsafe timer).

import type { BattleEvent } from "../../types";
import { DEFAULT_EVENT_DURATION } from "../eventDurations";
import {
  keyframesFor,
  type SpriteEffect,
  type SpriteAnimation,
} from "../animations/spriteAnimations";
import type { AnimationContext, AnimationTask } from "./AnimationContext";

/** Create a runnable task for a single event/effect (used by the executor). */
export function createTask(
  event: BattleEvent,
  effect: SpriteEffect,
  duration: number
): AnimationTask {
  return {
    id: `anim-${event.sequence}-${effect}`,
    event,
    effect,
    duration,
    execute(context: AnimationContext) {
      return runEffect(context.element, effect, context.direction, context.attackColor);
    },
    cancel() {
      // Noop here; cancellation is handled per-run via the returned promise's
      // listeners and the per-element animation. Kept for interface parity.
    },
  };
}

interface RunOptions {
  element: HTMLElement | null;
  effect: SpriteEffect;
  direction: 1 | -1;
  attackColor: string | null;
  /** Override the duration (ms); falls back to the effect's own duration. */
  duration?: number;
}

/** Run a single effect (Web Animations API) with a reliable completion signal. */
function runEffect(
  element: HTMLElement | null,
  effect: SpriteEffect,
  direction: 1 | -1,
  attackColor: string | null
): Promise<void> {
  if (!element || effect === "none" || effect === "idle") {
    return Promise.resolve();
  }
  if (typeof window === "undefined") {
    return Promise.resolve();
  }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return Promise.resolve();
  }

  const { keyframes, options, fill } = keyframesFor(effect, attackColor, direction);
  if (!keyframes) {
    return Promise.resolve();
  }

  const animation = element.animate(keyframes, { ...options, fill });
  const durationMs =
    typeof options.duration === "number" ? options.duration : DEFAULT_EVENT_DURATION * 1000;

  return new Promise<void>((resolve) => {
    let done = false;
    let guard: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (guard !== null) clearTimeout(guard);
      resolve();
    };
    animation.addEventListener("finish", finish, { once: true });
    animation.addEventListener("cancel", finish, { once: true });
    // Failsafe: never block on a stalled animation.
    guard = setTimeout(finish, durationMs + 200);
    animation.finished.catch(() => {}); // swallow a cancellation rejection
  });
}

export interface AnimationExecutor {
  /** Run a task and resolve when it completes/skips; never rejects. */
  run(task: AnimationTask, context: AnimationContext): Promise<void>;
  /** Cancel a running task's pending animation on the given element. */
  cancelTask(element: HTMLElement | null): void;
}

/**
 * Create an executor. `run` guarantees resolution (including on missing
 * definitions), and `cancelTask` clears any running animation on an element.
 */
export function createAnimationExecutor(): AnimationExecutor {
  return {
    async run(task: AnimationTask, context: AnimationContext): Promise<void> {
      try {
        await task.execute(context);
      } catch {
        // A task that throws must not break the caller's flow.
      }
    },
    cancelTask(element: HTMLElement | null): void {
      if (!element || typeof element.getAnimations !== "function") return;
      for (const anim of element.getAnimations()) {
        try {
          anim.cancel();
        } catch {
          // ignore — already cancelled or not cancellable
        }
      }
    },
  };
}

// Re-export the keyframes type for consumers that need it.
export type { SpriteAnimation };
