// Upgraded Simultaneous-Move Monte Carlo Tree Search (PUCT + Switch Search)
// for battle analysis, Teaching/Coach Mode win-rate deltas (moves + switches),
// and the `mcts` AI tier.
//
// Key upgrades:
//   1. Calibrated logistic win-probability curve (`evaluateSnapshot`): replaces
//      muted linear scoring with sharp sigmoid mapping so meaningful HP, KO,
//      stat-stage, status, and matchup swings produce clear 15-40% probability
//      spreads instead of flat ~48-52% readouts.
//   2. Full Move + Switch root search: evaluates BOTH every usable move AND
//      every alive reserve switch (including forced-switch turns!) in the same
//      decoupled PUCT payoff matrix.
//   3. Tactical switch & move priors: strongly favors super-effective attacks,
//      priority KO finishers, and safe pivot switches out of bad matchups.
//   4. Deeper expert-vs-expert horizon playouts (`maxDepth = 4`).
//
// Tuning (docs/design/mcts.md §6): every knob introduced for AI-tier tuning
// lives in `MctsTuning` and defaults to the historical coach/analysis behaviour.
// The `mcts` AI tier opts into `MCTS_TIER_OPTIONS`; other tiers never reach this
// search and are unchanged. In particular, `forceRootReply` fixes the sim AI
// tier so the PUCT-selected opponent reply is actually applied on the root turn
// (the picker is consulted only when the simulation's AI difficulty is "mcts").

import type { BattleSnapshot } from "../runtime/contracts";
import { scoreAiMove, type AiCombatantView } from "./ai";
import { createBattleEngine } from "./battleEngine";
import type { EngineMove, EnginePokemon } from "./damage";
import { emptyField, type FieldState } from "./moveEffects";
import { createRng, type Rng } from "./rng";
import { typeEffectiveness } from "./typeChart";

export interface MoveWinRateEvaluation {
  moveIndex: number;
  moveName: string;
  /** Estimated win probability in [0, 1] when choosing this move. */
  winRate: number;
  /** Delta relative to the current baseline win rate (winRate - currentWinRate). */
  delta: number;
  visits: number;
  /** Normalized heuristic prior weight in [0, 1]. */
  prior?: number;
}

export interface SwitchWinRateEvaluation {
  targetIndex: number;
  pokemonName: string;
  /** Estimated win probability in [0, 1] when switching to this teammate. */
  winRate: number;
  /** Delta relative to the current baseline win rate (winRate - currentWinRate). */
  delta: number;
  visits: number;
  /** Normalized heuristic prior weight in [0, 1]. */
  prior?: number;
}

export type CoachAction =
  | { kind: "move"; moveIndex: number; label: string; winRate: number }
  | { kind: "switch"; targetIndex: number; label: string; winRate: number };

export interface MctsAnalysis {
  /** Baseline win probability for `perspective` side in [0, 1]. */
  currentWinRate: number;
  /** Highest win-rate move index for `perspective` (kept for AI/move callers). */
  bestMoveIndex: number;
  /** Highest win-rate reserve switch index, if any alive teammate exists. */
  bestSwitchIndex: number | null;
  /** Win rate of the best reserve switch, if any. */
  bestSwitchWinRate: number | null;
  /** Overall recommended action (may be a move OR a switch!). */
  bestAction: CoachAction | null;
  iterations: number;
  evaluations: MoveWinRateEvaluation[];
  switchEvaluations: SwitchWinRateEvaluation[];
}

/**
 * Knobs validated in the t28 balance study (docs/design/mcts.md §6).
 *
 * Defaults intentionally reproduce the pre-tuning product behaviour. Only the
 * `mcts` AI tier passes the validated values via `MCTS_TIER_TUNING`.
 */
export interface MctsTuning {
  /** Apply the PUCT-selected opponent reply on the root turn of each simulation. */
  forceRootReply: boolean;
  /** Include reserve switches in the MCTS root action set (forced switches always remain). */
  includeSwitches: boolean;
  /** Blend root priors toward uniform: p * (1 - floor) + floor / k. Root actions only. */
  priorFloor: number;
  /** Softmax temperature used for root and opponent move priors. */
  priorTemp: number;
  /** PUCT exploration constant. */
  puctC: number;
  /** HP-difference weight in `evaluateSnapshot`. */
  hpW: number;
  /** Alive-count-difference weight in `evaluateSnapshot`. */
  aliveW: number;
}

