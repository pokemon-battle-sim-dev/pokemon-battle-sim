"""
AI-GENERATED FILE: effects.py
Purpose: Handle accuracy checks, status application, and turn-end effects.
"""

from __future__ import annotations

import random
from typing import List, Tuple

from src.models import Move, PokemonBattleData


def accuracy_check(move: Move) -> bool:
    """Return whether a move hits based on accuracy."""
    acc = move.accuracy if move.accuracy is not None else 100
    return random.randint(1, 100) <= acc


def can_act(pokemon: PokemonBattleData) -> Tuple[bool, str]:
    """Determine if a Pokémon can act this turn due to status."""
    if pokemon.status == "sleep":
        # 50% chance to wake and act
        if random.random() < 0.5:
            pokemon.status = None
            return True, f"{pokemon.name.title()} woke up!"
        return False, f"{pokemon.name.title()} is asleep."
    if pokemon.status == "freeze":
        # 20% chance to thaw
        if random.random() < 0.2:
            pokemon.status = None
            return True, f"{pokemon.name.title()} thawed out!"
        return False, f"{pokemon.name.title()} is frozen solid."
    if pokemon.status == "paralysis":
        # 25% full paralysis
        if random.random() < 0.25:
            return False, f"{pokemon.name.title()} is fully paralyzed!"
    return True, ""


def maybe_apply_ailment(attacker_move: Move, defender: PokemonBattleData) -> str:
    """Apply ailment if move supports it and chance triggers."""
    ailment = attacker_move.ailment
    if not ailment or ailment in {"none", "unknown"}:
        return ""
    if defender.status is not None:
        return ""

    chance = attacker_move.ailment_chance if attacker_move.ailment_chance is not None else 0
    if random.randint(1, 100) > chance:
        return ""

    if ailment in {"burn", "poison", "paralysis", "sleep", "freeze"}:
        defender.status = ailment
        return f"{defender.name.title()} is now {ailment}!"
    return ""


def apply_stat_changes(user: PokemonBattleData, move: Move) -> List[str]:
    """Apply move stat stage changes to user (simplified self-target handling)."""
    logs = []
    for stat, delta in move.stat_changes.items():
        old = user.stat_stages.get(stat, 0)
        user.stat_stages[stat] = max(-6, min(6, old + delta))
        if delta > 0:
            logs.append(f"{user.name.title()}'s {stat} rose!")
        elif delta < 0:
            logs.append(f"{user.name.title()}'s {stat} fell!")
    return logs


def end_of_turn_status_damage(pokemon: PokemonBattleData, current_hp: int, max_hp: int) -> Tuple[int, str]:
    """Apply burn/poison residual damage."""
    if pokemon.status == "burn":
        dmg = max(1, max_hp // 16)
        return max(0, current_hp - dmg), f"{pokemon.name.title()} is hurt by burn ({dmg})."
    if pokemon.status == "poison":
        dmg = max(1, max_hp // 8)
        return max(0, current_hp - dmg), f"{pokemon.name.title()} is hurt by poison ({dmg})."
    return current_hp, ""