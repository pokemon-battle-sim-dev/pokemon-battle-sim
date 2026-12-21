/**
 * Single source of truth for the app shell's navigation.
 *
 * The rail and the mobile dock / More sheet both read this manifest, so a
 * destination's label, icon, tone and grouping never drift between layouts.
 */

export type RailNavId =
  | "landing"
  | "team"
  | "pokedex"
  | "types"
  | "battle"
  | "daily"
  | "pvp"
  | "account";

export type RailIconName =
  | "home"
  | "team"
  | "pokedex"
  | "types"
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
  id: "play" | "library";
  labelKey: string;
  items: RailNavId[];
}

/** Pinned entries at the top of the rail (the reference's "primary" block). */
export const PRIMARY_RAIL_IDS: RailNavId[] = ["landing", "team", "pokedex"];

/** Quiet, never-folding sections below the pinned block. */
export const RAIL_GROUPS: RailGroup[] = [
  { id: "play", labelKey: "shell.groupPlay", items: ["battle", "daily", "pvp"] },
  { id: "library", labelKey: "shell.groupLibrary", items: ["types"] },
];

export const RAIL_ITEMS: Record<RailNavId, RailItem> = {
  landing: {
    id: "landing",
    labelKey: "nav.home",
    shortLabelKey: "shell.shortHome",
    icon: "home",
    tone: "var(--color-info)",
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
  types: {
    id: "types",
    labelKey: "nav.types",
    icon: "types",
    tone: "var(--color-accent)",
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