export const DEFAULT_MCTS_TUNING: MctsTuning = {
  forceRootReply: false,
  includeSwitches: true,
  priorFloor: 0,
  priorTemp: 24,
  puctC: 1.05,
  hpW: 0.55,
  aliveW: 0.34,
};

/** Validated reference configuration for the `mcts` AI tier (docs/design/mcts.md §6). */
export const MCTS_TIER_TUNING: MctsTuning = {
  forceRootReply: true,
  includeSwitches: false,
  priorFloor: 0.25,
  priorTemp: 48,
  puctC: 0.8,
  hpW: 0.25,
  aliveW: 0.75,
};

export interface MctsOptions {
  perspective?: "player" | "opponent";
  iterations?: number;
  maxDepth?: number;
  seed?: number;
  tuning?: Partial<MctsTuning>;
}

/**
 * Shared options for every `mcts` AI-tier call site (move picker and forced
 * switches). The iteration floor `max(rootActions.length * 10, 96)` still
 * applies inside `analyzePositionMcts`.
 */
export const MCTS_TIER_OPTIONS = {
  iterations: 96,
  maxDepth: 2,
  tuning: MCTS_TIER_TUNING,
} as const satisfies MctsOptions;

interface ActionStats {
  visits: number;
  totalValue: number;
  prior: number;
}

type RootAction =
  | { kind: "move"; index: number; name: string }
  | { kind: "switch"; index: number; name: string };

const WORST_COUNTER_BLEND = 0.24;
const EVAL_SIGMOID_K = 4.8;

function toEngineView(entry: BattleSnapshot["player_team"][number]): AiCombatantView {
  const raw = entry.pokemon as unknown as Record<string, unknown>;
  const s = (raw.stats as Record<string, number> | undefined) ?? {};
  const maxHp = Math.max(1, (raw.max_hp as number) ?? s.hp ?? 100);
  const currentHp =
    typeof raw.current_hp === "number" ? Math.max(0, Math.min(maxHp, raw.current_hp)) : maxHp;
  const pokemon: EnginePokemon = {
    name: (raw.name as string) ?? "unknown",
    level: (raw.level as number) ?? 50,
    types: Array.isArray(raw.types) ? [...(raw.types as string[])] : ["normal"],
    ability: (raw.ability as string) ?? "none",
    stats: {
      hp: s.hp ?? maxHp,
      attack: s.attack ?? 100,
      defense: s.defense ?? 100,
      sp_attack: s.sp_attack ?? 100,
      sp_defense: s.sp_defense ?? 100,
      speed: s.speed ?? 100,
    },
    maxHp,
    statStages: { ...(raw.stat_stages as Record<string, number> | undefined) },
    status: (raw.status as string | null) ?? null,
    volatileStatuses: { ...(raw.volatile_statuses as Record<string, number> | undefined) },
  };
  const rawMoves = (raw.moves as Array<Record<string, unknown>> | undefined) ?? [];
  const moves: EngineMove[] = rawMoves.map((m) => {
    const pp = (m.pp as number) ?? 15;
    return {
      name: (m.name as string) ?? "tackle",
      power: (m.power as number | null) ?? 0,
      moveType: (m.move_type as string) ?? "normal",
      damageClass: (m.damage_class as "physical" | "special" | "status") ?? "physical",
      accuracy: typeof m.accuracy === "number" ? m.accuracy : 100,
      pp,
      currentPp: typeof m.current_pp === "number" ? m.current_pp : pp,
      priority: typeof m.priority === "number" ? m.priority : 0,
      effectChance: (m.effect_chance as number | null) ?? null,
      ailment: (m.ailment as string | null) ?? null,
      ailmentChance: (m.ailment_chance as number | null) ?? null,
      ailmentTarget: (m.ailment_target as string | null) ?? null,
      statChanges: (m.stat_changes as Record<string, number> | undefined)
        ? { ...(m.stat_changes as Record<string, number>) }
        : undefined,
      statChangeTarget: (m.stat_change_target as string | null) ?? null,
    };
  });
  return {
    pokemon,
    currentHp,
    substituteHp: (raw.substitute_hp as number) ?? 0,
    moves,
  };
}

