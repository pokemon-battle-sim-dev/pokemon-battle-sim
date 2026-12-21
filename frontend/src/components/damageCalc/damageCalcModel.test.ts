import { describe, expect, it } from "vitest";
import type { PokedexCatalog, PokemonProfile, MoveProfile } from "../../types";
import {
  abilityChoices,
  calculateMatchup,
  defaultMatchup,
  defaultMoveFor,
  defaultSide,
  multiplierLabel,
  neutralStats,
  selectableMovesFor,
  type MatchupOptions,
  type SideState,
} from "./damageCalcModel";

const move = (
  name: string,
  power: number,
  moveType: string,
  damageClass: "physical" | "special" | "status" = "special"
): MoveProfile => ({
  name,
  power,
  accuracy: 100,
  pp: 10,
  current_pp: 10,
  move_type: moveType,
  damage_class: damageClass,
  effect_chance: null,
  effect_entries: [],
});

const species = (
  id: number,
  name: string,
  types: string[],
  stats: Record<string, number>,
  abilities: string[],
  moves: string[]
): PokemonProfile => ({
  id,
  name,
  types,
  stats,
  abilities,
  hidden_abilities: [],
  move_names: moves,
  level_up_moves: moves,
  weight: 100,
  height: 10,
  base_experience: 100,
});

const MOVES: Record<string, MoveProfile> = {
  flamethrower: move("flamethrower", 90, "fire"),
  earthquake: move("earthquake", 100, "ground", "physical"),
  thunderbolt: move("thunderbolt", 90, "electric"),
  surf: move("surf", 90, "water"),
  "seismic-toss": move("seismic-toss", 0, "fighting", "physical"),
  toxic: move("toxic", 0, "poison", "status"),
};

const catalog = {
  names: ["blastoise", "charizard", "venusaur"],
  pokemon: {
    charizard: species(
      6,
      "charizard",
      ["fire", "flying"],
      { hp: 78, attack: 84, defense: 78, "special-attack": 109, "special-defense": 85, speed: 100 },
      ["blaze", "solar-power"],
      ["thunderbolt", "toxic", "earthquake", "flamethrower", "seismic-toss"]
    ),
    venusaur: species(
      3,
      "venusaur",
      ["grass", "poison"],
      { hp: 80, attack: 82, defense: 83, "special-attack": 100, "special-defense": 100, speed: 80 },
      ["overgrow", "chlorophyll"],
      ["earthquake", "surf"]
    ),
    blastoise: species(
      9,
      "blastoise",
      ["water"],
      { hp: 79, attack: 83, defense: 100, "special-attack": 85, "special-defense": 105, speed: 78 },
      ["torrent"],
      ["surf", "earthquake"]
    ),
  },
  moves: MOVES,
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
} as unknown as PokedexCatalog;

const NO_FIELD: MatchupOptions = {
  weather: "none",
  terrain: "none",
  critical: false,
  screens: [],
  attackerStatus: "none",
  attackerLowHp: false,
};

function sides(): { attacker: SideState; defender: SideState } {
  return {
    attacker: defaultSide(catalog, "charizard", 50),
    defender: defaultSide(catalog, "venusaur", 50),
  };
}

