import { describe, expect, it } from "vitest";
import type { BattleEvent, TeamMemberInfo } from "../types";
import {
  adaptPvpEvent,
  adaptPvpState,
  buildPvpInviteLink,
  extractPvpCode,
  formatPvpCode,
  isValidPvpCode,
  normalizePvpCode,
  parsePvpHash,
  pollPvpOnce,
  pvpBattleHash,
  resolveYourSide,
  type PvpLobby,
  type PvpPollTransport,
  type RawPvpBattleState,
} from "./pvpAdapter";

function member(name: string, hp = 100): TeamMemberInfo {
  return {
    id: name,
    name,
    species: name.toLowerCase(),
    transformed_into: null,
    level: 50,
    ability: "Pressure",
    current_hp: hp,
    max_hp: hp,
    fainted: false,
    status: null,
    types: ["normal"],
    stat_stages: {},
    substitute_hp: 0,
    volatile_statuses: {},
    moves: [],
  };
}

function rawState(overrides: Partial<RawPvpBattleState> = {}): RawPvpBattleState {
  const host = member("Hostmon");
  const guest = member("Guestmon");
  return {
    battle_id: "battle-1",
    status: "waiting_for_action",
    mode: "pvp",
    turn_count: 1,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    needs_switch: false,
    available_actions: { move: true, switch: true, needs_switch: false, finished: false },
    environment: {},
    player_team: [host],
    opponent_team: [guest],
    player_active: host,
    opponent_active: guest,
    battle_type: "pvp",
    pending_sides: [],
    owed_sides: ["player", "opponent"],
    ...overrides,
  };
}

function makeEvent(overrides: Partial<BattleEvent> = {}): BattleEvent {
  return {
    type: "damage",
    actor: "player",
    target: "opponent",
    move: "tackle",
    amount: 20,
    stat: null,
    delta: null,
    status: null,
    text: "Hostmon used tackle!",
    hp_player: 100,
    hp_opponent: 80,
    max_hp_player: 100,
    max_hp_opponent: 100,
    name_player: "Hostmon",
    name_opponent: "Guestmon",
    species_player: "hostmon",
    species_opponent: "guestmon",
    stat_player: { attack: 0 },
    stat_opponent: { attack: 1 },
    status_player: null,
    status_opponent: "paralysis",
    volatile_status_player: null,
    volatile_status_opponent: { confusion: 2 },
    substitute_hp_player: 0,
    substitute_hp_opponent: 10,
    sequence: 1,
    turn: 1,
    ...overrides,
  };
}

describe("PvP invite codes and links", () => {
  it("normalizes, formats and validates codes using the unambiguous alphabet", () => {
    expect(normalizePvpCode(" ab-cd ef ")).toBe("ABCDEF");
    expect(formatPvpCode("abcdef")).toBe("ABC-DEF");
    expect(formatPvpCode("ab")).toBe("AB");
    expect(isValidPvpCode("ABC-DEF")).toBe(true);
    expect(isValidPvpCode("ABCDE")).toBe(false);
    expect(isValidPvpCode("ABCDEI")).toBe(false);
    expect(isValidPvpCode("ABCDEL")).toBe(true);
    expect(isValidPvpCode("ABCDEO")).toBe(false);
    expect(isValidPvpCode("ABCDE0")).toBe(false);
    expect(isValidPvpCode("ABCDE1")).toBe(false);
  });

  it("extracts a code from a bare code or a pasted invite link", () => {
    expect(extractPvpCode("abc-def")).toBe("ABCDEF");
    expect(extractPvpCode("https://example.test/arena/#/pvp/join/xyz-234")).toBe("XYZ234");
    expect(extractPvpCode("https://example.test/#/pvp/join/xyz234?from=chat")).toBe("XYZ234");
  });

  it("builds invite links and battle hashes with encoded identifiers", () => {
    expect(
      buildPvpInviteLink("abc-def", { origin: "https://example.test", pathname: "/arena/" })
    ).toBe("https://example.test/arena/#/pvp/join/ABCDEF");
    expect(pvpBattleHash("a b/c")).toBe("#/pvp/battle/a%20b%2Fc");
  });

  it("parses lobby, join and battle routes and rejects unrelated hashes", () => {
    expect(parsePvpHash("#/pvp")).toEqual({ kind: "lobby" });
    expect(parsePvpHash("#/pvp/")).toEqual({ kind: "lobby" });
    expect(parsePvpHash("#/pvp/join/abc-def")).toEqual({ kind: "join", code: "ABCDEF" });
    expect(parsePvpHash("#/pvp/battle/a%20b")).toEqual({ kind: "battle", battleId: "a b" });
    expect(parsePvpHash("#/daily-challenge")).toBeNull();
    expect(parsePvpHash("#/pvp/join")).toBeNull();
    expect(parsePvpHash("#/pvp/unknown")).toBeNull();
  });

  it("resolves the host as the player seat and everyone else as opponent", () => {
    const lobby: PvpLobby = {
      code: "ABCDEF",
      status: "active",
      host_user_id: "host-id",
      guest_user_id: "guest-id",
      battle_id: "battle-1",
      created_at: "2026-01-01T00:00:00Z",
    };
    expect(resolveYourSide(lobby, "host-id")).toBe("player");
    expect(resolveYourSide(lobby, "guest-id")).toBe("opponent");
  });
});

