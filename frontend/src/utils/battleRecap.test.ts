import { describe, expect, it } from "vitest";
import type { BattleEvent } from "../types";
import { deriveBattleRecap } from "./battleRecap";

function ev(
  partial: Partial<BattleEvent> & Pick<BattleEvent, "sequence" | "turn" | "type">,
): BattleEvent {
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

function hit(
  sequence: number,
  turn: number,
  actor: "player" | "opponent",
  move: string,
  amount: number,
  names: { player: string; opponent: string },
): BattleEvent {
  return ev({
    sequence,
    turn,
    type: "damage",
    actor,
    target: actor === "player" ? "opponent" : "player",
    move,
    amount,
    name_player: names.player,
    name_opponent: names.opponent,
  });
}

const NAMES = { player: "koraidon", opponent: "garganacl" };

describe("deriveBattleRecap", () => {
  it("returns an all-null recap for an empty log", () => {
    expect(deriveBattleRecap([])).toEqual({
      biggestHit: null,
      firstKnockout: null,
      decisiveTurn: null,
    });
  });

  it("finds the biggest hit and the decisive turn in a single-turn log", () => {
    const events = [
      hit(1, 1, "opponent", "earth-power", 25, NAMES),
      hit(2, 1, "player", "giga-impact", 150, NAMES),
      hit(3, 1, "player", "close-combat", 100, NAMES),
    ];

    expect(deriveBattleRecap(events)).toEqual({
      biggestHit: { side: "player", name: "koraidon", move: "giga-impact", damage: 150, turn: 1 },
      firstKnockout: null,
      decisiveTurn: { turn: 1, playerDamage: 250, opponentDamage: 25, swing: 225 },
    });
  });

  it("uses the first knockout even when a bigger knockout happens later", () => {
    const events = [
      hit(1, 1, "player", "close-combat", 120, { player: "koraidon", opponent: "garganacl" }),
      ev({
        sequence: 2,
        turn: 1,
        type: "faint",
        actor: "opponent",
        target: null,
        name_player: "koraidon",
        name_opponent: "garganacl",
      }),
      hit(3, 2, "opponent", "earth-power", 145, { player: "miraidon", opponent: "darmanitan" }),
      ev({
        sequence: 4,
        turn: 2,
        type: "faint",
        actor: "player",
        target: null,
        name_player: "miraidon",
        name_opponent: "darmanitan",
      }),
      hit(5, 3, "player", "flamethrower", 180, { player: "flutter-mane", opponent: "darmanitan" }),
      ev({
        sequence: 6,
        turn: 3,
        type: "faint",
        actor: "opponent",
        target: null,
        name_player: "flutter-mane",
        name_opponent: "darmanitan",
      }),
    ];

    const recap = deriveBattleRecap(events);
    expect(recap.firstKnockout).toEqual({
      victimSide: "opponent",
      victimName: "garganacl",
      bySide: "player",
      byName: "koraidon",
      move: "close-combat",
      turn: 1,
    });
    expect(recap.biggestHit).toMatchObject({ side: "player", damage: 180, move: "flamethrower" });
  });

  it("breaks decisive-turn ties by the earliest turn", () => {
    const events = [
      hit(1, 2, "player", "close-combat", 60, NAMES),
      hit(2, 2, "opponent", "earth-power", 20, NAMES),
      hit(3, 3, "opponent", "rock-slide", 50, NAMES),
      hit(4, 3, "player", "dragon-claw", 10, NAMES),
    ];

    const recap = deriveBattleRecap(events);
    expect(recap.decisiveTurn).toEqual({
      turn: 2,
      playerDamage: 60,
      opponentDamage: 20,
      swing: 40,
    });
  });

  it("breaks biggest-hit ties by the earliest hit in sequence", () => {
    const events = [
      hit(4, 2, "opponent", "rock-slide", 100, { player: "koraidon", opponent: "garganacl" }),
      hit(1, 1, "player", "close-combat", 100, { player: "koraidon", opponent: "garganacl" }),
    ];

    expect(deriveBattleRecap(events).biggestHit).toEqual({
      side: "player",
      name: "koraidon",
      move: "close-combat",
      damage: 100,
      turn: 1,
    });
  });

  it("does not credit a knockout that came from residual damage", () => {
    const events = [
      hit(1, 1, "player", "will-o-wisp", 0, NAMES),
      ev({ sequence: 2, turn: 1, type: "status_damage", actor: "opponent", target: "opponent", amount: 12, status: "burn", name_player: "koraidon", name_opponent: "garganacl" }),
      hit(3, 2, "player", "dragon-claw", 40, NAMES),
      ev({ sequence: 4, turn: 2, type: "status_damage", actor: "opponent", target: "opponent", amount: 12, status: "burn", name_player: "koraidon", name_opponent: "garganacl" }),
      ev({ sequence: 5, turn: 2, type: "faint", actor: "opponent", name_player: "koraidon", name_opponent: "garganacl" }),
    ];

    const recap = deriveBattleRecap(events);
    expect(recap.firstKnockout).toEqual({
      victimSide: "opponent",
      victimName: "garganacl",
      bySide: null,
      byName: null,
      move: null,
      turn: 2,
    });
    expect(recap.biggestHit?.damage).toBe(40);
  });

  it("excludes recoil, self-damage, and absorb hits from hits and swing", () => {
    const events = [
      hit(1, 1, "player", "close-combat", 80, NAMES),
      ev({ sequence: 2, turn: 1, type: "damage", actor: null, target: "player", move: "close-combat", amount: 999 }),
      ev({ sequence: 3, turn: 1, type: "damage", actor: "opponent", target: "opponent", move: "confusion", amount: 999 }),
      ev({ sequence: 4, turn: 1, type: "damage", actor: "player", target: "opponent", move: "substitute", amount: 0 }),
      ev({ sequence: 5, turn: 1, type: "damage", actor: "player", target: "opponent", amount: 50 }),
    ];

    const recap = deriveBattleRecap(events);
    expect(recap.biggestHit).toMatchObject({ side: "player", damage: 80, move: "close-combat" });
    expect(recap.decisiveTurn).toEqual({ turn: 1, playerDamage: 80, opponentDamage: 0, swing: 80 });
  });

  it("returns no decisive turn when direct damage is even or absent", () => {
    expect(
      deriveBattleRecap([
        hit(1, 1, "player", "dragon-claw", 50, NAMES),
        hit(2, 1, "opponent", "rock-slide", 50, NAMES),
      ]).decisiveTurn,
    ).toBeNull();

    expect(
      deriveBattleRecap([
        ev({ sequence: 1, turn: 0, type: "status_apply", actor: "player", target: "opponent", status: "paralysis" }),
      ]),
    ).toEqual({ biggestHit: null, firstKnockout: null, decisiveTurn: null });
  });

  it("counts every hit of a multi-hit move separately and handles missing names", () => {
    const events = [
      // Deliberately out of order: sequence order must win over array order.
      hit(3, 1, "opponent", "rock-blast", 35, { player: "", opponent: "" }),
      hit(2, 1, "player", "scale-shot", 25, { player: "", opponent: "" }),
      hit(1, 1, "player", "scale-shot", 25, { player: "", opponent: "" }),
    ];

    const recap = deriveBattleRecap(events);
    expect(recap.biggestHit).toEqual({
      side: "opponent",
      name: null,
      move: "rock-blast",
      damage: 35,
      turn: 1,
    });
    expect(recap.decisiveTurn).toEqual({ turn: 1, playerDamage: 50, opponentDamage: 35, swing: 15 });
  });

  it("keeps a knockout's turn even when no damage hit is usable", () => {
    const recap = deriveBattleRecap([
      ev({ sequence: 0, turn: 1, type: "faint", actor: "player", target: "player" }),
    ]);
    expect(recap.firstKnockout).toEqual({
      victimSide: "player",
      victimName: null,
      bySide: null,
      byName: null,
      move: null,
      turn: 1,
    });
    expect(recap.biggestHit).toBeNull();
    expect(recap.decisiveTurn).toBeNull();
  });
});
