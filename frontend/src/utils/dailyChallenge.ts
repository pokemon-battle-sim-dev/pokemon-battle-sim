// Daily Challenge — deterministic boss generation, pure streak/reward rules,
// and the localStorage persistence boundary.
//
// The rules and numbers live in dailyChallengeConstants.ts (transcribed from
// docs/design/daily-challenge.md). Everything in this module is synchronous
// and offline-first: the day's boss is derived from the local calendar date.

import { createRng } from "../battle/engine/rng";
import type { PokedexCatalog, TeamEntryInput } from "../types";
import {
  DAILY_AFTER_30_REPEAT_CP,
  DAILY_AFTER_30_REPEAT_EVERY,
  DAILY_AFTER_30_REPEAT_SHIELD,
  DAILY_ANCHOR_DAY_NUMBER,
  DAILY_BOSS_TIERS,
  DAILY_DAY_HISTORY_LIMIT,
  DAILY_MAX_TIER_INDEX,
  DAILY_SEASON_DAYS,
  DAILY_SEASON_RANKS,
  DAILY_SEASON_TIER_BONUS_CAP,
  DAILY_SEED_PREFIX,
  DAILY_SHIELD_MAX,
  DAILY_SHIELD_OVERFLOW_CP,
  DAILY_STARTER_SHIELD,
  DAILY_STATE_VERSION,
  DAILY_STORAGE_KEY,
  DAILY_STREAK_MILESTONES,
  DAILY_TIER_FIRST_CLEAR_BADGES,
  DAILY_TIER_ORDER,
  DAILY_WEEKDAY_BASE_TIER,
  type DailyBossTier,
  type DailyRank,
  type DailyStreakMilestone,
  type DailyTierId,
} from "./dailyChallengeConstants";
import { offlineBuildRandomPokemon } from "./offlineBuilder";

export interface DailyDayRecord {
  attempts: number; // settled battles today (wins + losses + practice)
  won: boolean; // whether today's first win has been claimed
  firstWinTurns: number | null; // turns in the first-win battle (practice never overwrites it)
  firstWinAt: number | null; // epoch ms of the first-win settlement
  tierId: DailyTierId;
  bossSpecies: string[]; // boss lineup in deal order
  teamNames: string[]; // player's team at first win
}

export interface DailyChallengeState {
  version: 1;
  lastEvaluatedDayKey: string | null;
  lastWinDayKey: string | null;
  currentStreak: number;
  bestStreak: number;
  lifetimeCp: number;
  seasonCp: Record<string, number>;
  shields: number;
  shieldUsedOnDayKey: string | null;
  badgeIds: string[];
  titleIds: string[];
  totalWins: number;
  totalAttempts: number;
  days: Record<string, DailyDayRecord>;
}

export function defaultDailyState(): DailyChallengeState {
  return {
    version: DAILY_STATE_VERSION,
    lastEvaluatedDayKey: null,
    lastWinDayKey: null,
    currentStreak: 0,
    bestStreak: 0,
    lifetimeCp: 0,
    seasonCp: {},
    shields: 0,
    shieldUsedOnDayKey: null,
    badgeIds: [],
    titleIds: [],
    totalWins: 0,
    totalAttempts: 0,
    days: {},
  };
}

export interface DailyInfo {
  dayKey: string;
  dayNumber: number;
  offset: number;
  seasonIndex: number;
  cycleDay: number;
  weekInSeason: number;
  weekday: number;
  tierId: DailyTierId;
  tier: DailyBossTier;
  battleSeed: number;
}

export interface DailyBoss {
  info: DailyInfo;
  entries: TeamEntryInput[];
}

export interface DailyAttemptInput {
  dayKey: string;
  tierId: DailyTierId;
  won: boolean;
  turns: number;
  teamNames: string[];
  /** Optional metadata stored for the day's history. */
  bossSpecies?: string[];
  /** Optional clock override for deterministic tests. */
  now?: number;
}

export interface DailyWinReward {
  cpDaily: number;
  cpMilestones: Array<{ days: number; cp: number }>;
  cpShieldOverflow: number;
  totalCpGained: number;
  newBadges: string[];
  newTitles: string[];
  streak: number;
  shieldsAfter: number;
  firstClearTierBadge: string | null;
  shieldConsumedOnDayKey: string | null;
}

