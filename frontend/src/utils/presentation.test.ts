import { describe, expect, it } from "vitest";
import type { BattleEvent, BattleStateResponse, TeamMemberInfo } from "../types";
import {
  applyEvent,
  fromMember,
  initialPresentation,
  mergeActive,
  type ActiveView,
} from "./presentation";

function member(overrides: Partial<TeamMemberInfo> = {}): TeamMemberInfo {
  return {
    id: "slot-1",
    name: "pikachu",
    species: "pikachu",
    transformed_into: null,
    level: 50,
    ability: "static",
    current_hp: 120,
    max_hp: 120,
    fainted: false,
    status: null,
    types: ["electric"],
    stat_stages: { attack: 0, speed: 0 },
    substitute_hp: 0,
    volatile_statuses: {},
    moves: [],
    ...overrides,
  };
}

/** A BattleEvent where every snapshot field is absent (null). */
function event(overrides: Partial<BattleEvent> = {}): BattleEvent {
  return {
    type: "move_start",
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: "",
    hp_player: null,
    hp_opponent: null,
    max_hp_player: null,
    max_hp_opponent: null,
    name_player: null,
    name_opponent: null,
    species_player: null,
    species_opponent: null,
    stat_player: null,
    stat_opponent: null,
    status_player: null,
    status_opponent: null,
    volatile_status_player: null,
    volatile_status_opponent: null,
    substitute_hp_player: null,
    substitute_hp_opponent: null,
    sequence: 1,
    turn: 1,
    ...overrides,
  };
}

function view(overrides: Partial<ActiveView> = {}): ActiveView {
  return {
    name: "pikachu",
    species: "pikachu",
    current_hp: 120,
    max_hp: 120,
    status: null,
    stat_stages: { attack: 0 },
    volatile_statuses: {},
    substitute_hp: 0,
    ...overrides,
  };
}

describe("fromMember", () => {
  it("copies the dynamic fields of a team member into an ActiveView", () => {
    const m = member({
      current_hp: 77,
      status: "paralysis",
      stat_stages: { attack: 2, speed: -1 },
      volatile_statuses: { confusion: 2 },
      substitute_hp: 25,
    });
    expect(fromMember(m)).toEqual({
      name: "pikachu",
      species: "pikachu",
      current_hp: 77,
      max_hp: 120,
      status: "paralysis",
      stat_stages: { attack: 2, speed: -1 },
      volatile_statuses: { confusion: 2 },
      substitute_hp: 25,
    });
  });

  it("keeps the identity name but uses the transformed species as the sprite key", () => {
    const ditto = member({ name: "ditto", species: "charizard", transformed_into: "charizard" });
    expect(fromMember(ditto)).toMatchObject({ name: "ditto", species: "charizard" });
  });

  it("falls back to the name when an older payload has no species field", () => {
    const legacy = member({ name: "snorlax" });
    delete (legacy as Partial<TeamMemberInfo>).species;
    expect(fromMember(legacy).species).toBe("snorlax");
  });

  it("does not alias the member's mutable status maps", () => {
    const m = member({ stat_stages: { attack: 1 }, volatile_statuses: { taunt: 3 } });
    const v = fromMember(m);
    v.stat_stages.attack = 99;
    v.volatile_statuses.taunt = 0;
    v.volatile_statuses.curse = 1;
    expect(m.stat_stages).toEqual({ attack: 1 });
    expect(m.volatile_statuses).toEqual({ taunt: 3 });
  });

  it("preserves an empty status set and a fainted (0 HP) member", () => {
    const v = fromMember(member({ current_hp: 0, fainted: true, status: "sleep", stat_stages: {}, volatile_statuses: {}, substitute_hp: 0 }));
    expect(v).toMatchObject({ current_hp: 0, status: "sleep", stat_stages: {}, volatile_statuses: {}, substitute_hp: 0 });
  });
});

describe("initialPresentation", () => {
  it("derives both sides from the canonical active members", () => {
    const player = member({ name: "gengar", species: "gengar", current_hp: 90 });
    const opponent = member({ name: "ditto", species: "gengar", transformed_into: "gengar", current_hp: 40, status: "poison" });
    const pres = initialPresentation({ player_active: player, opponent_active: opponent } as BattleStateResponse);

    expect(pres.player).toEqual({
      name: "gengar",
      species: "gengar",
      current_hp: 90,
      max_hp: 120,
      status: null,
      stat_stages: { attack: 0, speed: 0 },
      volatile_statuses: {},
      substitute_hp: 0,
    });
    expect(pres.opponent).toMatchObject({ name: "ditto", species: "gengar", current_hp: 40, status: "poison" });
  });
});

