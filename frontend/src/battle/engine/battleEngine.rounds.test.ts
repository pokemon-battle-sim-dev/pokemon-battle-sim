// Behavioral tests for the browser battle engine's turn settlement, action
// ordering, switching, end-of-turn effects, hazards, protection moves,
// statuses, item-like mechanics and snapshot determinism.
//
// Only the public BattleEngine API (load / execute / snapshot / setOpponentMovePicker
// / setAiDifficulty) is exercised.

import { describe, it, expect, vi } from "vitest";
import { createBattleEngine } from "./battleEngine";
import type { BattleSnapshot, PlayerCommand } from "../runtime/contracts";
import type { BattleEvent, TeamEntryInput } from "../../types";

type RawMove = Record<string, unknown>;
type RawMon = Record<string, unknown>;

const STATS = { hp: 200, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 };

function move(name: string, overrides: RawMove = {}): RawMove {
  return { name, power: 0, accuracy: 100, pp: 15, move_type: "normal", damage_class: "status", ...overrides };
}

function tackle(overrides: RawMove = {}): RawMove {
  return move("tackle", { power: 40, damage_class: "physical", move_type: "normal", ...overrides });
}

function splash(): RawMove {
  return move("splash");
}

function mon(name: string, overrides: RawMon = {}): RawMon {
  return {
    name,
    level: 50,
    types: ["normal"],
    ability: "none",
    stats: { ...STATS },
    max_hp: 200,
    moves: [splash()],
    ...overrides,
  };
}

function team(...mons: RawMon[]): TeamEntryInput[] {
  return mons.map((pokemon, index) => ({ id: `mon-${index}`, pokemon: pokemon as never }));
}

function snap(
  options: { player?: RawMon[]; opponent?: RawMon[]; environment?: Record<string, unknown> } & Partial<BattleSnapshot> = {}
): BattleSnapshot {
  const { player = [mon("pikachu")], opponent = [mon("caterpie")], environment, ...rest } = options;
  return {
    battle_id: "b-test",
    status: "waiting_for_action",
    mode: "normal",
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: team(...player),
    opponent_team: team(...opponent),
    events: [],
    last_sequence: -1,
    ...(environment ? { environment } : {}),
    ...rest,
  };
}

function engineFor(snapshot: BattleSnapshot, seed = 1) {
  const engine = createBattleEngine(seed);
  engine.load(snapshot);
  return engine;
}

function active(s: BattleSnapshot, side: "player" | "opponent" = "player"): Record<string, unknown> {
  const teamList = side === "player" ? s.player_team : s.opponent_team;
  const idx = side === "player" ? s.player_idx : s.opponent_idx;
  return teamList[idx].pokemon as unknown as Record<string, unknown>;
}

function monAt(s: BattleSnapshot, side: "player" | "opponent", index: number): Record<string, unknown> {
  const teamList = side === "player" ? s.player_team : s.opponent_team;
  return teamList[index].pokemon as unknown as Record<string, unknown>;
}

function hp(s: BattleSnapshot, side: "player" | "opponent" = "player"): number {
  return active(s, side).current_hp as number;
}

function stages(s: BattleSnapshot, side: "player" | "opponent" = "player"): Record<string, number> {
  return (active(s, side).stat_stages as Record<string, number> | null) ?? {};
}

function volatiles(s: BattleSnapshot, side: "player" | "opponent" = "player"): Record<string, number> {
  return (active(s, side).volatile_statuses as Record<string, number> | null) ?? {};
}

function currentPp(s: BattleSnapshot, side: "player" | "opponent", moveIndex: number): number {
  const moves = active(s, side).moves as Array<Record<string, unknown>>;
  return moves[moveIndex].current_pp as number;
}

function byType(events: BattleEvent[], type: string, extra: Partial<BattleEvent> = {}): BattleEvent[] {
  return events.filter((e) => {
    if (e.type !== type) return false;
    return Object.entries(extra).every(([key, value]) => (e as unknown as Record<string, unknown>)[key] === value);
  });
}

/** Execute one command and return only the events newly produced by it. */
function runNew(engine: ReturnType<typeof createBattleEngine>, command: PlayerCommand): BattleEvent[] {
  const before = engine.snapshot().events.length;
  return engine.execute(command).slice(before);
}

function moveCmd(moveIndex = 0): PlayerCommand {
  return { kind: "move", moveIndex };
}

function switchCmd(targetIndex: number): PlayerCommand {
  return { kind: "switch", targetIndex };
}

