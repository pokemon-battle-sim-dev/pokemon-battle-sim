"""Opponent action selection (multi-tier battle AI), independent of Streamlit.

Difficulty tiers:
- ``easy``   — picks a random usable move (original behavior).
- ``normal`` — evaluates STAB, type effectiveness, accuracy, healing, and status.
- ``hard``   — adds deterministic lethal-KO checks (preferring priority finishers),
               hazard timing, and avoids wasted boosts/immunities.
- ``expert`` — adds tactical stalls (Protect vs burn/poison/Leech Seed),
               sound-move Substitute bypass, and matchup-aware switching.

Passing a seeded ``random.Random`` keeps every tier deterministic.
"""

from __future__ import annotations

import random
from typing import List, Optional

from src.battle_constants import (
    PROTECT_MOVES,
    SOUND_MOVES,
    USER_HEALING_MOVES,
)
from src.damage import battle_type_effectiveness, calculate_damage, type_effectiveness
from src.effects import AILMENT_TYPE_IMMUNITIES
from src.models import Move, PokemonBattleData
from src.rng import rng_scope

AI_DIFFICULTIES = ("easy", "normal", "hard", "expert", "mcts")
_HAZARD_MOVES = {"spikes", "toxic-spikes", "stealth-rock", "sticky-web"}
_STATUS_AILMENTS = {"burn", "poison", "paralysis", "sleep", "freeze"}


def _normalize_difficulty(difficulty: Optional[str]) -> str:
    value = (difficulty or "normal").strip().lower()
    return value if value in AI_DIFFICULTIES else "normal"


def _estimate_damage(
    opponent: PokemonBattleData,
    player: PokemonBattleData,
    move: Move,
    opponent_hp: int,
    player_hp: int,
) -> int:
    """Deterministic expected damage preview (no RNG mutation)."""
    if move.damage_class == "status":
        return 0
    with rng_scope(random.Random(0)):
        return max(
            0,
            calculate_damage(
                opponent,
                player,
                move,
                opponent_hp,
                defender_current_hp=player_hp,
            ),
        )


def _score_move(
    opponent: PokemonBattleData,
    move: Move,
    player: Optional[PokemonBattleData],
    difficulty: str,
    opponent_hp: int,
    player_hp: int,
) -> float:
    if difficulty == "easy" or player is None:
        return 1.0

    score = 0.0
    hp_ratio = opponent_hp / max(1, opponent.max_hp)
    target_hp_ratio = player_hp / max(1, player.max_hp)

    if move.damage_class != "status":
        eff = battle_type_effectiveness(move.move_type, player)
        if eff == 0:
            return -50.0
        acc = (move.accuracy if move.accuracy is not None else 100) / 100.0
        stab = 1.5 if move.move_type in opponent.types else 1.0
        power = move.power or 0
        if difficulty == "normal":
            score = power * eff * stab * max(0.3, acc)
        else:
            est = _estimate_damage(opponent, player, move, opponent_hp, player_hp)
            score = est * max(0.4, acc)
            # Prioritize securing a KO, strongly favoring priority moves.
            if est >= player_hp:
                score += 220.0 + (move.priority * 60.0)
            elif est >= player_hp * 0.5:
                score += 45.0
            if difficulty == "expert":
                # Bypass Substitute with sound moves when available.
                if player.substitute_hp > 0 and move.name in SOUND_MOVES:
                    score += 65.0
                # Reward super-effective coverage slightly above raw neutral damage.
                if eff >= 2.0:
                    score += 25.0
    else:
        name = move.name
        if name in USER_HEALING_MOVES:
            if hp_ratio < 0.35:
                score = 150.0
            elif hp_ratio < 0.55 and difficulty in {"hard", "expert"}:
                score = 95.0
            else:
                score = -10.0
        elif name in PROTECT_MOVES:
            has_chip = (
                player.status in {"burn", "poison"}
                or "leech-seed" in player.volatile_statuses
            )
            already_protected = opponent.volatile_statuses.get("protected", 0) > 0
            if difficulty == "expert" and has_chip and not already_protected:
                score = 120.0
            else:
                score = 8.0
        elif name in _HAZARD_MOVES:
            already_set = player.side_conditions.get(name, 0) > 0
            if not already_set and target_hp_ratio > 0.6 and difficulty in {"hard", "expert"}:
                score = 85.0
            else:
                score = -20.0
        elif move.ailment in _STATUS_AILMENTS:
            immune = any(
                t.lower() in AILMENT_TYPE_IMMUNITIES.get(move.ailment, set())
                for t in player.types
            )
            if player.status is not None or immune:
                score = -30.0
            elif difficulty == "expert" and move.ailment == "burn" and player.stats.attack > player.stats.sp_attack:
                score = 105.0
            else:
                score = 72.0
        elif move.stat_changes:
            useful = False
            for stat, delta in move.stat_changes.items():
                if delta > 0 and opponent.stat_stages.get(stat, 0) < 6:
                    useful = True
                elif delta < 0 and player.stat_stages.get(stat, 0) > -6:
                    useful = True
            if not useful:
                score = -25.0
            elif hp_ratio > 0.6 and difficulty in {"hard", "expert"}:
                score = 75.0
            else:
                score = 40.0
        else:
            score = 15.0

    return score


