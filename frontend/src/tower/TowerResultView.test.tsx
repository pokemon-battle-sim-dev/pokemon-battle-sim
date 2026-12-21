import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TowerResultView } from "./TowerResultView";
import type { TowerResultState } from "./towerState";
import type { TowerConfig, TowerOpponentPreview, TowerRecord, TowerRun } from "./types";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, fallback?: unknown) => (typeof fallback === "string" ? fallback : key),
      i18n: { language: "en" },
    }),
  };
});

const CONFIG: TowerConfig = {
  maxFloors: 10,
  rewardCpPerFloor: 20,
  seedVersion: 1,
  bonuses: {
    bandFirstClearCp: 50,
    championFloor: 10,
    championFirstClearCp: 100,
    championRepeatClearCp: 25,
  },
  bands: [
    { floorMin: 1, floorMax: 2, teamSize: 3, aiLevel: "easy", ivMin: 0.82, ivMax: 0.9, rewardCp: 10 },
    { floorMin: 3, floorMax: 4, teamSize: 3, aiLevel: "normal", ivMin: 0.84, ivMax: 0.92, rewardCp: 15 },
    { floorMin: 5, floorMax: 6, teamSize: 4, aiLevel: "hard", ivMin: 0.88, ivMax: 0.96, rewardCp: 20 },
    { floorMin: 7, floorMax: 8, teamSize: 4, aiLevel: "hard", ivMin: 0.96, ivMax: 1.02, rewardCp: 30 },
    { floorMin: 9, floorMax: 10, teamSize: 5, aiLevel: "hard", ivMin: 0.9, ivMax: 0.98, rewardCp: 40 },
  ],
};

const RECORD: TowerRecord = { bestFloor: 1, totalWins: 1, totalRuns: 1, totalCp: 20 };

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
  { name: "Rattata", nickname: null, level: 50, types: ["normal"] },
];

function render(result: TowerResultState, record: TowerRecord | null = RECORD): string {
  const noop = () => undefined;
  return renderToStaticMarkup(
    createElement(TowerResultView, {
      result,
      record,
      config: CONFIG,
      onContinue: noop,
      onRetire: noop,
      onClimbAgain: noop,
      onBackHome: noop,
    })
  );
}

const MID_WIN: TowerResultState = {
  run: RUN,
  finished: false,
  rewardCp: 20,
  bonusCp: 0,
  milestonesUnlocked: [],
  floorResult: "won",
  nextFloor: 2,
  nextBattleId: "battle-floor-2",
  nextPreview: PREVIEW,
};

