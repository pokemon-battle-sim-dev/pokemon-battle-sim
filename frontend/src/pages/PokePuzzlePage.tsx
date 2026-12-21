import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  ArrowLeftIcon,
  BookIcon,
  ClockIcon,
  CloseIcon,
  GridIcon,
  PokeballIcon,
  SparklesIcon,
  TrophyIcon,
} from "../components/Icons";
import { TypeBadge } from "../components/TypeIcon";
import "../styles/pokepuzzle.css";
import type { PokedexCatalog } from "../types";
import { statName, titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { dayKeyFor, speciesLabel } from "../quiz/quizModel";
import {
  PUZZLE_MAX_GUESSES,
  PUZZLE_MAX_HINTS,
  PUZZLE_MODES,
  applyPuzzleHint,
  composePuzzleGuess,
  createPuzzleDay,
  dailyTargetFor,
  isPuzzleGuessReady,
  puzzleFreeSlots,
  puzzleStats,
  recentPuzzleRounds,
  setPuzzleMode,
  submitPuzzleGuess,
  trimPuzzleState,
  type LetterMark,
  type PuzzleDay,
  type PuzzleMode,
  type PuzzleState,
} from "../pokepuzzle/puzzleModel";
import { loadPuzzleState, savePuzzleState } from "../pokepuzzle/puzzleStorage";

const MODE_ICONS: Record<PuzzleMode, typeof GridIcon> = {
  types: GridIcon,
  description: BookIcon,
  silhouette: PokeballIcon,
};

type Feedback = { kind: "idle" | "wrong" | "hint" | "short" | "duplicate"; position?: number };

function formatDayLabel(dayKey: string, locale: string): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date);
}

function GuessRow({
  guess,
  marks,
  hinted,
  current,
  label,
  length,
}: {
  guess: string;
  marks?: LetterMark[];
  hinted?: number[];
  current?: boolean;
  label: string;
  length?: number;
}) {
  const { t } = useTranslation();
  const cellCount = length ?? guess.length;
  return (
    <div
      className={`pz-row${current ? " pz-row--current" : ""}`}
      role="group"
      aria-label={label}
    >
      {Array.from({ length: cellCount }).map((_, index) => {
        const char = guess[index] ?? "";
        const mark = current ? undefined : marks?.[index] ?? "absent";
        const isHinted = Boolean(current && hinted?.includes(index));
        const sr = mark
          ? `${char || t("pokePuzzle.board.empty")} — ${t(`pokePuzzle.legend.${mark}`)}`
          : char
            ? isHinted
              ? `${char} — ${t("pokePuzzle.legend.hinted")}`
              : char
            : t("pokePuzzle.board.empty");
        return (
          <span
            key={index}
            className={`pz-cell${mark ? ` pz-cell--${mark}` : ""}${char ? " is-filled" : ""}${
              isHinted ? " is-hinted" : ""
            }`}
            aria-label={sr}
            data-mark={mark ?? (char ? "draft" : "empty")}
            data-hinted={isHinted ? "true" : undefined}
          >
            {char}
          </span>
        );
      })}
    </div>
  );
}

function descriptionSentence(
  profile: NonNullable<PokedexCatalog["pokemon"][string]>,
  t: TFunction
): string {
  const stats = Object.entries(profile.stats ?? {});
  const best = stats.reduce<[string, number] | null>(
    (winner, current) => (!winner || current[1] > winner[1] ? current : winner),
    null
  );
  const ability = profile.abilities?.[0] ? titleCase(profile.abilities[0]) : "—";
  const height = typeof profile.height === "number" ? (profile.height / 10).toFixed(1) : "?";
  const weight = typeof profile.weight === "number" ? (profile.weight / 10).toFixed(1) : "?";
  return t("pokePuzzle.clue.descriptionSentence", {
    height,
    weight,
    stat: best ? statName(best[0]) : "?",
    value: best ? best[1] : "?",
    ability,
  });
}

