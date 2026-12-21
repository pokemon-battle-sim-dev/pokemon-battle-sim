import {
  addDaysToKey,
  getDailyInfo,
  type DailyChallengeState,
  type DailyDayRecord,
} from "../../utils/dailyChallenge";
import type { DailyTierId } from "../../utils/dailyChallengeConstants";

export type DailyRankingTab = "daily" | "yours" | "week";

export interface DailyRankingEntry {
  key: string;
  kind: "day" | "lifetime";
  dayKey: string | null;
  won: boolean;
  attempts: number;
  turns: number | null;
  baseCp: number;
  teamNames: string[];
  wins?: number;
  bestStreak?: number;
  tierId?: DailyTierId;
}

export interface DailyRailSummary {
  streak: number;
  wins: number;
  activeDays: number;
  todayGames: number;
  todayGamesTotal: number;
  todayAttempts: number;
  todayWon: boolean;
  todayTurns: number | null;
  todayBaseCp: number;
  todayRecord: DailyDayRecord | null;
}

/** The only daily game that currently records results is Daily Challenge itself. */
export const DAILY_GAMES_TOTAL = 1;

export function summarizeDailyRail(
  state: DailyChallengeState,
  todayKey: string,
): DailyRailSummary {
  const todayRecord = state.days[todayKey] ?? null;
  const activeDays = Object.values(state.days).filter((day) => day.attempts > 0).length;
  const todayWon = Boolean(todayRecord?.won);

  return {
    streak: state.currentStreak,
    wins: state.totalWins,
    activeDays,
    todayGames: todayWon ? 1 : 0,
    todayGamesTotal: DAILY_GAMES_TOTAL,
    todayAttempts: todayRecord?.attempts ?? 0,
    todayWon,
    todayTurns: todayRecord?.firstWinTurns ?? null,
    todayBaseCp: getDailyInfo(todayKey).tier.baseCp,
    todayRecord,
  };
}

function entryFromDay(dayKey: string, record: DailyDayRecord): DailyRankingEntry {
  return {
    key: dayKey,
    kind: "day",
    dayKey,
    won: record.won,
    attempts: record.attempts,
    turns: record.firstWinTurns,
    baseCp: getDailyInfo(dayKey).tier.baseCp,
    teamNames: [...record.teamNames],
    tierId: record.tierId,
  };
}

/**
 * Rankings are derived only from this trainer's settled Daily Challenge
 * records. No online leaderboard exists yet, so nothing here is fabricated.
 */
export function getDailyRankingEntries(
  tab: DailyRankingTab,
  state: DailyChallengeState,
  todayKey: string,
): DailyRankingEntry[] {
  if (tab === "daily") {
    const record = state.days[todayKey];
    if (!record || record.attempts <= 0) return [];
    return [entryFromDay(todayKey, record)];
  }

  if (tab === "yours") {
    if (state.totalAttempts <= 0 && state.totalWins <= 0 && state.lifetimeCp <= 0) return [];
    return [
      {
        key: "lifetime",
        kind: "lifetime",
        dayKey: null,
        won: state.totalWins > 0,
        attempts: state.totalAttempts,
        turns: null,
        baseCp: state.lifetimeCp,
        teamNames: [],
        wins: state.totalWins,
        bestStreak: state.bestStreak,
      },
    ];
  }

  const weekEntries = Array.from({ length: 7 }, (_, index) => addDaysToKey(todayKey, -index))
    .map((dayKey) => {
      const record = state.days[dayKey];
      return record && record.attempts > 0 ? entryFromDay(dayKey, record) : null;
    })
    .filter((entry): entry is DailyRankingEntry => entry !== null)
    .sort((left, right) => {
      if (left.won !== right.won) return left.won ? -1 : 1;
      if (left.won) {
        const leftTurns = left.turns ?? Number.POSITIVE_INFINITY;
        const rightTurns = right.turns ?? Number.POSITIVE_INFINITY;
        if (leftTurns !== rightTurns) return leftTurns - rightTurns;
      }
      return (right.dayKey ?? "").localeCompare(left.dayKey ?? "");
    });

  return weekEntries.slice(0, 4);
}