describe("turn order and basic settlement", () => {
  it("lets the faster Pokemon move first, decrements both PP and closes the turn with turn_end", () => {
    const engine = engineFor(
      snap({
        player: [mon("pikachu", { stats: { ...STATS, speed: 120 }, moves: [tackle({ current_pp: 15 })] })],
        opponent: [mon("slowpoke", { stats: { ...STATS, speed: 40 }, moves: [tackle({ current_pp: 15 })] })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const first = engine.snapshot();
    expect(first.status).toBe("waiting_for_action");
    expect(first.turn_count).toBe(1);
    expect(byType(events, "move_hit").map((e) => [e.actor, e.move])).toEqual([
      ["player", "tackle"],
      ["opponent", "tackle"],
    ]);
    expect(events.map((e) => e.sequence)).toEqual(events.map((_, i) => i));
    expect(events.every((e) => e.turn === 1)).toBe(true);
    expect(events[events.length - 1].type).toBe("turn_end");
    expect(events[events.length - 1].text).toBe("Turn 1 ended.");
    expect(currentPp(first, "player", 0)).toBe(14);
    expect(currentPp(first, "opponent", 0)).toBe(14);
    expect(hp(first, "player")).toBeLessThan(200);
    expect(hp(first, "opponent")).toBeLessThan(200);

    const secondEvents = runNew(engine, moveCmd(0));
    const second = engine.snapshot();
    expect(second.turn_count).toBe(2);
    expect(secondEvents.every((e) => e.turn === 2 && e.sequence >= events.length)).toBe(true);
    expect(secondEvents[secondEvents.length - 1].type).toBe("turn_end");
    expect(secondEvents[secondEvents.length - 1].text).toBe("Turn 2 ended.");
    expect(currentPp(second, "player", 0)).toBe(13);
    expect(currentPp(second, "opponent", 0)).toBe(13);
  });

  it("lets a lower-priority move act first when its priority is higher, despite lower speed", () => {
    const engine = engineFor(
      snap({
        player: [mon("fast", { stats: { ...STATS, speed: 200 }, moves: [tackle()] })],
        opponent: [mon("slow", { stats: { ...STATS, speed: 20 }, moves: [move("quick-attack", { power: 40, damage_class: "physical", priority: 1 })] })],
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "move_hit").map((e) => e.actor)).toEqual(["opponent", "player"]);
  });

  it("makes negative-priority moves act last even for a faster user", () => {
    const engine = engineFor(
      snap({
        player: [mon("fast", { stats: { ...STATS, speed: 200 }, moves: [move("dragon-tail", { power: 40, damage_class: "physical", priority: -1 })] })],
        opponent: [mon("slow", { stats: { ...STATS, speed: 20 }, moves: [tackle()] })],
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "move_hit").map((e) => [e.actor, e.move])).toEqual([
      ["opponent", "tackle"],
      ["player", "dragon-tail"],
    ]);
  });

  it("reverses speed order inside Trick Room and counts the room down", () => {
    const engine = engineFor(
      snap({
        player: [mon("slow", { stats: { ...STATS, speed: 40 }, moves: [tackle()] })],
        opponent: [mon("fast", { stats: { ...STATS, speed: 200 }, moves: [tackle()] })],
        environment: { "trick-room": 5 },
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "move_hit").map((e) => e.actor)).toEqual(["player", "opponent"]);
    expect(engine.snapshot().environment?.["trick-room"]).toBe(4);

    const secondEvents = runNew(engine, moveCmd(0));
    expect(byType(secondEvents, "move_hit").map((e) => e.actor)).toEqual(["player", "opponent"]);
    expect(engine.snapshot().environment?.["trick-room"]).toBe(3);
  });

  it("counts Tailwind down at end of turn while the faster side still moves first", () => {
    const engine = engineFor(
      snap({
        player: [mon("tailwinded", { stats: { ...STATS, speed: 50 }, moves: [tackle()] })],
        opponent: [mon("faster", { stats: { ...STATS, speed: 80 }, moves: [tackle()] })],
        environment: { tailwind: 3 },
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "move_hit").map((e) => e.actor)).toEqual(["opponent", "player"]);
    expect(engine.snapshot().environment?.tailwind).toBe(2);
  });

  it("halves a paralyzed Pokemon's effective speed for ordering", () => {
    const engine = engineFor(
      snap({
        player: [mon("paralyzed", { stats: { ...STATS, speed: 120 }, moves: [tackle()] })],
        opponent: [mon("rival", { stats: { ...STATS, speed: 100 }, moves: [tackle()] })],
      })
    );
    // Inject paralysis through the raw snapshot entry (current status is preserved on load).
    const raw = engine.snapshot();
    (monAt(raw, "player", 0) as Record<string, unknown>).status = "paralysis";
    const restored = engineFor(raw, 5);
    const events = restored.execute(moveCmd(0));
    const hits = byType(events, "move_hit");
    expect(hits[0].actor).toBe("opponent");
    // Effective speed is 60, so the player only moves if not fully paralyzed.
    for (const hit of hits.slice(1)) expect(hit.actor).toBe("player");
  });
});

describe("switching and battle lifecycle", () => {
  it("rejects invalid switches without consuming the turn", () => {
    const engine = engineFor(
      snap({
        player: [mon("lead"), mon("fainted", { current_hp: 0 })],
        opponent: [mon("foe")],
      })
    );
    expect(engine.execute(switchCmd(0))).toEqual([]);
    expect(engine.execute(switchCmd(5))).toEqual([]);
    expect(engine.execute(switchCmd(-1))).toEqual([]);
    expect(engine.execute(switchCmd(1))).toEqual([]);
    const s = engine.snapshot();
    expect(s.turn_count).toBe(0);
    expect(s.status).toBe("waiting_for_action");
    expect(s.events).toEqual([]);
    expect(s.player_idx).toBe(0);
  });

  it("makes a manual switch consume the turn and lets the opponent hit the incoming Pokemon", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("lead", { stats: { ...STATS, speed: 100 } }),
          mon("reserve", { max_hp: 300, stats: { ...STATS, hp: 300, speed: 50 }, current_hp: 300 }),
        ],
        opponent: [mon("foe", { stats: { ...STATS, speed: 50 }, moves: [tackle()] })],
      })
    );
    const events = runNew(engine, switchCmd(1));
    expect(events.map((e) => e.type)).toEqual(["switch_out", "switch_in", "move_hit", "damage", "turn_end"]);
    expect(events[0]).toMatchObject({ actor: "player", name_player: "lead" });
    expect(events[1]).toMatchObject({ actor: "player", name_player: "reserve" });
    expect(events[2]).toMatchObject({ actor: "opponent", target: "player", move: "tackle" });
    const s = engine.snapshot();
    expect(s.turn_count).toBe(1);
    expect(s.player_idx).toBe(1);
    expect(s.status).toBe("waiting_for_action");
    expect(hp(s, "player")).toBeLessThan(300);
    expect(hp(s, "opponent")).toBe(200);
  });

  it("enters waiting_for_switch when the active faints with a healthy reserve, then accepts only a valid switch", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("weak", { max_hp: 100, current_hp: 5, stats: { ...STATS, hp: 100, speed: 100 } }),
          mon("healthy", { max_hp: 200, current_hp: 200 }),
        ],
        opponent: [
          mon("bruiser", {
            stats: { ...STATS, speed: 150, attack: 200 },
            moves: [tackle({ power: 20 })],
          }),
        ],
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "faint").map((e) => e.actor)).toEqual(["player"]);
    const frozen = engine.snapshot();
    expect(frozen.status).toBe("waiting_for_switch");
    expect(frozen.turn_count).toBe(1);
    expect(frozen.winner).toBeNull();
    expect(hp(frozen, "player")).toBe(0);
    const tail = events[events.length - 1];
    expect(tail.type).toBe("turn_end");
    expect(tail.text).toBe("Choose a Pokémon to send out!");

    // Moves and invalid switch targets are rejected while a replacement is required.
    expect(engine.execute(moveCmd(0))).toEqual([]);
    expect(engine.execute(switchCmd(0))).toEqual([]);
    expect(engine.execute(switchCmd(99))).toEqual([]);
    expect(engine.snapshot()).toEqual(frozen);

    const switchEvents = runNew(engine, switchCmd(1));
    expect(switchEvents.map((e) => e.type)).toEqual(["switch_out", "switch_in"]);
    expect(switchEvents[1]).toMatchObject({ actor: "player", name_player: "healthy" });
    const after = engine.snapshot();
    expect(after.status).toBe("waiting_for_action");
    expect(after.player_idx).toBe(1);
    expect(after.turn_count).toBe(1);
    expect(hp(after, "player")).toBe(200);

    const nextTurn = runNew(engine, moveCmd(0));
    expect(engine.snapshot().turn_count).toBe(2);
    expect(byType(nextTurn, "move_hit").map((e) => e.actor)).toContain("opponent");
    expect(nextTurn[nextTurn.length - 1].type).toBe("turn_end");
  });

  it("auto-switches the opponent's next healthy reserve after a faint, and that reserve does not act that turn", () => {
    const engine = engineFor(
      snap({
        player: [mon("attacker", { stats: { ...STATS, speed: 150 }, moves: [tackle({ power: 120 })] })],
        opponent: [
          mon("first", { max_hp: 30, current_hp: 10, stats: { ...STATS, hp: 30, speed: 10 } }),
          mon("second", { max_hp: 300, current_hp: 300, stats: { ...STATS, hp: 300, speed: 200 }, moves: [tackle()] }),
        ],
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(events.map((e) => e.type)).toEqual(["move_hit", "damage", "faint", "switch_out", "switch_in", "turn_end"]);
    expect(events[2]).toMatchObject({ type: "faint", actor: "opponent" });
    expect(events[3]).toMatchObject({ type: "switch_out", actor: "opponent", name_opponent: "first" });
    expect(events[4]).toMatchObject({ type: "switch_in", actor: "opponent", name_opponent: "second" });
    const s = engine.snapshot();
    expect(s.opponent_idx).toBe(1);
    expect(s.status).toBe("waiting_for_action");
    expect(s.winner).toBeNull();
    expect(hp(s, "opponent")).toBe(300);
    expect(byType(events, "move_hit").map((e) => e.actor)).toEqual(["player"]);
  });

  it("finishes the battle with an opponent win when the player's last Pokemon faints", () => {
    const engine = engineFor(
      snap({
        player: [mon("weakling", { max_hp: 100, current_hp: 10, stats: { ...STATS, hp: 100, speed: 10 } })],
        opponent: [mon("champion", { stats: { ...STATS, speed: 100 }, moves: [tackle({ power: 100 })] })],
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "faint").map((e) => e.actor)).toEqual(["player"]);
    const end = events[events.length - 1];
    expect(end.type).toBe("battle_end");
    expect(end.text).toBe("champion wins!");
    const s = engine.snapshot();
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("opponent");
    expect(s.turn_count).toBe(1);
    expect(engine.execute(moveCmd(0))).toEqual([]);
    expect(engine.snapshot()).toEqual(s);
  });

  it("finishes with a player win when the last opponent faints, ignoring a reserve already at 0 HP", () => {
    const engine = engineFor(
      snap({
        player: [mon("pikachu", { stats: { ...STATS, speed: 150 }, moves: [tackle({ power: 120 })] })],
        opponent: [
          mon("first", { max_hp: 50, current_hp: 1, stats: { ...STATS, hp: 50, speed: 10 } }),
          mon("already-down", { current_hp: 0 }),
        ],
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "faint").map((e) => e.actor)).toEqual(["opponent"]);
    expect(byType(events, "switch_in")).toEqual([]);
    const end = events[events.length - 1];
    expect(end.type).toBe("battle_end");
    expect(end.text).toBe("pikachu wins!");
    const s = engine.snapshot();
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("player");
    expect(engine.execute(moveCmd(0))).toEqual([]);
  });
});

describe("move selection and PP fallback", () => {
  it("falls back to the first usable move when the chosen slot is out of PP or out of range", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("fallback", {
            stats: { ...STATS, speed: 150 },
            moves: [
              tackle({ current_pp: 0 }),
              move("ember", { power: 40, move_type: "fire", damage_class: "special", current_pp: 5 }),
            ],
          }),
        ],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
      })
    );
    const first = engine.execute(moveCmd(0));
    expect(byType(first, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["ember"]);
    let s = engine.snapshot();
    expect(currentPp(s, "player", 0)).toBe(0);
    expect(currentPp(s, "player", 1)).toBe(4);

    const second = runNew(engine, moveCmd(99));
    expect(byType(second, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["ember"]);
    s = engine.snapshot();
    expect(currentPp(s, "player", 1)).toBe(3);

    const third = runNew(engine, moveCmd(-1));
    expect(byType(third, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["ember"]);
    expect(currentPp(engine.snapshot(), "player", 1)).toBe(2);
  });

  it("uses Struggle with recoil when every move is out of PP", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("exhausted", {
            stats: { ...STATS, speed: 150 },
            moves: [tackle({ current_pp: 0 }), move("ember", { power: 40, move_type: "fire", damage_class: "special", current_pp: 0 })],
          }),
        ],
        opponent: [mon("wall", { max_hp: 600, current_hp: 600, stats: { ...STATS, hp: 600, speed: 10 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const hits = byType(events, "move_hit", { actor: "player" });
    expect(hits.map((e) => e.move)).toEqual(["struggle"]);
    const toOpponent = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(toOpponent).toHaveLength(1);
    expect(toOpponent[0].amount).toBeGreaterThan(0);
    const recoil = byType(events, "damage", { target: "player" });
    expect(recoil).toHaveLength(1);
    expect(recoil[0].text).toContain("recoil");
    expect(recoil[0].amount).toBe(Math.floor(toOpponent[0].amount! / 4));
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(200 - recoil[0].amount!);
    expect(hp(s, "opponent")).toBe(600 - toOpponent[0].amount!);
    expect(currentPp(s, "player", 0)).toBe(0);
    expect(currentPp(s, "player", 1)).toBe(0);
  });
});

describe("end-of-turn residual effects and weather", () => {
  it("poison chips 1/8 max HP at end of turn", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("snorlax", {
            status: "poison",
            max_hp: 160,
            stats: { ...STATS, hp: 160, speed: 10 },
            current_hp: 160,
          }),
        ],
        opponent: [mon("chansey", { max_hp: 200, stats: { ...STATS, hp: 200, speed: 100 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const chip = byType(events, "status_damage");
    expect(chip).toHaveLength(1);
    expect(chip[0]).toMatchObject({ target: "player", status: "poison", amount: 20 });
    expect(chip[0].text).toContain("hurt by poison");
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(140);
    expect(hp(s, "opponent")).toBe(200);
    expect(active(s, "player").status).toBe("poison");
    expect(events[events.length - 1].type).toBe("turn_end");
  });

  it("Leech Seed drains 1/8 max HP, heals the seeder and persists between turns", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("drainer", {
            types: ["grass"],
            max_hp: 200,
            current_hp: 120,
            stats: { ...STATS, speed: 150 },
            moves: [move("leech-seed", { move_type: "grass" }), splash()],
          }),
        ],
        opponent: [
          mon("victim", { max_hp: 160, stats: { ...STATS, hp: 160, speed: 10 }, current_hp: 160 }),
        ],
      })
    );
    const first = engine.execute(moveCmd(0));
    expect(byType(first, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["leech-seed"]);
    const drain = byType(first, "status_damage");
    expect(drain).toHaveLength(1);
    expect(drain[0]).toMatchObject({ target: "opponent", status: "leech-seed", amount: 20 });
    expect(drain[0].text).toBe("victim lost 20 HP to Leech Seed.");
    const heal = byType(first, "heal");
    expect(heal).toHaveLength(1);
    expect(heal[0]).toMatchObject({ target: "player", amount: 20 });
    let s = engine.snapshot();
    expect(hp(s, "player")).toBe(140);
    expect(hp(s, "opponent")).toBe(140);
    expect(volatiles(s, "opponent")["leech-seed"]).toBe(1);

    const second = runNew(engine, moveCmd(1));
    expect(byType(second, "status_damage", { status: "leech-seed" })).toHaveLength(1);
    expect(byType(second, "heal", { target: "player" })[0].amount).toBe(20);
    s = engine.snapshot();
    expect(hp(s, "player")).toBe(160);
    expect(hp(s, "opponent")).toBe(120);
    expect(volatiles(s, "opponent")["leech-seed"]).toBe(1);
  });

  it("caps Leech Seed healing at the seeder's missing HP", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("almost-full", {
            types: ["grass"],
            max_hp: 200,
            current_hp: 195,
            stats: { ...STATS, speed: 150 },
            moves: [move("leech-seed", { move_type: "grass" })],
          }),
        ],
        opponent: [mon("victim", { max_hp: 160, stats: { ...STATS, hp: 160, speed: 10 }, current_hp: 160 })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const heal = byType(events, "heal");
    expect(heal).toHaveLength(1);
    expect(heal[0].amount).toBe(5);
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(200);
    expect(hp(s, "opponent")).toBe(140);
  });

  it("Grass types are immune to Leech Seed", () => {
    const engine = engineFor(
      snap({
        player: [mon("seeder", { types: ["grass"], stats: { ...STATS, speed: 150 }, moves: [move("leech-seed", { move_type: "grass" })] })],
        opponent: [mon("tangela", { types: ["grass"], max_hp: 160, stats: { ...STATS, hp: 160, speed: 10 }, current_hp: 160 })],
      })
    );
    const events = engine.execute(moveCmd(0));
    expect(byType(events, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["leech-seed"]);
    expect(byType(events, "status_damage", { status: "leech-seed" })).toEqual([]);
    expect(byType(events, "heal")).toEqual([]);
    const s = engine.snapshot();
    expect(volatiles(s, "opponent")["leech-seed"]).toBeUndefined();
    expect(hp(s, "opponent")).toBe(160);
  });

  it.each([
    ["rock", 0],
    ["ground", 0],
    ["steel", 0],
  ] as const)("sandstorm does not chip %s types", (type, expectedChip) => {
    const engine = engineFor(
      snap({
        player: [mon("snorlax", { max_hp: 160, current_hp: 160, stats: { ...STATS, hp: 160, speed: 10 } })],
        opponent: [mon("immune", { types: [type], max_hp: 200, current_hp: 200, stats: { ...STATS, hp: 200, speed: 100 } })],
        environment: { weather: { name: "sandstorm", turns: 3 } },
      })
    );
    const events = engine.execute(moveCmd(0));
    const chip = byType(events, "status_damage");
    expect(chip.map((e) => e.target)).toEqual(["player"]);
    expect(chip[0]).toMatchObject({ status: "sandstorm", amount: 10 });
    expect(hp(engine.snapshot(), "opponent")).toBe(200);
    expect(expectedChip).toBe(0);
  });

  it("sandstorm chips 1/16 for others, decrements turns and clears when expired", () => {
    const build = (turns: number) =>
      engineFor(
        snap({
          player: [mon("snorlax", { max_hp: 160, current_hp: 160, stats: { ...STATS, hp: 160, speed: 10 } })],
          opponent: [mon("tyranitar", { types: ["rock", "dark"], max_hp: 200, current_hp: 200, stats: { ...STATS, hp: 200, speed: 100 } })],
          environment: { weather: { name: "sandstorm", turns } },
        })
      );
    const oneTurn = build(1);
    oneTurn.execute(moveCmd(0));
    let s = oneTurn.snapshot();
    expect(hp(s, "player")).toBe(150);
    expect(hp(s, "opponent")).toBe(200);
    expect(s.environment?.weather).toBeUndefined();

    const twoTurns = build(2);
    twoTurns.execute(moveCmd(0));
    s = twoTurns.snapshot();
    expect(hp(s, "player")).toBe(150);
    expect(s.environment?.weather).toEqual({ name: "sandstorm", turns: 1 });
  });

  it("hail chips non-Ice types 1/16 and leaves Ice types untouched", () => {
    const engine = engineFor(
      snap({
        player: [mon("dragonite", { types: ["dragon", "flying"], max_hp: 160, current_hp: 160, stats: { ...STATS, hp: 160, speed: 10 } })],
        opponent: [mon("glalie", { types: ["ice"], max_hp: 200, current_hp: 200, stats: { ...STATS, hp: 200, speed: 100 } })],
        environment: { weather: { name: "hail", turns: 3 } },
      })
    );
    const events = engine.execute(moveCmd(0));
    const chip = byType(events, "status_damage");
    expect(chip).toHaveLength(1);
    expect(chip[0]).toMatchObject({ target: "player", status: "hail", amount: 10 });
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(150);
    expect(hp(s, "opponent")).toBe(200);
    expect(s.environment?.weather).toEqual({ name: "hail", turns: 2 });
  });

  it("Grassy Terrain heals grounded Pokemon 1/16 max HP and skips Flying types", () => {
    const engine = engineFor(
      snap({
        player: [mon("grounded", { max_hp: 200, current_hp: 100, stats: { ...STATS, hp: 200, speed: 10 } })],
        opponent: [
          mon("pidgeot", { types: ["normal", "flying"], max_hp: 200, current_hp: 100, stats: { ...STATS, hp: 200, speed: 100 } }),
        ],
        environment: { terrain: { name: "grassy", turns: 2 } },
      })
    );
    const events = engine.execute(moveCmd(0));
    const heal = byType(events, "heal");
    expect(heal).toHaveLength(1);
    expect(heal[0]).toMatchObject({ target: "player", amount: 12 });
    expect(heal[0].text).toBe("grounded restored 12 HP from Grassy Terrain.");
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(112);
    expect(hp(s, "opponent")).toBe(100);
    expect(s.environment?.terrain).toEqual({ name: "grassy", turns: 1 });
  });
});

describe("Protect-like moves", () => {
  function protectedScenario(volatiles: Record<string, number>, attacker: RawMon = {}) {
    const engine = engineFor(
      snap({
        player: [
          mon("attacker", {
            stats: { ...STATS, speed: 150 },
            max_hp: 200,
            current_hp: 200,
            moves: [tackle({ power: 60 })],
            ...attacker,
          }),
        ],
        opponent: [
          mon("turtler", {
            speed: 10,
            max_hp: 400,
            current_hp: 400,
            stats: { ...STATS, hp: 400, speed: 10 },
            moves: [splash()],
            volatile_statuses: volatiles,
          }),
        ],
      })
    );
    const events = engine.execute(moveCmd(0));
    return { engine, events };
  }

  it("Protect blocks damaging moves for the turn and wears off at end of turn", () => {
    const { engine, events } = protectedScenario({ protected: 1 });
    const failed = byType(events, "move_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ actor: "player", move: "tackle" });
    expect(failed[0].text).toBe("turtler protected itself!");
    expect(byType(events, "damage")).toEqual([]);
    const s = engine.snapshot();
    expect(hp(s, "opponent")).toBe(400);
    expect(hp(s, "player")).toBe(200);
    expect(volatiles(s, "opponent").protected).toBeUndefined();
  });

  it("Feint bypasses Protect and strips Protect-like volatiles before dealing damage", () => {
    const { engine, events } = protectedScenario(
      { protected: 1, "kings-shield": 1 },
      { moves: [move("feint", { power: 50, damage_class: "physical", move_type: "normal" })] }
    );
    expect(byType(events, "move_failed")).toEqual([]);
    const damage = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(damage).toHaveLength(1);
    expect(damage[0].amount).toBeGreaterThan(0);
    const s = engine.snapshot();
    expect(hp(s, "opponent")).toBe(400 - damage[0].amount!);
    expect(volatiles(s, "opponent").protected).toBeUndefined();
    expect(volatiles(s, "opponent")["kings-shield"]).toBeUndefined();
  });

  it("Spiky Shield chips a contacting attacker for 1/8 max HP", () => {
    const { engine, events } = protectedScenario({ protected: 1, "spiky-shield": 1 });
    expect(byType(events, "move_failed")).toHaveLength(1);
    const damage = byType(events, "damage");
    expect(damage).toHaveLength(1);
    expect(damage[0]).toMatchObject({ target: "player", amount: 25 });
    expect(damage[0].text).toBe("attacker was hurt by Spiky Shield!");
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(175);
    expect(hp(s, "opponent")).toBe(400);
    expect(byType(events, "stat_change")).toEqual([]);
  });

  it.each([
    ["kings-shield", "attack", -1],
    ["obstruct", "defense", -2],
    ["silk-trap", "speed", -1],
  ] as const)("%s lowers the attacker's %s by %s after blocking", (shield, stat, delta) => {
    const { engine, events } = protectedScenario({ protected: 1, [shield]: 1 });
    expect(byType(events, "move_failed")).toHaveLength(1);
    const changes = byType(events, "stat_change");
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ target: "player", stat, delta, move: "tackle" });
    const s = engine.snapshot();
    expect(stages(s, "player")[stat]).toBe(delta);
    expect(hp(s, "player")).toBe(200);
    expect(hp(s, "opponent")).toBe(400);
  });

  it("Baneful Bunker poisons the attacker, who then takes burn-free poison chip", () => {
    const { engine, events } = protectedScenario({ protected: 1, "baneful-bunker": 1 });
    const applied = byType(events, "status_apply");
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({ target: "player", status: "poison" });
    const chip = byType(events, "status_damage");
    expect(chip).toHaveLength(1);
    expect(chip[0]).toMatchObject({ target: "player", status: "poison", amount: 25 });
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(175);
    expect(active(s, "player").status).toBe("poison");
  });

  it("Burning Bulwark burns a non-Fire attacker but Fire types are immune", () => {
    const normal = protectedScenario({ protected: 1, "burning-bulwark": 1 });
    const applied = byType(normal.events, "status_apply");
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({ target: "player", status: "burn" });
    const chip = byType(normal.events, "status_damage");
    expect(chip).toHaveLength(1);
    expect(chip[0]).toMatchObject({ target: "player", status: "burn", amount: 12 });
    expect(hp(normal.engine.snapshot(), "player")).toBe(188);

    const fire = protectedScenario({ protected: 1, "burning-bulwark": 1 }, { types: ["fire"] });
    expect(byType(fire.events, "status_apply")).toEqual([]);
    expect(byType(fire.events, "status_damage")).toEqual([]);
    expect(hp(fire.engine.snapshot(), "player")).toBe(200);
  });

  it("status moves are not blocked by Protect", () => {
    const { engine, events } = protectedScenario(
      { protected: 1 },
      { moves: [move("swords-dance", { stat_changes: { attack: 2 }, stat_change_target: "user" })] }
    );
    expect(byType(events, "move_failed")).toEqual([]);
    const changes = byType(events, "stat_change");
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ target: "player", stat: "attack", delta: 2 });
    const s = engine.snapshot();
    expect(stages(s, "player").attack).toBe(2);
    expect(volatiles(s, "opponent").protected).toBeUndefined();
  });

  it("lethal Spiky Shield recoil faints the attacker and awards the battle to the defender", () => {
    const { engine, events } = protectedScenario(
      { protected: 1, "spiky-shield": 1 },
      { max_hp: 200, current_hp: 20, stats: { ...STATS, speed: 150 } }
    );
    const damage = byType(events, "damage");
    expect(damage).toHaveLength(1);
    expect(damage[0]).toMatchObject({ target: "player", amount: 20 });
    expect(byType(events, "faint").map((e) => e.actor)).toEqual(["player"]);
    const end = events[events.length - 1];
    expect(end.type).toBe("battle_end");
    expect(end.text).toBe("turtler wins!");
    const s = engine.snapshot();
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("opponent");
    expect(hp(s, "player")).toBe(0);
  });
});

