import { afterEach, describe, expect, it, vi } from "vitest";
import { KANTO_GYMS, KANTO_LEAGUE, KANTO_LEADERS, gymTier } from "../data/gyms";
import {
  EMPTY_GYM_PROGRESS,
  GYM_STORAGE_KEY,
  applyToGym,
  countersForType,
  cpRewardFor,
  difficultyForAceLevel,
  nextGym,
  readGymProgress,
  teamCounters,
  toggleBeaten,
  withdrawApplication,
  writeGymProgress,
} from "./gymGuide";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Kanto ladder data", () => {
  it("lists eight gym leaders followed by the Elite Four and the Champion in order", () => {
    expect(KANTO_LEADERS).toHaveLength(13);
    expect(KANTO_LEADERS.map((leader) => leader.order)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);
    expect(KANTO_GYMS).toHaveLength(8);
    expect(KANTO_LEAGUE).toHaveLength(5);
    expect(KANTO_GYMS.map((gym) => gym.name)).toEqual([
      "Brock",
      "Misty",
      "Lt. Surge",
      "Erika",
      "Koga",
      "Sabrina",
      "Blaine",
      "Giovanni",
    ]);
    expect(KANTO_LEAGUE.map((leader) => leader.name)).toEqual([
      "Lorelei",
      "Bruno",
      "Agatha",
      "Lance",
      "Blue",
    ]);
    expect(KANTO_GYMS.every((gym) => gym.badge !== null)).toBe(true);
    expect(gymTier(KANTO_GYMS[0])).toBe("gym");
    expect(gymTier(KANTO_LEADERS[8])).toBe("elite");
    expect(gymTier(KANTO_LEADERS[12])).toBe("champion");
    expect(KANTO_LEADERS[12].badge).toBeNull();
  });

  it("gives every leader a team and a type", () => {
    for (const leader of KANTO_LEADERS) {
      expect(leader.team.length).toBeGreaterThan(0);
      expect(leader.type.length).toBeGreaterThan(0);
      expect(leader.aceLevel).toBe(Math.max(...leader.team.map((member) => member.level)));
    }
  });
});

describe("difficulty and rewards", () => {
  it("grades a leader by their ace's level", () => {
    expect(difficultyForAceLevel(12)).toBe("easy");
    expect(difficultyForAceLevel(20)).toBe("easy");
    expect(difficultyForAceLevel(21)).toBe("medium");
    expect(difficultyForAceLevel(35)).toBe("medium");
    expect(difficultyForAceLevel(36)).toBe("hard");
    expect(difficultyForAceLevel(50)).toBe("hard");
    expect(difficultyForAceLevel(51)).toBe("expert");
    expect(difficultyForAceLevel(65)).toBe("expert");
  });

  it("pays more CP for harder leaders", () => {
    expect(cpRewardFor("easy")).toBe(100);
    expect(cpRewardFor("medium")).toBe(150);
    expect(cpRewardFor("hard")).toBe(250);
    expect(cpRewardFor("expert")).toBe(400);
    const rewards = KANTO_LEADERS.map((leader) => cpRewardFor(difficultyForAceLevel(leader.aceLevel)));
    expect(rewards[0]).toBe(100);
    expect(rewards[12]).toBe(400);
  });
});

describe("team counters", () => {
  it("ranks the attacking types that hit the most team members, 4× first", () => {
    const rows = teamCounters([["rock", "ground"]]);
    expect(rows.map((row) => row.type)).toEqual(["grass", "water", "fighting", "ground"]);
    // One member: Grass and Water each hit it for 4× (one hit, one quad).
    expect(rows[0]).toMatchObject({ hits: 1, quad: 1, resisted: 0, of: 1 });
    expect(rows[2]).toMatchObject({ hits: 1, quad: 0, of: 1 });
    expect(rows.every((row) => row.hits > 0)).toBe(true);
  });

  it("counts one member twice when it is weak to the same type as another", () => {
    const rows = teamCounters([
      ["water"],
      ["water"],
      ["grass"],
    ]);
    expect(rows[0]).toMatchObject({ type: "electric", hits: 2, resisted: 1, of: 3 });
    expect(rows[1]).toMatchObject({ type: "grass", hits: 2, resisted: 1, of: 3 });
  });

  it("returns nothing for an empty or unknown team instead of throwing", () => {
    expect(teamCounters([])).toEqual([]);
    expect(teamCounters([[], []])).toEqual([]);
    expect(teamCounters([["not-a-type"]])).toEqual([]);
  });

  it("lists the attacking types that beat a single type", () => {
    expect(countersForType("rock")).toEqual(["fighting", "grass", "ground", "steel", "water"]);
    expect(countersForType("normal")).toEqual(["fighting"]);
    expect(countersForType("not-a-type")).toEqual([]);
  });
});

