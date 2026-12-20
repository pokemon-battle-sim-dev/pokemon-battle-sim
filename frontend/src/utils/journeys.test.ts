import { afterEach, describe, expect, it, vi } from "vitest";
import {
  evaluateJourneys,
  JOURNEY_KEYS,
  JOURNEYS,
  markBattlePlayed,
  markTypeChartSeen,
  readJourneyFacts,
  type JourneyFacts,
} from "./journeys";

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

  it("does not unlock badges for missing/stale facts", () => {
    // Facts persisted by an older build may lack a newer key entirely.
    const stale = { onboardingDone: true } as JourneyFacts;
    const result = evaluateJourneys(stale);
    expect(result["first-steps"]).toBe(true);
    expect(result["type-master"]).toBeFalsy();
    expect(result.battler).toBeFalsy();
    expect(result.trainer).toBeFalsy();
  });

  it("reports exactly the badges earned on a partially completed device", () => {
    const partial: JourneyFacts = {
      onboardingDone: true,
      sawTypeChart: true,
      playedBattle: false,
      hasAccount: false,
    };
    expect(evaluateJourneys(partial)).toEqual({
      "first-steps": true,
      "type-master": true,
      battler: false,
      trainer: false,
    });
  });
});

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => data.clear(),
  };
}

describe("journey facts storage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the documented localStorage keys", () => {
    expect(JOURNEY_KEYS).toEqual({
      onboarding: "pokemon-battle:onboarding",
      typeChart: "pokemon-battle:journey:typeChart",
      battle: "pokemon-battle:journey:battle",
      auth: "pokemon-battle:auth-token",
    });
  });

  it("reports every badge locked when no storage entries exist", () => {
    vi.stubGlobal("window", { localStorage: memoryStorage() });
    expect(readJourneyFacts()).toEqual({
      onboardingDone: false,
      sawTypeChart: false,
      playedBattle: false,
      hasAccount: false,
    });
  });

  it("reads all four facts from their respective keys", () => {
    vi.stubGlobal("window", {
      localStorage: memoryStorage({
        "pokemon-battle:onboarding": JSON.stringify({ seen: true }),
        "pokemon-battle:journey:typeChart": "1",
        "pokemon-battle:journey:battle": "1",
        "pokemon-battle:auth-token": "jwt-token",
      }),
    });
    expect(readJourneyFacts()).toEqual(all);
  });

  it("marks the type chart and battle journeys without touching other facts", () => {
    const storage = memoryStorage();
    vi.stubGlobal("window", { localStorage: storage });

    markTypeChartSeen();
    expect(storage.data.get("pokemon-battle:journey:typeChart")).toBe("1");
    expect(readJourneyFacts()).toEqual({
      onboardingDone: false,
      sawTypeChart: true,
      playedBattle: false,
      hasAccount: false,
    });

    expect(markBattlePlayed()).toBe(true);
    expect(storage.data.get("pokemon-battle:journey:battle")).toBe("1");
    expect(readJourneyFacts()).toEqual({
      onboardingDone: false,
      sawTypeChart: true,
      playedBattle: true,
      hasAccount: false,
    });

    expect(markBattlePlayed()).toBe(false);
    expect(storage.data.get("pokemon-battle:journey:battle")).toBe("1");
  });

  it("returns all-false facts when window is unavailable (SSR/node)", () => {
    expect(readJourneyFacts()).toEqual({
      onboardingDone: false,
      sawTypeChart: false,
      playedBattle: false,
      hasAccount: false,
    });
    // Must not throw when there is no window to write to.
    expect(() => markTypeChartSeen()).not.toThrow();
    expect(() => markBattlePlayed()).not.toThrow();
  });
});
