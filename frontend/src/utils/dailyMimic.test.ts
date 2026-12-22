import { describe, expect, it } from "vitest";
import { buildMimicClues, pickDailyMimicSpecies } from "./dailyMimic";
import type { PokedexCatalog } from "../types";

const MOCK_CATALOG: PokedexCatalog = {
  names: ["garchomp", "gengar", "pikachu"],
  pokemon: {
    garchomp: {
      name: "garchomp",
      types: ["dragon", "ground"],
      base_stats: {
        hp: 108,
        attack: 130,
        defense: 95,
        sp_attack: 80,
        sp_defense: 85,
        speed: 102,
      },
      abilities: ["sand-veil", "rough-skin"],
      moves: ["earthquake", "dragon-claw", "swords-dance", "stone-edge"],
    },
  },
  moves: {},
  type_chart: {},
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
