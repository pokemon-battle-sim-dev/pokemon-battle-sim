import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountStore } from "../data/accountStore";
import type { SavedTeamRecord } from "../data/accountStore";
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

const makePokemon = (overrides: Partial<BuiltPokemon> = {}): BuiltPokemon => ({
  ...sampleMon,
  ...overrides,
});

const makeTeam = (...pokemon: BuiltPokemon[]): SavedTeamRecord => ({
  id: "team-1",
  name: "Test Team",
  side: "player",
  entries: pokemon.map((p, index) => ({ id: `entry-${index + 1}`, pokemon: p })),
  savedAt: 0,
});

const ALL_SHOWDOWN_NATURES = [
  "hardy", "lonely", "brave", "adamant", "naughty",
  "bold", "docile", "relaxed", "impish", "lax",
  "timid", "hasty", "serious", "jolly", "naive",
  "modest", "mild", "quiet", "bashful", "rash",
  "calm", "gentle", "sassy", "careful", "quirky",
];

// Each internal builder preset must export as a real Showdown nature with the
// same stat modifiers: Lonely +Atk/-Def, Impish +Def/-SpA, Naive +Spe/-SpD,
// Modest +SpA/-Atk, Hardy neutral.
const PRESET_TO_SHOWDOWN_NATURE: Array<[string, string]> = [
  ["neutral", "Hardy"],
  ["offense (+Atk, -Def)", "Lonely"],
  ["defense (+Def, -SpA)", "Impish"],
  ["speed (+Spe, -SpD)", "Naive"],
  ["special (+SpA, -Atk)", "Modest"],
];

describe("formatTeamShowdown natures and spreads", () => {
  it.each(PRESET_TO_SHOWDOWN_NATURE)(
    "exports the internal preset %s as the legal %s nature",
    (preset, expected) => {
      const text = formatTeamShowdown(makeTeam(makePokemon({ nature: preset })));

      expect(text.split("\n")).toContain(`${expected} Nature`);
      expect(ALL_SHOWDOWN_NATURES).toContain(expected.toLowerCase());
      expect(text).not.toContain(preset);
      expect(text).not.toMatch(/Nature Nature/i);
    }
  );

  it("exports a distinct, valid Showdown nature for every internal preset", () => {
    const emitted = PRESET_TO_SHOWDOWN_NATURE.map(([preset]) => {
      const text = formatTeamShowdown(makeTeam(makePokemon({ nature: preset })));
      return text.split("\n").find((line) => line.endsWith(" Nature"));
    });

    expect(new Set(emitted).size).toBe(PRESET_TO_SHOWDOWN_NATURE.length);
    for (const line of emitted) {
      expect(line).toBeDefined();
      const name = (line ?? "").replace(/ Nature$/, "").toLowerCase();
      expect(ALL_SHOWDOWN_NATURES).toContain(name);
    }
  });

  it("accepts and normalises every legal Showdown nature already present on a legacy Pokemon", () => {
    for (const nature of ALL_SHOWDOWN_NATURES) {
      const text = formatTeamShowdown(makeTeam(makePokemon({ nature })));
      const expected = `${nature[0].toUpperCase()}${nature.slice(1)} Nature`;
      expect(text.split("\n")).toContain(expected);
    }
  });

  it("preserves a valid legacy nature that still carries a stat annotation", () => {
    for (const [stored, expected] of [
      ["timid (+Spe, -Atk)", "Timid Nature"],
      ["  JOLLY (+Spe, -SpA) ", "Jolly Nature"],
      ["Hardy", "Hardy Nature"],
      ["adamant (+Atk, -SpA)", "Adamant Nature"],
    ]) {
      const text = formatTeamShowdown(makeTeam(makePokemon({ nature: stored })));
      expect(text.split("\n")).toContain(expected);
    }
  });

  it("tolerates casing and spacing differences in stored preset values", () => {
    for (const [stored, expected] of [
      ["  OFFENSE (+ATK, -DEF) ", "Lonely Nature"],
      ["Speed  (+Spe,   -SpD)", "Naive Nature"],
      ["special(+SpA,-Atk)", "Modest Nature"],
    ]) {
      const text = formatTeamShowdown(makeTeam(makePokemon({ nature: stored })));
      expect(text.split("\n")).toContain(expected);
    }
  });

  it("falls back to the neutral Hardy nature for custom or unrecognised values", () => {
    for (const stored of ["custom", "", "   ", "mystery", "offense-ish", "???"]) {
      const text = formatTeamShowdown(makeTeam(makePokemon({ nature: stored })));
      expect(text.split("\n")).toContain("Hardy Nature");
      expect(text).not.toContain(stored.trim() ? `${stored.trim()} Nature` : " Nature Nature");
    }

    const text = formatTeamShowdown(
      makeTeam({ ...makePokemon(), nature: null as unknown as string })
    );
    expect(text.split("\n")).toContain("Hardy Nature");
  });

  it("does not fabricate EV or IV lines when the team stores no spreads", () => {
    const text = formatTeamShowdown(
      makeTeam(
        makePokemon({ nature: "speed (+Spe, -SpD)" }),
        makePokemon({ name: "blastoise", ability: "torrent", nickname: "Bubbles", nature: "neutral" })
      )
    );

    expect(text).not.toMatch(/^\s*(EVs?|IVs?)\b/im);
    expect(text).not.toMatch(/\b(EVs?|IVs?)\s*[:=]/);
    expect(text).not.toContain("252");
    expect(text).toBe(
      [
        "Charizard",
        "Ability: Blaze",
        "Level: 50",
        "Naive Nature",
        "- Flamethrower",
        "",
        "Bubbles (Blastoise)",
        "Ability: Torrent",
        "Level: 50",
        "Hardy Nature",
        "- Flamethrower",
      ].join("\n")
    );
  });

  it("does not add EV/IV defaults even when a record carries unknown extra fields", () => {
    const withExtraFields = {
      ...makePokemon({ nature: "special (+SpA, -Atk)" }),
      evs: { hp: 252 },
      ivs: { speed: 31 },
    } as BuiltPokemon;

    const text = formatTeamShowdown(makeTeam(withExtraFields));

    expect(text).not.toMatch(/^\s*(EVs?|IVs?)\b/im);
    expect(text).not.toContain("252");
    expect(text).toContain("Modest Nature");
  });

  it("keeps nickname, ability, level, and the four-move cap unchanged", () => {
    const moves = ["flamethrower", "air-slash", "solar-beam", "roost", "earthquake"].map((name) => ({
      ...sampleMon.moves[0],
      name,
    }));
    const text = formatTeamShowdown(
      makeTeam(makePokemon({ nickname: "Red's Ace", moves, nature: "offense (+Atk, -Def)" }))
    );
    const lines = text.split("\n");

    expect(lines[0]).toBe("Red's Ace (Charizard)");
    expect(lines).toContain("Ability: Blaze");
    expect(lines).toContain("Level: 50");
    expect(lines).toContain("Lonely Nature");
    expect(lines.filter((line) => line.startsWith("- "))).toHaveLength(4);
    expect(text).not.toContain("Earthquake");
  });
});
