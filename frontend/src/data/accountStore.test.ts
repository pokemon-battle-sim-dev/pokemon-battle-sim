import { describe, expect, it } from "vitest";
import { createAccountStore } from "./accountStore";
import type { BuiltPokemon, TeamEntryInput } from "../types";

const sampleMon: BuiltPokemon = {
  name: "charizard",
  level: 50,
  types: ["fire", "flying"],
  ability: "blaze",
  stats: { hp: 165, attack: 100, defense: 98, sp_attack: 130, sp_defense: 105, speed: 120 },
  max_hp: 165,
  current_hp: 165,
  moves: [],
  nickname: "Ace",
  nature: "neutral",
  base_stats: { hp: 78, attack: 84, defense: 78, "special-attack": 109, "special-defense": 85, speed: 100 },
  weight: 905,
  sprite_url: null,
  status: null,
};

describe("accountStore", () => {
  it("registers, signs out, rejects bad passwords, and signs back in", async () => {
    const store = createAccountStore();
    const created = await store.register("Ash", "pikachu123", "Ash Ketchum");
    expect(created.username).toBe("ash");
    expect(created.displayName).toBe("Ash Ketchum");

    await expect(store.register("ash", "other123")).rejects.toThrow(/exists/i);
    store.logout();
    expect(await store.getActiveProfile()).toBeNull();

    await expect(store.login("ash", "wrong")).rejects.toThrow(/password/i);
    const loggedIn = await store.login("ASH", "pikachu123");
    expect(loggedIn.username).toBe("ash");
  });

  it("saves, lists, and deletes single Pokémon, teams, and battle history per account", async () => {
    const store = createAccountStore();
    await store.register("misty", "starmie", "Misty");

    const afterMon = await store.savePokemon("My Ace", sampleMon, "player");
    expect(afterMon.savedPokemon).toHaveLength(1);
    expect(afterMon.savedPokemon[0].label).toBe("My Ace");

    const entry: TeamEntryInput = { id: "t1", pokemon: sampleMon };
    const afterTeam = await store.saveTeam("Kanto Core", [entry], "player");
    expect(afterTeam.savedTeams).toHaveLength(1);
    expect(afterTeam.savedTeams[0].name).toBe("Kanto Core");

    const afterHist = await store.recordBattle({
      endedAt: Date.now(),
      winner: "player",
      turnCount: 7,
      mode: "local",
      aiDifficulty: "mcts",
      playerTeamNames: ["charizard"],
      opponentTeamNames: ["blastoise"],
    });
    expect(afterHist?.battleHistory).toHaveLength(1);
    expect(afterHist?.battleHistory[0].winner).toBe("player");

    // Switching account isolates data completely.
    await store.register("brock", "onyx1234", "Brock");
    const brock = await store.getActiveProfile();
    expect(brock?.savedPokemon).toHaveLength(0);
    expect(brock?.savedTeams).toHaveLength(0);
    expect(brock?.battleHistory).toHaveLength(0);

    // Deleting works cleanly back on Misty's account.
    await store.login("misty", "starmie");
    const m1 = await store.deletePokemon(afterMon.savedPokemon[0].id);
    const m2 = await store.deleteTeam(afterTeam.savedTeams[0].id);
    expect(m1.savedPokemon).toHaveLength(0);
    expect(m2.savedTeams).toHaveLength(0);
  });
});
