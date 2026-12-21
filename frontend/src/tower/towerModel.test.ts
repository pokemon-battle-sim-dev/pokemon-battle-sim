import { describe, expect, it } from "vitest";
import type { SavedTeamRecord } from "../data/accountStore";
import type { BuiltPokemon, TeamEntryInput } from "../types";
import {
  buildTowerTeamOptions,
  towerBandForFloor,
  towerFloorList,
  towerFloorReward,
  towerFloorResult,
} from "./towerModel";
import type { TowerConfig } from "./types";

function mon(name: string): BuiltPokemon {
  return {
    name,
    level: 50,
    types: ["normal"],
    ability: "run-away",
    stats: { hp: 100, attack: 80, defense: 70, "special-attack": 60, "special-defense": 65, speed: 90 },
    max_hp: 100,
    current_hp: 100,
    moves: [],
    nickname: null,
    nature: "neutral",
    base_stats: null,
    weight: 10,
    sprite_url: null,
    status: null,
  };
}

function entry(id: string, name: string): TeamEntryInput {
  return { id, pokemon: mon(name) };
}

const CONFIG: TowerConfig = {
  maxFloors: 10,
  rewardCpPerFloor: 20,
  seedVersion: 1,
  bonuses: {
    bandFirstClearCp: 50,
    championFloor: 10,
    championFirstClearCp: 100,
    championRepeatClearCp: 25,
  },
  bands: [
    { floorMin: 1, floorMax: 2, teamSize: 3, aiLevel: "easy", ivMin: 0.82, ivMax: 0.9, rewardCp: 10 },
    { floorMin: 3, floorMax: 4, teamSize: 3, aiLevel: "normal", ivMin: 0.84, ivMax: 0.92, rewardCp: 15 },
    { floorMin: 5, floorMax: 6, teamSize: 4, aiLevel: "hard", ivMin: 0.88, ivMax: 0.96, rewardCp: 20 },
    { floorMin: 7, floorMax: 8, teamSize: 4, aiLevel: "hard", ivMin: 0.96, ivMax: 1.02, rewardCp: 30 },
    { floorMin: 9, floorMax: 10, teamSize: 5, aiLevel: "hard", ivMin: 0.9, ivMax: 0.98, rewardCp: 40 },
  ],
};

describe("buildTowerTeamOptions", () => {
  it("lists the current builder squad first and falls back to the default label", () => {
    const options = buildTowerTeamOptions(
      [entry("a", "Pikachu"), entry("b", "Eevee")],
      "   ",
      [],
      { current: "Current squad", savedFallback: "Saved team" }
    );
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ id: "builder", source: "builder", label: "Current squad" });
    expect(options[0].entries.map((item) => item.pokemon.name)).toEqual(["Pikachu", "Eevee"]);
  });

  it("keeps an explicit builder squad name and caps it at six members", () => {
    const team = Array.from({ length: 8 }, (_, index) => entry(`m${index}`, `Mon-${index}`));
    const [option] = buildTowerTeamOptions(team, "  Kanto Six  ", [], {
      current: "Current squad",
      savedFallback: "Saved team",
    });
    expect(option.label).toBe("Kanto Six");
    expect(option.entries).toHaveLength(6);
    expect(option.entries.map((item) => item.id)).toEqual(["m0", "m1", "m2", "m3", "m4", "m5"]);
  });

  it("adds only non-empty player-side saved teams with their own label", () => {
    const saved: SavedTeamRecord[] = [
      { id: "s1", name: "", side: "player", entries: [entry("x", "Charizard")], savedAt: 1 },
      { id: "s2", name: "Rival squad", side: "opponent", entries: [entry("y", "Mewtwo")], savedAt: 2 },
      { id: "s3", name: "Empty", side: "player", entries: [], savedAt: 3 },
      { id: "s4", name: "Saved Two", side: "player", entries: [entry("z", "Lapras")], savedAt: 4 },
    ];
    const options = buildTowerTeamOptions([], "Ignored", saved, {
      current: "Current squad",
      savedFallback: "Saved team",
    });
    expect(options.map((option) => option.id)).toEqual(["saved:s1", "saved:s4"]);
    expect(options.map((option) => option.label)).toEqual(["Saved team", "Saved Two"]);
    expect(options[0].source).toBe("saved");
  });

  it("returns no options when the builder and saved squads are both empty", () => {
    expect(
      buildTowerTeamOptions([], "Anything", [], { current: "Current", savedFallback: "Saved" })
    ).toEqual([]);
  });
});

describe("tower floor helpers", () => {
  it("maps every floor to the band published by the server config", () => {
    expect(towerBandForFloor(CONFIG, 1)?.aiLevel).toBe("easy");
    expect(towerBandForFloor(CONFIG, 2)?.teamSize).toBe(3);
    expect(towerBandForFloor(CONFIG, 3)?.aiLevel).toBe("normal");
    expect(towerBandForFloor(CONFIG, 6)?.teamSize).toBe(4);
    expect(towerBandForFloor(CONFIG, 7)?.aiLevel).toBe("hard");
    expect(towerBandForFloor(CONFIG, 10)?.ivMin).toBe(0.9);
    expect(towerBandForFloor(CONFIG, 0)).toBeNull();
    expect(towerBandForFloor(CONFIG, 11)).toBeNull();
    expect(towerBandForFloor(null, 1)).toBeNull();
  });

  it("builds a one-based floor list from maxFloors and tolerates missing config", () => {
    expect(towerFloorList(CONFIG)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(towerFloorList({ ...CONFIG, maxFloors: 2 })).toEqual([1, 2]);
    expect(towerFloorList({ ...CONFIG, maxFloors: -3 })).toEqual([]);
    expect(towerFloorList(null)).toEqual([]);
  });

  it("previews the per-band reward published by the server for every floor", () => {
    expect(Array.from({ length: 10 }, (_, index) => towerFloorReward(CONFIG, index + 1))).toEqual([
      10, 10, 15, 15, 20, 20, 30, 30, 40, 40,
    ]);
    expect(towerFloorReward(CONFIG, 0)).toBeNull();
    expect(towerFloorReward(CONFIG, 11)).toBeNull();
    expect(towerFloorReward(null, 1)).toBeNull();
  });

  it("prefers server reward values over the legacy fallback for older configs", () => {
    const legacy: TowerConfig = {
      ...CONFIG,
      bands: CONFIG.bands.map((band) => ({
        floorMin: band.floorMin,
        floorMax: band.floorMax,
        teamSize: band.teamSize,
        aiLevel: band.aiLevel,
        ivMin: band.ivMin,
        ivMax: band.ivMax,
      })),
    };
    expect(towerFloorReward(legacy, 1)).toBe(10);
    expect(towerFloorReward(legacy, 9)).toBe(40);
    const retuned: TowerConfig = {
      ...CONFIG,
      bands: CONFIG.bands.map((band, index) => ({ ...band, rewardCp: 5 + index })),
    };
    expect(towerFloorReward(retuned, 1)).toBe(5);
    expect(towerFloorReward(retuned, 9)).toBe(9);
  });

  it("maps only authoritative player/opponent winners and ignores draws or gaps", () => {
    expect(towerFloorResult("player")).toBe("won");
    expect(towerFloorResult("opponent")).toBe("lost");
    expect(towerFloorResult("draw")).toBeNull();
    expect(towerFloorResult(null)).toBeNull();
    expect(towerFloorResult(undefined)).toBeNull();
  });
});
