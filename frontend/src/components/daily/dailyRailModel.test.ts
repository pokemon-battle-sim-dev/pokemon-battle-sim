import { describe, expect, it } from "vitest";
import {
  defaultDailyState,
  getDailyInfo,
  type DailyChallengeState,
  type DailyDayRecord,
} from "../../utils/dailyChallenge";
import {
  getDailyRankingEntries,
  summarizeDailyRail,
  type DailyRankingTab,
} from "./dailyRailModel";

const TODAY = "2026-12-22";

function record(overrides: Partial<DailyDayRecord> = {}): DailyDayRecord {
  return {
    attempts: 1,
    won: true,
    firstWinTurns: 5,
    firstWinAt: null,
    tierId: "T3",
    bossSpecies: ["garchomp"],
    teamNames: ["venusaur"],
    ...overrides,
  };
}

function stateWith(
  days: DailyChallengeState["days"],
  overrides: Partial<DailyChallengeState> = {},
): DailyChallengeState {
  const totalWins = Object.values(days).filter((day) => day.won).length;
  const totalAttempts = Object.values(days).reduce((sum, day) => sum + day.attempts, 0);
  return {
    ...defaultDailyState(),
    days,
    totalWins,
    totalAttempts,
    currentStreak: 2,
    bestStreak: 4,
    lifetimeCp: 90,
    ...overrides,
  };
}

describe("summarizeDailyRail", () => {
  it("counts only real activity for today, streaks, wins and active days", () => {
    const state = stateWith({
      "2026-12-22": record({ attempts: 2, firstWinTurns: 4 }),
      "2026-12-21": record({ attempts: 1, firstWinTurns: 6 }),
      "2026-12-20": record({ attempts: 3, won: false, firstWinTurns: null }),
      "2026-12-19": record({ attempts: 1, firstWinTurns: 2 }),
      "2026-12-10": record({ attempts: 1, firstWinTurns: 1 }),
    });

    const summary = summarizeDailyRail(state, TODAY);

    expect(summary).toMatchObject({
      streak: 2,
      wins: 4,
      activeDays: 5,
      todayGames: 1,
      todayGamesTotal: 1,
      todayAttempts: 2,
      todayWon: true,
      todayTurns: 4,
      todayBaseCp: getDailyInfo(TODAY).tier.baseCp,
    });
    expect(summary.todayRecord?.teamNames).toEqual(["venusaur"]);
  });

  it("keeps today at 0/1 when there is no settled win yet", () => {
    const empty = summarizeDailyRail(defaultDailyState(), TODAY);
    expect(empty).toMatchObject({
      streak: 0,
      wins: 0,
      activeDays: 0,
      todayGames: 0,
      todayGamesTotal: 1,
      todayAttempts: 0,
      todayWon: false,
      todayRecord: null,
    });

    const attemptsOnly = summarizeDailyRail(
      stateWith({ [TODAY]: record({ attempts: 2, won: false, firstWinTurns: null }) }),
      TODAY,
    );
    expect(attemptsOnly.todayGames).toBe(0);
    expect(attemptsOnly.todayAttempts).toBe(2);
    expect(attemptsOnly.activeDays).toBe(1);
  });
});

describe("getDailyRankingEntries", () => {
  const state = stateWith({
    "2026-12-22": record({ attempts: 2, firstWinTurns: 4 }),
    "2026-12-21": record({ attempts: 1, firstWinTurns: 6 }),
    "2026-12-20": record({ attempts: 3, won: false, firstWinTurns: null }),
    "2026-12-19": record({ attempts: 1, firstWinTurns: 2 }),
    "2026-12-10": record({ attempts: 1, firstWinTurns: 1 }),
  });

  it("shows today's settled result only on the Daily tab", () => {
    const rows = getDailyRankingEntries("daily", state, TODAY);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "day",
      dayKey: TODAY,
      attempts: 2,
      won: true,
      turns: 4,
      baseCp: getDailyInfo(TODAY).tier.baseCp,
    });
    expect(getDailyRankingEntries("daily", defaultDailyState(), TODAY)).toEqual([]);
  });

  it("builds one lifetime row from local totals on the Yours tab", () => {
    const rows = getDailyRankingEntries("yours", state, TODAY);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: "lifetime",
      kind: "lifetime",
      dayKey: null,
      attempts: 8,
      wins: 4,
      baseCp: 90,
      bestStreak: 4,
    });
    expect(getDailyRankingEntries("yours", defaultDailyState(), TODAY)).toEqual([]);
  });

  it("keeps wins ahead of losses, then orders wins by fewer turns, within seven days", () => {
    const rows = getDailyRankingEntries("week", state, TODAY);
    expect(rows.map((row) => row.dayKey)).toEqual([
      "2026-12-19",
      "2026-12-22",
      "2026-12-21",
      "2026-12-20",
    ]);
    expect(rows[rows.length - 1]).toMatchObject({ won: false, turns: null, attempts: 3 });
    expect(rows.some((row) => row.dayKey === "2026-12-10")).toBe(false);
  });

  it("limits the Week view to four rows and tolerates missing win turns", () => {
    const days = {
      "2026-12-22": record({ firstWinTurns: null }),
      "2026-12-21": record({ firstWinTurns: 3 }),
      "2026-12-20": record({ firstWinTurns: 4 }),
      "2026-12-19": record({ firstWinTurns: 5 }),
      "2026-12-18": record({ firstWinTurns: 6 }),
    };
    const rows = getDailyRankingEntries("week", stateWith(days), TODAY);
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.dayKey)).toEqual([
      "2026-12-21",
      "2026-12-20",
      "2026-12-19",
      "2026-12-18",
    ]);
  });

  it.each<DailyRankingTab>(["daily", "yours", "week"])("returns nothing for an empty %s view", (tab) => {
    expect(getDailyRankingEntries(tab, defaultDailyState(), TODAY)).toEqual([]);
  });
});
