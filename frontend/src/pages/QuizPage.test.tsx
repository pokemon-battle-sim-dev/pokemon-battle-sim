import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuizPage } from "./QuizPage";

describe("QuizPage", () => {
  it("renders the hub shell, three mode tabs and a loading state while the catalog warms up", () => {
    const html = renderToStaticMarkup(<QuizPage catalog={null} />);
    expect(html).toContain('data-testid="quiz-page"');
    expect(html).toContain('id="quiz-title"');
    expect(html).toContain("By generation");
    expect(html).toContain("By category");
    expect(html).toContain("Daily quiz");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Warming up the quiz");
  });
});
