import { describe, expect, it } from "vitest";
import catalogJson from "../../public/data/catalog.json";
import { createBattleEngine } from "../battle/engine/battleEngine";
import type { BattleSnapshot } from "../battle/runtime/contracts";
import type { PokedexCatalog } from "../types";
import {
  DAILY_AFTER_30_REPEAT_CP,
  DAILY_BOSS_TIERS,
  DAILY_SEASON_RANKS,
  DAILY_SHIELD_MAX,
  DAILY_STORAGE_KEY,
  DAILY_STREAK_MILESTONES,
  DAILY_TIER_ORDER,
  type DailyTierId,
} from "./dailyChallengeConstants";
import {
  addDaysToKey,
  applyAttemptResult,
  dayKeyOf,
  dayNumberFromKey,
  defaultDailyState,
  ensureEvaluated,
  fnv1a32,
  getDailyBoss,
  getDailyInfo,
  loadDailyState,
  saveDailyState,
  seasonRankOf,
  type DailyChallengeState,
} from "./dailyChallenge";

const catalog = catalogJson as unknown as PokedexCatalog;
const ANCHOR = "2026-01-05";
const day = (offset: number) => addDaysToKey(ANCHOR, offset);

function winState(
  state: DailyChallengeState,
  dayKey: string,
  tierId?: DailyTierId,
  now = 1_700_000_000_000
): { state: DailyChallengeState; reward: ReturnType<typeof applyAttemptResult>["reward"] } {
  const actualTier = tierId ?? getDailyInfo(dayKey).tierId;
  return applyAttemptResult(state, {
    dayKey,
    tierId: actualTier,
    won: true,
    turns: 8,
    teamNames: ["pikachu"],
    bossSpecies: getDailyBoss(dayKey, catalog).entries.map((entry) => entry.pokemon.name),
    now,
  });
}

function classInMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, String(value)),
  };
}

