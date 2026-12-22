import { describe, expect, it } from "vitest";
import {
  MOBILE_TAB_IDS,
  PRIMARY_RAIL_IDS,
  RAIL_COLLAPSE_BREAKPOINT,
  RAIL_GROUPS,
  RAIL_ITEMS,
  RAIL_ROUTES,
  RAIL_STORAGE_KEY,
  SUPPORT_URL,
  findRailRouteByHash,
  parseGuideHash,
  parseRailPreference,
  parseRefHash,
  readRailPreference,
  resolveRailCollapsed,
  writeRailPreference,
  type RailNavId,
} from "./nav";

const railIds = RAIL_GROUPS.flatMap((group) => group.items);
const allIds = Object.keys(RAIL_ITEMS) as RailNavId[];

describe("shell navigation manifest", () => {
  it("pins the six reference primary destinations, then three quiet groups", () => {
    expect(RAIL_GROUPS.map((group) => group.id)).toEqual([
      "primary",
      "competitive",
      "games",
      "pokedata",
    ]);
    expect(RAIL_GROUPS.map((group) => group.items.length)).toEqual([7, 3, 9, 3]);
    expect(RAIL_GROUPS[0].labelKey).toBe("");
    expect(RAIL_GROUPS[0].items).toEqual([
      "landing",
      "journeys",
      "pool",
      "team",
      "pokedex",
      "forum",
      "myTeams",
    ]);
    expect(PRIMARY_RAIL_IDS).toEqual(RAIL_GROUPS[0].items);
    expect(RAIL_GROUPS[2].items).toContain("battle");
    expect(RAIL_GROUPS[2].items).toContain("tower");
    expect(RAIL_GROUPS[2].items).toContain("pvp");
    expect(RAIL_GROUPS[3].items).toEqual(["library", "types", "gyms"]);
  });

  it("groups the 22 rail entries and keeps the two legacy ids fresh", () => {
    expect(allIds).toHaveLength(24);
    expect(railIds).toHaveLength(22);
    expect(new Set(railIds).size).toBe(railIds.length);
    expect([...railIds, "daily", "account"].sort()).toEqual([...allIds].sort());
    for (const legacyId of ["daily", "account"] as const) {
      expect(railIds).not.toContain(legacyId);
      expect(RAIL_ROUTES[legacyId]).toBeDefined();
    }
  });

  it("keeps the four primary destinations plus More on the phone dock", () => {
    const legacyPlay = ["daily"];
    expect(MOBILE_TAB_IDS).toEqual(["landing", "team", "pokedex", "battle"]);
    expect(MOBILE_TAB_IDS.every((id) => allIds.includes(id))).toBe(true);
    // The phone dock mirrors the reference primary block for now; its "More"
    // sheet also carries the remaining Play entries and Account.
    const railTail = railIds.filter((id) => !MOBILE_TAB_IDS.includes(id));
    expect(railTail).toHaveLength(18);
    expect(railTail).toEqual(
      expect.arrayContaining(["journeys", "forum", "myTeams", "tower", "pvp", "quiz", "types", "gyms", "pool"])
    );
    expect([...railTail, ...legacyPlay, "account"].sort()).toEqual([
      ...allIds.filter((id) => !["landing", "team", "pokedex", "battle"].includes(id)),
    ].sort());
  });

  it("gives every destination one route entry, including existing paths", () => {
    expect(Object.keys(RAIL_ROUTES).sort()).toEqual([...allIds].sort());
    expect(RAIL_ROUTES.team).toEqual({ page: "team", path: "#/team" });
    expect(RAIL_ROUTES.pokedex).toEqual({ page: "pokedex", path: "#/pokedex" });
    expect(RAIL_ROUTES.types).toEqual({ page: "types", path: "#/types" });
    expect(RAIL_ROUTES.library).toEqual({ page: "library", path: "#/ref/library" });
    expect(RAIL_ROUTES.champion).toEqual({ page: "champion", path: "#/champion" });
    expect(RAIL_ROUTES.tower).toEqual({ page: "tower", path: "#/tower" });
    expect(RAIL_ROUTES.myTeams).toEqual({ page: "teams", path: "#/teams" });
    expect(RAIL_ROUTES.guides).toEqual({ page: "guides", path: "#/guides" });
    expect(RAIL_ROUTES.quiz).toEqual({ page: "quiz", path: "#/quiz" });
    expect(RAIL_ROUTES.account.page).toBe("account");
  });

  it("resolves full rail hashes, the empty home hash and rejects partial paths", () => {
    expect(findRailRouteByHash("")).toMatchObject({ id: "landing", page: "landing" });
    expect(findRailRouteByHash("#")).toMatchObject({ id: "landing", page: "landing" });
    expect(findRailRouteByHash("#/")).toMatchObject({ id: "landing", page: "landing" });
    expect(findRailRouteByHash("#/quiz")).toMatchObject({ id: "quiz", page: "quiz" });
    expect(findRailRouteByHash("#/ref/quiz")).toMatchObject({ id: "quiz", page: "quiz" });
    expect(findRailRouteByHash("#/types")).toMatchObject({ id: "types", page: "types" });
    expect(findRailRouteByHash("#/battle/abc")).toBeNull();
    expect(findRailRouteByHash("#/ref/unknown")).toBeNull();
    expect(findRailRouteByHash("#/unknown")).toBeNull();
  });

  it("returns a reference page id only for the generic ref route", () => {
    expect(parseRefHash("#/ref/battles-friends")).toBe("battlesFriends");
    // Gyms is a native page now (WP12), so the old reference hash is not a route.
    expect(parseRefHash("#/ref/gyms")).toBeNull();
    expect(findRailRouteByHash("#/gyms")?.id).toBe("gyms");
    expect(parseRefHash("#/types")).toBeNull();
    expect(parseRefHash("#/ref/unknown")).toBeNull();
  });

  it("resolves the Guides index, article slugs and rejects anything else", () => {
    expect(parseGuideHash("#/guides")).toBe("");
    expect(parseGuideHash("#/guides/first-vgc-team")).toBe("first-vgc-team");
    expect(parseGuideHash("#/guides/does-not-exist")).toBe("does-not-exist");
    expect(parseGuideHash("#/guides/")).toBeNull();
    expect(parseGuideHash("#/guides/a/b")).toBeNull();
    expect(parseGuideHash("#/guides/First")).toBeNull();
    expect(parseGuideHash("#/team")).toBeNull();
    expect(parseRefHash("#/ref/guides")).toBeNull();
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
