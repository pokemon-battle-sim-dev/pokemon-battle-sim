// 队伍属性覆盖度评分引擎。
//
// 根据队伍的进攻覆盖、共享弱点与防御抵抗，给出一份 0–100 的综合评分、
// 字母评级，以及 18 属性的覆盖分段与改进建议。纯前端：消费 Pokédex 目录里
// 已有的属性相克表，不需要后端参与。

import { ALL_TYPES } from "./format";
import type { BuiltPokemon, PokemonProfile } from "../types";

// 属性相克表：chart[attacking][defending] = 伤害倍率（缺失按 ×1）。
type Chart = Record<string, Record<string, number>>;

// 当多个属性同为"未抵抗"时，用来决定优先展示哪个的固定顺序。
// 顺序大致对应常见对战环境下的进攻威胁度（妖精/地面/冰…靠前）。
const THREAT_ORDER = [
  "fairy", "ground", "ice", "fighting", "ghost", "dragon",
  "fire", "water", "electric", "rock", "dark", "steel",
  "flying", "psychic", "grass", "poison", "bug", "normal",
];

export type Grade = "building" | "weak" | "fair" | "solid" | "excellent";
export type SegmentId = "resisted" | "neutral" | "unresisted" | "critical";

export interface TeamAnalysis {
  /** 队伍能 2× 打击的防守属性（进攻覆盖）。 */
  strengths: Set<string>;
  /** 共享弱点：进攻属性 -> 受其克制的成员数。 */
  weaknesses: Record<string, number>;
  /** 防御覆盖：进攻属性 -> 能抵抗或免疫它的成员数。 */
  defensiveCoverage: Record<string, number>;
}

export interface SuggestedSpecies {
  name: string;
  id: number;
  types: string[];
  /** 加入队伍后预计提升的分数。 */
  gain: number;
  /** 该宝可梦能补上的共享弱点。 */
  patches: string[];
}

export interface TeamCoverage {
  analysis: TeamAnalysis;
  score: number;
  grade: Grade;
  covered: number;
  total: number;
  segments: { id: SegmentId; count: number }[];
  grid: Record<string, SegmentId>;
  topWeak: [string, number] | null;
  topUnresisted: string | null;
  topResist: [string, number] | null;
  suggestedType: string | null;
  suggestions: SuggestedSpecies[];
}

// 队伍成员的通用形状：这里只关心名字与属性。
interface RosterEntry {
  pokemon: { name: string; types: string[] };
}

// 计算某进攻属性对一个宝可梦（可能双属性）的防守倍率（各属性倍率相乘）。
function defendingMultiplier(chart: Chart, attackType: string, defendingTypes: string[]): number {
  return defendingTypes.reduce(
    (acc, type) => acc * (chart[attackType]?.[type] ?? 1),
    1,
  );
}

// 汇总队伍的进攻覆盖、共享弱点与防御覆盖。
export function analyzeTeam(team: RosterEntry[], chart: Chart): TeamAnalysis {
  const strengths = new Set<string>();
  const weaknesses: Record<string, number> = {};
  const defensiveCoverage: Record<string, number> = {};

  // 进攻覆盖：任一名成员的任一属性能 2× 某防守属性，即计入。
  for (const { pokemon } of team) {
    for (const attackType of pokemon.types) {
      const row = chart[attackType] ?? {};
      for (const defending of ALL_TYPES) {
        if ((row[defending] ?? 1) > 1) strengths.add(defending);
      }
    }
  }

  const teamSize = team.length;
  for (const attackType of ALL_TYPES) {
    let weak = 0;
    let resistant = 0;
    for (const { pokemon } of team) {
      const mult = defendingMultiplier(chart, attackType, pokemon.types);
      if (mult > 1) weak++;
      else if (mult < 1) resistant++;
    }

    // 共享弱点：至少一半成员被克制，且被克制者多于抵抗者
    // （避免"一个免疫就被一个弱点吞掉"的误判）。
    if (weak > 0 && weak * 2 >= teamSize && weak > resistant) {
      weaknesses[attackType] = weak;
    }
    if (resistant > 0) {
      defensiveCoverage[attackType] = resistant;
    }
  }

  return { strengths, weaknesses, defensiveCoverage };
}

// 由进攻覆盖数、防御抵抗数、共享弱点数综合出 0–100 分与字母评级。
export function rateTeam(
  analysis: TeamAnalysis,
  teamSize: number,
): { score: number; grade: Grade } {
  if (teamSize === 0) return { score: 0, grade: "building" };

  const offense = analysis.strengths.size;
  const resist = Object.keys(analysis.defensiveCoverage).length;
  const weak = Object.keys(analysis.weaknesses).length;

  const raw =
    50 + offense * 2 + resist * 1.5 - weak * 7.5 + (teamSize >= 6 ? 5 : 0);
  const score = Math.round(Math.max(5, Math.min(100, raw)));

  if (score >= 82) return { score, grade: "excellent" };
  if (score >= 66) return { score, grade: "solid" };
  if (score >= 44) return { score, grade: "fair" };
  return { score, grade: "weak" };
}

