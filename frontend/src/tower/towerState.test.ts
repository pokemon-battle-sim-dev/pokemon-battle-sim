import { describe, expect, it } from "vitest";
import {
  towerActiveView,
  towerNextFloorInfo,
  towerResultFromNext,
  towerResultFromRetire,
} from "./towerState";
import type {
  TowerActiveResponse,
  TowerNextResponse,
  TowerOpponentPreview,
  TowerRetireResponse,
  TowerRun,
} from "./types";

const RUN: TowerRun = {
  run_id: "run-1",
  run_seed: "seed-1",
  current_floor: 2,
  best_floor: 1,
  status: "active",
  earned_cp: 20,
  started_at: 1000,
  updated_at: 2000,
};

const PREVIEW: TowerOpponentPreview[] = [
  { name: "Pidgey", nickname: null, level: 50, types: ["normal", "flying"] },
];

const ACTIVE: TowerActiveResponse = {
  active: true,
  run: RUN,
  battle_id: "battle-floor-2",
  floor: 2,
  opponent_preview: PREVIEW,
};

describe("towerActiveView", () => {
  it("opens the setup phase when no run is active", () => {
    expect(towerActiveView({ active: false })).toEqual({
      phase: "setup",
      run: null,
      battle: null,
    });
  });

  it("resumes the active run on its current floor", () => {
    expect(towerActiveView(ACTIVE)).toEqual({
      phase: "battle",
      run: RUN,
      battle: { battle_id: "battle-floor-2", floor: 2, opponent_preview: PREVIEW },
    });
  });
});

describe("towerNextFloorInfo", () => {
  const next: TowerNextResponse = {
    run: { ...RUN, current_floor: 3, best_floor: 2, earned_cp: 40 },
    finished: false,
    rewardCp: 20,
    next: { battle_id: "battle-floor-3", floor: 3 },
  };

  it("returns no next target after the run finishes", () => {
    expect(towerNextFloorInfo({ ...next, finished: true, next: null }, ACTIVE)).toEqual({
      nextFloor: null,
      nextBattleId: null,
      nextPreview: [],
    });
  });

  it("fills the preview from the active run that matches the next battle", () => {
    const active: TowerActiveResponse = {
      active: true,
      run: next.run,
      battle_id: "battle-floor-3",
      floor: 3,
      opponent_preview: PREVIEW,
    };
    expect(towerNextFloorInfo(next, active)).toEqual({
      nextFloor: 3,
      nextBattleId: "battle-floor-3",
      nextPreview: PREVIEW,
    });
  });

  it("falls back to identifiers without a preview when active is stale or missing", () => {
    expect(towerNextFloorInfo(next, null)).toEqual({
      nextFloor: 3,
      nextBattleId: "battle-floor-3",
      nextPreview: [],
    });
    expect(towerNextFloorInfo(next, { ...ACTIVE, battle_id: "old-battle" })).toEqual({
      nextFloor: 3,
      nextBattleId: "battle-floor-3",
      nextPreview: [],
    });
    expect(towerNextFloorInfo(next, { active: false })).toEqual({
      nextFloor: 3,
      nextBattleId: "battle-floor-3",
      nextPreview: [],
    });
  });
});