describe("stat stages and secondary stat changes", () => {
  it("Swords Dance raises Attack by 2 and the stage is capped at +6", () => {
    const build = (initialStages: Record<string, number>) =>
      engineFor(
        snap({
          player: [
            mon("swordsman", {
              stats: { ...STATS, speed: 150 },
              stat_stages: initialStages,
              moves: [move("swords-dance", { stat_changes: { attack: 2 }, stat_change_target: "user" })],
            }),
          ],
          opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
        })
      );

    const fresh = build({});
    const first = fresh.execute(moveCmd(0));
    const changes = byType(first, "stat_change");
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ target: "player", stat: "attack", delta: 2 });
    expect(changes[0].text).toBe("swordsman's attack rose (0 -> 2).");
    expect(stages(fresh.snapshot(), "player").attack).toBe(2);

    const clamped = build({ attack: 5 });
    const boost = clamped.execute(moveCmd(0));
    const boostChanges = byType(boost, "stat_change");
    expect(boostChanges).toHaveLength(1);
    expect(boostChanges[0]).toMatchObject({ stat: "attack", delta: 1 });
    expect(boostChanges[0].text).toBe("swordsman's attack rose (5 -> 6).");
    const second = runNew(clamped, moveCmd(0));
    expect(byType(second, "stat_change")).toEqual([]);
    expect(stages(clamped.snapshot(), "player").attack).toBe(6);
  });

  it("Simple doubles stat changes and still respects the +-6 clamp", () => {
    const howl = move("howl", { stat_changes: { attack: 1 }, stat_change_target: "user" });
    const fresh = engineFor(
      snap({
        player: [mon("simpleton", { ability: "simple", stats: { ...STATS, speed: 150 }, moves: [howl] })],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
      })
    );
    const events = fresh.execute(moveCmd(0));
    expect(byType(events, "stat_change")[0]).toMatchObject({ stat: "attack", delta: 2 });
    expect(stages(fresh.snapshot(), "player").attack).toBe(2);

    const capped = engineFor(
      snap({
        player: [
          mon("simpleton", {
            ability: "Simple",
            stats: { ...STATS, speed: 150 },
            stat_stages: { attack: 5 },
            moves: [howl],
          }),
        ],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
      })
    );
    const cappedEvents = capped.execute(moveCmd(0));
    expect(byType(cappedEvents, "stat_change")[0]).toMatchObject({ stat: "attack", delta: 1 });
    expect(stages(capped.snapshot(), "player").attack).toBe(6);
  });

  it("a status stat-change with no explicit target picks the user for boosts and the defender for drops", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("ancient", {
            stats: { ...STATS, speed: 150 },
            moves: [
              move("ancient-power", { stat_changes: { attack: 1, defense: 1 } }),
              move("acid", { stat_changes: { attack: -1, defense: -1 } }),
            ],
          }),
        ],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
      })
    );
    const first = engine.execute(moveCmd(0));
    const boosts = byType(first, "stat_change");
    expect(boosts.map((e) => [e.target, e.stat, e.delta])).toEqual([
      ["player", "attack", 1],
      ["player", "defense", 1],
    ]);
    let s = engine.snapshot();
    expect(stages(s, "player")).toMatchObject({ attack: 1, defense: 1 });
    expect(stages(s, "opponent")).toEqual({});

    const second = runNew(engine, moveCmd(1));
    const drops = byType(second, "stat_change");
    expect(drops.map((e) => [e.target, e.stat, e.delta])).toEqual([
      ["opponent", "attack", -1],
      ["opponent", "defense", -1],
    ]);
    s = engine.snapshot();
    expect(stages(s, "opponent")).toMatchObject({ attack: -1, defense: -1 });
    expect(stages(s, "player")).toMatchObject({ attack: 1, defense: 1 });
  });

  it("a negative stage floors at -6 and emits no event once it cannot fall further", () => {
    const engine = engineFor(
      snap({
        player: [mon("growler", { stats: { ...STATS, speed: 150 }, moves: [move("growl", { stat_changes: { attack: -1 }, stat_change_target: "target" })] })],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 }, stat_stages: { attack: -5 } })],
      })
    );
    const first = engine.execute(moveCmd(0));
    const changes = byType(first, "stat_change");
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ target: "opponent", stat: "attack", delta: -1 });
    expect(changes[0].text).toBe("dummy's attack fell (-5 -> -6).");
    const second = runNew(engine, moveCmd(0));
    expect(byType(second, "stat_change")).toEqual([]);
    expect(stages(engine.snapshot(), "opponent").attack).toBe(-6);
  });

  it("damaging moves apply secondary stat changes to the defender unless told to target the user", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("bruiser", {
            stats: { ...STATS, speed: 150 },
            moves: [
              move("rock-smash", { power: 40, damage_class: "physical", stat_changes: { defense: -1 } }),
              move("flame-charge", {
                power: 50,
                move_type: "fire",
                damage_class: "physical",
                stat_changes: { speed: 1 },
                stat_change_target: "user",
              }),
            ],
          }),
        ],
        opponent: [mon("dummy", { max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      })
    );
    const first = engine.execute(moveCmd(0));
    const firstChanges = byType(first, "stat_change");
    expect(firstChanges).toHaveLength(1);
    expect(firstChanges[0]).toMatchObject({ target: "opponent", stat: "defense", delta: -1, move: "rock-smash" });
    let s = engine.snapshot();
    expect(stages(s, "opponent").defense).toBe(-1);

    const second = runNew(engine, moveCmd(1));
    const secondChanges = byType(second, "stat_change");
    expect(secondChanges).toHaveLength(1);
    expect(secondChanges[0]).toMatchObject({ target: "player", stat: "speed", delta: 1, move: "flame-charge" });
    s = engine.snapshot();
    expect(stages(s, "player").speed).toBe(1);
    expect(stages(s, "opponent").defense).toBe(-1);
  });
});