describe("damage calculator model", () => {
  it("picks sensible defaults and builds neutral level-50 stats", () => {
    expect(defaultMatchup(catalog)).toEqual({
      attacker: "charizard",
      defender: "venusaur",
      moveName: "flamethrower",
    });
    expect(neutralStats(catalog, "charizard", 50)).toEqual({
      hp: 153,
      attack: 104,
      defense: 98,
      sp_attack: 129,
      sp_defense: 105,
      speed: 120,
    });
    expect(abilityChoices(catalog, "charizard")).toEqual(["blaze", "solar-power"]);
    expect(defaultSide(catalog, "venusaur", 50).ability).toBe("overgrow");
    expect(neutralStats(catalog, "charizard", 150).hp).toBe(neutralStats(catalog, "charizard", 100).hp);
    expect(neutralStats(catalog, "charizard", 0).hp).toBe(neutralStats(catalog, "charizard", 1).hp);
  });

  it("lists only damaging moves and keeps fixed-damage moves selectable", () => {
    expect(selectableMovesFor(catalog, "charizard")).toEqual([
      "earthquake",
      "flamethrower",
      "seismic-toss",
      "thunderbolt",
    ]);
    expect(defaultMoveFor(catalog, "charizard")).toBe("flamethrower");
    expect(defaultMoveFor(catalog, "blastoise")).toBe("surf");
    expect(selectableMovesFor(catalog, "missing")).toEqual([]);
  });

  it("runs 16 ascending rolls through the real engine with STAB and type effectiveness", () => {
    const { attacker, defender } = sides();
    const result = calculateMatchup(catalog, attacker, defender, "flamethrower", NO_FIELD);
    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.rolls).toHaveLength(16);
    expect(result.rolls[0].roll).toBe(85);
    expect(result.rolls[15].roll).toBe(100);
    expect(result.rolls.map((entry) => entry.damage)).toEqual(
      [...result.rolls.map((entry) => entry.damage)].sort((a, b) => a - b)
    );
    expect(result.stab).toBe(1.5);
    expect(result.typeMultiplier).toBe(2);
    expect(result.outcome).toBe("damage");
    expect(result.damageMin).toBeGreaterThan(90);
    expect(result.damageMax).toBeLessThan(170);
    expect(result.damageMin).toBe(result.rolls[0].damage);
    expect(result.damageMax).toBe(result.rolls[15].damage);
    expect(result.defenderMaxHp).toBe(155);
    expect(result.minPercent).toBeCloseTo((result.damageMin / 155) * 100);
    expect(result.koRolls).toBe(result.rolls.filter((entry) => entry.damage >= 155).length);
  });

  it("reports immunity without inventing damage", () => {
    const { attacker } = sides();
    const flyingDefender = defaultSide(catalog, "charizard", 50);
    const result = calculateMatchup(catalog, attacker, flyingDefender, "earthquake", NO_FIELD);
    expect(result?.typeMultiplier).toBe(0);
    expect(result?.outcome).toBe("immune");
    expect(result?.damageMin).toBe(0);
    expect(result?.damageMax).toBe(0);
    expect(result?.koRolls).toBe(0);
  });

  it("applies weather, critical hits, screens, burn, low-HP abilities and stages", () => {
    const { attacker, defender } = sides();
    const base = calculateMatchup(catalog, attacker, defender, "flamethrower", NO_FIELD)!;
    const sun = calculateMatchup(catalog, attacker, defender, "flamethrower", {
      ...NO_FIELD,
      weather: "sun",
    })!;
    const rain = calculateMatchup(catalog, attacker, defender, "flamethrower", {
      ...NO_FIELD,
      weather: "rain",
    })!;
    const crit = calculateMatchup(catalog, attacker, defender, "flamethrower", {
      ...NO_FIELD,
      critical: true,
    })!;
    const blaze = calculateMatchup(
      catalog,
      { ...attacker, ability: "blaze" },
      defender,
      "flamethrower",
      { ...NO_FIELD, attackerLowHp: true }
    )!;
    expect(sun.damageMax).toBeGreaterThan(base.damageMax);
    expect(rain.damageMax).toBeLessThan(base.damageMax);
    expect(crit.damageMin).toBeGreaterThan(base.damageMin);
    expect(blaze.damageMax).toBeGreaterThan(base.damageMax);

    const physicalBase = calculateMatchup(catalog, attacker, defender, "earthquake", NO_FIELD)!;
    const burned = calculateMatchup(catalog, attacker, defender, "earthquake", {
      ...NO_FIELD,
      attackerStatus: "burn",
    })!;
    const reflected = calculateMatchup(catalog, attacker, defender, "earthquake", {
      ...NO_FIELD,
      screens: ["reflect"],
    })!;
    expect(burned.damageMax).toBeLessThan(physicalBase.damageMax);
    expect(reflected.damageMax).toBeLessThan(physicalBase.damageMax);
    expect(physicalBase.typeMultiplier).toBe(1);

    const boosted = calculateMatchup(
      catalog,
      { ...attacker, stages: { ...attacker.stages, sp_attack: 2 } },
      defender,
      "flamethrower",
      NO_FIELD
    )!;
    const walled = calculateMatchup(
      catalog,
      attacker,
      { ...defender, stages: { ...defender.stages, sp_defense: 2 } },
      "flamethrower",
      NO_FIELD
    )!;
    expect(boosted.damageMin).toBeGreaterThan(base.damageMin);
    expect(walled.damageMax).toBeLessThan(base.damageMax);
  });

  it("supports fixed damage and formats multipliers", () => {
    const { attacker, defender } = sides();
    const fixed = calculateMatchup(catalog, attacker, defender, "seismic-toss", NO_FIELD)!;
    expect(fixed.damageMin).toBe(50);
    expect(fixed.damageMax).toBe(50);
    expect(fixed.outcome).toBe("damage");
    expect(multiplierLabel(4)).toBe("4×");
    expect(multiplierLabel(0.5)).toBe("0.5×");
    expect(multiplierLabel(0.25)).toBe("0.25×");
    expect(multiplierLabel(0)).toBe("0×");
    expect(multiplierLabel(1)).toBe("1×");
    expect(calculateMatchup(catalog, attacker, defender, "not-a-move", NO_FIELD)).toBeNull();
  });
});