function fieldFromSnapshot(snapshot: BattleSnapshot): FieldState {
  const field = emptyField();
  const env = snapshot.environment;
  if (!env) return field;
  const w = env.weather as { name?: string; turns?: number } | undefined;
  if (w?.name && typeof w.turns === "number" && w.turns > 0) field.weather = { name: w.name, turns: w.turns };
  const t = env.terrain as { name?: string; turns?: number } | undefined;
  if (t?.name && typeof t.turns === "number" && t.turns > 0) field.terrain = { name: t.name, turns: t.turns };
  if (typeof env["trick-room"] === "number") field.trickRoom = env["trick-room"];
  if (typeof env["wonder-room"] === "number") field.wonderRoom = env["wonder-room"];
  if (typeof env.tailwind === "number") field.tailwind = env.tailwind;
  if (typeof env["lucky-chant"] === "number") field.luckyChant = env["lucky-chant"];
  if (env.screens && typeof env.screens === "object") field.screens = { ...(env.screens as Record<string, number>) };
  return field;
}

function teamEvalStats(team: BattleSnapshot["player_team"], activeIdx: number) {
  if (team.length === 0) {
    return { hpFrac: 0, aliveFrac: 0, statusPenalty: 0, stageBonus: 0, volatileBonus: 0 };
  }
  let hpSum = 0;
  let maxSum = 0;
  let alive = 0;
  let statusPenalty = 0;
  let stageBonus = 0;
  let volatileBonus = 0;

  team.forEach((entry, i) => {
    const raw = entry.pokemon as unknown as Record<string, unknown>;
    const stats = (raw.stats as Record<string, number> | undefined) ?? {};
    const maxHp = Math.max(1, (raw.max_hp as number) ?? stats.hp ?? 100);
    const curHp = typeof raw.current_hp === "number" ? Math.max(0, raw.current_hp) : maxHp;
    hpSum += curHp;
    maxSum += maxHp;

    if (curHp > 0) {
      alive += 1;
      const status = raw.status as string | null | undefined;
      if (status === "burn") {
        const isPhys = (stats.attack ?? 100) >= (stats.sp_attack ?? 100);
        statusPenalty += isPhys ? 0.08 : 0.035;
      } else if (status === "poison") {
        statusPenalty += 0.055;
      } else if (status === "paralysis") {
        statusPenalty += 0.06;
      } else if (status === "sleep" || status === "freeze") {
        statusPenalty += 0.1;
      }
      if (i === activeIdx) {
        const stages = (raw.stat_stages as Record<string, number> | undefined) ?? {};
        let netStage = 0;
        for (const v of Object.values(stages)) netStage += v;
        stageBonus += Math.max(-0.14, Math.min(0.14, netStage * 0.028));

        const subHp = (raw.substitute_hp as number | undefined) ?? 0;
        if (subHp > 0) volatileBonus += 0.06;
        const vol = (raw.volatile_statuses as Record<string, number> | undefined) ?? {};
        if ((vol["leech-seed"] ?? 0) > 0) volatileBonus -= 0.05;
        if ((vol["confusion"] ?? 0) > 0) volatileBonus -= 0.035;
        if (status) statusPenalty += 0.015;
      }
    }
  });

  return {
    hpFrac: hpSum / Math.max(1, maxSum),
    aliveFrac: alive / team.length,
    statusPenalty,
    stageBonus,
    volatileBonus,
  };
}

function matchupAdvantage(
  atk: AiCombatantView | undefined,
  def: AiCombatantView | undefined
): number {
  if (!atk || !def || atk.currentHp <= 0 || def.currentHp <= 0) return 0;
  const bestEff = (a: AiCombatantView, d: AiCombatantView) => {
    let best = 0;
    for (const m of a.moves) {
      if (m.damageClass === "status" || (m.currentPp ?? m.pp ?? 1) <= 0) continue;
      const eff = typeEffectiveness(m.moveType, d.pokemon.types, d.pokemon.ability);
      if (eff > best) best = eff;
    }
    return best;
  };
  const aBest = bestEff(atk, def);
  const dBest = bestEff(def, atk);
  const speedEdge = atk.pokemon.stats.speed > def.pokemon.stats.speed ? 0.018 : -0.018;
  return Math.max(-0.14, Math.min(0.14, (aBest - dBest) * 0.042 + speedEdge));
}

/**
 * Logistic win-probability evaluator in [0, 1] with high tactical sensitivity.
 * Terminal states return exact 1.0 (win) or 0.0 (loss).
 */
