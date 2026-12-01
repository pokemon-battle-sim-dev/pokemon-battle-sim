// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Formatting helpers, color palettes and status metadata (mirrors src/ui/components.py).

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

export interface StatusMeta {
  label: string;
  abbr: string;
  color: string;
}

// Primary (persistent) status conditions.
export const STATUS_META: Record<string, StatusMeta> = {
  burn: { label: "灼伤", abbr: "BRN", color: "#e8853b" },
  poison: { label: "中毒", abbr: "PSN", color: "#9a62b3" },
  "badly-poison": { label: "剧毒", abbr: "PSN", color: "#9a62b3" },
  paralysis: { label: "麻痹", abbr: "PAR", color: "#d6a91d" },
  sleep: { label: "睡眠", abbr: "SLP", color: "#8a8f98" },
  freeze: { label: "冰冻", abbr: "FRZ", color: "#56aeb2" },
};

// Volatile (temporary) statuses the engine tracks that we surface compactly.
export const VOLATILE_STATUS_META: Record<string, StatusMeta> = {
  confusion: { label: "混乱", abbr: "CNF", color: "#cf5e89" },
  "leech-seed": { label: "寄生种子", abbr: "SEED", color: "#55a66b" },
  taunt: { label: "挑衅", abbr: "TAUNT", color: "#c45151" },
  torment: { label: "折磨", abbr: "TORM", color: "#c45151" },
  curse: { label: "诅咒", abbr: "CURSE", color: "#7564a8" },
  flinch: { label: "畏缩", abbr: "FLINCH", color: "#d6a91d" },
  ingrain: { label: "扎根", abbr: "ROOT", color: "#55a66b" },
  "perish-song": { label: "灭亡之歌", abbr: "PERISH", color: "#7564a8" },
  imprison: { label: "封印", abbr: "IMP", color: "#5f5e68" },
  protect: { label: "守住", abbr: "PROT", color: "#8a8f98" },
  substitute: { label: "替身", abbr: "SUB", color: "#7d8a9c" },
};

export const statusMeta = (status: string | null): StatusMeta | null =>
  status ? STATUS_META[status] ?? { label: status, abbr: status.toUpperCase(), color: "#8a8f98" } : null;

export const STAT_STAGE_LABELS: [string, string][] = [
  ["attack", "攻击"],
  ["defense", "防御"],
  ["sp_attack", "特攻"],
  ["sp_defense", "特防"],
  ["speed", "速度"],
  ["accuracy", "命中"],
  ["evasion", "闪避"],
];

export const titleCase = (s: string): string =>
  s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function hpColor(current: number, max: number): string {
  if (current <= 0) return "#64748b";
  const ratio = max ? current / max : 0;
  if (ratio > 0.5) return "#22c55e";
  if (ratio > 0.2) return "#eab308";
  return "#ef4444";
}

// --- Event formatting -------------------------------------------------------

const EVENT_LABELS: Record<string, string> = {
  move_start: "使用招式",
  move_hit: "命中",
  move_miss: "未命中",
  move_failed: "招式失败",
  damage: "造成伤害",
  heal: "回复",
  stat_change: "能力变化",
  status_apply: "状态施加",
  status_damage: "状态伤害",
  switch_out: "退场",
  switch_in: "登场",
  faint: "倒下",
  weather_change: "天气变化",
  field_change: "场地变化",
  item_effect: "道具效果",
  turn_end: "回合结束",
  battle_end: "战斗结束",
};

export function eventText(e: { type: string; text: string; move?: string | null; amount?: number | null; stat?: string | null; delta?: number | null; status?: string | null }): string {
  if (e.text) return e.text;
  const move = (e.move ?? "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const label = EVENT_LABELS[e.type] ?? e.type.replace(/_/g, " ");
  if (e.type === "damage") return `${label}：${e.amount} 点伤害${move ? `（${move}）` : ""}`;
  if (e.type === "heal") return `${label}：${e.amount} 点`;
  if (e.type === "stat_change") {
    const stat = (e.stat ?? "").replace(/_/g, " ");
    const d = e.delta ?? 0;
    return `${label}：${stat} ${d > 0 ? "+" : ""}${d}`;
  }
  if (e.type === "status_apply") return `${label}：${e.status}`;
  return label + (move ? `（${move}）` : "");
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
