import type {
  TowerActiveResponse,
  TowerBattleInfo,
  TowerNextResponse,
  TowerOpponentPreview,
  TowerRetireResponse,
  TowerRun,
} from "./types";

/** View model rendered by the tower result screen. */
export interface TowerResultState {
  run: TowerRun;
  finished: boolean;
  /** Total CP credited for the floor, including milestone bonuses. */
  rewardCp: number;
  /** Portion of `rewardCp` that came from first-clear / champion bonuses. */
  bonusCp: number;
  /** Milestone identifiers unlocked by this floor win. */
  milestonesUnlocked: string[];
  floorResult: "won" | "lost" | "retired";
  nextFloor: number | null;
  nextBattleId: string | null;
  nextPreview: TowerOpponentPreview[];
}

export interface TowerActiveView {
  phase: "battle" | "setup";
  run: TowerRun | null;
  battle: TowerBattleInfo | null;
}

/** Turn the `/runs/active` response into the page state it drives. */
export function towerActiveView(active: TowerActiveResponse): TowerActiveView {
  if (!active.active) {
    return { phase: "setup", run: null, battle: null };
  }
  return {
    phase: "battle",
    run: active.run,
    battle: {
      battle_id: active.battle_id,
      floor: active.floor,
      opponent_preview: active.opponent_preview,
    },
  };
}

/**
 * Resume metadata for the next floor. `/next` only returns identifiers, so the
 * preview is filled from `/runs/active` when it belongs to the same battle.
 */
export function towerNextFloorInfo(
  next: TowerNextResponse,
  active: TowerActiveResponse | null
): { nextFloor: number | null; nextBattleId: string | null; nextPreview: TowerOpponentPreview[] } {
  if (next.finished || !next.next) {
    return { nextFloor: null, nextBattleId: null, nextPreview: [] };
  }
  const { floor, battle_id: battleId } = next.next;
  if (active?.active && active.battle_id === battleId) {
    return { nextFloor: active.floor, nextBattleId: battleId, nextPreview: active.opponent_preview };
  }
  return { nextFloor: floor, nextBattleId: battleId, nextPreview: [] };
}

/** Build the result screen state from the server's `/next` authority. */
export function towerResultFromNext(
  next: TowerNextResponse,
  floorResult: "won" | "lost",
  active: TowerActiveResponse | null = null
): TowerResultState {
  // Older servers only returned the base `rewardCp`. Prefer the explicit
  // total so band-scaled rewards and milestone bonuses are never under-reported.
  const totalRewardCp =
    floorResult === "won"
      ? next.totalRewardCp ?? next.rewardCp + Math.max(0, next.bonusCp ?? 0)
      : 0;
  const bonusCp =
    floorResult === "won"
      ? Math.max(
          0,
          next.bonusCp ?? (next.totalRewardCp !== undefined ? totalRewardCp - next.rewardCp : 0)
        )
      : 0;
  return {
    run: next.run,
    finished: next.finished,
    rewardCp: totalRewardCp,
    bonusCp,
    milestonesUnlocked: floorResult === "won" ? next.milestonesUnlocked ?? [] : [],
    floorResult,
    ...towerNextFloorInfo(next, active),
  };
}

/** Retiring always ends the run; CP already shown for a cleared floor stays visible. */
export function towerResultFromRetire(
  retired: TowerRetireResponse,
  previous: TowerResultState | null = null
): TowerResultState {
  const keepPrevious = previous?.floorResult === "won";
  return {
    run: retired.run,
    finished: true,
    rewardCp: keepPrevious ? previous.rewardCp : 0,
    bonusCp: keepPrevious ? previous.bonusCp : 0,
    milestonesUnlocked: keepPrevious ? previous.milestonesUnlocked : [],
    floorResult: "retired",
    nextFloor: null,
    nextBattleId: null,
    nextPreview: [],
  };
}

const PENDING_RESULT_PREFIX = "pokemon-battle:tower-pending-result:v1:";

function pendingResultKey(accountKey: string): string {
  return `${PENDING_RESULT_PREFIX}${accountKey}`;
}

export function savePendingTowerResult(
  accountKey: string,
  result: TowerResultState,
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : null);
    store?.setItem(pendingResultKey(accountKey), JSON.stringify(result));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function loadPendingTowerResult(
  accountKey: string,
  active: TowerActiveResponse,
  storage?: Pick<Storage, "getItem" | "removeItem"> | null
): TowerResultState | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : null);
    const raw = store?.getItem(pendingResultKey(accountKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TowerResultState | null;
    if (!parsed || !parsed.run) return null;
    if (!active.active) {
      store?.removeItem(pendingResultKey(accountKey));
      return null;
    }
    if (
      parsed.run.run_id !== active.run.run_id ||
      (parsed.nextBattleId && parsed.nextBattleId !== active.battle_id)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingTowerResult(
  accountKey: string,
  storage?: Pick<Storage, "removeItem"> | null
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.sessionStorage : null);
    store?.removeItem(pendingResultKey(accountKey));
  } catch {
    // Ignore storage restrictions.
  }
}
