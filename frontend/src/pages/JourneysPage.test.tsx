import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { JOURNEY_LEVELS } from "../content/journeys";
import { JourneysPage } from "./JourneysPage";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { language: "en" },
    }),
  };
});

// The page reads device storage in its state initialisers; outside a browser
// it must simply start with an empty, honest ladder.
const html = renderToStaticMarkup(createElement(JourneysPage));

describe("JourneysPage", () => {
  it("renders the hero, the ladder and the badge case", () => {
    expect(html).toContain('data-testid="journeys-page"');
    expect(html).toContain("journeysPage.title");
    expect(html).toContain("journeysPage.note");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain("journeysPage.badgeSectionTitle");
    for (const level of JOURNEY_LEVELS) {
      expect(html).toContain(`data-testid="journey-level-${level.id}"`);
      expect(html).toContain(`data-testid="journey-badge-${level.id}"`);
      expect(html).toContain(level.title.en);
      expect(html).toContain(level.badge.name.en);
    }
  });

  it("opens only the first level and keeps the other five collapsed", () => {
    const expanded = html.match(/aria-expanded="true"/g) ?? [];
    expect(expanded).toHaveLength(1);
    expect(html).toContain(`data-testid="journey-mission-${JOURNEY_LEVELS[0].missions[0].id}"`);
    expect(html).not.toContain(`data-testid="journey-mission-${JOURNEY_LEVELS[1].missions[0].id}"`);
  });

  it("starts every mission unticked and every badge unearned", () => {
    const first = JOURNEY_LEVELS[0];
    for (const mission of first.missions) {
      expect(html).toContain(`data-testid="journey-mission-${mission.id}"`);
      expect(html).toContain('aria-checked="false"');
    }
    expect(html).not.toContain('aria-checked="true"');
    expect((html.match(/data-earned="false"/g) ?? []).length).toBe(JOURNEY_LEVELS.length);
  });

  it("links each open-level mission to the page that teaches it", () => {
    const linked = JOURNEY_LEVELS[0].missions.filter((mission) => mission.to);
    for (const mission of linked) {
      expect(html).toContain(`href="${mission.to}"`);
    }
  });
});
