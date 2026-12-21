import { parseQuizState, QUIZ_STORAGE_KEY, type QuizState } from "./quizModel";

export interface QuizStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): QuizStorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadQuizState(storage: QuizStorageLike | null = browserStorage()): QuizState {
  try {
    return parseQuizState(storage?.getItem(QUIZ_STORAGE_KEY) ?? null);
  } catch {
    return parseQuizState(null);
  }
}

export function saveQuizState(
  state: QuizState,
  storage: QuizStorageLike | null = browserStorage()
): void {
  try {
    storage?.setItem(QUIZ_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private browsing or a full quota: the in-memory round still works.
  }
}