describe("entry abilities and Transform", () => {
  it("Intimidate lowers the opponent's Attack by 1 on switch-in", () => {
    const engine = engineFor(
      snap({
        player: [mon("lead"), mon("luxray", { ability: "intimidate", stats: { ...STATS, speed: 50 } })],
        opponent: [mon("foe", { stats: { ...STATS, speed: 100 } })],
      })
    );
    const events = runNew(engine, switchCmd(1));
    const changes = byType(events, "stat_change");
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ target: "opponent", stat: "attack", delta: -1, move: "intimidate" });
    expect(events.findIndex((e) => e.type === "stat_change")).toBeGreaterThan(events.findIndex((e) => e.type === "switch_in"));
    const s = engine.snapshot();
    expect(stages(s, "opponent").attack).toBe(-1);
    expect(s.turn_count).toBe(1);
    expect(s.status).toBe("waiting_for_action");
  });

  it("Imposter transforms into the foe on switch-in, copying its moves with 5 PP", () => {
    const engine = engineFor(
      snap({
        player: [mon("lead"), mon("ditto", { ability: "imposter", max_hp: 120, stats: { ...STATS, hp: 120, speed: 200 }, current_hp: 120 })],
        opponent: [
          mon("charizard", {
            types: ["fire", "flying"],
            ability: "blaze",
            max_hp: 200,
            stats: { ...STATS, hp: 200, attack: 120, defense: 80, sp_attack: 140, sp_defense: 90, speed: 100 },
            moves: [tackle(), move("flamethrower", { power: 90, move_type: "fire", damage_class: "special" })],
          }),
        ],
      })
    );
    const events = runNew(engine, switchCmd(1));
    const transform = byType(events, "move_hit", { actor: "player", move: "transform" });
    expect(transform).toHaveLength(1);
    expect(transform[0].text).toBe("ditto transformed into charizard!");
    const s = engine.snapshot();
    const activeMon = active(s, "player");
    expect(activeMon.name).toBe("ditto");
    expect(activeMon.transformed_into).toBe("charizard");
    // The snapshot projects the original dex entry for display fields; the
    // transform is observable through the marker and the copied move list.
    expect(activeMon.max_hp).toBe(120);
    // The foe still gets its attack on the switch-in turn, so Ditto may have taken damage.
    expect(activeMon.current_hp as number).toBeGreaterThan(0);
    expect(activeMon.current_hp as number).toBeLessThanOrEqual(120);
    const copiedMoves = activeMon.moves as Array<Record<string, unknown>>;
    expect(copiedMoves.map((m) => m.name)).toEqual(["tackle", "flamethrower"]);
    expect(copiedMoves.map((m) => [m.pp, m.current_pp])).toEqual([
      [5, 5],
      [5, 5],
    ]);
    expect(s.turn_count).toBe(1);
    expect(s.status).toBe("waiting_for_action");

    // The copied moves are actually usable on the following turn.
    const nextTurn = runNew(engine, moveCmd(1));
    expect(byType(nextTurn, "move_hit", { actor: "player" }).map((e) => e.move)).toContain("flamethrower");
  });

  it("Imposter fails to transform when the foe is behind a Substitute", () => {
    const engine = engineFor(
      snap({
        player: [mon("lead"), mon("ditto", { ability: "imposter", stats: { ...STATS, speed: 200 } })],
        opponent: [mon("walled", { substitute_hp: 40, stats: { ...STATS, speed: 100 } })],
      })
    );
    const events = runNew(engine, switchCmd(1));
    const failed = byType(events, "move_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0].text).toBe("ditto's Transform failed!");
    const activeMon = active(engine.snapshot(), "player");
    expect(activeMon.transformed_into ?? null).toBeNull();
    expect(activeMon.name).toBe("ditto");
  });

  it("the Transform move fails against a Substitute without transforming", () => {
    const engine = engineFor(
      snap({
        player: [mon("ditto", { stats: { ...STATS, speed: 150 }, moves: [move("transform")] })],
        opponent: [mon("walled", { substitute_hp: 40, stats: { ...STATS, speed: 10 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const failed = byType(events, "move_failed", { actor: "player" });
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ move: "transform" });
    expect(failed[0].text).toBe("ditto's Transform failed!");
    expect(byType(events, "move_hit", { actor: "player", move: "transform" })).toEqual([]);
    const activeMon = active(engine.snapshot(), "player");
    expect(activeMon.transformed_into ?? null).toBeNull();
  });
});

describe("move blocking, Taunt, Charge and generic volatiles", () => {
  it("Soundproof blocks sound moves after PP is spent, but Howl still works", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("noivern", {
            types: ["flying", "dragon"],
            stats: { ...STATS, speed: 150 },
            moves: [
              move("hyper-voice", { power: 90, move_type: "normal", damage_class: "special", current_pp: 15 }),
              move("howl", { stat_changes: { attack: 1 }, stat_change_target: "user" }),
            ],
          }),
        ],
        opponent: [mon("soundproof", { ability: "soundproof", max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      })
    );
    const first = engine.execute(moveCmd(0));
    const blocked = byType(first, "move_failed", { actor: "player" });
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ move: "hyper-voice" });
    expect(blocked[0].text).toBe("soundproof's Soundproof blocked hyper-voice!");
    expect(byType(first, "damage", { actor: "player" })).toEqual([]);
    let s = engine.snapshot();
    expect(hp(s, "opponent")).toBe(400);
    expect(currentPp(s, "player", 0)).toBe(14);

    const second = runNew(engine, moveCmd(1));
    expect(byType(second, "move_failed", { actor: "player" })).toEqual([]);
    expect(byType(second, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["howl"]);
    expect(byType(second, "stat_change", { target: "player", stat: "attack" })[0].delta).toBe(1);
    s = engine.snapshot();
    expect(stages(s, "player").attack).toBe(1);
    expect(hp(s, "opponent")).toBe(400);
  });

  it("Taunt blocks the target's status moves for three turns and expires", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("taunter", {
            stats: { ...STATS, speed: 150 },
            moves: [move("taunt"), splash()],
          }),
        ],
        opponent: [
          mon("healer", {
            stats: { ...STATS, speed: 10 },
            max_hp: 400,
            current_hp: 300,
            moves: [move("recover", { current_pp: 15 })],
          }),
        ],
      })
    );
    const first = engine.execute(moveCmd(0));
    expect(byType(first, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["taunt"]);
    const firstBlocked = byType(first, "move_failed", { actor: "opponent" });
    expect(firstBlocked).toHaveLength(1);
    expect(firstBlocked[0].text).toBe("healer can't use status moves while taunted!");
    let s = engine.snapshot();
    expect(volatiles(s, "opponent").taunt).toBe(2);
    expect(currentPp(s, "opponent", 0)).toBe(14);

    const second = runNew(engine, moveCmd(1));
    expect(byType(second, "move_failed", { actor: "opponent" })).toHaveLength(1);
    s = engine.snapshot();
    expect(volatiles(s, "opponent").taunt).toBe(1);
    expect(currentPp(s, "opponent", 0)).toBe(13);

    const third = runNew(engine, moveCmd(1));
    expect(byType(third, "move_failed", { actor: "opponent" })).toHaveLength(1);
    s = engine.snapshot();
    expect(volatiles(s, "opponent").taunt).toBeUndefined();
    expect(currentPp(s, "opponent", 0)).toBe(12);

    const fourth = runNew(engine, moveCmd(1));
    expect(byType(fourth, "move_failed", { actor: "opponent" })).toEqual([]);
    expect(byType(fourth, "move_hit", { actor: "opponent" }).map((e) => e.move)).toEqual(["recover"]);
    const recovered = byType(fourth, "heal", { target: "opponent" });
    expect(recovered).toHaveLength(1);
    expect(recovered[0].amount).toBe(100);
    expect(hp(engine.snapshot(), "opponent")).toBe(400);
    expect(currentPp(engine.snapshot(), "opponent", 0)).toBe(11);
  });

  it("Charge volatiles the user, boosts the next Electric move and is consumed by it", () => {
    const playerMoves = [
      move("charge"),
      move("thunder-shock", { power: 40, move_type: "electric", damage_class: "special" }),
    ];
    const opponent = mon("dummy", { max_hp: 600, current_hp: 600, stats: { ...STATS, hp: 600, speed: 100 } });
    const charged = engineFor(
      snap({
        player: [mon("charger", { stats: { ...STATS, speed: 150 }, max_hp: 300, current_hp: 300, moves: playerMoves })],
        opponent: [opponent],
      }),
      11
    );
    const first = charged.execute(moveCmd(0));
    expect(byType(first, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["charge"]);
    expect(volatiles(charged.snapshot(), "player").charged).toBe(1);

    const second = runNew(charged, moveCmd(1));
    const boostedDamage = byType(second, "damage", { actor: "player", target: "opponent" });
    expect(boostedDamage).toHaveLength(1);
    const s = charged.snapshot();
    expect(volatiles(s, "player").charged).toBeUndefined();
    expect(hp(s, "opponent")).toBe(600 - boostedDamage[0].amount!);

    const control = engineFor(
      snap({
        player: [
          mon("charger", {
            stats: { ...STATS, speed: 150 },
            max_hp: 300,
            current_hp: 300,
            moves: [splash(), playerMoves[1]],
          }),
        ],
        opponent: [opponent],
      }),
      11
    );
    control.execute(moveCmd(0));
    const controlDamage = byType(runNew(control, moveCmd(1)), "damage", { actor: "player", target: "opponent" });
    expect(controlDamage).toHaveLength(1);
    expect(boostedDamage[0].amount!).toBeGreaterThan(controlDamage[0].amount!);
  });

  it("confusion is applied as a 2-5 turn volatile and cannot be stacked while active", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("confuser", {
            stats: { ...STATS, speed: 150 },
            moves: [move("confuse-ray", { ailment: "confusion", ailment_chance: 100 })],
          }),
        ],
        opponent: [mon("dummy", { max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      }),
      3
    );
    const first = engine.execute(moveCmd(0));
    const applied = byType(first, "status_apply", { target: "opponent", status: "confusion" });
    expect(applied).toHaveLength(1);
    const afterFirst = volatiles(engine.snapshot(), "opponent").confusion;
    expect(afterFirst).toBeGreaterThanOrEqual(1);
    expect(afterFirst).toBeLessThanOrEqual(4);

    const second = runNew(engine, moveCmd(0));
    expect(byType(second, "status_apply", { target: "opponent", status: "confusion" })).toEqual([]);
  });

  it("Syrup Bomb applies a three-turn volatile that drops Speed each end of turn and then expires", () => {
    const applied = engineFor(
      snap({
        player: [
          mon("syruper", {
            stats: { ...STATS, speed: 150 },
            moves: [move("syrup-bomb", { power: 60, move_type: "grass", damage_class: "special" })],
          }),
        ],
        opponent: [mon("sticky", { max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      })
    );
    const events = applied.execute(moveCmd(0));
    const damage = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(damage).toHaveLength(1);
    const drops = byType(events, "stat_change", { target: "opponent", stat: "speed" });
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ delta: -1, move: "syrup-bomb" });
    let s = applied.snapshot();
    expect(volatiles(s, "opponent")["syrup-bomb"]).toBe(2);
    expect(stages(s, "opponent").speed).toBe(-1);

    const expiring = engineFor(
      snap({
        player: [mon("idle", { stats: { ...STATS, speed: 150 } })],
        opponent: [
          mon("sticky", {
            max_hp: 400,
            current_hp: 400,
            stats: { ...STATS, hp: 400, speed: 10 },
            volatile_statuses: { "syrup-bomb": 1 },
          }),
        ],
      })
    );
    const expiryEvents = expiring.execute(moveCmd(0));
    expect(byType(expiryEvents, "stat_change", { stat: "speed" })).toHaveLength(1);
    s = expiring.snapshot();
    expect(volatiles(s, "opponent")["syrup-bomb"]).toBeUndefined();
    expect(stages(s, "opponent").speed).toBe(-1);
  });
});