export function evaluateSnapshot(
  snapshot: BattleSnapshot,
  perspective: "player" | "opponent" = "player",
  tuning: Pick<MctsTuning, "hpW" | "aliveW"> = DEFAULT_MCTS_TUNING
): number {
  if (snapshot.winner === perspective) return 1.0;
  if (snapshot.winner && snapshot.winner !== "draw") return 0.0;
  if (snapshot.winner === "draw") return 0.5;

  const p = teamEvalStats(snapshot.player_team, snapshot.player_idx);
  const o = teamEvalStats(snapshot.opponent_team, snapshot.opponent_idx);
  const pActive = snapshot.player_team[snapshot.player_idx];
  const oActive = snapshot.opponent_team[snapshot.opponent_idx];
  const matchup =
    pActive && oActive ? matchupAdvantage(toEngineView(pActive), toEngineView(oActive)) : 0;

  const rawAdv =
    tuning.hpW * (p.hpFrac - o.hpFrac) +
    tuning.aliveW * (p.aliveFrac - o.aliveFrac) +
    1.15 * (o.statusPenalty - p.statusPenalty) +
    1.1 * (p.stageBonus - o.stageBonus) +
    1.05 * (p.volatileBonus - o.volatileBonus) +
    matchup;

  const prob = 1 / (1 + Math.exp(-rawAdv * EVAL_SIGMOID_K));
  const clamped = Math.max(0.02, Math.min(0.98, prob));
  return perspective === "player" ? clamped : 1 - clamped;
}

function usableMovesOf(snapshot: BattleSnapshot, side: "player" | "opponent"): Array<{ index: number; name: string }> {
  const team = side === "player" ? snapshot.player_team : snapshot.opponent_team;
  const idx = side === "player" ? snapshot.player_idx : snapshot.opponent_idx;
  const entry = team[idx] ?? team[0];
  if (!entry) return [{ index: 0, name: "struggle" }];
  const moves = entry.pokemon.moves ?? [];
  const usable = moves
    .map((m, i) => ({
      index: i,
      name: m.name,
      pp: typeof m.current_pp === "number" ? m.current_pp : m.pp ?? 1,
    }))
    .filter((m) => m.pp > 0)
    .map(({ index, name }) => ({ index, name }));
  return usable.length > 0 ? usable : [{ index: 0, name: moves[0]?.name ?? "struggle" }];
}

function aliveReservesOf(snapshot: BattleSnapshot, side: "player" | "opponent"): Array<{ index: number; name: string }> {
  const team = side === "player" ? snapshot.player_team : snapshot.opponent_team;
  const activeIdx = side === "player" ? snapshot.player_idx : snapshot.opponent_idx;
  const out: Array<{ index: number; name: string }> = [];
  team.forEach((entry, idx) => {
    if (idx === activeIdx) return;
    const raw = entry.pokemon as unknown as Record<string, unknown>;
    const hp = typeof raw.current_hp === "number" ? raw.current_hp : entry.pokemon.max_hp;
    if (hp > 0) out.push({ index: idx, name: entry.pokemon.name });
  });
  return out;
}

function scoreSwitchHeuristic(
  ownEntry: BattleSnapshot["player_team"][number],
  foeEntry: BattleSnapshot["player_team"][number],
  activeEdge: number
): number {
  const view = toEngineView(ownEntry);
  const foeView = toEngineView(foeEntry);
  const hpRatio = view.currentHp / view.pokemon.maxHp;
  const switchEdge = matchupAdvantage(view, foeView);
  // Reward switching heavily when the candidate dramatically improves matchup over staying in.
  const improvement = (switchEdge - activeEdge) * 650;
  return hpRatio * 35 + improvement;
}

function computeRootPriors(
  snapshot: BattleSnapshot,
  actions: RootAction[],
  tuning: MctsTuning
): number[] {
  if (actions.length <= 1) return actions.map(() => 1);
  const ownEntry = snapshot.player_team[snapshot.player_idx] ?? snapshot.player_team[0];
  const foeEntry = snapshot.opponent_team[snapshot.opponent_idx] ?? snapshot.opponent_team[0];
  if (!ownEntry || !foeEntry) return actions.map(() => 1 / actions.length);

  const ownView = toEngineView(ownEntry);
  const foeView = toEngineView(foeEntry);
  const field = fieldFromSnapshot(snapshot);
  const activeEdge = matchupAdvantage(ownView, foeView);

  const scores = actions.map((a) => {
    if (a.kind === "move") {
      const move = ownView.moves[a.index];
      if (!move) return -80;
      return scoreAiMove(ownView, foeView, move, field, {}, "expert");
    }
    const reserve = snapshot.player_team[a.index];
    if (!reserve) return -120;
    return scoreSwitchHeuristic(reserve, foeEntry, activeEdge);
  });

  const maxScore = Math.max(...scores);
  const temp = tuning.priorTemp;
  const exps = scores.map((s) => Math.exp(Math.max(-14, (s - maxScore) / temp)));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  const normalized = exps.map((e) => e / sum);
  // Root-only floor blended toward uniform so every root action keeps a
  // meaningful share of PUCT exploration (docs/design/mcts.md §6).
  const floor = Math.max(0, Math.min(1, tuning.priorFloor));
  return normalized.map((p) => p * (1 - floor) + floor / actions.length);
}

