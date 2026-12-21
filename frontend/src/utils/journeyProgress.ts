// WP8 Journeys — local, self-reported progress for the static mission ladder.
//
// The reference build derives mission completion from account facts. This
// simulator has no such record, so the trainer ticks missions themselves and
// the ids live in one localStorage key. Only ids that exist on the ladder are
// kept, so a stale or hand-edited list can never show a phantom mission.

import { JOURNEY_LEVELS, type JourneyLevel } from "../content/journeys";

export const JOURNEY_PROGRESS_KEY = "pokemon-battle:journeys:progress:v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const KNOWN_MISSION_IDS: ReadonlySet<string> = new Set(
  JOURNEY_LEVELS.flatMap((level) => level.missions.map((mission) => mission.id))
);

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Completed mission ids, filtered to the ones this ladder knows. Never throws. */
export function readCompletedMissions(storage?: StorageLike | null): string[] {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(JOURNEY_PROGRESS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    for (const value of parsed) {
      if (typeof value === "string" && KNOWN_MISSION_IDS.has(value)) seen.add(value);
    }
    return [...seen];
  } catch {
    return [];
  }
}

/** Persists the completed ids; drops unknown ones. Storage failures are ignored. */
export function writeCompletedMissions(
  completed: readonly string[],
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(
      JOURNEY_PROGRESS_KEY,
      JSON.stringify(completed.filter((id) => KNOWN_MISSION_IDS.has(id)))
    );
  } catch {
    // Private mode / blocked storage: the in-memory state still works.
  }
}

/** Returns a new list with `missionId` flipped. Unknown ids leave the list as is. */
export function toggleMission(completed: readonly string[], missionId: string): string[] {
  if (!KNOWN_MISSION_IDS.has(missionId)) return [...completed];
  return completed.includes(missionId)
    ? completed.filter((id) => id !== missionId)
    : [...completed, missionId];
}

export interface LevelProgress {
  done: number;
  total: number;
  /** Every mission of the level is ticked. */
  complete: boolean;
  /** Mission XP earned in this level plus the journey bonus once complete. */
  xp: number;
}

export function countDone(level: JourneyLevel, completed: readonly string[]): number {
  const done = new Set(completed);
  return level.missions.filter((mission) => done.has(mission.id)).length;
}

export function levelProgress(
  level: JourneyLevel,
  completed: readonly string[],
  missionXp = 40,
  journeyXp = 120
): LevelProgress {
  const done = countDone(level, completed);
  const total = level.missions.length;
  const complete = total > 0 && done === total;
  return {
    done,
    total,
    complete,
    xp: done * missionXp + (complete ? journeyXp : 0),
  };
}

export interface OverallProgress {
  done: number;
  total: number;
  badgesEarned: number;
  badgesTotal: number;
  complete: boolean;
}

export function overallProgress(
  levels: readonly JourneyLevel[],
  completed: readonly string[]
): OverallProgress {
  let done = 0;
  let total = 0;
  let badgesEarned = 0;
  for (const level of levels) {
    const levelDone = countDone(level, completed);
    done += levelDone;
    total += level.missions.length;
    if (level.missions.length > 0 && levelDone === level.missions.length) badgesEarned += 1;
  }
  return {
    done,
    total,
    badgesEarned,
    badgesTotal: levels.length,
    complete: total > 0 && done === total,
  };
}

/**
 * The level a fresh trainer should see open first: the first one with a
 * mission still unticked. `null` once the whole ladder is complete.
 */
export function firstOpenLevelId(
  levels: readonly JourneyLevel[],
  completed: readonly string[]
): string | null {
  for (const level of levels) {
    if (countDone(level, completed) < level.missions.length) return level.id;
  }
  return null;
}
