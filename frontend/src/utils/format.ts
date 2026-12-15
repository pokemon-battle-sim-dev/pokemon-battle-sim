// Formatting helpers, color palettes and status metadata (mirrors src/ui/components.py).
// Display labels are localized via i18next; data names (species/moves/abilities)
// stay in their PokéAPI English form.

import i18n from "../i18n";

export const MOVE_TYPE_COLORS: Record<string, string> = {
  normal: "#8a8f98",
  fire: "#e8754d",
  water: "#4f8edb",
  electric: "#d6a91d",
  grass: "#55a66b",
  ice: "#56aeb2",
  fighting: "#c45151",
  poison: "#9a62b3",
  ground: "#b98b45",
  flying: "#7387cf",
  psychic: "#cf5e89",
  bug: "#7b9d38",
  rock: "#988044",
  ghost: "#7564a8",
  dragon: "#6256bd",
  dark: "#5f5e68",
  steel: "#7d8a9c",
  fairy: "#c875a2",
};

export const typeColor = (t: string): string => MOVE_TYPE_COLORS[t] ?? "#77839a";

export const titleCase = (s: string): string =>
  s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Localized type label (e.g. "Fire" / "火"). */
export const typeName = (t: string): string =>
  i18n.t(`type.${t}`, { defaultValue: titleCase(t) });

/** Localized stat name (normalizes PokéAPI "special-attack" → "sp_attack"). */
export function statName(key: string): string {
  const norm =
    key === "special-attack"
      ? "sp_attack"
      : key === "special-defense"
        ? "sp_defense"
        : key.replace(/-/g, "_");
  return i18n.t(`stat.${norm}`, { defaultValue: titleCase(key) });
}

/** Localized move damage-class label ("physical"/"special"/"status"). */
export const moveClassName = (cls: string): string =>
  i18n.t(`moveClass.${cls}`, { defaultValue: titleCase(cls) });

/** Localized weather label. */
export const weatherName = (key: string): string =>
  i18n.t(`weather.${key}`, { defaultValue: key });

/** Localized terrain label. */
export const terrainName = (key: string): string =>
  i18n.t(`terrain.${key}`, { defaultValue: key });

/** Localized status-condition label. */
export const statusLabel = (key: string): string =>
  i18n.t(`status.${key}`, { defaultValue: key });

export interface StatusMeta {
  label: string;
  abbr: string;
  color: string;
}

// Primary (persistent) status conditions (labels come from i18n).
const STATUS_META: Record<string, Omit<StatusMeta, "label">> = {
  burn: { abbr: "BRN", color: "#e8853b" },
  poison: { abbr: "PSN", color: "#9a62b3" },
  "badly-poison": { abbr: "PSN", color: "#9a62b3" },
  paralysis: { abbr: "PAR", color: "#d6a91d" },
  sleep: { abbr: "SLP", color: "#8a8f98" },
  freeze: { abbr: "FRZ", color: "#56aeb2" },
};

// Volatile (temporary) statuses the engine tracks that we surface compactly.
const VOLATILE_STATUS_META: Record<string, Omit<StatusMeta, "label">> = {
  confusion: { abbr: "CNF", color: "#cf5e89" },
  "leech-seed": { abbr: "SEED", color: "#55a66b" },
  taunt: { abbr: "TAUNT", color: "#c45151" },
  torment: { abbr: "TORM", color: "#c45151" },
  curse: { abbr: "CURSE", color: "#7564a8" },
  flinch: { abbr: "FLINCH", color: "#d6a91d" },
  ingrain: { abbr: "ROOT", color: "#55a66b" },
  "perish-song": { abbr: "PERISH", color: "#7564a8" },
  imprison: { abbr: "IMP", color: "#5f5e68" },
  protect: { abbr: "PROT", color: "#8a8f98" },
  substitute: { abbr: "SUB", color: "#7d8a9c" },
};

const VISIBLE_VOLATILE_KEYS = Object.keys(VOLATILE_STATUS_META);

export const statusMeta = (status: string | null): StatusMeta | null => {
  if (!status) return null;
  const meta = STATUS_META[status];
  return {
    label: statusLabel(status),
    abbr: meta?.abbr ?? status.toUpperCase(),
    color: meta?.color ?? "#8a8f98",
  };
};

