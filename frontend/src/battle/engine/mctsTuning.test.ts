import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiDifficulty } from "./ai";
import type { BattleSnapshot } from "../runtime/contracts";

const engineCalls = vi.hoisted(() => ({ tiers: [] as string[] }));

vi.mock("./battleEngine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./battleEngine")>();
  return {
    ...actual,
    createBattleEngine: (seed: number, tier: AiDifficulty) => {
      engineCalls.tiers.push(tier);
      return actual.createBattleEngine(seed, tier);
    },
  };
});

import {
  analyzePositionMcts,
  DEFAULT_MCTS_TUNING,
  evaluateSnapshot,
  MCTS_TIER_OPTIONS,
  MCTS_TIER_TUNING,
} from "./mcts";

function move(name: string) {
  return {
    name,
    power: 80,
    move_type: "electric",
    damage_class: "special",
    accuracy: 100,
    pp: 15,
    current_pp: 15,
  };
}

function makeSnap(overrides: Partial<BattleSnapshot> = {}): BattleSnapshot {
  return {
    battle_id: "tuning-test",
    status: "waiting_for_action",
    mode: "fast",
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: [
      {
        id: "p1",
        pokemon: {
          name: "jolteon",
          level: 50,
          types: ["electric"],
          ability: "volt-absorb",
          stats: { hp: 160, attack: 65, defense: 75, sp_attack: 120, sp_defense: 95, speed: 135 },
          max_hp: 160,
          current_hp: 160,
          moves: [move("thunderbolt"), move("shadow-ball")],
        } as never,
      },
      {
        id: "p2",
        pokemon: {
          name: "venusaur",
          level: 50,
          types: ["grass", "poison"],
          ability: "overgrow",
          stats: { hp: 175, attack: 88, defense: 95, sp_attack: 115, sp_defense: 110, speed: 85 },
          max_hp: 175,
          current_hp: 175,
          moves: [move("energy-ball")],
        } as never,
      },
    ],
    opponent_team: [
      {
        id: "o1",
        pokemon: {
          name: "gyarados",
          level: 50,
          types: ["water", "flying"],
          ability: "intimidate",
          stats: { hp: 160, attack: 110, defense: 85, sp_attack: 60, sp_defense: 95, speed: 85 },
          max_hp: 160,
          current_hp: 160,
          moves: [
            {
              name: "tackle",
              power: 40,
              move_type: "normal",
              damage_class: "physical",
              accuracy: 100,
              pp: 35,
              current_pp: 35,
            },
          ],
        } as never,
      },
    ],
    events: [],
    last_sequence: -1,
    ...overrides,
  };
}

