import { describe, expect, it } from "vitest";
import type { BattleEvent, TeamMemberInfo } from "../types";
import { computeBattleSummary } from "./battleStats";

function member(id: string, name: string, maxHp = 150, hp = 150): TeamMemberInfo {
  return {
    id,
    name,
    species: name,
    transformed_into: null,
    level: 50,
    ability: "none",
    current_hp: hp,
    max_hp: maxHp,
    fainted: hp <= 0,
    status: null,
    types: ["normal"],
    stat_stages: {},
    substitute_hp: 0,
    volatile_statuses: {},
    moves: [],
  };
}

function makeEvent(partial: Partial<BattleEvent> & Pick<BattleEvent, "sequence" | "turn" | "type">): BattleEvent {
  return {
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: "",
    hp_player: null,
    hp_opponent: null,
    max_hp_player: null,
    max_hp_opponent: null,
    name_player: null,
    name_opponent: null,
    species_player: null,
    species_opponent: null,
    stat_player: null,
    stat_opponent: null,
    status_player: null,
    status_opponent: null,
    volatile_status_player: null,
    volatile_status_opponent: null,
    substitute_hp_player: null,
    substitute_hp_opponent: null,
    ...partial,
  };
}

describe("computeBattleSummary side MVPs", () => {
  it("computes both playerMvpKey and opponentMvpKey independently", () => {
    const player = [member("p1", "pikachu"), member("p2", "charizard")];
    const opponent = [member("o1", "squirtle", 140, 0), member("o2", "gengar", 140, 80)];
    const events: BattleEvent[] = [
      makeEvent({ sequence: 0, turn: 1, type: "damage", actor: "player", target: "opponent", move: "thunderbolt", amount: 90, name_player: "pikachu", name_opponent: "squirtle" }),
      makeEvent({ sequence: 1, turn: 1, type: "damage", actor: "opponent", target: "player", move: "shadow-ball", amount: 65, name_player: "pikachu", name_opponent: "gengar" }),
      makeEvent({ sequence: 2, turn: 2, type: "damage", actor: "player", target: "opponent", move: "flamethrower", amount: 110, name_player: "charizard", name_opponent: "gengar" }),
      makeEvent({ sequence: 3, turn: 2, type: "damage", actor: "opponent", target: "player", move: "water-gun", amount: 30, name_player: "charizard", name_opponent: "squirtle" }),
    ];
    const res = computeBattleSummary(events, player, opponent);
    expect(res.playerMvpKey).toBe("player:p2");
    expect(res.opponentMvpKey).toBe("opponent:o2");
    expect(res.mvpKey).toBe("player:p2");
  });

  it("returns null MVPs when no damage or KOs occurred", () => {
    const res = computeBattleSummary([], [member("p1", "pikachu")], [member("o1", "squirtle")]);
    expect(res.playerMvpKey).toBeNull();
    expect(res.opponentMvpKey).toBeNull();
    expect(res.mvpKey).toBeNull();
  });
});
