// Local <-> Online battle parity test suite.
//
// Ensures the browser-first local battle runtime matches the FastAPI/Python
// online battle contract across:
//   1. Team-size parity (1v1 stays 1v1, 2v2 stays 2v2, ..., never 1v3).
//   2. Gen 5+ damage formula parity (pinned RNG matching src/damage.py &
//      tests/test_correctness.py).
//   3. Status residuals, field environment serialization, forced-switch state
//      machine, and deterministic snapshot round-trip.

import { describe, expect, it } from "vitest";
import { createBattleEngine } from "./battleEngine";
import { calculateDamage, type EngineMove, type EnginePokemon } from "./damage";
import { emptyField } from "./moveEffects";
import { fixedRng } from "./rng";
import { buildDefaultOpponentTeam } from "./teamSetup";
import type { BattleSnapshot } from "../runtime/contracts";
import type { TeamEntryInput } from "../../types";

const PRESETS = [
  { name: "charizard" },
  { name: "squirtle" },
  { name: "bulbasaur" },
  { name: "gengar" },
];

function entryFor(name: string, overrides: Record<string, unknown> = {}): TeamEntryInput {
  return {
    id: `id-${name}`,
    pokemon: {
      name,
      level: 50,
      types: ["normal"],
      ability: "none",
      stats: { hp: 120, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
      max_hp: 120,
      current_hp: 120,
      moves: [
        { name: "tackle", power: 40, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 35, current_pp: 35 },
      ],
      ...overrides,
    } as never,
  };
}

function makeMon(overrides: Partial<EnginePokemon> = {}): EnginePokemon {
  return {
    name: "mon",
    level: 50,
    types: ["fighting"],
    ability: "none",
    stats: { hp: 160, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
    maxHp: 160,
    statStages: {},
    status: null,
    volatileStatuses: {},
    ...overrides,
  };
}

function makeMove(overrides: Partial<EngineMove> = {}): EngineMove {
  return {
    name: "test-move",
    power: 80,
    moveType: "normal",
    damageClass: "physical",
    ...overrides,
  };
}

describe("buildDefaultOpponentTeam (team-size parity)", () => {
  it("matches every player squad size (1v1 through 6v6)", () => {
    for (const size of [1, 2, 3, 4, 5, 6]) {
      const player = Array.from({ length: size }, (_, i) => entryFor(`player-${i}`));
      const opp = buildDefaultOpponentTeam(player, PRESETS, 0, [], (p) => entryFor(p.name));
      expect(opp).toHaveLength(size);
    }
  });

  it("never gives a 1-Pokémon player team 3 opponents", () => {
    const player = [entryFor("pikachu")];
    const opp = buildDefaultOpponentTeam(player, PRESETS, 0, [], (p) => entryFor(p.name));
    expect(opp).toHaveLength(1);
    expect(opp[0].pokemon.name).toBe("charizard");
  });

  it("excludes player species when distinct presets remain", () => {
    const player = [entryFor("charizard")];
    const opp = buildDefaultOpponentTeam(player, PRESETS, 0, [], (p) => entryFor(p.name));
    expect(opp).toHaveLength(1);
    expect(opp[0].pokemon.name).not.toBe("charizard");
  });

  it("honors a user-configured custom opponent team verbatim", () => {
    const player = [entryFor("pikachu")];
    const custom = [entryFor("mewtwo"), entryFor("snorlax")];
    const opp = buildDefaultOpponentTeam(player, PRESETS, 0, custom, (p) => entryFor(p.name));
    expect(opp).toBe(custom);
  });

  it("rotates default opponent selection by startIndex", () => {
    const player = [entryFor("pikachu")];
    const opp0 = buildDefaultOpponentTeam(player, PRESETS, 0, [], (p) => entryFor(p.name));
    const opp2 = buildDefaultOpponentTeam(player, PRESETS, 2, [], (p) => entryFor(p.name));
    expect(opp0[0].pokemon.name).toBe("charizard");
    expect(opp2[0].pokemon.name).toBe("bulbasaur");
  });
});

describe("damage formula parity with Python src/damage.py", () => {
  const pinned = fixedRng({ random: 0.5, uniform: 1.0 });

  it("burn halves physical attack damage but Facade doubles and ignores burn", () => {
    const normalAttacker = makeMon({ status: "burn" });
    const defender = makeMon({ types: ["normal"] });
    const tackle = makeMove({ power: 80, moveType: "normal", damageClass: "physical" });
    // Burned atk = 50 -> floor(22*80*50/100)/50 + 2 = 17 + 2 = 19
    expect(calculateDamage({ attacker: normalAttacker, defender, move: tackle, attackerCurrentHp: 160, rng: pinned })).toBe(19);

    const facade = makeMove({ name: "facade", power: 70, moveType: "normal", damageClass: "physical" });
    // Facade power = 140, full atk = 100 -> floor(22*140*100/100)/50 + 2 = 61 + 2 = 63
    expect(calculateDamage({ attacker: normalAttacker, defender, move: facade, attackerCurrentHp: 160, rng: pinned })).toBe(63);
  });

  it("rain boosts water 1.5x and weakens fire 0.5x; sun does the reverse", () => {
    const attacker = makeMon({ types: ["normal"] }); // no STAB
    const defender = makeMon({ types: ["normal"] });
    const waterMove = makeMove({ moveType: "water", damageClass: "special", power: 80 });
    const fireMove = makeMove({ moveType: "fire", damageClass: "special", power: 80 });

    const rain = emptyField();
    rain.weather = { name: "rain", turns: 5 };
    // base with power 120: floor(22*120/50)+2 = 52+2 = 54
    expect(calculateDamage({ attacker, defender, move: waterMove, attackerCurrentHp: 160, rng: pinned, field: rain })).toBe(54);
    // base with power 40: floor(22*40/50)+2 = 17+2 = 19
    expect(calculateDamage({ attacker, defender, move: fireMove, attackerCurrentHp: 160, rng: pinned, field: rain })).toBe(19);

    const sun = emptyField();
    sun.weather = { name: "sun", turns: 5 };
    expect(calculateDamage({ attacker, defender, move: fireMove, attackerCurrentHp: 160, rng: pinned, field: sun })).toBe(54);
    expect(calculateDamage({ attacker, defender, move: waterMove, attackerCurrentHp: 160, rng: pinned, field: sun })).toBe(19);
  });

  it("Reflect halves physical damage unless critical", () => {
    const attacker = makeMon({ types: ["fighting"] });
    const defender = makeMon({ types: ["normal"] });
    const move = makeMove({ power: 80, moveType: "normal", damageClass: "physical" });
    const field = emptyField();
    field.screens = { reflect: 5 };

    // non-crit: floor(37 * 0.5) = 18
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 160, rng: pinned, field })).toBe(18);
    // crit ignores screen: floor(37 * 1.5) = 55
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 160, rng: pinned, field, critical: true })).toBe(55);
  });

  it("starter abilities (Blaze/Torrent/Overgrow/Swarm) grant 1.5x at <= 1/3 HP", () => {
    const attacker = makeMon({ types: ["fire"], ability: "blaze", maxHp: 150 });
    const defender = makeMon({ types: ["normal"] });
    const move = makeMove({ moveType: "fire", damageClass: "special", power: 80 });
    // above 1/3 HP: floor(37 * 1.5 STAB) = 55
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 51, rng: pinned })).toBe(55);
    // at 1/3 HP (50): floor(37 * 1.5 STAB * 1.5 Blaze) = floor(83.25) = 83
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 50, rng: pinned })).toBe(83);
  });

  it("critical hits ignore negative attacker stages and positive defender stages", () => {
    const attacker = makeMon({ types: ["fighting"], statStages: { attack: -2 } });
    const defender = makeMon({ types: ["normal"], statStages: { defense: 2 } });
    const move = makeMove({ power: 80, moveType: "normal", damageClass: "physical" });
    // ignores both stages -> base 37 * 1.5 crit = 55.5 -> 55
    expect(calculateDamage({ attacker, defender, move, attackerCurrentHp: 160, rng: pinned, critical: true })).toBe(55);
  });
});

