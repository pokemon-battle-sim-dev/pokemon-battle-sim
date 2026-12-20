import { describe, expect, it } from "vitest";
import { createBattleEngine } from "./battleEngine";
import { analyzePositionMcts, evaluateSnapshot } from "./mcts";
import type { AiDifficulty } from "./ai";
import type { BattleSnapshot } from "../runtime/contracts";

function makeSnap(
  playerMoves: Array<Record<string, unknown>>,
  opponentOverrides: Record<string, unknown> = {},
  playerOverrides: Record<string, unknown> = {}
): BattleSnapshot {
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
          ...playerOverrides,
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

function playHeadToHeadMatch(
  seed: number,
  playerTier: "mcts",
  oppTier: AiDifficulty
): "player" | "opponent" | "draw" {
  const engine = createBattleEngine(seed, oppTier);
  const start: BattleSnapshot = {
    battle_id: `bench-${seed}-${oppTier}`,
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
          stats: { hp: 160, attack: 65, defense: 80, sp_attack: 125, sp_defense: 100, speed: 135 },
          max_hp: 160,
          current_hp: 160,
          moves: [
            { name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
            { name: "shadow-ball", power: 80, move_type: "ghost", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
            { name: "quick-attack", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 30, current_pp: 30, priority: 1 },
            { name: "thunder-wave", power: 0, move_type: "electric", damage_class: "status", accuracy: 90, pp: 20, current_pp: 20, ailment: "paralysis" },
          ],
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
          moves: [
            { name: "energy-ball", power: 90, move_type: "grass", damage_class: "special", accuracy: 100, pp: 10, current_pp: 10 },
            { name: "sludge-bomb", power: 90, move_type: "poison", damage_class: "special", accuracy: 100, pp: 10, current_pp: 10 },
            { name: "synthesis", power: 0, move_type: "grass", damage_class: "status", accuracy: 100, pp: 5, current_pp: 5 },
          ],
        } as never,
      },
    ],
    opponent_team: [
      {
        id: "o1",
        pokemon: {
          name: "charizard",
          level: 50,
          types: ["fire", "flying"],
          ability: "blaze",
          stats: { hp: 165, attack: 95, defense: 90, sp_attack: 122, sp_defense: 98, speed: 110 },
          max_hp: 165,
          current_hp: 165,
          moves: [
            { name: "flamethrower", power: 90, move_type: "fire", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
            { name: "air-slash", power: 75, move_type: "flying", damage_class: "special", accuracy: 95, pp: 15, current_pp: 15 },
            { name: "dragon-pulse", power: 85, move_type: "dragon", damage_class: "special", accuracy: 100, pp: 10, current_pp: 10 },
            { name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 },
          ],
        } as never,
      },
      {
        id: "o2",
        pokemon: {
          name: "blastoise",
          level: 50,
          types: ["water"],
          ability: "torrent",
          stats: { hp: 175, attack: 90, defense: 112, sp_attack: 105, sp_defense: 112, speed: 82 },
          max_hp: 175,
          current_hp: 175,
          moves: [
            { name: "surf", power: 90, move_type: "water", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
            { name: "ice-beam", power: 90, move_type: "ice", damage_class: "special", accuracy: 100, pp: 10, current_pp: 10 },
            { name: "aqua-jet", power: 40, move_type: "water", damage_class: "physical", accuracy: 100, pp: 20, current_pp: 20, priority: 1 },
          ],
        } as never,
      },
    ],
    events: [],
    last_sequence: -1,
  };
  engine.load(start);

  for (let turn = 0; turn < 30; turn += 1) {
    const snap = engine.snapshot();
    if (snap.winner || snap.status === "finished") return (snap.winner as "player" | "opponent") ?? "draw";
    if (snap.status === "waiting_for_switch") {
      const idx = snap.player_team.findIndex((e, i) => {
        const hp = (e.pokemon as unknown as Record<string, unknown>).current_hp as number | undefined;
        return i !== snap.player_idx && (hp ?? e.pokemon.max_hp) > 0;
      });
      if (idx < 0) return "opponent";
      engine.execute({ kind: "switch", targetIndex: idx });
      continue;
    }
    if (playerTier === "mcts") {
      const analysis = analyzePositionMcts(snap, {
        perspective: "player",
        iterations: 48,
        maxDepth: 2,
        seed: seed * 131 + turn * 17,
      });
      engine.execute({ kind: "move", moveIndex: analysis.bestMoveIndex });
    }
  }
  return "draw";
}

describe("MCTS coach & AI (PUCT + decoupled payoff matrix)", () => {
  it("scores terminal states exactly and keeps horizon states inside [0, 1]", () => {
    const snap = makeSnap([{ name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 }]);
    expect(evaluateSnapshot({ ...snap, winner: "player" }, "player")).toBe(1);
    expect(evaluateSnapshot({ ...snap, winner: "opponent" }, "player")).toBe(0);
    const mid = evaluateSnapshot(snap, "player");
    expect(mid).toBeGreaterThanOrEqual(0);
    expect(mid).toBeLessThanOrEqual(1);
  });

  it("reflects stat boosts, Substitute, and burn severity in position evaluation", () => {
    const base = makeSnap([{ name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 }]);
    const boosted = makeSnap(
      [{ name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 }],
      {},
      { stat_stages: { sp_attack: 2 }, substitute_hp: 40 }
    );
    const burnedPhys = makeSnap(
      [{ name: "tackle", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 35, current_pp: 35 }],
      {},
      { status: "burn", stats: { hp: 160, attack: 130, defense: 75, sp_attack: 60, sp_defense: 95, speed: 100 } }
    );
    expect(evaluateSnapshot(boosted, "player")).toBeGreaterThan(evaluateSnapshot(base, "player"));
    expect(evaluateSnapshot(burnedPhys, "player")).toBeLessThan(evaluateSnapshot(base, "player"));
  });

  it("strongly favors 4x super-effective Thunderbolt over Splash and computes accurate deltas", () => {
    const snap = makeSnap([
      { name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 },
      { name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
    ]);
    const analysis = analyzePositionMcts(snap, { iterations: 48, maxDepth: 2, seed: 42 });
    expect(analysis.bestMoveIndex).toBe(1);
    expect(analysis.evaluations).toHaveLength(2);
    const splashEv = analysis.evaluations.find((e) => e.moveName === "splash")!;
    const tboltEv = analysis.evaluations.find((e) => e.moveName === "thunderbolt")!;
    expect(tboltEv.winRate).toBeGreaterThan(splashEv.winRate);
    expect(tboltEv.prior!).toBeGreaterThan(splashEv.prior!);
    expect(tboltEv.visits).toBeGreaterThan(splashEv.visits);
    expect(tboltEv.delta).toBeCloseTo(tboltEv.winRate - analysis.currentWinRate, 6);
    expect(splashEv.delta).toBeCloseTo(splashEv.winRate - analysis.currentWinRate, 6);
  });

  it("rejects 0x immune moves and picks priority lethal finisher when foe is faster", () => {
    // Ground-type target is immune to Electric Thunderbolt, vulnerable to Ice Beam.
    const immuneSnap = makeSnap(
      [
        { name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
        { name: "ice-beam", power: 90, move_type: "ice", damage_class: "special", accuracy: 100, pp: 10, current_pp: 10 },
      ],
      { name: "dugtrio", types: ["ground"], ability: "sand-veil" }
    );
    const immuneRes = analyzePositionMcts(immuneSnap, { iterations: 40, maxDepth: 2, seed: 7 });
    expect(immuneRes.bestMoveIndex).toBe(1);

    // Faster foe at low HP with lethal threat: priority Quick Attack seals the KO.
    const finisherSnap = makeSnap(
      [
        { name: "shadow-ball", power: 80, move_type: "ghost", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15, priority: 0 },
        { name: "quick-attack", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 30, current_pp: 30, priority: 1 },
      ],
      {
        name: "alakazam",
        types: ["psychic"],
        ability: "inner-focus",
        current_hp: 18,
        max_hp: 160,
        stats: { hp: 160, attack: 60, defense: 60, sp_attack: 160, sp_defense: 100, speed: 180 },
        moves: [{ name: "psychic", power: 90, move_type: "psychic", damage_class: "special", accuracy: 100, pp: 10, current_pp: 10 }],
      },
      { current_hp: 40, stats: { hp: 160, attack: 110, defense: 70, sp_attack: 100, sp_defense: 70, speed: 90 } }
    );
    const finisherRes = analyzePositionMcts(finisherSnap, { iterations: 48, maxDepth: 2, seed: 11 });
    expect(finisherRes.bestMoveIndex).toBe(1);
  });

  it("is deterministic for the same seed", () => {
    const snap = makeSnap([
      { name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
      { name: "quick-attack", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 30, current_pp: 30, priority: 1 },
    ]);
    const a = analyzePositionMcts(snap, { iterations: 48, maxDepth: 2, seed: 99 });
    const b = analyzePositionMcts(snap, { iterations: 48, maxDepth: 2, seed: 99 });
    expect(a).toEqual(b);
  });

  it("benchmark: decisively defeats easy AI in a deterministic multi-match gauntlet", () => {
    const seeds = [1, 2, 3, 4, 5, 6];
    let wins = 0;
    for (const s of seeds) {
      if (playHeadToHeadMatch(s, "mcts", "easy") === "player") wins += 1;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });

  it("shows sharper win-rate spread and evaluates reserve switches including forced switches", () => {
    // 1. Sharp sensitivity: Thunderbolt vs Splash on Gyarados should have a clear spread (>= 15%).
    const spreadSnap = makeSnap([
      { name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 },
      { name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 },
    ]);
    const spreadRes = analyzePositionMcts(spreadSnap, { iterations: 64, maxDepth: 4, seed: 21 });
    const tb = spreadRes.evaluations.find((e) => e.moveName === "thunderbolt")!;
    const sp = spreadRes.evaluations.find((e) => e.moveName === "splash")!;
    expect(tb.winRate - sp.winRate).toBeGreaterThanOrEqual(0.15);

    // 2. Bad matchup with clean-switch counter on bench: Charizard vs Blastoise.
    // Raichu survives Surf comfortably and 2HKOs Blastoise; Onix is 4x weak to Surf.
    const swSnap: BattleSnapshot = {
      battle_id: "switch-eval",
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
            name: "charizard",
            level: 50,
            types: ["fire", "flying"],
            ability: "blaze",
            stats: { hp: 160, attack: 80, defense: 80, sp_attack: 95, sp_defense: 85, speed: 95 },
            max_hp: 160,
            current_hp: 160,
            moves: [{ name: "ember", power: 40, move_type: "fire", damage_class: "special", accuracy: 100, pp: 25, current_pp: 25 }],
          } as never,
        },
        {
          id: "p2",
          pokemon: {
            name: "raichu",
            level: 50,
            types: ["electric"],
            ability: "static",
            stats: { hp: 190, attack: 85, defense: 90, sp_attack: 140, sp_defense: 120, speed: 130 },
            max_hp: 190,
            current_hp: 190,
            moves: [{ name: "thunderbolt", power: 95, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 }],
          } as never,
        },
        {
          id: "p3",
          pokemon: {
            name: "onix",
            level: 50,
            types: ["rock", "ground"],
            ability: "sturdy",
            stats: { hp: 130, attack: 55, defense: 140, sp_attack: 30, sp_defense: 50, speed: 70 },
            max_hp: 130,
            current_hp: 130,
            moves: [{ name: "tackle", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 35, current_pp: 35 }],
          } as never,
        },
      ],
      opponent_team: [
        {
          id: "o1",
          pokemon: {
            name: "blastoise",
            level: 50,
            types: ["water"],
            ability: "torrent",
            stats: { hp: 170, attack: 80, defense: 100, sp_attack: 115, sp_defense: 100, speed: 85 },
            max_hp: 170,
            current_hp: 170,
            moves: [{ name: "surf", power: 90, move_type: "water", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 }],
          } as never,
        },
      ],
      events: [],
      last_sequence: -1,
    };
    const swRes = analyzePositionMcts(swSnap, { iterations: 64, maxDepth: 4, seed: 33 });
    expect(swRes.switchEvaluations).toHaveLength(2);
    expect(swRes.bestSwitchIndex).toBe(1); // Raichu strongly beats Onix vs Blastoise
    expect(swRes.bestAction?.kind).toBe("switch");

    // 3. Forced switch screen evaluates ONLY reserve teammates.
    const forced = analyzePositionMcts({ ...swSnap, status: "waiting_for_switch" }, { iterations: 48, maxDepth: 3, seed: 33 });
    expect(forced.evaluations).toHaveLength(0);
    expect(forced.switchEvaluations).toHaveLength(2);
    expect(forced.bestSwitchIndex).toBe(1);
  });
});
