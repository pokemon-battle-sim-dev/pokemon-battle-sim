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

describe("computeBattleSummary side MVPs", () => {
  it("computes both playerMvpKey and opponentMvpKey independently", () => {
    const player = [member("p1", "pikachu"), member("p2", "charizard")];
    const opponent = [member("o1", "squirtle", 140, 0), member("o2", "gengar", 140, 80)];
    const events: BattleEvent[] = [
      { sequence: 0, turn: 1, type: "damage", actor: "player", target: "opponent", move: "thunderbolt", amount: 90, name_player: "pikachu", name_opponent: "squirtle" },
      { sequence: 1, turn: 1, type: "damage", actor: "opponent", target: "player", move: "shadow-ball", amount: 65, name_player: "pikachu", name_opponent: "gengar" },
      { sequence: 2, turn: 2, type: "damage", actor: "player", target: "opponent", move: "flamethrower", amount: 110, name_player: "charizard", name_opponent: "gengar" },
      { sequence: 3, turn: 2, type: "damage", actor: "opponent", target: "player", move: "water-gun", amount: 30, name_player: "charizard", name_opponent: "squirtle" },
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