describe("TowerResultView", () => {
  it("celebrates a cleared floor, shows the next squad and offers continue/retire", () => {
    const html = render(MID_WIN);
    expect(html).toContain('data-testid="tower-result"');
    expect(html).toContain('data-result="won"');
    expect(html).toContain("tower.result.wonTitle");
    expect(html).toContain("tower.result.rewardEarned");
    expect(html).toContain("tower.result.nextKicker");
    expect(html).toContain("tower.result.nextReward");
    expect(html).toContain("tower.record.cpScopeNote");
    expect(html).toContain("Pidgey");
    expect(html).toContain("Rattata");
    expect(html).toContain("tower.result.continue");
    expect(html).toContain(">tower.result.retire<");
    expect(html).not.toContain("tower.result.climbAgain");
    expect(html).not.toContain("tower.result.topTitle");
    expect(html).not.toContain("tower.result.lostTitle");
    expect(html).not.toContain("tower.result.retiredTitle");
  });

  it("shows the top-floor celebration with climb again and no next-floor controls", () => {
    const html = render({
      run: { ...RUN, current_floor: 10, best_floor: 10, status: "finished", earned_cp: 200 },
      finished: true,
      rewardCp: 20,
      bonusCp: 0,
      milestonesUnlocked: [],
      floorResult: "won",
      nextFloor: null,
      nextBattleId: null,
      nextPreview: [],
    });
    expect(html).toContain('data-result="won"');
    expect(html).toContain("tower.result.topTitle");
    expect(html).toContain("tower.result.closedTitle");
    expect(html).toContain("tower.result.closedBody");
    expect(html).toContain("tower.result.climbAgain");
    expect(html).not.toContain("tower.result.nextKicker");
    expect(html).not.toContain("tower.result.nextReward");
    expect(html).not.toContain(">tower.result.retire<");
    expect(html).not.toContain("tower.result.nextBody");
  });

  it("renders the loss state with climb again and no next floor", () => {
    const html = render({
      run: { ...RUN, current_floor: 4, best_floor: 3, status: "finished", earned_cp: 60 },
      finished: true,
      rewardCp: 0,
      bonusCp: 0,
      milestonesUnlocked: [],
      floorResult: "lost",
      nextFloor: null,
      nextBattleId: null,
      nextPreview: [],
    });
    expect(html).toContain('data-result="lost"');
    expect(html).toContain("tower.result.lostKicker");
    expect(html).toContain("tower.result.lostTitle");
    expect(html).toContain("tower.result.rewardNone");
    expect(html).toContain("tower.result.climbAgain");
    expect(html).not.toContain("tower.result.nextKicker");
    expect(html).not.toContain("tower.result.nextReward");
    expect(html).not.toContain(">tower.result.retire<");
    expect(html).not.toContain("tower.result.wonTitle");
  });

  it("renders the retired state with banked CP and no next battle", () => {
    const html = render(
      {
        run: { ...RUN, current_floor: 2, status: "retired", earned_cp: 40 },
        finished: true,
        rewardCp: 0,
        bonusCp: 0,
        milestonesUnlocked: [],
        floorResult: "retired",
        nextFloor: null,
        nextBattleId: null,
        nextPreview: [],
      },
      null
    );
    expect(html).toContain('data-result="retired"');
    expect(html).toContain("tower.result.retiredTitle");
    expect(html).toContain("tower.result.rewardNone");
    expect(html).toContain("tower.result.climbAgain");
    expect(html).not.toContain("tower.result.nextKicker");
    expect(html).not.toContain(">tower.result.retire<");
    expect(html).not.toContain("tower.result.wonTitle");
  });

  it("handles a missing preview and missing record without losing the next-floor CTA", () => {
    const html = render({ ...MID_WIN, nextPreview: [] }, null);
    expect(html).toContain("tower.result.fallbackNext");
    expect(html).toContain("tower.result.continue");
    expect(html).toContain("tower.result.recordTitle");
    expect(html).not.toContain("Pidgey");
  });

  it("shows the reward breakdown and milestone badges returned by the server", () => {
    const html = render({
      ...MID_WIN,
      run: { ...RUN, earned_cp: 60 },
      rewardCp: 60,
      bonusCp: 50,
      milestonesUnlocked: ["B1", "CHAMPION"],
    });
    expect(html).toContain("tower.result.rewardEarned");
    expect(html).toContain("tower.result.rewardBreakdown");
    expect(html).toContain("tower.result.milestonesUnlocked");
    expect(html).toContain("tower.result.milestoneB1");
    expect(html).toContain("tower.result.milestoneChampion");
  });

  it("omits the breakdown and milestone badges for a plain floor reward", () => {
    const html = render(MID_WIN);
    expect(html).not.toContain("tower.result.rewardBreakdown");
    expect(html).not.toContain("tower.result.milestonesUnlocked");
  });

  it("never shows bonus rewards or milestones for a loss", () => {
    const html = render({
      ...MID_WIN,
      run: { ...RUN, status: "finished", earned_cp: 60 },
      finished: true,
      rewardCp: 0,
      bonusCp: 50,
      milestonesUnlocked: ["B1"],
      floorResult: "lost",
      nextFloor: null,
      nextBattleId: null,
      nextPreview: [],
    });
    expect(html).not.toContain("tower.result.rewardBreakdown");
    expect(html).not.toContain("tower.result.milestonesUnlocked");
    expect(html).not.toContain("tower.result.milestoneB1");
  });
});