describe("entry hazards", () => {
  it.each([
    [1, 30],
    [2, 40],
    [3, 60],
  ] as const)("Spikes at %s layer(s) deal %s damage to a grounded 240 HP switch-in", (layers, expectedDamage) => {
    const engine = engineFor(
      snap({
        player: [
          mon("lead", { stats: { ...STATS, speed: 50 } }),
          mon("grounded", { max_hp: 240, current_hp: 240, stats: { ...STATS, hp: 240, speed: 50 } }),
        ],
        opponent: [mon("setter", { stats: { ...STATS, speed: 200 }, moves: [move("spikes")] })],
      })
    );
    for (let turn = 0; turn < layers; turn += 1) {
      engine.execute(moveCmd(0));
    }
    const events = runNew(engine, switchCmd(1));
    const spikeDamage = byType(events, "damage", { target: "player" });
    expect(spikeDamage).toHaveLength(1);
    expect(spikeDamage[0].amount).toBe(expectedDamage);
    expect(spikeDamage[0].text).toBe(`grounded took ${expectedDamage} damage from Spikes!`);
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(240 - expectedDamage);
    expect(s.player_idx).toBe(1);
    expect(s.turn_count).toBe(layers + 1);
  });

  it("Spikes stop stacking at three layers and Flying switch-ins ignore them", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("lead", { stats: { ...STATS, speed: 50 } }),
          mon("flyer", { types: ["normal", "flying"], max_hp: 160, current_hp: 160, stats: { ...STATS, hp: 160, speed: 50 } }),
        ],
        opponent: [mon("setter", { types: ["bug", "steel"], stats: { ...STATS, speed: 200 }, moves: [move("spikes")] })],
      })
    );
    for (let turn = 0; turn < 3; turn += 1) {
      const events = runNew(engine, moveCmd(0));
      expect(byType(events, "field_change", { status: "spikes" })).toHaveLength(1);
    }
    const capped = runNew(engine, moveCmd(0));
    expect(byType(capped, "field_change", { status: "spikes" })).toEqual([]);
    expect(byType(capped, "move_hit", { actor: "opponent", move: "spikes" })).toHaveLength(1);

    const switchEvents = runNew(engine, switchCmd(1));
    expect(byType(switchEvents, "damage")).toEqual([]);
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(160);
    expect(s.player_idx).toBe(1);
  });

  it("Toxic Spikes poison grounded targets, are absorbed by Poison types and ignored by Flying or Levitate", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("lead", { stats: { ...STATS, speed: 50 } }),
          mon("grounded", { stats: { ...STATS, speed: 50 } }),
          mon("poisoner", { types: ["poison"], stats: { ...STATS, speed: 50 } }),
          mon("flyer", { types: ["normal", "flying"], stats: { ...STATS, speed: 50 } }),
          mon("levitator", { ability: "levitate", stats: { ...STATS, speed: 50 } }),
        ],
        opponent: [mon("setter", { stats: { ...STATS, speed: 200 }, moves: [move("toxic-spikes")] })],
      })
    );
    // Turn 1: first layer goes up.
    engine.execute(moveCmd(0));
    // Turn 2: grounded normal type is poisoned by the first layer.
    let events = runNew(engine, switchCmd(1));
    const applied = byType(events, "status_apply", { target: "player", status: "poison" });
    expect(applied).toHaveLength(1);
    expect(applied[0].text).toBe("grounded was poisoned by Toxic Spikes!");
    let s = engine.snapshot();
    expect(s.player_idx).toBe(1);
    expect(active(s, "player").status).toBe("poison");
    expect(hp(s, "player")).toBe(175);
    // The setter layered a second row of Toxic Spikes this turn.
    expect(byType(events, "field_change", { status: "toxic-spikes" })).toHaveLength(1);

    // Turn 3: grounded Poison type absorbs both layers without being poisoned.
    events = runNew(engine, switchCmd(2));
    expect(byType(events, "status_apply", { target: "player" })).toEqual([]);
    s = engine.snapshot();
    expect(s.player_idx).toBe(2);
    expect(active(s, "player").status ?? null).toBeNull();
    expect(hp(s, "player")).toBe(200);
    // Hazards were absorbed, so the setter can start a fresh layer.
    expect(byType(events, "field_change", { status: "toxic-spikes" })).toHaveLength(1);

    // Turn 4: Flying type is not grounded and ignores Toxic Spikes.
    events = runNew(engine, switchCmd(3));
    expect(byType(events, "status_apply", { target: "player" })).toEqual([]);
    s = engine.snapshot();
    expect(s.player_idx).toBe(3);
    expect(active(s, "player").status ?? null).toBeNull();

    // Turn 5: Levitate is not grounded either.
    events = runNew(engine, switchCmd(4));
    expect(byType(events, "status_apply", { target: "player" })).toEqual([]);
    s = engine.snapshot();
    expect(s.player_idx).toBe(4);
    expect(active(s, "player").status ?? null).toBeNull();
    expect(hp(s, "player")).toBe(200);
  });

  it("Sticky Web lowers Speed by 1 on grounded switch-ins only", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("lead", { stats: { ...STATS, speed: 50 } }),
          mon("grounded", { stats: { ...STATS, speed: 50 } }),
          mon("flyer", { types: ["normal", "flying"], stats: { ...STATS, speed: 50 } }),
        ],
        opponent: [mon("setter", { stats: { ...STATS, speed: 200 }, moves: [move("sticky-web")] })],
      })
    );
    engine.execute(moveCmd(0));
    const groundedEvents = runNew(engine, switchCmd(1));
    const webDrop = byType(groundedEvents, "stat_change", { move: "sticky-web" });
    expect(webDrop).toHaveLength(1);
    expect(webDrop[0]).toMatchObject({ target: "player", stat: "speed", delta: -1 });
    expect(webDrop[0].text).toBe("grounded's speed fell (0 -> -1).");
    expect(stages(engine.snapshot(), "player").speed).toBe(-1);

    const flyerEvents = runNew(engine, switchCmd(2));
    expect(byType(flyerEvents, "stat_change", { move: "sticky-web" })).toEqual([]);
    expect(stages(engine.snapshot(), "player").speed ?? 0).toBe(0);
  });

  it.each([
    [["normal"], 160, 20],
    [["fire", "flying"], 160, 80],
    [["water"], 160, 20],
    [["steel"], 160, 10],
  ] as const)("Stealth Rock deals %s-scaled damage on switch-in (%s HP -> %s)", (types, maxHp, expectedDamage) => {
    const engine = engineFor(
      snap({
        player: [
          mon("lead", { stats: { ...STATS, speed: 50 } }),
          mon("incoming", { types: [...types], max_hp: maxHp, current_hp: maxHp, stats: { ...STATS, hp: maxHp, speed: 50 } }),
        ],
        opponent: [mon("setter", { stats: { ...STATS, speed: 200 }, max_hp: 400, moves: [move("stealth-rock")] })],
      })
    );
    engine.execute(moveCmd(0));
    const events = runNew(engine, switchCmd(1));
    const rockDamage = byType(events, "damage", { target: "player" });
    expect(rockDamage).toHaveLength(1);
    expect(rockDamage[0].amount).toBe(expectedDamage);
    expect(rockDamage[0].text).toBe(`incoming took ${expectedDamage} damage from Stealth Rock!`);
    expect(hp(engine.snapshot(), "player")).toBe(maxHp - expectedDamage);
  });
});

