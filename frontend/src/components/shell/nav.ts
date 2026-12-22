/**
 * Single source of truth for the app shell's navigation.
 *
 * The rail and the mobile dock / More sheet both read this manifest, so a
 * destination's label, icon, tone, route and grouping never drift between
 * layouts. Existing routes keep their ids and paths; the full reference rail
 * adds read-only placeholder destinations behind the generic `ref` page.
 */

import type { Page } from "../../App";

export type RailNavId =
  | "landing"
  | "journeys"
  | "team"
  | "pokedex"
  | "forum"
  | "myTeams"
  | "meta"
  | "tools"
  | "guides"
  | "games"
  | "pokepuzzle"
  | "champion"
  | "tower"
  | "tierlist"
  | "quiz"
  | "battlesFriends"
  | "library"
  | "types"
  | "gyms"
  | "pool"
  | "battle"
  | "daily"
  | "pvp"
  | "account";

export type RailIconName =
  | "home"
  | "journeys"
  | "team"
  | "pokedex"
  | "forum"
  | "myTeams"
  | "meta"
  | "tools"
  | "guides"
  | "games"
  | "pokepuzzle"
  | "champion"
  | "tower"
  | "tierlist"
  | "quiz"
  | "battlesFriends"
  | "library"
  | "types"
  | "gyms"
  | "pool"
  | "battle"
  | "daily"
  | "pvp"
  | "account";

export interface RailItem {
  id: RailNavId;
  /** i18n key for the full destination name. */
  labelKey: string;
  /** i18n key for the compact label used by the mobile dock's active pill. */
  shortLabelKey?: string;
  icon: RailIconName;
  /** Semantic colour role used for the icon tile's tone. */
  tone: string;
}

export interface RailGroup {
  id: "primary" | "competitive" | "games" | "pokedata";
  labelKey: string;
  items: RailNavId[];
}

export interface RailRouteEntry {
  page: Page;
  path: string;
}

export interface ResolvedRailRoute extends RailRouteEntry {
  id: RailNavId;
}

/** Every rail destination maps to a page and a hash path. */
export const RAIL_ROUTES: Record<RailNavId, RailRouteEntry> = {
  landing: { page: "landing", path: "#/" },
  journeys: { page: "journeys", path: "#/journeys" },
  team: { page: "team", path: "#/team" },
  pokedex: { page: "pokedex", path: "#/pokedex" },
  forum: { page: "ref", path: "#/ref/forum" },
  myTeams: { page: "teams", path: "#/teams" },
  meta: { page: "ref", path: "#/ref/meta" },
  tools: { page: "ref", path: "#/ref/tools" },
  guides: { page: "guides", path: "#/guides" },
  games: { page: "games", path: "#/games" },
  pokepuzzle: { page: "pokepuzzle", path: "#/pokepuzzle" },
  champion: { page: "champion", path: "#/champion" },
  tower: { page: "tower", path: "#/tower" },
  tierlist: { page: "ref", path: "#/ref/tierlist" },
  quiz: { page: "quiz", path: "#/quiz" },
  battlesFriends: { page: "ref", path: "#/ref/battles-friends" },
  library: { page: "library", path: "#/ref/library" },
  types: { page: "types", path: "#/types" },
  gyms: { page: "gyms", path: "#/gyms" },
  pool: { page: "pool", path: "#/pool" },
  battle: { page: "battle", path: "#/battle" },
  daily: { page: "daily", path: "#/daily-challenge" },
  pvp: { page: "pvp", path: "#/pvp" },
  account: { page: "account", path: "#/account" },
};

