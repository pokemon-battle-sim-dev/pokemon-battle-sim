import { describe, expect, it } from "vitest";
import { pickAiMove, pickAiSwitch, type AiCombatantView } from "./ai";
import { emptyField } from "./moveEffects";
import { createRng } from "./rng";

function view(
  name: string,
  types: string[],
  moves: AiCombatantView["moves"],
  overrides: Partial<AiCombatantView> = {}
): AiCombatantView {
  return {
    pokemon: {
      name,
      level: 50,
      types,
      ability: "none",
      stats: { hp: 200, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
      maxHp: 200,
      statStages: {},
      status: null,
      volatileStatuses: {},
    },
    currentHp: 200,
    substituteHp: 0,
    moves,
    ...overrides,
  };
}

describe("multi-tier AI", () => {
  it("avoids immune moves on hard difficulty", () => {
    const ai = view("jolteon", ["electric"], [
      { name: "thunderbolt", power: 90, moveType: "electric", damageClass: "special", accuracy: 100, pp: 15, currentPp: 15 },
      { name: "shadow-ball", power: 80, moveType: "ghost", damageClass: "special", accuracy: 100, pp: 15, currentPp: 15 },
    ]);
    const foe = view("garchomp", ["dragon", "ground"], []);
    const picked = pickAiMove(ai, foe, emptyField(), {}, "hard", createRng(1));
    expect(picked.name).toBe("shadow-ball");
  });

  it("prefers priority KO finisher on hard difficulty", () => {
    const ai = view("lucario", ["fighting"], [
      { name: "close-combat", power: 120, moveType: "fighting", damageClass: "physical", priority: 0, accuracy: 100, pp: 5, currentPp: 5 },
      { name: "quick-attack", power: 40, moveType: "normal", damageClass: "physical", priority: 1, accuracy: 100, pp: 30, currentPp: 30 },
    ]);
    const foe = view("alakazam", ["psychic"], [], { currentHp: 10 });
    const picked = pickAiMove(ai, foe, emptyField(), {}, "hard", createRng(1));
    expect(picked.name).toBe("quick-attack");
  });

  it("uses Protect stalling against burned foe on expert difficulty", () => {
    const ai = view("umbreon", ["dark"], [
      { name: "protect", power: 0, moveType: "normal", damageClass: "status", accuracy: 100, pp: 10, currentPp: 10 },
      { name: "tackle", power: 40, moveType: "normal", damageClass: "physical", accuracy: 100, pp: 35, currentPp: 35 },
    ]);
    const foe = view("snorlax", ["normal"], []);
    foe.pokemon.status = "burn";
    const picked = pickAiMove(ai, foe, emptyField(), {}, "expert", createRng(1));
    expect(picked.name).toBe("protect");
  });

  it("picks type-advantaged reserve when switching", () => {
    const foe = view("charizard", ["fire", "flying"], []);
    const bad = view("scizor", ["bug", "steel"], [
      { name: "x-scissor", power: 80, moveType: "bug", damageClass: "physical" },
    ]);
    const good = view("blastoise", ["water"], [
      { name: "surf", power: 90, moveType: "water", damageClass: "special" },
    ]);
    expect(pickAiSwitch([{ index: 1, view: bad }, { index: 2, view: good }], foe, "hard")).toBe(2);
  });
});
