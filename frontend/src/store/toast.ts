import { useSyncExternalStore } from "react";

export type ToastKind = "success" | "error" | "warning" | "info";

export interface ToastAction {
  label: string;
  onClick?: () => void;
  tone?: "primary" | "ghost";
  /** Keep the toast open after the action runs. */
  keepOpen?: boolean;
}

export interface ToastOptions {
  title: string;
  description?: string;
  kind?: ToastKind;
  /** Milliseconds before auto-dismiss. Use 0 to keep the toast until dismissed. */
  duration?: number;
  actions?: ToastAction[];
}

export interface ToastEntry {
  id: string;
  title: string;
  description?: string;
  kind: ToastKind;
  duration: number;
  actions: ToastAction[];
  leaving: boolean;
}

/** Must outlast the exit transition in styles/interactions.css. */
export const TOAST_EXIT_MS = 260;
export const TOAST_DEFAULT_MS = 5000;
export const TOAST_MAX = 4;

let entries: ToastEntry[] = [];
let sequence = 0;
const listeners = new Set<() => void>();
const removalTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emit() {
  for (const listener of listeners) listener();
}

function scheduleRemoval(id: string) {
  const existing = removalTimers.get(id);
  if (existing) clearTimeout(existing);
  removalTimers.set(
    id,
    setTimeout(() => {
      removalTimers.delete(id);
      entries = entries.filter((entry) => entry.id !== id);
      emit();
    }, TOAST_EXIT_MS)
  );
}

function markLeaving(id: string) {
  const target = entries.find((entry) => entry.id === id);
  if (!target || target.leaving) return;
  entries = entries.map((entry) => (entry.id === id ? { ...entry, leaving: true } : entry));
  emit();
  scheduleRemoval(id);
}

/**
 * Show a toast. Accepts either a message string or full options. At most four
 * are live at once: the oldest one leaves to make room for the new toast.
 */
export function toast(input: ToastOptions | string): string {
  const options: ToastOptions = typeof input === "string" ? { title: input } : input;
  const live = entries.filter((entry) => !entry.leaving);
  if (live.length >= TOAST_MAX) markLeaving(live[0].id);
  sequence += 1;
  const id = `toast-${sequence}`;
  const duration =
    typeof options.duration === "number" && Number.isFinite(options.duration)
      ? Math.max(0, options.duration)
      : TOAST_DEFAULT_MS;
  entries = [
    ...entries,
    {
      id,
      title: options.title,
      description: options.description,
      kind: options.kind ?? "info",
      duration,
      actions: options.actions ?? [],
      leaving: false,
    },
  ];
  emit();
  return id;
}

export function dismissToast(id: string): void {
  markLeaving(id);
}

/** Test and navigation cleanup: drop every toast and pending exit timer. */
export function clearToasts(): void {
  for (const timer of removalTimers.values()) clearTimeout(timer);
  removalTimers.clear();
  if (entries.length === 0) return;
  entries = [];
  emit();
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToastsSnapshot(): ToastEntry[] {
  return entries;
}

export function useToasts(): ToastEntry[] {
  return useSyncExternalStore(subscribeToasts, getToastsSnapshot, getToastsSnapshot);
}
