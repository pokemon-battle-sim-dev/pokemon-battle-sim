import { describe, expect, it } from "vitest";
import { analyzePositionMcts, evaluateSnapshot } from "./mcts";
import type { BattleSnapshot } from "../runtime/contracts";

function makeSnap(playerMoves: Array<Record<string, unknown>>, opponentOverrides: Record<string, unknown> = {}): BattleSnapshot {
  return {
    battle_id: "mcts-test",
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
          moves: playerMoves,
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
          moves: [{ name: "tackle", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 35, current_pp: 35 }],
          ...opponentOverrides,
        } as never,
      },
    ],
    events: [],
    last_sequence: -1,
  };
}

describe("MCTS coach & AI", () => {
  it("scores terminal states exactly and keeps horizon states inside [0, 1]", () => {
    const snap = makeSnap([{ name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 }]);
    expect(evaluateSnapshot({ ...snap, winner: "player" }, "player")).toBe(1);
    expect(evaluateSnapshot({ ...snap, winner: "opponent" }, "player")).toBe(0);
    const mid = evaluateSnapshot(snap, "player");
    expect(mid).toBeGreaterThanOrEqual(0);
    expect(mid).toBeLessThanOrEqual(1);
  });

  it("strongly favors 4x super-effective Thunderbolt over Splash and computes accurate deltas", () => {
    const snap = makeSnap([
      { name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 },
      { name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
    ]);
    const analysis = analyzePositionMcts(snap, { iterations: 40, maxDepth: 2, seed: 42 });
    expect(analysis.bestMoveIndex).toBe(1);
    expect(analysis.evaluations).toHaveLength(2);
    const splashEv = analysis.evaluations.find((e) => e.moveName === "splash")!;
    const tboltEv = analysis.evaluations.find((e) => e.moveName === "thunderbolt")!;
    expect(tboltEv.winRate).toBeGreaterThan(splashEv.winRate);
    expect(tboltEv.delta).toBeCloseTo(tboltEv.winRate - analysis.currentWinRate, 6);
    expect(splashEv.delta).toBeCloseTo(splashEv.winRate - analysis.currentWinRate, 6);
  });
});
