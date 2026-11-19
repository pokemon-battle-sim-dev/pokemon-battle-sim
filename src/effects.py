"""
AI-GENERATED FILE: effects.py
Purpose: Handle accuracy checks, status application, and turn-end effects.
"""

from __future__ import annotations

import random
from typing import List, Tuple

from src.models import Move, PokemonBattleData


SUPPORTED_AILMENTS = {"burn", "poison", "paralysis", "sleep", "freeze"}


def accuracy_check(move: Move) -> bool:
    """Return whether a move hits based on accuracy."""
    acc = move.accuracy if move.accuracy is not None else 100
    return random.randint(1, 100) <= acc


def ailment_application_chance(move: Move) -> int:
    """Return the ailment chance after a move has passed its accuracy check.

    PokéAPI reports ``meta.ailment_chance == 0`` for direct status moves such
    as Thunder Wave and Will-O-Wisp. For those moves, zero means there is no
    secondary-effect roll: the ailment is applied whenever the move hits.
    Damaging moves use their positive metadata chance instead.
    """
    if move.ailment not in SUPPORTED_AILMENTS:
        return 0

    for chance in (move.ailment_chance, move.effect_chance):
        if chance is not None and chance > 0:
            return min(100, int(chance))

    return 100 if move.damage_class == "status" else 0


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
    if ailment not in SUPPORTED_AILMENTS:
        return ""
    if defender.status is not None:
        return ""

    chance = ailment_application_chance(attacker_move)
    if chance <= 0 or (chance < 100 and random.randint(1, 100) > chance):
        return ""

    defender.status = ailment
    return f"{defender.name.title()} is now {ailment}!"


def apply_stat_changes(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move
) -> List[str]:
    """Apply a move's stat stages to its documented user or target."""
    logs = []
    chance = move.effect_chance
    if chance is not None and 0 < chance < 100:
        if random.randint(1, 100) > chance:
            return logs

    for stat, delta in move.stat_changes.items():
        if delta == 0:
            continue

        change_target = getattr(move, "stat_change_target", None)
        target = (
            attacker if change_target == "user"
            else defender if change_target == "target"
            else attacker if delta > 0
            else defender
        )
        old = target.stat_stages.get(stat, 0)
        new = max(-6, min(6, old + delta))
        target.stat_stages[stat] = new

        stat_name = stat.replace("_", " ")
        if new == old:
            direction = "rise" if delta > 0 else "fall"
            logs.append(f"{target.name.title()}'s {stat_name} cannot {direction} any further.")
            continue

        if target is attacker:
            if delta > 0:
                logs.append(f"{attacker.name.title()}'s {stat_name} rose ({old} -> {new}).")
            else:
                logs.append(f"{attacker.name.title()}'s {stat_name} fell ({old} -> {new}).")
        else:
            if delta > 0:
                logs.append(f"{defender.name.title()}'s {stat_name} rose ({old} -> {new}).")
            else:
                logs.append(f"{defender.name.title()}'s {stat_name} fell ({old} -> {new}).")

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