describe("seat-relative event adaptation", () => {
  it("passes host events through as a fresh object", () => {
    const raw = makeEvent();
    const adapted = adaptPvpEvent(raw, "player");
    expect(adapted).toEqual(raw);
    expect(adapted).not.toBe(raw);
  });

  it("flips actor, target and every paired snapshot for the guest without mutating the wire event", () => {
    const raw = makeEvent();
    const snapshot = structuredClone(raw);
    const adapted = adaptPvpEvent(raw, "opponent");

    expect(raw).toEqual(snapshot);
    expect(adapted.actor).toBe("opponent");
    expect(adapted.target).toBe("player");
    expect(adapted.hp_player).toBe(80);
    expect(adapted.hp_opponent).toBe(100);
    expect(adapted.max_hp_player).toBe(raw.max_hp_opponent);
    expect(adapted.name_player).toBe("Guestmon");
    expect(adapted.name_opponent).toBe("Hostmon");
    expect(adapted.species_player).toBe("guestmon");
    expect(adapted.species_opponent).toBe("hostmon");
    expect(adapted.stat_player).toEqual({ attack: 1 });
    expect(adapted.stat_opponent).toEqual({ attack: 0 });
    expect(adapted.status_player).toBe("paralysis");
    expect(adapted.status_opponent).toBeNull();
    expect(adapted.volatile_status_player).toEqual({ confusion: 2 });
    expect(adapted.volatile_status_opponent).toBeNull();
    expect(adapted.substitute_hp_player).toBe(10);
    expect(adapted.substitute_hp_opponent).toBe(0);
    expect(adapted.text).toBe(raw.text);
    expect(adapted.move).toBe("tackle");
    expect(adapted.sequence).toBe(1);
  });

  it("leaves non-side-specific values untouched when swapping", () => {
    const raw = makeEvent({ actor: null, target: null, stat: "speed", delta: -1 });
    const adapted = adaptPvpEvent(raw, "opponent");
    expect(adapted.actor).toBeNull();
    expect(adapted.target).toBeNull();
    expect(adapted.stat).toBe("speed");
    expect(adapted.delta).toBe(-1);
  });
});

