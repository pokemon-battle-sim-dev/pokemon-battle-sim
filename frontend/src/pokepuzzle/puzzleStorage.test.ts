import { describe, expect, it } from "vitest";
import {
  PUZZLE_STORAGE_KEY,
  createPuzzleDay,
  trimPuzzleState,
  type PuzzleState,
} from "./puzzleModel";
import { loadPuzzleState, savePuzzleState, type PuzzleStorageLike } from "./puzzleStorage";

function memoryStorage(initial: Record<string, string> = {}): PuzzleStorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("puzzleStorage", () => {
  it("persists a round under the versioned key and reads it back", () => {
    const storage = memoryStorage();
    const state: PuzzleState = {
      version: 1,
      days: { "2026-12-22": createPuzzleDay("2026-12-22", "charizard") },
    };
    savePuzzleState(state, storage);
    expect(Object.keys(storage.data)).toEqual([PUZZLE_STORAGE_KEY]);
    expect(loadPuzzleState(storage).days["2026-12-22"].target).toBe("charizard");
  });

  it("returns an empty state when nothing or invalid JSON is stored", () => {
    expect(loadPuzzleState(memoryStorage()).days).toEqual({});
    expect(loadPuzzleState(memoryStorage({ [PUZZLE_STORAGE_KEY]: "{" })).days).toEqual({});
  });

  it("survives a storage that throws on read or write", () => {
    const throwing: PuzzleStorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(loadPuzzleState(throwing)).toEqual({ version: 1, days: {} });
    expect(() => savePuzzleState({ version: 1, days: {} }, throwing)).not.toThrow();
  });

  it("ignores a storage object with an invalid saved shape", () => {
    const storage = memoryStorage({ [PUZZLE_STORAGE_KEY]: JSON.stringify({ version: 1, days: [] }) });
    expect(loadPuzzleState(storage)).toEqual({ version: 1, days: {} });
  });

  it("keeps the stored payload bounded through the model trim helper", () => {
    const days: PuzzleState["days"] = {};
    for (let i = 0; i < 100; i += 1) {
      const key = `2026-${String(Math.floor(i / 28) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`;
      days[key] = createPuzzleDay(key, "pikachu");
    }
    const storage = memoryStorage();
    savePuzzleState(trimPuzzleState({ version: 1, days }), storage);
    expect(Object.keys(loadPuzzleState(storage).days)).toHaveLength(90);
  });
});
