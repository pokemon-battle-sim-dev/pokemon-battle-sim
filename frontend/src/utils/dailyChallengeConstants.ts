// Daily Challenge tuning constants.
//
// Numeric values are transcribed verbatim from docs/design/daily-challenge.md
// (§8.2). Changing any rule or value here changes the challenge itself; bump
// DAILY_SEED_PREFIX whenever the generated bosses or battle seeds should change.

export type DailyTierId = "T0" | "T1" | "T2" | "T3" | "T4" | "T5";
export type DailyBossAi = "normal" | "hard";

export interface DailyBossTier {
  id: DailyTierId;
  name: string; // Chinese display name
  nameEn: string;
  minBst: number; // inclusive lower bound for the pool
  maxBst: number; // inclusive upper bound for the pool
  poolSize: number; // snapshot of the current catalog, asserted by tests
  teamSize: 3 | 4 | 5 | 6; // boss size == player's entry limit
  ai: DailyBossAi;
  preferStrongMoves: boolean;
  ivMin: number;
  ivMax: number;
  level: 50;
  baseCp: number; // first-win CP for the day
}

export const DAILY_BOSS_TIERS: Record<DailyTierId, DailyBossTier> = {
  T0: { id: "T0", name: "新秀", nameEn: "Rookie", minBst: 260, maxBst: 399, poolSize: 320, teamSize: 3, ai: "normal", preferStrongMoves: false, ivMin: 0.82, ivMax: 0.90, level: 50, baseCp: 10 },
  T1: { id: "T1", name: "道馆", nameEn: "Gym", minBst: 400, maxBst: 439, poolSize: 103, teamSize: 3, ai: "normal", preferStrongMoves: true, ivMin: 0.84, ivMax: 0.92, level: 50, baseCp: 15 },
  T2: { id: "T2", name: "精英", nameEn: "Elite", minBst: 440, maxBst: 479, poolSize: 113, teamSize: 4, ai: "hard", preferStrongMoves: true, ivMin: 0.86, ivMax: 0.94, level: 50, baseCp: 20 },
  T3: { id: "T3", name: "天王", nameEn: "E4", minBst: 480, maxBst: 519, poolSize: 202, teamSize: 4, ai: "hard", preferStrongMoves: true, ivMin: 0.98, ivMax: 1.04, level: 50, baseCp: 30 },
  T4: { id: "T4", name: "冠军", nameEn: "Champion", minBst: 520, maxBst: 569, poolSize: 99, teamSize: 5, ai: "hard", preferStrongMoves: true, ivMin: 0.96, ivMax: 1.02, level: 50, baseCp: 40 },
  T5: { id: "T5", name: "大师", nameEn: "Master", minBst: 570, maxBst: 720, poolSize: 122, teamSize: 6, ai: "hard", preferStrongMoves: true, ivMin: 0.84, ivMax: 0.92, level: 50, baseCp: 60 },
};
export const DAILY_TIER_ORDER: readonly DailyTierId[] = ["T0", "T1", "T2", "T3", "T4", "T5"];

export const DAILY_SEED_PREFIX = "pbs-daily-v1"; // bump whenever rules change
export const DAILY_SEASON_DAYS = 28;
export const DAILY_ANCHOR_DAY_NUMBER = 20458; // 2026-01-05 (Monday) epoch day
export const DAILY_WEEKDAY_BASE_TIER = [0, 0, 1, 1, 2, 2, 3] as const; // Monday..Sunday
export const DAILY_SEASON_TIER_BONUS_CAP = 1; // seasonBonus = clamp(seasonIndex, 0, 1)
export const DAILY_MAX_TIER_INDEX = 5;
export const DAILY_MAX_TURNS = 500; // reaching this is treated as a loss

// Rewards and streaks
export interface DailyStreakMilestone {
  days: number;
  badgeId: string;
  badgeName: string;
  titleId: string;
  titleName: string;
  cp: number; // paid every time this streak is reached
  shield: number; // shields granted, subject to cap and overflow conversion
}
export const DAILY_STREAK_MILESTONES: readonly DailyStreakMilestone[] = [
  { days: 3, badgeId: "daily-streak-3", badgeName: "连星·铜", titleId: "daily-title-3", titleName: "渐入佳境", cp: 30, shield: 0 },
  { days: 7, badgeId: "daily-streak-7", badgeName: "连星·银", titleId: "daily-title-7", titleName: "一周连胜", cp: 80, shield: 1 },
  { days: 14, badgeId: "daily-streak-14", badgeName: "连星·金", titleId: "daily-title-14", titleName: "半月不辍", cp: 200, shield: 1 },
  { days: 30, badgeId: "daily-streak-30", badgeName: "连星·星耀", titleId: "daily-title-30", titleName: "每日挑战大师", cp: 600, shield: 1 },
  { days: 60, badgeId: "daily-streak-60", badgeName: "连星·殿堂", titleId: "daily-title-60", titleName: "殿堂训练家", cp: 600, shield: 1 },
  { days: 100, badgeId: "daily-streak-100", badgeName: "连星·传说", titleId: "daily-title-100", titleName: "百日不辍", cp: 1000, shield: 1 },
] as const;
export const DAILY_AFTER_30_REPEAT_EVERY = 7; // streak > 30 and a multiple of 7, excluding the table above
export const DAILY_AFTER_30_REPEAT_CP = 80;
export const DAILY_AFTER_30_REPEAT_SHIELD = 1;

export const DAILY_SHIELD_MAX = 1;
export const DAILY_SHIELD_OVERFLOW_CP = 30; // CP granted per shield when already at the cap
export const DAILY_STARTER_SHIELD = 1; // granted with the first ever first-win

export const DAILY_TIER_FIRST_CLEAR_BADGES: Record<DailyTierId, { badgeId: string; badgeName: string }> = {
  T0: { badgeId: "daily-clear-t0", badgeName: "新秀之证" },
  T1: { badgeId: "daily-clear-t1", badgeName: "道馆之证" },
  T2: { badgeId: "daily-clear-t2", badgeName: "精英之证" },
  T3: { badgeId: "daily-clear-t3", badgeName: "天王之证" },
  T4: { badgeId: "daily-clear-t4", badgeName: "冠军之证" },
  T5: { badgeId: "daily-clear-t5", badgeName: "大师之证" },
};

export interface DailyRank {
  id: string;
  name: string;
  minSeasonCp: number;
}
export const DAILY_SEASON_RANKS: readonly DailyRank[] = [
  { id: "bronze", name: "青铜", minSeasonCp: 0 },
  { id: "silver", name: "白银", minSeasonCp: 300 },
  { id: "gold", name: "黄金", minSeasonCp: 700 },
  { id: "platinum", name: "铂金", minSeasonCp: 1200 },
  { id: "diamond", name: "钻石", minSeasonCp: 1800 },
] as const;

export const DAILY_STORAGE_KEY = "pbs.dailyChallenge.v1";
export const DAILY_STATE_VERSION = 1;
export const DAILY_DAY_HISTORY_LIMIT = 90;
