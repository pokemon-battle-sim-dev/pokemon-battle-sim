import { describe, expect, it } from "vitest";
import type { PokedexCatalog } from "../types";
import {
  QUIZ_DAILY_COUNT,
  QUIZ_HINT_LIMIT,
  QUIZ_HISTORY_LIMIT,
  advanceDailyProgress,
  appendHistory,
  bestDailyScore,
  buildCategoryRoster,
  buildDailyQuiz,
  buildGenerationRoster,
  createDailyProgress,
  createEmptyQuizState,
  createRosterProgress,
  dailyStreak,
  ensureDailyProgress,
  filterRoster,
  filteredSpeciesSuggestions,
  normalizeGuess,
  parseQuizState,
  resolveGuess,
  revealRosterHint,
  rosterSummary,
  speciesLabel,
  submitDailyAnswer,
  submitRosterGuess,
  totalSpeciesFound,
  type DailyQuestion,
  type QuizHistoryEntry,
} from "./quizModel";

function speciesName(id: number): string {
  return `mon-${String(id).padStart(2, "0")}`;
}

function makeCatalog(): PokedexCatalog {
  const pokemon: Record<string, Record<string, unknown>> = {};
  for (let id = 1; id <= 25; id += 1) {
    const types =
      id % 5 === 0
        ? ["fire"]
        : id % 5 === 1
          ? ["water"]
          : id % 5 === 2
            ? ["grass", "poison"]
            : id % 5 === 3
              ? ["fire", "flying"]
              : ["normal"];
    pokemon[speciesName(id)] = {
      id,
      name: speciesName(id),
      types,
      abilities: id % 2 === 0 ? ["blaze", "torrent"] : ["overgrow", "intimidate"],
      hidden_abilities: id % 3 === 0 ? ["solar-power"] : [],
      // Every stat is unique per species so the "highest stat" question has a single answer.
      stats: {
        hp: 50 + id * 3,
        attack: 200 - id * 2,
        defense: 40 + id * 5,
        "special-attack": 150 - id * 3,
        "special-defense": 60 + id * 4,
        speed: 100 + ((id * 11) % 97),
      },
    };
  }
  return { pokemon } as unknown as PokedexCatalog;
}

const catalog = makeCatalog();
const genOne = Array.from({ length: 25 }, (_, index) => speciesName(index + 1));

describe("quiz nickname handling", () => {
  it("normalizes punctuation, case, accents and gender markers", () => {
    expect(normalizeGuess("  Mr. Mime! ")).toBe("mrmime");
    expect(normalizeGuess("Flabébé")).toBe("flabebe");
    expect(normalizeGuess("Nidoran♀")).toBe("nidoranf");
    expect(normalizeGuess("Nidoran♂")).toBe("nidoranm");
    expect(normalizeGuess("   ")).toBe("");
  });

  it("prints known awkward PokéAPI slugs in their community spelling", () => {
    expect(speciesLabel("flabebe")).toBe("Flabébé");
    expect(speciesLabel("mr-mime")).toBe("Mr. Mime");
    expect(speciesLabel("mon-01")).toBe("Mon 01");
  });
});