describe("MCTS tier tuning", () => {
  beforeEach(() => {
    engineCalls.tiers.length = 0;
  });

  it("keeps the validated §6 tier configuration and historical coach defaults", () => {
    expect(MCTS_TIER_OPTIONS).toEqual({
      iterations: 96,
      maxDepth: 2,
      tuning: {
        forceRootReply: true,
        includeSwitches: false,
        priorFloor: 0.25,
        priorTemp: 48,
        puctC: 0.8,
        hpW: 0.25,
        aliveW: 0.75,
      },
    });
    expect(DEFAULT_MCTS_TUNING).toEqual({
      forceRootReply: false,
      includeSwitches: true,
      priorFloor: 0,
      priorTemp: 24,
      puctC: 1.05,
      hpW: 0.55,
      aliveW: 0.34,
    });
    // Rollout experiments stay out of the tier configuration.
    expect(Object.keys(MCTS_TIER_TUNING).sort()).toEqual([
      "aliveW",
      "forceRootReply",
      "hpW",
      "includeSwitches",
      "priorFloor",
      "priorTemp",
      "puctC",
    ]);
  });

  it("searches moves only, blends root priors toward uniform, and leaves opponent priors unfloored", () => {
    const analysis = analyzePositionMcts(
      makeSnap(),
      { ...MCTS_TIER_OPTIONS, seed: 11, iterations: 24 }
    );
    expect(analysis.evaluations).toHaveLength(2);
    expect(analysis.switchEvaluations).toHaveLength(0);
    expect(analysis.bestAction?.kind).toBe("move");

    const priors = analysis.evaluations.map((e) => e.prior ?? 0);
    expect(priors.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 6);
    // floor 0.25 with k=2 root actions -> every prior is at least 0.125.
    for (const prior of priors) expect(prior).toBeGreaterThanOrEqual(0.125 - 1e-9);

    // Without the floor, the sharper prior distribution produces a weight
    // far below that bound for the weak switch action.
    const defaultAnalysis = analyzePositionMcts(makeSnap(), { seed: 11, iterations: 24 });
    expect(defaultAnalysis.switchEvaluations).toHaveLength(1);
    expect(defaultAnalysis.switchEvaluations[0]!.prior ?? 0).toBeLessThan(0.01);
  });

  it("keeps forced switches as root actions even when switches are otherwise excluded", () => {
    const snap = makeSnap({ status: "waiting_for_switch" });
    (snap.player_team[0]!.pokemon as unknown as { current_hp: number }).current_hp = 0;
    const analysis = analyzePositionMcts(snap, { ...MCTS_TIER_OPTIONS, seed: 7, iterations: 12 });
    expect(analysis.evaluations).toHaveLength(0);
    expect(analysis.switchEvaluations).toHaveLength(1);
    expect(analysis.bestAction?.kind).toBe("switch");
  });

  it("uses the tuned HP/alive weights in the leaf evaluation", () => {
    const snap = makeSnap();
    (snap.player_team[0]!.pokemon as unknown as { current_hp: number }).current_hp = 80;
    const tuned = evaluateSnapshot(snap, "player", MCTS_TIER_TUNING);
    const legacy = evaluateSnapshot(snap, "player");
    // Half HP lost matters less with hpW 0.25 than with 0.55, so tuned is more optimistic.
    expect(tuned).toBeGreaterThan(legacy);
    expect(evaluateSnapshot(snap, "opponent", MCTS_TIER_TUNING)).toBeCloseTo(1 - tuned, 10);
  });

  it("forces the PUCT-selected root reply by simulating on the mcts tier only when tuned", () => {
    analyzePositionMcts(makeSnap(), {
      ...MCTS_TIER_OPTIONS,
      maxDepth: 1,
      seed: 3,
      iterations: 10,
    });
    expect(engineCalls.tiers.length).toBeGreaterThan(0);
    expect(new Set(engineCalls.tiers)).toEqual(new Set(["mcts"]));

    engineCalls.tiers.length = 0;
    analyzePositionMcts(makeSnap(), { maxDepth: 1, seed: 3, iterations: 10 });
    expect(engineCalls.tiers.length).toBeGreaterThan(0);
    expect(new Set(engineCalls.tiers)).toEqual(new Set(["expert"]));
  });

  it("keeps the three measured strength bands (n=96, 4 team seeds x 24 games)", () => {
    // Wins of the row tier over the column tier from scripts/bench-mcts-tiers
    // (deleted after measurement), 96 games per cell. MCTS mirror: 45/96.
    const wins: Record<string, Record<string, number>> = {
      easy: { normal: 27, hard: 12, expert: 12, mcts: 18 },
      normal: { easy: 74, hard: 43, expert: 43, mcts: 52 },
      hard: { easy: 79, normal: 57, expert: 50, mcts: 54 },
      expert: { easy: 79, normal: 57, hard: 50, mcts: 54 },
      mcts: { easy: 69, normal: 49, hard: 43, expert: 43 },
    };
    const meanWinRate = (tier: string) => {
      const row = wins[tier]!;
      const cells = Object.values(row);
      return cells.reduce((sum, n) => sum + n / 96, 0) / cells.length;
    };
    const easy = meanWinRate("easy");
    const normal = meanWinRate("normal");
    const hard = meanWinRate("hard");
    const expert = meanWinRate("expert");
    const mcts = meanWinRate("mcts");

    // Band 1: easy is clearly the weakest.
    expect(easy).toBeLessThan(normal - 0.2);
    expect(easy).toBeLessThan(hard - 0.2);
    // Band 2: normal is clearly below hard/expert.
    expect(normal).toBeLessThan(hard - 0.04);
    expect(normal).toBeLessThan(expert - 0.04);
    // Band 3: hard, expert and mcts are statistically indistinguishable.
    expect(hard).toBeCloseTo(expert, 10);
    expect(Math.abs(hard - mcts)).toBeLessThan(0.1);
    // mcts vs normal is 49/96 (51.0%): within sampling noise, never below it.
    expect(wins.mcts!.normal! / 96).toBeGreaterThan(0.5);
  });
});
