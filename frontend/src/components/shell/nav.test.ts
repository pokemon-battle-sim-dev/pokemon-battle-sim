import { describe, expect, it } from "vitest";
import {
  MOBILE_TAB_IDS,
  PRIMARY_RAIL_IDS,
  RAIL_COLLAPSE_BREAKPOINT,
  RAIL_GROUPS,
  RAIL_ITEMS,
  RAIL_STORAGE_KEY,
  SUPPORT_URL,
  parseRailPreference,
  readRailPreference,
  resolveRailCollapsed,
  writeRailPreference,
} from "./nav";

describe("shell navigation manifest", () => {
  it("keeps each destination in exactly one rail slot", () => {
    const grouped = [...PRIMARY_RAIL_IDS, ...RAIL_GROUPS.flatMap((group) => group.items)];
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(grouped).toEqual(
      expect.arrayContaining(Object.keys(RAIL_ITEMS).filter((id) => id !== "account"))
    );
    expect(grouped).toContain("daily");
    expect(grouped).toContain("types");
    expect(grouped).toContain("pvp");
  });

  it("uses the four primary destinations plus More on the phone dock", () => {
    expect(MOBILE_TAB_IDS).toEqual(["landing", "team", "pokedex", "battle"]);
  });

  it("points the rail's Support entry at this project", () => {
    expect(SUPPORT_URL).toBe("https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim");
  });
});

describe("rail preference", () => {
  it("accepts readable and legacy boolean values", () => {
    expect(parseRailPreference("collapsed")).toBe("collapsed");
    expect(parseRailPreference("expanded")).toBe("expanded");
    expect(parseRailPreference("1")).toBe("collapsed");
    expect(parseRailPreference("0")).toBe("expanded");
    expect(parseRailPreference("side")).toBeNull();
    expect(parseRailPreference(null)).toBeNull();
  });

  it("opens on wide desktops and folds below the breakpoint without a preference", () => {
    expect(RAIL_COLLAPSE_BREAKPOINT).toBe(1280);
    expect(resolveRailCollapsed(null, 1440)).toBe(false);
    expect(resolveRailCollapsed(null, 1279)).toBe(true);
    expect(resolveRailCollapsed("expanded", 1200)).toBe(false);
    expect(resolveRailCollapsed("collapsed", 1440)).toBe(true);
  });

  it("round-trips a preference through storage and survives a throwing store", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
    };
    writeRailPreference("collapsed", storage);
    expect(memory.get(RAIL_STORAGE_KEY)).toBe("collapsed");
    expect(readRailPreference(storage)).toBe("collapsed");

    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readRailPreference(broken)).toBeNull();
  });
});
