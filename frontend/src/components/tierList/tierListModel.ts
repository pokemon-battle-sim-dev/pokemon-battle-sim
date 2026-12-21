import type { PokedexCatalog } from "../../types";

export const TIER_IDS = ["S", "A", "B", "C", "D"] as const;

export type TierId = (typeof TIER_IDS)[number];
export type TierMode = "daily" | "free";
export type TierRows = Record<TierId, string[]>;

export interface TierBoard {
  rows: TierRows;
  pool: string[];
}

export interface DailyTheme {
  id: string;
  species: readonly string[];
}

export interface SharedBoardPayload {
  v: 1;
  mode: TierMode;
  themeId?: string;
  rows: TierRows;
  pool: string[];
}

/** Tier accents are deliberately dark enough for white label text in both themes. */
export const TIER_COLORS: Record<TierId, string> = {
  S: "#e04562",
  A: "#d9682a",
  B: "#b58316",
  C: "#1e8f6b",
  D: "#3f73c7",
};

export const MAX_FREE_BOARD_SIZE = 30;
export const STORAGE_PREFIX = "pokemon-battle:tier-list:v1";

/**
 * Daily pools rotate deterministically by UTC calendar day. Every slug here is
 * present in the catalog; tests assert that so a content edit cannot silently
 * shrink a pool.
 */
