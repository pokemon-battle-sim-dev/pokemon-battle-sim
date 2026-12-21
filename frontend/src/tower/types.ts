/** Shared types for the Battle Tower HTTP API (`/api/v1/tower`). */

export type TowerAiLevel = "easy" | "normal" | "hard";

export interface TowerBand {
  floorMin: number;
  floorMax: number;
  teamSize: number;
  aiLevel: TowerAiLevel;
  ivMin: number;
  ivMax: number;
  /** Base CP for winning a floor in this band (published by `/tower/config`). */
  rewardCp?: number;
}

/** One-time and repeat bonus amounts published alongside the band rewards. */
export interface TowerBonuses {
  bandFirstClearCp: number;
  championFloor: number;
  championFirstClearCp: number;
  championRepeatClearCp: number;
}

export interface TowerConfig {
  maxFloors: number;
  bands: TowerBand[];
  rewardCpPerFloor: number;
  seedVersion: number;
  bonuses?: TowerBonuses;
}

export type TowerRunStatus = "active" | "retired" | "finished";

/** Run shape as exposed by the tower API (snake_case on purpose). */
export interface TowerRun {
  run_id: string;
  run_seed: string;
  current_floor: number;
  best_floor: number;
  status: TowerRunStatus;
  earned_cp: number;
  started_at: number;
  updated_at: number;
}

export interface TowerOpponentPreview {
  name: string;
  nickname: string | null;
  level: number;
  types: string[];
}

export interface TowerBattleInfo {
  battle_id: string;
  floor: number;
  opponent_preview: TowerOpponentPreview[];
}

export interface TowerRecord {
  bestFloor: number;
  totalWins: number;
  totalRuns: number;
  totalCp: number;
}

export interface TowerStartResponse {
  run: TowerRun;
  battle_id: string;
  floor: number;
  opponent_preview: TowerOpponentPreview[];
}

export type TowerActiveResponse =
  | { active: false }
  | ({ active: true; run: TowerRun } & TowerBattleInfo);

export interface TowerNextResponse {
  run: TowerRun;
  finished: boolean;
  /** Base CP credited for clearing the floor (band-scaled on current servers). */
  rewardCp: number;
  /** Extra CP from first-clear, champion or repeat-clear bonuses. */
  bonusCp?: number;
  /** Total CP credited for the floor, including milestones. */
  totalRewardCp?: number;
  /** Milestone identifiers unlocked by this clear (e.g. `B1`, `CHAMPION`). */
  milestonesUnlocked?: string[];
  /** Only the identifiers are returned here; fetch `/runs/active` for the preview. */
  next: { battle_id: string; floor: number } | null;
}

export interface TowerRetireResponse {
  run: TowerRun;
  bankedCp: number;
}