export const volatileStatusMeta = (status: string): StatusMeta => {
  const meta = VOLATILE_STATUS_META[status];
  return {
    label: statusLabel(status),
    abbr: meta?.abbr ?? status.toUpperCase(),
    color: meta?.color ?? "#8a8f98",
  };
};

/** Volatile statuses surfaced as compact chips (in a stable display order). */
export const visibleVolatileStatuses = (volatile: Record<string, number>): string[] =>
  VISIBLE_VOLATILE_KEYS.filter((key) => {
    const value = volatile?.[key];
    return value != null && (!(typeof value === "number") || value > 0);
  });

// The stat stages the battle engine tracks, in display order.
export const STAT_STAGE_KEYS = [
  "attack",
  "defense",
  "sp_attack",
  "sp_defense",
  "speed",
  "accuracy",
  "evasion",
];

export function hpColor(current: number, max: number): string {
  if (current <= 0) return "#64748b";
  const ratio = max ? current / max : 0;
  if (ratio > 0.5) return "#22c55e";
  if (ratio > 0.2) return "#eab308";
  return "#ef4444";
}

// --- Event formatting -------------------------------------------------------

export function eventText(e: {
  type: string;
  text: string;
  move?: string | null;
  amount?: number | null;
  stat?: string | null;
  delta?: number | null;
  status?: string | null;
}): string {
  // The backend already emits localized (English) sentences in `text`.
  if (e.text) return e.text;
  const move = (e.move ?? "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const moveSuffix = move ? ` (${move})` : "";
  const label = i18n.t(`event.${e.type}`, { defaultValue: e.type.replace(/_/g, " ") });
  if (e.type === "damage") {
    return i18n.t("event.damageLine", { amount: e.amount, move: moveSuffix });
  }
  if (e.type === "heal") {
    return i18n.t("event.healLine", { amount: e.amount });
  }
  if (e.type === "stat_change") {
    const stat = statName(e.stat ?? "");
    const d = e.delta ?? 0;
    return i18n.t("event.statChangeLine", { stat, delta: d > 0 ? `+${d}` : String(d) });
  }
  if (e.type === "status_apply") {
    return i18n.t("event.statusApplyLine", { status: e.status });
  }
  return label + moveSuffix;
}

export function newId(): string {
  return crypto.randomUUID();
}

// --- Species list filtering & sorting (shared by Pokédex + builder) --------

export type SortOrder = "asc" | "desc";

/**
 * Filter a catalog's species by name/number search + type, then sort by
 * National Pokédex number. This is the single source of truth used by both the
 * Pokédex list and the builder's species picker so they never diverge.
 */
export function filterAndSortSpecies(
  catalog: { names: string[]; pokemon: Record<string, { id: number; types: string[] }> },
  query: string,
  typeFilter: string | null,
  sortOrder: SortOrder
): string[] {
  const q = query.trim().toLowerCase();
  return catalog.names
    .filter((name) => {
      const p = catalog.pokemon[name];
      if (!p) return false;
      if (q && !name.includes(q) && !String(p.id).includes(q)) return false;
      if (typeFilter && !p.types.includes(typeFilter)) return false;
      return true;
    })
    .sort((a, b) => {
      const ia = catalog.pokemon[a].id;
      const ib = catalog.pokemon[b].id;
      return sortOrder === "asc" ? ia - ib : ib - ia;
    });
}

// --- Type chart helpers (Pokédex detail) ------------------------------------

export const ALL_TYPES = [
  "normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison",
  "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark",
  "steel", "fairy",
];

export interface TypeMatchups {
  weak: string[];
  resistant: string[];
  immune: string[];
}

export function typeMatchups(
  types: string[],
  chart: Record<string, Record<string, number>>
): TypeMatchups {
  const weak: string[] = [];
  const resistant: string[] = [];
  const immune: string[] = [];
  for (const attacking of ALL_TYPES) {
    let mult = 1.0;
    for (const defending of types) {
      mult *= chart[attacking]?.[defending] ?? 1.0;
    }
    if (mult <= 0) immune.push(attacking);
    else if (mult > 1) weak.push(attacking);
    else if (mult < 1) resistant.push(attacking);
  }
  return { weak, resistant, immune };
}