function computeMovePriors(
  snapshot: BattleSnapshot,
  side: "player" | "opponent",
  actions: Array<{ index: number; name: string }>,
  tuning: MctsTuning
): number[] {
  const ownTeam = side === "player" ? snapshot.player_team : snapshot.opponent_team;
  const foeTeam = side === "player" ? snapshot.opponent_team : snapshot.player_team;
  const ownEntry = ownTeam[side === "player" ? snapshot.player_idx : snapshot.opponent_idx] ?? ownTeam[0];
  const foeEntry = foeTeam[side === "player" ? snapshot.opponent_idx : snapshot.player_idx] ?? foeTeam[0];
  if (!ownEntry || !foeEntry || actions.length <= 1) {
    return actions.map(() => 1 / Math.max(1, actions.length));
  }
  const ownView = toEngineView(ownEntry);
  const foeView = toEngineView(foeEntry);
  const field = fieldFromSnapshot(snapshot);
  const scores = actions.map((a) => {
    const move = ownView.moves[a.index];
    if (!move) return -50;
    return scoreAiMove(ownView, foeView, move, field, {}, "expert");
  });
  const maxScore = Math.max(...scores);
  // Opponent priors share the temperature knob but are NEVER floored.
  const temp = tuning.priorTemp;
  const exps = scores.map((s) => Math.exp(Math.max(-14, (s - maxScore) / temp)));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

function pickBestMoveForSide(snapshot: BattleSnapshot, side: "player" | "opponent", rng: Rng): number {
  const actions = usableMovesOf(snapshot, side);
  if (actions.length <= 1) return actions[0]?.index ?? 0;
  const ownTeam = side === "player" ? snapshot.player_team : snapshot.opponent_team;
  const foeTeam = side === "player" ? snapshot.opponent_team : snapshot.player_team;
  const ownEntry = ownTeam[side === "player" ? snapshot.player_idx : snapshot.opponent_idx] ?? ownTeam[0];
  const foeEntry = foeTeam[side === "player" ? snapshot.opponent_idx : snapshot.player_idx] ?? foeTeam[0];
  if (!ownEntry || !foeEntry) return actions[0].index;

  const ownView = toEngineView(ownEntry);
  const foeView = toEngineView(foeEntry);
  const field = fieldFromSnapshot(snapshot);

  let bestScore = -Infinity;
  let tied: number[] = [];
  for (const a of actions) {
    const mv = ownView.moves[a.index];
    const score = mv ? scoreAiMove(ownView, foeView, mv, field, {}, "expert") : -50;
    if (score > bestScore) {
      bestScore = score;
      tied = [a.index];
    } else if (score === bestScore) {
      tied.push(a.index);
    }
  }
  return tied[rng.nextInt(0, tied.length - 1)] ?? actions[0].index;
}

function pickBestReserveSwitch(snapshot: BattleSnapshot): number {
  const foeEntry = snapshot.opponent_team[snapshot.opponent_idx] ?? snapshot.opponent_team[0];
  const foeView = foeEntry ? toEngineView(foeEntry) : null;
  let bestIdx = -1;
  let bestScore = -Infinity;
  snapshot.player_team.forEach((entry, idx) => {
    if (idx === snapshot.player_idx) return;
    const view = toEngineView(entry);
    if (view.currentHp <= 0) return;
    let score = (view.currentHp / view.pokemon.maxHp) * 50;
    if (foeView) {
      score += matchupAdvantage(view, foeView) * 400;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function cloneSnapshotForSim(snapshot: BattleSnapshot): BattleSnapshot {
  return {
    ...snapshot,
    player_team: snapshot.player_team.map((e) => ({
      id: e.id,
      pokemon: structuredClone(e.pokemon),
    })),
    opponent_team: snapshot.opponent_team.map((e) => ({
      id: e.id,
      pokemon: structuredClone(e.pokemon),
    })),
    events: [],
    last_sequence: -1,
    environment: snapshot.environment ? structuredClone(snapshot.environment) : undefined,
  };
}

function selectPuct(stats: ActionStats[], totalVisits: number, puctC: number): number {
  const sqrtTotal = Math.sqrt(Math.max(1, totalVisits));
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < stats.length; i += 1) {
    const s = stats[i];
    const q = s.visits > 0 ? s.totalValue / s.visits : 0.5;
    const score = q + puctC * s.prior * (sqrtTotal / (1 + s.visits));
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/**
 * Run PUCT Simultaneous-Move MCTS from `snapshot` to evaluate BOTH every usable
 * move AND every alive reserve switch (including forced-switch prompts).
 */
export function analyzePositionMcts(
  snapshot: BattleSnapshot,
  options: MctsOptions = {}
): MctsAnalysis {
  const perspective = options.perspective ?? "player";
  const maxDepth = options.maxDepth ?? 4;
  const rng = createRng(options.seed ?? 2026);
  const tuning: MctsTuning = { ...DEFAULT_MCTS_TUNING, ...options.tuning };
  const workingSnap =
    perspective === "player"
      ? snapshot
      : {
          ...snapshot,
          player_team: snapshot.opponent_team,
          opponent_team: snapshot.player_team,
          player_idx: snapshot.opponent_idx,
          opponent_idx: snapshot.player_idx,
        };

  const forcedSwitch = workingSnap.status === "waiting_for_switch";
  const moveActions = forcedSwitch ? [] : usableMovesOf(workingSnap, "player");
  const switchActions = aliveReservesOf(workingSnap, "player");
  // Moves-only search when `includeSwitches` is off, except on a forced-switch
  // turn where reserve switches are the only legal root actions.
  const includeSwitchRoots = tuning.includeSwitches || forcedSwitch;
  const rootActions: RootAction[] = [
    ...moveActions.map((m) => ({ kind: "move" as const, index: m.index, name: m.name })),
    ...(includeSwitchRoots
      ? switchActions.map((s) => ({ kind: "switch" as const, index: s.index, name: s.name }))
      : []),
  ];
  const oppActions = usableMovesOf(workingSnap, "opponent");
  const iterations = Math.max(rootActions.length * 10, options.iterations ?? 96);

  if (workingSnap.winner || workingSnap.status === "finished" || rootActions.length === 0) {
    const base = evaluateSnapshot(workingSnap, "player", tuning);
    return {
      currentWinRate: base,
      bestMoveIndex: 0,
      bestSwitchIndex: null,
      bestSwitchWinRate: null,
      bestAction: null,
      iterations: 0,
      evaluations: [],
      switchEvaluations: [],
    };
  }

  const priors = computeRootPriors(workingSnap, rootActions, tuning);
  const oppPriors = computeMovePriors(workingSnap, "opponent", oppActions, tuning);
  const stats: ActionStats[] = rootActions.map((_, i) => ({
    visits: 0,
    totalValue: 0,
    prior: priors[i],
  }));
  const pairVisits = rootActions.map(() => oppActions.map(() => 0));
  const pairValues = rootActions.map(() => oppActions.map(() => 0));
  const oppStats: ActionStats[] = oppActions.map((_, j) => ({
    visits: 0,
    totalValue: 0,
    prior: oppPriors[j],
  }));

  for (let iter = 0; iter < iterations; iter += 1) {
    const pSlot = selectPuct(stats, iter + 1, tuning.puctC);
    const oSlot = selectPuct(oppStats, iter + 1, tuning.puctC);
    const chosen = rootActions[pSlot];
    const chosenOppMove = oppActions[oSlot];

    // battleEngine only consults `opponentMovePicker` when its own difficulty is
    // "mcts". With "expert" the PUCT-selected root reply would be ignored, so
    // `forceRootReply` selects the "mcts" tier for the simulation; later turns
    // return null from the picker and fall back to the expert heuristic.
    const sim = createBattleEngine(
      rng.nextInt(1, 0x7fffffff),
      tuning.forceRootReply ? "mcts" : "expert"
    );
    sim.setOpponentMovePicker((snap) => {
      if (snap.turn_count === workingSnap.turn_count + 1) {
        return chosenOppMove.index;
      }
      return null;
    });
    sim.load(cloneSnapshotForSim(workingSnap));

    if (chosen.kind === "move") {
      sim.execute({ kind: "move", moveIndex: chosen.index });
    } else {
      sim.execute({ kind: "switch", targetIndex: chosen.index });
    }

    for (let depth = 1; depth < maxDepth; depth += 1) {
      let snap = sim.snapshot();
      if (snap.winner || snap.status === "finished") break;
      if (snap.status === "waiting_for_switch") {
        const reserveIdx = pickBestReserveSwitch(snap);
        if (reserveIdx >= 0) sim.execute({ kind: "switch", targetIndex: reserveIdx });
        else break;
      } else {
        const smartMove = pickBestMoveForSide(snap, "player", rng);
        sim.execute({ kind: "move", moveIndex: smartMove });
      }
      snap = sim.snapshot();
      if (snap.winner || snap.status === "finished") break;
    }

    const endSnap = sim.snapshot();
    const playerVal = evaluateSnapshot(endSnap, "player", tuning);
    stats[pSlot].visits += 1;
    stats[pSlot].totalValue += playerVal;
    oppStats[oSlot].visits += 1;
    oppStats[oSlot].totalValue += 1 - playerVal;
    pairVisits[pSlot][oSlot] += 1;
    pairValues[pSlot][oSlot] += playerVal;
  }

  const scored = rootActions.map((a, i) => {
    const s = stats[i];
    const meanVal = s.visits > 0 ? s.totalValue / s.visits : 0.5;
    let worstCounter = meanVal;
    let foundReply = false;
    for (let j = 0; j < oppActions.length; j += 1) {
      if (pairVisits[i][j] >= 1) {
        const replyVal = pairValues[i][j] / pairVisits[i][j];
        if (!foundReply || replyVal < worstCounter) {
          worstCounter = replyVal;
          foundReply = true;
        }
      }
    }
    const robustWinRate = foundReply
      ? (1 - WORST_COUNTER_BLEND) * meanVal + WORST_COUNTER_BLEND * worstCounter
      : meanVal;
    return {
      action: a,
      winRate: Math.max(0, Math.min(1, robustWinRate)),
      visits: s.visits,
      prior: priors[i],
    };
  });

  const totalVisits = scored.reduce((sum, e) => sum + e.visits, 0);
  const currentWinRate =
    totalVisits > 0
      ? scored.reduce((sum, e) => sum + e.winRate * e.visits, 0) / totalVisits
      : evaluateSnapshot(workingSnap, "player", tuning);

  const evaluations: MoveWinRateEvaluation[] = [];
  const switchEvaluations: SwitchWinRateEvaluation[] = [];
  let bestOverall = scored[0];
  let bestMove = scored.find((x) => x.action.kind === "move") ?? null;
  let bestSwitch = scored.find((x) => x.action.kind === "switch") ?? null;

  for (const item of scored) {
    const delta = item.winRate - currentWinRate;
    if (item.winRate > bestOverall.winRate) bestOverall = item;
    if (item.action.kind === "move") {
      evaluations.push({
        moveIndex: item.action.index,
        moveName: item.action.name,
        winRate: item.winRate,
        delta,
        visits: item.visits,
        prior: item.prior,
      });
      if (!bestMove || item.winRate > bestMove.winRate) bestMove = item;
    } else {
      switchEvaluations.push({
        targetIndex: item.action.index,
        pokemonName: item.action.name,
        winRate: item.winRate,
        delta,
        visits: item.visits,
        prior: item.prior,
      });
      if (!bestSwitch || item.winRate > bestSwitch.winRate) bestSwitch = item;
    }
  }

  const bestAction: CoachAction =
    bestOverall.action.kind === "move"
      ? {
          kind: "move",
          moveIndex: bestOverall.action.index,
          label: bestOverall.action.name,
          winRate: bestOverall.winRate,
        }
      : {
          kind: "switch",
          targetIndex: bestOverall.action.index,
          label: bestOverall.action.name,
          winRate: bestOverall.winRate,
        };

  return {
    currentWinRate,
    bestMoveIndex: bestMove?.action.index ?? 0,
    bestSwitchIndex: bestSwitch?.action.index ?? null,
    bestSwitchWinRate: bestSwitch?.winRate ?? null,
    bestAction,
    iterations,
    evaluations,
    switchEvaluations,
  };
}
