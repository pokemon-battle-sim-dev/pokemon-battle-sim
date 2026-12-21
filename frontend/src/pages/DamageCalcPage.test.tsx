import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PokedexCatalog } from "../types";
import { DamageCalcPage } from "./DamageCalcPage";

// Render with identity translation keys: this test asserts the real default
// matchup markup rather than localized copy. Keep real exports so importing the
// page still initializes i18n.
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const catalog = {
  names: ["blastoise", "charizard", "venusaur"],
  pokemon: {
    charizard: {
      id: 6,
      name: "charizard",
      types: ["fire", "flying"],
      stats: { hp: 78, attack: 84, defense: 78, "special-attack": 109, "special-defense": 85, speed: 100 },
      abilities: ["blaze", "solar-power"],
      hidden_abilities: [],
      move_names: ["flamethrower", "earthquake", "seismic-toss", "toxic"],
      level_up_moves: [],
      weight: 905,
      height: 17,
      base_experience: 240,
    },
    venusaur: {
      id: 3,
      name: "venusaur",
      types: ["grass", "poison"],
      stats: { hp: 80, attack: 82, defense: 83, "special-attack": 100, "special-defense": 100, speed: 80 },
      abilities: ["overgrow", "chlorophyll"],
      hidden_abilities: [],
      move_names: ["earthquake", "surf"],
      level_up_moves: [],
      weight: 1000,
      height: 20,
      base_experience: 236,
    },
    blastoise: {
      id: 9,
      name: "blastoise",
      types: ["water"],
      stats: { hp: 79, attack: 83, defense: 100, "special-attack": 85, "special-defense": 105, speed: 78 },
      abilities: ["torrent"],
      hidden_abilities: [],
      move_names: ["surf", "earthquake"],
      level_up_moves: [],
      weight: 855,
      height: 16,
      base_experience: 239,
    },
  },
  moves: {
    flamethrower: {
      name: "flamethrower",
      power: 90,
      accuracy: 100,
      pp: 15,
      current_pp: 15,
      move_type: "fire",
      damage_class: "special",
      effect_chance: 10,
      effect_entries: [],
    },
    earthquake: {
      name: "earthquake",
      power: 100,
      accuracy: 100,
      pp: 10,
      current_pp: 10,
      move_type: "ground",
      damage_class: "physical",
      effect_chance: null,
      effect_entries: [],
    },
    "seismic-toss": {
      name: "seismic-toss",
      power: 0,
      accuracy: 100,
      pp: 20,
      current_pp: 20,
      move_type: "fighting",
      damage_class: "physical",
      effect_chance: null,
      effect_entries: [],
    },
    toxic: {
      name: "toxic",
      power: 0,
      accuracy: 90,
      pp: 10,
      current_pp: 10,
      move_type: "poison",
      damage_class: "status",
      effect_chance: null,
      effect_entries: [],
    },
    surf: {
      name: "surf",
      power: 90,
      accuracy: 100,
      pp: 15,
      current_pp: 15,
      move_type: "water",
      damage_class: "special",
      effect_chance: null,
      effect_entries: [],
    },
  },
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
} as unknown as PokedexCatalog;

describe("DamageCalcPage", () => {
  it("renders a loading shell until the catalog arrives", () => {
    const loading = renderToStaticMarkup(createElement(DamageCalcPage, { catalog: null }));
    expect(loading).toContain('data-testid="damage-page-loading"');
    expect(loading).not.toContain('data-testid="damage-page"');
  });

  it("renders the default Charizard vs Venusaur Flamethrower matchup with real numbers", () => {
    const html = renderToStaticMarkup(createElement(DamageCalcPage, { catalog }));
    expect(html).toContain('data-testid="damage-page"');
    expect(html).toContain('data-testid="damage-title"');
    expect(html).toContain('data-testid="damage-result"');
    expect(html).toContain('value="charizard" selected=""');
    expect(html).toContain('value="venusaur" selected=""');
    expect(html).toContain('value="flamethrower" selected=""');
    expect(html).toContain("153");
    expect(html).toContain("155");
    const range = html.match(/data-testid="damage-range"[^>]*>([^<]*)</)?.[1] ?? "";
    expect(range).toMatch(/^\d+–\d+$/);
    expect(html).not.toContain('value="toxic" selected=""');
  });

  it("renders all field, modifier and weather controls", () => {
    const html = renderToStaticMarkup(createElement(DamageCalcPage, { catalog }));
    for (const id of [
      "damage-swap",
      "damage-reset",
      "damage-view-result",
      "damage-attacker-species",
      "damage-defender-species",
      "damage-attacker-ability",
      "damage-defender-ability",
      "damage-move-search",
      "damage-move",
      "damage-weather-none",
      "damage-weather-rain",
      "damage-weather-sun",
      "damage-weather-sandstorm",
      "damage-weather-hail",
      "damage-weather-snow",
      "damage-terrain-none",
      "damage-terrain-electric",
      "damage-terrain-grassy",
      "damage-terrain-psychic",
      "damage-terrain-misty",
      "damage-toggle-critical",
      "damage-toggle-reflect",
      "damage-toggle-light-screen",
      "damage-toggle-aurora-veil",
      "damage-toggle-burn",
      "damage-toggle-low-hp",
    ]) {
      expect(html).toContain(`data-testid="${id}"`);
    }
    expect(html).toContain('data-testid="damage-stage-attacker-sp_attack-plus"');
    expect(html).toContain('data-testid="damage-stage-defender-sp_defense-minus"');
  });
});
