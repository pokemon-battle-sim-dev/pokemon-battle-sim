/**
 * Pure rules for PokéPuzzle, a Wordle-style daily Pokémon guessing game.
 *
 * A local calendar day (`YYYY-MM-DD`) deterministically picks one species from
 * the Pokédex catalog, so every device sees the same mystery Pokémon on the
 * same day. Progress, guesses and history live only in localStorage.
 */

import { formatDayKey } from "../quiz/quizModel";
import type { PokedexCatalog } from "../types";

export const PUZZLE_STORAGE_KEY = "pbs.pokePuzzle.v1";
export const PUZZLE_VERSION = 1 as const;
export const PUZZLE_MAX_GUESSES = 8;
export const PUZZLE_MAX_HINTS = 3;
export const PUZZLE_MIN_LETTERS = 4;
export const PUZZLE_MAX_LETTERS = 10;
export const PUZZLE_SEED_PREFIX = "pbs-pokepuzzle-v1|";
export const PUZZLE_HISTORY_LIMIT = 10;
export const PUZZLE_STORED_DAY_LIMIT = 90;

export type PuzzleMode = "types" | "description" | "silhouette";
export const PUZZLE_MODES: readonly PuzzleMode[] = ["types", "description", "silhouette"];

export type LetterMark = "correct" | "present" | "absent";
export type PuzzleStatus = "playing" | "won" | "lost";

export interface PuzzleGuess {
  guess: string;
  marks: LetterMark[];
}

export interface PuzzleDay {
  dayKey: string;
  target: string;
  letters: string;
  mode: PuzzleMode;
  guesses: PuzzleGuess[];
  hinted: number[];
  status: PuzzleStatus;
  completedAt?: number;
}

export interface PuzzleState {
  version: typeof PUZZLE_VERSION;
  days: Record<string, PuzzleDay>;
}

export interface PuzzleStats {
  solved: number;
  played: number;
  streak: number;
  bestStreak: number;
}

/** Two gendered Nidoran lines use symbols in their display names; skip them. */
const EXCLUDED_SPECIES = new Set(["nidoran-f", "nidoran-m"]);

/** Uppercase A–Z letters for a species slug (accents/punctuation stripped). */
export function puzzleLetters(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
}

/** Stable subset of playable species: alphabetic, 4–10 letters, memorable order. */
export function puzzlePool(species: readonly string[]): string[] {
  const seen = new Set<string>();
  const pool: string[] = [];
  for (const slug of species) {
    if (typeof slug !== "string" || EXCLUDED_SPECIES.has(slug) || seen.has(slug)) continue;
    const length = puzzleLetters(slug).length;
    if (length < PUZZLE_MIN_LETTERS || length > PUZZLE_MAX_LETTERS) continue;
    seen.add(slug);
    pool.push(slug);
  }
  return pool.sort((a, b) => a.localeCompare(b, "en"));
}

