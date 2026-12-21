// Kanto gym ladder — pure helpers behind the Gyms page (WP12).
//
// Everything here is deterministic and storage-safe so it can be unit tested:
// how hard a leader is (from their ace's level), how many CP a first clear is
// worth, which attacking types hit the most of a leader's team for super
// effective damage, and the device-local record of badges / applications.

import { TYPE_CHART } from "../battle/engine/typeChart";
import type { GymLeader } from "../data/gyms";

export type GymDifficulty = "easy" | "medium" | "hard" | "expert";

/** First-clear CP shown on the card. Reference-only — no trainer level exists here. */
export const GYM_DIFFICULTY_CP: Record<GymDifficulty, number> = {
  easy: 100,
  medium: 150,
  hard: 250,
  expert: 400,
};

/** Ace level thresholds: Brock (14) and Misty (21) sit either side of "easy". */
export function difficultyForAceLevel(aceLevel: number): GymDifficulty {
  if (aceLevel <= 20) return "easy";
  if (aceLevel <= 35) return "medium";
  if (aceLevel <= 50) return "hard";
  return "expert";
}

export function cpRewardFor(difficulty: GymDifficulty): number {
  return GYM_DIFFICULTY_CP[difficulty];
}

export interface GymCounter {
  type: string;
  /** Members of the leader's team this attacking type hits for 2× or more. */
  hits: number;
  quad: number;
  resisted: number;
  of: number;
}

/** Same shape as the reference's teamCounters(): strongest attackers first. */
export function teamCounters(memberTypes: string[][], limit = 4): GymCounter[] {
  const members = memberTypes.filter((types) => Array.isArray(types) && types.length > 0);
  if (members.length === 0) return [];
  return Object.keys(TYPE_CHART)
    .map((type) => {
      const marks = members.map((types) =>
        types.reduce((total, defender) => total * (TYPE_CHART[type]?.[defender] ?? 1), 1)
      );
      return {
        type,
        hits: marks.filter((m) => m > 1).length,
        quad: marks.filter((m) => m >= 4).length,
        resisted: marks.filter((m) => m < 1).length,
        of: members.length,
      };
    })
    .filter((row) => row.hits > 0)
    .sort(
      (a, b) =>
        b.hits - a.hits ||
        b.quad - a.quad ||
        a.resisted - b.resisted ||
        a.type.localeCompare(b.type)
    )
    .slice(0, limit);
}

/** Attacking types that beat the leader's speciality — used until the catalog resolves. */
export function countersForType(type: string): string[] {
  const row = TYPE_CHART[type];
  if (!row) return [];
  return Object.keys(TYPE_CHART)
    .filter((attacker) => (TYPE_CHART[attacker]?.[type] ?? 1) > 1)
    .sort();
}

export const GYM_STORAGE_KEY = "pokemon-battle:gyms";

export interface GymProgress {
  /** Orders of the leaders marked as beaten. */
  beaten: number[];
  /** Leader id → ISO timestamp of the application sent from this device. */
  applied: Record<string, string>;
}

export const EMPTY_GYM_PROGRESS: GymProgress = { beaten: [], applied: {} };

function normalizeProgress(raw: unknown): GymProgress {
  if (!raw || typeof raw !== "object") return { beaten: [], applied: {} };
  const value = raw as { beaten?: unknown; applied?: unknown };
  const beaten = Array.isArray(value.beaten)
    ? Array.from(
        new Set(
          value.beaten.filter(
            (n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 13
          )
        )
      ).sort((a, b) => a - b)
    : [];
  const applied: Record<string, string> = {};
  if (value.applied && typeof value.applied === "object") {
    for (const [id, at] of Object.entries(value.applied as Record<string, unknown>)) {
      if (typeof at === "string" && at) applied[id] = at;
    }
  }
  return { beaten, applied };
}

export function readGymProgress(): GymProgress {
  try {
    const raw = window.localStorage.getItem(GYM_STORAGE_KEY);
    if (!raw) return { beaten: [], applied: {} };
    return normalizeProgress(JSON.parse(raw));
  } catch {
    return { beaten: [], applied: {} };
  }
}

export function writeGymProgress(progress: GymProgress): void {
  try {
    window.localStorage.setItem(GYM_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Private mode or a full quota: the page keeps working for this visit.
  }
}

export function toggleBeaten(progress: GymProgress, order: number): GymProgress {
  const beaten = progress.beaten.includes(order)
    ? progress.beaten.filter((n) => n !== order)
    : [...progress.beaten, order].sort((a, b) => a - b);
  return { ...progress, beaten };
}

export function applyToGym(progress: GymProgress, leaderId: string, at: string): GymProgress {
  return { ...progress, applied: { ...progress.applied, [leaderId]: at } };
}

export function withdrawApplication(progress: GymProgress, leaderId: string): GymProgress {
  const applied = { ...progress.applied };
  delete applied[leaderId];
  return { ...progress, applied };
}

/** The trainer's next unbeaten gym, or null once all eight badges are earned. */
export function nextGym(gyms: GymLeader[], beaten: number[]): GymLeader | null {
  return gyms.find((gym) => !beaten.includes(gym.order)) ?? null;
}
