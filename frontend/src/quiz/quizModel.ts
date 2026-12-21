// Pure game rules for the Quiz hub. Everything here is deterministic and
// independent of React/localStorage so it can be unit-tested directly.

import type { PokedexCatalog, PokemonProfile } from "../types";
import { titleCase } from "../utils/format";
import { POKEDEX_GENERATIONS } from "../utils/pokedexFilters";

export type QuizMode = "generation" | "category" | "daily";
export type RosterMode = Exclude<QuizMode, "daily">;
export type QuizFilter = "all" | "found" | "missing";
export type QuizStatKey =
  | "hp"
  | "attack"
  | "defense"
  | "special-attack"
  | "special-defense"
  | "speed";

export const QUIZ_STAT_KEYS: readonly QuizStatKey[] = [
  "hp",
  "attack",
  "defense",
  "special-attack",
  "special-defense",
  "speed",
];

export const QUIZ_HINT_LIMIT = 5;
export const QUIZ_HISTORY_LIMIT = 20;
export const QUIZ_DAILY_COUNT = 10;
export const QUIZ_DEFAULT_GENERATION = 9;
export const QUIZ_DEFAULT_CATEGORY: QuizCategoryId = "fire";
export const QUIZ_STORAGE_KEY = "pbs.quiz.v1";

export const QUIZ_TYPES = [
  "normal",
  "fire",
  "water",
  "electric",
  "grass",
  "ice",
  "fighting",
  "poison",
  "ground",
  "flying",
  "psychic",
  "bug",
  "rock",
  "ghost",
  "dragon",
  "dark",
  "steel",
  "fairy",
] as const;

export type QuizCategoryId =
  | "fire"
  | "grass"
  | "electric"
  | "dragon"
  | "ghost"
  | "fairy"
  | "ice"
  | "powerhouse";

export interface QuizCategoryDef {
  id: QuizCategoryId;
  labelKey: string;
  type?: string;
  minBst?: number;
}

/** Eight playable rosters, each small enough to finish in a few sittings. */
export const QUIZ_CATEGORIES: readonly QuizCategoryDef[] = [
  { id: "fire", labelKey: "quiz.categories.fire", type: "fire" },
  { id: "grass", labelKey: "quiz.categories.grass", type: "grass" },
  { id: "electric", labelKey: "quiz.categories.electric", type: "electric" },
  { id: "dragon", labelKey: "quiz.categories.dragon", type: "dragon" },
  { id: "ghost", labelKey: "quiz.categories.ghost", type: "ghost" },
  { id: "fairy", labelKey: "quiz.categories.fairy", type: "fairy" },
  { id: "ice", labelKey: "quiz.categories.ice", type: "ice" },
  { id: "powerhouse", labelKey: "quiz.categories.powerhouse", minBst: 600 },
];

const SPECIAL_SPECIES_LABELS: Record<string, string> = {
  "nidoran-f": "Nidoran♀",
  "nidoran-m": "Nidoran♂",
  "mr-mime": "Mr. Mime",
  "mime-jr": "Mime Jr.",
  "mr-rime": "Mr. Rime",
  farfetchd: "Farfetch'd",
  sirfetchd: "Sirfetch'd",
  "type-null": "Type: Null",
  "jangmo-o": "Jangmo-o",
  "hakamo-o": "Hakamo-o",
  "kommo-o": "Kommo-o",
  "tapu-koko": "Tapu Koko",
  "tapu-lele": "Tapu Lele",
  "tapu-bulu": "Tapu Bulu",
  "tapu-fini": "Tapu Fini",
  "ho-oh": "Ho-Oh",
  "porygon-z": "Porygon-Z",
  "wo-chien": "Wo-Chien",
  "chien-pao": "Chien-Pao",
  "ting-lu": "Ting-Lu",
  "chi-yu": "Chi-Yu",
  flabebe: "Flabébé",
};

/** Human-readable species name for a PokéAPI slug (data names stay English). */
export function speciesLabel(slug: string): string {
  return SPECIAL_SPECIES_LABELS[slug] ?? titleCase(slug);
}

/** Loose comparison key: case, punctuation, accents and ♀/♂ markers ignored. */
export function normalizeGuess(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/♀/g, "f")
    .replace(/♂/g, "m")
    .replace(/[^a-z0-9]+/g, "");
}

