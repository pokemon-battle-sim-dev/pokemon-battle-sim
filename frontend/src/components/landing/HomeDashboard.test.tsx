import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PublicAccountProfile } from "../../data/accountStore";
import type { TrainerStats } from "../../utils/trainerProfile";
import { HomeDashboard, type HomeDashboardProps } from "./HomeDashboard";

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

const NOW = new Date(2026, 11, 22, 18, 0, 0, 0);
const noop = () => undefined;

function makeAccount(): PublicAccountProfile {
  return {
    username: "tester",
    displayName: "QA Trainer",
    savedTeams: [{}, {}],
    battleHistory: [
      { endedAt: new Date(2026, 11, 21, 12, 0, 0, 0).getTime() },
      { endedAt: new Date(2026, 11, 22, 9, 0, 0, 0).getTime() },
    ],
  } as unknown as PublicAccountProfile;
}

function makeStats(): TrainerStats {
  return {
    wins: 4,
    points: 92,
    activeTitle: { nameEn: "Rookie Trainer", nameZh: "新手训练家" },
    nextTitle: { nameEn: "Kanto Challenger", nameZh: "关都挑战者" },
  } as unknown as TrainerStats;
}

function render(overrides: Partial<HomeDashboardProps> = {}): string {
  return renderToStaticMarkup(
    createElement(HomeDashboard, {
      account: null,
      stats: makeStats(),
      now: NOW,
      onStart: noop,
      onOpenAccount: noop,
      ...overrides,
    }),
  );
}

describe("HomeDashboard structure", () => {
  it("renders the main column and the four-card rail", () => {
    const html = render({ account: makeAccount(), onDaily: noop });
    expect(html).toContain('data-testid="home-dashboard"');
    expect(html).toContain('class="home-hub__main"');
    expect(html).toContain('class="home-hub__rail"');
    expect(html).toContain('aria-label="landing.home.railAria"');
    expect(html).toContain('class="home-rail-card home-streak"');
    expect(html).toContain('class="home-rail-card home-mime"');
    expect(html).toContain('class="home-rail-card home-center"');
    expect(html).toContain('class="home-rail-card home-onboard"');
    expect(html).toContain("landing.home.mimeTitle");
    expect(html).toContain("landing.home.centerTitle");
    expect(html).toContain("landing.home.onboardTitle");
  });

  it("renders the champion hero, Today's route and the single primary CTA", () => {
    const html = render({ onDaily: noop });
    expect(html).toContain("landing.home.championTitle");
    expect(html).toContain('id="home-champion-title"');
    expect(html).toContain("landing.home.routeTitle");
    expect(html.match(/class="home-route-card /g)).toHaveLength(3);
    expect(html).toContain('href="#/ref/quiz"');
    expect(html).toContain('href="#/ref/tierlist"');
    expect(html).toContain('href="#/games"');
    expect(html.match(/class="home-cta"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="landing.home.heroCtaAria"');
    expect(html).toContain("landing.home.buildCta");
  });

  it("offers the Battle Tower entry card when the tower route is wired", () => {
    const html = render({ onDaily: noop, onTower: noop });
    expect(html).toContain('data-testid="tower-entry-card"');
    expect(html).toContain("tower.entry.title");
    expect(html).toContain("tower.entry.cta");
    expect(html.match(/class="home-route-card /g)).toHaveLength(3);
  });

  it("renders seven weekday dots with the real active days and today marked", () => {
    const html = render({ account: makeAccount(), onDaily: noop });
    expect(html.match(/class="home-streak__day[^"]*"/g)).toHaveLength(7);
    expect(html.match(/is-today/g)).toHaveLength(1);
    expect(html.match(/is-lit/g)).toHaveLength(2);
    expect(html.match(/is-future/g)).toHaveLength(5);
    expect(html).toContain('aria-current="date"');
    expect(html).toContain('aria-label="landing.home.dayAria"');
  });

  it("shows an honest disabled Daily Mime and the Center statuses", () => {
    const html = render();
    expect(html).toContain('class="home-mime__play" disabled=""');
    expect(html).toContain("landing.home.mimeSoon");
    expect(html).toContain("landing.home.centerPuzzleStatus");
    expect(html).toContain("landing.home.centerChampionStatus");
    expect(html).toContain("landing.home.centerDiaryStatus");
  });

  it("switches trainer-facing copy between guest and signed-in", () => {
    const guest = render();
    const user = render({ account: makeAccount() });
    expect(guest).toContain("landing.home.greetingGuestChip");
    expect(guest).not.toContain("landing.home.greetingUserChip");
    expect(guest).toContain("landing.home.onboardGuestCta");
    expect(user).toContain("landing.home.greetingUserChip");
    expect(user).not.toContain("landing.home.greetingGuestChip");
    expect(user).toContain("landing.home.onboardUserCta");
    expect(user).not.toContain("landing.home.onboardGuestCta");
  });

  it("reports loading and offline with compact notices, not the debug pipeline", () => {
    const loading = render({ loading: true, loadingStep: 2, loadingTotal: 5 });
    const offline = render({ offline: true, onRetry: noop, onLocalBattle: noop });
    expect(loading).toContain('role="status"');
    expect(loading).toContain("home-notice__spinner");
    expect(offline).toContain('role="alert"');
    expect(offline).toContain("landing.retry");
    expect(offline).toContain("landing.localBattleCta");
    for (const html of [loading, offline]) {
      expect(html).not.toMatch(/Offline-First|offline-first|loadviz|LoadingVisualizer/i);
      expect(html).not.toContain("loadingStep");
    }
  });

  it("uses seasonal copy outside the wrapped window", () => {
    const html = render({ now: new Date(2026, 6, 10, 9, 0, 0, 0) });
    expect(html).toContain("landing.home.bannerKickerSeason");
    expect(html).toContain("landing.home.bannerTitleNew");
    expect(html).toContain("landing.home.greeting.morning");
  });
});
