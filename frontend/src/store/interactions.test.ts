import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearConfirm,
  confirmAction,
  CONFIRM_EXIT_MS,
  getConfirmSnapshot,
  settleConfirm,
  subscribeConfirm,
} from "./confirm";
import {
  clearToasts,
  dismissToast,
  getToastsSnapshot,
  subscribeToasts,
  toast,
  TOAST_DEFAULT_MS,
  TOAST_EXIT_MS,
  TOAST_MAX,
} from "./toast";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  clearToasts();
  clearConfirm();
  vi.useRealTimers();
});

describe("toast store", () => {
  it("normalizes string and option input with the reference defaults", () => {
    const id = toast("Saved");
    const entry = getToastsSnapshot()[0];
    expect(id).toBe(entry.id);
    expect(entry).toMatchObject({
      title: "Saved",
      kind: "info",
      duration: TOAST_DEFAULT_MS,
      actions: [],
      leaving: false,
    });

    toast({
      title: "Team imported",
      description: "Six Pokémon ready",
      kind: "success",
      duration: 0,
      actions: [{ label: "Undo" }],
    });
    expect(getToastsSnapshot()[1]).toMatchObject({
      kind: "success",
      duration: 0,
      actions: [{ label: "Undo" }],
    });
  });

  it("dismisses immediately with a leaving flag, then removes after the exit", () => {
    const id = toast("Saved");
    const listener = vi.fn();
    const unsubscribe = subscribeToasts(listener);

    dismissToast(id);
    expect(getToastsSnapshot()[0].leaving).toBe(true);
    expect(getToastsSnapshot()).toHaveLength(1);
    expect(listener).toHaveBeenCalled();

    vi.advanceTimersByTime(TOAST_EXIT_MS - 1);
    expect(getToastsSnapshot()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(getToastsSnapshot()).toHaveLength(0);
    unsubscribe();
  });

  it("ignores a second dismiss so the removal timer is not restarted", () => {
    const id = toast("Saved");
    dismissToast(id);
    vi.advanceTimersByTime(TOAST_EXIT_MS - 40);
    dismissToast(id);
    vi.advanceTimersByTime(40);
    expect(getToastsSnapshot()).toHaveLength(0);
  });

  it("keeps at most four live toasts and evicts the oldest", () => {
    const ids = Array.from({ length: TOAST_MAX + 1 }, (_, index) => toast(`Toast ${index}`));
    const entries = getToastsSnapshot();
    expect(entries).toHaveLength(TOAST_MAX + 1);
    expect(entries[0]).toMatchObject({ id: ids[0], leaving: true });
    expect(entries.slice(1).every((entry) => !entry.leaving)).toBe(true);

    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(getToastsSnapshot().map((entry) => entry.id)).toEqual(ids.slice(1));
  });

  it("clear cancels pending exits and notifies once when there was content", () => {
    toast("Saved");
    dismissToast(getToastsSnapshot()[0].id);
    const listener = vi.fn();
    const unsubscribe = subscribeToasts(listener);
    clearToasts();
    expect(getToastsSnapshot()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    clearToasts();
    expect(listener).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(getToastsSnapshot()).toEqual([]);
    unsubscribe();
  });
});

describe("confirm store", () => {
  it("resolves true only on accept and holds the leaving state through the exit", async () => {
    const answer = confirmAction({ title: "Delete team?", tone: "danger", confirmLabel: "Delete" });
    const state = getConfirmSnapshot();
    expect(state?.phase).toBe("open");
    expect(state?.options).toMatchObject({ title: "Delete team?", tone: "danger", confirmLabel: "Delete" });

    settleConfirm(true);
    await expect(answer).resolves.toBe(true);
    expect(getConfirmSnapshot()?.phase).toBe("leaving");
    settleConfirm(false);
    await expect(answer).resolves.toBe(true);

    vi.advanceTimersByTime(CONFIRM_EXIT_MS - 1);
    expect(getConfirmSnapshot()?.phase).toBe("leaving");
    vi.advanceTimersByTime(1);
    expect(getConfirmSnapshot()).toBeNull();
  });

  it("resolves the previous request false when a new one replaces it", async () => {
    const first = confirmAction({ title: "First" });
    const second = confirmAction({ title: "Second" });
    await expect(first).resolves.toBe(false);
    expect(getConfirmSnapshot()?.options.title).toBe("Second");
    settleConfirm(false);
    await expect(second).resolves.toBe(false);
  });

  it("clear resolves an open request false and stops any exit timer", async () => {
    const answer = confirmAction({ title: "Delete team?" });
    const listener = vi.fn();
    const unsubscribe = subscribeConfirm(listener);
    clearConfirm();
    await expect(answer).resolves.toBe(false);
    expect(getConfirmSnapshot()).toBeNull();
    vi.advanceTimersByTime(CONFIRM_EXIT_MS);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
