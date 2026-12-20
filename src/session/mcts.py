"""Simultaneous-move MCTS (Decoupled UCB1) for battle analysis and AI play.

Inspired by `pmariglia/foul-play` and `RotomLearn/PokeZero`: evaluates each
usable move by running short deterministic rollouts on deep-copied engine state
and scoring terminal or horizon positions in ``[0.0, 1.0]``.
"""

from __future__ import annotations

import math
import random
from copy import deepcopy
from dataclasses import dataclass
from typing import List, Optional

from src.battle import apply_end_of_turn_effects, execute_turn
from src.models import BattleState, Move, PokemonBattleData
from src.rng import rng_scope

# Decoupled-UCB1 exploration constant. This is intentionally NOT the PUCT_C
# used by the TypeScript search: UCB1 has no prior term, so the two searches
# cannot be aligned by copying a single number (docs/design/mcts.md §9.2).
_EXPLORATION_C = 1.1
DEFAULT_ITERATIONS = 96
DEFAULT_MAX_DEPTH = 2


@dataclass
class MoveWinRate:
    move_index: int
    move_name: str
    win_rate: float
    delta: float
    visits: int


@dataclass
class MctsResult:
    current_win_rate: float
    best_move_index: int
    iterations: int
    evaluations: List[MoveWinRate]


def _status_penalty(p: PokemonBattleData) -> float:
    if p.status in {"burn", "poison", "paralysis"}:
        return 0.04
    if p.status in {"sleep", "freeze"}:
        return 0.07
    return 0.0


def evaluate_state(
    opponent: PokemonBattleData,
    player: PokemonBattleData,
    opponent_hp: int,
    player_hp: int,
) -> float:
    """Return estimated win probability for ``opponent`` in ``[0.0, 1.0]``."""
    if player_hp <= 0 and opponent_hp > 0:
        return 1.0
    if opponent_hp <= 0 and player_hp > 0:
        return 0.0
    if opponent_hp <= 0 and player_hp <= 0:
        return 0.5

    o_frac = opponent_hp / max(1, opponent.max_hp)
    p_frac = player_hp / max(1, player.max_hp)
    score = 0.5 + 0.42 * (o_frac - p_frac) + (_status_penalty(player) - _status_penalty(opponent))
    return max(0.02, min(0.98, score))


def _select_ucb1(visits: List[int], totals: List[float], total_iters: int) -> int:
    for i, v in enumerate(visits):
        if v == 0:
            return i
    log_n = math.log(max(1, total_iters))
    best_idx = 0
    best_val = float("-inf")
    for i, v in enumerate(visits):
        mean = totals[i] / v
        ucb = mean + _EXPLORATION_C * math.sqrt(log_n / v)
        if ucb > best_val:
            best_val = ucb
            best_idx = i
    return best_idx


def analyze_position_mcts(
    opponent: PokemonBattleData,
    player: PokemonBattleData,
    *,
    opponent_hp: Optional[int] = None,
    player_hp: Optional[int] = None,
    iterations: int = DEFAULT_ITERATIONS,
    max_depth: int = DEFAULT_MAX_DEPTH,
    rng: Optional[random.Random] = None,
) -> MctsResult:
    """Run Decoupled-UCB1 MCTS from ``opponent``'s perspective."""
    rng = rng if rng is not None else random.Random(2026)
    opp_hp = opponent.current_hp if opponent_hp is None else opponent_hp
    plr_hp = player.current_hp if player_hp is None else player_hp

    usable_opp = [(i, m) for i, m in enumerate(opponent.moves) if m.current_pp > 0]
    if not usable_opp:
        return MctsResult(
            current_win_rate=evaluate_state(opponent, player, opp_hp, plr_hp),
            best_move_index=0,
            iterations=0,
            evaluations=[],
        )

    usable_plr = [m for m in player.moves if m.current_pp > 0] or (
        [player.moves[0]] if player.moves else []
    )
    if not usable_plr:
        return MctsResult(
            current_win_rate=evaluate_state(opponent, player, opp_hp, plr_hp),
            best_move_index=usable_opp[0][0],
            iterations=0,
            evaluations=[],
        )

    total_iters = max(len(usable_opp) * 4, iterations)
    visits = [0] * len(usable_opp)
    totals = [0.0] * len(usable_opp)

    for step in range(total_iters):
        slot = _select_ucb1(visits, totals, step + 1)
        opp_copy = deepcopy(opponent)
        plr_copy = deepcopy(player)
        state = BattleState(player_hp=plr_hp, opponent_hp=opp_hp, turn_count=0, winner=None)
        sim_rng = random.Random(rng.randint(1, 1_000_000_000))

        with rng_scope(sim_rng):
            opp_move = opp_copy.moves[usable_opp[slot][0]]
            plr_move = deepcopy(sim_rng.choice(usable_plr))
            execute_turn(state, plr_copy, opp_copy, plr_move, opp_move)
            if state.player_hp > 0 and state.opponent_hp > 0:
                apply_end_of_turn_effects(state, plr_copy, opp_copy)

            for _ in range(1, max_depth):
                if state.player_hp <= 0 or state.opponent_hp <= 0:
                    break
                o_next = [m for m in opp_copy.moves if m.current_pp > 0]
                p_next = [m for m in plr_copy.moves if m.current_pp > 0]
                if not o_next or not p_next:
                    break
                execute_turn(state, plr_copy, opp_copy, sim_rng.choice(p_next), sim_rng.choice(o_next))
                if state.player_hp > 0 and state.opponent_hp > 0:
                    apply_end_of_turn_effects(state, plr_copy, opp_copy)

        val = evaluate_state(opp_copy, plr_copy, state.opponent_hp, state.player_hp)
        visits[slot] += 1
        totals[slot] += val

    total_v = sum(visits)
    raw_rates = [totals[i] / visits[i] if visits[i] else 0.5 for i in range(len(usable_opp))]
    baseline = (
        sum(raw_rates[i] * visits[i] for i in range(len(usable_opp))) / total_v
        if total_v > 0
        else evaluate_state(opponent, player, opp_hp, plr_hp)
    )
    evals = [
        MoveWinRate(
            move_index=usable_opp[i][0],
            move_name=usable_opp[i][1].name,
            win_rate=raw_rates[i],
            delta=raw_rates[i] - baseline,
            visits=visits[i],
        )
        for i in range(len(usable_opp))
    ]
    best = max(evals, key=lambda e: e.win_rate)
    return MctsResult(
        current_win_rate=baseline,
        best_move_index=best.move_index,
        iterations=total_iters,
        evaluations=evals,
    )
