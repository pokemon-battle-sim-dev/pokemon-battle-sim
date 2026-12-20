// Trainer journeys — lightweight achievement badges evaluated from device
// facts (localStorage), so they persist across sessions without a backend.

export type JourneyId = "first-steps" | "type-master" | "battler" | "trainer";

export interface JourneyFacts {
  onboardingDone: boolean;
  sawTypeChart: boolean;
  playedBattle: boolean;
  hasAccount: boolean;
}

export interface JourneyDefinition {
  id: JourneyId;
  titleKey: string;
  descKey: string;
  unlocked: (f: JourneyFacts) => boolean;
}

export const JOURNEYS: JourneyDefinition[] = [
  {
    id: "first-steps",
    titleKey: "firstStepsTitle",
    descKey: "firstStepsDesc",
    unlocked: (f) => f.onboardingDone,
  },
  {
    id: "type-master",
    titleKey: "typeMasterTitle",
    descKey: "typeMasterDesc",
    unlocked: (f) => f.sawTypeChart,
  },
  {
    id: "battler",
    titleKey: "battlerTitle",
    descKey: "battlerDesc",
    unlocked: (f) => f.playedBattle,
  },
  {
    id: "trainer",
    titleKey: "trainerTitle",
    descKey: "trainerDesc",
    unlocked: (f) => f.hasAccount,
  },
];

export function evaluateJourneys(facts: JourneyFacts): Record<JourneyId, boolean> {
  const out = {} as Record<JourneyId, boolean>;
  for (const j of JOURNEYS) out[j.id] = j.unlocked(facts);
  return out;
}

export const JOURNEY_KEYS = {
  onboarding: "pokemon-battle:onboarding",
  typeChart: "pokemon-battle:journey:typeChart",
  battle: "pokemon-battle:journey:battle",
  auth: "pokemon-battle:auth-token",
} as const;

export function readJourneyFacts(): JourneyFacts {
  if (typeof window === "undefined") {
    return { onboardingDone: false, sawTypeChart: false, playedBattle: false, hasAccount: false };
  }
  const s = window.localStorage;
  return {
    onboardingDone: Boolean(s.getItem(JOURNEY_KEYS.onboarding)),
    sawTypeChart: Boolean(s.getItem(JOURNEY_KEYS.typeChart)),
    playedBattle: Boolean(s.getItem(JOURNEY_KEYS.battle)),
    hasAccount: Boolean(s.getItem(JOURNEY_KEYS.auth)),
  };
}

export function markTypeChartSeen(): void {
  if (typeof window !== "undefined") window.localStorage.setItem(JOURNEY_KEYS.typeChart, "1");
}

/** Record that the player entered a battle; returns true only for the first one. */
export function markBattlePlayed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const storage = window.localStorage;
    const newlyUnlocked = !storage.getItem(JOURNEY_KEYS.battle);
    storage.setItem(JOURNEY_KEYS.battle, "1");
    return newlyUnlocked;
  } catch {
    return false;
  }
}