describe("weather, terrain, room and screen moves", () => {
  it.each([
    ["rain-dance", "rain"],
    ["sunny-day", "sun"],
    ["sandstorm", "sandstorm"],
    ["hail", "hail"],
    ["snowscape", "snow"],
  ] as const)("%s sets %s weather for five turns", (moveName, weather) => {
    const engine = engineFor(
      snap({
        player: [mon("weather-setter", { stats: { ...STATS, speed: 150 }, moves: [move(moveName)] })],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const change = byType(events, "weather_change");
    expect(change).toHaveLength(1);
    expect(change[0]).toMatchObject({ status: weather });
    expect(change[0].text).toBe(`Weather changed to ${weather}!`);
    expect(engine.snapshot().environment?.weather).toEqual({ name: weather, turns: 4 });
  });

  it.each([
    ["electric-terrain", "electric"],
    ["grassy-terrain", "grassy"],
    ["misty-terrain", "misty"],
    ["psychic-terrain", "psychic"],
  ] as const)("%s sets %s terrain for five turns", (moveName, terrain) => {
    const engine = engineFor(
      snap({
        player: [mon("terrain-setter", { stats: { ...STATS, speed: 150 }, moves: [move(moveName)] })],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const change = byType(events, "field_change", { status: `${terrain}-terrain` });
    expect(change).toHaveLength(1);
    expect(change[0].text).toBe(`${terrain} Terrain began!`);
    expect(engine.snapshot().environment?.terrain).toEqual({ name: terrain, turns: 4 });
  });

  it("Tailwind, Trick Room and Reflect each tick down at end of turn and expire", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("setter", {
            stats: { ...STATS, speed: 150 },
            moves: [move("tailwind"), move("trick-room"), move("reflect"), splash()],
          }),
        ],
        opponent: [mon("dummy", { max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      })
    );
    engine.execute(moveCmd(0));
    let env = engine.snapshot().environment;
    expect(env?.tailwind).toBe(3);
    expect(env?.["trick-room"]).toBeUndefined();

    engine.execute(moveCmd(1));
    env = engine.snapshot().environment;
    expect(env?.["trick-room"]).toBe(4);
    expect(env?.tailwind).toBe(2);

    engine.execute(moveCmd(2));
    env = engine.snapshot().environment;
    expect(env?.screens).toEqual({ reflect: 4 });
    expect(env?.["trick-room"]).toBe(3);
    expect(env?.tailwind).toBe(1);

    engine.execute(moveCmd(3));
    env = engine.snapshot().environment;
    expect(env?.tailwind).toBeUndefined();
    expect(env?.["trick-room"]).toBe(2);
    expect(env?.screens).toEqual({ reflect: 3 });

    engine.execute(moveCmd(3));
    env = engine.snapshot().environment;
    expect(env?.["trick-room"]).toBe(1);
    expect(env?.screens).toEqual({ reflect: 2 });

    engine.execute(moveCmd(3));
    env = engine.snapshot().environment;
    expect(env?.["trick-room"]).toBeUndefined();
    expect(env?.screens).toEqual({ reflect: 1 });

    engine.execute(moveCmd(3));
    env = engine.snapshot().environment;
    expect(env?.screens).toBeUndefined();
    expect(env?.tailwind).toBeUndefined();
    expect(env?.["trick-room"]).toBeUndefined();
    expect(env?.weather).toBeUndefined();
    expect(env?.terrain).toBeUndefined();
  });

  it("Aurora Veil fails without hail or snow and succeeds in both", () => {
    const build = (environment?: Record<string, unknown>) =>
      engineFor(
        snap({
          player: [mon("veiler", { stats: { ...STATS, speed: 150 }, moves: [move("aurora-veil")] })],
          opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
          environment,
        })
      );

    for (const environment of [undefined, { weather: { name: "rain", turns: 5 } }, { weather: { name: "sun", turns: 5 } }]) {
      const failed = build(environment);
      const events = failed.execute(moveCmd(0));
      const miss = byType(events, "move_failed", { actor: "player" });
      expect(miss).toHaveLength(1);
      expect(miss[0].text).toBe("Aurora Veil failed!");
      expect(failed.snapshot().environment?.screens).toBeUndefined();
    }

    for (const weather of ["snow", "hail"]) {
      const ok = build({ weather: { name: weather, turns: 5 } });
      const events = ok.execute(moveCmd(0));
      const raised = byType(events, "field_change", { status: "aurora-veil" });
      expect(raised).toHaveLength(1);
      expect(raised[0].text).toBe("aurora-veil raised!");
      const env = ok.snapshot().environment;
      expect(env?.screens).toEqual({ "aurora-veil": 4 });
      expect(env?.weather).toEqual({ name: weather, turns: 4 });
    }
  });

  it("Defog clears the user's screens and the foe's hazards before a reserve is dragged in", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("defogger", {
            stats: { ...STATS, speed: 200 },
            moves: [move("spikes"), move("reflect"), move("defog"), splash()],
          }),
        ],
        opponent: [
          mon("fodder", {
            max_hp: 100,
            current_hp: 18,
            status: "burn",
            stats: { ...STATS, hp: 100, speed: 10 },
          }),
          mon("reserve", { max_hp: 160, current_hp: 160, stats: { ...STATS, hp: 160, speed: 10 } }),
        ],
      })
    );
    // Turn 1: Spikes on the opponent's side; burn drops fodder from 18 to 12.
    let events = engine.execute(moveCmd(0));
    expect(byType(events, "field_change", { target: "opponent", status: "spikes" })).toHaveLength(1);
    expect(hp(engine.snapshot(), "opponent")).toBe(12);

    // Turn 2: Reflect on the player's side; fodder drops to 6.
    events = runNew(engine, moveCmd(1));
    const chipEvents = events.filter((e) => e.type === "status_damage");
    expect(chipEvents[chipEvents.length - 1]).toMatchObject({ target: "opponent", amount: 6 });
    let s = engine.snapshot();
    expect(s.environment?.screens).toEqual({ reflect: 4 });
    expect(hp(s, "opponent")).toBe(6);

    // Turn 3: Defog clears Reflect, hazards and lowers fodder's evasion; burn KOs fodder and the reserve enters clean.
    events = runNew(engine, moveCmd(2));
    expect(byType(events, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["defog"]);
    const evasion = byType(events, "stat_change", { move: "defog" });
    expect(evasion).toHaveLength(1);
    expect(evasion[0]).toMatchObject({ target: "opponent", stat: "evasion", delta: -1 });
    expect(byType(events, "faint").map((e) => e.actor)).toEqual(["opponent"]);
    const enter = byType(events, "switch_in", { actor: "opponent" });
    expect(enter).toHaveLength(1);
    expect(enter[0].name_opponent).toBe("reserve");
    expect(byType(events, "damage", { target: "opponent" })).toEqual([]);
    s = engine.snapshot();
    expect(s.environment?.screens).toBeUndefined();
    expect(s.opponent_idx).toBe(1);
    expect(hp(s, "opponent")).toBe(160);
    expect(stages(s, "opponent")).toEqual({});
  });
});

