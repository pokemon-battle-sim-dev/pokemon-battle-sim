import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountStore } from "../data/accountStore";
import { installMockAccountApi } from "../data/accountApiMock";
import { computeTrainerStats, formatTeamShowdown } from "./trainerProfile";
import type { BuiltPokemon } from "../types";

const sampleMon: BuiltPokemon = {
  name: "charizard",
  level: 50,
  types: ["fire", "flying"],
  ability: "blaze",
  stats: { hp: 153, attack: 104, defense: 98, sp_attack: 129, sp_defense: 105, speed: 120 },
  max_hp: 153,
  current_hp: 153,
  moves: [
    {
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
  ],
  nickname: null,
  nature: "timid (+Spe, -Atk)",
  base_stats: { hp: 78, attack: 84, defense: 78, sp_attack: 109, sp_defense: 85, speed: 100 },
  weight: 905,
  sprite_url: null,
  status: null,
};

describe("trainer profile customization & RPG progression", () => {
  beforeEach(() => installMockAccountApi());
  afterEach(() => vi.unstubAllGlobals());

  it("persists profile customization, team duplicate/rename, and Showdown export", async () => {
    const store = createAccountStore();
    await store.register("red", "secret123", "Red");

    const updated = await store.updateProfile({
      displayName: "Champion Red",
      bio: "Kanto Indigo League trainer",
      avatarSpecies: "charizard",
      bannerColor: "crimson",
      favoriteType: "fire",
      equippedTitle: "rookie",
    });
    expect(updated.displayName).toBe("Champion Red");
    expect(updated.avatarSpecies).toBe("charizard");
    expect(updated.bannerColor).toBe("crimson");
    expect(updated.favoriteType).toBe("fire");

    const withTeam = await store.saveTeam("Kanto Core", [{ id: "e1", pokemon: sampleMon }], "player");
    const teamId = withTeam.savedTeams[0].id;
    const duped = await store.duplicateTeam(teamId);
    expect(duped.savedTeams).toHaveLength(2);
    expect(duped.savedTeams[0].name).toBe("Kanto Core (Copy)");

    const renamed = await store.renameTeam(duped.savedTeams[0].id, "Elite Six");
    expect(renamed.savedTeams[0].name).toBe("Elite Six");

    const text = formatTeamShowdown(renamed.savedTeams[0]);
    expect(text).toContain("Charizard");
    expect(text).toContain("Flamethrower");
  });

  it("computes wins, points, and unlocked titles including MCTS Tactician", async () => {
    const store = createAccountStore();
    await store.register("blue", "secret123", "Blue");
    await store.recordBattle({
      mode: "local",
      aiDifficulty: "mcts",
      winner: "player",
      turnCount: 8,
      endedAt: Date.now(),
      playerTeamNames: ["charizard"],
      opponentTeamNames: ["blastoise"],
    });
    await store.recordBattle({
      mode: "online",
      winner: "player",
      turnCount: 10,
      endedAt: Date.now(),
      playerTeamNames: ["charizard"],
      opponentTeamNames: ["venusaur"],
    });
    const prof = await store.recordBattle({
      mode: "local",
      aiDifficulty: "normal",
      winner: "opponent",
      turnCount: 6,
      endedAt: Date.now(),
      playerTeamNames: ["charizard"],
      opponentTeamNames: ["pikachu"],
    });

    const stats = computeTrainerStats(prof);
    expect(stats.totalBattles).toBe(3);
    expect(stats.wins).toBe(2);
    expect(stats.losses).toBe(1);
    expect(stats.points).toBe(25 + 25 + 2);
    expect(stats.unlockedTitles.some((t) => t.id === "tactician")).toBe(true);
    expect(stats.unlockedTitles.some((t) => t.id === "contender")).toBe(true);
  });
});