describe("device-local gym progress", () => {
  it("starts empty when nothing is stored or the stored value is corrupt", () => {
    vi.stubGlobal("window", { localStorage: memoryStorage() });
    expect(readGymProgress()).toEqual(EMPTY_GYM_PROGRESS);

    vi.stubGlobal("window", { localStorage: memoryStorage({ [GYM_STORAGE_KEY]: "{oops" }) });
    expect(readGymProgress()).toEqual(EMPTY_GYM_PROGRESS);

    vi.stubGlobal("window", { localStorage: memoryStorage({ [GYM_STORAGE_KEY]: "null" }) });
    expect(readGymProgress()).toEqual(EMPTY_GYM_PROGRESS);
  });

  it("keeps only valid beaten orders and applied timestamps", () => {
    const raw = JSON.stringify({
      beaten: [9, 1, 1, 0, 14, 2.5, "3", null],
      applied: { brock: "2026-01-01T00:00:00.000Z", misty: 7, empty: "" },
    });
    vi.stubGlobal("window", { localStorage: memoryStorage({ [GYM_STORAGE_KEY]: raw }) });
    expect(readGymProgress()).toEqual({
      beaten: [1, 9],
      applied: { brock: "2026-01-01T00:00:00.000Z" },
    });
  });

  it("round-trips through localStorage", () => {
    const storage = memoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    const next = { beaten: [1, 2], applied: { brock: "2026-01-01T00:00:00.000Z" } };
    writeGymProgress(next);
    expect(JSON.parse(storage.getItem(GYM_STORAGE_KEY) ?? "{}")).toEqual(next);
    expect(readGymProgress()).toEqual(next);
  });

  it("toggles a beaten mark on and off, keeping orders sorted", () => {
    const one = toggleBeaten(EMPTY_GYM_PROGRESS, 3);
    expect(one.beaten).toEqual([3]);
    const two = toggleBeaten(one, 1);
    expect(two.beaten).toEqual([1, 3]);
    expect(toggleBeaten(two, 1).beaten).toEqual([3]);
    // The original value is not mutated.
    expect(EMPTY_GYM_PROGRESS.beaten).toEqual([]);
  });

  it("records an application with its timestamp and withdraws it again", () => {
    const at = "2026-12-22T01:00:00.000Z";
    const applied = applyToGym(EMPTY_GYM_PROGRESS, "brock", at);
    expect(applied.applied).toEqual({ brock: at });
    expect(EMPTY_GYM_PROGRESS.applied).toEqual({});
    const withdrawn = withdrawApplication(applied, "brock");
    expect(withdrawn.applied).toEqual({});
    expect(applied.applied).toEqual({ brock: at });
    // Withdrawing something that was never applied is a no-op.
    expect(withdrawApplication(EMPTY_GYM_PROGRESS, "missing").applied).toEqual({});
  });

  it("points at the first unbeat gym and stops once all eight are earned", () => {
    expect(nextGym(KANTO_GYMS, [])?.name).toBe("Brock");
    expect(nextGym(KANTO_GYMS, [1, 2])?.name).toBe("Lt. Surge");
    const all = KANTO_GYMS.map((gym) => gym.order);
    expect(nextGym(KANTO_GYMS, all)).toBeNull();
  });
});