describe("towerResultFromNext", () => {
  it("shows the reward and next floor after a win", () => {
    const next: TowerNextResponse = {
      run: RUN,
      finished: false,
      rewardCp: 20,
      next: { battle_id: "battle-floor-2", floor: 2 },
    };
    expect(towerResultFromNext(next, "won", ACTIVE)).toEqual({
      run: RUN,
      finished: false,
      rewardCp: 20,
      bonusCp: 0,
      milestonesUnlocked: [],
      floorResult: "won",
      nextFloor: 2,
      nextBattleId: "battle-floor-2",
      nextPreview: PREVIEW,
    });
  });

  it("clears next-floor targets on a loss or a finished run", () => {
    const next: TowerNextResponse = {
      run: { ...RUN, status: "finished" },
      finished: true,
      rewardCp: 0,
      next: null,
    };
    expect(towerResultFromNext(next, "lost")).toEqual({
      run: next.run,
      finished: true,
      rewardCp: 0,
      bonusCp: 0,
      milestonesUnlocked: [],
      floorResult: "lost",
      nextFloor: null,
      nextBattleId: null,
      nextPreview: [],
    });
  });

  it("drops a preview that belongs to a different battle", () => {
    const next: TowerNextResponse = {
      run: RUN,
      finished: false,
      rewardCp: 20,
      next: { battle_id: "battle-floor-9", floor: 9 },
    };
    const result = towerResultFromNext(next, "won", ACTIVE);
    expect(result.nextFloor).toBe(9);
    expect(result.nextBattleId).toBe("battle-floor-9");
    expect(result.nextPreview).toEqual([]);
  });

  it("uses the server total reward and surfaces milestone bonuses for a win", () => {
    const next: TowerNextResponse = {
      run: { ...RUN, earned_cp: 60 },
      finished: false,
      rewardCp: 10,
      bonusCp: 50,
      totalRewardCp: 60,
      milestonesUnlocked: ["B1"],
      next: { battle_id: "battle-floor-2", floor: 2 },
    };
    const result = towerResultFromNext(next, "won", ACTIVE);
    expect(result.rewardCp).toBe(60);
    expect(result.bonusCp).toBe(50);
    expect(result.milestonesUnlocked).toEqual(["B1"]);
  });

  it("derives the bonus from the total when only aggregate reward fields are present", () => {
    const next: TowerNextResponse = {
      run: RUN,
      finished: false,
      rewardCp: 10,
      totalRewardCp: 60,
      next: { battle_id: "battle-floor-2", floor: 2 },
    };
    const result = towerResultFromNext(next, "won", ACTIVE);
    expect(result.rewardCp).toBe(60);
    expect(result.bonusCp).toBe(50);
    expect(result.milestonesUnlocked).toEqual([]);
  });

  it("never surfaces rewards or milestones on a loss, even if the payload carries them", () => {
    const next: TowerNextResponse = {
      run: { ...RUN, status: "finished" },
      finished: true,
      rewardCp: 40,
      bonusCp: 25,
      totalRewardCp: 65,
      milestonesUnlocked: ["B5"],
      next: null,
    };
    const result = towerResultFromNext(next, "lost");
    expect(result.rewardCp).toBe(0);
    expect(result.bonusCp).toBe(0);
    expect(result.milestonesUnlocked).toEqual([]);
  });
});

describe("towerResultFromRetire", () => {
  const retired: TowerRetireResponse = {
    run: { ...RUN, status: "retired" },
    bankedCp: 20,
  };

  it("ends the run without a next target when retiring mid-battle", () => {
    const result = towerResultFromRetire(retired);
    expect(result).toEqual({
      run: retired.run,
      finished: true,
      rewardCp: 0,
      bonusCp: 0,
      milestonesUnlocked: [],
      floorResult: "retired",
      nextFloor: null,
      nextBattleId: null,
      nextPreview: [],
    });
  });

  it("keeps the CP from a cleared floor when retiring from the result screen", () => {
    const previous = towerResultFromNext(
      {
        run: RUN,
        finished: false,
        rewardCp: 10,
        bonusCp: 50,
        totalRewardCp: 60,
        milestonesUnlocked: ["B1"],
        next: { battle_id: "battle-floor-2", floor: 2 },
      },
      "won",
      ACTIVE
    );
    const result = towerResultFromRetire(retired, previous);
    expect(result.finished).toBe(true);
    expect(result.floorResult).toBe("retired");
    expect(result.rewardCp).toBe(60);
    expect(result.bonusCp).toBe(50);
    expect(result.milestonesUnlocked).toEqual(["B1"]);
    expect(result.nextFloor).toBeNull();
    expect(result.nextBattleId).toBeNull();
    expect(result.nextPreview).toEqual([]);
  });

  it("does not carry CP over from a lost result", () => {
    const previous = {
      run: { ...RUN, status: "finished" as const },
      finished: true,
      rewardCp: 0,
      bonusCp: 0,
      milestonesUnlocked: [],
      floorResult: "lost" as const,
      nextFloor: null,
      nextBattleId: null,
      nextPreview: [],
    };
    const result = towerResultFromRetire(retired, previous);
    expect(result.rewardCp).toBe(0);
    expect(result.bonusCp).toBe(0);
    expect(result.milestonesUnlocked).toEqual([]);
  });
});
