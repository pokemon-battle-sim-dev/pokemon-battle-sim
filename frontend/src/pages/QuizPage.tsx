import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  LayersIcon,
  PokeballIcon,
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
  TrophyIcon,
  ZapIcon,
} from "../components/Icons";
import "../styles/quiz.css";
import type { PokedexCatalog } from "../types";
import { statName, titleCase, typeName } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { POKEDEX_GENERATIONS } from "../utils/pokedexFilters";
import { typeColor } from "../utils/typeColors";
import {
  QUIZ_CATEGORIES,
  QUIZ_DEFAULT_CATEGORY,
  QUIZ_DEFAULT_GENERATION,
  QUIZ_HINT_LIMIT,
  QUIZ_DAILY_COUNT,
  advanceDailyProgress,
  appendHistory,
  bestDailyScore,
  buildCategoryRoster,
  buildDailyQuiz,
  buildGenerationRoster,
  categoryRosterKey,
  createDailyProgress,
  createRosterProgress,
  dailyAnswerValue,
  dailyStreak,
  dailySubjectSpecies,
  dayKeyFor,
  ensureDailyProgress,
  filteredSpeciesSuggestions,
  filterRoster,
  generationRosterKey,
  revealRosterHint,
  rosterSummary,
  speciesLabel,
  submitDailyAnswer,
  submitRosterGuess,
  totalSpeciesFound,
  type DailyQuestion,
  type GuessResult,
  type QuizCategoryId,
  type QuizFilter,
  type QuizHistoryEntry,
  type QuizMode,
  type QuizState,
  type RosterMode,
} from "../quiz/quizModel";
import { loadQuizState, saveQuizState } from "../quiz/quizStorage";

type RowFeedback =
  | { kind: "correct" | "already"; label: string }
  | { kind: "wrong" | "empty" | "restart" | "hint-none" }
  | { kind: "hint"; species: string };

function TabIcon({ mode }: { mode: QuizMode }) {
  if (mode === "generation") return <LayersIcon size={15} />;
  if (mode === "category") return <TrophyIcon size={15} />;
  return <SparklesIcon size={15} />;
}

function historyLabel(
  entry: QuizHistoryEntry,
  t: ReturnType<typeof useTranslation>["t"]
): string {
  if (entry.mode === "daily") return t("quiz.tabs.daily");
  const [kind, raw] = entry.rosterKey.split(":");
  if (kind === "generation") {
    const generation = POKEDEX_GENERATIONS.find((item) => item.id === Number(raw));
    return `${t("quiz.tabs.generation")} · ${t("quiz.roster.generationChip", {
      roman: generation?.roman ?? raw,
    })}`;
  }
  const category = QUIZ_CATEGORIES.find((item) => item.id === raw);
  return category ? t(category.labelKey) : raw;
}

function dailyOptionLabel(question: DailyQuestion, option: string): string {
  if (question.kind === "type") return typeName(option);
  if (question.kind === "ability") return titleCase(option);
  return speciesLabel(option);
}

function generationRoman(id: number): string {
  return POKEDEX_GENERATIONS.find((item) => item.id === id)?.roman ?? String(id);
}

function categoryColor(category: QuizCategoryId): string {
  return category === "powerhouse" ? "var(--color-primary)" : typeColor(category);
}