/** The four quiet sections of the desktop rail (19 entries including Tower). */
export const RAIL_GROUPS: RailGroup[] = [
  {
    id: "primary",
    labelKey: "",
    items: ["landing", "journeys", "pool", "team", "pokedex", "forum", "myTeams"],
  },
  {
    id: "competitive",
    labelKey: "shell.groupCompetitive",
    items: ["meta", "tools", "guides"],
  },
  {
    id: "games",
    labelKey: "shell.groupGames",
    items: [
      "games",
      "battle",
      "pokepuzzle",
      "champion",
      "tower",
      "pvp",
      "tierlist",
      "quiz",
      "battlesFriends",
    ],
  },
  {
    id: "pokedata",
    labelKey: "shell.groupPokeData",
    items: ["library", "types", "gyms"],
  },
];

/** Pinned entries at the top of the rail (the reference's "primary" block). */
export const PRIMARY_RAIL_IDS: RailNavId[] =
  RAIL_GROUPS.find((group) => group.id === "primary")?.items ?? [];

export const RAIL_ITEMS: Record<RailNavId, RailItem> = {
  landing: {
    id: "landing",
    labelKey: "nav.home",
    shortLabelKey: "shell.shortHome",
    icon: "home",
    tone: "var(--color-info)",
  },
  journeys: {
    id: "journeys",
    labelKey: "nav.journeys",
    icon: "journeys",
    tone: "var(--color-success)",
  },
  team: {
    id: "team",
    labelKey: "nav.team",
    shortLabelKey: "shell.shortTeam",
    icon: "team",
    tone: "var(--color-success)",
  },
  pokedex: {
    id: "pokedex",
    labelKey: "nav.pokedex",
    shortLabelKey: "shell.shortPokedex",
    icon: "pokedex",
    tone: "var(--color-danger)",
  },
  forum: {
    id: "forum",
    labelKey: "nav.forum",
    icon: "forum",
    tone: "var(--color-info)",
  },
  myTeams: {
    id: "myTeams",
    labelKey: "nav.myTeams",
    icon: "myTeams",
    tone: "var(--color-primary)",
  },
  meta: {
    id: "meta",
    labelKey: "nav.meta",
    icon: "meta",
    tone: "var(--color-warning)",
  },
  tools: {
    id: "tools",
    labelKey: "nav.tools",
    icon: "tools",
    tone: "var(--color-info)",
  },
  guides: {
    id: "guides",
    labelKey: "nav.guides",
    icon: "guides",
    tone: "var(--color-accent)",
  },
  games: {
    id: "games",
    labelKey: "nav.games",
    icon: "games",
    tone: "var(--color-primary)",
  },
  pokepuzzle: {
    id: "pokepuzzle",
    labelKey: "nav.pokepuzzle",
    icon: "pokepuzzle",
    tone: "var(--color-accent)",
  },
  champion: {
    id: "champion",
    labelKey: "nav.champion",
    icon: "champion",
    tone: "var(--color-warning)",
  },
  tower: {
    id: "tower",
    labelKey: "nav.tower",
    icon: "tower",
    tone: "var(--color-danger)",
  },
  tierlist: {
    id: "tierlist",
    labelKey: "nav.tierlist",
    icon: "tierlist",
    tone: "var(--color-info)",
  },
  quiz: {
    id: "quiz",
    labelKey: "nav.quiz",
    icon: "quiz",
    tone: "var(--color-success)",
  },
  battlesFriends: {
    id: "battlesFriends",
    labelKey: "nav.battlesFriends",
    icon: "battlesFriends",
    tone: "var(--color-info)",
  },
  library: {
    id: "library",
    labelKey: "nav.library",
    icon: "library",
    tone: "var(--color-accent)",
  },
  types: {
    id: "types",
    labelKey: "nav.types",
    icon: "types",
    tone: "var(--color-accent)",
  },
  gyms: {
    id: "gyms",
    labelKey: "nav.gyms",
    icon: "gyms",
    tone: "var(--color-warning)",
  },
  pool: {
    id: "pool",
    labelKey: "nav.pool",
    icon: "pool",
    tone: "var(--color-success)",
  },
  battle: {
    id: "battle",
    labelKey: "nav.battle",
    shortLabelKey: "shell.shortBattle",
    icon: "battle",
    tone: "var(--color-warning)",
  },
  daily: {
    id: "daily",
    labelKey: "nav.daily",
    shortLabelKey: "shell.shortDaily",
    icon: "daily",
    tone: "var(--color-primary)",
  },
  pvp: {
    id: "pvp",
    labelKey: "nav.pvp",
    icon: "pvp",
    tone: "var(--color-info)",
  },
  account: {
    id: "account",
    labelKey: "nav.account",
    icon: "account",
    tone: "var(--color-primary)",
  },
};

