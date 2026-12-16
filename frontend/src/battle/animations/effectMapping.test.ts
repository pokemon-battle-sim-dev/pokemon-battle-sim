import { describe, it, expect } from "vitest";
import { eventDuration, EVENT_DURATIONS, DEFAULT_EVENT_DURATION } from "../eventDurations";
import { effectFor } from "./effectMapping";
import type { BattleEvent } from "../../types";

function ev(partial: Partial<BattleEvent>): BattleEvent {
  return {
    type: "",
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
    sequence: 0,
    turn: 0,
    ...partial,
  };
}

const moves = {
  player: [
    { name: "thunderbolt", damage_class: "special", move_type: "electric" } as never,
    { name: "tackle", damage_class: "physical", move_type: "normal" } as never,
    { name: "growl", damage_class: "status", move_type: "normal" } as never,
  ],
  opponent: [
    { name: "scratch", damage_class: "physical", move_type: "normal" } as never,
  ],
};
const m = moves as unknown as Parameters<typeof effectFor>[2];

describe("eventDuration", () => {
  it("returns the per-type duration from the table", () => {
    expect(eventDuration("faint")).toBe(1.1);
    expect(eventDuration("switch_in")).toBe(0.8);
    expect(eventDuration("damage")).toBe(0.7);
  });

  it("scales by speed", () => {
    expect(eventDuration("faint", 2)).toBeCloseTo(0.55);
  });

  it("falls back to the default for unknown types", () => {
    expect(eventDuration("unknown_type")).toBe(DEFAULT_EVENT_DURATION);
  });

  it("mirrors the backend table for every known event type", () => {
    for (const key of Object.keys(EVENT_DURATIONS)) {
      expect(typeof EVENT_DURATIONS[key]).toBe("number");
    }
    // Spot-check the ones that differ the most from the old 650ms blanket.
    expect(EVENT_DURATIONS.faint).toBe(1.1);
    expect(EVENT_DURATIONS.battle_end).toBe(1.2);
    expect(EVENT_DURATIONS.move_hit).toBe(0.4);
  });
});

describe("effectFor", () => {
  it("maps faint to the fainted side's actor", () => {
    expect(effectFor("opponent", ev({ type: "faint", actor: "opponent" }), m).effect).toBe("faint");
    expect(effectFor("player", ev({ type: "faint", actor: "opponent" }), m).effect).toBe("none");
  });

  it("maps switch_in to the entrant", () => {
    expect(effectFor("player", ev({ type: "switch_in", actor: "player" }), m).effect).toBe("enter");
  });

  it("maps damage/status_damage to the target (victim)", () => {
    expect(effectFor("player", ev({ type: "damage", target: "player" }), m).effect).toBe("hit");
    expect(effectFor("opponent", ev({ type: "status_damage", target: "opponent" }), m).effect).toBe("hit");
    expect(effectFor("opponent", ev({ type: "damage", target: "player" }), m).effect).toBe("none");
  });

  it("maps move_hit to the actor by damage class", () => {
    expect(effectFor("player", ev({ type: "move_hit", actor: "player", move: "thunderbolt" }), m).effect).toBe(
      "attack-special"
    );
    expect(effectFor("player", ev({ type: "move_hit", actor: "player", move: "tackle" }), m).effect).toBe(
      "attack-physical"
    );
    expect(effectFor("player", ev({ type: "move_hit", actor: "player", move: "growl" }), m).effect).toBe(
      "attack-status"
    );
  });

  it("special attack carries the move type color", () => {
    const fx = effectFor("player", ev({ type: "move_hit", actor: "player", move: "thunderbolt" }), m);
    expect(fx.effect).toBe("attack-special");
    expect(fx.attackColor).toBeTruthy();
  });

  it("maps the transform move to a transform effect", () => {
    expect(effectFor("player", ev({ type: "move_hit", actor: "player", move: "Transform" }), m).effect).toBe(
      "transform"
    );
  });

  it("returns none for unrelated events", () => {
    expect(effectFor("player", ev({ type: "turn_end" }), m).effect).toBe("none");
    expect(effectFor("player", ev({ type: "weather_change" }), m).effect).toBe("none");
  });
});
