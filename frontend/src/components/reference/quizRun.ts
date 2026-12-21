// Pure state transitions for the local quiz prototype, kept out of the
// component so the scoring rules can be unit-tested without a DOM.
import { QUIZ_QUESTIONS } from "./quizData";

export interface QuizRun {
  index: number;
  /** Option the player picked for the current question, or null while it is open. */
  selected: string | null;
  score: number;
  done: boolean;
}

export function initialQuizRun(): QuizRun {
  return { index: 0, selected: null, score: 0, done: false };
}

/** Records one answer. A second answer on the same question is ignored. */
export function answerQuiz(run: QuizRun, option: string): QuizRun {
  if (run.done || run.selected !== null) return run;
  const question = QUIZ_QUESTIONS[run.index];
  if (!question || !question.options.includes(option)) return run;
  return {
    ...run,
    selected: option,
    score: option === question.answer ? run.score + 1 : run.score,
  };
}

/** Moves past an answered question; the last one closes the run instead. */
export function nextQuiz(run: QuizRun): QuizRun {
  if (run.done || run.selected === null) return run;
  if (run.index >= QUIZ_QUESTIONS.length - 1) return { ...run, done: true };
  return { ...run, index: run.index + 1, selected: null };
}
