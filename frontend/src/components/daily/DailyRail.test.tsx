import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TeamEntryInput } from "../../types";
import {
  defaultDailyState,
  getDailyInfo,
  type DailyBoss,
  type DailyChallengeState,
} from "../../utils/dailyChallenge";
import { getDailyCopy } from "../../utils/dailyCopy";
import { DailyRail } from "./DailyRail";

const TODAY = "2026-12-22";
const info = getDailyInfo(TODAY);

function bossEntry(id: string, name: string): TeamEntryInput {
  return {
    id,
    pokemon: {
      name,
      nickname: "",
      types: ["grass"],
      level: 50,
    },
  } as unknown as TeamEntryInput;
}

const boss: DailyBoss = {
  info,
  entries: [bossEntry("lead", "bulbasaur"), bossEntry("second", "ivysaur")],
};

function stateWithToday(): DailyChallengeState {
  return {
    ...defaultDailyState(),
    currentStreak: 2,
    totalWins: 3,
    totalAttempts: 6,
    days: {
      [TODAY]: {
        attempts: 2,
        won: true,
        firstWinTurns: 4,
        firstWinAt: 1_790_000_000_000,
        tierId: info.tierId,
        bossSpecies: ["bulbasaur", "ivysaur"],
        teamNames: ["pikachu"],
      },
    },
  };
}

describe("DailyRail", () => {
  it("renders the team of the day and today's real ranking in the default tab", () => {
    const copy = getDailyCopy("en");
    const markup = renderToStaticMarkup(
      createElement(DailyRail, {
        info,
        boss,
        state: stateWithToday(),
        todayKey: TODAY,
        copy,
        lang: "en",
        trainerName: "Ash",
      }),
    ).split("&#x27;").join("'");

    expect(markup).toContain(`aria-label="${copy.ranking.railAria}"`);
    expect(markup).toContain('id="daily-team-title"');
    expect(markup).toContain(copy.ranking.teamOfDay);
    expect(markup).toContain("Bulbasaur · Lead");
    expect(markup).toContain("Ivysaur");
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('id="daily-tab-daily"');
    expect(markup).toContain('id="daily-tab-yours"');
    expect(markup).toContain('id="daily-tab-week"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain("Today's ranking");
    expect(markup).toContain("Today's games 1/1");
    expect(markup).toContain("Ash");
    expect(markup).toContain("Won in 4 turns · 2 attempts");
    expect(markup).toContain(`+${info.tier.baseCp} CP`);
    expect(markup).toContain(copy.ranking.localNote);
    expect(markup).toContain(copy.ranking.streak);
    expect(markup).toContain(copy.ranking.wins);
    expect(markup).toContain(copy.ranking.days);
    expect(markup).toContain('class="daily-stats"');
  });

  it("shows an honest empty state with 0/1 daily games and no placeholder rows", () => {
    const copy = getDailyCopy("en");
    const markup = renderToStaticMarkup(
      createElement(DailyRail, {
        info,
        boss,
        state: defaultDailyState(),
        todayKey: TODAY,
        copy,
        lang: "en",
        trainerName: null,
      }),
    ).split("&#x27;").join("'");

    expect(markup).toContain("Today's games 0/1");
    expect(markup).toContain(copy.ranking.empty.daily);
    expect(markup).not.toContain('class="daily-ranking__rows"');
    expect(markup).not.toContain("daily-row");
  });

  it("uses the Chinese rail copy when the interface language is Chinese", () => {
    const copy = getDailyCopy("zh");
    const markup = renderToStaticMarkup(
      createElement(DailyRail, {
        info,
        boss,
        state: stateWithToday(),
        todayKey: TODAY,
        copy,
        lang: "zh",
        trainerName: null,
      }),
    );

    expect(markup).toContain("今日队伍");
    expect(markup).toContain("今日排名");
    expect(markup).toContain("今日战局 1/1");
    expect(markup).toContain("你");
    expect(markup).toContain("本地训练日志");
  });
});