export const DAILY_THEMES: readonly DailyTheme[] = [
  {
    id: "starters",
    species: [
      "bulbasaur",
      "charmander",
      "squirtle",
      "chikorita",
      "cyndaquil",
      "totodile",
      "treecko",
      "torchic",
      "mudkip",
      "turtwig",
      "chimchar",
      "piplup",
    ],
  },
  {
    id: "boxLegends",
    species: [
      "mewtwo",
      "lugia",
      "ho-oh",
      "kyogre",
      "groudon",
      "rayquaza",
      "dialga",
      "palkia",
      "giratina-altered",
      "reshiram",
      "zekrom",
      "xerneas",
      "yveltal",
      "solgaleo",
      "lunala",
      "zacian",
      "zamazenta",
      "koraidon",
      "miraidon",
    ],
  },
  {
    id: "eeveelutions",
    species: [
      "eevee",
      "vaporeon",
      "jolteon",
      "flareon",
      "espeon",
      "umbreon",
      "leafeon",
      "glaceon",
      "sylveon",
    ],
  },
  {
    id: "pseudoLegends",
    species: [
      "dragonite",
      "tyranitar",
      "salamence",
      "metagross",
      "garchomp",
      "hydreigon",
      "goodra",
      "kommo-o",
      "dragapult",
      "baxcalibur",
    ],
  },
  {
    id: "typeFavorites",
    species: [
      "pikachu",
      "charizard",
      "blastoise",
      "venusaur",
      "gengar",
      "dragonite",
      "lucario",
      "gardevoir",
      "garchomp",
      "tyranitar",
      "scizor",
      "weavile",
      "crobat",
      "snorlax",
    ],
  },
  {
    id: "battleAces",
    species: [
      "dragapult",
      "garchomp",
      "dragonite",
      "gholdengo",
      "flutter-mane",
      "urshifu-single-strike",
      "volcarona",
      "toxapex",
      "amoonguss",
      "incineroar",
      "rillaboom",
      "chien-pao",
    ],
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function emptyRows(): TierRows {
  return { S: [], A: [], B: [], C: [], D: [] };
}

export function emptyBoard(): TierBoard {
  return { rows: emptyRows(), pool: [] };
}

/** UTC date key (YYYY-MM-DD) used by the daily theme and export filename. */
export function getDailyDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function getDailyTheme(now: Date): DailyTheme {
  const utcDay = Math.floor(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / DAY_MS
  );
  const index = ((utcDay % DAILY_THEMES.length) + DAILY_THEMES.length) % DAILY_THEMES.length;
  return DAILY_THEMES[index];
}

export function getThemeById(id: string | null | undefined): DailyTheme | null {
  if (!id) return null;
  return DAILY_THEMES.find((theme) => theme.id === id) ?? null;
}

export function formatSpeciesName(key: string): string {
  return key
    .replace(/-/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function themeSpecies(theme: DailyTheme, catalog: PokedexCatalog): string[] {
  return theme.species.filter((key) => Boolean(catalog.pokemon[key]));
}

export function rankedKeys(rows: TierRows): Set<string> {
  const keys = new Set<string>();
  for (const tier of TIER_IDS) {
    for (const key of rows[tier]) keys.add(key);
  }
  return keys;
}

export function countRanked(rows: TierRows): number {
  return TIER_IDS.reduce((total, tier) => total + rows[tier].length, 0);
}

function sanitizeRowsForKeys(
  value: unknown,
  allowed: Set<string>,
  limit = Number.POSITIVE_INFINITY
): TierRows {
  const rows = emptyRows();
  if (!isRecord(value)) return rows;
  const seen = new Set<string>();
  for (const tier of TIER_IDS) {
    const list = value[tier];
    if (!Array.isArray(list)) continue;
    for (const key of list) {
      if (typeof key === "string" && allowed.has(key) && !seen.has(key)) {
        rows[tier].push(key);
        seen.add(key);
        if (seen.size >= limit) return rows;
      }
    }
  }
  return rows;
}

function sanitizePoolForKeys(
  value: unknown,
  rows: TierRows,
  allowed: Set<string>,
  limit = MAX_FREE_BOARD_SIZE
): string[] {
  const pool: string[] = [];
  if (!Array.isArray(value) || limit <= 0) return pool;
  const ranked = rankedKeys(rows);
  const seen = new Set<string>();
  for (const key of value) {
    if (
      typeof key === "string" &&
      allowed.has(key) &&
      !ranked.has(key) &&
      !seen.has(key)
    ) {
      pool.push(key);
      seen.add(key);
      if (pool.length >= limit) break;
    }
  }
  return pool;
}

/**
 * Validate a persisted/shared board against the catalog. Daily mode always
 * rebuilds the unranked pool from the active theme so a stale save never drops
 * a newly added daily species.
 */
export function sanitizeBoard(
  raw: unknown,
  catalog: PokedexCatalog,
  mode: TierMode,
  theme: DailyTheme | null
): TierBoard | null {
  if (!isRecord(raw) || !isRecord(raw.rows) || !Array.isArray(raw.pool)) return null;
  const catalogKeys = new Set(Object.keys(catalog.pokemon));

  if (mode === "daily" && theme) {
    const themeKeys = themeSpecies(theme, catalog);
    const allowed = new Set(themeKeys);
    const rows = sanitizeRowsForKeys(raw.rows, allowed);
    const ranked = rankedKeys(rows);
    return { rows, pool: themeKeys.filter((key) => !ranked.has(key)) };
  }

  if (mode === "free") {
    const rows = sanitizeRowsForKeys(raw.rows, catalogKeys, MAX_FREE_BOARD_SIZE);
    const remainingSlots = Math.max(0, MAX_FREE_BOARD_SIZE - countRanked(rows));
    const pool = sanitizePoolForKeys(raw.pool, rows, catalogKeys, remainingSlots);
    return { rows, pool };
  }

  return null;
}

export function initialBoardForTheme(
  catalog: PokedexCatalog,
  theme: DailyTheme
): TierBoard {
  return { rows: emptyRows(), pool: themeSpecies(theme, catalog) };
}

function copyRows(rows: TierRows): TierRows {
  return {
    S: [...rows.S],
    A: [...rows.A],
    B: [...rows.B],
    C: [...rows.C],
    D: [...rows.D],
  };
}

function withoutKey(board: TierBoard, key: string): TierRows {
  const rows = copyRows(board.rows);
  for (const tier of TIER_IDS) rows[tier] = rows[tier].filter((entry) => entry !== key);
  return rows;
}

/** Move a key from the pool or another tier into the end of `tier`. */
export function placeKey(board: TierBoard, key: string, tier: TierId): TierBoard {
  const rows = withoutKey(board, key);
  rows[tier] = [...rows[tier], key];
  return { rows, pool: board.pool.filter((entry) => entry !== key) };
}

/** Move a ranked key back to its previous unranked pool. */
export function unrankKey(board: TierBoard, key: string): TierBoard {
  const rows = withoutKey(board, key);
  const pool = board.pool.includes(key) ? board.pool : [...board.pool, key];
  return { rows, pool };
}

export function resetBoard(board: TierBoard): TierBoard {
  const rows = emptyRows();
  const pool = [...board.pool];
  const seen = new Set(pool);
  for (const tier of TIER_IDS) {
    for (const key of board.rows[tier]) {
      if (!seen.has(key)) {
        pool.push(key);
        seen.add(key);
      }
    }
  }
  return { rows, pool };
}

export function isKeyOnBoard(board: TierBoard, key: string): boolean {
  return board.pool.includes(key) || rankedKeys(board.rows).has(key);
}

export function addToFreePool(
  board: TierBoard,
  key: string,
  limit = MAX_FREE_BOARD_SIZE
): TierBoard {
  if (isKeyOnBoard(board, key)) return board;
  if (countRanked(board.rows) + board.pool.length >= limit) return board;
  return { rows: copyRows(board.rows), pool: [...board.pool, key] };
}

export function removeFromPool(board: TierBoard, key: string): TierBoard {
  return {
    rows: copyRows(board.rows),
    pool: board.pool.filter((entry) => entry !== key),
  };
}

export function freeBoardSize(board: TierBoard): number {
  return countRanked(board.rows) + board.pool.length;
}

/** Catalog-backed free-pool search; results exclude anything already on the board. */
export function searchSpeciesKeys(
  allKeys: readonly string[],
  query: string,
  exclude: ReadonlySet<string>,
  limit = 8
): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results: string[] = [];
  for (const key of allKeys) {
    if (exclude.has(key)) continue;
    if (
      key.includes(needle) ||
      formatSpeciesName(key).toLowerCase().includes(needle)
    ) {
      results.push(key);
      if (results.length >= limit) break;
    }
  }
  return results;
}

function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new TextDecoder().decode(bytes);
}

export interface BoardShareInput {
  mode: TierMode;
  themeId?: string;
  board: TierBoard;
}

/** URL-safe snapshot used by the Share button (the `tier` query parameter). */
export function encodeBoardPayload(input: BoardShareInput): string {
  const payload: SharedBoardPayload = {
    v: 1,
    mode: input.mode,
    ...(input.mode === "daily" && input.themeId ? { themeId: input.themeId } : {}),
    rows: copyRows(input.board.rows),
    pool: [...input.board.pool],
  };
  return toBase64Url(JSON.stringify(payload));
}

export function decodeBoardPayload(encoded: string | null | undefined): SharedBoardPayload | null {
  if (!encoded) return null;
  try {
    const parsed: unknown = JSON.parse(fromBase64Url(encoded));
    if (!isRecord(parsed) || parsed.v !== 1) return null;
    if (parsed.mode !== "daily" && parsed.mode !== "free") return null;
    if (!isRecord(parsed.rows) || !Array.isArray(parsed.pool)) return null;
    const rows = emptyRows();
    for (const tier of TIER_IDS) {
      const list = parsed.rows[tier];
      if (!Array.isArray(list) || list.some((key) => typeof key !== "string")) {
        return null;
      }
      rows[tier] = [...list];
    }
    if (parsed.pool.some((key) => typeof key !== "string")) return null;
    return {
      v: 1,
      mode: parsed.mode,
      ...(typeof parsed.themeId === "string" ? { themeId: parsed.themeId } : {}),
      rows,
      pool: [...parsed.pool],
    };
  } catch {
    return null;
  }
}

export function boardStorageKey(
  mode: TierMode,
  dateKey: string,
  themeId: string | null
): string {
  return mode === "daily"
    ? `${STORAGE_PREFIX}:daily:${dateKey}:${themeId ?? "default"}`
    : `${STORAGE_PREFIX}:free`;
}

export function posterFilename(
  mode: TierMode,
  dateKey: string,
  themeId: string | null
): string {
  return `pokemon-tier-list-${mode === "daily" ? themeId ?? "daily" : "free"}-${dateKey}.png`;
}