describe("quiz rosters", () => {
  it("builds generation and category rosters in Pokédex order", () => {
    expect(buildGenerationRoster(catalog, 1)).toEqual(genOne);
    expect(buildGenerationRoster(catalog, 99)).toEqual([]);
    expect(buildCategoryRoster(catalog, "fire")).toEqual(
      genOne.filter((_, index) => (index + 1) % 5 === 0 || (index + 1) % 5 === 3)
    );
    for (const slug of buildCategoryRoster(catalog, "powerhouse")) {
      const stats = Object.values(catalog.pokemon[slug].stats);
      expect(stats.reduce((sum, value) => sum + value, 0)).toBeGreaterThanOrEqual(600);
    }
  });

  it("accepts slugs and display names, ignores already-found species and counts only scored attempts", () => {
    const roster = ["mr-mime", "flabebe", "tapu-koko"];
    expect(resolveGuess(roster, [], "Mr. Mime")).toEqual({
      status: "correct",
      species: "mr-mime",
      label: "Mr. Mime",
    });
    let { progress, result } = submitRosterGuess(createRosterProgress(), roster, "Flabebe", 1000);
    expect(result).toMatchObject({ status: "correct", species: "flabebe" });
    expect(progress).toMatchObject({ found: ["flabebe"], attempts: 1 });
    expect(progress.completedAt).toBeUndefined();

    ({ progress, result } = submitRosterGuess(progress, roster, "flabebe"));
    expect(result.status).toBe("already-found");
    expect(progress.attempts).toBe(1);
    ({ progress, result } = submitRosterGuess(progress, roster, "   "));
    expect(result.status).toBe("empty");
    expect(progress.attempts).toBe(1);
    ({ progress, result } = submitRosterGuess(progress, roster, "Pikachu"));
    expect(result).toEqual({ status: "wrong", species: null, label: null });
    expect(progress.attempts).toBe(2);

    ({ progress, result } = submitRosterGuess(progress, roster, "tapu-koko", 5555));
    expect(result.status).toBe("correct");
    expect(progress.completedAt).toBeUndefined();
    ({ progress } = submitRosterGuess(progress, roster, "mr-mime", 7777));
    expect(progress.found).toHaveLength(3);
    expect(progress.completedAt).toBe(7777);
  });

  it("reveals hints for the first missing species only once each and caps them", () => {
    const roster = ["a", "b", "c", "d", "e", "f", "g"];
    let progress = createRosterProgress();
    for (let index = 0; index < QUIZ_HINT_LIMIT + 2; index += 1) {
      progress = revealRosterHint(progress, roster);
    }
    expect(progress.hints).toEqual(["a", "b", "c", "d", "e"]);
    const unchanged = revealRosterHint(progress, roster);
    expect(unchanged).toBe(progress);
    const withFound = revealRosterHint({ ...createRosterProgress(), found: ["a"] }, roster);
    expect(withFound.hints).toEqual(["b"]);
  });

  it("filters roster tiles and suggests only missing matching species", () => {
    const roster = ["pikachu", "pichu", "raichu", "bulbasaur"];
    const progress = { ...createRosterProgress(), found: ["pikachu"], attempts: 2 };
    expect(filterRoster(roster, progress, "all")).toEqual(roster);
    expect(filterRoster(roster, progress, "found")).toEqual(["pikachu"]);
    expect(filterRoster(roster, progress, "missing")).toEqual(["pichu", "raichu", "bulbasaur"]);
    expect(filteredSpeciesSuggestions(roster, progress.found, "pi")).toEqual(["pichu"]);
    expect(filteredSpeciesSuggestions(roster, [], "", 2)).toEqual([]);
    expect(filteredSpeciesSuggestions(roster, [], "u", 2)).toEqual(["pikachu", "pichu"]);

    expect(rosterSummary({ found: ["pikachu", "pichu"], attempts: 4, hints: [] }, roster)).toEqual({
      found: 2,
      total: 4,
      completePercent: 50,
      accuracy: 50,
      isComplete: false,
      hintsLeft: QUIZ_HINT_LIMIT,
    });
    expect(rosterSummary(createRosterProgress(), roster).accuracy).toBe(100);
  });
});

