// Pure data helpers for the trainer profile art: deterministic trainer level,
// local display ID, mastery evolution stages and the daily battle receipt.

import type { BattleHistoryRecord } from "../../data/accountStore";
import { computeBattlePoints } from "../../utils/trainerProfile";

export const TRAINER_LEVEL_CAP = 6;
export const POINTS_PER_LEVEL = 40;

export interface MasteryStageDefinition {
  id: "gastly" | "haunter" | "gengar";
  species: string;
  nameEn: string;
  nameZh: string;
  minLevel: number;
  maxLevel: number;
}

export const MASTERY_STAGES: MasteryStageDefinition[] = [
  { id: "gastly", species: "gastly", nameEn: "Gastly", nameZh: "鬼斯", minLevel: 1, maxLevel: 2 },
  { id: "haunter", species: "haunter", nameEn: "Haunter", nameZh: "鬼斯通", minLevel: 3, maxLevel: 4 },
  { id: "gengar", species: "gengar", nameEn: "Gengar", nameZh: "耿鬼", minLevel: 5, maxLevel: 6 },
];

export type MasteryStageState = "past" | "active" | "next" | "locked";

export interface MasteryStage extends MasteryStageDefinition {
  state: MasteryStageState;
  /** Share of progress already made toward this stage (only for active/next). */
  progressPct?: number;
}

/** Trainer levels follow the same battle points that unlock titles. */
export function getTrainerLevel(points: number): number {
  const safePoints = Number.isFinite(points) ? Math.max(0, points) : 0;
  return Math.min(TRAINER_LEVEL_CAP, 1 + Math.floor(safePoints / POINTS_PER_LEVEL));
}

/**
 * A stable, local-only display ID derived from the username (FNV-1a, 32-bit).
 * It is not a database identifier and never leaves the profile artwork.
 */
export function getTrainerDisplayId(username: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < username.length; i += 1) {
    hash ^= username.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const digits = String((hash >>> 0) % 100_000_000).padStart(8, "0");
  return `${digits.slice(0, 4)} ${digits.slice(4)}`;
}

export function getMasteryStages(points: number): MasteryStage[] {
  const level = getTrainerLevel(points);
  const currentIndex = level <= 2 ? 0 : level <= 4 ? 1 : 2;
  const stageStartPoints = [0, 80, 160];
  const activeProgress =
    currentIndex < MASTERY_STAGES.length - 1
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((Math.max(0, points) - stageStartPoints[currentIndex]) /
                (stageStartPoints[currentIndex + 1] - stageStartPoints[currentIndex])) *
                100
            )
          )
        )
      : 100;

  return MASTERY_STAGES.map((stage, index) => {
    const state: MasteryStageState =
      index < currentIndex
        ? "past"
        : index === currentIndex
          ? "active"
          : index === currentIndex + 1
            ? "next"
            : "locked";
    return {
      ...stage,
      state,
      ...(state === "active" || state === "next" ? { progressPct: activeProgress } : {}),
    };
  });
}

export type ReceiptMode = "local" | "online" | "tower";
export type ReceiptResult = "win" | "loss" | "draw";

export interface DayReceiptLine {
  id: string;
  endedAt: number;
  mode: ReceiptMode;
  difficulty: string | null;
  result: ReceiptResult;
  points: number;
  turns: number;
  opponentNames: string[];
}

export interface DayReceiptModel {
  todayLines: DayReceiptLine[];
  todayBattles: number;
  todayWins: number;
  activeDays: number;
}

/** Local calendar day key (YYYY-MM-DD) so receipts never shift with UTC. */
export function localDayKey(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function toReceiptLine(record: BattleHistoryRecord): DayReceiptLine {
  const rawMode = String(record.mode);
  const mode: ReceiptMode =
    rawMode === "online" || rawMode === "tower" ? rawMode : "local";
  const result: ReceiptResult =
    record.winner === "player" ? "win" : record.winner === "opponent" ? "loss" : "draw";
  return {
    id: record.id,
    endedAt: record.endedAt,
    mode,
    difficulty: record.aiDifficulty ?? null,
    result,
    points: computeBattlePoints(record),
    turns: record.turnCount,
    opponentNames: record.opponentTeamNames,
  };
}

export function getDayReceipt(
  history: BattleHistoryRecord[],
  now: number = Date.now()
): DayReceiptModel {
  const todayKey = localDayKey(now);
  const activeDayKeys = new Set<string>();
  const todayRecords: BattleHistoryRecord[] = [];

  for (const record of history) {
    const key = localDayKey(record.endedAt);
    activeDayKeys.add(key);
    if (key === todayKey) todayRecords.push(record);
  }

  // Newest first: the receipt always shows the latest four battles of the day.
  todayRecords.sort((a, b) => b.endedAt - a.endedAt);
  const todayLines = todayRecords.map(toReceiptLine);
  return {
    todayLines,
    todayBattles: todayLines.length,
    todayWins: todayLines.filter((line) => line.result === "win").length,
    activeDays: activeDayKeys.size,
  };
}
