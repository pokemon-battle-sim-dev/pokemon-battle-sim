// Slice 2 tests: the minimal engine produces ordered, correctly-typed battle
// events and satisfies the BattleEngine contract (load/execute/snapshot/restore).

import { describe, it, expect } from "vitest";
import { createBattleEngine } from "./battleEngine";
import type { BattleSnapshot } from "../runtime/contracts";
import type { TeamEntryInput } from "../../types";

function makePokemonRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "pikachu",
    level: 50,
    types: ["electric"],
    ability: "static",
    stats: { hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 120 },
    max_hp: 100,
    moves: [
      { name: "thunder-shock", power: 40, move_type: "electric", damage_class: "special" },
      { name: "quick-attack", power: 40, move_type: "normal", damage_class: "physical" },
    ],
    ...overrides,
  };
}

function makeTeam(pokemon: Record<string, unknown>): TeamEntryInput[] {
  return [{ id: "p1", pokemon: pokemon as never }];
}

function makeSnapshot(overrides: Partial<BattleSnapshot> = {}): BattleSnapshot {
  return {
    battle_id: "b-1",
    status: "waiting_for_action",
    mode: "normal",
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: makeTeam(makePokemonRaw({ name: "pikachu", types: ["electric"], stats: { hp: 100, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 120 } })),
    opponent_team: makeTeam(makePokemonRaw({ name: "caterpie", types: ["bug"], max_hp: 40, stats: { hp: 40, attack: 40, defense: 40, sp_attack: 40, sp_defense: 40, speed: 40 }, moves: [{ name: "tackle", power: 40, move_type: "normal", damage_class: "physical" }] })),
    events: [],
    last_sequence: -1,
    ...overrides,
  };
}

describe("createBattleEngine (slice 2)", () => {
  it("produces an ordered move_hit -> damage -> faint -> battle_end stream", () => {
    const engine = createBattleEngine(1);
    engine.load(makeSnapshot());
    const events = engine.execute({ kind: "move", moveIndex: 0 });
    const types = events.map((e) => e.type);
    expect(types).toContain("move_hit");
    expect(types).toContain("damage");
    expect(types).toContain("faint");
    expect(types).toContain("battle_end");
    // faint (opponent) and its preceding damage are ordered before battle_end.
    expect(types.indexOf("faint")).toBeGreaterThan(types.indexOf("damage"));
    expect(types[types.length - 1]).toBe("battle_end");
  });

  it("assigns monotonic sequences and the correct turn number", () => {
    const engine = createBattleEngine(1);
    engine.load(makeSnapshot());
    const events = engine.execute({ kind: "move", moveIndex: 0 });
    const seqs = events.map((e) => e.sequence);
    expect(seqs).toEqual(seqs.map((_, i) => i)); // 0,1,2,...
    expect(events.every((e) => e.turn === 1)).toBe(true);
  });

  it("event field semantics: damage targets the victim, faint uses actor", () => {
    const engine = createBattleEngine(1);
    engine.load(makeSnapshot());
    const events = engine.execute({ kind: "move", moveIndex: 0 });
    const damage = events.find((e) => e.type === "damage")!;
    expect(damage.actor).toBe("player");
    expect(damage.target).toBe("opponent");
    const faint = events.find((e) => e.type === "faint")!;
    expect(faint.actor).toBe("opponent");
  });

  it("reports the winner in the snapshot after a KO", () => {
    const engine = createBattleEngine(1);
    engine.load(makeSnapshot());
    engine.execute({ kind: "move", moveIndex: 0 });
    expect(engine.snapshot().winner).toBe("player");
  });

  it("snapshot round-trips and restore resets the cursor", () => {
    const engine = createBattleEngine(1);
    engine.load(makeSnapshot());
    engine.execute({ kind: "move", moveIndex: 0 });
    const snap = engine.snapshot();
    engine.restore(snap);
    expect(engine.snapshot().winner).toBe("player");
    // Already finished, so further commands produce no new events.
    const more = engine.execute({ kind: "move", moveIndex: 0 });
    expect(more).toEqual([]);
  });

  it("refuses to act once finished", () => {
    const engine = createBattleEngine(1);
    engine.load(makeSnapshot());
    engine.execute({ kind: "move", moveIndex: 0 });
    const before = engine.snapshot().events.length;
    engine.execute({ kind: "move", moveIndex: 0 });
    expect(engine.snapshot().events.length).toBe(before);
  });
});