describe("daily quiz rules", () => {
  it("creates ten deterministic, well-formed questions per local day", () => {
    const today = buildDailyQuiz(catalog, "2026-12-21");
    expect(today).toHaveLength(QUIZ_DAILY_COUNT);
    expect(today.map((question) => question.kind)).toEqual([
      "type",
      "ability",
      "type-set",
      "top-stat",
      "type",
      "ability",
      "type-set",
      "top-stat",
      "type",
      "ability",
    ]);
    expect(buildDailyQuiz(catalog, "2026-12-21")).toEqual(today);
    expect(buildDailyQuiz(catalog, "2026-12-22")).not.toEqual(today);
    expect(new Set(today.map((question) => question.id)).size).toBe(QUIZ_DAILY_COUNT);

    for (const question of today) {
      expect(question.options).toHaveLength(4);
      expect(new Set(question.options).size).toBe(4);
      expect(question.answerIndex).toBeGreaterThanOrEqual(0);
      expect(question.answerIndex).toBeLessThan(4);
      if (question.kind === "type") {
        expect(question.options[question.answerIndex]).toBe(catalog.pokemon[question.species].types?.[0]);
      }
      if (question.kind === "type-set") {
        expect(question.options[question.answerIndex]).toBeTypeOf("string");
        expect(catalog.pokemon[question.options[question.answerIndex]].types).toHaveLength(2);
      }
      if (question.kind === "top-stat") {
        const scores = question.options.map((slug) => catalog.pokemon[slug].stats[question.stat]);
        expect(scores[question.answerIndex]).toBe(Math.max(...scores));
      }
    }
    expect(buildDailyQuiz({ pokemon: {} } as unknown as PokedexCatalog, "2026-12-21")).toEqual([]);
  });

  it("scores the first answer per question only and advances to completion", () => {
    const questions = buildDailyQuiz(catalog, "2026-12-21");
    let progress = createDailyProgress("2026-12-21");
    const first = questions[0];
    const wrongIndex = first.answerIndex === 0 ? 1 : 0;
    progress = submitDailyAnswer(progress, questions, wrongIndex);
    expect(progress.score).toBe(0);
    expect(progress.selected[0]).toBe(wrongIndex);
    progress = submitDailyAnswer(progress, questions, first.answerIndex);
    expect(progress.score).toBe(0);
    progress = advanceDailyProgress(progress, questions);
    expect(progress.index).toBe(1);
    for (let index = 1; index < questions.length; index += 1) {
      progress = submitDailyAnswer(progress, questions, questions[index].answerIndex);
      progress = advanceDailyProgress(progress, questions);
    }
    expect(progress.completed).toBe(true);
    expect(progress.score).toBe(9);
    expect(submitDailyAnswer(progress, questions, 0)).toBe(progress);
    expect(advanceDailyProgress(progress, questions)).toBe(progress);
  });

  it("rejects out-of-range answers and cannot advance without an answer", () => {
    const questions: DailyQuestion[] = [
      { id: "q0", kind: "type", species: "mon-01", options: ["water", "fire"], answerIndex: 1 },
      { id: "q1", kind: "type", species: "mon-02", options: ["grass", "normal"], answerIndex: 0 },
    ];
    const start = createDailyProgress("2026-12-21");
    expect(submitDailyAnswer(start, questions, -1)).toBe(start);
    expect(submitDailyAnswer(start, questions, 2)).toBe(start);
    expect(advanceDailyProgress(start, questions)).toBe(start);
    const answered = submitDailyAnswer(start, questions, 1);
    expect(answered.score).toBe(1);
    expect(advanceDailyProgress(answered, questions).index).toBe(1);
    const done = advanceDailyProgress({ ...answered, index: 1, selected: [1, 0] }, questions);
    expect(done.completed).toBe(true);
  });

  it("resets progress on a new local day but resumes the same day", () => {
    const today = ensureDailyProgress(null, "2026-12-21");
    expect(today).toEqual(createDailyProgress("2026-12-21"));
    const inProgress = { ...today, index: 3, score: 2, selected: [1, null, 0] };
    expect(ensureDailyProgress(inProgress, "2026-12-21")).toBe(inProgress);
    expect(ensureDailyProgress(inProgress, "2026-12-22")).toEqual(createDailyProgress("2026-12-22"));
  });

  it("counts consecutive completed days ending today or yesterday", () => {
    const best = { "2026-12-19": 8, "2026-12-20": 9, "2026-12-21": 10 };
    expect(dailyStreak(best, "2026-12-21")).toBe(3);
    expect(dailyStreak(best, "2026-12-22")).toBe(3);
    expect(dailyStreak(best, "2026-12-23")).toBe(0);
    expect(dailyStreak({ "2026-12-29": 7, "2026-12-31": 8, "2027-01-01": 9 }, "2027-01-01")).toBe(2);
    expect(dailyStreak(best, "not-a-day")).toBe(0);
  });
});