// 把队伍覆盖情况落到 18 个属性上，生成分段网格与若干洞察。
function deriveInsights(analysis: TeamAnalysis, chart: Chart) {
  const { strengths, weaknesses, defensiveCoverage } = analysis;

  const grid: Record<string, SegmentId> = {};
  const counts: Record<SegmentId, number> = {
    resisted: 0,
    neutral: 0,
    unresisted: 0,
    critical: 0,
  };
  const openTypes: string[] = [];

  for (const type of ALL_TYPES) {
    const isWeak = (weaknesses[type] ?? 0) > 0;
    const resistCount = defensiveCoverage[type] ?? 0;
    const isCoveredOffensively = strengths.has(type);

    const segment: SegmentId = isWeak
      ? "critical"
      : resistCount > 0
        ? "resisted"
        : isCoveredOffensively
          ? "neutral"
          : "unresisted";

    grid[type] = segment;
    counts[segment]++;
    if (resistCount === 0) openTypes.push(type);
  }

  // 1. 最严重的共享弱点（并列时按属性名字母序稳定排序）。
  const weakList = Object.entries(weaknesses)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const topWeak = (weakList[0] as [string, number] | undefined) ?? null;

  // 2. 最该补的"未抵抗"属性：优先选队伍无法反打它的，再按威胁度顺序。
  const worstWeakType = topWeak?.[0] ?? null;
  const candidates = openTypes
    .filter((t) => t !== worstWeakType)
    .sort((a, b) => {
      const aUncovered = strengths.has(a) ? 1 : 0;
      const bUncovered = strengths.has(b) ? 1 : 0;
      if (aUncovered !== bUncovered) return aUncovered - bUncovered;
      return THREAT_ORDER.indexOf(a) - THREAT_ORDER.indexOf(b);
    });
  const topUnresisted =
    candidates[0] ?? (topWeak === null ? openTypes[0] : null) ?? null;

  // 3. 防御覆盖最好的属性（优先排除本身是弱点的）。
  const resistList = Object.entries(defensiveCoverage)
    .filter(([t, n]) => n > 0 && !weaknesses[t])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const fallback = Object.entries(defensiveCoverage)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const topResist =
    (resistList[0] as [string, number] | undefined) ??
    (fallback[0] as [string, number] | undefined) ??
    null;

  // 4. 推荐加入的反制属性：综合"能顶住当前弱点"、"能补未抵抗缺口"、"能补进攻覆盖"。
  let suggestedType: string | null = null;
  let bestScore = 0;
  for (const candidate of ALL_TYPES) {
    let score = 0;
    for (const [weakType, weakCount] of weakList) {
      const mult = chart[weakType]?.[candidate] ?? 1;
      if (mult === 0) score += weakCount * 5;
      else if (mult < 1) score += weakCount * 4;
      else if (mult > 1) score -= weakCount * 3;
    }
    for (const open of openTypes) {
      if ((chart[open]?.[candidate] ?? 1) < 1) score += 1.5;
    }
    for (const type of ALL_TYPES) {
      if (!strengths.has(type) && (chart[candidate]?.[type] ?? 1) > 1) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      suggestedType = candidate;
    }
  }

  return {
    covered: counts.resisted + counts.neutral,
    total: ALL_TYPES.length,
    segments: (["resisted", "neutral", "unresisted", "critical"] as const)
      .map((id) => ({ id, count: counts[id] }))
      .filter((s) => s.count > 0),
    grid,
    topWeak,
    topUnresisted,
    topResist,
    suggestedType,
  };
}

// 从候选图鉴里挑出能提升团队分的宝可梦，按增益降序返回最多 5 个。
function suggestAdditions(
  team: RosterEntry[],
  chart: Chart,
  pokemonIndex: Record<string, PokemonProfile>,
  analysis: TeamAnalysis,
  currentScore: number,
): SuggestedSpecies[] {
  const alreadyPresent = new Set(team.map((e) => e.pokemon.name));
  const weakTypes = Object.keys(analysis.weaknesses);
  const ranked: SuggestedSpecies[] = [];

  for (const [name, profile] of Object.entries(pokemonIndex)) {
    if (alreadyPresent.has(name)) continue;
    const types = profile.types ?? [];
    if (types.length === 0) continue;

    const withExtra: RosterEntry = { pokemon: { name, types } };
    const nextAnalysis = analyzeTeam([...team, withExtra], chart);
    const { score } = rateTeam(nextAnalysis, team.length + 1);
    const gain = score - currentScore;
    if (gain <= 0) continue;

    const patches = weakTypes.filter(
      (w) => defendingMultiplier(chart, w, types) < 1,
    );
    ranked.push({ name, id: profile.id, types, gain, patches });
  }

  ranked.sort((a, b) => b.gain - a.gain || a.id - b.id);
  return ranked.slice(0, 5);
}

// 汇总接口：计算团队覆盖评分、评级、洞察与改进建议。
export function computeTeamCoverage(
  team: { pokemon: BuiltPokemon }[],
  chart: Chart,
  pokemonIndex?: Record<string, PokemonProfile>,
): TeamCoverage {
  const analysis = analyzeTeam(team, chart);
  const { score, grade } = rateTeam(analysis, team.length);

  if (team.length === 0) {
    return {
      analysis,
      score,
      grade,
      covered: 0,
      total: ALL_TYPES.length,
      segments: [],
      grid: {},
      topWeak: null,
      topUnresisted: null,
      topResist: null,
      suggestedType: null,
      suggestions: [],
    };
  }

  const insights = deriveInsights(analysis, chart);
  const suggestions = pokemonIndex
    ? suggestAdditions(team, chart, pokemonIndex, analysis, score)
    : [];

  return { analysis, score, grade, ...insights, suggestions };
}
