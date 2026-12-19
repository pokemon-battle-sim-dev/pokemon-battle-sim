// Upgraded Simultaneous-Move Monte Carlo Tree Search (PUCT + Decoupled Payoff Matrix)
// for battle analysis, Teaching/Coach Mode win-rate deltas, and the `mcts` AI tier.
//
// Key improvements over baseline Decoupled-UCB1:
//   1. Tactical PUCT prior (`scoreAiMove` softmax): immediately focuses search
//      budget on promising moves (lethal KO, priority finishers, STAB coverage,
//      healing, useful status/setup) instead of wasting rollouts on 0x immunities.
//   2. True 2-player root payoff matrix: tracks independent visits/values per
//      player move AND per (playerMove, oppMove) counter pair, blending expected
//      value with worst-case counter-play (0.72 * mean + 0.28 * worstCounter).
//   3. Expert-vs-Expert horizon rollouts: fixes the prior bug where simulated
//      player turns at depth 2+ picked uniform random moves.
//   4. Richer domain evaluation (`evaluateSnapshot`): accounts for team HP,
//      alive count, active stat stages (setup), status severity (burn hurts
//      physical attackers more), Substitute, Leech Seed, and active matchup edge.
//   5. Matchup-aware forced switch selection inside simulations.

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

export interface MctsAnalysis {
  /** Baseline win probability for `perspective` side in [0, 1]. */
  currentWinRate: number;
  /** Highest win-rate move index for `perspective`. */
  bestMoveIndex: number;
  iterations: number;
  evaluations: MoveWinRateEvaluation[];
}

interface ActionStats {
  visits: number;
  totalValue: number;
  prior: number;
}

