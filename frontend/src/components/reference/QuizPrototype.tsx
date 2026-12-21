import { useState } from "react";
import { useTranslation } from "react-i18next";
import { QUIZ_QUESTIONS, type QuizQuestion } from "./quizData";
import { answerQuiz, initialQuizRun, nextQuiz, type QuizRun } from "./quizRun";

/**
 * A self-contained five-question quiz. This is the one "prototype" page in the
 * reference catalog: it really works, but only in the browser tab — nothing is
 * persisted and the questions are a fixed sample set.
 */
export function QuizPrototype() {
  const { t } = useTranslation();
  const [run, setRun] = useState<QuizRun>(initialQuizRun);
  const { index, selected, score, done } = run;

  const total = QUIZ_QUESTIONS.length;
  const question: QuizQuestion = QUIZ_QUESTIONS[index];
  const isCorrect = selected === question.answer;
  const isLast = index === total - 1;

  const choose = (option: string) => setRun((current) => answerQuiz(current, option));
  const advance = () => setRun((current) => nextQuiz(current));
  const restart = () => setRun(initialQuizRun());

  if (done) {
    return (
      <section
        className="ref-quiz flex flex-col gap-4 rounded-2xl border border-border bg-surface-raised p-5 shadow-lg sm:p-7"
        data-testid="ref-quiz-result"
        aria-live="polite"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          {t("reference.quiz.resultKicker")}
        </p>
        <h2 className="font-heading text-2xl font-extrabold text-fg">
          {t("reference.quiz.resultTitle", { score, total })}
        </h2>
        <p className="text-sm text-fg-secondary">{t("reference.quiz.resultBody")}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary no-underline transition-colors hover:bg-primary/90 hover:text-on-primary"
            onClick={restart}
            data-testid="ref-quiz-restart"
          >
            {t("reference.quiz.restart")}
          </button>
          <a
            href="#/pokedex"
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-fg no-underline transition-colors hover:border-border-strong hover:text-fg"
          >
            {t("reference.quiz.explorePokedex")}
          </a>
        </div>
      </section>
    );
  }

  return (
    <section
      className="ref-quiz flex flex-col gap-5 rounded-2xl border border-border bg-surface-raised p-5 shadow-lg sm:p-7"
      data-testid="ref-quiz"
    >
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          {t("reference.quiz.progress", { current: index + 1, total })}
        </p>
        <div className="flex items-center gap-2" aria-hidden="true">
          {QUIZ_QUESTIONS.map((item, itemIndex) => (
            <span
              key={item.id}
              className={
                "h-1.5 flex-1 rounded-full " +
                (itemIndex < index || (itemIndex === index && selected !== null)
                  ? "bg-primary"
                  : itemIndex === index
                    ? "bg-primary/40"
                    : "bg-surface-active")
              }
            />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold text-fg">{t("reference.quiz.prompt")}</p>
        <blockquote className="rounded-xl border-l-2 border-primary bg-surface px-4 py-3 text-sm italic text-fg-secondary sm:text-base">
          “{question.entry}”
        </blockquote>
        <div className="flex flex-wrap gap-1.5">
          {question.types.map((type) => (
            <span
              key={type}
              className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-muted"
            >
              {type}
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label={t("reference.quiz.optionsLabel")}>
        {question.options.map((option) => {
          const answered = selected !== null;
          const chosen = selected === option;
          const right = answered && option === question.answer;
          const tone = !answered
            ? "border-border bg-surface text-fg hover:border-border-strong hover:bg-surface-hover"
            : right
              ? "border-success bg-surface text-fg"
              : chosen
                ? "border-danger bg-surface text-fg"
                : "border-border bg-surface text-muted";
          return (
            <button
              key={option}
              type="button"
              disabled={answered}
              onClick={() => choose(option)}
              className={`ref-quiz-option flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors disabled:cursor-default ${tone}`}
              data-testid={`ref-quiz-option-${option}`}
            >
              <span>{option}</span>
              {right ? (
                <span className="text-xs font-bold text-success">✓</span>
              ) : chosen ? (
                <span className="text-xs font-bold text-danger">✕</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3" aria-live="polite">
        <p
          className={
            "text-sm font-semibold " +
            (selected === null ? "text-muted" : isCorrect ? "text-success" : "text-danger")
          }
          data-testid="ref-quiz-feedback"
        >
          {selected === null
            ? t("reference.quiz.pick")
            : isCorrect
              ? t("reference.quiz.correct")
              : t("reference.quiz.wrong", { answer: question.answer })}
        </p>
        {selected !== null ? (
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary/90"
            onClick={advance}
            data-testid="ref-quiz-next"
          >
            {isLast ? t("reference.quiz.seeResult") : t("reference.quiz.next")}
          </button>
        ) : null}
      </div>
    </section>
  );
}