describe("applyEvent", () => {
  it("returns the view unchanged when the event carries no snapshot fields", () => {
    // Status is the exception: it is always taken from the snapshot (see the
    // dedicated test below), so a base view with no status is fully preserved.
    const base = view({ status: null, stat_stages: { attack: 1 }, volatile_statuses: { taunt: 2 }, substitute_hp: 10 });
    expect(applyEvent(base, "player", event())).toEqual(base);
    expect(applyEvent(base, "opponent", event())).toEqual(base);
  });

  it("applies player-side snapshot fields and ignores the opponent-side ones", () => {
    const ev = event({
      hp_player: 55,
      max_hp_player: 150,
      name_player: "ghost-name",
      species_player: "rotom-wash",
      stat_player: { attack: 2, defense: -1 },
      volatile_status_player: { confusion: 2 },
      substitute_hp_player: 30,
      // Decoys on the other side must not leak in.
      hp_opponent: 1,
      max_hp_opponent: 999,
      name_opponent: "wrong",
      species_opponent: "wrong",
      stat_opponent: { speed: -6 },
      volatile_status_opponent: { curse: 1 },
      substitute_hp_opponent: 77,
    });
    const next = applyEvent(view(), "player", ev);

    expect(next).toEqual({
      name: "ghost-name",
      species: "rotom-wash",
      current_hp: 55,
      max_hp: 150,
      status: null,
      stat_stages: { attack: 2, defense: -1 },
      volatile_statuses: { confusion: 2 },
      substitute_hp: 30,
    });
  });

  it("applies opponent-side snapshot fields and ignores the player-side ones", () => {
    const ev = event({
      hp_opponent: 0,
      max_hp_opponent: 210,
      name_opponent: "ditto",
      species_opponent: "mew",
      stat_opponent: { speed: 1 },
      volatile_status_opponent: { leechSeed: 1, curse: 4 },
      substitute_hp_opponent: 0,
      status_opponent: "sleep",
      hp_player: 99,
      name_player: "wrong",
      species_player: "wrong",
      stat_player: { attack: 6 },
      volatile_status_player: { taunt: 1 },
      status_player: "burn",
    });
    const next = applyEvent(view(), "opponent", ev);

    expect(next).toEqual({
      name: "ditto",
      species: "mew",
      current_hp: 0,
      max_hp: 210,
      status: "sleep",
      stat_stages: { speed: 1 },
      volatile_statuses: { leechSeed: 1, curse: 4 },
      substitute_hp: 0,
    });
  });

  it("treats the event's status as authoritative: null clears a previous condition", () => {
    const base = view({ status: "burn" });
    // A snapshot event for the player with status_player = null (e.g. cured).
    expect(applyEvent(base, "player", event({ hp_player: 10 })).status).toBeNull();
    // While the opponent snapshot (also null) applies to the opponent side only.
    expect(applyEvent(base, "opponent", event({ hp_opponent: 10 })).status).toBeNull();
  });

  it("keeps numeric zero overrides (0 HP, 0 substitute) instead of falling back", () => {
    const base = view({ current_hp: 50, substitute_hp: 40 });
    const next = applyEvent(base, "player", event({ hp_player: 0, substitute_hp_player: 0 }));
    expect(next.current_hp).toBe(0);
    expect(next.substitute_hp).toBe(0);
  });

  it("falls back field-by-field to the previous view for fields the event omits", () => {
    const base = view({ current_hp: 90, max_hp: 110, stat_stages: { attack: 1 }, substitute_hp: 15, volatile_statuses: { taunt: 1 } });
    const next = applyEvent(
      base,
      "player",
      event({ hp_player: 70, species_player: "ditto" })
    );
    expect(next).toEqual({ ...base, current_hp: 70, species: "ditto" });
  });

  it("does not mutate the input view", () => {
    const base = view({ stat_stages: { attack: 0 }, volatile_statuses: {} });
    const frozen = JSON.stringify(base);
    applyEvent(base, "player", event({ hp_player: 1, stat_player: { attack: 3 }, volatile_status_player: { curse: 1 } }));
    expect(JSON.stringify(base)).toBe(frozen);
  });

  it("replays a sequence of snapshots and converges on the final snapshot", () => {
    let p = view({ name: "pikachu", species: "pikachu", current_hp: 120, max_hp: 120 });
    let o = view({ name: "gyarados", species: "gyarados", current_hp: 180, max_hp: 180 });
    const events = [
      event({ hp_player: 120, hp_opponent: 180, status_player: null, status_opponent: null }),
      event({ hp_opponent: 180 - 62, status_opponent: "paralysis" }),
      event({ hp_player: 120 - 34, stat_player: { speed: -1 }, volatile_status_player: { flinch: 1 } }),
      event({ hp_player: 120 - 34 - 15, hp_opponent: 180 - 62 - 80, status_player: "burn", status_opponent: "paralysis", volatile_status_player: {}, stat_player: { speed: -1, attack: 2 } }),
    ];
    for (const ev of events) {
      p = applyEvent(p, "player", ev);
      o = applyEvent(o, "opponent", ev);
    }
    expect(p).toEqual({
      name: "pikachu",
      species: "pikachu",
      current_hp: 71,
      max_hp: 120,
      status: "burn",
      stat_stages: { speed: -1, attack: 2 },
      volatile_statuses: {},
      substitute_hp: 0,
    });
    expect(o).toMatchObject({ current_hp: 38, status: "paralysis", max_hp: 180 });
  });
});

