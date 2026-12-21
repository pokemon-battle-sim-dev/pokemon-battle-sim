import { describe, expect, it } from "vitest";
import type { PokedexCatalog } from "../types";
import {
  PUZZLE_HISTORY_LIMIT,
  PUZZLE_MAX_GUESSES,
  PUZZLE_MAX_HINTS,
  PUZZLE_STORED_DAY_LIMIT,
  applyPuzzleHint,
  composePuzzleGuess,
  createPuzzleDay,
  dailyTargetFor,
  emptyPuzzleState,
  fnv1a32,
  isPuzzleGuessReady,
  parsePuzzleState,
  pickDailyTarget,
  puzzleFreeSlots,
  puzzleLetters,
  puzzlePool,
  puzzleStats,
  recentPuzzleRounds,
  scoreGuess,
  setPuzzleMode,
  shiftPuzzleDay,
  submitPuzzleGuess,
  trimPuzzleState,
} from "./puzzleModel";

const POOL = [
  "pikachu",
  "charizard",
  "bulbasaur",
  "squirtle",
  "cobalion",
  "ho-oh",
  "mew",
  "gengar",
  "snorlax",
  "dragonite",
  "chikorita",
  "cyndaquil",
  "totodile",
  "lucario",
  "gardevoir",
];

describe("puzzleLetters", () => {
  it("normalizes accents, spacing and punctuation to A–Z", () => {
    expect(puzzleLetters("Flabébé")).toBe("FLABEBE");
    expect(puzzleLetters("Mr. Mime")).toBe("MRMIME");
    expect(puzzleLetters(" ho-oh ")).toBe("HOOH");
  });
});

describe("puzzlePool and daily pick", () => {
  it("keeps playable names of 4–10 letters and sorts them", () => {
    const pool = puzzlePool([
      ...POOL,
      "ab",
      "nidoran-f",
      "nidoran-m",
      "averyveryverylongname",
      "pikachu",
    ]);
    expect(pool).toEqual(POOL.filter((name) => puzzleLetters(name).length >= 4).sort());
    expect(pool).not.toContain("nidoran-f");
    expect(pool).not.toContain("ab");
    expect(pool).not.toContain("averyveryverylongname");
  });

  it("picks the same target for the same day and stays inside the pool", () => {
    const first = pickDailyTarget(POOL, "2026-12-22");
    expect(first).toBeTruthy();
    expect(POOL).toContain(first);
    expect(pickDailyTarget(POOL, "2026-12-22")).toBe(first);
    expect(pickDailyTarget(POOL, "2026-12-23")).toBeTruthy();
  });

  it("returns null when the catalog has no playable names", () => {
    expect(pickDailyTarget(["ab", "nidoran-f"], "2026-12-22")).toBeNull();
    expect(dailyTargetFor(null, "2026-12-22")).toBeNull();
  });

  it("uses the catalog names for the daily target", () => {
    const catalog = { names: POOL } as unknown as PokedexCatalog;
    expect(dailyTargetFor(catalog, "2026-12-22")).toBe(pickDailyTarget(POOL, "2026-12-22"));
  });

  it("hashes deterministically with FNV-1a 32-bit", () => {
    expect(fnv1a32("pbs-pokepuzzle-v1|2026-12-22")).toBe(fnv1a32("pbs-pokepuzzle-v1|2026-12-22"));
    expect(fnv1a32("a")).not.toBe(fnv1a32("b"));
  });
});

describe("scoreGuess", () => {
  it("marks exact positions first and accounts for duplicate letters", () => {
    expect(scoreGuess("APPLE", "PAPAL")).toEqual([
      "present",
      "present",
      "correct",
      "present",
      "absent",
    ]);
    expect(scoreGuess("LLAMA", "ALARM")).toEqual([
      "absent",
      "correct",
      "correct",
      "present",
      "present",
    ]);
  });

  it("marks every letter as correct for the answer itself", () => {
    expect(scoreGuess("CHARIZARD", "CHARIZARD")).toEqual(Array(9).fill("correct"));
  });

  it("marks absent letters when none belong to the answer", () => {
    expect(scoreGuess("XYZ", "APPLE")).toEqual(["absent", "absent", "absent", "absent", "absent"]);
  });
});