const PUCT_C = 1.15;
const WORST_COUNTER_BLEND = 0.28;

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
        statusPenalty += isPhys ? 0.065 : 0.03;
      } else if (status === "poison") {
        statusPenalty += 0.045;
      } else if (status === "paralysis") {
        statusPenalty += 0.05;
      } else if (status === "sleep" || status === "freeze") {
        statusPenalty += 0.085;
      }
      if (i === activeIdx) {
        const stages = (raw.stat_stages as Record<string, number> | undefined) ?? {};
        let netStage = 0;
        for (const v of Object.values(stages)) netStage += v;
        stageBonus += Math.max(-0.1, Math.min(0.1, netStage * 0.018));

        const subHp = (raw.substitute_hp as number | undefined) ?? 0;
        if (subHp > 0) volatileBonus += 0.045;
        const vol = (raw.volatile_statuses as Record<string, number> | undefined) ?? {};
        if ((vol["leech-seed"] ?? 0) > 0) volatileBonus -= 0.04;
        if ((vol["confusion"] ?? 0) > 0) volatileBonus -= 0.025;
        if (status) statusPenalty += 0.012;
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

function activeMatchupEdge(
  pView: AiCombatantView | undefined,
  oView: AiCombatantView | undefined
): number {
  if (!pView || !oView || pView.currentHp <= 0 || oView.currentHp <= 0) return 0;
  const bestEff = (atk: AiCombatantView, def: AiCombatantView) => {
    let best = 0;
    for (const m of atk.moves) {
      if (m.damageClass === "status" || (m.currentPp ?? m.pp ?? 1) <= 0) continue;
      const eff = typeEffectiveness(m.moveType, def.pokemon.types, def.pokemon.ability);
      if (eff > best) best = eff;
    }
    return best;
  };
  const pBest = bestEff(pView, oView);
  const oBest = bestEff(oView, pView);
  return Math.max(-0.06, Math.min(0.06, (pBest - oBest) * 0.018));
}

/**
 * Score a snapshot from `perspective`'s viewpoint in [0, 1].
 * Terminal states return exact 1.0 (win) or 0.0 (loss).
 */
export function evaluateSnapshot(
  snapshot: BattleSnapshot,
  perspective: "player" | "opponent" = "player"
): number {
  if (snapshot.winner === perspective) return 1.0;
  if (snapshot.winner && snapshot.winner !== "draw") return 0.0;
  if (snapshot.winner === "draw") return 0.5;

  const p = teamEvalStats(snapshot.player_team, snapshot.player_idx);
  const o = teamEvalStats(snapshot.opponent_team, snapshot.opponent_idx);

  const pActive = snapshot.player_team[snapshot.player_idx];
  const oActive = snapshot.opponent_team[snapshot.opponent_idx];
  const matchup =
    pActive && oActive ? activeMatchupEdge(toEngineView(pActive), toEngineView(oActive)) : 0;

  const playerScore =
    0.5 +
    0.34 * (p.hpFrac - o.hpFrac) +
    0.20 * (p.aliveFrac - o.aliveFrac) +
    (o.statusPenalty - p.statusPenalty) +
    (p.stageBonus - o.stageBonus) +
    (p.volatileBonus - o.volatileBonus) +
    matchup;
  const clamped = Math.max(0.02, Math.min(0.98, playerScore));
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

function computeMovePriors(
  snapshot: BattleSnapshot,
  side: "player" | "opponent",
  actions: Array<{ index: number; name: string }>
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
  // Softmax with moderate temperature preserves exploration while strongly
  // suppressing 0x immune moves and low-value splashes.
  const temp = 42;
  const exps = scores.map((s) => Math.exp(Math.max(-12, (s - maxScore) / temp)));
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
      for (const m of view.moves) {
        if (m.damageClass !== "status") {
          score += typeEffectiveness(m.moveType, foeView.pokemon.types, foeView.pokemon.ability) * 18;
        }
      }
      for (const m of foeView.moves) {
        if (m.damageClass !== "status") {
          score -= typeEffectiveness(m.moveType, view.pokemon.types, view.pokemon.ability) * 10;
        }
      }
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

function selectPuct(stats: ActionStats[], totalVisits: number): number {
  const sqrtTotal = Math.sqrt(Math.max(1, totalVisits));
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < stats.length; i += 1) {
    const s = stats[i];
    const q = s.visits > 0 ? s.totalValue / s.visits : 0.5;
    // PUCT formula (AlphaZero/PokeZero-style): balances empirical Q with tactical prior.
    const score = q + PUCT_C * s.prior * (sqrtTotal / (1 + s.visits));
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/**
 * Run PUCT Simultaneous-Move MCTS from `snapshot` to evaluate every usable move.
 * Safe to invoke synchronously in the browser for Coach Mode overlays and `mcts` AI.
 */
export function analyzePositionMcts(
  snapshot: BattleSnapshot,
  options: {
    perspective?: "player" | "opponent";
    iterations?: number;
    maxDepth?: number;
    seed?: number;
  } = {}
): MctsAnalysis {
  const perspective = options.perspective ?? "player";
  const maxDepth = options.maxDepth ?? 3;
  const rng = createRng(options.seed ?? 2026);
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

  const actions = usableMovesOf(workingSnap, "player");
  const oppActions = usableMovesOf(workingSnap, "opponent");
  const iterations = Math.max(actions.length * 6, options.iterations ?? 72);

  if (workingSnap.winner || workingSnap.status === "finished" || actions.length === 0) {
    const base = evaluateSnapshot(workingSnap, "player");
    return {
      currentWinRate: base,
      bestMoveIndex: 0,
      iterations: 0,
      evaluations: [],
    };
  }

  const priors = computeMovePriors(workingSnap, "player", actions);
  const oppPriors = computeMovePriors(workingSnap, "opponent", oppActions);
  const stats: ActionStats[] = actions.map((_, i) => ({
    visits: 0,
    totalValue: 0,
    prior: priors[i],
  }));
  // Decoupled root payoff matrix per (playerAction, oppAction) pair.
  const pairVisits = actions.map(() => oppActions.map(() => 0));
  const pairValues = actions.map(() => oppActions.map(() => 0));
  const oppStats: ActionStats[] = oppActions.map((_, j) => ({
    visits: 0,
    totalValue: 0,
    prior: oppPriors[j],
  }));

  for (let iter = 0; iter < iterations; iter += 1) {
    const pSlot = selectPuct(stats, iter + 1);
    const oSlot = selectPuct(oppStats, iter + 1);
    const chosenMove = actions[pSlot];
    const chosenOppMove = oppActions[oSlot];

    const sim = createBattleEngine(rng.nextInt(1, 0x7fffffff), "expert");
    sim.setOpponentMovePicker((snap) => {
      // Force the sampled root opponent move on turn 1; use expert policy after.
      if (snap.turn_count === workingSnap.turn_count + 1) {
        return chosenOppMove.index;
      }
      return null;
    });
    sim.load(cloneSnapshotForSim(workingSnap));
    sim.execute({ kind: "move", moveIndex: chosenMove.index });

    // Horizon playout: BOTH sides play expert tactical policy (no random self-sabotage).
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
    const playerVal = evaluateSnapshot(endSnap, "player");
    stats[pSlot].visits += 1;
    stats[pSlot].totalValue += playerVal;
    oppStats[oSlot].visits += 1;
    oppStats[oSlot].totalValue += 1 - playerVal;
    pairVisits[pSlot][oSlot] += 1;
    pairValues[pSlot][oSlot] += playerVal;
  }

  const evaluations: MoveWinRateEvaluation[] = actions.map((a, i) => {
    const s = stats[i];
    const meanVal = s.visits > 0 ? s.totalValue / s.visits : 0.5;
    // Blend expected value with worst-case explored opponent reply to avoid
    // brittle greedy picks into lethal counters.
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
      moveIndex: a.index,
      moveName: a.name,
      winRate: Math.max(0, Math.min(1, robustWinRate)),
      delta: 0,
      visits: s.visits,
      prior: priors[i],
    };
  });

  const totalVisits = evaluations.reduce((sum, e) => sum + e.visits, 0);
  const currentWinRate =
    totalVisits > 0
      ? evaluations.reduce((sum, e) => sum + e.winRate * e.visits, 0) / totalVisits
      : evaluateSnapshot(workingSnap, "player");

  let best = evaluations[0];
  for (const ev of evaluations) {
    ev.delta = ev.winRate - currentWinRate;
    if (ev.winRate > best.winRate) best = ev;
  }

  return {
    currentWinRate,
    bestMoveIndex: best.moveIndex,
    iterations,
    evaluations,
  };
}
