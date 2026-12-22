import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountStore } from "./accountStore";
import { installMockAccountApi } from "./accountApiMock";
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
  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      // jsdom not available; in-memory token state is reset by createAccountStore
    }
    installMockAccountApi();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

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

    // Local battle records can be deleted; PvP and Tower records are protected.
    const localRecId = afterHist!.battleHistory[0].id;
    const afterDelLocal = await store.deleteBattleHistory(localRecId);
    expect(afterDelLocal.battleHistory).toHaveLength(0);

    const afterTower = await store.recordBattle({
      endedAt: Date.now(),
      winner: "player",
      turnCount: 5,
      mode: "online",
      category: "tower",
      playerTeamNames: ["charizard"],
      opponentTeamNames: ["gengar"],
    });
    await expect(store.deleteBattleHistory(afterTower!.battleHistory[0].id)).rejects.toThrow(/permanent|only local/i);

    const afterPvp = await store.recordBattle({
      endedAt: Date.now(),
      winner: "opponent",
      turnCount: 8,
      mode: "online",
      category: "pvp",
      playerTeamNames: ["charizard"],
      opponentTeamNames: ["pikachu"],
    });
    await expect(store.deleteBattleHistory(afterPvp!.battleHistory[0].id)).rejects.toThrow(/permanent|only local/i);
  });

  it("renames/updates saved teams and persists compact battle summary snapshots", async () => {
    const store = createAccountStore();
    await store.register("gary", "eevee123", "Gary Oak");

    const entry: TeamEntryInput = { id: "g1", pokemon: sampleMon };
    const saved = await store.saveTeam("Starter Squad", [entry], "player");
    const teamId = saved.savedTeams[0].id;

    const renamed = await store.renameTeam(teamId, "  Champion Six  ");
    expect(renamed.savedTeams[0].name).toBe("Champion Six");

    const updated = await store.updateTeam(teamId, {
      name: "Kanto Finals",
      entries: [{ id: "g2", pokemon: { ...sampleMon, name: "blastoise", types: ["water"] } }],
    });
    expect(updated.savedTeams[0].name).toBe("Kanto Finals");
    expect(updated.savedTeams[0].entries[0].pokemon.name).toBe("blastoise");

    const withMissing = await store.updateTeam("does-not-exist", { name: "Ghost" });
    expect(withMissing.savedTeams).toHaveLength(1);
    expect(withMissing.savedTeams[0].name).toBe("Kanto Finals");

    const withSummary = await store.recordBattle({
      endedAt: Date.now(),
      winner: "player",
      turnCount: 4,
      mode: "local",
      aiDifficulty: "hard",
      playerTeamNames: ["charizard"],
      opponentTeamNames: ["venusaur"],
      summarySnapshot: {
        events: [
          {
            sequence: 0,
            turn: 1,
            type: "damage",
            actor: "charizard",
            target: "opponent",
            move: "flamethrower",
            amount: 95,
            stat: null,
            delta: null,
            status: null,
            text: "",
            hp_player: 165,
            hp_opponent: 60,
            max_hp_player: 165,
            max_hp_opponent: 155,
            name_player: "charizard",
            name_opponent: "venusaur",
            species_player: "charizard",
            species_opponent: "venusaur",
            stat_player: null,
            stat_opponent: null,
            status_player: null,
            status_opponent: null,
            volatile_status_player: null,
            volatile_status_opponent: null,
            substitute_hp_player: null,
            substitute_hp_opponent: null,
          },
        ],
        playerTeam: [
          {
            id: "g1",
            name: "charizard",
            species: "charizard",
            transformed_into: null,
            level: 50,
            ability: "blaze",
            current_hp: 165,
            max_hp: 165,
            fainted: false,
            status: null,
            types: ["fire", "flying"],
            stat_stages: {},
            substitute_hp: 0,
            volatile_statuses: {},
            moves: [
              {
                name: "flamethrower",
                current_pp: 14,
                pp: 15,
                move_type: "fire",
                power: 90,
                accuracy: 100,
                damage_class: "special",
                effect_chance: 10,
                effect_entries: ["Bulky description that should be compacted"],
                priority: 0,
                ailment: "burn",
                ailment_chance: 10,
                stat_changes: {},
              },
            ],
          },
        ],
        opponentTeam: [],
        aiBadge: "AI · Hard",
      },
    });
    const rec = withSummary?.battleHistory[0];
    expect(rec?.summarySnapshot?.events).toHaveLength(1);
    expect(rec?.summarySnapshot?.aiBadge).toBe("AI · Hard");
    expect(rec?.summarySnapshot?.playerTeam[0].moves[0].effect_entries).toEqual([]);
  });
});
