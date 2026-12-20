import { describe, expect, it } from "vitest";
import { evaluateJourneys, JOURNEYS, type JourneyFacts } from "./journeys";

const all: JourneyFacts = {
  onboardingDone: true,
  sawTypeChart: true,
  playedBattle: true,
  hasAccount: true,
};

describe("evaluateJourneys", () => {
  it("unlocks every badge when all facts are true", () => {
    expect(evaluateJourneys(all)).toEqual({
      "first-steps": true,
      "type-master": true,
      battler: true,
      trainer: true,
    });
  });

  it("locks every badge when no facts are set", () => {
    const none: JourneyFacts = {
      onboardingDone: false,
      sawTypeChart: false,
      playedBattle: false,
      hasAccount: false,
    };
    expect(Object.values(evaluateJourneys(none)).every((v) => !v)).toBe(true);
  });

  it("unlocks each badge independently", () => {
    expect(evaluateJourneys({ ...all, sawTypeChart: false })["type-master"]).toBe(false);
    expect(evaluateJourneys({ ...all, playedBattle: false }).battler).toBe(false);
    expect(evaluateJourneys({ ...all, hasAccount: false }).trainer).toBe(false);
    expect(evaluateJourneys({ ...all, onboardingDone: false })["first-steps"]).toBe(false);
  });

  it("keeps definitions and ids in sync", () => {
    for (const j of JOURNEYS) {
      expect(j.titleKey).toBeTruthy();
      expect(j.descKey).toBeTruthy();
      expect(j.unlocked(all)).toBe(true);
    }
  });
});
