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

describe("createBattleEngine (upgraded mechanics)", () => {
  it("supports manual switching and resets transient stat stages on switch-out", () => {
    const engine = createBattleEngine(42);
    engine.load(
      makeSnapshot({
        player_team: [
          {
            id: "p1",
            pokemon: makePokemonRaw({
              name: "pikachu",
              stat_stages: { attack: 3 },
              moves: [{ name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special" }],
            }) as never,
          },
          {
            id: "p2",
            pokemon: makePokemonRaw({
              name: "bulbasaur",
              types: ["grass", "poison"],
              ability: "overgrow",
              moves: [{ name: "vine-whip", power: 45, move_type: "grass", damage_class: "physical" }],
            }) as never,
          },
        ],
        opponent_team: makeTeam(
          makePokemonRaw({
            name: "squirtle",
            types: ["water"],
            max_hp: 200,
            stats: { hp: 200, attack: 50, defense: 100, sp_attack: 50, sp_defense: 100, speed: 50 },
            moves: [{ name: "tackle", power: 20, move_type: "normal", damage_class: "physical" }],
          })
        ),
      })
    );
    const events = engine.execute({ kind: "switch", targetIndex: 1 });
    expect(events.some((e) => e.type === "switch_out")).toBe(true);
    expect(events.some((e) => e.type === "switch_in")).toBe(true);
    expect(engine.snapshot().player_idx).toBe(1);
    const benched = engine.snapshot().player_team[0].pokemon as unknown as Record<string, unknown>;
    expect(benched.stat_stages).toEqual({});
  });

  it("enters waiting_for_switch after a KO when a reserve remains", () => {
    const engine = createBattleEngine(7);
    engine.load(
      makeSnapshot({
        player_team: [
          { id: "p1", pokemon: makePokemonRaw({ name: "caterpie", max_hp: 10, stats: { hp: 10, attack: 10, defense: 10, sp_attack: 10, sp_defense: 10, speed: 10 }, moves: [{ name: "tackle", power: 10, move_type: "normal", damage_class: "physical" }] }) as never },
          { id: "p2", pokemon: makePokemonRaw({ name: "snorlax", max_hp: 200, stats: { hp: 200, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 50 } }) as never },
        ],
        opponent_team: makeTeam(
          makePokemonRaw({ name: "machamp", max_hp: 200, stats: { hp: 200, attack: 150, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 }, moves: [{ name: "brick-break", power: 75, move_type: "fighting", damage_class: "physical" }] })
        ),
      })
    );
    engine.execute({ kind: "move", moveIndex: 0 });
    expect(engine.snapshot().status).toBe("waiting_for_switch");
    expect(engine.snapshot().winner).toBeNull();
    engine.execute({ kind: "switch", targetIndex: 1 });
    expect(engine.snapshot().status).toBe("waiting_for_action");
    expect(engine.snapshot().player_idx).toBe(1);
  });

  it("handles transform species/name split and restores on switch-out", () => {
    const engine = createBattleEngine(3);
    engine.load(
      makeSnapshot({
        player_team: [
          {
            id: "p1",
            pokemon: makePokemonRaw({
              name: "ditto",
              stats: { hp: 120, attack: 48, defense: 48, sp_attack: 48, sp_defense: 48, speed: 200 },
              max_hp: 120,
              moves: [{ name: "transform", power: 0, move_type: "normal", damage_class: "status" }],
            }) as never,
          },
          { id: "p2", pokemon: makePokemonRaw({ name: "eevee" }) as never },
        ],
        opponent_team: makeTeam(
          makePokemonRaw({
            name: "charizard",
            types: ["fire", "flying"],
            max_hp: 200,
            stats: { hp: 200, attack: 100, defense: 100, sp_attack: 120, sp_defense: 100, speed: 80 },
            moves: [{ name: "ember", power: 40, move_type: "fire", damage_class: "special" }],
          })
        ),
      })
    );
    const events = engine.execute({ kind: "move", moveIndex: 0 });
    const tEvent = events.find((e) => e.move === "transform")!;
    expect(tEvent.name_player).toBe("ditto");
    expect(tEvent.species_player).toBe("charizard");
    engine.execute({ kind: "switch", targetIndex: 1 });
    const dittoAfter = engine.snapshot().player_team[0].pokemon as unknown as Record<string, unknown>;
    expect(dittoAfter.transformed_into).toBeNull();
  });

  it("applies burn status and end-of-turn residual damage", () => {
    const engine = createBattleEngine(11);
    engine.load(
      makeSnapshot({
        player_team: makeTeam(
          makePokemonRaw({
            name: "charizard",
            types: ["fire"],
            max_hp: 200,
            stats: { hp: 200, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 120 },
            moves: [{ name: "will-o-wisp", power: 0, move_type: "fire", damage_class: "status", accuracy: 100 }],
          })
        ),
        opponent_team: makeTeam(
          makePokemonRaw({
            name: "snorlax",
            types: ["normal"],
            max_hp: 160,
            stats: { hp: 160, attack: 40, defense: 100, sp_attack: 40, sp_defense: 100, speed: 30 },
            moves: [{ name: "splash", power: 0, move_type: "normal", damage_class: "status" }],
          })
        ),
      })
    );
    const events = engine.execute({ kind: "move", moveIndex: 0 });
    expect(events.some((e) => e.type === "status_apply" && e.status === "burn")).toBe(true);
    const burnDmg = events.find((e) => e.type === "status_damage" && e.status === "burn")!;
    expect(burnDmg.amount).toBe(10); // 160 / 16
  });

  it("handles Protect variants (silk-trap) and falls back to Struggle at 0 PP", () => {
    const engine = createBattleEngine(5);
    engine.load(
      makeSnapshot({
        player_team: makeTeam(
          makePokemonRaw({
            name: "spidops",
            max_hp: 200,
            stats: { hp: 200, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 150 },
            moves: [{ name: "silk-trap", power: 0, move_type: "bug", damage_class: "status", pp: 0, current_pp: 0 }],
          })
        ),
        opponent_team: makeTeam(
          makePokemonRaw({
            name: "snorlax",
            max_hp: 200,
            stats: { hp: 200, attack: 80, defense: 100, sp_attack: 80, sp_defense: 100, speed: 30 },
            moves: [{ name: "tackle", power: 40, move_type: "normal", damage_class: "physical" }],
          })
        ),
      })
    );
    const events = engine.execute({ kind: "move", moveIndex: 0 });
    expect(events.some((e) => e.move === "struggle")).toBe(true);
  });

  it("applies entry hazards (stealth-rock) on switch-in (4x weak = 50% HP)", () => {
    const engine = createBattleEngine(9);
    engine.load(
      makeSnapshot({
        player_team: [
          {
            id: "p1",
            pokemon: makePokemonRaw({
              name: "skarmory",
              types: ["steel", "flying"],
              max_hp: 200,
              stats: { hp: 200, attack: 120, defense: 100, sp_attack: 50, sp_defense: 80, speed: 150 },
              moves: [
                { name: "stealth-rock", power: 0, move_type: "rock", damage_class: "status" },
                { name: "peck", power: 35, move_type: "flying", damage_class: "physical" },
              ],
            }) as never,
          },
        ],
        opponent_team: [
          {
            id: "o1",
            pokemon: makePokemonRaw({
              name: "caterpie",
              types: ["bug"],
              max_hp: 10,
              stats: { hp: 10, attack: 10, defense: 10, sp_attack: 10, sp_defense: 10, speed: 10 },
              moves: [{ name: "tackle", power: 10, move_type: "normal", damage_class: "physical" }],
            }) as never,
          },
          {
            id: "o2",
            pokemon: makePokemonRaw({
              name: "charizard",
              types: ["fire", "flying"],
              max_hp: 160,
              stats: { hp: 160, attack: 80, defense: 80, sp_attack: 100, sp_defense: 80, speed: 100 },
              moves: [{ name: "ember", power: 40, move_type: "fire", damage_class: "special" }],
            }) as never,
          },
        ],
      })
    );
    // Turn 1: lay Stealth Rock.
    engine.execute({ kind: "move", moveIndex: 0 });
    // Turn 2: KO Caterpie -> Charizard switches in and takes 50% (80 dmg) from Stealth Rock.
    const prevLen = engine.snapshot().events.length;
    const events = engine.execute({ kind: "move", moveIndex: 1 }).slice(prevLen);
    expect(events.some((e) => e.type === "switch_in" && e.name_opponent === "charizard")).toBe(true);
    const srDamage = events.find((e) => e.type === "damage" && e.text.includes("Stealth Rock"));
    expect(srDamage?.amount).toBe(80);
  });

  it("handles Grassy Glide priority boost on Grassy Terrain", () => {
    const engine = createBattleEngine(13);
    engine.load(
      makeSnapshot({
        player_team: makeTeam(
          makePokemonRaw({
            name: "rillaboom",
            types: ["grass"],
            max_hp: 200,
            stats: { hp: 200, attack: 130, defense: 100, sp_attack: 60, sp_defense: 80, speed: 40 },
            moves: [
              { name: "grassy-terrain", power: 0, move_type: "grass", damage_class: "status" },
              { name: "grassy-glide", power: 55, move_type: "grass", damage_class: "physical", priority: 0 },
            ],
          })
        ),
        opponent_team: makeTeam(
          makePokemonRaw({
            name: "jolteon",
            types: ["electric"],
            max_hp: 200,
            stats: { hp: 200, attack: 60, defense: 80, sp_attack: 90, sp_defense: 80, speed: 150 },
            moves: [{ name: "quick-attack", power: 30, move_type: "normal", damage_class: "physical", priority: 0 }],
          })
        ),
      })
    );
    engine.execute({ kind: "move", moveIndex: 0 });
    const prevLen = engine.snapshot().events.length;
    const events = engine.execute({ kind: "move", moveIndex: 1 }).slice(prevLen);
    const firstMove = events.find((e) => e.type === "move_hit")!;
    expect(firstMove.actor).toBe("player");
    expect(firstMove.move).toBe("grassy-glide");
  });
});