describe("guessing flow", () => {
  const day = createPuzzleDay("2026-12-22", "charizard");

  it("builds a nine-letter day with an empty board", () => {
    expect(day.letters).toBe("CHARIZARD");
    expect(day.guesses).toEqual([]);
    expect(day.hinted).toEqual([]);
    expect(day.status).toBe("playing");
    expect(puzzleFreeSlots(day)).toBe(9);
  });

  it("rejects guesses that are not full-length or contain only hinted slots", () => {
    expect(isPuzzleGuessReady(day, "CHAR")).toBe(false);
    expect(isPuzzleGuessReady(day, "CHARIZARD")).toBe(true);
    let hinted = day;
    for (let i = 0; i < PUZZLE_MAX_HINTS; i += 1) hinted = applyPuzzleHint(hinted);
    expect(isPuzzleGuessReady(hinted, composePuzzleGuess(hinted, ""))).toBe(false);
    expect(isPuzzleGuessReady(hinted, "ABC")).toBe(false);
  });

  it("records a wrong guess with marks and keeps playing", () => {
    const next = submitPuzzleGuess(day, "bulbasaur", 1000);
    expect(next.guesses).toHaveLength(1);
    expect(next.guesses[0].guess).toBe("BULBASAUR");
    expect(next.guesses[0].marks).toEqual(scoreGuess("BULBASAUR", "CHARIZARD"));
    expect(next.status).toBe("playing");
  });

  it("loses on the eighth wrong guess and stops accepting guesses", () => {
    const wrong = [
      "BULBASAUR",
      "SQUIRTLEZ",
      "BLASTOISE",
      "VENUSAURZ",
      "DRAGONITE",
      "SNORLAXES",
      "GENGARXXX",
      "PIKACHUXX",
    ];
    let current = day;
    for (let i = 0; i < PUZZLE_MAX_GUESSES; i += 1) {
      current = submitPuzzleGuess(current, wrong[i], 2000 + i);
    }
    expect(current.guesses).toHaveLength(PUZZLE_MAX_GUESSES);
    expect(current.status).toBe("lost");
    expect(submitPuzzleGuess(current, "CHARIZARD", 3000)).toBe(current);
  });

  it("wins on the correct guess and ignores repeats", () => {
    const won = submitPuzzleGuess(day, "Charizard", 1234);
    expect(won.status).toBe("won");
    expect(won.guesses[0].marks).toEqual(Array(9).fill("correct"));
    expect(won.completedAt).toBe(1234);
    expect(submitPuzzleGuess(won, "CHARIZARD", 5678)).toBe(won);
    expect(submitPuzzleGuess(day, "bulbasaur", 1000)).not.toBe(day);
    const once = submitPuzzleGuess(day, "bulbasaur", 1000);
    expect(submitPuzzleGuess(once, "bulbasaur", 2000)).toBe(once);
  });

  it("reveals deterministic, sorted hint letters up to the limit", () => {
    const first = applyPuzzleHint(day);
    expect(first.hinted).toHaveLength(1);
    const again = applyPuzzleHint(day);
    expect(again.hinted).toEqual(first.hinted);
    let hinted = day;
    for (let i = 0; i < PUZZLE_MAX_HINTS; i += 1) hinted = applyPuzzleHint(hinted);
    expect(hinted.hinted).toEqual([...hinted.hinted].sort((a, b) => a - b));
    expect(hinted.hinted).toHaveLength(PUZZLE_MAX_HINTS);
    expect(applyPuzzleHint(hinted)).toBe(hinted);
  });

  it("merges typed letters into the free slots around hints", () => {
    const hinted = applyPuzzleHint(day);
    const hint = hinted.hinted[0];
    const guess = composePuzzleGuess(hinted, "XYZ");
    expect(guess).toHaveLength(4);
    expect(guess.replace(day.letters[hint], "")).toBe("XYZ");
    expect(puzzleFreeSlots(hinted)).toBe(8);
  });

  it("switches the visible clue mode without losing the guess", () => {
    const guessed = submitPuzzleGuess(day, "bulbasaur", 1000);
    const next = setPuzzleMode(guessed, "silhouette");
    expect(next.mode).toBe("silhouette");
    expect(next.guesses).toEqual(guessed.guesses);
  });
});

