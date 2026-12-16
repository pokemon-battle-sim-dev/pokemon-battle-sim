// Sprite animation executor (Layer C — presentation).
//
// Runs one-shot battle effects on the two stage sprite elements via the Web
// Animations API, returning a Promise that resolves when the effect finishes
// (or is cancelled). This replaces the old "React key remount" trigger, which
// remounted the sprite <img> on every event and caused ghosting / residual
// sprites. Element identity stays stable across events; only the running
// animation is replaced.

import { eventDuration, DEFAULT_EVENT_DURATION } from "../eventDurations";

export type SpriteEffect =
  | "attack-physical"
  | "attack-special"
  | "attack-status"
  | "hit"
  | "faint"
  | "enter"
  | "transform"
  | "idle"
  | "none";

export interface SpriteAnimation {
  /** Web Animations API effects, or null when the effect has no motion. */
  keyframes: Keyframe[] | null;
  options: KeyframeAnimationOptions;
  /** Whether the end state should persist (e.g. faint stays hidden). */
  fill: "none" | "forwards";
}

const EASE = "ease";
const IN_OUT = "ease-in-out";

interface SpriteTargets {
  enemy: HTMLElement | null;
  player: HTMLElement | null;
}

/** Keyframes for each effect, built relative to the current position. */
export function keyframesFor(
  effect: SpriteEffect,
  attackColor: string | null,
  direction: 1 | -1
): SpriteAnimation {
  const d = direction;
  switch (effect) {
    case "hit":
      return {
        keyframes: [
          { transform: "translateX(0)", filter: "brightness(1)" },
          { transform: `translateX(${18 * d}px)`, filter: "brightness(3) saturate(0.2)", offset: 0.2 },
          { transform: `translateX(${-6 * d}px)`, filter: "brightness(2.2) saturate(0.4)", offset: 0.6 },
          { transform: "translateX(0)", filter: "brightness(1)" },
        ],
        options: { duration: eventDuration("damage") * 1000, easing: EASE },
        fill: "none",
      };
    case "attack-physical":
      return {
        keyframes: [
          { transform: "translate(0, 0)" },
          { transform: `translate(${24 * d}px, -8px)`, offset: 0.4 },
          { transform: "translate(0, 0)" },
        ],
        options: { duration: eventDuration("move_hit") * 1000, easing: IN_OUT },
        fill: "none",
      };
    case "attack-special": {
      const glow = attackColor ?? "#8ac";
      return {
        keyframes: [
          { transform: "translateX(0) scale(1)", filter: "brightness(1)" },
          { transform: "translateX(0) scale(0.92)", filter: `brightness(1.4) drop-shadow(0 0 8px ${glow})`, offset: 0.3 },
          { transform: `translateX(${16 * d}px) scale(1.04)`, filter: `brightness(1.8) drop-shadow(0 0 22px ${glow})`, offset: 0.6 },
          { transform: "translateX(0) scale(1)", filter: "brightness(1)" },
        ],
        options: { duration: eventDuration("move_hit") * 1000, easing: EASE },
        fill: "none",
      };
    }
    case "attack-status":
      return {
        keyframes: [
          { transform: "translateY(0) scale(1)", opacity: 1 },
          { transform: "translateY(-10px) scale(1.06)", opacity: 0.85, offset: 0.5 },
          { transform: "translateY(0) scale(1)", opacity: 1 },
        ],
        options: { duration: eventDuration("move_hit") * 1000, easing: EASE },
        fill: "none",
      };
    case "transform":
      // Ditto -> target: a brief shrink + white flash + re-expand, mirroring the
      // old transformMorph CSS keyframes.
      return {
        keyframes: [
          { transform: "scale(1)", filter: "brightness(1)" },
          { transform: "scale(0.7)", filter: "brightness(2.6) saturate(0.15)", offset: 0.18 },
          { transform: "scale(1.14)", filter: "brightness(1.7)", offset: 0.42 },
          { transform: "scale(0.97)", filter: "brightness(1.12)", offset: 0.7 },
          { transform: "scale(1)", filter: "brightness(1)" },
        ],
        options: { duration: 900, easing: EASE },
        fill: "none",
      };
    case "faint":
      // The container drops + shrinks + greys out; the inner <img> fades out via
      // the persistent .fainted class (opacity transition), so the persistent
      // hidden state does not depend on a forwards fill that can be cleared.
      return {
        keyframes: [
          { transform: "translateY(0) scale(1)" },
          { transform: "translateY(14px) scale(0.92)", offset: 0.55 },
          { transform: "translateY(46px) scale(0.6)" },
        ],
        options: { duration: eventDuration("faint") * 1000, easing: EASE },
        fill: "none",
      };
    case "enter":
      // The container rises; the inner <img> fades in via the .fainted class
      // removal (opacity transition on switch-in).
      return {
        keyframes: [
          { transform: "translateY(36px) scale(0.82)" },
          { transform: "translateY(-4px) scale(1.03)", offset: 0.6 },
          { transform: "translateY(0) scale(1)" },
        ],
        options: { duration: eventDuration("switch_in") * 1000, easing: "ease-out" },
        fill: "none",
      };
    case "idle":
    case "none":
    default:
      return { keyframes: null, options: { duration: 0 }, fill: "none" };
  }
}

/**
 * Run a one-shot effect on a sprite element, cancelling any effect already
 * running on it. Resolves when the animation finishes, is cancelled, or the
 * duration elapses (guarding against a stuck animation).
 *
 * Respects `prefers-reduced-motion`: motion effects are skipped entirely
 * (resolving immediately) but the persistent state (e.g. faint) is unaffected.
 */
export function runSpriteAnimation(
  el: HTMLElement | null,
  effect: SpriteEffect,
  attackColor: string | null = null,
  direction: 1 | -1 = 1
): Promise<void> {
  if (!el || effect === "none" || effect === "idle") {
    return Promise.resolve();
  }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return Promise.resolve();
  }
  const { keyframes, options, fill } = keyframesFor(effect, attackColor, direction);
  if (!keyframes) {
    return Promise.resolve();
  }
  const anim = el.animate(keyframes, { ...options, fill });
  const durationMs =
    typeof options.duration === "number" ? options.duration : DEFAULT_EVENT_DURATION * 1000;
  return new Promise<void>((resolve) => {
    let done = false;
    let guard: number | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (guard !== null) window.clearTimeout(guard);
      resolve();
    };
    anim.addEventListener("finish", finish, { once: true });
    anim.addEventListener("cancel", finish, { once: true });
    // Failsafe: never block the queue on a stalled animation.
    guard = window.setTimeout(finish, durationMs + 200);
    anim.finished.catch(() => {}); // swallow rejection from a cancelled animation
  });
}
