import { PUZZLE_STORAGE_KEY, parsePuzzleState, type PuzzleState } from "./puzzleModel";

export interface PuzzleStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): PuzzleStorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPuzzleState(storage: PuzzleStorageLike | null = browserStorage()): PuzzleState {
  try {
    return parsePuzzleState(storage?.getItem(PUZZLE_STORAGE_KEY) ?? null);
  } catch {
    return parsePuzzleState(null);
  }
}

export function savePuzzleState(
  state: PuzzleState,
  storage: PuzzleStorageLike | null = browserStorage()
): void {
  try {
    storage?.setItem(PUZZLE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private browsing or a full quota: the in-memory puzzle still works.
  }
}
