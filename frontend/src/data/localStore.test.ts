// Local data store tests. In the Vitest (node) environment IndexedDB is absent,
// so these exercise the graceful in-memory fallback path — the same code the
// browser runs when IndexedDB is unavailable. The persistence semantics
// (schema versioning, result capping, round-trip) are identical on both paths.

import { describe, it, expect } from "vitest";
import { createLocalStore, type BattleResultRecord } from "./localStore";
import type { BattleSnapshot, PersistentGameData } from "../battle/runtime/contracts";
import type { TeamEntryInput } from "../types";

function makeTeam(id: string): TeamEntryInput[] {
  return [{ id, pokemon: { name: "pikachu", level: 50, types: ["electric"] } as never }];
}

function makeSnapshot(): BattleSnapshot {
  return {
    battle_id: "b-1",
    status: "waiting_for_action",
    mode: "normal",
    turn_count: 0,
    winner: null,
    player_idx: 0,
    opponent_idx: 0,
    player_team: [],
    opponent_team: [],
    events: [],
    last_sequence: -1,
  };
}

describe("createLocalStore", () => {
  it("saves and loads game data round-trip", async () => {
    const store = createLocalStore();
    const data: PersistentGameData = {
      teams: [makeTeam("t1"), makeTeam("t2")],
      settings: { theme: "dark", language: "zh" },
    };
    await store.save(data);
    expect(await store.load()).toEqual(data);
  });

  it("starts empty when nothing is saved", async () => {
    const store = createLocalStore();
    const loaded = await store.load();
    expect(loaded.teams).toEqual([]);
    expect(loaded.settings.language).toBe("en");
  });

  it("appends battle results and caps at 50", async () => {
    const store = createLocalStore();
    const snapshot = makeSnapshot();
    for (let i = 0; i < 55; i++) {
      await store.saveResult({
        endedAt: i,
        winner: "player",
        turnCount: i,
        snapshot: { ...snapshot, battle_id: `b-${i}` },
      });
    }
    const results = await store.loadResults();
    expect(results).toHaveLength(50); // capped
    expect(results[49].snapshot.battle_id).toBe("b-54");
    expect(results[0].snapshot.battle_id).toBe("b-5"); // oldest 5 dropped
  });

  it("clear resets to empty", async () => {
    const store = createLocalStore();
    await store.save({ teams: [makeTeam("t1")], settings: { theme: "classic", language: "en" } });
    await store.clear();
    expect((await store.load()).teams).toEqual([]);
  });
});

describe("BattleResultRecord shape", () => {
  it("carries the fields the runtime needs to restore", () => {
    const rec: BattleResultRecord = {
      endedAt: 123,
      winner: "opponent",
      turnCount: 7,
      snapshot: makeSnapshot(),
    };
    expect(rec.snapshot.battle_id).toBe("b-1");
    expect(rec.winner).toBe("opponent");
  });
});
