// Simultaneous-move Monte Carlo Tree Search (Decoupled UCB1) for battle
// analysis, Teaching/Coach Mode win-rate deltas, and the `mcts` AI tier.
//
// Design inspired by `pmariglia/foul-play` and `RotomLearn/PokeZero`:
// because Pokémon turns resolve simultaneously, classic alternating minimax
// breaks down. Decoupled UCB1 maintains independent visit/reward statistics for
// each player's actions on the root turn, simulates full turns through the real
// `createBattleEngine` (zero duplicated rules!), and scores terminal or
// horizon positions smoothly in [0, 1].

import type { BattleSnapshot } from "../runtime/contracts";
import { createBattleEngine } from "./battleEngine";
import { createRng } from "./rng";

export interface MoveWinRateEvaluation {
  moveIndex: number;
  moveName: string;
  /** Estimated win probability in [0, 1] when choosing this move. */
  winRate: number;
  /** Delta relative to the current baseline win rate (winRate - currentWinRate). */
  delta: number;
  visits: number;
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
}

const EXPLORATION_C = 1.1;

function teamHpStats(team: BattleSnapshot["player_team"], activeIdx: number): { hpFrac: number; aliveFrac: number; statusPenalty: number } {
  if (team.length === 0) return { hpFrac: 0, aliveFrac: 0, statusPenalty: 0 };
  let hpSum = 0;
  let maxSum = 0;
  let alive = 0;
  let statusPenalty = 0;
  team.forEach((entry, i) => {
    const raw = entry.pokemon as unknown as Record<string, unknown>;
    const maxHp = Math.max(1, (raw.max_hp as number) ?? 100);
    const curHp = typeof raw.current_hp === "number" ? Math.max(0, raw.current_hp) : maxHp;
    hpSum += curHp;
    maxSum += maxHp;
    if (curHp > 0) {
      alive += 1;
      const status = raw.status as string | null | undefined;
      if (status === "burn" || status === "poison" || status === "paralysis") statusPenalty += 0.04;
      else if (status === "sleep" || status === "freeze") statusPenalty += 0.07;
      if (i === activeIdx && status) statusPenalty += 0.01;
    }
  });
  return {
    hpFrac: hpSum / Math.max(1, maxSum),
    aliveFrac: alive / team.length,
    statusPenalty,
  };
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

  const p = teamHpStats(snapshot.player_team, snapshot.player_idx);
  const o = teamHpStats(snapshot.opponent_team, snapshot.opponent_idx);

  const playerScore =
    0.5 +
    0.34 * (p.hpFrac - o.hpFrac) +
    0.16 * (p.aliveFrac - o.aliveFrac) +
    (o.statusPenalty - p.statusPenalty);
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
  };
}

function selectUcb1(stats: ActionStats[], totalVisits: number): number {
  for (let i = 0; i < stats.length; i += 1) {
    if (stats[i].visits === 0) return i;
  }
  const logTotal = Math.log(Math.max(1, totalVisits));
  let best = 0;
  let bestUcb = -Infinity;
  for (let i = 0; i < stats.length; i += 1) {
    const s = stats[i];
    const mean = s.totalValue / s.visits;
    const ucb = mean + EXPLORATION_C * Math.sqrt(logTotal / s.visits);
    if (ucb > bestUcb) {
      bestUcb = ucb;
      best = i;
    }
  }
  return best;
}

/**
 * Run Decoupled-UCB1 MCTS from `snapshot` to evaluate every usable move.
 * Safe to invoke synchronously in the browser for Coach Mode overlays.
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
  const actions = usableMovesOf(snapshot, perspective);
  const iterations = Math.max(actions.length * 4, options.iterations ?? 64);

  if (snapshot.winner || snapshot.status === "finished" || actions.length === 0) {
    const base = evaluateSnapshot(snapshot, perspective);
    return {
      currentWinRate: base,
      bestMoveIndex: 0,
      iterations: 0,
      evaluations: [],
    };
  }

  const stats: ActionStats[] = actions.map(() => ({ visits: 0, totalValue: 0 }));

  for (let iter = 0; iter < iterations; iter += 1) {
    const chosenSlot = selectUcb1(stats, iter + 1);
    const chosenMove = actions[chosenSlot];
    const sim = createBattleEngine(rng.nextInt(1, 0x7fffffff), "hard");
    const cloned = cloneSnapshotForSim(snapshot);
    sim.load(cloned);

    if (perspective === "player") {
      sim.execute({ kind: "move", moveIndex: chosenMove.index });
    } else {
      // Swap player/opponent perspective so the engine evaluates opponent's choice directly.
      sim.load({
        ...cloned,
        player_team: cloned.opponent_team,
        opponent_team: cloned.player_team,
        player_idx: cloned.opponent_idx,
        opponent_idx: cloned.player_idx,
      });
      sim.execute({ kind: "move", moveIndex: chosenMove.index });
    }

    // Play out remaining horizon depth with hard-tier rollouts.
    for (let depth = 1; depth < maxDepth; depth += 1) {
      let snap = sim.snapshot();
      if (snap.winner || snap.status === "finished") break;
      if (snap.status === "waiting_for_switch") {
        const reserveIdx = snap.player_team.findIndex((e, idx) => {
          const hp = (e.pokemon as unknown as Record<string, unknown>).current_hp as number | undefined;
          return idx !== snap.player_idx && (hp ?? e.pokemon.max_hp) > 0;
        });
        if (reserveIdx >= 0) sim.execute({ kind: "switch", targetIndex: reserveIdx });
        else break;
      } else {
        const candidates = usableMovesOf(snap, "player");
        const pick = candidates[rng.nextInt(0, candidates.length - 1)]?.index ?? 0;
        sim.execute({ kind: "move", moveIndex: pick });
      }
      snap = sim.snapshot();
      if (snap.winner || snap.status === "finished") break;
    }

    const endSnap = sim.snapshot();
    // Because we swapped sides when perspective === "opponent", endSnap is always scored as "player".
    const value = evaluateSnapshot(endSnap, "player");
    stats[chosenSlot].visits += 1;
    stats[chosenSlot].totalValue += value;
  }

  const evaluations: MoveWinRateEvaluation[] = actions.map((a, i) => {
    const s = stats[i];
    const winRate = s.visits > 0 ? s.totalValue / s.visits : 0.5;
    return {
      moveIndex: a.index,
      moveName: a.name,
      winRate,
      delta: 0,
      visits: s.visits,
    };
  });

  // Baseline = visit-weighted average across all actions (represents current position value).
  const totalVisits = evaluations.reduce((sum, e) => sum + e.visits, 0);
  const currentWinRate =
    totalVisits > 0
      ? evaluations.reduce((sum, e) => sum + e.winRate * e.visits, 0) / totalVisits
      : evaluateSnapshot(snapshot, perspective);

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
