import { afterEach, describe, expect, it, vi } from "vitest";
import { readJourneyFacts } from "../../utils/journeys";
import {
  saveOnboarding,
  shouldShowOnboarding,
  type OnboardingResult,
  type TrainerInterest,
} from "./OnboardingModal";

const STORAGE_KEY = "pokemon-battle:onboarding";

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

/** Stub both the bare global and `window.localStorage` (the module mixes both). */
function installStorage(storage: unknown) {
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { localStorage: storage });
}

describe("onboarding persistence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows onboarding on a fresh device without writing anything", () => {
    const storage = memoryStorage();
    installStorage(storage);

    expect(shouldShowOnboarding()).toBe(true);
    expect(storage.data.size).toBe(0);
  });

  it("saveOnboarding stores the result under the documented key with seen=true", () => {
    const storage = memoryStorage();
    installStorage(storage);

    saveOnboarding({ interest: "competitive", starter: "charmander" });

    expect(storage.data.has(STORAGE_KEY)).toBe(true);
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!)).toEqual({
      interest: "competitive",
      starter: "charmander",
      seen: true,
    });
    expect(shouldShowOnboarding()).toBe(false);
  });

  it("round-trips every interest and starter choice", () => {
    const interests: TrainerInterest[] = ["competitive", "collector", "casual"];
    const starters = ["bulbasaur", "charmander", "squirtle"];
    for (const interest of interests) {
      for (const starter of starters) {
        const storage = memoryStorage();
        installStorage(storage);
        expect(shouldShowOnboarding()).toBe(true);

        saveOnboarding({ interest, starter });
        expect(shouldShowOnboarding()).toBe(false);
        const raw = storage.data.get(STORAGE_KEY)!;
        expect(JSON.parse(raw)).toMatchObject({ interest, starter, seen: true });
      }
    }
  });

  it("a repeat save replaces the previous answer and leaves other keys alone", () => {
    const storage = memoryStorage({ "pokemon-battle:lang": "zh" });
    installStorage(storage);

    const first: OnboardingResult = { interest: "collector", starter: "bulbasaur" };
    saveOnboarding(first);
    saveOnboarding({ interest: "casual", starter: "squirtle" });

    expect(JSON.parse(storage.data.get(STORAGE_KEY)!)).toEqual({
      interest: "casual",
      starter: "squirtle",
      seen: true,
    });
    expect(storage.data.get("pokemon-battle:lang")).toBe("zh");
  });

  it("treats corrupt or incomplete stored payloads as not onboarded", () => {
    for (const raw of ["not json{", "null", "{}", '{"seen":false}', '{"interest":"casual"}', '"text"', "[]"]) {
      const storage = memoryStorage({ [STORAGE_KEY]: raw });
      installStorage(storage);
      expect(shouldShowOnboarding(), raw).toBe(true);
    }
  });

  it("treats an empty stored value as not onboarded", () => {
    installStorage(memoryStorage({ [STORAGE_KEY]: "" }));
    expect(shouldShowOnboarding()).toBe(true);
  });

  it("survives unavailable storage (getItem throws / setItem throws)", () => {
    const throwing = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    installStorage(throwing);

    expect(shouldShowOnboarding()).toBe(true);
    expect(() =>
      saveOnboarding({ interest: "competitive", starter: "charmander" })
    ).not.toThrow();
    // Still shown next visit because the write failed.
    expect(shouldShowOnboarding()).toBe(true);
  });

  it("saving onboarding also satisfies the first-steps journey fact", () => {
    installStorage(memoryStorage());
    expect(readJourneyFacts().onboardingDone).toBe(false);

    saveOnboarding({ interest: "casual", starter: "bulbasaur" });

    expect(readJourneyFacts().onboardingDone).toBe(true);
    expect(shouldShowOnboarding()).toBe(false);
  });
});