export function fnv1a32(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic daily target for a local calendar day. */
export function pickDailyTarget(species: readonly string[], dayKey: string): string | null {
  const pool = puzzlePool(species);
  if (pool.length === 0) return null;
  const rng = mulberry32(fnv1a32(`${PUZZLE_SEED_PREFIX}${dayKey}`));
  return pool[Math.floor(rng() * pool.length)] ?? pool[0];
}

export function dailyTargetFor(catalog: PokedexCatalog | null, dayKey: string): string | null {
  return catalog ? pickDailyTarget(catalog.names, dayKey) : null;
}

export function createPuzzleDay(dayKey: string, target: string, mode: PuzzleMode = "types"): PuzzleDay {
  return {
    dayKey,
    target,
    letters: puzzleLetters(target),
    mode,
    guesses: [],
    hinted: [],
    status: "playing",
  };
}

/**
 * Wordle-style scoring: exact matches are claimed first, then each remaining
 * answer letter can satisfy at most one yellow mark. Handles repeated letters.
 */
export function scoreGuess(rawGuess: string, rawAnswer: string): LetterMark[] {
  const answer = puzzleLetters(rawAnswer);
  const guess = puzzleLetters(rawGuess).slice(0, answer.length).padEnd(answer.length, " ");
  const marks: LetterMark[] = Array<LetterMark>(answer.length).fill("absent");
  const remaining = new Map<string, number>();

  for (let i = 0; i < answer.length; i += 1) {
    if (guess[i] === answer[i]) marks[i] = "correct";
    else remaining.set(answer[i], (remaining.get(answer[i]) ?? 0) + 1);
  }
  for (let i = 0; i < guess.length; i += 1) {
    if (marks[i] !== "absent") continue;
    const count = remaining.get(guess[i]) ?? 0;
    if (count > 0) {
      marks[i] = "present";
      remaining.set(guess[i], count - 1);
    }
  }
  return marks;
}

export function isPuzzleGuessReady(day: PuzzleDay, guess: string): boolean {
  return day.status === "playing" && puzzleLetters(guess).length === day.letters.length;
}

export function submitPuzzleGuess(day: PuzzleDay, rawGuess: string, now: number = Date.now()): PuzzleDay {
  const guess = puzzleLetters(rawGuess);
  if (day.status !== "playing" || guess.length !== day.letters.length) return day;
  if (day.guesses.some((entry) => entry.guess === guess)) return day;

  const guesses = [...day.guesses, { guess, marks: scoreGuess(guess, day.letters) }];
  const won = guess === day.letters;
  const lost = !won && guesses.length >= PUZZLE_MAX_GUESSES;
  if (!won && !lost) return { ...day, guesses };
  return { ...day, guesses, status: won ? "won" : "lost", completedAt: now };
}

function hintIndexFor(day: PuzzleDay): number | null {
  const hinted = new Set(day.hinted);
  const alreadyCorrect = new Set<number>();
  for (const guess of day.guesses) {
    guess.marks.forEach((mark, index) => {
      if (mark === "correct") alreadyCorrect.add(index);
    });
  }
  let candidates = day.letters
    .split("")
    .map((_, index) => index)
    .filter((index) => !hinted.has(index) && !alreadyCorrect.has(index));
  if (candidates.length === 0) {
    candidates = day.letters
      .split("")
      .map((_, index) => index)
      .filter((index) => !hinted.has(index));
  }
  if (candidates.length === 0) return null;
  const rng = mulberry32(
    fnv1a32(`${PUZZLE_SEED_PREFIX}hint|${day.dayKey}|${day.hinted.length}|${day.guesses.length}`)
  );
  return candidates[Math.floor(rng() * candidates.length)] ?? candidates[0];
}

/** Locks one new correct letter at its revealed position. Never exceeds 3. */
export function applyPuzzleHint(day: PuzzleDay, maxHints: number = PUZZLE_MAX_HINTS): PuzzleDay {
  if (day.status !== "playing" || day.hinted.length >= maxHints) return day;
  const index = hintIndexFor(day);
  if (index === null) return day;
  const hinted = [...day.hinted, index].sort((a, b) => a - b);
  return { ...day, hinted };
}

export function setPuzzleMode(day: PuzzleDay, mode: PuzzleMode): PuzzleDay {
  return day.mode === mode ? day : { ...day, mode };
}

/** Number of positions the player still types (hinted positions are locked). */
export function puzzleFreeSlots(day: PuzzleDay): number {
  return Math.max(0, day.letters.length - day.hinted.length);
}

/** Merge typed letters into the free positions while keeping hinted letters. */
export function composePuzzleGuess(day: PuzzleDay, typed: string): string {
  const slots = puzzleLetters(typed).slice(0, puzzleFreeSlots(day));
  const hinted = new Set(day.hinted);
  let cursor = 0;
  let result = "";
  for (let i = 0; i < day.letters.length; i += 1) {
    if (hinted.has(i)) result += day.letters[i];
    else {
      result += slots[cursor] ?? "";
      cursor += 1;
    }
  }
  return result;
}

/** Local-date shift; avoids UTC parsing surprises around midnight. */
export function shiftPuzzleDay(dayKey: string, offset: number): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offset);
  return formatDayKey(date);
}

export function puzzleStats(days: Record<string, PuzzleDay>, todayKey: string): PuzzleStats {
  const entries = Object.values(days);
  const solved = entries.filter((day) => day.status === "won").length;
  const played = entries.filter((day) => day.status !== "playing").length;

  let streak = 0;
  const today = days[todayKey];
  let cursor = !today || today.status === "playing" ? shiftPuzzleDay(todayKey, -1) : todayKey;
  while (days[cursor]?.status === "won") {
    streak += 1;
    cursor = shiftPuzzleDay(cursor, -1);
  }

  let bestStreak = 0;
  let run = 0;
  let previous: string | null = null;
  const wonKeys = entries
    .filter((day) => day.status === "won")
    .map((day) => day.dayKey)
    .sort();
  for (const key of wonKeys) {
    if (previous && shiftPuzzleDay(previous, 1) === key) run += 1;
    else run = 1;
    bestStreak = Math.max(bestStreak, run);
    previous = key;
  }

  return { solved, played, streak, bestStreak };
}