describe("quiz state parsing and history", () => {
  it("falls back safely for corrupt or unknown states and sanitizes stored fields", () => {
    expect(parseQuizState(null)).toEqual(createEmptyQuizState());
    expect(parseQuizState("{oops")).toEqual(createEmptyQuizState());
    expect(parseQuizState(JSON.stringify({ version: 2 }))).toEqual(createEmptyQuizState());
    const parsed = parseQuizState(
      JSON.stringify({
        version: 1,
        rosters: {
          "generation:1": { found: ["a", "a"], attempts: -4, hints: ["a", "b", "c", "d", "e", "f"], completedAt: 10 },
          bad: "nope",
        },
        daily: { dayKey: "2026-12-21", index: -1, selected: [1, "x", null], completed: true, score: 4.9 },
        dailyBest: { "2026-12-20": 7.8, "2026-12-21": -1, x: "y" },
        history: [
          { id: "h1", mode: "daily", rosterKey: "daily", score: 8, total: 10, completedAt: 1 },
          { id: "h2", mode: "unknown", rosterKey: "x", score: 1, total: 1, completedAt: 1 },
          { id: "h3", mode: "generation", rosterKey: "generation:1", completedAt: 1 },
        ],
      })
    );
    expect(parsed.rosters["generation:1"]).toEqual({
      found: ["a"],
      hints: ["a", "b", "c", "d", "e"],
      attempts: 0,
      completedAt: 10,
    });
    expect(parsed.rosters.bad).toBeUndefined();
    expect(parsed.daily).toEqual({
      dayKey: "2026-12-21",
      index: 0,
      selected: [1, null, null],
      completed: true,
      score: 4,
    });
    expect(parsed.dailyBest).toEqual({ "2026-12-20": 7 });
    expect(parsed.history).toEqual([
      { id: "h1", mode: "daily", rosterKey: "daily", score: 8, total: 10, completedAt: 1 },
    ]);
  });

  it("keeps one best daily history entry per day and limits non-daily history", () => {
    const entry = (id: string, score: number, completedAt: number, mode: QuizHistoryEntry["mode"] = "daily"): QuizHistoryEntry => ({
      id,
      mode,
      rosterKey: mode === "daily" ? "daily" : "generation:1",
      score,
      total: 10,
      completedAt,
    });
    let history = appendHistory([], entry("daily:2026-12-21", 6, 100));
    history = appendHistory(history, entry("daily:2026-12-21", 4, 200));
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ score: 6, completedAt: 100 });
    history = appendHistory(history, entry("daily:2026-12-21", 9, 300));
    expect(history[0]).toEqual({ ...entry("daily:2026-12-21", 9, 300), completedAt: 300 });
    for (let index = 0; index < QUIZ_HISTORY_LIMIT + 5; index += 1) {
      history = appendHistory(history, entry(`run-${index}`, 1, index, "generation"));
    }
    expect(history).toHaveLength(QUIZ_HISTORY_LIMIT);
    expect(history[0].id).toBe(`run-${QUIZ_HISTORY_LIMIT + 4}`);
  });

  it("aggregates unique found species and the best daily score", () => {
    expect(
      totalSpeciesFound({
        "generation:1": { found: ["a", "b"], attempts: 2, hints: [] },
        "category:fire": { found: ["b", "c"], attempts: 3, hints: [] },
      })
    ).toBe(3);
    expect(totalSpeciesFound({})).toBe(0);
    expect(bestDailyScore({ "2026-12-20": 7, "2026-12-21": 9 })).toBe(9);
    expect(bestDailyScore({})).toBe(0);
  });
});
