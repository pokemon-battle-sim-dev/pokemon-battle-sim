import { describe, expect, it } from "vitest";
import type { BattleHistoryRecord } from "../../data/accountStore";
import {
  POINTS_PER_LEVEL,
  TRAINER_LEVEL_CAP,
  getDayReceipt,
  getMasteryStages,
  getTrainerDisplayId,
  getTrainerLevel,
  localDayKey,
} from "./accountArtModel";

function battle(
  id: string,
  endedAt: number,
  overrides: Partial<BattleHistoryRecord> = {}
): BattleHistoryRecord {
  return {
    id,
    endedAt,
    winner: "player",
    turnCount: 4,
    mode: "local",
    aiDifficulty: "normal",
    playerTeamNames: ["pikachu"],
    opponentTeamNames: ["charizard"],
    ...overrides,
  };
}

describe("accountArtModel trainer helper", () => {
  it("derives a capped level from earned points", () => {
    expect(getTrainerLevel(Number.NaN)).toBe(1);
    expect(getTrainerLevel(-20)).toBe(1);
    expect(getTrainerLevel(0)).toBe(1);
    expect(getTrainerLevel(39)).toBe(1);
    expect(getTrainerLevel(40)).toBe(2);
    expect(getTrainerLevel(79)).toBe(2);
    expect(getTrainerLevel(80)).toBe(3);
    expect(getTrainerLevel(119)).toBe(3);
    expect(getTrainerLevel(120)).toBe(4);
    expect(getTrainerLevel(160)).toBe(5);
    expect(getTrainerLevel(199)).toBe(5);
    expect(getTrainerLevel(200)).toBe(6);
    expect(getTrainerLevel(99999)).toBe(TRAINER_LEVEL_CAP);
    expect(POINTS_PER_LEVEL).toBe(40);
  });

  it("formats a stable local display id from the username", () => {
    const ash = getTrainerDisplayId("ash");
    expect(ash).toMatch(/^\d{4} \d{4}$/);
    expect(getTrainerDisplayId("ash")).toBe(ash);
    expect(getTrainerDisplayId("misty")).not.toBe(ash);
    expect(getTrainerDisplayId("")).toMatch(/^\d{4} \d{4}$/);
  });
});

describe("accountArtModel mastery stages", () => {
  it("starts with Gastly active, Haunter next and Gengar locked", () => {
    const stages = getMasteryStages(0);
    expect(stages.map((stage) => stage.state)).toEqual(["active", "next", "locked"]);
    expect(stages.map((stage) => stage.nameEn)).toEqual(["Gastly", "Haunter", "Gengar"]);
    expect(stages[0].progressPct).toBe(0);
    expect(stages[1].progressPct).toBe(0);
    expect(stages[2].progressPct).toBeUndefined();
  });

  it("moves the active stage forward as the trainer levels up", () => {
    const atHaunter = getMasteryStages(100);
    expect(atHaunter.map((stage) => stage.state)).toEqual(["past", "active", "next"]);
    expect(atHaunter[1].progressPct).toBe(25);
    expect(atHaunter[2].progressPct).toBe(25);

    const atGengar = getMasteryStages(170);
    expect(atGengar.map((stage) => stage.state)).toEqual(["past", "past", "active"]);
    expect(atGengar[2].progressPct).toBe(100);
  });

  it("clamps progress to the final stage", () => {
    const maxed = getMasteryStages(9999);
    expect(maxed.map((stage) => stage.state)).toEqual(["past", "past", "active"]);
    expect(maxed[2].progressPct).toBe(100);
  });
});

describe("accountArtModel day receipt", () => {
  const now = new Date(2026, 11, 22, 15, 30, 0).getTime();
  const morning = new Date(2026, 11, 22, 9, 0, 0).getTime();
  const noon = new Date(2026, 11, 22, 12, 0, 0).getTime();
  const yesterday = new Date(2026, 11, 21, 20, 0, 0).getTime();

  it("keys days in local time", () => {
    expect(localDayKey(morning)).toBe("2026-12-22");
    expect(localDayKey(new Date(2026, 0, 5, 0, 1, 0).getTime())).toBe("2026-01-05");
  });

  it("collects only today's record lines, newest first", () => {
    const receipt = getDayReceipt(
      [
        battle("yesterday-win", yesterday, { winner: "player" }),
        battle("today-loss", noon, {
          winner: "opponent",
          mode: "online",
          aiDifficulty: undefined,
          turnCount: 9,
        }),
        battle("today-win", morning, { winner: "player", mode: "local" }),
      ],
      now
    );
    expect(receipt.todayBattles).toBe(2);
    expect(receipt.todayWins).toBe(1);
    expect(receipt.activeDays).toBe(2);
    expect(receipt.todayLines.map((line) => line.id)).toEqual(["today-loss", "today-win"]);
    expect(receipt.todayLines[0]).toMatchObject({
      result: "loss",
      points: 2,
      mode: "online",
      turns: 9,
    });
    expect(receipt.todayLines[1]).toMatchObject({
      result: "win",
      points: 15,
      mode: "local",
      difficulty: "normal",
    });
  });

  it("orders a six-battle day newest first so the latest four survive the receipt slice", () => {
    const sixBattles = Array.from({ length: 6 }, (_, index) =>
      battle(`today-${index}`, morning + index * 60_000, {
        aiDifficulty: "hard",
        winner: index < 2 ? "opponent" : "player",
      })
    );
    const receipt = getDayReceipt(sixBattles, now);
    expect(receipt.todayLines.map((line) => line.id)).toEqual([
      "today-5",
      "today-4",
      "today-3",
      "today-2",
      "today-1",
      "today-0",
    ]);
    expect(receipt.todayLines.slice(0, 4).every((line) => line.result === "win")).toBe(true);
  });

  it("handles draws, tower records and an empty history", () => {
    const towerDay = new Date(2026, 11, 23, 10, 0, 0).getTime();
    const receipt = getDayReceipt(
      [
        battle("tower-draw", towerDay, {
          winner: "draw",
          mode: "online",
          turnCount: 6,
        }),
      ],
      towerDay
    );
    expect(receipt.todayBattles).toBe(1);
    expect(receipt.todayWins).toBe(0);
    expect(receipt.todayLines[0]).toMatchObject({ result: "draw", points: 8 });

    const empty = getDayReceipt([], now);
    expect(empty).toEqual({ todayLines: [], todayBattles: 0, todayWins: 0, activeDays: 0 });
  });
});