describe("daily boss golden vectors", () => {
  const vectors: Array<{
    dayKey: string;
    dayNumber: number;
    offset: number;
    seasonIndex: number;
    cycleDay: number;
    tierId: DailyTierId;
    teamSize: number;
    battleSeed: number;
    species: string[];
  }> = [
    {
      dayKey: "2026-01-05",
      dayNumber: 20458,
      offset: 0,
      seasonIndex: 0,
      cycleDay: 0,
      tierId: "T0",
      teamSize: 3,
      battleSeed: 3201067582,
      species: ["frigibax", "shinx", "toedscool"],
    },
    {
      dayKey: "2026-01-11",
      dayNumber: 20464,
      offset: 6,
      seasonIndex: 0,
      cycleDay: 6,
      tierId: "T3",
      teamSize: 4,
      battleSeed: 3200920487,
      species: ["dubwool", "escavalier", "hatterene", "oranguru"],
    },
    {
      dayKey: "2026-01-25",
      dayNumber: 20478,
      offset: 20,
      seasonIndex: 0,
      cycleDay: 20,
      tierId: "T5",
      teamSize: 6,
      battleSeed: 718377328,
      species: ["iron-thorns", "sandy-shocks", "iron-bundle", "arceus", "celebi", "victini"],
    },
    {
      dayKey: "2026-02-02",
      dayNumber: 20486,
      offset: 28,
      seasonIndex: 1,
      cycleDay: 0,
      tierId: "T1",
      teamSize: 3,
      battleSeed: 185112072,
      species: ["watchog", "dunsparce", "lairon"],
    },
  ];

  for (const vector of vectors) {
    it(`matches ${vector.dayKey} (${vector.tierId})`, () => {
      const info = getDailyInfo(vector.dayKey);
      expect(info.dayNumber).toBe(vector.dayNumber);
      expect(info.offset).toBe(vector.offset);
      expect(info.seasonIndex).toBe(vector.seasonIndex);
      expect(info.cycleDay).toBe(vector.cycleDay);
      expect(info.tierId).toBe(vector.tierId);
      expect(info.tier.teamSize).toBe(vector.teamSize);
      expect(info.battleSeed).toBe(vector.battleSeed);
      expect(dayNumberFromKey(vector.dayKey)).toBe(vector.dayNumber);

      const boss = getDailyBoss(vector.dayKey, catalog);
      expect(boss.info).toEqual(info);
      expect(boss.entries.map((entry) => entry.pokemon.name)).toEqual(vector.species);
      expect(boss.entries).toHaveLength(vector.teamSize);
      expect(boss.entries.map((entry) => entry.id)).toEqual(
        vector.species.map((_, slot) => `daily-${vector.dayKey}-${slot}`)
      );
      for (const entry of boss.entries) {
        expect(entry.pokemon.level).toBe(50);
        expect(entry.pokemon.moves).toHaveLength(4);
        expect(entry.pokemon.current_hp).toBe(entry.pokemon.max_hp);
      }
    });
  }

  it("matches the first boss's nature, ability, stats and moves exactly", () => {
    const [frigibax, shinx, toedscool] = getDailyBoss(ANCHOR, catalog).entries.map(
      (entry) => entry.pokemon
    );
    expect(frigibax).toMatchObject({
      nature: "special (+SpA, -Atk)",
      ability: "ice-body",
      stats: { hp: 120, attack: 75, defense: 57, sp_attack: 53, sp_defense: 56, speed: 64 },
    });
    expect(frigibax.moves.map((move) => move.name)).toEqual([
      "protect",
      "snowscape",
      "substitute",
      "sleep-talk",
    ]);
    expect(shinx).toMatchObject({
      nature: "speed (+Spe, -SpD)",
      ability: "rivalry",
      stats: { hp: 102, attack: 74, defense: 46, sp_attack: 52, sp_defense: 42, speed: 61 },
    });
    expect(shinx.moves.map((move) => move.name)).toEqual([
      "thunder-wave",
      "natural-gift",
      "mud-slap",
      "frustration",
    ]);
    expect(toedscool).toMatchObject({
      nature: "speed (+Spe, -SpD)",
      ability: "mycelium-might",
      stats: { hp: 100, attack: 49, defense: 45, sp_attack: 58, sp_defense: 92, speed: 81 },
    });
    expect(toedscool.moves.map((move) => move.name)).toEqual([
      "absorb",
      "bullet-seed",
      "grass-knot",
      "stun-spore",
    ]);
  });

  it("is deterministic for a day and uses all four AI/seed fields from the tier", () => {
    const first = getDailyBoss(ANCHOR, catalog);
    const second = getDailyBoss(ANCHOR, catalog);
    expect(second).toEqual(first);
    expect(getDailyBoss(day(1), catalog)).not.toEqual(first);
    expect(getDailyInfo(ANCHOR).tier).toMatchObject({ ai: "normal", preferStrongMoves: false });
    expect(getDailyInfo("2026-01-11").tier).toMatchObject({ ai: "hard", preferStrongMoves: true });
  });

  it("has the documented pool sizes and weekday/tier schedule", () => {
    const bst = (name: string) =>
      Object.values(catalog.pokemon[name].stats).reduce((sum, value) => sum + value, 0);
    for (const tierId of DAILY_TIER_ORDER) {
      const tier = DAILY_BOSS_TIERS[tierId];
      const poolSize = catalog.names.filter((name) => {
        const value = bst(name);
        return value >= tier.minBst && value <= tier.maxBst;
      }).length;
      expect(poolSize, tierId).toBe(tier.poolSize);
      expect(tier.level).toBe(50);
      expect(tier.ivMin).toBeLessThanOrEqual(tier.ivMax);
    }
    const week = Array.from({ length: 7 }, (_, offset) => getDailyInfo(day(offset)).tierId);
    expect(week).toEqual(["T0", "T0", "T1", "T1", "T2", "T2", "T3"]);
    expect(getDailyInfo(day(7)).tierId).toBe("T1");
    expect(getDailyInfo(day(14)).tierId).toBe("T2");
    expect(getDailyInfo(day(21)).tierId).toBe("T3");
    expect(getDailyInfo(day(27)).tierId).toBe("T5");
    // Season 1 and beyond adds +1 to the base weekday tier, capped at T5.
    expect(getDailyInfo("2026-02-02").tierId).toBe("T1");
    expect(getDailyInfo(day(28 + 6)).tierId).toBe("T4");
    expect(getDailyInfo(day(28 + 14)).tierId).toBe("T3");
    expect(getDailyInfo(day(28 + 27)).tierId).toBe("T5");
  });

  it("validates day keys and hashes seeds with FNV-1a", () => {
    expect(fnv1a32("pbs-daily-v1|battle|2026-01-05")).toBe(3201067582);
    expect(fnv1a32("")).toBe(0x811c9dc5);
    expect(() => dayNumberFromKey("2026-02-30")).toThrow(RangeError);
    expect(() => dayNumberFromKey("2026-1-5")).toThrow(RangeError);
    expect(dayKeyOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("daily streak, shield and reward rules", () => {
  it("creates a clean default state and marks an empty history evaluated without inventing a streak", () => {
    const state = defaultDailyState();
    expect(state).toMatchObject({
      version: 1,
      currentStreak: 0,
      bestStreak: 0,
      lifetimeCp: 0,
      shields: 0,
      days: {},
    });
    const evaluated = ensureEvaluated(state, ANCHOR);
    expect(evaluated).not.toBe(state);
    expect(evaluated.lastEvaluatedDayKey).toBe(ANCHOR);
    expect(evaluated.currentStreak).toBe(0);
    expect(evaluated.shields).toBe(0);
    expect(ensureEvaluated(evaluated, ANCHOR)).toBe(evaluated);
  });

  it("gives no reward for a loss or a practice win after today's first win", () => {
    const loss = applyAttemptResult(defaultDailyState(), {
      dayKey: ANCHOR,
      tierId: "T0",
      won: false,
      turns: 6,
      teamNames: ["pikachu"],
    });
    expect(loss.reward).toBeNull();
    expect(loss.state.currentStreak).toBe(0);
    expect(loss.state.totalAttempts).toBe(1);
    expect(loss.state.totalWins).toBe(0);
    expect(loss.state.days[ANCHOR]).toMatchObject({ attempts: 1, won: false, firstWinTurns: null });

    const first = winState(defaultDailyState(), ANCHOR);
    expect(first.reward).not.toBeNull();
    const practice = winState(first.state, ANCHOR);
    expect(practice.reward).toBeNull();
    expect(practice.state.currentStreak).toBe(1);
    expect(practice.state.totalWins).toBe(2);
    expect(practice.state.totalAttempts).toBe(2);
    expect(practice.state.lifetimeCp).toBe(10);
    expect(practice.state.days[ANCHOR].attempts).toBe(2);
    expect(practice.state.days[ANCHOR].firstWinTurns).toBe(8);
  });

  it("pays the daily CP, starter shield and tier badge on the first ever win only", () => {
    const first = winState(defaultDailyState(), ANCHOR);
    expect(first.reward).toMatchObject({
      cpDaily: 10,
      cpMilestones: [],
      cpShieldOverflow: 0,
      totalCpGained: 10,
      streak: 1,
      shieldsAfter: 1,
      firstClearTierBadge: "daily-clear-t0",
      shieldConsumedOnDayKey: null,
    });
    expect(first.reward?.newBadges).toEqual(["daily-clear-t0"]);
    expect(first.state.lifetimeCp).toBe(10);
    expect(first.state.seasonCp["0"]).toBe(10);
    expect(first.state.shields).toBe(DAILY_SHIELD_MAX);
    expect(first.state.bestStreak).toBe(1);

    const second = winState(first.state, day(1));
    expect(second.reward?.totalCpGained).toBe(10);
    expect(second.reward?.cpShieldOverflow).toBe(0);
    expect(second.reward?.newBadges).toEqual([]);
    expect(second.reward?.firstClearTierBadge).toBeNull();
    expect(second.state.shields).toBe(1);
    expect(second.state.currentStreak).toBe(2);
  });

  it("consumes a shield on exactly one missed day and resets on two missed days", () => {
    const first = winState(defaultDailyState(), day(0)).state;
    const repaired = winState(first, day(2));
    expect(repaired.state.currentStreak).toBe(2);
    expect(repaired.state.shields).toBe(0);
    expect(repaired.state.shieldUsedOnDayKey).toBe(day(1));
    expect(repaired.reward?.shieldConsumedOnDayKey).toBe(day(1));
    expect(repaired.state.days[day(1)]).toBeUndefined();
    // Day 3 is missed without a shield, so the streak restarts at one.
    const afterSecondMiss = winState(repaired.state, day(4)).state;
    expect(afterSecondMiss.currentStreak).toBe(1);
    expect(afterSecondMiss.bestStreak).toBe(2);

    const afterMiss = winState(repaired.state, day(6));
    expect(afterMiss.state.currentStreak).toBe(1);
    expect(afterMiss.state.bestStreak).toBe(2);
    expect(afterMiss.state.lastWinDayKey).toBe(day(6));
    expect(afterMiss.state.shields).toBe(0);

    const twoMissed = winState(winState(defaultDailyState(), day(0)).state, day(3));
    expect(twoMissed.state.currentStreak).toBe(1);
    expect(twoMissed.state.shields).toBe(1);
    expect(twoMissed.state.shieldUsedOnDayKey).toBeNull();
  });

  it("does not consume a shield when evaluation has nothing to repair", () => {
    const first = winState(defaultDailyState(), day(0)).state;
    const evaluated = ensureEvaluated({ ...first, lastWinDayKey: null }, day(5));
    expect(evaluated.shields).toBe(1);
    expect(evaluated.currentStreak).toBe(1);
    const evaluated2 = ensureEvaluated(first, day(0));
    expect(evaluated2).toBe(first);
    // Same day evaluation is idempotent and never charges a missed day.
    const again = ensureEvaluated(evaluated2, day(0));
    expect(again).toBe(first);
  });

  it("pays milestone CP, permanently unlocks badges/titles and converts capped shields", () => {
    let state = defaultDailyState();
    let day7Reward: ReturnType<typeof applyAttemptResult>["reward"] = null;
    let day3Reward: ReturnType<typeof applyAttemptResult>["reward"] = null;
    for (let offset = 0; offset < 7; offset += 1) {
      const result = winState(state, day(offset));
      state = result.state;
      if (offset === 2) day3Reward = result.reward;
      if (offset === 6) day7Reward = result.reward;
    }
    expect(day3Reward).toMatchObject({
      cpDaily: 15,
      cpMilestones: [{ days: 3, cp: 30 }],
      totalCpGained: 45,
      streak: 3,
      shieldsAfter: 1,
      firstClearTierBadge: "daily-clear-t1",
    });
    expect(day3Reward?.newBadges).toEqual(["daily-streak-3", "daily-clear-t1"]);
    expect(day3Reward?.newTitles).toEqual(["daily-title-3"]);

    expect(day7Reward).toMatchObject({
      cpDaily: 30,
      cpMilestones: [{ days: 7, cp: 80 }],
      cpShieldOverflow: 30,
      totalCpGained: 140,
      streak: 7,
      shieldsAfter: 1,
      firstClearTierBadge: "daily-clear-t3",
    });
    expect(day7Reward?.newBadges).toEqual(["daily-streak-7", "daily-clear-t3"]);
    expect(day7Reward?.newTitles).toEqual(["daily-title-7"]);
    expect(state.badgeIds).toContain("daily-clear-t0");
    expect(state.badgeIds).toContain("daily-streak-3");
    expect(state.badgeIds).toContain("daily-streak-7");
    expect(state.titleIds).toEqual(["daily-title-3", "daily-title-7"]);
    expect(state.lifetimeCp).toBe(10 + 10 + 45 + 15 + 20 + 20 + 140);
    expect(state.seasonCp["0"]).toBe(state.lifetimeCp);

    // Replaying day 7 must not re-grant milestone CP or duplicate badges.
    const replay = winState(state, day(6));
    expect(replay.reward).toBeNull();
    expect(replay.state.lifetimeCp).toBe(state.lifetimeCp);
    expect(new Set(replay.state.badgeIds).size).toBe(replay.state.badgeIds.length);
  });

  it("repeats +80 CP and shield overflow every 7 days after day 30, keeping all previous badges", () => {
    let state = defaultDailyState();
    let rewardAt37: ReturnType<typeof applyAttemptResult>["reward"] = null;
    for (let offset = 0; offset < 37; offset += 1) {
      const result = winState(state, day(offset));
      state = result.state;
      if (offset === 36) rewardAt37 = result.reward;
    }
    expect(state.currentStreak).toBe(37);
    expect(rewardAt37?.cpMilestones).toEqual([{ days: 37, cp: DAILY_AFTER_30_REPEAT_CP }]);
    expect(rewardAt37?.cpShieldOverflow).toBe(30);
    expect(rewardAt37?.totalCpGained).toBe(20 + 80 + 30);
    const reached = DAILY_STREAK_MILESTONES.filter((milestone) => milestone.days <= 30);
    expect(state.badgeIds).toEqual(expect.arrayContaining(reached.map((milestone) => milestone.badgeId)));
    const notYet = DAILY_STREAK_MILESTONES.filter((milestone) => milestone.days > 30);
    for (const milestone of notYet) {
      expect(state.badgeIds).not.toContain(milestone.badgeId);
    }
    expect(state.badgeIds.filter((id) => id === "daily-streak-30")).toHaveLength(1);
    expect(state.titleIds).toHaveLength(reached.length);
  });

  it("uses the tier base CP without rebalancing any number", () => {
    const expected: Record<DailyTierId, number> = { T0: 10, T1: 15, T2: 20, T3: 30, T4: 40, T5: 60 };
    for (const tierId of DAILY_TIER_ORDER) {
      const result = winState(defaultDailyState(), ANCHOR, tierId);
      expect(result.reward?.cpDaily, tierId).toBe(expected[tierId]);
      expect(DAILY_BOSS_TIERS[tierId].baseCp).toBe(expected[tierId]);
    }
  });

  it("returns the original state and no reward when the local clock rolls back", () => {
    const first = winState(defaultDailyState(), day(2)).state;
    const snapshot = JSON.stringify(first);
    const rolledBack = winState(first, day(1));
    expect(rolledBack.reward).toBeNull();
    expect(rolledBack.state).toBe(first);
    expect(JSON.stringify(first)).toBe(snapshot);
    expect(ensureEvaluated(first, day(1))).toBe(first);
  });

  it("clears the streak when the day advances without a first win and keeps lifetime/badges", () => {
    const first = winState(winState(defaultDailyState(), day(0)).state, day(1)).state;
    const before = first.lifetimeCp;
    const evaluated = ensureEvaluated(first, day(15));
    expect(evaluated.currentStreak).toBe(0);
    expect(evaluated.bestStreak).toBe(2);
    expect(evaluated.lifetimeCp).toBe(before);
    expect(evaluated.badgeIds).toEqual(first.badgeIds);
    // A loss after evaluation starts a new streak attempt at 0.
    const loss = applyAttemptResult(evaluated, {
      dayKey: day(15),
      tierId: "T0",
      won: false,
      turns: 5,
      teamNames: ["pikachu"],
    });
    expect(loss.state.currentStreak).toBe(0);
    expect(loss.state.totalAttempts).toBe(3);
  });
});

describe("daily season ranks and persistence", () => {
  it("computes ranks from the season's CP with the documented thresholds", () => {
    const base = defaultDailyState();
    const cases: Array<[number, string]> = [
      [0, "bronze"],
      [299, "bronze"],
      [300, "silver"],
      [699, "silver"],
      [700, "gold"],
      [1199, "gold"],
      [1200, "platinum"],
      [1799, "platinum"],
      [1800, "diamond"],
      [99999, "diamond"],
    ];
    for (const [cp, id] of cases) {
      expect(seasonRankOf({ ...base, seasonCp: { "0": cp } }, ANCHOR).id, String(cp)).toBe(id);
    }
    expect(seasonRankOf({ ...base, seasonCp: { "1": 2000 } }, ANCHOR).id).toBe("bronze");
    expect(seasonRankOf({ ...base, seasonCp: { "0": 2000, "1": 0 } }, "2026-02-02").id).toBe("bronze");
    expect(DAILY_SEASON_RANKS.map((rank) => rank.minSeasonCp)).toEqual([0, 300, 700, 1200, 1800]);
  });

  it("persists to the documented storage key and sanitizes corrupt or foreign data", () => {
    const storage = classInMemoryStorage();
    const first = winState(defaultDailyState(), ANCHOR).state;
    saveDailyState(first, storage);
    expect(storage.getItem(DAILY_STORAGE_KEY)).not.toBeNull();
    expect(loadDailyState(storage)).toEqual(first);

    storage.setItem(DAILY_STORAGE_KEY, "{not-json");
    expect(loadDailyState(storage)).toEqual(defaultDailyState());
    storage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ version: 99, currentStreak: 50 }));
    expect(loadDailyState(storage)).toEqual(defaultDailyState());

    storage.setItem(
      DAILY_STORAGE_KEY,
      JSON.stringify({
        ...first,
        shields: 99,
        currentStreak: -7,
        badgeIds: ["a", "a", 42],
        titleIds: ["t", "t"],
        seasonCp: { "0": 100, bad: "x" },
        days: {
          ...first.days,
          bogus: { won: true },
        },
      })
    );
    const sanitized = loadDailyState(storage);
    expect(sanitized.shields).toBe(1);
    expect(sanitized.currentStreak).toBe(0);
    expect(sanitized.badgeIds).toEqual(["a"]);
    expect(sanitized.titleIds).toEqual(["t"]);
    expect(sanitized.seasonCp).toEqual({ "0": 100 });
    expect(Object.keys(sanitized.days)).toEqual([ANCHOR]);
  });

  it("never mutates its input state on win or loss", () => {
    const start = defaultDailyState();
    const frozen = JSON.stringify(start);
    const result = winState(start, ANCHOR);
    expect(result.reward).not.toBeNull();
    expect(JSON.stringify(start)).toBe(frozen);
    expect(result.state).not.toBe(start);
    expect(result.state.days).not.toBe(start.days);

    const lossInput = winState(defaultDailyState(), ANCHOR).state;
    const lossFrozen = JSON.stringify(lossInput);
    const loss = applyAttemptResult(lossInput, {
      dayKey: day(1),
      tierId: "T0",
      won: false,
      turns: 4,
      teamNames: ["pikachu"],
    });
    expect(JSON.stringify(lossInput)).toBe(lossFrozen);
    expect(loss.state).not.toBe(lossInput);
  });
});

describe("daily engine integration", () => {
  function simulate(dayKey: string): { winner: string | null; events: number; turnCount: number } {
    const boss = getDailyBoss(dayKey, catalog);
    const cloneEntries = () =>
      boss.entries.map((entry) => ({
        ...entry,
        pokemon: {
          ...entry.pokemon,
          stats: { ...entry.pokemon.stats },
          moves: entry.pokemon.moves.map((move) => ({ ...move })),
        },
      }));
    const engine = createBattleEngine(boss.info.battleSeed, boss.info.tier.ai);
    const snapshot: BattleSnapshot = {
      battle_id: `daily-test-${dayKey}`,
      status: "waiting_for_action",
      mode: "normal",
      turn_count: 0,
      winner: null,
      player_idx: 0,
      opponent_idx: 0,
      player_team: cloneEntries(),
      opponent_team: cloneEntries(),
      events: [],
      last_sequence: -1,
      environment: {},
    };
    engine.load(snapshot);
    for (let step = 0; step < 500; step += 1) {
      const snap = engine.snapshot();
      if (snap.winner) break;
      if (snap.status === "waiting_for_switch") {
        const bench = snap.player_team.findIndex(
          (entry, index) => index !== snap.player_idx && (entry.pokemon.current_hp ?? entry.pokemon.max_hp) > 0
        );
        if (bench < 0) break;
        engine.execute({ kind: "switch", targetIndex: bench });
      } else if (snap.status === "waiting_for_action") {
        engine.execute({ kind: "move", moveIndex: 0 });
      } else {
        break;
      }
    }
    const end = engine.snapshot();
    return { winner: end.winner, events: end.events.length, turnCount: end.turn_count };
  }

  it("runs the deterministic boss without an MCTS picker and the same seed/team replays identically", () => {
    const first = simulate(ANCHOR);
    const second = simulate(ANCHOR);
    expect(first).toEqual(second);
    expect(first.events).toBeGreaterThan(0);
    expect(first.winner).not.toBeNull();
    expect(first.turnCount).toBeGreaterThan(0);
    expect(first.turnCount).toBeLessThanOrEqual(500);
  });
});
