import { describe, expect, it } from "vitest";
import { buildMimicClues, pickDailyMimicSpecies } from "./dailyMimic";
import type { PokedexCatalog } from "../types";

const MOCK_CATALOG: PokedexCatalog = {
  names: ["garchomp", "gengar", "pikachu"],
  pokemon: {
    garchomp: {
      id: 445,
      name: "garchomp",
      weight: 950,
      height: 19,
      base_experience: 270,
      types: ["dragon", "ground"],
      stats: {
        hp: 108,
        attack: 130,
        defense: 95,
        sp_attack: 80,
        sp_defense: 85,
        speed: 102,
      },
      abilities: ["sand-veil", "rough-skin"],
      hidden_abilities: ["rough-skin"],
      move_names: ["earthquake", "dragon-claw", "swords-dance", "stone-edge"],
      level_up_moves: ["earthquake", "dragon-claw"],
    },
  },
  moves: {},
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
};

describe("dailyMimic", () => {
  it("picks a deterministic species per dayKey", () => {
    const a = pickDailyMimicSpecies(MOCK_CATALOG, "2026-12-22");
    const b = pickDailyMimicSpecies(MOCK_CATALOG, "2026-12-22");
    expect(a).toBe(b);
    expect(MOCK_CATALOG.names).toContain(a);
  });

  it("builds 5 progressive clues from the target species profile", () => {
    const clues = buildMimicClues(MOCK_CATALOG.pokemon.garchomp, "garchomp");
    expect(clues).toHaveLength(5);
    expect(clues[0].valueEn).toContain("600");
    expect(clues[4].valueEn).toContain('"G"');
  });
});