const DAY_MS = 86_400_000;
const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** FNV-1a 32-bit (unsigned), over UTF-16 code units. */
export function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local calendar date as YYYY-MM-DD (the device's local day). */
export function dayKeyOf(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Pure calendar-day number (UTC midnight arithmetic avoids DST/local-offset traps). */
export function dayNumberFromKey(dayKey: string): number {
  const m = DAY_KEY_RE.exec(dayKey);
  if (!m) throw new RangeError(`Invalid dayKey: ${dayKey}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d
  ) {
    throw new RangeError(`Invalid dayKey: ${dayKey}`);
  }
  return Math.floor(ms / DAY_MS);
}

function dayKeyFromNumber(dayNumber: number): string {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

/** Add calendar days to a dayKey without local-time DST effects. */
export function addDaysToKey(dayKey: string, amount: number): string {
  return dayKeyFromNumber(dayNumberFromKey(dayKey) + amount);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function tierIndexFor(seasonIndex: number, weekInSeason: number, weekday: number): number {
  const seasonBonus = clamp(seasonIndex, 0, DAILY_SEASON_TIER_BONUS_CAP);
  return Math.min(
    DAILY_MAX_TIER_INDEX,
    DAILY_WEEKDAY_BASE_TIER[weekday] + weekInSeason + seasonBonus
  );
}

export function getDailyInfo(dayKey: string): DailyInfo {
  const dayNumber = dayNumberFromKey(dayKey);
  const offset = dayNumber - DAILY_ANCHOR_DAY_NUMBER;
  const seasonIndex = Math.floor(offset / DAILY_SEASON_DAYS);
  const cycleDay = ((offset % DAILY_SEASON_DAYS) + DAILY_SEASON_DAYS) % DAILY_SEASON_DAYS;
  const weekInSeason = Math.floor(cycleDay / 7);
  const weekday = cycleDay % 7;
  const tierId = DAILY_TIER_ORDER[tierIndexFor(seasonIndex, weekInSeason, weekday)];
  const tier = DAILY_BOSS_TIERS[tierId];
  const battleSeed = fnv1a32(`${DAILY_SEED_PREFIX}|battle|${dayKey}`);
  return { dayKey, dayNumber, offset, seasonIndex, cycleDay, weekInSeason, weekday, tierId, tier, battleSeed };
}

function bstOf(catalog: PokedexCatalog, species: string): number {
  const stats = catalog.pokemon[species]?.stats;
  if (!stats) return 0;
  return Object.values(stats).reduce((sum, value) => sum + Number(value ?? 0), 0);
}

function shuffledPool(
  catalog: PokedexCatalog,
  tier: DailyBossTier,
  seasonIndex: number
): string[] {
  const pool = catalog.names
    .filter((name) => {
      const bst = bstOf(catalog, name);
      return bst >= tier.minBst && bst <= tier.maxBst;
    })
    // Pool order must be identical on every device: BST ascending, then name.
    .sort((a, b) => bstOf(catalog, a) - bstOf(catalog, b) || a.localeCompare(b));
  // The season shuffle seed uses the numeric tier index (0..5), not "T0".."T5".
  // This matches the calibration script and the golden vectors in the spec.
  const tierIndex = DAILY_TIER_ORDER.indexOf(tier.id);
  const rng = createRng(fnv1a32(`${DAILY_SEED_PREFIX}|season:${seasonIndex}|tier:${tierIndex}`));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

function cursorForTier(
  seasonIndex: number,
  cycleDay: number,
  tier: DailyBossTier
): number {
  let cursor = 0;
  for (let day = 0; day < cycleDay; day += 1) {
    const weekInSeason = Math.floor(day / 7);
    const weekday = day % 7;
    const tierIndex = tierIndexFor(seasonIndex, weekInSeason, weekday);
    if (DAILY_TIER_ORDER[tierIndex] === tier.id) cursor += tier.teamSize;
  }
  return cursor;
}

/**
 * Build today's boss from the catalog. Deterministic for a given dayKey:
 * same season shuffle, same cursor, same per-slot individual seeds.
 */
export function getDailyBoss(dayKey: string, catalog: PokedexCatalog): DailyBoss {
  const info = getDailyInfo(dayKey);
  const tier = info.tier;
  const pool = shuffledPool(catalog, tier, info.seasonIndex);
  if (pool.length === 0) {
    throw new Error(`Daily pool is empty for tier ${tier.id}`);
  }
  const cursor = cursorForTier(info.seasonIndex, info.cycleDay, tier);
  const entries: TeamEntryInput[] = [];
  for (let slot = 0; slot < tier.teamSize; slot += 1) {
    const species = pool[(cursor + slot) % pool.length];
    const rng = createRng(fnv1a32(`${DAILY_SEED_PREFIX}|boss|${dayKey}|${slot}|${species}`));
    const pokemon = offlineBuildRandomPokemon(catalog, species, () => rng.next(), {
      ivMin: tier.ivMin,
      ivMax: tier.ivMax,
      preferStrongMoves: tier.preferStrongMoves,
      level: tier.level,
      // Daily Challenge is a hand-calibrated mode whose published golden
      // vectors and balance data use the full move pool, not level-up gating.
      respectLearnset: false,
    });
    entries.push({ id: `daily-${dayKey}-${slot}`, pokemon });
  }
  return { info, entries };
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function isValidDayRecord(value: unknown): value is DailyDayRecord {
  if (!value || typeof value !== "object") return false;
  const day = value as Partial<DailyDayRecord>;
  return (
    typeof day.attempts === "number" &&
    typeof day.won === "boolean" &&
    (day.firstWinTurns === null || typeof day.firstWinTurns === "number") &&
    (day.firstWinAt === null || typeof day.firstWinAt === "number") &&
    typeof day.tierId === "string" &&
    DAILY_TIER_ORDER.includes(day.tierId as DailyTierId) &&
    Array.isArray(day.bossSpecies) &&
    Array.isArray(day.teamNames)
  );
}

function sanitizeLoadedState(parsed: unknown): DailyChallengeState {
  const base = defaultDailyState();
  if (!parsed || typeof parsed !== "object") return base;
  const raw = parsed as Partial<DailyChallengeState>;
  if (raw.version !== DAILY_STATE_VERSION) return base;

  const seasonCp: Record<string, number> = {};
  if (raw.seasonCp && typeof raw.seasonCp === "object") {
    for (const [key, value] of Object.entries(raw.seasonCp)) {
      if (typeof value === "number" && Number.isFinite(value)) seasonCp[key] = value;
    }
  }
  const days: Record<string, DailyDayRecord> = {};
  if (raw.days && typeof raw.days === "object") {
    for (const [key, value] of Object.entries(raw.days)) {
      if (DAY_KEY_RE.test(key) && isValidDayRecord(value)) {
        days[key] = {
          ...value,
          bossSpecies: [...value.bossSpecies],
          teamNames: [...value.teamNames],
        };
      }
    }
  }
  const numberOr = (value: unknown, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback;

  return {
    version: DAILY_STATE_VERSION,
    lastEvaluatedDayKey:
      typeof raw.lastEvaluatedDayKey === "string" && DAY_KEY_RE.test(raw.lastEvaluatedDayKey)
        ? raw.lastEvaluatedDayKey
        : null,
    lastWinDayKey:
      typeof raw.lastWinDayKey === "string" && DAY_KEY_RE.test(raw.lastWinDayKey)
        ? raw.lastWinDayKey
        : null,
    currentStreak: Math.max(0, Math.floor(numberOr(raw.currentStreak, 0))),
    bestStreak: Math.max(0, Math.floor(numberOr(raw.bestStreak, 0))),
    lifetimeCp: Math.max(0, numberOr(raw.lifetimeCp, 0)),
    seasonCp,
    shields: clamp(Math.floor(numberOr(raw.shields, 0)), 0, DAILY_SHIELD_MAX),
    shieldUsedOnDayKey:
      typeof raw.shieldUsedOnDayKey === "string" && DAY_KEY_RE.test(raw.shieldUsedOnDayKey)
        ? raw.shieldUsedOnDayKey
        : null,
    badgeIds: Array.isArray(raw.badgeIds)
      ? Array.from(new Set(raw.badgeIds.filter((id): id is string => typeof id === "string")))
      : [],
    titleIds: Array.isArray(raw.titleIds)
      ? Array.from(new Set(raw.titleIds.filter((id): id is string => typeof id === "string")))
      : [],
    totalWins: Math.max(0, Math.floor(numberOr(raw.totalWins, 0))),
    totalAttempts: Math.max(0, Math.floor(numberOr(raw.totalAttempts, 0))),
    days,
  };
}

export function loadDailyState(storage?: Storage): DailyChallengeState {
  const target = storage ?? getDefaultStorage();
  if (!target) return defaultDailyState();
  try {
    const raw = target.getItem(DAILY_STORAGE_KEY);
    if (!raw) return defaultDailyState();
    return sanitizeLoadedState(JSON.parse(raw));
  } catch {
    return defaultDailyState();
  }
}

export function saveDailyState(state: DailyChallengeState, storage?: Storage): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;
  try {
    target.setItem(DAILY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or unavailable: gameplay continues in memory.
  }
}

function cloneDays(days: Record<string, DailyDayRecord>): Record<string, DailyDayRecord> {
  const out: Record<string, DailyDayRecord> = {};
  for (const [key, day] of Object.entries(days)) {
    out[key] = {
      ...day,
      bossSpecies: [...day.bossSpecies],
      teamNames: [...day.teamNames],
    };
  }
  return out;
}

function cloneState(state: DailyChallengeState): DailyChallengeState {
  return {
    ...state,
    seasonCp: { ...state.seasonCp },
    badgeIds: [...state.badgeIds],
    titleIds: [...state.titleIds],
    days: cloneDays(state.days),
  };
}

/**
 * Settle missed days when the local calendar advances. Pure: never mutates its
 * input, returns the same reference when there is nothing to evaluate.
 */
export function ensureEvaluated(
  state: DailyChallengeState,
  todayKey: string
): DailyChallengeState {
  if (state.lastEvaluatedDayKey !== null && todayKey <= state.lastEvaluatedDayKey) {
    return state;
  }
  const next = cloneState(state);
  const last = next.lastWinDayKey;
  if (last !== null && todayKey > last) {
    const missed = dayNumberFromKey(todayKey) - dayNumberFromKey(last) - 1;
    if (missed === 1 && next.shields > 0) {
      next.shields -= 1;
      next.shieldUsedOnDayKey = addDaysToKey(last, 1);
    } else if (missed >= 1) {
      next.currentStreak = 0;
    }
  }
  next.lastEvaluatedDayKey = todayKey;
  return next;
}

function grantCp(state: DailyChallengeState, amount: number, dayKey: string): void {
  if (amount === 0) return;
  state.lifetimeCp += amount;
  const season = String(getDailyInfo(dayKey).seasonIndex);
  state.seasonCp[season] = (state.seasonCp[season] ?? 0) + amount;
}

/** Returns the overflow CP granted for shields beyond the cap. */
function grantShield(
  state: DailyChallengeState,
  requested: number,
  dayKey: string
): number {
  let overflowCp = 0;
  for (let i = 0; i < requested; i += 1) {
    if (state.shields < DAILY_SHIELD_MAX) {
      state.shields += 1;
    } else {
      grantCp(state, DAILY_SHIELD_OVERFLOW_CP, dayKey);
      overflowCp += DAILY_SHIELD_OVERFLOW_CP;
    }
  }
  return overflowCp;
}

function findMilestone(streak: number): DailyStreakMilestone | undefined {
  return DAILY_STREAK_MILESTONES.find((milestone) => milestone.days === streak);
}

function trimDays(state: DailyChallengeState): void {
  const keys = Object.keys(state.days).sort();
  const excess = keys.length - DAILY_DAY_HISTORY_LIMIT;
  for (let i = 0; i < excess; i += 1) delete state.days[keys[i]];
}

/**
 * Record one finished battle. Failures and practice battles count as attempts
 * but never grant rewards; only the first win of a local day does.
 */
export function applyAttemptResult(
  state: DailyChallengeState,
  input: DailyAttemptInput
): { state: DailyChallengeState; reward: DailyWinReward | null } {
  const { dayKey, tierId, won, turns, teamNames, bossSpecies, now } = input;
  // Clock rollback: grant nothing, punish nothing.
  if (state.lastEvaluatedDayKey !== null && dayKey < state.lastEvaluatedDayKey) {
    return { state, reward: null };
  }

  const previousShieldUse = state.shieldUsedOnDayKey;
  const s = ensureEvaluated(cloneState(state), dayKey);
  const day: DailyDayRecord = s.days[dayKey]
    ? { ...s.days[dayKey] }
    : {
        attempts: 0,
        won: false,
        firstWinTurns: null,
        firstWinAt: null,
        tierId,
        bossSpecies: [],
        teamNames: [],
      };

  day.attempts += 1;
  day.tierId = tierId;
  if (bossSpecies) day.bossSpecies = [...bossSpecies];
  s.totalAttempts += 1;

  if (!won) {
    s.days[dayKey] = day;
    return { state: s, reward: null };
  }

  s.totalWins += 1;
  if (day.won || s.lastWinDayKey === dayKey) {
    // Practice after today's first win (or a repaired legacy state): no rewards.
    day.won = true;
    s.days[dayKey] = day;
    return { state: s, reward: null };
  }

  // First win today.
  day.won = true;
  day.firstWinTurns = turns;
  day.firstWinAt = now ?? Date.now();
  day.teamNames = [...teamNames];
  s.lastWinDayKey = dayKey;
  s.currentStreak += 1;
  s.bestStreak = Math.max(s.bestStreak, s.currentStreak);

  const tier = DAILY_BOSS_TIERS[tierId];
  const cpDaily = tier.baseCp;
  const cpMilestones: Array<{ days: number; cp: number }> = [];
  const newBadges: string[] = [];
  const newTitles: string[] = [];
  let cpShieldOverflow = 0;
  let firstClearTierBadge: string | null = null;

  if (s.totalWins === 1) {
    cpShieldOverflow += grantShield(s, DAILY_STARTER_SHIELD, dayKey);
  }
  grantCp(s, cpDaily, dayKey);

  const milestone = findMilestone(s.currentStreak);
  if (milestone) {
    grantCp(s, milestone.cp, dayKey);
    cpMilestones.push({ days: milestone.days, cp: milestone.cp });
    if (!s.badgeIds.includes(milestone.badgeId)) {
      s.badgeIds.push(milestone.badgeId);
      newBadges.push(milestone.badgeId);
    }
    if (!s.titleIds.includes(milestone.titleId)) {
      s.titleIds.push(milestone.titleId);
      newTitles.push(milestone.titleId);
    }
    cpShieldOverflow += grantShield(s, milestone.shield, dayKey);
  } else if (
    s.currentStreak > 30 &&
    (s.currentStreak - 30) % DAILY_AFTER_30_REPEAT_EVERY === 0
  ) {
    grantCp(s, DAILY_AFTER_30_REPEAT_CP, dayKey);
    cpMilestones.push({ days: s.currentStreak, cp: DAILY_AFTER_30_REPEAT_CP });
    cpShieldOverflow += grantShield(s, DAILY_AFTER_30_REPEAT_SHIELD, dayKey);
  }

  const tierBadge = DAILY_TIER_FIRST_CLEAR_BADGES[tierId].badgeId;
  if (!s.badgeIds.includes(tierBadge)) {
    s.badgeIds.push(tierBadge);
    newBadges.push(tierBadge);
    firstClearTierBadge = tierBadge;
  }

  s.days[dayKey] = day;
  trimDays(s);

  const totalCpGained =
    cpDaily + cpMilestones.reduce((sum, entry) => sum + entry.cp, 0) + cpShieldOverflow;
  const reward: DailyWinReward = {
    cpDaily,
    cpMilestones,
    cpShieldOverflow,
    totalCpGained,
    newBadges,
    newTitles,
    streak: s.currentStreak,
    shieldsAfter: s.shields,
    firstClearTierBadge,
    shieldConsumedOnDayKey:
      s.shieldUsedOnDayKey !== previousShieldUse ? s.shieldUsedOnDayKey : null,
  };
  return { state: s, reward };
}

/** Rank for the season containing dayKey, based on that season's CP. */
export function seasonRankOf(state: DailyChallengeState, dayKey: string): DailyRank {
  const seasonCp = state.seasonCp[String(getDailyInfo(dayKey).seasonIndex)] ?? 0;
  let rank = DAILY_SEASON_RANKS[0];
  for (const candidate of DAILY_SEASON_RANKS) {
    if (seasonCp >= candidate.minSeasonCp) rank = candidate;
  }
  return rank;
}

/** Milliseconds until the next local midnight. */
export function msUntilNextLocalMidnight(now: Date): number {
  const next = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(0, next.getTime() - now.getTime());
}
