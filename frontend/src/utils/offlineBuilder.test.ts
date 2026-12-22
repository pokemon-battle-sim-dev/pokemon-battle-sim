import { describe, expect, it } from "vitest";
import { offlineStatsPreview } from "./offlineBuilder";
import type { PokedexCatalog } from "../types";

const miniCatalog: PokedexCatalog = {
  names: ["pikachu"],
  pokemon: {
    pikachu: {
      id: 25,
      name: "pikachu",
      weight: 60,
      height: 4,
      base_experience: 112,
      types: ["electric"],
      stats: {
        hp: 35,
        attack: 55,
        defense: 40,
        "special-attack": 50,
        "special-defense": 50,
        speed: 90,
      },
      abilities: ["static"],
      hidden_abilities: ["lightning-rod"],
      move_names: ["thunderbolt"],
      level_up_moves: ["thunderbolt"],
    },
  },
  moves: {},
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
};

describe("offlineStatsPreview level continuity", () => {
  it("scales stats monotonically across level 50 with no discontinuity", () => {
    const levels = [1, 48, 49, 50, 51, 100];
    const previews = levels.map((level) =>
      offlineStatsPreview(miniCatalog, {
        name: "pikachu",
        nature: "neutral",
        randomize_ivs: true,
        seed: 42,
        level,
      })
    );

    for (let i = 1; i < previews.length; i += 1) {
      expect(previews[i].max_hp).toBeGreaterThan(previews[i - 1].max_hp);
      expect(previews[i].total).toBeGreaterThan(previews[i - 1].total);
      expect(previews[i].stats.speed).toBeGreaterThan(previews[i - 1].stats.speed);
    }
  });
});