def choose_opponent_move(
    opponent: PokemonBattleData,
    rng=None,
    *,
    player: Optional[PokemonBattleData] = None,
    difficulty: str = "normal",
    opponent_hp: Optional[int] = None,
    player_hp: Optional[int] = None,
):
    """Choose a usable move according to ``difficulty``.

    Preserves the historical ``choose_opponent_move(opponent, rng)`` signature.
    Raises ``ValueError`` when the opponent has no moves at all.
    """
    rng = rng if rng is not None else random
    usable_moves = [move for move in opponent.moves if move.current_pp > 0]
    if not usable_moves:
        if not opponent.moves:
            raise ValueError(f"{opponent.name} has no moves available.")
        return opponent.moves[0]

    tier = _normalize_difficulty(difficulty)
    if tier == "easy" or player is None:
        return rng.choice(usable_moves)

    opp_hp = opponent.current_hp if opponent_hp is None else opponent_hp
    plr_hp = player.current_hp if player_hp is None else player_hp

    if tier == "mcts":
        from src.session.mcts import analyze_position_mcts

        result = analyze_position_mcts(
            opponent,
            player,
            opponent_hp=opp_hp,
            player_hp=plr_hp,
            # Aligned with the TypeScript `mcts` tier budget (docs/design/mcts.md §9.2).
            iterations=96,
            max_depth=2,
            rng=rng if isinstance(rng, random.Random) else None,
        )
        if 0 <= result.best_move_index < len(opponent.moves):
            return opponent.moves[result.best_move_index]
        return usable_moves[0]

    scored = [
        (_score_move(opponent, move, player, tier, opp_hp, plr_hp), move)
        for move in usable_moves
    ]
    best_score = max(score for score, _ in scored)

    if tier == "normal":
        # Pick randomly among near-best moves (within 15%) for natural variety.
        margin = max(10.0, abs(best_score) * 0.15)
        top = [move for score, move in scored if score >= best_score - margin]
        return rng.choice(top)

    top = [move for score, move in scored if score == best_score]
    return rng.choice(top) if len(top) > 1 else top[0]


def next_alive_index(hps: List[int], current: int) -> int:
    """Return the first party slot with HP remaining, excluding ``current``."""
    for index, hp in enumerate(hps):
        if index != current and hp > 0:
            return index
    return current


def choose_opponent_switch(
    team: List[PokemonBattleData],
    hps: List[int],
    current: int,
    player: Optional[PokemonBattleData] = None,
    *,
    difficulty: str = "normal",
) -> int:
    """Pick the best reserve slot when replacing a fainted Pokémon."""
    candidates = [i for i, hp in enumerate(hps) if i != current and hp > 0]
    if not candidates:
        return current
    tier = _normalize_difficulty(difficulty)
    if tier == "easy" or player is None:
        return candidates[0]

    best_idx = candidates[0]
    best_score = float("-inf")
    for idx in candidates:
        mon = team[idx]
        hp_frac = hps[idx] / max(1, mon.max_hp)
        off_score = max(
            (type_effectiveness(m.move_type, player.types, player.ability) for m in mon.moves if m.damage_class != "status"),
            default=1.0,
        )
        def_penalty = max(
            (type_effectiveness(t, mon.types, mon.ability) for t in player.types),
            default=1.0,
        )
        score = hp_frac * 40.0 + off_score * 30.0 - def_penalty * 20.0
        if score > best_score:
            best_score = score
            best_idx = idx
    return best_idx