function sortedSpecies(catalog: PokedexCatalog): [string, PokemonProfile][] {
  return (Object.keys(catalog.pokemon) as string[])
    .map((slug) => [slug, catalog.pokemon[slug]] as [string, PokemonProfile])
    .filter(([, profile]) => Boolean(profile))
    .sort((a, b) => a[1].id - b[1].id || a[0].localeCompare(b[0]));
}

export function buildGenerationRoster(catalog: PokedexCatalog, generation: number): string[] {
  const band = POKEDEX_GENERATIONS.find((item) => item.id === generation);
  if (!band) return [];
  return sortedSpecies(catalog)
    .filter(([, profile]) => profile.id >= band.minId && profile.id <= band.maxId)
    .map(([slug]) => slug);
}

export function buildCategoryRoster(
  catalog: PokedexCatalog,
  categoryId: QuizCategoryId
): string[] {
  const definition = QUIZ_CATEGORIES.find((item) => item.id === categoryId);
  if (!definition) return [];
  return sortedSpecies(catalog)
    .filter(([, profile]) => {
      if (definition.type) return (profile.types ?? []).includes(definition.type);
      if (definition.minBst) {
        const total = Object.values(profile.stats ?? {}).reduce((sum, value) => sum + value, 0);
        return total >= definition.minBst;
      }
      return false;
    })
    .map(([slug]) => slug);
}

export function rosterKeyFor(mode: RosterMode, key: string | number): string {
  return `${mode}:${key}`;
}

export function generationRosterKey(generation: number): string {
  return rosterKeyFor("generation", generation);
}

export function categoryRosterKey(categoryId: QuizCategoryId): string {
  return rosterKeyFor("category", categoryId);
}

export interface RosterProgress {
  found: string[];
  attempts: number;
  hints: string[];
  completedAt?: number;
}

export interface RosterSummary {
  found: number;
  total: number;
  completePercent: number;
  accuracy: number;
  isComplete: boolean;
  hintsLeft: number;
}

export function createRosterProgress(): RosterProgress {
  return { found: [], attempts: 0, hints: [] };
}

export function rosterSummary(progress: RosterProgress, roster: string[]): RosterSummary {
  const foundSet = new Set(progress.found);
  const found = roster.reduce((count, slug) => count + (foundSet.has(slug) ? 1 : 0), 0);
  const total = roster.length;
  return {
    found,
    total,
    completePercent: total > 0 ? Math.round((found / total) * 100) : 0,
    accuracy: progress.attempts > 0 ? Math.round((found / progress.attempts) * 100) : 100,
    isComplete: total > 0 && found === total,
    hintsLeft: Math.max(0, QUIZ_HINT_LIMIT - progress.hints.length),
  };
}

export type GuessStatus = "empty" | "correct" | "already-found" | "wrong";

export interface GuessResult {
  status: GuessStatus;
  species: string | null;
  label: string | null;
}

export function resolveGuess(
  roster: string[],
  found: string[],
  input: string
): GuessResult {
  const key = normalizeGuess(input);
  if (!key) return { status: "empty", species: null, label: null };
  const index = new Map<string, string>();
  for (const slug of roster) {
    index.set(normalizeGuess(slug), slug);
    index.set(normalizeGuess(speciesLabel(slug)), slug);
  }
  const species = index.get(key) ?? null;
  if (!species) return { status: "wrong", species: null, label: null };
  const label = speciesLabel(species);
  if (found.includes(species)) return { status: "already-found", species, label };
  return { status: "correct", species, label };
}

export function submitRosterGuess(
  progress: RosterProgress,
  roster: string[],
  input: string,
  now = Date.now()
): { progress: RosterProgress; result: GuessResult } {
  const result = resolveGuess(roster, progress.found, input);
  if (result.status === "empty" || result.status === "already-found") {
    return { progress, result };
  }
  const attempts = progress.attempts + 1;
  if (result.status === "wrong" || !result.species) {
    return { progress: { ...progress, attempts }, result };
  }
  const found = [...progress.found, result.species];
  const completedAt = progress.completedAt ?? (roster.length > 0 && found.length >= roster.length ? now : undefined);
  return {
    progress: {
      ...progress,
      found,
      attempts,
      ...(completedAt ? { completedAt } : {}),
    },
    result,
  };
}

