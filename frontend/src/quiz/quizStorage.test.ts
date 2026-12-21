import { describe, expect, it } from "vitest";
import { QUIZ_STORAGE_KEY, createEmptyQuizState, type QuizState } from "./quizModel";
import { loadQuizState, saveQuizState, type QuizStorageLike } from "./quizStorage";

class MemoryStorage implements QuizStorageLike {
  values = new Map<string, string>();
  writes = 0;
  failWrites = false;

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error("QuotaExceededError");
    this.writes += 1;
    this.values.set(key, value);
  }
}

function sampleState(): QuizState {
  return {
    version: 1,
    rosters: {
      "generation:1": { found: ["bulbasaur"], attempts: 2, hints: ["ivysaur"] },
    },
    daily: { dayKey: "2026-12-21", index: 2, selected: [1, 0], completed: false, score: 1 },
    dailyBest: { "2026-12-20": 8 },
    history: [
      { id: "daily:2026-12-20", mode: "daily", rosterKey: "daily", score: 8, total: 10, completedAt: 5 },
    ],
  };
}

describe("quiz storage", () => {
  it("round-trips a state through the versioned key", () => {
    const storage = new MemoryStorage();
    const state = sampleState();
    saveQuizState(state, storage);
    expect(storage.writes).toBe(1);
    expect(storage.getItem(QUIZ_STORAGE_KEY)).toBe(JSON.stringify(state));
    expect(loadQuizState(storage)).toEqual(state);
  });

  it("returns an empty state for absent or corrupt storage without throwing", () => {
    const storage = new MemoryStorage();
    expect(loadQuizState(storage)).toEqual(createEmptyQuizState());
    storage.setItem(QUIZ_STORAGE_KEY, "{broken");
    expect(loadQuizState(storage)).toEqual(createEmptyQuizState());
    const throwing: QuizStorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => undefined,
    };
    expect(loadQuizState(throwing)).toEqual(createEmptyQuizState());
    expect(loadQuizState(null)).toEqual(createEmptyQuizState());
  });

  it("swallows write failures so the in-memory round keeps working", () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    expect(() => saveQuizState(sampleState(), storage)).not.toThrow();
    expect(loadQuizState(storage)).toEqual(createEmptyQuizState());
    expect(() => saveQuizState(sampleState(), null)).not.toThrow();
  });
});
