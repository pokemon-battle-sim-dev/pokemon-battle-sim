import { describe, expect, it } from "vitest";
import { QUIZ_QUESTIONS } from "./quizData";
import { answerQuiz, initialQuizRun, nextQuiz } from "./quizRun";

describe("quiz run", () => {
  it("starts on the first question with nothing selected", () => {
    expect(initialQuizRun()).toEqual({ index: 0, selected: null, score: 0, done: false });
  });

  it("ignores a move to the next question before an answer", () => {
    const run = initialQuizRun();
    expect(nextQuiz(run)).toBe(run);
  });

  it("scores a correct answer once and ignores a second pick", () => {
    const first = QUIZ_QUESTIONS[0];
    const wrongOption = first.options.find((option) => option !== first.answer)!;
    const answered = answerQuiz(initialQuizRun(), first.answer);
    expect(answered.selected).toBe(first.answer);
    expect(answered.score).toBe(1);
    // A second click on the same question changes nothing.
    expect(answerQuiz(answered, wrongOption)).toBe(answered);
    expect(answerQuiz(answered, wrongOption).score).toBe(1);
  });

  it("does not award a point for a wrong answer", () => {
    const first = QUIZ_QUESTIONS[0];
    const wrongOption = first.options.find((option) => option !== first.answer)!;
    const answered = answerQuiz(initialQuizRun(), wrongOption);
    expect(answered.selected).toBe(wrongOption);
    expect(answered.score).toBe(0);
  });

  it("rejects options that are not on the card", () => {
    const run = initialQuizRun();
    expect(answerQuiz(run, "MissingNo.")).toBe(run);
  });

  it("walks all five questions and closes the run at the end", () => {
    let run = initialQuizRun();
    for (let i = 0; i < QUIZ_QUESTIONS.length; i += 1) {
      expect(run.index).toBe(i);
      expect(run.done).toBe(false);
      run = answerQuiz(run, QUIZ_QUESTIONS[i].answer);
      run = nextQuiz(run);
    }
    const last = QUIZ_QUESTIONS[QUIZ_QUESTIONS.length - 1];
    expect(run).toEqual({ index: QUIZ_QUESTIONS.length - 1, selected: last.answer, score: 5, done: true });
    // A finished run is frozen.
    expect(answerQuiz(run, QUIZ_QUESTIONS[0].answer)).toBe(run);
    expect(nextQuiz(run)).toBe(run);
  });

  it("clears the selection when moving on", () => {
    const first = QUIZ_QUESTIONS[0];
    const moved = nextQuiz(answerQuiz(initialQuizRun(), first.answer));
    expect(moved).toEqual({ index: 1, selected: null, score: 1, done: false });
  });
});