describe("battle engine parity & environment serialization", () => {
  it("ends a 1v1 match immediately when the single opponent faints", () => {
    const engine = createBattleEngine(1);
    const snap: BattleSnapshot = {
      battle_id: "parity-1v1",
      status: "waiting_for_action",
      mode: "normal",
      turn_count: 0,
      winner: null,
      player_idx: 0,
      opponent_idx: 0,
      player_team: [
        entryFor("jolteon", {
          types: ["electric"],
          stats: { hp: 160, attack: 60, defense: 80, sp_attack: 160, sp_defense: 100, speed: 160 },
          max_hp: 160,
          current_hp: 160,
          moves: [{ name: "thunderbolt", power: 90, move_type: "electric", damage_class: "special", accuracy: 100, pp: 15, current_pp: 15 }],
        }),
      ],
      opponent_team: [
        entryFor("magikarp", {
          types: ["water"],
          stats: { hp: 40, attack: 20, defense: 30, sp_attack: 20, sp_defense: 30, speed: 30 },
          max_hp: 40,
          current_hp: 40,
          moves: [{ name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 }],
        }),
      ],
      events: [],
      last_sequence: -1,
      environment: {},
    };
    engine.load(snap);
    engine.execute({ kind: "move", moveIndex: 0 });
    const after = engine.snapshot();
    expect(after.opponent_team).toHaveLength(1);
    expect(after.winner).toBe("player");
    expect(after.status).toBe("finished");
  });

  it("serializes and restores active weather/terrain in snapshot().environment", () => {
    const engine = createBattleEngine(5);
    const snap: BattleSnapshot = {
      battle_id: "parity-env",
      status: "waiting_for_action",
      mode: "normal",
      turn_count: 0,
      winner: null,
      player_idx: 0,
      opponent_idx: 0,
      player_team: [
        entryFor("kyogre", {
          types: ["water"],
          stats: { hp: 200, attack: 80, defense: 100, sp_attack: 120, sp_defense: 100, speed: 120 },
          max_hp: 200,
          current_hp: 200,
          moves: [{ name: "rain-dance", power: 0, move_type: "water", damage_class: "status", accuracy: 100, pp: 5, current_pp: 5 }],
        }),
      ],
      opponent_team: [
        entryFor("snorlax", {
          types: ["normal"],
          stats: { hp: 200, attack: 40, defense: 100, sp_attack: 40, sp_defense: 100, speed: 30 },
          max_hp: 200,
          current_hp: 200,
          moves: [{ name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 }],
        }),
      ],
      events: [],
      last_sequence: -1,
      environment: {},
    };
    engine.load(snap);
    engine.execute({ kind: "move", moveIndex: 0 });
    const saved = engine.snapshot();
    const weather = saved.environment?.weather as { name: string; turns: number } | undefined;
    expect(weather?.name).toBe("rain");
    expect(weather?.turns).toBeGreaterThan(0);

    const restored = createBattleEngine(5);
    restored.load(saved);
    const restoredWeather = restored.snapshot().environment?.weather as { name: string; turns: number } | undefined;
    expect(restoredWeather).toEqual(weather);
  });

  it("applies poison residual damage as 1/8 max HP (matching test_correctness.py)", () => {
    const engine = createBattleEngine(2);
    engine.load({
      battle_id: "parity-poison",
      status: "waiting_for_action",
      mode: "normal",
      turn_count: 0,
      winner: null,
      player_idx: 0,
      opponent_idx: 0,
      player_team: [
        entryFor("bulbasaur", {
          types: ["grass"],
          status: "poison",
          max_hp: 160,
          current_hp: 160,
          stats: { hp: 160, attack: 40, defense: 100, sp_attack: 40, sp_defense: 100, speed: 100 },
          moves: [{ name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 }],
        }),
      ],
      opponent_team: [
        entryFor("snorlax", {
          types: ["normal"],
          max_hp: 160,
          current_hp: 160,
          stats: { hp: 160, attack: 40, defense: 100, sp_attack: 40, sp_defense: 100, speed: 50 },
          moves: [{ name: "splash", power: 0, move_type: "normal", damage_class: "status", accuracy: 100, pp: 40, current_pp: 40 }],
        }),
      ],
      events: [],
      last_sequence: -1,
    });
    const events = engine.execute({ kind: "move", moveIndex: 0 });
    const poisonDmg = events.find((e) => e.type === "status_damage" && e.status === "poison");
    expect(poisonDmg?.amount).toBe(20); // 160 / 8
  });

  it("rejects move commands while waiting_for_switch until a legal switch happens", () => {
    const engine = createBattleEngine(7);
    engine.load({
      battle_id: "parity-forced-switch",
      status: "waiting_for_action",
      mode: "normal",
      turn_count: 0,
      winner: null,
      player_idx: 0,
      opponent_idx: 0,
      player_team: [
        entryFor("caterpie", {
          max_hp: 10,
          current_hp: 10,
          stats: { hp: 10, attack: 10, defense: 10, sp_attack: 10, sp_defense: 10, speed: 10 },
          moves: [{ name: "tackle", power: 10, move_type: "normal", damage_class: "physical", accuracy: 100, pp: 35, current_pp: 35 }],
        }),
        entryFor("snorlax", {
          max_hp: 200,
          current_hp: 200,
          stats: { hp: 200, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 50 },
        }),
      ],
      opponent_team: [
        entryFor("machamp", {
          types: ["fighting"],
          max_hp: 200,
          current_hp: 200,
          stats: { hp: 200, attack: 150, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
          moves: [{ name: "brick-break", power: 75, move_type: "fighting", damage_class: "physical", accuracy: 100, pp: 15, current_pp: 15 }],
        }),
      ],
      events: [],
      last_sequence: -1,
    });
    engine.execute({ kind: "move", moveIndex: 0 });
    expect(engine.snapshot().status).toBe("waiting_for_switch");
    expect(engine.execute({ kind: "move", moveIndex: 0 })).toEqual([]);
    const switchEvents = engine.execute({ kind: "switch", targetIndex: 1 });
    expect(switchEvents.some((e) => e.type === "switch_in")).toBe(true);
    expect(engine.snapshot().status).toBe("waiting_for_action");
    expect(engine.snapshot().player_idx).toBe(1);
  });
});