describe("mergeActive", () => {
  const team = [
    member({ name: "pikachu", types: ["electric"], level: 50, ability: "static", max_hp: 120 }),
    member({ name: "charizard", types: ["fire", "flying"], level: 55, ability: "blaze", max_hp: 160 }),
  ];

  it("keeps static fields from the matching team member and takes dynamic fields from the view", () => {
    const merged = mergeActive(
      member(),
      team,
      view({ name: "charizard", species: "charizard", current_hp: 33, max_hp: 160, status: "burn", stat_stages: { attack: 1 }, volatile_statuses: { taunt: 2 }, substitute_hp: 44 })
    );
    expect(merged).toMatchObject({
      name: "charizard",
      species: "charizard",
      level: 55,
      ability: "blaze",
      types: ["fire", "flying"],
      current_hp: 33,
      max_hp: 160,
      fainted: false,
      status: "burn",
      stat_stages: { attack: 1 },
      volatile_statuses: { taunt: 2 },
      substitute_hp: 44,
    });
    expect(merged.id).toBe("slot-1");
    expect(merged.moves).toEqual([]);
  });

  it("marks the member fainted when HP reaches 0 or below", () => {
    expect(mergeActive(member(), team, view({ current_hp: 0 })).fainted).toBe(true);
    expect(mergeActive(member(), team, view({ current_hp: -5 })).fainted).toBe(true);
    expect(mergeActive(member(), team, view({ current_hp: 1 })).fainted).toBe(false);
  });

  it("renders a transformed species while keeping the original identity name", () => {
    const ditto = member({ id: "ditto-slot", name: "ditto", species: "ditto", types: ["normal"], ability: "limber", level: 40 });
    const merged = mergeActive(
      ditto,
      [ditto],
      view({ name: "ditto", species: "charizard", current_hp: 88, max_hp: 160 })
    );
    expect(merged.name).toBe("ditto");
    expect(merged.species).toBe("charizard");
    expect(merged.types).toEqual(["normal"]);
    expect(merged.ability).toBe("limber");
    expect(merged.level).toBe(40);
  });

  it("falls back to the canonical active member when it is not present in the team list", () => {
    const canonical = member({ name: "unknown-mon", species: "unknown-mon", level: 77, ability: "mystery", types: ["psychic"] });
    const merged = mergeActive(canonical, team, view({ name: "unknown-mon", current_hp: 12 }));
    expect(merged).toMatchObject({ name: "unknown-mon", level: 77, ability: "mystery", types: ["psychic"], current_hp: 12, max_hp: 120 });
  });

  it("does not mutate the team, the canonical member or the view", () => {
    const snapshotTeam = JSON.stringify(team);
    const canonical = member();
    const canonicalSnapshot = JSON.stringify(canonical);
    const v = view({ name: "charizard", current_hp: 0, status: "freeze", stat_stages: { speed: 2 } });
    const vSnapshot = JSON.stringify(v);
    const merged = mergeActive(canonical, team, v);

    // The result is a fresh object, not an alias of the team entry.
    expect(merged).not.toBe(team[1]);
    expect(JSON.stringify(team)).toBe(snapshotTeam);
    expect(JSON.stringify(canonical)).toBe(canonicalSnapshot);
    expect(JSON.stringify(v)).toBe(vSnapshot);
    expect(merged).not.toBe(team[1]);
  });
});
