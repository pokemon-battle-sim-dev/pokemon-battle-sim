import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { REFERENCE_PAGES, REFERENCE_PAGE_IDS } from "./catalog";
import { QUIZ_QUESTIONS } from "./quizData";
import { ReferencePage } from "./ReferencePage";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) =>
        options ? `${key} ${JSON.stringify(options)}` : key,
      i18n: { language: "en" },
    }),
  };
});

function render(pageId: string | null | undefined): string {
  return renderToStaticMarkup(createElement(ReferencePage, { pageId }));
}

describe("ReferencePage", () => {
  it("renders every catalog page with its kind badge and honest status note", () => {
    for (const spec of REFERENCE_PAGES) {
      const html = render(spec.id);
      expect(html).toContain(`data-page="${spec.id}"`);
      expect(html).toContain(`data-kind="${spec.kind}"`);
      expect(html).toContain(`data-testid="reference-page-${spec.id}"`);
      expect(html).toContain(`data-testid="reference-kind-badge"`);
      expect(html).toContain(`reference.kind${spec.kind.charAt(0).toUpperCase()}${spec.kind.slice(1)}`);
      // React escapes ampersands in text nodes ("Meta & tournaments").
      expect(html).toContain(spec.title.replace(/&/g, "&amp;"));
      // The honest note is always on the page.
      expect(html).toContain('data-testid="reference-status-note"');
      expect(html).toContain(spec.statusNote.slice(0, 24));
      // A way back home is always present.
      expect(html).toContain('href="#/"');
    }
  });

  it("renders sample cards and jump actions for the read-only previews", () => {
    const journeys = render("journeys");
    expect(journeys).toContain("Level 1 · First steps");
    expect(journeys).toContain('data-testid="reference-actions"');
    expect(journeys).toContain('href="#/team"');

    const meta = render("meta");
    expect(meta).toContain("Sneasler");
    expect(meta).toContain("41.4% usage");

    const library = render("library");
    expect(library).toContain("Thunderbolt");
    expect(library).toContain("Leftovers");

    const gyms = render("gyms");
    expect(gyms).toContain("Brock");
    expect(gyms).toContain("Boulder Badge");
    expect(gyms).toContain("Blue");
  });

  it("shows deferred pages as an explanation, never with a mock interactive widget", () => {
    const forum = render("forum");
    expect(forum).toContain('data-kind="deferred"');
    expect(forum).toContain("Daily log");
    expect(forum).not.toContain("<button");

    const puzzle = render("pokepuzzle");
    expect(puzzle).toContain('data-kind="deferred"');
    expect(puzzle).not.toContain("<button");
    expect(puzzle).not.toContain('data-testid="ref-quiz"');
  });

  it("draws the static tier-list board only on the tier-list page", () => {
    const tierlist = render("tierlist");
    expect(tierlist).toContain('data-testid="reference-tier-board"');
    for (const tier of ["S", "A", "B", "C", "D"]) {
      expect(tierlist).toContain(`>${tier}<`);
    }
    expect(tierlist).toContain("Mewtwo");
    for (const id of REFERENCE_PAGE_IDS.filter((value) => value !== "tierlist")) {
      expect(render(id)).not.toContain('data-testid="reference-tier-board"');
    }
  });

  it("renders the quiz prototype as an interactive first question with no result yet", () => {
    const quiz = render("quiz");
    expect(quiz).toContain('data-testid="ref-quiz"');
    // React escapes the quotes in interpolated text nodes.
    expect(quiz).toContain("current&quot;:1");
    expect(quiz).toContain("total&quot;:5");
    expect(quiz).toContain("reference.quiz.pick");
    const first = QUIZ_QUESTIONS[0];
    expect(quiz).toContain(first.entry);
    for (const option of first.options) {
      expect(quiz).toContain(`data-testid="ref-quiz-option-${option}"`);
    }
    expect(quiz).not.toContain('data-testid="ref-quiz-result"');
    expect(quiz).not.toContain('data-testid="ref-quiz-next"');
  });

  it("answers unknown reference ids with an honest not-found sheet", () => {
    for (const bad of [null, undefined, "", "nope", "tower"]) {
      const html = render(bad);
      expect(html).toContain('data-testid="reference-not-found"');
      expect(html).toContain("reference.notFoundTitle");
      expect(html).toContain('href="#/"');
      expect(html).not.toContain('data-testid="reference-kind-badge"');
    }
  });
});