/** Phone dock: four destinations plus the More sheet. */
export const MOBILE_TAB_IDS: RailNavId[] = ["landing", "team", "pokedex", "battle"];

/**
 * Resolves a hash path against RAIL_ROUTES. An empty hash is the home route.
 * Returns null for unknown or partial paths (for example #/battle/{id}).
 */
export function findRailRouteByHash(hash: string): ResolvedRailRoute | null {
  const normalized = hash === "" || hash === "#" ? "#/" : hash;
  // Legacy prototype URL kept as an alias so old links land on the real quiz.
  if (normalized === "#/ref/quiz") {
    return { id: "quiz", ...RAIL_ROUTES.quiz };
  }
  // Same courtesy for the old puzzle status-page URL.
  if (normalized === "#/ref/pokepuzzle") {
    return { id: "pokepuzzle", ...RAIL_ROUTES.pokepuzzle };
  }
  const id = (Object.keys(RAIL_ROUTES) as RailNavId[]).find(
    (candidate) => RAIL_ROUTES[candidate].path === normalized
  );
  return id ? { id, ...RAIL_ROUTES[id] } : null;
}

/** Returns the reference destination id for a `#/ref/{pageId}` hash. */
export function parseRefHash(hash: string): RailNavId | null {
  const route = findRailRouteByHash(hash);
  return route?.page === "ref" ? route.id : null;
}

/**
 * Resolves a Guides hash: `#/guides` → `""` (the index),
 * `#/guides/{slug}` → the slug, anything else → null.
 */
export function parseGuideHash(hash: string): string | null {
  const normalized = hash === "" || hash === "#" ? "#/" : hash;
  if (normalized === RAIL_ROUTES.guides.path) return "";
  const prefix = `${RAIL_ROUTES.guides.path}/`;
  if (!normalized.startsWith(prefix)) return null;
  const slug = normalized.slice(prefix.length);
  return /^[a-z0-9-]+$/.test(slug) ? slug : null;
}

export const RAIL_STORAGE_KEY = "pokemon-battle:rail";
export const RAIL_COLLAPSE_BREAKPOINT = 1280;

/** The rail's Support pill opens the project home in a new tab. */
export const SUPPORT_URL = "https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim";

export type RailPreference = "expanded" | "collapsed";

/**
 * Accepts both the readable values written by this shell and the legacy
 * boolean strings, so a stored preference never becomes an invalid width.
 */
export function parseRailPreference(raw: string | null | undefined): RailPreference | null {
  if (raw === "collapsed" || raw === "1") return "collapsed";
  if (raw === "expanded" || raw === "0") return "expanded";
  return null;
}

/**
 * With no stored preference the rail is open on a comfortable desktop and
 * folds on narrower desktops (1024–1279px). A user's explicit choice always wins.
 */
export function resolveRailCollapsed(
  preference: RailPreference | null,
  viewportWidth: number
): boolean {
  if (preference) return preference === "collapsed";
  return viewportWidth < RAIL_COLLAPSE_BREAKPOINT;
}

export function readRailPreference(
  storage?: Pick<Storage, "getItem"> | null
): RailPreference | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    return parseRailPreference(store?.getItem(RAIL_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeRailPreference(
  preference: RailPreference,
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    store?.setItem(RAIL_STORAGE_KEY, preference);
  } catch {
    // Private mode / blocked storage: the in-memory state still works.
  }
}
