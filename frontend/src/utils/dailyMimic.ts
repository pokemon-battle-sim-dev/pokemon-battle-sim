import { fnv1a32 } from "../pokepuzzle/puzzleModel";
import type { PokedexCatalog, PokemonProfile } from "../types";
import { statName, titleCase, typeName } from "./format";

export const MIMIC_STORAGE_KEY = "pbs.dailyMimic.v1";
export const MIMIC_MAX_GUESSES = 5;

export interface DailyMimicState {
  dayKey: string;
  guesses: string[];
  solved: boolean;
}

export interface MimicClue {
  index: number;
  labelEn: string;
  labelZh: string;
  valueEn: string;
  valueZh: string;
}

export function pickDailyMimicSpecies(catalog: PokedexCatalog, dayKey: string): string {
  const names = catalog.names;
  if (!names.length) return "ditto";
  const hash = fnv1a32(`pbs-daily-mimic-v1|${dayKey}`);
  return names[hash % names.length];
}

export function buildMimicClues(profile: PokemonProfile, species: string): MimicClue[] {
  const typesEn = profile.types.map((t) => titleCase(t)).join(" / ");
  const typesZh = profile.types.map((t) => typeName(t)).join(" / ");
  const bst = Object.values(profile.base_stats).reduce((sum, v) => sum + v, 0);

  const statEntries = Object.entries(profile.base_stats);
  const sortedStats = [...statEntries].sort((a, b) => b[1] - a[1]);
  const top = sortedStats[0] ?? ["hp", 0];
  const low = sortedStats[sortedStats.length - 1] ?? ["hp", 0];

  const abilities = profile.abilities.map((a) => titleCase(a)).join(" / ") || "—";
  const sampleMoves = profile.moves.slice(0, 4).map((m) => titleCase(m)).join(", ") || "—";

  const clean = species.trim();
  const initial = clean.charAt(0).toUpperCase();

  return [
    {
      index: 0,
      labelEn: "Types & Power",
      labelZh: "属性与种族值",
      valueEn: `${typesEn} · Base Stat Total ${bst}`,
      valueZh: `${typesZh} · 种族值总和 ${bst}`,
    },
    {
      index: 1,
      labelEn: "Stat Extremes",
      labelZh: "能力峰值",
      valueEn: `Highest ${statName(top[0])} (${top[1]}) · Lowest ${statName(low[0])} (${low[1]})`,
      valueZh: `最高 ${statName(top[0])} (${top[1]}) · 最低 ${statName(low[0])} (${low[1]})`,
    },
    {
      index: 2,
      labelEn: "Abilities",
      labelZh: "特性",
      valueEn: abilities,
      valueZh: abilities,
    },
    {
      index: 3,
      labelEn: "Known Moves",
      labelZh: "可学会招式",
      valueEn: sampleMoves,
      valueZh: sampleMoves,
    },
    {
      index: 4,
      labelEn: "Name Hint",
      labelZh: "名字线索",
      valueEn: `Starts with "${initial}" · ${clean.length} characters`,
      valueZh: `首字母 "${initial}" · 共 ${clean.length} 个字符`,
    },
  ];
}

export function loadDailyMimicState(dayKey: string): DailyMimicState {
  if (typeof localStorage === "undefined") {
    return { dayKey, guesses: [], solved: false };
  }
  try {
    const raw = localStorage.getItem(MIMIC_STORAGE_KEY);
    if (!raw) return { dayKey, guesses: [], solved: false };
    const parsed = JSON.parse(raw) as Partial<DailyMimicState>;
    if (parsed.dayKey !== dayKey) return { dayKey, guesses: [], solved: false };
    return {
      dayKey,
      guesses: Array.isArray(parsed.guesses) ? parsed.guesses.slice(0, MIMIC_MAX_GUESSES) : [],
      solved: Boolean(parsed.solved),
    };
  } catch {
    return { dayKey, guesses: [], solved: false };
  }
}

export function saveDailyMimicState(state: DailyMimicState): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(MIMIC_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors.
  }
}
