import { describe, expect, it } from "vitest";
import { JOURNEY_LEVELS, JOURNEY_MISSION_IDS, TOTAL_MISSIONS } from "../content/journeys";
import {
  JOURNEY_PROGRESS_KEY,
  countDone,
  firstOpenLevelId,
  levelProgress,
  overallProgress,
  readCompletedMissions,
  toggleMission,
  writeCompletedMissions,
} from "./journeyProgress";

function memoryStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const [first, second] = JOURNEY_LEVELS;

describe("journey progress storage", () => {
  it("treats missing, malformed and unknown data as no progress", () => {
    expect(readCompletedMissions(memoryStorage())).toEqual([]);
    expect(readCompletedMissions(memoryStorage({ [JOURNEY_PROGRESS_KEY]: "{not json" }))).toEqual([]);
    expect(readCompletedMissions(memoryStorage({ [JOURNEY_PROGRESS_KEY]: '{"a":1}' }))).toEqual([]);
    expect(
      readCompletedMissions(
        memoryStorage({
          [JOURNEY_PROGRESS_KEY]: JSON.stringify([JOURNEY_MISSION_IDS[0], "ghost-mission", 3, JOURNEY_MISSION_IDS[0]]),
        })
      )
    ).toEqual([JOURNEY_MISSION_IDS[0]]);
    expect(readCompletedMissions(null)).toEqual([]);
  });

  it("reads back what it writes and drops unknown ids on the way out", () => {
    const storage = memoryStorage();
    writeCompletedMissions([first.missions[0].id, "ghost-mission", second.missions[1].id], storage);
    expect(storage.data.get(JOURNEY_PROGRESS_KEY)).toBe(
      JSON.stringify([first.missions[0].id, second.missions[1].id])
    );
    expect(readCompletedMissions(storage)).toEqual([first.missions[0].id, second.missions[1].id]);
  });

  it("survives a storage that refuses to write", () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };
    expect(() => writeCompletedMissions([first.missions[0].id], storage)).not.toThrow();
  });

  it("toggles a known mission on and off and ignores unknown ids", () => {
    const id = first.missions[0].id;
    const on = toggleMission([], id);
    expect(on).toEqual([id]);
    expect(toggleMission(on, id)).toEqual([]);
    expect(toggleMission([], "ghost-mission")).toEqual([]);
    expect(toggleMission(on, "ghost-mission")).toEqual([id]);
  });
});

describe("journey progress figures", () => {
  it("counts a level's ticked missions", () => {
    expect(countDone(first, [])).toBe(0);
    expect(countDone(first, [first.missions[0].id, second.missions[0].id])).toBe(1);
  });

  it("awards the journey bonus only once the whole level is done", () => {
    const almost = first.missions.slice(0, -1).map((mission) => mission.id);
    expect(levelProgress(first, almost)).toEqual({
      done: first.missions.length - 1,
      total: first.missions.length,
      complete: false,
      xp: (first.missions.length - 1) * 40,
    });
    const all = first.missions.map((mission) => mission.id);
    expect(levelProgress(first, all)).toEqual({
      done: first.missions.length,
      total: first.missions.length,
      complete: true,
      xp: first.missions.length * 40 + 120,
    });
  });

  it("accepts the ladder's own XP values", () => {
    const all = first.missions.map((mission) => mission.id);
    expect(levelProgress(first, all, 50, 0).xp).toBe(first.missions.length * 50);
  });

  it("rolls levels up into overall missions and badges", () => {
    const empty = overallProgress(JOURNEY_LEVELS, []);
    expect(empty).toEqual({
      done: 0,
      total: TOTAL_MISSIONS,
      badgesEarned: 0,
      badgesTotal: 6,
      complete: false,
    });

    const firstLevelDone = first.missions.map((mission) => mission.id);
    const oneBadge = overallProgress(JOURNEY_LEVELS, firstLevelDone);
    expect(oneBadge.badgesEarned).toBe(1);
    expect(oneBadge.done).toBe(first.missions.length);
    expect(oneBadge.complete).toBe(false);

    const everything = overallProgress(JOURNEY_LEVELS, [...JOURNEY_MISSION_IDS]);
    expect(everything).toEqual({
      done: 27,
      total: 27,
      badgesEarned: 6,
      badgesTotal: 6,
      complete: true,
    });
  });

  it("opens the first unfinished level and nothing once the ladder is complete", () => {
    expect(firstOpenLevelId(JOURNEY_LEVELS, [])).toBe(first.id);
    const firstLevelDone = first.missions.map((mission) => mission.id);
    expect(firstOpenLevelId(JOURNEY_LEVELS, firstLevelDone)).toBe(second.id);
    expect(firstOpenLevelId(JOURNEY_LEVELS, [...JOURNEY_MISSION_IDS])).toBeNull();
  });
});