describe("healing, drain, recoil, multi-hit and Substitute", () => {
  it.each(["recover", "roost", "soft-boiled", "slack-off"] as const)("%s heals up to half max HP and caps at full HP", (healMove) => {
    const build = (currentHp: number) =>
      engineFor(
        snap({
          player: [
            mon("healer", {
              stats: { ...STATS, speed: 150 },
              max_hp: 200,
              current_hp: currentHp,
              moves: [move(healMove)],
            }),
          ],
          opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
        })
      );

    const partial = build(40);
    const first = partial.execute(moveCmd(0));
    const heal = byType(first, "heal");
    expect(heal).toHaveLength(1);
    expect(heal[0]).toMatchObject({ target: "player", amount: 100 });
    expect(hp(partial.snapshot(), "player")).toBe(140);

    const nearFull = build(180);
    const capped = byType(nearFull.execute(moveCmd(0)), "heal");
    expect(capped).toHaveLength(1);
    expect(capped[0].amount).toBe(20);
    expect(hp(nearFull.snapshot(), "player")).toBe(200);

    const full = build(200);
    const overfill = byType(full.execute(moveCmd(0)), "heal");
    expect(overfill).toHaveLength(1);
    expect(overfill[0].amount).toBe(0);
    expect(hp(full.snapshot(), "player")).toBe(200);
  });

  it.each([
    [undefined, 100],
    [{ name: "sun", turns: 5 }, 133],
    [{ name: "rain", turns: 5 }, 50],
    [{ name: "sandstorm", turns: 5 }, 50],
    [{ name: "hail", turns: 5 }, 50],
    [{ name: "snow", turns: 5 }, 50],
  ] as const)("Synthesis heals by weather (%s -> %s HP)", (weather, expectedHeal) => {
    const engine = engineFor(
      snap({
        player: [mon("synthesizer", { stats: { ...STATS, speed: 150 }, max_hp: 200, current_hp: 10, moves: [move("synthesis")] })],
        opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
        ...(weather ? { environment: { weather } } : {}),
      })
    );
    const events = engine.execute(moveCmd(0));
    const heal = byType(events, "heal", { target: "player" });
    expect(heal).toHaveLength(1);
    expect(heal[0].amount).toBe(expectedHeal);
  });

  it("Moonlight and Morning Sun share Synthesis's weather ratios", () => {
    for (const healMove of ["moonlight", "morning-sun"]) {
      for (const [weather, expectedHeal] of [
        ["sun", 133],
        ["rain", 50],
        [undefined, 100],
      ] as const) {
        const engine = engineFor(
          snap({
            player: [mon("healer", { stats: { ...STATS, speed: 150 }, max_hp: 200, current_hp: 10, moves: [move(healMove)] })],
            opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
            ...(weather ? { environment: { weather: { name: weather, turns: 5 } } } : {}),
          })
        );
        const heal = byType(engine.execute(moveCmd(0)), "heal", { target: "player" });
        expect(heal).toHaveLength(1);
        expect(heal[0].amount).toBe(expectedHeal);
      }
    }
  });

  it("Shore Up heals 2/3 in sandstorm and 1/2 otherwise", () => {
    for (const [weather, expectedHeal] of [
      ["sandstorm", 133],
      ["sun", 100],
      [undefined, 100],
    ] as const) {
      const engine = engineFor(
        snap({
          player: [mon("shore", { stats: { ...STATS, speed: 150 }, max_hp: 200, current_hp: 10, moves: [move("shore-up")] })],
          opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
          ...(weather ? { environment: { weather: { name: weather, turns: 5 } } } : {}),
        })
      );
      const heal = byType(engine.execute(moveCmd(0)), "heal", { target: "player" });
      expect(heal).toHaveLength(1);
      expect(heal[0].amount).toBe(expectedHeal);
    }
  });

  it("Rest restores all HP, cures the old status, and sleep forces at least one skipped turn", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("sleeper", {
            stats: { ...STATS, speed: 150 },
            max_hp: 200,
            current_hp: 10,
            status: "burn",
            moves: [move("rest"), splash()],
          }),
        ],
        opponent: [mon("dummy", { max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      })
    );
    const first = engine.execute(moveCmd(0));
    const heal = byType(first, "heal");
    expect(heal).toHaveLength(1);
    expect(heal[0]).toMatchObject({ target: "player", amount: 200 });
    expect(heal[0].text).toBe("sleeper went to sleep and restored HP!");
    expect(byType(first, "status_damage")).toEqual([]);
    let s = engine.snapshot();
    expect(hp(s, "player")).toBe(200);
    expect(active(s, "player").status).toBe("sleep");
    expect(volatiles(s, "player")["sleep-turns"]).toBe(2);

    const second = runNew(engine, moveCmd(1));
    const failed = byType(second, "move_failed", { actor: "player" });
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ move: "splash" });
    expect(failed[0].text).toBe("sleeper is fast asleep.");
    expect(byType(second, "move_hit", { actor: "player" })).toEqual([]);
    s = engine.snapshot();
    expect(active(s, "player").status).toBe("sleep");
    expect(volatiles(s, "player")["sleep-turns"]).toBe(1);
    expect(currentPp(s, "player", 1)).toBe(15);
    expect(s.turn_count).toBe(2);
    expect(byType(second, "move_hit", { actor: "opponent" })).toHaveLength(1);
  });

  it("Giga Drain heals half of the damage dealt, capped by missing HP", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("drainer", {
            types: ["grass"],
            stats: { ...STATS, speed: 150 },
            max_hp: 200,
            current_hp: 100,
            moves: [move("giga-drain", { power: 75, move_type: "grass", damage_class: "special" })],
          }),
        ],
        opponent: [mon("target", { types: ["water"], max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const damage = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(damage).toHaveLength(1);
    const dealt = damage[0].amount!;
    expect(dealt).toBeGreaterThan(0);
    const heal = byType(events, "heal");
    expect(heal).toHaveLength(1);
    expect(heal[0]).toMatchObject({ target: "player", move: "giga-drain", amount: Math.min(Math.floor(dealt / 2), 100) });
    expect(events.indexOf(byType(events, "heal")[0])).toBeGreaterThan(events.indexOf(damage[0]));
    const s = engine.snapshot();
    expect(hp(s, "opponent")).toBe(400 - dealt);
    expect(hp(s, "player")).toBe(100 + heal[0].amount!);
  });

  it("Draining Kiss heals 3/4 of the damage dealt", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("kisser", {
            stats: { ...STATS, speed: 150 },
            max_hp: 200,
            current_hp: 100,
            moves: [move("draining-kiss", { power: 60, move_type: "fairy", damage_class: "special" })],
          }),
        ],
        opponent: [mon("target", { max_hp: 400, current_hp: 400, stats: { ...STATS, hp: 400, speed: 10 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const dealt = byType(events, "damage", { actor: "player", target: "opponent" })[0].amount!;
    expect(dealt).toBeGreaterThan(0);
    const heal = byType(events, "heal");
    expect(heal).toHaveLength(1);
    expect(heal[0]).toMatchObject({ target: "player", move: "draining-kiss", amount: Math.min(Math.floor(dealt * 0.75), 100) });
    expect(hp(engine.snapshot(), "player")).toBe(100 + heal[0].amount!);
  });

  it("Take Down recoils 1/4 of the damage dealt", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("reckless", {
            stats: { ...STATS, speed: 150 },
            max_hp: 200,
            current_hp: 200,
            moves: [move("take-down", { power: 90, move_type: "normal", damage_class: "physical" })],
          }),
        ],
        opponent: [
          mon("wall", {
            max_hp: 400,
            current_hp: 400,
            stats: { ...STATS, hp: 400, defense: 200, speed: 10 },
          }),
        ],
      })
    );
    const events = engine.execute(moveCmd(0));
    const dealt = byType(events, "damage", { actor: "player", target: "opponent" })[0].amount!;
    expect(dealt).toBeGreaterThan(0);
    const recoil = byType(events, "damage", { target: "player" });
    expect(recoil).toHaveLength(1);
    expect(recoil[0].amount).toBe(Math.floor(dealt / 4));
    expect(recoil[0].text).toBe(`reckless took ${Math.floor(dealt / 4)} recoil damage!`);
    const s = engine.snapshot();
    expect(hp(s, "player")).toBe(200 - Math.floor(dealt / 4));
    expect(hp(s, "opponent")).toBe(400 - dealt);
  });

  it("lethal recoil faints the user and awards the opponent the battle", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("reckless", {
            stats: { ...STATS, speed: 150 },
            max_hp: 200,
            current_hp: 10,
            moves: [move("take-down", { power: 120, move_type: "normal", damage_class: "physical" })],
          }),
        ],
        opponent: [mon("wall", { max_hp: 600, current_hp: 600, stats: { ...STATS, hp: 600, defense: 100, speed: 10 } })],
      })
    );
    const events = engine.execute(moveCmd(0));
    const recoil = byType(events, "damage", { target: "player" });
    expect(recoil).toHaveLength(1);
    expect(recoil[0].amount).toBe(10);
    expect(events.findIndex((e) => e.type === "faint" && e.actor === "player")).toBeGreaterThan(events.indexOf(recoil[0]));
    const end = events[events.length - 1];
    expect(end.type).toBe("battle_end");
    expect(end.text).toBe("wall wins!");
    const s = engine.snapshot();
    expect(s.status).toBe("finished");
    expect(s.winner).toBe("opponent");
    expect(hp(s, "player")).toBe(0);
    expect(byType(events, "move_hit", { actor: "opponent" })).toEqual([]);
  });

  it("multi-hit moves strike 2-5 times, total exactly the HP lost, with fixed counts honored", () => {
    const randomHits = engineFor(
      snap({
        player: [
          mon("multi", {
            stats: { ...STATS, speed: 150 },
            max_hp: 600,
            current_hp: 600,
            moves: [move("multi-hit", { power: 25, damage_class: "physical", min_hits: 2, max_hits: 5 })],
          }),
        ],
        opponent: [mon("dummy", { max_hp: 1000, current_hp: 1000, stats: { ...STATS, hp: 1000, speed: 10 } })],
      }),
      1234
    );
    const events = randomHits.execute(moveCmd(0));
    expect(byType(events, "move_hit", { actor: "player" })).toHaveLength(1);
    const hits = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.length).toBeLessThanOrEqual(5);
    const sum = hits.reduce((total, e) => total + e.amount!, 0);
    for (const hit of hits) expect(hit.amount).toBeGreaterThan(0);
    expect(sum).toBe(1000 - hp(randomHits.snapshot(), "opponent"));

    const fixedHits = engineFor(
      snap({
        player: [
          mon("triple", {
            stats: { ...STATS, speed: 150 },
            moves: [move("triple-hit", { power: 20, damage_class: "physical", min_hits: 3, max_hits: 3 })],
          }),
        ],
        opponent: [mon("dummy", { max_hp: 1000, current_hp: 1000, stats: { ...STATS, hp: 1000, speed: 10 } })],
      })
    );
    const fixedEvents = fixedHits.execute(moveCmd(0));
    expect(byType(fixedEvents, "damage", { actor: "player", target: "opponent" })).toHaveLength(3);
    expect(byType(fixedEvents, "move_hit", { actor: "player" })).toHaveLength(1);
  });

  it("Substitute costs 1/4 max HP, absorbs an attack, then breaks so later hits reach the body", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("subber", {
            stats: { ...STATS, speed: 150 },
            max_hp: 200,
            current_hp: 200,
            moves: [move("substitute"), splash()],
          }),
        ],
        opponent: [
          mon("attacker", {
            stats: { ...STATS, speed: 100 },
            max_hp: 400,
            current_hp: 400,
            moves: [tackle({ power: 100 })],
          }),
        ],
      })
    );
    const first = engine.execute(moveCmd(0));
    const created = byType(first, "field_change", { actor: "player", status: "substitute" });
    expect(created).toHaveLength(1);
    expect(created[0].text).toBe("subber put in a substitute!");
    const absorbed = byType(first, "damage", { target: "player" });
    expect(absorbed).toHaveLength(1);
    expect(absorbed[0].amount).toBe(0);
    expect(absorbed[0].text).toBe("subber's substitute took the hit!");
    let s = engine.snapshot();
    expect(hp(s, "player")).toBe(150);
    expect(active(s, "player").substitute_hp).toBe(0);

    const second = runNew(engine, moveCmd(1));
    const bodyHit = byType(second, "damage", { target: "player" });
    expect(bodyHit).toHaveLength(1);
    expect(bodyHit[0].amount).toBeGreaterThan(0);
    expect(byType(second, "field_change", { status: "substitute" })).toEqual([]);
    s = engine.snapshot();
    expect(hp(s, "player")).toBe(150 - bodyHit[0].amount!);
    expect(active(s, "player").substitute_hp).toBe(0);
    expect(hp(s, "opponent")).toBe(400);
  });

  it("Substitute fails when the user's current HP is not greater than the 1/4 cost", () => {
    for (const currentHp of [50, 20]) {
      const engine = engineFor(
        snap({
          player: [
            mon("subber", {
              stats: { ...STATS, speed: 150 },
              max_hp: 200,
              current_hp: currentHp,
              moves: [move("substitute")],
            }),
          ],
          opponent: [mon("dummy", { stats: { ...STATS, speed: 10 } })],
        })
      );
      const events = engine.execute(moveCmd(0));
      expect(byType(events, "move_hit", { actor: "player" }).map((e) => e.move)).toEqual(["substitute"]);
      expect(byType(events, "field_change", { status: "substitute" })).toEqual([]);
      const s = engine.snapshot();
      expect(hp(s, "player")).toBe(currentHp);
      expect(active(s, "player").substitute_hp).toBe(0);
    }
  });

  it("a Substitute blocks ailment and stat-drop secondaries while it absorbs the hit", () => {
    const scenarios = [
      { move: move("body-slam", { power: 60, damage_class: "physical", ailment: "paralysis", ailment_chance: 100 }), forbidden: (events: BattleEvent[]) => byType(events, "status_apply", { target: "opponent" }) },
      { move: move("crunch", { power: 60, damage_class: "physical", stat_changes: { defense: -1 }, effect_chance: 100 }), forbidden: (events: BattleEvent[]) => byType(events, "stat_change", { target: "opponent" }) },
    ];
    for (const scenario of scenarios) {
      const engine = engineFor(
        snap({
          player: [mon("attacker", { stats: { ...STATS, speed: 150 }, moves: [scenario.move] })],
          opponent: [
            mon("walled", {
              stats: { ...STATS, speed: 10 },
              max_hp: 400,
              current_hp: 400,
              moves: [splash()],
              substitute_hp: 100,
            }),
          ],
        })
      );
      const events = engine.execute(moveCmd(0));
      const damage = byType(events, "damage", { target: "opponent" });
      expect(damage).toHaveLength(1);
      expect(damage[0].amount).toBe(0);
      expect(damage[0].text).toBe("walled's substitute took the hit!");
      expect(scenario.forbidden(events)).toEqual([]);
      const s = engine.snapshot();
      expect(hp(s, "opponent")).toBe(400);
      expect(active(s, "opponent").status ?? null).toBeNull();
      expect(stages(s, "opponent")).toEqual({});
      expect(active(s, "opponent").substitute_hp).toBeLessThan(100);
    }
  });

  it("sound moves and Infiltrator bypass a Substitute without damaging it, while ordinary moves are absorbed", () => {
    const defender = () =>
      mon("walled", {
        stats: { ...STATS, speed: 10 },
        max_hp: 400,
        current_hp: 400,
        moves: [splash()],
        substitute_hp: 100,
      });
    const sound = engineFor(
      snap({
        player: [
          mon("singer", {
            stats: { ...STATS, speed: 150 },
            moves: [move("hyper-voice", { power: 80, move_type: "normal", damage_class: "special" })],
          }),
        ],
        opponent: [defender()],
      })
    );
    let events = sound.execute(moveCmd(0));
    let hit = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(hit).toHaveLength(1);
    expect(hit[0].amount).toBeGreaterThan(0);
    let s = sound.snapshot();
    expect(hp(s, "opponent")).toBe(400 - hit[0].amount!);
    expect(active(s, "opponent").substitute_hp).toBe(100);

    const infiltrator = engineFor(
      snap({
        player: [
          mon("sneak", {
            ability: "infiltrator",
            stats: { ...STATS, speed: 150 },
            moves: [tackle({ power: 60 })],
          }),
        ],
        opponent: [defender()],
      })
    );
    events = infiltrator.execute(moveCmd(0));
    hit = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(hit).toHaveLength(1);
    expect(hit[0].amount).toBeGreaterThan(0);
    s = infiltrator.snapshot();
    expect(hp(s, "opponent")).toBe(400 - hit[0].amount!);
    expect(active(s, "opponent").substitute_hp).toBe(100);

    const ordinary = engineFor(
      snap({
        player: [mon("normal-attacker", { stats: { ...STATS, speed: 150 }, moves: [tackle({ power: 60 })] })],
        opponent: [defender()],
      })
    );
    events = ordinary.execute(moveCmd(0));
    hit = byType(events, "damage", { actor: "player", target: "opponent" });
    expect(hit).toHaveLength(1);
    expect(hit[0].amount).toBe(0);
    s = ordinary.snapshot();
    expect(hp(s, "opponent")).toBe(400);
    expect(active(s, "opponent").substitute_hp).toBeLessThan(100);
  });
});

