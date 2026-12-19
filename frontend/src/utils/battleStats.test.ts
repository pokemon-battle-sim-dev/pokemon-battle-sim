import { describe, expect, it } from "vitest";
import { computeBattleSummary } from "./battleStats";
import type { BattleEvent, TeamMemberInfo } from "../types";

function member(id: string, name: string, maxHp: number, currentHp: number): TeamMemberInfo {
  return {
    id,
    name,
    species: name,
    transformed_into: null,
    level: 50,
    ability: "none",
    current_hp: currentHp,
    max_hp: maxHp,
    fainted: currentHp <= 0,
    status: null,
    types: ["normal"],
    stat_stages: {},
    substitute_hp: 0,
    volatile_statuses: {},
    moves: [],
  };
}

function ev(overrides: Partial<BattleEvent>): BattleEvent {
  return {
    type: "damage",
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: "",
    hp_player: 100,
    hp_opponent: 100,
    max_hp_player: 100,
    max_hp_opponent: 100,
    name_player: "pikachu",
    name_opponent: "charizard",
    species_player: "pikachu",
    species_opponent: "charizard",
    stat_player: {},
    stat_opponent: {},
    status_player: null,
    status_opponent: null,
    volatile_status_player: {},
    volatile_status_opponent: {},
    substitute_hp_player: 0,
    substitute_hp_opponent: 0,
    sequence: 0,
    turn: 1,
    ...overrides,
  };
}

describe("computeBattleSummary", () => {
  it("computes damage dealt, damage taken, max hit, KOs, and MVP per Pokémon", () => {
    const events: BattleEvent[] = [
      ev({ actor: "player", target: "opponent", move: "thunderbolt", amount: 90, turn: 1 }),
      ev({ actor: "opponent", target: "player", move: "flamethrower", amount: 65, turn: 1 }),
      ev({ type: "status_damage", target: "player", status: "burn", amount: 10, turn: 1 }),
      ev({ actor: "player", target: "opponent", move: "thunderbolt", amount: 110, turn: 2 }),
      ev({ type: "faint", actor: "opponent", turn: 2 }),
    ];
    const summary = computeBattleSummary(
      events,
      [member("p1", "pikachu", 160, 85)],
      [member("o1", "charizard", 200, 0)]
    );
    expect(summary.totalTurns).toBe(2);
    expect(summary.player[0].damageDealt).toBe(200);
    expect(summary.player[0].damageTaken).toBe(75);
    expect(summary.player[0].maxHit).toBe(110);
    expect(summary.player[0].maxHitMove).toBe("thunderbolt");
    expect(summary.player[0].kos).toBe(1);
    expect(summary.opponent[0].damageDealt).toBe(65);
    expect(summary.opponent[0].damageTaken).toBe(200);
    expect(summary.mvpKey).toBe(summary.player[0].key);
  });
});
