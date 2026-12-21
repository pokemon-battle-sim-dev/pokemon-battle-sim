// The palette change opens as a circular reveal from the control the trainer
// pressed. Falls back to an instant switch when View Transitions or motion are
// unavailable, so the theme itself never depends on the animation.

import { flushSync } from "react-dom";

export interface RevealOrigin {
  x: number;
  y: number;
}

interface ViewTransition {
  finished: Promise<void>;
}

type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => ViewTransition;
};

/** Centre of the pressed control; a keyboard activation has no pointer to use. */
export function originFromEvent(event: {
  currentTarget: Element;
  clientX?: number;
  clientY?: number;
}): RevealOrigin | null {
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX ?? 0;
  const y = event.clientY ?? 0;
  const pointerInside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  const point = pointerInside ? { x, y } : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
}

/** Radius that reaches the furthest viewport corner from the origin. */
export function revealRadius(x: number, y: number, width: number, height: number): number {
  return Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
}

export function runThemeTransition(apply: () => void, origin: RevealOrigin | null): void {
  if (typeof document === "undefined") {
    apply();
    return;
  }

  const doc = document as TransitionDocument;
  const reduceMotion =
    typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!origin || reduceMotion || typeof doc.startViewTransition !== "function") {
    apply();
    return;
  }

  const root = document.documentElement;
  const width = root.clientWidth || window.innerWidth;
  const height = root.clientHeight || window.innerHeight;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    root.removeAttribute("data-theme-transition");
    root.style.removeProperty("--theme-reveal-x");
    root.style.removeProperty("--theme-reveal-y");
    root.style.removeProperty("--theme-reveal-radius");
  };

  try {
    root.style.setProperty("--theme-reveal-x", `${origin.x}px`);
    root.style.setProperty("--theme-reveal-y", `${origin.y}px`);
    root.style.setProperty("--theme-reveal-radius", `${revealRadius(origin.x, origin.y, width, height)}px`);
    root.setAttribute("data-theme-transition", "");
    const transition = doc.startViewTransition(() => {
      flushSync(apply);
    });
    transition.finished.finally(cleanup);
  } catch {
    cleanup();
    apply();
  }
}