export function QuizPage({ catalog }: { catalog: PokedexCatalog | null }) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<QuizMode>("generation");
  const [generation, setGeneration] = useState(QUIZ_DEFAULT_GENERATION);
  const [category, setCategory] = useState<QuizCategoryId>(QUIZ_DEFAULT_CATEGORY);
  const [filter, setFilter] = useState<QuizFilter>("all");
  const [guess, setGuess] = useState("");
  const [feedback, setFeedback] = useState<RowFeedback | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [state, setState] = useState<QuizState>(() => loadQuizState());
  const today = dayKeyFor();

  useEffect(() => {
    const scroller = document.getElementById("app-content");
    if (scroller) scroller.scrollTop = 0;
  }, [mode]);

  const updateState = (updater: (current: QuizState) => QuizState) => {
    setState((current) => {
      const next = updater(current);
      saveQuizState(next);
      return next;
    });
  };

  const questions = useMemo(
    () => (catalog ? buildDailyQuiz(catalog, today) : []),
    [catalog, today]
  );
  const generationRosters = useMemo(() => {
    if (!catalog) return {} as Record<number, string[]>;
    return Object.fromEntries(
      POKEDEX_GENERATIONS.map((item) => [item.id, buildGenerationRoster(catalog, item.id)])
    ) as Record<number, string[]>;
  }, [catalog]);
  const categoryRosters = useMemo(() => {
    if (!catalog) return {} as Record<string, string[]>;
    return Object.fromEntries(
      QUIZ_CATEGORIES.map((item) => [item.id, buildCategoryRoster(catalog, item.id)])
    ) as Record<string, string[]>;
  }, [catalog]);

  const activeRosterKey =
    mode === "generation"
      ? generationRosterKey(generation)
      : mode === "category"
        ? categoryRosterKey(category)
        : "daily";
  const activeRoster =
    mode === "generation"
      ? (generationRosters[generation] ?? [])
      : mode === "category"
        ? (categoryRosters[category] ?? [])
        : [];
  const progress =
    mode === "daily" ? createRosterProgress() : (state.rosters[activeRosterKey] ?? createRosterProgress());
  const summary = rosterSummary(progress, activeRoster);
  const visibleRoster = filterRoster(activeRoster, progress, filter);
  const suggestions =
    mode === "daily" || summary.isComplete
      ? []
      : filteredSpeciesSuggestions(activeRoster, progress.found, guess);
  const foundSet = new Set(progress.found);
  const hintedSet = new Set(progress.hints);
  const counts = {
    all: activeRoster.length,
    found: summary.found,
    missing: Math.max(0, activeRoster.length - summary.found),
  };
  const lastFoundSlug =
    mode === "daily"
      ? null
      : ([...progress.found].reverse().find((slug) => activeRoster.includes(slug)) ?? null);
  const rosterLabel =
    mode === "generation"
      ? `${t("quiz.tabs.generation")} · ${t("quiz.roster.generationChip", {
          roman: generationRoman(generation),
        })}`
      : mode === "category"
        ? t(QUIZ_CATEGORIES.find((item) => item.id === category)?.labelKey ?? "quiz.tabs.category")
        : "";

  const daily = ensureDailyProgress(state.daily, today);
  const currentQuestion: DailyQuestion | null = questions[daily.index] ?? null;
  const selectedOption = daily.selected[daily.index] ?? null;
  const bestToday = state.dailyBest[today] ?? null;
  const streak = dailyStreak(state.dailyBest, today);
  const bestDaily = bestDailyScore(state.dailyBest);
  const totalFound = totalSpeciesFound(state.rosters);

  const guessFeedback = (() => {
    if (!feedback) return null;
    switch (feedback.kind) {
      case "correct":
        return t("quiz.roster.feedbackCorrect", { species: feedback.label });
      case "already":
        return t("quiz.roster.feedbackAlready", { species: feedback.label });
      case "wrong":
        return t("quiz.roster.feedbackWrong");
      case "empty":
        return t("quiz.roster.feedbackEmpty");
      case "restart":
        return t("quiz.roster.restartNotice");
      case "hint-none":
        return t("quiz.roster.hintNoneNotice");
      case "hint": {
        const profile = catalog?.pokemon[feedback.species];
        const types = (profile?.types ?? []).map((type) => typeName(type)).join(" / ");
        return t("quiz.roster.hintMessage", {
          number: String(profile?.id ?? 0).padStart(4, "0"),
          types,
        });
      }
    }
  })();

  const changeMode = (next: QuizMode) => {
    setMode(next);
    setGuess("");
    setFeedback(null);
    setFilter("all");
    setShowHistory(false);
  };

  const chooseGeneration = (id: number) => {
    setGeneration(id);
    setFilter("all");
    setGuess("");
    setFeedback(null);
    setShowHistory(false);
  };

  const chooseCategory = (id: QuizCategoryId) => {
    setCategory(id);
    setFilter("all");
    setGuess("");
    setFeedback(null);
    setShowHistory(false);
  };

  const submitGuess = (raw: string) => {
    if (mode === "daily" || !catalog || activeRoster.length === 0) return;
    const rosterMode: RosterMode = mode === "category" ? "category" : "generation";
    const previous = state.rosters[activeRosterKey] ?? createRosterProgress();
    const { progress: next, result } = submitRosterGuess(
      previous,
      activeRoster,
      raw,
      Date.now()
    );
    if (result.status === "empty") {
      setFeedback({ kind: "empty" });
      return;
    }
    if (result.status === "correct" && result.species) {
      setGuess("");
      setFeedback({ kind: "correct", label: result.label ?? speciesLabel(result.species) });
    } else if (result.status === "already-found" && result.species) {
      setGuess("");
      setFeedback({ kind: "already", label: result.label ?? speciesLabel(result.species) });
    } else {
      setFeedback({ kind: "wrong" });
    }
    updateState((current) => {
      const draft: QuizState = {
        ...current,
        rosters: { ...current.rosters, [activeRosterKey]: next },
      };
      if (result.status === "correct" && next.completedAt && !previous.completedAt) {
        const entry: QuizHistoryEntry = {
          id: `roster:${activeRosterKey}:${next.completedAt}`,
          mode: rosterMode,
          rosterKey: activeRosterKey,
          score: activeRoster.length,
          total: activeRoster.length,
          completedAt: next.completedAt,
        };
        return { ...draft, history: appendHistory(draft.history, entry) };
      }
      return draft;
    });
  };

  const handleGuessSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitGuess(guess);
  };

  const handleHint = () => {
    if (mode === "daily" || !catalog || activeRoster.length === 0) return;
    const previous = state.rosters[activeRosterKey] ?? createRosterProgress();
    const next = revealRosterHint(previous, activeRoster);
    if (next === previous) {
      setFeedback({ kind: "hint-none" });
      return;
    }
    const species = next.hints[next.hints.length - 1];
    setFeedback({ kind: "hint", species });
    updateState((current) => ({
      ...current,
      rosters: { ...current.rosters, [activeRosterKey]: next },
    }));
  };

  const handleRestart = () => {
    if (mode === "daily") return;
    updateState((current) => {
      const rosters = { ...current.rosters };
      delete rosters[activeRosterKey];
      return { ...current, rosters };
    });
    setGuess("");
    setFilter("all");
    setShowHistory(false);
    setFeedback({ kind: "restart" });
  };

  const handleDailyChoose = (optionIndex: number) => {
    updateState((current) => {
      const currentDaily = ensureDailyProgress(current.daily, today);
      const nextDaily = submitDailyAnswer(currentDaily, questions, optionIndex);
      if (nextDaily === currentDaily) return current;
      return { ...current, daily: nextDaily };
    });
  };

  const handleDailyNext = () => {
    updateState((current) => {
      const currentDaily = ensureDailyProgress(current.daily, today);
      const nextDaily = advanceDailyProgress(currentDaily, questions);
      if (nextDaily === currentDaily) return current;
      let draft: QuizState = { ...current, daily: nextDaily };
      if (nextDaily.completed) {
        draft = {
          ...draft,
          dailyBest: {
            ...current.dailyBest,
            [today]: Math.max(current.dailyBest[today] ?? 0, nextDaily.score),
          },
          history: appendHistory(current.history, {
            id: `daily:${today}`,
            mode: "daily",
            rosterKey: "daily",
            score: nextDaily.score,
            total: questions.length,
            completedAt: Date.now(),
          }),
        };
      }
      return draft;
    });
  };

  const handleDailyPractice = () => {
    updateState((current) => ({ ...current, daily: createDailyProgress(today) }));
  };

  const questionPrompt = (question: DailyQuestion): string => {
    if (question.kind === "type") {
      return t("quiz.daily.promptType", { species: speciesLabel(question.species) });
    }
    if (question.kind === "ability") {
      return t("quiz.daily.promptAbility", { species: speciesLabel(question.species) });
    }
    if (question.kind === "top-stat") {
      return t("quiz.daily.promptTopStat", { stat: statName(question.stat) });
    }
    return t("quiz.daily.promptTypeSet", {
      types: question.types.map((type) => typeName(type)).join(" / "),
    });
  };

  const dateLabel = (() => {
    const [year, month, day] = today.split("-").map(Number);
    try {
      const locale = (i18n.resolvedLanguage || i18n.language || "en").toLowerCase().startsWith("zh")
        ? "zh-CN"
        : "en-US";
      return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(
        new Date(year, month - 1, day)
      );
    } catch {
      return today;
    }
  })();

  const dailyResultMessage =
    daily.score === questions.length
      ? t("quiz.daily.resultPerfect")
      : daily.score >= Math.ceil(questions.length * 0.7)
        ? t("quiz.daily.resultGreat")
        : daily.score >= Math.ceil(questions.length * 0.5)
          ? t("quiz.daily.resultGood")
          : t("quiz.daily.resultTry");

  const historyEntries = state.history.slice(0, 5);
  const tabs: { id: QuizMode; labelKey: string }[] = [
    { id: "generation", labelKey: "quiz.tabs.generation" },
    { id: "category", labelKey: "quiz.tabs.category" },
    { id: "daily", labelKey: "quiz.tabs.daily" },
  ];

  return (
    <div className="quiz-page" data-testid="quiz-page">
      <div className="quiz-backdrop" aria-hidden="true" />
      <div className="qz-frame">
        <section className="qz-hero" aria-labelledby="quiz-title">
          <div className="qz-hero__copy">
            <a className="qz-back" href="#/games">
              <span aria-hidden="true">←</span>
              {t("quiz.backGames")}
            </a>
            <p className="qz-kicker">
              <SparklesIcon size={13} />
              {t("quiz.kicker")}
            </p>
            <h1 className="qz-title" id="quiz-title">
              {t("quiz.titleLead")} <span className="qz-title__accent">{t("quiz.titleAccent")}</span>
            </h1>
            <p className="qz-lead">{t("quiz.lead")}</p>
            <p className="qz-chips">
              <span className="qz-chip">{t("quiz.chipSpecies")}</span>
              <span className="qz-chip">{t("quiz.chipModes")}</span>
              <span className="qz-chip">{t("quiz.chipSaved")}</span>
            </p>
          </div>

          <aside className="qz-record" aria-labelledby="qz-record-title">
            <div className="qz-record__head">
              <div>
                <p className="qz-kicker">{t("quiz.recordKicker")}</p>
                <h2 id="qz-record-title">{t("quiz.recordTitle")}</h2>
                <p className="qz-record__sub">{t("quiz.recordSub")}</p>
              </div>
              <span className="qz-record__badge" aria-hidden="true">
                <ZapIcon size={18} />
              </span>
            </div>
            <dl className="qz-record__grid">
              <div>
                <dt>{t("quiz.recordFound")}</dt>
                <dd>{totalFound}</dd>
              </div>
              <div>
                <dt>{t("quiz.recordStreak")}</dt>
                <dd>{t(streak === 1 ? "quiz.recordDaysOne" : "quiz.recordDays", { count: streak })}</dd>
              </div>
              <div>
                <dt>{t("quiz.recordToday")}</dt>
                <dd>
                  {bestToday == null ? (
                    "—"
                  ) : (
                    t("quiz.daily.scoreValue", { score: bestToday, total: QUIZ_DAILY_COUNT })
                  )}
                </dd>
              </div>
            </dl>
          </aside>
        </section>

        <div className="qz-tabs" role="tablist" aria-label={t("quiz.tabsLabel")}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`quiz-tab-${tab.id}`}
              aria-selected={mode === tab.id}
              aria-controls="quiz-panel"
              data-testid={`quiz-tab-${tab.id}`}
              className={`qz-tab ${mode === tab.id ? "is-active" : ""}`}
              onClick={() => changeMode(tab.id)}
            >
              <TabIcon mode={tab.id} />
              {t(tab.labelKey)}
            </button>
          ))}
        </div>

        <section
          id="quiz-panel"
          role="tabpanel"
          aria-labelledby={`quiz-tab-${mode}`}
          className="qz-panel"
        >
          {!catalog ? (
            <div className="qz-loading" role="status">
              <PokeballIcon size={30} />
              <div>
                <h2>{t("quiz.loadingTitle")}</h2>
                <p>{t("quiz.loadingBody")}</p>
              </div>
            </div>
          ) : mode === "daily" ? (
            <div className="qz-daily-layout">
              <section className="qz-daily-card" aria-labelledby="quiz-daily-title">
                <header className="qz-daily-card__head">
                  <div>
                    <p className="qz-kicker">{t("quiz.daily.kicker")}</p>
                    <h2 id="quiz-daily-title">{t("quiz.daily.title")}</h2>
                    <p>{t("quiz.daily.lead")}</p>
                  </div>
                  <span className="qz-date">{dateLabel}</span>
                </header>

                {questions.length === 0 ? (
                  <p className="qz-daily-empty">{t("quiz.loadingBody")}</p>
                ) : daily.completed ? (
                  <div className="qz-daily-result" data-testid="quiz-daily-result">
                    <p className="qz-kicker">
                      <TrophyIcon size={14} />
                      {t("quiz.daily.resultKicker")}
                    </p>
                    <div className="qz-result-row">
                      <div
                        className="qz-score-ring"
                        style={{
                          background: `conic-gradient(var(--color-primary) ${Math.round(
                            (daily.score / questions.length) * 100
                          )}%, color-mix(in srgb, var(--color-fg) 10%, transparent) 0)`,
                        }}
                      >
                        <div>
                          <strong>{daily.score}</strong>
                          <span>/ {questions.length}</span>
                        </div>
                      </div>
                      <div className="qz-result-copy">
                        <h3>{t("quiz.daily.resultTitle", { score: daily.score, total: questions.length })}</h3>
                        <p>{dailyResultMessage}</p>
                        <p className="qz-streak-line">
                          <ZapIcon size={14} />
                          {t(streak === 1 ? "quiz.daily.resultStreakOne" : "quiz.daily.resultStreak", {
                            count: streak,
                          })}
                        </p>
                      </div>
                    </div>
                    <ol className="qz-review" aria-label={t("quiz.daily.reviewLabel")}>
                      {questions.map((question, index) => {
                        const answerIndex = daily.selected[index] ?? null;
                        const right = answerIndex === question.answerIndex;
                        return (
                          <li key={question.id} className={right ? "is-right" : "is-wrong"}>
                            <span className="qz-review__mark" aria-hidden="true">
                              {right ? <CheckIcon size={12} /> : <CloseIcon size={12} />}
                            </span>
                            <div>
                              <p>{questionPrompt(question)}</p>
                              <small>
                                {right
                                  ? t("quiz.daily.correctShort")
                                  : t("quiz.daily.answerWas", {
                                      answer: dailyOptionLabel(
                                        question,
                                        dailyAnswerValue(question)
                                      ),
                                    })}
                              </small>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    <div className="qz-daily-actions">
                      <button
                        type="button"
                        className="qz-btn qz-btn--primary"
                        onClick={handleDailyPractice}
                        data-testid="quiz-daily-practice"
                      >
                        <RefreshIcon size={15} />
                        {t("quiz.daily.playAgain")}
                      </button>
                      <a className="qz-btn qz-btn--ghost" href="#/pokedex">
                        {t("quiz.daily.explorePokedex")}
                      </a>
                    </div>
                  </div>
                ) : currentQuestion ? (
                  <>
                    <div className="qz-daily-progress">
                      <span>
                        {t("quiz.daily.progress", {
                          current: daily.index + 1,
                          total: questions.length,
                        })}
                      </span>
                      <span className="qz-dots" aria-hidden="true">
                        {questions.map((question, index) => {
                          const choice = daily.selected[index] ?? null;
                          const stateClass =
                            choice == null
                              ? ""
                              : choice === question.answerIndex
                                ? "is-right"
                                : "is-wrong";
                          return (
                            <span
                              key={question.id}
                              className={`qz-dot ${stateClass} ${index === daily.index ? "is-current" : ""}`}
                            />
                          );
                        })}
                      </span>
                    </div>

                    <article className="qz-question" data-testid="quiz-daily-question">
                      <div className="qz-question__meta">
                        <span>{t("quiz.daily.questionLabel")}</span>
                        <span>{String(daily.index + 1).padStart(2, "0")}</span>
                      </div>
                      {dailySubjectSpecies(currentQuestion) ? (
                        <div className="qz-question__subject" aria-hidden="true">
                          <img
                            src={getPokemonImage(
                              speciesLabel(dailySubjectSpecies(currentQuestion) ?? ""),
                              "full"
                            )}
                            alt=""
                            draggable={false}
                          />
                        </div>
                      ) : null}
                      <h3 id="quiz-question-title">{questionPrompt(currentQuestion)}</h3>
                      <div
                        className="qz-options"
                        role="group"
                        aria-labelledby="quiz-question-title"
                        aria-label={t("quiz.daily.answerLabel")}
                      >
                        {currentQuestion.options.map((option, index) => {
                          const isSelected = selectedOption === index;
                          const isCorrect = index === currentQuestion.answerIndex;
                          const answered = selectedOption != null;
                          const optionClass = answered
                            ? isCorrect
                              ? "is-correct"
                              : isSelected
                                ? "is-wrong"
                                : "is-dim"
                            : "";
                          return (
                            <button
                              key={`${currentQuestion.id}:${index}:${option}`}
                              type="button"
                              className={`qz-option ${optionClass}`}
                              data-testid={`quiz-daily-option-${index}`}
                              aria-pressed={isSelected}
                              disabled={answered}
                              onClick={() => handleDailyChoose(index)}
                            >
                              <span className="qz-option__key" aria-hidden="true">
                                {String.fromCharCode(65 + index)}
                              </span>
                              <span className="qz-option__text">
                                {dailyOptionLabel(currentQuestion, option)}
                              </span>
                              {answered && isCorrect ? <CheckIcon size={16} /> : null}
                              {answered && isSelected && !isCorrect ? <CloseIcon size={16} /> : null}
                            </button>
                          );
                        })}
                      </div>
                      {selectedOption != null ? (
                        <p
                          className={`qz-feedback ${
                            selectedOption === currentQuestion.answerIndex
                              ? "qz-feedback--correct"
                              : "qz-feedback--wrong"
                          }`}
                          role="status"
                          data-testid="quiz-daily-feedback"
                        >
                          {selectedOption === currentQuestion.answerIndex
                            ? t("quiz.daily.correct")
                            : t("quiz.daily.wrong", {
                                answer: dailyOptionLabel(
                                  currentQuestion,
                                  dailyAnswerValue(currentQuestion)
                                ),
                              })}
                        </p>
                      ) : (
                        <p className="qz-daily-hint">{t("quiz.daily.hint")}</p>
                      )}
                      <div className="qz-question__foot">
                        <p className="qz-daily-note">
                          {t("quiz.daily.bestTodayNote", {
                            score: bestToday == null ? "—" : `${bestToday}/${questions.length}`,
                          })}
                        </p>
                        {selectedOption != null ? (
                          <button
                            type="button"
                            className="qz-btn qz-btn--primary"
                            data-testid="quiz-daily-next"
                            onClick={handleDailyNext}
                          >
                            {daily.index === questions.length - 1
                              ? t("quiz.daily.seeResult")
                              : t("quiz.daily.next")}
                            <ArrowRightIcon size={15} />
                          </button>
                        ) : null}
                      </div>
                    </article>
                  </>
                ) : null}
              </section>

              <aside className="qz-daily-side" aria-label={t("quiz.daily.sideLabel")}>
                <section className="qz-side-card">
                  <p className="qz-kicker">
                    <ZapIcon size={13} />
                    {t("quiz.daily.sideKicker")}
                  </p>
                  <h2>{t("quiz.daily.sideTitle")}</h2>
                  <p className="qz-streak-big">
                    <strong>{streak}</strong>
                    <span>
                      {t(streak === 1 ? "quiz.daily.streakDaysOne" : "quiz.daily.streakDays", {
                        count: streak,
                      })}
                    </span>
                  </p>
                  <p className="qz-side-note">{t("quiz.daily.sideNote")}</p>
                  <dl className="qz-side-stats">
                    <div>
                      <dt>{t("quiz.daily.bestToday")}</dt>
                      <dd>
                        {bestToday == null
                          ? t("quiz.daily.noScore")
                          : t("quiz.daily.scoreValue", { score: bestToday, total: questions.length })}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("quiz.daily.bestAllTime")}</dt>
                      <dd>
                        {bestDaily > 0
                          ? t("quiz.daily.scoreValue", { score: bestDaily, total: QUIZ_DAILY_COUNT })
                          : t("quiz.daily.noScore")}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="qz-side-card">
                  <h2>{t("quiz.roster.historyTitle")}</h2>
                  {state.history.length === 0 ? (
                    <p className="qz-side-empty">{t("quiz.roster.historyEmpty")}</p>
                  ) : (
                    <ul className="qz-history__list">
                      {state.history.slice(0, 5).map((entry) => (
                        <li key={entry.id}>
                          <span>{historyLabel(entry, t)}</span>
                          <strong>
                            {t("quiz.roster.historyValue", {
                              score: entry.score,
                              total: entry.total,
                            })}
                          </strong>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </aside>
            </div>
          ) : (
            <div className="qz-layout">
              <aside className="qz-control">
                <header className="qz-control__head">
                  <div>
                    <p className="qz-kicker">
                      <PokeballIcon size={13} />
                      {t("quiz.roster.kicker")}
                    </p>
                    <p className="qz-count" data-testid="quiz-progress-count">
                      <strong>{summary.found}</strong>
                      <span>/ {summary.total}</span>
                    </p>
                  </div>
                  <span className="qz-count-badge">{summary.completePercent}%</span>
                </header>

                <div className="qz-last">
                  <div className="qz-last__art" aria-hidden="true">
                    {lastFoundSlug ? (
                      <img
                        src={getPokemonImage(speciesLabel(lastFoundSlug), "full")}
                        alt=""
                        draggable={false}
                      />
                    ) : (
                      <PokeballIcon size={36} />
                    )}
                  </div>
                  <div className="qz-last__copy">
                    <p className="qz-eyebrow">{t("quiz.roster.lastCatchLabel")}</p>
                    <p className="qz-last__name" data-testid="quiz-last-catch">
                      {lastFoundSlug ? speciesLabel(lastFoundSlug) : t("quiz.roster.noCatch")}
                    </p>
                    <p className="qz-last__prompt">
                      {summary.isComplete
                        ? t("quiz.roster.completePrompt")
                        : lastFoundSlug
                          ? t("quiz.roster.keepGoing", { remaining: summary.total - summary.found })
                          : t("quiz.roster.firstPrompt")}
                    </p>
                  </div>
                </div>

                <form className="qz-guess" onSubmit={handleGuessSubmit} data-testid="quiz-guess-form">
                  <label htmlFor="quiz-guess-input" className="qz-sr-only">
                    {t("quiz.roster.guessLabel")}
                  </label>
                  <div className="qz-guess__field">
                    <SearchIcon size={17} />
                    <input
                      id="quiz-guess-input"
                      data-testid="quiz-guess-input"
                      type="text"
                      value={guess}
                      onChange={(event) => setGuess(event.target.value)}
                      placeholder={t("quiz.roster.guessPlaceholder")}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      disabled={summary.isComplete}
                    />
                    {guess && !summary.isComplete ? (
                      <button
                        type="button"
                        className="qz-guess__clear"
                        aria-label={t("quiz.roster.clearGuess")}
                        onClick={() => setGuess("")}
                      >
                        <CloseIcon size={14} />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="submit"
                    className="qz-guess__submit"
                    disabled={summary.isComplete || !guess.trim()}
                    aria-label={t("quiz.roster.guessSubmit")}
                  >
                    <ArrowRightIcon size={17} />
                  </button>
                </form>

                {suggestions.length > 0 ? (
                  <ul className="qz-suggest" aria-label={t("quiz.roster.suggestionsLabel")}>
                    {suggestions.map((slug) => (
                      <li key={slug}>
                        <button
                          type="button"
                          onClick={() => submitGuess(speciesLabel(slug))}
                          data-testid="quiz-suggestion"
                        >
                          <img
                            src={getPokemonImage(speciesLabel(slug), "thumb")}
                            alt=""
                            aria-hidden="true"
                          />
                          {speciesLabel(slug)}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <p
                  id="quiz-feedback"
                  data-testid="quiz-feedback"
                  className={`qz-feedback ${
                    feedback
                      ? feedback.kind === "correct"
                        ? "qz-feedback--correct"
                        : feedback.kind === "hint"
                          ? "qz-feedback--hint"
                          : feedback.kind === "wrong" || feedback.kind === "empty"
                            ? "qz-feedback--wrong"
                            : "qz-feedback--neutral"
                      : "qz-feedback--idle"
                  }`}
                  role="status"
                  aria-live="polite"
                >
                  {guessFeedback ?? t("quiz.roster.feedbackIdle")}
                </p>

                <div className="qz-selector">
                  {mode === "generation" ? (
                    <>
                      <p className="qz-label">{t("quiz.roster.generationLabel")}</p>
                      <div
                        className="qz-gen-grid"
                        role="group"
                        aria-label={t("quiz.roster.generationLabel")}
                      >
                        {POKEDEX_GENERATIONS.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className={`qz-gen ${generation === item.id ? "is-active" : ""}`}
                            aria-pressed={generation === item.id}
                            data-testid={`quiz-gen-${item.id}`}
                            onClick={() => chooseGeneration(item.id)}
                          >
                            <span>{item.roman}</span>
                            <small>{(generationRosters[item.id] ?? []).length}</small>
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="qz-label">{t("quiz.roster.categoryLabel")}</p>
                      <div
                        className="qz-cat-grid"
                        role="group"
                        aria-label={t("quiz.roster.categoryLabel")}
                      >
                        {QUIZ_CATEGORIES.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className={`qz-cat ${category === item.id ? "is-active" : ""}`}
                            aria-pressed={category === item.id}
                            data-testid={`quiz-cat-${item.id}`}
                            style={{ "--qz-accent": categoryColor(item.id) } as React.CSSProperties}
                            onClick={() => chooseCategory(item.id)}
                          >
                            <span className="qz-cat__dot" aria-hidden="true" />
                            <span className="qz-cat__label">{t(item.labelKey)}</span>
                            <small>{(categoryRosters[item.id] ?? []).length}</small>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <dl className="qz-stats">
                  <div>
                    <dt>{t("quiz.roster.foundLabel")}</dt>
                    <dd>
                      {summary.found}
                      <span>/{summary.total}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>{t("quiz.roster.completeLabel")}</dt>
                    <dd>
                      {summary.completePercent}
                      <span>%</span>
                    </dd>
                  </div>
                  <div>
                    <dt>{t("quiz.roster.accuracyLabel")}</dt>
                    <dd>
                      {summary.accuracy}
                      <span>%</span>
                    </dd>
                  </div>
                </dl>

                <div className="qz-control__actions">
                  <button
                    type="button"
                    className="qz-action"
                    data-testid="quiz-hint"
                    disabled={summary.isComplete || summary.hintsLeft === 0}
                    onClick={handleHint}
                  >
                    <SparklesIcon size={14} />
                    <span>{t("quiz.roster.hint")}</span>
                    <small>
                      {summary.hintsLeft}/{QUIZ_HINT_LIMIT}
                    </small>
                  </button>
                  <button
                    type="button"
                    className="qz-action"
                    data-testid="quiz-restart"
                    disabled={progress.attempts === 0 && progress.hints.length === 0}
                    onClick={handleRestart}
                  >
                    <RefreshIcon size={14} />
                    <span>{t("quiz.roster.restart")}</span>
                  </button>
                  <button
                    type="button"
                    className="qz-action qz-action--icon"
                    data-testid="quiz-history-toggle"
                    aria-expanded={showHistory}
                    aria-label={t("quiz.roster.history")}
                    onClick={() => setShowHistory((value) => !value)}
                  >
                    <ClockIcon size={14} />
                    <span>{t("quiz.roster.history")}</span>
                    <small>{state.history.length}</small>
                  </button>
                </div>

                {showHistory ? (
                  <div className="qz-history" data-testid="quiz-history">
                    <p className="qz-label">{t("quiz.roster.historyTitle")}</p>
                    {state.history.length === 0 ? (
                      <p className="qz-history__empty">{t("quiz.roster.historyEmpty")}</p>
                    ) : (
                      <ul className="qz-history__list">
                        {historyEntries.map((entry) => (
                          <li key={entry.id}>
                            <span>{historyLabel(entry, t)}</span>
                            <strong>
                              {t(entry.mode === "daily" ? "quiz.roster.historyValue" : "quiz.roster.historyFound", {
                                score: entry.score,
                                total: entry.total,
                                found: entry.score,
                              })}
                            </strong>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}

                <div
                  className="qz-progress"
                  role="progressbar"
                  aria-label={t("quiz.roster.completeLabel")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={summary.completePercent}
                >
                  <span style={{ width: `${summary.completePercent}%` }} />
                </div>
              </aside>

              <div className="qz-roster">
                <header className="qz-roster__head">
                  <div>
                    <p className="qz-kicker">{t("quiz.roster.title")}</p>
                    <h2>{rosterLabel}</h2>
                  </div>
                  <p className="qz-roster__count">
                    <strong>{summary.found}</strong>
                    <span>
                      / {summary.total} {t("quiz.roster.caughtSuffix")}
                    </span>
                  </p>
                </header>

                <div className="qz-filters" role="group" aria-label={t("quiz.roster.filterLabel")}>
                  {(["all", "found", "missing"] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={`qz-filter ${filter === item ? "is-active" : ""}`}
                      aria-pressed={filter === item}
                      data-testid={`quiz-filter-${item}`}
                      onClick={() => setFilter(item)}
                    >
                      {t(`quiz.roster.filter${item.charAt(0).toUpperCase()}${item.slice(1)}`)}
                      <small>{counts[item]}</small>
                    </button>
                  ))}
                </div>

                {summary.isComplete ? (
                  <div className="qz-complete" data-testid="quiz-complete">
                    <span className="qz-complete__icon" aria-hidden="true">
                      <TrophyIcon size={24} />
                    </span>
                    <div>
                      <h3>{t("quiz.roster.completeTitle", { label: rosterLabel })}</h3>
                      <p>
                        {t("quiz.roster.completeBody", {
                          total: summary.total,
                          accuracy: summary.accuracy,
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="qz-btn qz-btn--primary"
                      onClick={handleRestart}
                    >
                      <RefreshIcon size={15} />
                      {t("quiz.roster.playAgain")}
                    </button>
                  </div>
                ) : null}

                {visibleRoster.length === 0 ? (
                  <div className="qz-empty" data-testid="quiz-filter-empty">
                    <PokeballIcon size={28} />
                    <h3>
                      {filter === "found"
                        ? t("quiz.roster.noFoundTitle")
                        : t("quiz.roster.allFoundTitle")}
                    </h3>
                    <p>
                      {filter === "found"
                        ? t("quiz.roster.noFoundBody")
                        : t("quiz.roster.allFoundBody", { label: rosterLabel })}
                    </p>
                  </div>
                ) : (
                  <ul
                    className="qz-grid"
                    data-testid="quiz-roster-grid"
                    aria-label={t("quiz.roster.gridLabel", { label: rosterLabel })}
                  >
                    {visibleRoster.map((slug) => {
                      const profile = catalog.pokemon[slug];
                      const label = speciesLabel(slug);
                      const found = foundSet.has(slug);
                      const hinted = hintedSet.has(slug);
                      const types = profile?.types ?? [];
                      const number = String(profile?.id ?? 0).padStart(4, "0");
                      return (
                        <li
                          key={slug}
                          className={`qz-tile ${found ? "is-found" : ""} ${
                            hinted && !found ? "is-hinted" : ""
                          }`}
                          data-testid="quiz-tile"
                          data-species={slug}
                          data-found={found ? "true" : "false"}
                          aria-label={
                            found
                              ? `#${number} ${label}`
                              : `#${number} ${t("quiz.roster.hiddenSpecies")}`
                          }
                        >
                          <span className="qz-tile__num">#{number}</span>
                          <span className="qz-tile__art" aria-hidden="true">
                            {found ? (
                              <img
                                src={getPokemonImage(label, "full")}
                                alt=""
                                loading="lazy"
                                draggable={false}
                              />
                            ) : (
                              <PokeballIcon size={26} />
                            )}
                          </span>
                          <span className="qz-tile__name">{found ? label : "\u00a0"}</span>
                          {found || hinted ? (
                            <span className="qz-tile__types">
                              {types.map((type) => (
                                <span
                                  key={type}
                                  className="qz-type-dot"
                                  style={{ background: typeColor(type) }}
                                  title={typeName(type)}
                                  aria-label={typeName(type)}
                                />
                              ))}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>

        <p className="qz-footnote">
          <PokeballIcon size={12} />
          {t("quiz.footnote")}
        </p>
      </div>
    </div>
  );
}

export type { GuessResult };