describe("status ailments through the engine", () => {
  const burnMove = move("will-o-wisp", { move_type: "fire" });
  const paraMove = move("thunder-wave", { move_type: "electric" });
  const poisonMove = move("poison-gas", { move_type: "normal", ailment: "poison", ailment_chance: 100 });
  const sleepMove = move("spore", { move_type: "grass", ailment: "sleep", ailment_chance: 100 });

  const cases: Array<{
    label: string;
    moveDef: RawMove;
    types: string[];
    environment?: Record<string, unknown>;
    expected: string | null;
  }> = [
    { label: "Will-O-Wisp on Fire type", moveDef: burnMove, types: ["fire"], expected: null },
    { label: "Will-O-Wisp on Water type", moveDef: burnMove, types: ["water"], expected: "burn" },
    { label: "Thunder Wave on Electric type", moveDef: paraMove, types: ["electric"], expected: null },
    { label: "Thunder Wave on Normal type", moveDef: paraMove, types: ["normal"], expected: "paralysis" },
    { label: "poison gas on Steel type", moveDef: poisonMove, types: ["steel"], expected: null },
    { label: "poison gas on Poison type", moveDef: poisonMove, types: ["poison"], expected: null },
    { label: "poison gas on Normal type", moveDef: poisonMove, types: ["normal"], expected: "poison" },
    {
      label: "Spore on grounded target in Electric Terrain",
      moveDef: sleepMove,
      types: ["normal"],
      environment: { terrain: { name: "electric", turns: 5 } },
      expected: null,
    },
    {
      label: "Spore on grounded target in Misty Terrain",
      moveDef: sleepMove,
      types: ["normal"],
      environment: { terrain: { name: "misty", turns: 5 } },
      expected: null,
    },
    {
      label: "Spore on Electric type in Electric Terrain",
      moveDef: sleepMove,
      types: ["electric"],
      environment: { terrain: { name: "electric", turns: 5 } },
      expected: null,
    },
    {
      label: "Spore on Flying target in Electric Terrain",
      moveDef: sleepMove,
      types: ["normal", "flying"],
      environment: { terrain: { name: "electric", turns: 5 } },
      expected: "sleep",
    },
  ];

  it.each(cases)("$label", ({ moveDef, types, environment, expected }) => {
    const engine = engineFor(
      snap({
        player: [mon("ailer", { stats: { ...STATS, speed: 150 }, moves: [moveDef] })],
        opponent: [
          mon("target", {
            types,
            max_hp: 400,
            current_hp: 400,
            stats: { ...STATS, hp: 400, speed: 10 },
          }),
        ],
        ...(environment ? { environment } : {}),
      })
    );
    const events = engine.execute(moveCmd(0));
    const applied = byType(events, "status_apply", { target: "opponent" });
    const s = engine.snapshot();
    if (expected === null) {
      expect(applied).toEqual([]);
      if (types.includes("electric") || types.includes("fire") || types.includes("steel") || types.includes("poison")) {
        // Type-based immunities leave no status at all.
        if (moveDef === poisonMove || moveDef === burnMove || moveDef === paraMove || (moveDef === sleepMove && types.includes("electric"))) {
          expect(active(s, "opponent").status ?? null).toBeNull();
        }
      }
    } else {
      expect(applied).toHaveLength(1);
      expect(applied[0].status).toBe(expected);
      if (expected !== "sleep") {
        expect(active(s, "opponent").status).toBe(expected);
      } else {
        expect(applied[0].text).toBe("target is now sleep!");
      }
    }
  });

  it("an existing major status prevents a second one", () => {
    const engine = engineFor(
      snap({
        player: [
          mon("statuser", {
            stats: { ...STATS, speed: 150 },
            moves: [burnMove, paraMove, poisonMove],
          }),
        ],
        opponent: [
          mon("burned", {
            status: "burn",
            max_hp: 400,
            current_hp: 400,
            stats: { ...STATS, hp: 400, speed: 10 },
          }),
        ],
      })
    );
    const second = runNew(engine, moveCmd(1));
    expect(byType(second, "status_apply", { target: "opponent" })).toEqual([]);
    expect(active(engine.snapshot(), "opponent").status).toBe("burn");

    const third = runNew(engine, moveCmd(2));
    expect(byType(third, "status_apply", { target: "opponent" })).toEqual([]);
    expect(active(engine.snapshot(), "opponent").status).toBe("burn");
  });
});

describe("determinism, snapshot restoration and AI hooks", () => {
  function deterministicSnapshot() {
    return snap({
      player: [
        mon("gambler", {
          stats: { ...STATS, attack: 100, defense: 100, speed: 100 },
          max_hp: 600,
          current_hp: 600,
          moves: [move("wild-swing", { power: 60, damage_class: "physical", min_hits: 2, max_hits: 5 })],
        }),
      ],
      opponent: [
        mon("house", {
          max_hp: 2000,
          current_hp: 2000,
          stats: { ...STATS, hp: 2000, attack: 100, defense: 250, speed: 95 },
          moves: [tackle({ power: 50 })],
        }),
      ],
    });
  }

  it("produces identical event streams and snapshots for the same seed over several turns", () => {
    const a = engineFor(deterministicSnapshot(), 2024);
    const b = engineFor(deterministicSnapshot(), 2024);
    for (let turn = 0; turn < 4; turn += 1) {
      const eventsA = a.execute(moveCmd(0));
      const eventsB = b.execute(moveCmd(0));
      expect(eventsB).toEqual(eventsA);
      expect(b.snapshot()).toEqual(a.snapshot());
      expect(a.snapshot().status).toBe("waiting_for_action");
    }
    expect(a.snapshot().turn_count).toBe(4);
    expect(a.snapshot().events.length).toBeGreaterThan(10);
    const lastEvents = a.snapshot().events;
    expect(lastEvents[lastEvents.length - 1]?.type).toBe("turn_end");
  });

  it("diverges for a different seed", () => {
    const a = engineFor(deterministicSnapshot(), 2024);
    const c = engineFor(deterministicSnapshot(), 987654);
    for (let turn = 0; turn < 4; turn += 1) {
      a.execute(moveCmd(0));
      c.execute(moveCmd(0));
    }
    expect(c.snapshot()).not.toEqual(a.snapshot());
  });

  it("restore resumes from a saved snapshot and continues the event sequence", () => {
    const original = engineFor(deterministicSnapshot(), 77);
    original.execute(moveCmd(0));
    const saved = original.snapshot();
    expect(saved.events.length).toBeGreaterThan(0);
    expect(saved.last_sequence).toBe(saved.events.length - 1);

    const restored = createBattleEngine(77);
    restored.load(saved);
    expect(restored.snapshot()).toEqual(saved);

    const eventsOriginal = runNew(original, moveCmd(0));
    const eventsRestored = runNew(restored, moveCmd(0));
    expect(eventsOriginal.length).toBeGreaterThan(0);
    expect(eventsRestored.length).toBeGreaterThan(0);
    expect(restored.snapshot().events.slice(0, saved.events.length)).toEqual(saved.events);
    expect(eventsRestored[0].sequence).toBe(saved.events.length);
    for (let index = 1; index < eventsRestored.length; index += 1) {
      expect(eventsRestored[index].sequence).toBe(eventsRestored[index - 1].sequence + 1);
    }
    expect(restored.snapshot().turn_count).toBe(2);
    expect(restored.snapshot().status).toBe("waiting_for_action");
    expect(restored.snapshot().player_idx).toBe(original.snapshot().player_idx);
    expect(restored.snapshot().opponent_idx).toBe(original.snapshot().opponent_idx);
  });

  it("calls an MCTS opponent move picker with the current snapshot and falls back when it returns null", () => {
    const picker = vi.fn((_snapshot: BattleSnapshot): number | null => 1);
    const engine = createBattleEngine(9);
    engine.load(
      snap({
        player: [
          mon("hero", {
            stats: { ...STATS, speed: 150 },
            max_hp: 300,
            current_hp: 300,
            moves: [tackle(), splash()],
          }),
        ],
        opponent: [
          mon("foe", {
            stats: { ...STATS, speed: 100 },
            max_hp: 300,
            current_hp: 300,
            moves: [tackle({ power: 40 }), move("ember", { power: 60, move_type: "fire", damage_class: "special", current_pp: 10 })],
          }),
        ],
      })
    );
    engine.setOpponentMovePicker(picker);
    // Default difficulty is "normal", so the picker is not consulted.
    engine.execute(moveCmd(0));
    expect(picker).not.toHaveBeenCalled();

    engine.setAiDifficulty("mcts");
    const beforeSecond = engine.snapshot();
    const emberPpBefore = currentPp(beforeSecond, "opponent", 1);
    const second = runNew(engine, moveCmd(0));
    expect(picker).toHaveBeenCalledTimes(1);
    const passed = picker.mock.calls[0][0];
    expect(passed.battle_id).toBe("b-test");
    expect(passed.turn_count).toBe(2);
    expect(passed.status).toBe("waiting_for_action");
    expect(passed.events).toEqual([]);
    expect(passed.last_sequence).toBe(beforeSecond.events.length - 1);
    expect(byType(second, "move_hit", { actor: "opponent" }).map((e) => e.move)).toEqual(["ember"]);
    expect(currentPp(engine.snapshot(), "opponent", 1)).toBe(emberPpBefore - 1);

    // A null choice falls back to the built-in AI, which still acts.
    picker.mockReturnValue(null);
    const third = runNew(engine, moveCmd(0));
    expect(picker).toHaveBeenCalledTimes(2);
    expect(byType(third, "move_hit", { actor: "opponent" }).length).toBeGreaterThanOrEqual(1);
    expect(byType(third, "move_hit", { actor: "opponent" })[0].move).toBe("ember");

    // An out-of-range index is also treated as "no choice" and falls back.
    picker.mockReturnValue(99);
    const fourth = runNew(engine, moveCmd(0));
    expect(picker).toHaveBeenCalledTimes(3);
    expect(byType(fourth, "move_hit", { actor: "opponent" }).length).toBeGreaterThanOrEqual(1);

    // Leaving MCTS difficulty stops consulting the picker.
    engine.setAiDifficulty("easy");
    const fifth = runNew(engine, moveCmd(0));
    expect(picker).toHaveBeenCalledTimes(3);
    expect(byType(fifth, "move_hit", { actor: "opponent" }).length).toBeGreaterThanOrEqual(1);
  });
});