export function PokePuzzlePage({ catalog }: { catalog: PokedexCatalog | null }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith("zh") ? "zh-CN" : "en-US";
  const [state, setState] = useState<PuzzleState>(() => loadPuzzleState());
  const [todayKey, setTodayKey] = useState(() => dayKeyFor(new Date()));
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<Feedback>({ kind: "idle" });
  const [historyOpen, setHistoryOpen] = useState(false);

  const target = useMemo(() => dailyTargetFor(catalog, todayKey), [catalog, todayKey]);
  const storedDay = target ? state.days[todayKey] : undefined;
  const day: PuzzleDay | null = target
    ? storedDay ?? createPuzzleDay(todayKey, target)
    : null;
  const profile = day && catalog ? catalog.pokemon[day.target] ?? null : null;
  const answerLabel = day ? speciesLabel(day.target) : "";
  const answerImage = day ? getPokemonImage(day.target, "full") : "";
  const dateLabel = formatDayLabel(todayKey, locale);
  const stats = useMemo(() => puzzleStats(state.days, todayKey), [state.days, todayKey]);
  const history = useMemo(() => recentPuzzleRounds(state.days), [state.days]);

  const commitDay = useCallback((nextDay: PuzzleDay) => {
    setState((previous) => {
      const next = trimPuzzleState({
        ...previous,
        days: { ...previous.days, [nextDay.dayKey]: nextDay },
      });
      savePuzzleState(next);
      return next;
    });
  }, []);

  // Persist the freshly started daily round (and roll over at local midnight).
  useEffect(() => {
    if (!target || state.days[todayKey]) return;
    setState((previous) => {
      if (previous.days[todayKey]) return previous;
      const next = trimPuzzleState({
        ...previous,
        days: { ...previous.days, [todayKey]: createPuzzleDay(todayKey, target) },
      });
      savePuzzleState(next);
      return next;
    });
  }, [target, todayKey, state.days]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKey = dayKeyFor(new Date());
      setTodayKey((current) => (current === nextKey ? current : nextKey));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setDraft("");
    setFeedback({ kind: "idle" });
  }, [todayKey]);

  const composed = day ? composePuzzleGuess(day, draft) : "";
  const freeSlots = day ? puzzleFreeSlots(day) : 0;
  const ready = Boolean(day && draft.length >= freeSlots);

  const clearTransientFeedback = useCallback(() => {
    setFeedback((current) => (current.kind === "hint" ? current : { kind: "idle" }));
  }, []);

  const handleLetter = useCallback(
    (letter: string) => {
      if (!day || day.status !== "playing") return;
      const slots = puzzleFreeSlots(day);
      if (draft.length >= slots) return;
      setDraft((current) => (current.length >= slots ? current : current + letter.toUpperCase()));
      clearTransientFeedback();
    },
    [day, draft, clearTransientFeedback]
  );

  const handleBackspace = useCallback(() => {
    if (!day || day.status !== "playing") return;
    setDraft((current) => current.slice(0, -1));
    clearTransientFeedback();
  }, [day, clearTransientFeedback]);

  const handleSubmit = useCallback(() => {
    if (!day || day.status !== "playing") return;
    const guess = composePuzzleGuess(day, draft);
    if (!isPuzzleGuessReady(day, guess)) {
      setFeedback({ kind: "short" });
      return;
    }
    if (day.guesses.some((entry) => entry.guess === guess)) {
      setFeedback({ kind: "duplicate" });
      return;
    }
    const next = submitPuzzleGuess(day, guess);
    if (next === day) return;
    commitDay(next);
    setDraft("");
    setFeedback({ kind: next.status === "playing" ? "wrong" : "idle" });
  }, [day, draft, commitDay]);

  const handleHint = useCallback(() => {
    if (!day || day.status !== "playing" || day.hinted.length >= PUZZLE_MAX_HINTS) return;
    const next = applyPuzzleHint(day);
    if (next === day) return;
    const revealed = next.hinted.find((index) => !day.hinted.includes(index));
    commitDay(next);
    setDraft((current) => current.slice(0, puzzleFreeSlots(next)));
    setFeedback(revealed !== undefined ? { kind: "hint", position: revealed + 1 } : { kind: "idle" });
  }, [day, commitDay]);

  const handleMode = useCallback(
    (mode: PuzzleMode) => {
      if (!day || day.mode === mode) return;
      commitDay(setPuzzleMode(day, mode));
    },
    [day, commitDay]
  );

  // Physical keyboard: letters, Backspace and Enter. Enter on an on-screen key
  // submits instead of re-clicking that key; other focused buttons keep their
  // native Enter activation.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const element = event.target as HTMLElement | null;
      if (
        element &&
        (element.tagName === "INPUT" ||
          element.tagName === "TEXTAREA" ||
          element.tagName === "SELECT" ||
          element.isContentEditable)
      ) {
        return;
      }
      if (event.key === "Enter") {
        const onQwertyKey = Boolean(element?.closest?.("[data-pz-key]"));
        if (element?.closest?.("button") && !onQwertyKey) return;
        event.preventDefault();
        handleSubmit();
      } else if (event.key === "Backspace") {
        event.preventDefault();
        handleBackspace();
      } else if (/^[a-zA-Z]$/.test(event.key)) {
        event.preventDefault();
        handleLetter(event.key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSubmit, handleBackspace, handleLetter]);

  let feedbackKind: string = feedback.kind;
  let feedbackText = t("pokePuzzle.feedback.idle");
  if (day?.status === "won") {
    feedbackKind = "won";
    feedbackText = t("pokePuzzle.feedback.won", { target: answerLabel });
  } else if (day?.status === "lost") {
    feedbackKind = "lost";
    feedbackText = t("pokePuzzle.feedback.lost", { target: answerLabel });
  } else if (feedback.kind === "wrong") {
    feedbackText = t("pokePuzzle.feedback.wrong");
  } else if (feedback.kind === "hint") {
    feedbackText = t("pokePuzzle.feedback.hint", { position: feedback.position ?? 1 });
  } else if (feedback.kind === "short") {
    feedbackText = t("pokePuzzle.feedback.short");
  } else if (feedback.kind === "duplicate") {
    feedbackText = t("pokePuzzle.feedback.duplicate");
  }

  const clueCaption =
    day?.mode === "types"
      ? t(
          profile?.types?.length === 2 ? "pokePuzzle.clue.typesHint" : "pokePuzzle.clue.typesHintSingle"
        )
      : day?.mode === "silhouette"
        ? t("pokePuzzle.clue.silhouetteHint")
        : null;

  const ModeIcon = day ? MODE_ICONS[day.mode] : GridIcon;

  return (
    <div className="pz-page">
      <div className="pz-backdrop" aria-hidden="true" />
      <div className="pz-frame">
        <header className="pz-hero">
          <div className="pz-hero__copy">
            <a className="pz-back" href="#/games">
              <ArrowLeftIcon size={13} aria-hidden="true" />
              {t("pokePuzzle.back")}
            </a>
            <p className="pz-kicker">
              <SparklesIcon size={13} aria-hidden="true" />
              {t("pokePuzzle.kicker")}
            </p>
            <h2 className="pz-title">
              {t("pokePuzzle.titleTop")}{" "}
              <span className="pz-title__accent">{t("pokePuzzle.titleAccent")}</span>
            </h2>
            <p className="pz-lead">{t("pokePuzzle.lead")}</p>
            <div className="pz-chips">
              <span className="pz-chip">
                <ClockIcon size={13} aria-hidden="true" />
                {t("pokePuzzle.chips.daily")}
              </span>
              <span className="pz-chip">
                <GridIcon size={13} aria-hidden="true" />
                {t("pokePuzzle.chips.guesses")}
              </span>
              <span className="pz-chip">
                <SparklesIcon size={13} aria-hidden="true" />
                {t("pokePuzzle.chips.hints")}
              </span>
            </div>
          </div>
          <aside className="pz-record" aria-labelledby="pz-record-title">
            <div className="pz-record__head">
              <div>
                <p className="pz-eyebrow">{t("pokePuzzle.record.eyebrow")}</p>
                <h3 id="pz-record-title">{t("pokePuzzle.record.title")}</h3>
                <p className="pz-record__sub">{t("pokePuzzle.record.sub")}</p>
              </div>
              <span className="pz-record__badge" aria-hidden="true">
                <TrophyIcon size={18} />
              </span>
            </div>
            <dl className="pz-record__grid">
              <div>
                <dt>{t("pokePuzzle.record.streak")}</dt>
                <dd>{stats.streak}</dd>
              </div>
              <div>
                <dt>{t("pokePuzzle.record.solved")}</dt>
                <dd>{stats.solved}</dd>
              </div>
              <div>
                <dt>{t("pokePuzzle.record.best")}</dt>
                <dd>{stats.bestStreak}</dd>
              </div>
            </dl>
          </aside>
        </header>

        {!day ? (
          <div className="pz-panel pz-loading" role="status">
            <span className="pz-loading__pokeball" aria-hidden="true">
              <PokeballIcon size={30} />
            </span>
            <p>{catalog ? t("pokePuzzle.loading") : t("pokePuzzle.noCatalog")}</p>
          </div>
        ) : (
          <>
            <div className="pz-tabs-row">
              <div className="pz-tabs" role="group" aria-label={t("pokePuzzle.tabs.label")}>
                {PUZZLE_MODES.map((mode) => {
                  const Icon = MODE_ICONS[mode];
                  const active = day.mode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      className={`pz-tab${active ? " is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => handleMode(mode)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span>{t(`pokePuzzle.modes.${mode}`)}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className={`pz-history-toggle${historyOpen ? " is-active" : ""}`}
                aria-expanded={historyOpen}
                aria-controls="pz-history-panel"
                onClick={() => setHistoryOpen((open) => !open)}
              >
                <ClockIcon size={15} aria-hidden="true" />
                <span>{t("pokePuzzle.history.toggle")}</span>
                {history.length > 0 && <span className="pz-history-count">{history.length}</span>}
              </button>
            </div>

            {historyOpen && (
              <section
                id="pz-history-panel"
                className="pz-history"
                aria-label={t("pokePuzzle.history.title")}
              >
                <div className="pz-history__head">
                  <div>
                    <p className="pz-eyebrow">{t("pokePuzzle.history.eyebrow")}</p>
                    <h3>{t("pokePuzzle.history.title")}</h3>
                  </div>
                  <button
                    type="button"
                    className="pz-history__close"
                    aria-label={t("pokePuzzle.history.close")}
                    onClick={() => setHistoryOpen(false)}
                  >
                    <CloseIcon size={15} aria-hidden="true" />
                  </button>
                </div>
                {history.length === 0 ? (
                  <p className="pz-history__empty">{t("pokePuzzle.history.empty")}</p>
                ) : (
                  <ul className="pz-history__list">
                    {history.map((round) => {
                      const name = speciesLabel(round.target);
                      return (
                        <li key={round.dayKey} className="pz-history__item">
                          <img
                            src={getPokemonImage(round.target, "thumb")}
                            alt=""
                            width={40}
                            height={40}
                            loading="lazy"
                          />
                          <div className="pz-history__copy">
                            <span className="pz-history__date">
                              {round.dayKey === todayKey
                                ? `${t("pokePuzzle.history.today")} · `
                                : ""}
                              {formatDayLabel(round.dayKey, locale)}
                            </span>
                            <strong>{name}</strong>
                          </div>
                          <div className="pz-history__meta">
                            <span
                              className={`pz-history__badge pz-history__badge--${round.status}`}
                            >
                              {round.status === "won"
                                ? t("pokePuzzle.history.solvedIn", {
                                    count: round.guesses.length,
                                    total: PUZZLE_MAX_GUESSES,
                                  })
                                : t("pokePuzzle.history.missed")}
                            </span>
                            <span className="pz-history__hints">
                              {t("pokePuzzle.history.hintsUsed", { count: round.hinted.length })}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            <div className="pz-layout">
              <div className="pz-game">
                <section
                  className={`pz-clue pz-clue--${day.mode}`}
                  aria-labelledby="pz-clue-title"
                >
                  <div className="pz-clue__head">
                    <div className="pz-clue__title-wrap">
                      <span className="pz-clue__icon" aria-hidden="true">
                        <ModeIcon size={18} />
                      </span>
                      <div>
                        <p className="pz-eyebrow">{t("pokePuzzle.clue.eyebrow")}</p>
                        <h3 id="pz-clue-title">{t(`pokePuzzle.modes.${day.mode}`)}</h3>
                      </div>
                    </div>
                    <span className="pz-day-pill">{dateLabel}</span>
                  </div>

                  {day.mode === "types" && (
                    <div className="pz-clue__body pz-clue__body--types">
                      <div className="pz-types">
                        {profile?.types?.length ? (
                          profile.types.map((type) => (
                            <TypeBadge key={type} type={type} size={22} />
                          ))
                        ) : (
                          <span className="pz-clue__fallback">{t("pokePuzzle.clue.noProfile")}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {day.mode === "description" && (
                    <div className="pz-clue__body pz-clue__body--description">
                      {profile ? (
                        <p className="pz-description">{descriptionSentence(profile, t)}</p>
                      ) : (
                        <p className="pz-description">{t("pokePuzzle.clue.noProfile")}</p>
                      )}
                    </div>
                  )}

                  {day.mode === "silhouette" && (
                    <div className="pz-clue__body pz-clue__body--silhouette">
                      <div
                        className={`pz-silhouette${
                          day.status !== "playing" ? " is-revealed" : ""
                        }`}
                      >
                        {answerImage && (
                          <img src={answerImage} alt="" draggable={false} />
                        )}
                      </div>
                    </div>
                  )}

                  {clueCaption && <p className="pz-clue__caption">{clueCaption}</p>}
                </section>

                <section className="pz-board-panel" aria-label={t("pokePuzzle.board.label")}>
                  {day.status !== "playing" && (
                    <div
                      className={`pz-result pz-result--${day.status}`}
                      role="status"
                      aria-live="polite"
                    >
                      <div className="pz-result__art">
                        <img src={answerImage} alt="" />
                      </div>
                      <div className="pz-result__copy">
                        <p className="pz-kicker">
                          <TrophyIcon size={13} aria-hidden="true" />
                          {t(
                            day.status === "won"
                              ? "pokePuzzle.result.wonKicker"
                              : "pokePuzzle.result.lostKicker"
                          )}
                        </p>
                        <h3>
                          {t(
                            day.status === "won"
                              ? "pokePuzzle.result.wonTitle"
                              : "pokePuzzle.result.lostTitle"
                          )}
                        </h3>
                        <p className="pz-result__name">
                          {answerLabel}
                          {profile?.id ? (
                            <span className="pz-result__num">
                              #{String(profile.id).padStart(4, "0")}
                            </span>
                          ) : null}
                        </p>
                        <p className="pz-result__detail">
                          {t(
                            day.status === "won"
                              ? "pokePuzzle.result.wonDetail"
                              : "pokePuzzle.result.lostDetail",
                            { count: day.guesses.length, target: answerLabel }
                          )}
                        </p>
                        <p className="pz-result__next">{t("pokePuzzle.result.nextPuzzle")}</p>
                      </div>
                    </div>
                  )}

                  <div className="pz-board">
                    {day.guesses.map((entry, index) => (
                      <GuessRow
                        key={`${entry.guess}-${index}`}
                        guess={entry.guess}
                        marks={entry.marks}
                        label={t("pokePuzzle.board.guessLabel", { number: index + 1 })}
                      />
                    ))}
                    {day.status === "playing" && (
                      <GuessRow
                        guess={composed}
                        hinted={day.hinted}
                        current
                        length={day.letters.length}
                        label={t("pokePuzzle.board.currentLabel")}
                      />
                    )}
                  </div>

                  {day.status === "playing" && (
                    <p
                      className={`pz-feedback pz-feedback--${feedbackKind}`}
                      role="status"
                      aria-live="polite"
                    >
                      {feedbackText}
                    </p>
                  )}

                  <div className="pz-legend" aria-label={t("pokePuzzle.legend.label")}>
                    <span>
                      <i className="pz-dot pz-dot--correct" aria-hidden="true" />
                      {t("pokePuzzle.legend.correct")}
                    </span>
                    <span>
                      <i className="pz-dot pz-dot--present" aria-hidden="true" />
                      {t("pokePuzzle.legend.present")}
                    </span>
                    <span>
                      <i className="pz-dot pz-dot--absent" aria-hidden="true" />
                      {t("pokePuzzle.legend.absent")}
                    </span>
                  </div>

                  {day.status === "playing" && (
                    <div className="pz-actions">
                      <p className="pz-actions__count">
                        {t("pokePuzzle.status.guesses")}{" "}
                        <strong>
                          {day.guesses.length} / {PUZZLE_MAX_GUESSES}
                        </strong>
                      </p>
                      <button
                        type="button"
                        className="pz-hint-btn"
                        onClick={handleHint}
                        disabled={day.hinted.length >= PUZZLE_MAX_HINTS}
                      >
                        <SparklesIcon size={14} aria-hidden="true" />
                        {t("pokePuzzle.status.hintButtonCount", {
                          used: day.hinted.length,
                          total: PUZZLE_MAX_HINTS,
                        })}
                      </button>
                    </div>
                  )}
                </section>

                {day.status === "playing" && (
                  <div
                    className="pz-keyboard"
                    role="group"
                    aria-label={t("pokePuzzle.keyboard.label")}
                  >
                    <div className="pz-keyrow">
                      {"QWERTYUIOP".split("").map((letter) => (
                        <button
                          key={letter}
                          type="button"
                          className="pz-key"
                          data-pz-key
                          onClick={() => handleLetter(letter)}
                          disabled={draft.length >= freeSlots}
                          aria-label={t("pokePuzzle.keyboard.letterAria", { letter })}
                        >
                          {letter}
                        </button>
                      ))}
                    </div>
                    <div className="pz-keyrow pz-keyrow--second">
                      {"ASDFGHJKL".split("").map((letter) => (
                        <button
                          key={letter}
                          type="button"
                          className="pz-key"
                          data-pz-key
                          onClick={() => handleLetter(letter)}
                          disabled={draft.length >= freeSlots}
                          aria-label={t("pokePuzzle.keyboard.letterAria", { letter })}
                        >
                          {letter}
                        </button>
                      ))}
                    </div>
                    <div className="pz-keyrow pz-keyrow--third">
                      <button
                        type="button"
                        className="pz-key pz-key--wide"
                        data-pz-key
                        onClick={handleSubmit}
                        disabled={!ready}
                        aria-label={t("pokePuzzle.keyboard.enter")}
                      >
                        <span aria-hidden="true">↵</span>
                      </button>
                      {"ZXCVBNM".split("").map((letter) => (
                        <button
                          key={letter}
                          type="button"
                          className="pz-key"
                          data-pz-key
                          onClick={() => handleLetter(letter)}
                          disabled={draft.length >= freeSlots}
                          aria-label={t("pokePuzzle.keyboard.letterAria", { letter })}
                        >
                          {letter}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="pz-key pz-key--wide"
                        data-pz-key
                        onClick={handleBackspace}
                        disabled={draft.length === 0}
                        aria-label={t("pokePuzzle.keyboard.backspace")}
                      >
                        <span aria-hidden="true">⌫</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <aside className="pz-aside">
                <section className="pz-side-card">
                  <h3>{t("pokePuzzle.status.title")}</h3>
                  <dl className="pz-side-stats">
                    <div>
                      <dt>{t("pokePuzzle.status.guesses")}</dt>
                      <dd>
                        {day.guesses.length}
                        <span> / {PUZZLE_MAX_GUESSES}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>{t("pokePuzzle.status.hints")}</dt>
                      <dd>
                        {day.hinted.length}
                        <span> / {PUZZLE_MAX_HINTS}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>{t("pokePuzzle.status.letters")}</dt>
                      <dd>{day.letters.length}</dd>
                    </div>
                  </dl>
                </section>
                <section className="pz-side-card">
                  <h3>{t("pokePuzzle.how.title")}</h3>
                  <ol className="pz-howto">
                    <li>{t("pokePuzzle.how.step1")}</li>
                    <li>{t("pokePuzzle.how.step2")}</li>
                    <li>{t("pokePuzzle.how.step3")}</li>
                  </ol>
                  <p className="pz-side-note">{t("pokePuzzle.how.streakNote")}</p>
                </section>
              </aside>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