describe("seat-relative state adaptation", () => {
  it("keeps the canonical state for the host and normalizes the local playback mode", () => {
    const raw = rawState();
    const state = adaptPvpState(raw, "player");
    expect(state.mode).toBe("normal");
    expect(state.your_side).toBe("player");
    expect(state.your_turn).toBe(true);
    expect(state.awaiting).toEqual([]);
    expect(
      adaptPvpState(rawState({ pending_sides: ["player", "opponent"] }), "player").awaiting
    ).toEqual(["opponent"]);
    expect(state.player_team[0].name).toBe("Hostmon");
    expect(state.opponent_team[0].name).toBe("Guestmon");

    expect(adaptPvpState(rawState({ mode: "fast" }), "player").mode).toBe("fast");
  });

  it("swaps teams, active slots and winner for the guest but never swaps legal actions", () => {
    const actions = { move: false, switch: true, needs_switch: true, finished: false };
    const raw = rawState({
      status: "waiting_for_switch",
      winner: "player",
      player_idx: 1,
      opponent_idx: 2,
      needs_switch: true,
      available_actions: actions,
      pending_sides: ["player"],
      owed_sides: ["opponent"],
    });
    const state = adaptPvpState(raw, "opponent");

    expect(state.player_team.map((m) => m.name)).toEqual(["Guestmon"]);
    expect(state.opponent_team.map((m) => m.name)).toEqual(["Hostmon"]);
    expect(state.player_active.name).toBe("Guestmon");
    expect(state.opponent_active.name).toBe("Hostmon");
    expect(state.player_idx).toBe(2);
    expect(state.opponent_idx).toBe(1);
    expect(state.winner).toBe("opponent");
    expect(state.available_actions).toEqual(actions);
    expect(state.needs_switch).toBe(true);
    expect(state.your_turn).toBe(true);
    expect(state.awaiting).toEqual(["player"]);
    expect(raw.player_team[0].name).toBe("Hostmon");
  });

  it("never offers a turn before the battle starts, after it finishes, or when the seat owes nothing", () => {
    expect(adaptPvpState(rawState({ status: "created" }), "player").your_turn).toBe(false);
    expect(adaptPvpState(rawState({ status: "finished" }), "player").your_turn).toBe(false);
    expect(adaptPvpState(rawState({ owed_sides: ["opponent"] }), "player").your_turn).toBe(false);
    expect(adaptPvpState(rawState({ owed_sides: ["opponent"] }), "opponent").your_turn).toBe(true);
    expect(adaptPvpState(rawState({ battle_type: "ai" }), "player").your_turn).toBe(false);
  });
});

describe("pollPvpOnce", () => {
  it("reads events first, then state, omitting the cursor before hydration", async () => {
    const calls: string[] = [];
    const badActions = { move: true, switch: false, needs_switch: false, finished: false };
    const transport: PvpPollTransport = {
      getEvents: async (_id, after) => {
        calls.push(`events:${after === undefined ? "none" : after}`);
        return { events: [makeEvent()], latest_sequence: -1 };
      },
      getState: async () => {
        calls.push("state");
        return rawState({ available_actions: badActions });
      },
    };

    const result = await pollPvpOnce("battle-1", "opponent", null, transport);
    expect(calls).toEqual(["events:none", "state"]);
    expect(result.cursor).toBeNull();
    expect(result.deltas[0].actor).toBe("opponent");
    expect(result.state.available_actions).toEqual(badActions);
    expect(result.state.your_turn).toBe(true);
    expect(result.tail).toEqual([]);
  });

  it("uses the stored cursor, keeps it when no events exist and dedupes by sequence", async () => {
    const transport: PvpPollTransport = {
      getEvents: async (_id, after) => {
        expect(after).toBe(12);
        return {
          events: [makeEvent({ sequence: 13 }), makeEvent({ sequence: 12, amount: 99 })],
          latest_sequence: 13,
        };
      },
      getState: async () => rawState(),
    };
    const result = await pollPvpOnce("battle-1", "player", 12, transport);
    expect(result.cursor).toBe(13);
    expect(result.deltas.map((e) => e.sequence)).toEqual([12, 13]);
    expect(result.deltas[0].amount).toBe(99);
  });

  it("drains trailing events and re-reads the final state after the battle finishes", async () => {
    const calls: string[] = [];
    let stateCalls = 0;
    const transport: PvpPollTransport = {
      getEvents: async (_id, after) => {
        calls.push(`events:${after === undefined ? "none" : after}`);
        if (stateCalls === 0) {
          return { events: [makeEvent({ sequence: 5, type: "turn_end" })], latest_sequence: 5 };
        }
        return {
          events: [makeEvent({ sequence: 7, type: "battle_end" })],
          latest_sequence: 7,
        };
      },
      getState: async () => {
        calls.push("state");
        stateCalls += 1;
        return stateCalls === 1
          ? rawState({ status: "finished", winner: "opponent" })
          : rawState({
              status: "finished",
              winner: "opponent",
              available_actions: { move: false, switch: false, needs_switch: false, finished: true },
            });
      },
    };

    const result = await pollPvpOnce("battle-1", "player", 2, transport);
    expect(calls).toEqual(["events:2", "state", "events:5", "state"]);
    expect(result.cursor).toBe(7);
    expect(result.deltas.map((e) => e.sequence)).toEqual([5]);
    expect(result.tail.map((e) => e.sequence)).toEqual([7]);
    expect(result.state.status).toBe("finished");
    expect(result.state.winner).toBe("opponent");
    expect(result.state.your_turn).toBe(false);
  });
});