/** Reveals the types of the first species still missing (up to QUIZ_HINT_LIMIT). */
export function revealRosterHint(progress: RosterProgress, roster: string[]): RosterProgress {
  if (progress.hints.length >= QUIZ_HINT_LIMIT) return progress;
  const found = new Set(progress.found);
  const hinted = new Set(progress.hints);
  const missing = roster.find((slug) => !found.has(slug) && !hinted.has(slug));
  if (!missing) return progress;
  return { ...progress, hints: [...progress.hints, missing] };
}

export function filterRoster(
  roster: string[],
  progress: RosterProgress,
  filter: QuizFilter
): string[] {
  if (filter === "all") return roster;
  const found = new Set(progress.found);
  return roster.filter((slug) => (filter === "found" ? found.has(slug) : !found.has(slug)));
}

export function filteredSpeciesSuggestions(
  roster: string[],
  found: string[],
  input: string,
  limit = 6
): string[] {
  const key = normalizeGuess(input);
  if (!key) return [];
  const foundSet = new Set(found);
  return roster
    .filter((slug) => !foundSet.has(slug))
    .filter(
      (slug) =>
        normalizeGuess(slug).includes(key) || normalizeGuess(speciesLabel(slug)).includes(key)
    )
    .slice(0, limit);
}

export interface DailyProgress {
  dayKey: string;
  index: number;
  selected: (number | null)[];
  completed: boolean;
  score: number;
}

export interface QuizHistoryEntry {
  id: string;
  mode: QuizMode;
  rosterKey: string;
  score: number;
  total: number;
  completedAt: number;
}

export interface QuizState {
  version: 1;
  rosters: Record<string, RosterProgress>;
  daily: DailyProgress | null;
  dailyBest: Record<string, number>;
  history: QuizHistoryEntry[];
}