describe("puzzleStats", () => {
  function outcome(dayKey: string, status: "won" | "lost" | "playing", guesses = 1) {
    const base = createPuzzleDay(dayKey, "charizard");
    return {
      ...base,
      status,
      guesses: Array.from({ length: guesses }, () => ({
        guess: "BULBASAUR",
        marks: scoreGuess("BULBASAUR", "CHARIZARD"),
      })),
    };
  }

  it("counts a consecutive solved streak ending today", () => {
    const days = {
      "2026-12-20": outcome("2026-12-20", "won"),
      "2026-12-21": outcome("2026-12-21", "won"),
      "2026-12-22": outcome("2026-12-22", "won"),
    };
    expect(puzzleStats(days, "2026-12-22")).toMatchObject({
      streak: 3,
      bestStreak: 3,
      solved: 3,
      played: 3,
    });
  });

  it("keeps yesterday's streak alive until today is missed", () => {
    const days = {
      "2026-12-20": outcome("2026-12-20", "won"),
      "2026-12-21": outcome("2026-12-21", "won"),
    };
    expect(puzzleStats(days, "2026-12-22").streak).toBe(2);
    expect(puzzleStats(days, "2026-12-23").streak).toBe(0);
  });

  it("resets the current streak after a loss but keeps the best streak", () => {
    const days = {
      "2026-12-20": outcome("2026-12-20", "won"),
      "2026-12-21": outcome("2026-12-21", "won"),
      "2026-12-22": outcome("2026-12-22", "lost"),
    };
    expect(puzzleStats(days, "2026-12-22")).toMatchObject({
      streak: 0,
      bestStreak: 2,
      solved: 2,
      played: 3,
    });
  });

  it("reports recent rounds newest first with history limited", () => {
    const days: Record<string, ReturnType<typeof outcome>> = {};
    for (let i = 0; i < PUZZLE_HISTORY_LIMIT + 4; i += 1) {
      const key = shiftPuzzleDay("2026-11-01", i);
      days[key] = outcome(key, i % 2 === 0 ? "won" : "lost", 2);
    }
    const recent = recentPuzzleRounds(days);
    expect(recent).toHaveLength(PUZZLE_HISTORY_LIMIT);
    expect(recent[0].dayKey).toBe("2026-11-14");
    expect(recent[recent.length - 1].dayKey).toBe("2026-11-05");
    expect(recent[0].dayKey > recent[1].dayKey).toBe(true);
  });
});

describe("puzzle state persistence", () => {
  it("starts empty and trims old days", () => {
    expect(emptyPuzzleState()).toEqual({ version: 1, days: {} });
    const days: Record<string, ReturnType<typeof createPuzzleDay>> = {};
    for (let i = 0; i < PUZZLE_STORED_DAY_LIMIT + 8; i += 1) {
      const key = shiftPuzzleDay("2026-01-01", i);
      days[key] = createPuzzleDay(key, "charizard");
    }
    const trimmed = trimPuzzleState({ version: 1, days });
    const keys = Object.keys(trimmed.days);
    expect(keys).toHaveLength(PUZZLE_STORED_DAY_LIMIT);
    expect(keys).not.toContain("2026-01-01");
    expect(keys).toContain("2026-03-31");
  });

  it("recomputes stored progress instead of trusting saved marks or status", () => {
    const raw = JSON.stringify({
      version: 1,
      days: {
        "2026-12-22": {
          ...createPuzzleDay("2026-12-22", "charizard"),
          letters: "BROKEN",
          guesses: [{ guess: "charizard", marks: ["absent"] }],
          status: "lost",
        },
      },
    });
    const parsed = parsePuzzleState(raw);
    const day = parsed.days["2026-12-22"];
    expect(day.target).toBe("charizard");
    expect(day.letters).toBe("CHARIZARD");
    expect(day.guesses[0].guess).toBe("CHARIZARD");
    expect(day.guesses[0].marks).toEqual(Array(9).fill("correct"));
    expect(day.status).toBe("won");
  });

  it("drops malformed, oversized or invalid saved state", () => {
    expect(parsePuzzleState(null)).toEqual({ version: 1, days: {} });
    expect(parsePuzzleState("not json")).toEqual({ version: 1, days: {} });
    expect(parsePuzzleState(JSON.stringify({ version: 2, days: {} }))).toEqual({
      version: 1,
      days: {},
    });
    const bad = JSON.stringify({
      version: 1,
      days: {
        "2026-12-22": { ...createPuzzleDay("2026-12-22", "charizard"), target: "a" },
        "bad-key": createPuzzleDay("bad-key", "charizard"),
      },
    });
    expect(Object.keys(parsePuzzleState(bad).days)).toHaveLength(0);
  });
});
