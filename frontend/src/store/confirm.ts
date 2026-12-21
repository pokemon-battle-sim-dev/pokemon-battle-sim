import { useSyncExternalStore } from "react";

export type ConfirmTone = "primary" | "danger";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
}

export interface ConfirmState {
  key: number;
  options: ConfirmOptions;
  phase: "open" | "leaving";
}

/** Must match the exit animation on .confirm-scrim.is-exiting in interactions.css. */
export const CONFIRM_EXIT_MS = 160;

let state: ConfirmState | null = null;
let sequence = 0;
let resolver: ((confirmed: boolean) => void) | null = null;
let exitTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/**
 * Ask for confirmation before an irreversible action. Resolves true only when
 * the trainer accepts; Escape, the scrim and drag-to-dismiss resolve false.
 * Never use window.confirm in product code.
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (exitTimer) {
    clearTimeout(exitTimer);
    exitTimer = null;
  }
  if (resolver) {
    const previous = resolver;
    resolver = null;
    previous(false);
  }
  sequence += 1;
  state = { key: sequence, options, phase: "open" };
  emit();
  return new Promise<boolean>((resolve) => {
    resolver = resolve;
  });
}

/** Close the current dialog and resolve its promise once. */
export function settleConfirm(confirmed: boolean): void {
  if (!state || state.phase === "leaving") return;
  const current = resolver;
  resolver = null;
  current?.(confirmed);
  state = { ...state, phase: "leaving" };
  emit();
  if (exitTimer) clearTimeout(exitTimer);
  exitTimer = setTimeout(() => {
    exitTimer = null;
    if (state?.phase === "leaving") {
      state = null;
      emit();
    }
  }, CONFIRM_EXIT_MS);
}

/** Test and navigation cleanup: close any open dialog with a negative answer. */
export function clearConfirm(): void {
  if (exitTimer) {
    clearTimeout(exitTimer);
    exitTimer = null;
  }
  const current = resolver;
  resolver = null;
  current?.(false);
  if (!state) return;
  state = null;
  emit();
}

export function subscribeConfirm(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getConfirmSnapshot(): ConfirmState | null {
  return state;
}

export function useConfirmState(): ConfirmState | null {
  return useSyncExternalStore(subscribeConfirm, getConfirmSnapshot, getConfirmSnapshot);
}