export function createEmptyQuizState(): QuizState {
  return { version: 1, rosters: {}, daily: null, dailyBest: {}, history: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Tolerant parser: corrupted or older data falls back to an empty record. */
export function parseQuizState(raw: string | null): QuizState {
  if (!raw) return createEmptyQuizState();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return createEmptyQuizState();
  }
  if (!isRecord(data) || data.version !== 1) return createEmptyQuizState();
  const state = createEmptyQuizState();
  if (isRecord(data.rosters)) {
    for (const [key, value] of Object.entries(data.rosters)) {
      if (!isRecord(value)) continue;
      const found = isStringArray(value.found) ? [...new Set(value.found)] : [];
      const hints = isStringArray(value.hints) ? [...new Set(value.hints)].slice(0, QUIZ_HINT_LIMIT) : [];
      const attempts = typeof value.attempts === "number" && value.attempts >= 0 ? Math.floor(value.attempts) : 0;
      state.rosters[key] = {
        found,
        hints,
        attempts,
        ...(typeof value.completedAt === "number" ? { completedAt: value.completedAt } : {}),
      };
    }
  }
  if (isRecord(data.daily)) {
    const value = data.daily;
    if (typeof value.dayKey === "string") {
      const selected = Array.isArray(value.selected)
        ? value.selected.map((item) => (typeof item === "number" ? item : null))
        : [];
      state.daily = {
        dayKey: value.dayKey,
        index: typeof value.index === "number" && value.index >= 0 ? Math.floor(value.index) : 0,
        selected,
        completed: value.completed === true,
        score: typeof value.score === "number" && value.score >= 0 ? Math.floor(value.score) : 0,
      };
    }
  }
  if (isRecord(data.dailyBest)) {
    for (const [key, value] of Object.entries(data.dailyBest)) {
      if (typeof value === "number" && value >= 0) state.dailyBest[key] = Math.floor(value);
    }
  }
  if (Array.isArray(data.history)) {
    for (const item of data.history) {
      if (!isRecord(item)) continue;
      if (item.mode !== "generation" && item.mode !== "category" && item.mode !== "daily") continue;
      if (
        typeof item.id !== "string" ||
        typeof item.rosterKey !== "string" ||
        typeof item.score !== "number" ||
        typeof item.total !== "number" ||
        typeof item.completedAt !== "number"
      ) {
        continue;
      }
      state.history.push({
        id: item.id,
        mode: item.mode,
        rosterKey: item.rosterKey,
        score: item.score,
        total: item.total,
        completedAt: item.completedAt,
      });
    }
    state.history = state.history.slice(0, QUIZ_HISTORY_LIMIT);
  }
  return state;
}

/** Prepends a completed round; daily entries are keyed by day so replays keep the best. */
export function appendHistory(
  history: QuizHistoryEntry[],
  entry: QuizHistoryEntry
): QuizHistoryEntry[] {
  if (entry.mode === "daily") {
    const existing = history.find((item) => item.id === entry.id);
    if (existing) {
      return history.map((item) =>
        item.id === entry.id && entry.score > item.score
          ? { ...entry, completedAt: Math.max(item.completedAt, entry.completedAt) }
          : item
      );
    }
  }
  return [entry, ...history.filter((item) => item.id !== entry.id)].slice(0, QUIZ_HISTORY_LIMIT);
}

export function totalSpeciesFound(rosters: Record<string, RosterProgress>): number {
  const unique = new Set<string>();
  for (const progress of Object.values(rosters)) {
    for (const slug of progress.found) unique.add(slug);
  }
  return unique.size;
}

export function bestDailyScore(best: Record<string, number>): number {
  return Object.values(best).reduce((max, value) => Math.max(max, value), 0);
}

/** Local calendar day key (YYYY-MM-DD). */
export function formatDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dayKeyFor(date: Date = new Date()): string {
  return formatDayKey(date);
}

function parseDayKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Streak of completed daily quizzes ending today (or yesterday if today is unplayed). */
export function dailyStreak(best: Record<string, number>, todayKey: string): number {
  const cursor = parseDayKey(todayKey);
  if (!cursor) return 0;
  if (!Object.prototype.hasOwnProperty.call(best, todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  let streak = 0;
  while (Object.prototype.hasOwnProperty.call(best, formatDayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function createDailyProgress(dayKey: string): DailyProgress {
  return { dayKey, index: 0, selected: [], completed: false, score: 0 };
}

export function ensureDailyProgress(
  daily: DailyProgress | null | undefined,
  dayKey: string
): DailyProgress {
  return daily && daily.dayKey === dayKey ? daily : createDailyProgress(dayKey);
}

export function submitDailyAnswer(
  progress: DailyProgress,
  questions: DailyQuestion[],
  optionIndex: number
): DailyProgress {
  if (progress.completed) return progress;
  const question = questions[progress.index];
  if (!question || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= question.options.length) {
    return progress;
  }
  if (progress.selected[progress.index] != null) return progress;
  const selected = [...progress.selected];
  selected[progress.index] = optionIndex;
  return {
    ...progress,
    selected,
    score: progress.score + (optionIndex === question.answerIndex ? 1 : 0),
  };
}

export function advanceDailyProgress(
  progress: DailyProgress,
  questions: DailyQuestion[]
): DailyProgress {
  if (progress.completed || progress.selected[progress.index] == null) return progress;
  if (progress.index >= questions.length - 1) return { ...progress, completed: true };
  return { ...progress, index: progress.index + 1 };
}

export interface DailyTypeQuestion {
  id: string;
  kind: "type";
  species: string;
  options: string[];
  answerIndex: number;
}

export interface DailyAbilityQuestion {
  id: string;
  kind: "ability";
  species: string;
  options: string[];
  answerIndex: number;
}

export interface DailyTopStatQuestion {
  id: string;
  kind: "top-stat";
  stat: QuizStatKey;
  options: string[];
  answerIndex: number;
}

export interface DailyTypeSetQuestion {
  id: string;
  kind: "type-set";
  types: string[];
  options: string[];
  answerIndex: number;
}

export type DailyQuestion =
  | DailyTypeQuestion
  | DailyAbilityQuestion
  | DailyTopStatQuestion
  | DailyTypeSetQuestion;

const DAILY_PLAN = [
  "type",
  "ability",
  "type-set",
  "top-stat",
  "type",
  "ability",
  "type-set",
  "top-stat",
  "type",
  "ability",
] as const;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function profileAbilities(profile: PokemonProfile): string[] {
  return [...new Set([...(profile.abilities ?? []), ...(profile.hidden_abilities ?? [])])].filter(Boolean);
}

/** Builds ten deterministic questions for the given local day key. */
export function buildDailyQuiz(catalog: PokedexCatalog, dayKey: string): DailyQuestion[] {
  const species = sortedSpecies(catalog);
  if (species.length < 20) return [];
  const rng = mulberry32(hashString(`pbs-quiz-daily-v1|${dayKey}`));
  const allSlugs = species.map(([slug]) => slug);
  const shuffledSlugs = shuffle(allSlugs, rng);
  const twoTypeSlugs = shuffle(
    allSlugs.filter((slug) => {
      const types = catalog.pokemon[slug].types ?? [];
      return types.length >= 2 && types[0] !== types[1];
    }),
    rng
  );
  const abilityPool = [...new Set(species.flatMap(([, profile]) => profileAbilities(profile)))].sort();
  let subjectCursor = 0;
  let twoTypeCursor = 0;
  const questions: DailyQuestion[] = [];

  const nextSubject = () => {
    const slug = shuffledSlugs[subjectCursor % shuffledSlugs.length];
    subjectCursor += 1;
    return slug;
  };

  DAILY_PLAN.forEach((plannedKind, index) => {
    const id = `${dayKey}:${index}`;
    if (plannedKind === "type") {
      const subject = nextSubject();
      const profile = catalog.pokemon[subject];
      const answer = (profile.types ?? ["normal"])[0];
      const distractors = shuffle(
        QUIZ_TYPES.filter((type) => !(profile.types ?? []).includes(type)),
        rng
      ).slice(0, 3);
      const options = shuffle([answer, ...distractors], rng);
      questions.push({ id, kind: "type", species: subject, options, answerIndex: options.indexOf(answer) });
      return;
    }
    if (plannedKind === "ability") {
      const subject = nextSubject();
      const profile = catalog.pokemon[subject];
      const ownAbilities = profileAbilities(profile);
      if (ownAbilities.length === 0 || abilityPool.length < 5) {
        const answer = (profile.types ?? ["normal"])[0];
        const distractors = shuffle(
          QUIZ_TYPES.filter((type) => !(profile.types ?? []).includes(type)),
          rng
        ).slice(0, 3);
        const options = shuffle([answer, ...distractors], rng);
        questions.push({ id, kind: "type", species: subject, options, answerIndex: options.indexOf(answer) });
        return;
      }
      const answer = ownAbilities[Math.floor(rng() * ownAbilities.length)];
      const distractors = shuffle(
        abilityPool.filter((ability) => !ownAbilities.includes(ability)),
        rng
      ).slice(0, 3);
      const options = shuffle([answer, ...distractors], rng);
      questions.push({
        id,
        kind: "ability",
        species: subject,
        options,
        answerIndex: options.indexOf(answer),
      });
      return;
    }
    if (plannedKind === "type-set") {
      const subject = twoTypeSlugs.length > 0 ? twoTypeSlugs[twoTypeCursor++ % twoTypeSlugs.length] : allSlugs[0];
      const types = (catalog.pokemon[subject].types ?? []).slice(0, 2);
      const targetKey = [...types].sort().join("|");
      const distractors: string[] = [];
      for (const candidate of shuffledSlugs) {
        if (candidate === subject) continue;
        const key = [...(catalog.pokemon[candidate].types ?? [])].sort().join("|");
        if (key === targetKey || distractors.includes(candidate)) continue;
        distractors.push(candidate);
        if (distractors.length === 3) break;
      }
      const options = shuffle([subject, ...distractors], rng);
      questions.push({
        id,
        kind: "type-set",
        types,
        options,
        answerIndex: options.indexOf(subject),
      });
      return;
    }
    // top-stat
    const stat = QUIZ_STAT_KEYS[Math.floor(rng() * QUIZ_STAT_KEYS.length)];
    let picks = shuffle(allSlugs, rng).slice(0, 4);
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const sorted = [...picks].sort(
        (a, b) => catalog.pokemon[b].stats[stat] - catalog.pokemon[a].stats[stat]
      );
      if (catalog.pokemon[sorted[0]].stats[stat] > catalog.pokemon[sorted[1]].stats[stat]) {
        picks = sorted;
        break;
      }
      picks = shuffle(allSlugs, rng).slice(0, 4);
    }
    const answer = [...picks].sort(
      (a, b) => catalog.pokemon[b].stats[stat] - catalog.pokemon[a].stats[stat]
    )[0];
    const options = shuffle(picks, rng);
    questions.push({
      id,
      kind: "top-stat",
      stat,
      options,
      answerIndex: options.indexOf(answer),
    });
  });

  return questions;
}

/** Species whose artwork represents a daily question, when there is one. */
export function dailySubjectSpecies(question: DailyQuestion): string | null {
  return question.kind === "type" || question.kind === "ability" ? question.species : null;
}

/** The raw answer code for a daily question (type slug, ability slug or species slug). */
export function dailyAnswerValue(question: DailyQuestion): string {
  return question.options[question.answerIndex] ?? "";
}

