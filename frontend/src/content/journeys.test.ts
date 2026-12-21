import { describe, expect, it } from "vitest";
import {
  JOURNEY_LEVELS,
  JOURNEY_MISSION_IDS,
  MISSION_XP,
  TOTAL_MISSIONS,
  TOTAL_XP,
  localizedText,
  type LocalizedText,
} from "./journeys";

const text = (value: LocalizedText) => [value.en, value.zh];

describe("journey content", () => {
  it("lays out six levels with the reference mission count", () => {
    expect(JOURNEY_LEVELS).toHaveLength(6);
    expect(JOURNEY_LEVELS.map((level) => level.missions.length)).toEqual([4, 4, 5, 4, 5, 5]);
    expect(TOTAL_MISSIONS).toBe(27);
    expect(TOTAL_XP).toBe(TOTAL_MISSIONS * MISSION_XP + JOURNEY_LEVELS.length * 120);
    expect(new Set(JOURNEY_MISSION_IDS).size).toBe(27);
    expect(new Set(JOURNEY_LEVELS.map((level) => level.badge.id)).size).toBe(6);
  });

  it("gives every id, title, hint and badge its English and Chinese text", () => {
    expect(JOURNEY_LEVELS).toHaveLength(6);
    for (const level of JOURNEY_LEVELS) {
      expect(text(level.title).every(Boolean)).toBe(true);
      expect(text(level.sub).every(Boolean)).toBe(true);
      expect(text(level.badge.name).every(Boolean)).toBe(true);
      for (const mission of level.missions) {
        expect(text(mission.title).every(Boolean)).toBe(true);
        expect(text(mission.hint).every(Boolean)).toBe(true);
      }
    }
  });

  it("points every instruction link at a hash route the app serves", () => {
    const served = new Set([
      "#/",
      "#/pokedex",
      "#/team",
      "#/account",
      "#/champion",
      "#/pvp",
      "#/ref/meta",
      "#/ref/tools",
      "#/ref/forum",
      "#/ref/battles-friends",
      "#/ref/pokepuzzle",
      "#/ref/quiz",
    ]);
    const links = JOURNEY_LEVELS.flatMap((level) => level.missions).filter((mission) => mission.to);
    expect(links.length).toBeGreaterThan(15);
    for (const mission of links) expect(served.has(mission.to as string)).toBe(true);
  });

  it("picks the interface language with a safe English fallback", () => {
    expect(localizedText(JOURNEY_LEVELS[0].title, "zh")).toBe(JOURNEY_LEVELS[0].title.zh);
    expect(localizedText(JOURNEY_LEVELS[0].title, "en")).toBe(JOURNEY_LEVELS[0].title.en);
    expect(localizedText(JOURNEY_LEVELS[0].title, "fr")).toBe(JOURNEY_LEVELS[0].title.en);
  });
});