export function recentPuzzleRounds(
  days: Record<string, PuzzleDay>,
  limit: number = PUZZLE_HISTORY_LIMIT
): PuzzleDay[] {
  return Object.values(days)
    .filter((day) => day.status !== "playing")
    .sort((a, b) => b.dayKey.localeCompare(a.dayKey))
    .slice(0, Math.max(0, limit));
}

export function emptyPuzzleState(): PuzzleState {
  return { version: PUZZLE_VERSION, days: {} };
}

export function trimPuzzleState(
  state: PuzzleState,
  maxDays: number = PUZZLE_STORED_DAY_LIMIT
): PuzzleState {
  const keys = Object.keys(state.days).sort((a, b) => b.localeCompare(a));
  if (keys.length <= maxDays) return state;
  const days: Record<string, PuzzleDay> = {};
  for (const key of keys.slice(0, maxDays)) days[key] = state.days[key];
  return { ...state, days };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStoredDay(dayKey: string, raw: unknown): PuzzleDay | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !isRecord(raw)) return null;
  const target = typeof raw.target === "string" ? raw.target : "";
  const letters = puzzleLetters(target);
  if (
    !target ||
    EXCLUDED_SPECIES.has(target) ||
    letters.length < PUZZLE_MIN_LETTERS ||
    letters.length > PUZZLE_MAX_LETTERS ||
    puzzleLetters(target) !== letters
  ) {
    return null;
  }
  const mode: PuzzleMode = PUZZLE_MODES.includes(raw.mode as PuzzleMode)
    ? (raw.mode as PuzzleMode)
    : "types";
  const guesses: PuzzleGuess[] = [];
  const rawGuesses = Array.isArray(raw.guesses) ? raw.guesses : [];
  for (const item of rawGuesses.slice(0, PUZZLE_MAX_GUESSES)) {
    if (!isRecord(item) || typeof item.guess !== "string") continue;
    const guess = puzzleLetters(item.guess);
    if (guess.length !== letters.length) continue;
    if (guesses.some((existing) => existing.guess === guess)) continue;
    guesses.push({ guess, marks: scoreGuess(guess, letters) });
  }
  const hinted: number[] = [];
  if (Array.isArray(raw.hinted)) {
    for (const item of raw.hinted) {
      if (typeof item !== "number" || !Number.isInteger(item)) continue;
      if (item < 0 || item >= letters.length || hinted.includes(item)) continue;
      hinted.push(item);
    }
  }
  hinted.sort((a, b) => a - b);
  if (hinted.length > PUZZLE_MAX_HINTS) return null;

  let status: PuzzleStatus = "playing";
  if (guesses.length > 0 && guesses[guesses.length - 1].guess === letters) status = "won";
  else if (guesses.length >= PUZZLE_MAX_GUESSES) status = "lost";
  const completedAt =
    status !== "playing" && typeof raw.completedAt === "number" && Number.isFinite(raw.completedAt)
      ? raw.completedAt
      : undefined;
  return {
    dayKey,
    target,
    letters,
    mode,
    guesses,
    hinted,
    status,
    ...(completedAt !== undefined ? { completedAt } : {}),
  };
}

/** Corrupt or outdated storage is discarded rather than breaking the puzzle. */
export function parsePuzzleState(raw: string | null): PuzzleState {
  if (!raw) return emptyPuzzleState();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return emptyPuzzleState();
  }
  if (!isRecord(data) || data.version !== PUZZLE_VERSION || !isRecord(data.days)) {
    return emptyPuzzleState();
  }
  const days: Record<string, PuzzleDay> = {};
  for (const [dayKey, value] of Object.entries(data.days)) {
    const day = parseStoredDay(dayKey, value);
    if (day) days[dayKey] = day;
  }
  return trimPuzzleState({ version: PUZZLE_VERSION, days });
}
