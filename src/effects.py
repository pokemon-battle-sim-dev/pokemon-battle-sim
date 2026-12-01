"""
AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
Purpose: Handle accuracy checks, status application, and turn-end effects.
"""

from __future__ import annotations

from typing import List, Tuple

from src.rng import RngProxy

random = RngProxy()

from src.battle_events import (
    record_stat_change,
    record_status_apply,
    record_status_damage,
)
from src.models import Move, PokemonBattleData


SUPPORTED_AILMENTS = {
    "burn", "poison", "paralysis", "sleep", "freeze", "confusion", "flinch",
    "trap", "nightmare", "yawn", "leech-seed", "perish-song", "infatuation",
}
AILMENT_TYPE_IMMUNITIES = {
    "burn": {"fire"},
    "poison": {"poison", "steel"},
    "paralysis": {"electric"},
    "freeze": {"ice"},
}


def accuracy_check(
    move: Move,
    attacker: PokemonBattleData | None = None,
    defender: PokemonBattleData | None = None,
) -> bool:
    """Return whether a move hits based on accuracy."""
    effects = attacker.battle_effects if attacker is not None else {}
    weather = effects.get("weather")
    weather_name = weather.get("name") if isinstance(weather, dict) else None
    if (
        move.name in {"thunder", "hurricane"} and weather_name == "rain"
        or move.name == "blizzard" and weather_name in {"hail", "snow"}
        or defender is not None and defender.volatile_statuses.get("lock-on", 0) > 0
        or defender is not None and defender.volatile_statuses.get("telekinesis", 0) > 0
    ):
        return True
    acc = move.accuracy if move.accuracy is not None else 100
    if attacker is not None or defender is not None:
        accuracy_stage = (attacker.stat_stages.get("accuracy", 0) if attacker else 0)
        evasion_stage = (
            0
            if defender is not None and (
                defender.volatile_statuses.get("identified", 0) > 0
                or defender.volatile_statuses.get("miracle-eye", 0) > 0
            )
            else defender.stat_stages.get("evasion", 0) if defender else 0
        )
        stage = max(-6, min(6, accuracy_stage - evasion_stage))
        modifier = (3 + stage) / 3 if stage >= 0 else 3 / (3 - stage)
        acc = int(acc * modifier)
    acc = max(0, min(100, int(acc)))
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


def can_act(
    pokemon: PokemonBattleData,
    ignore_status_restrictions: bool = False,
) -> Tuple[bool, str]:
    """Determine if a Pokémon can act this turn due to status."""
    if ignore_status_restrictions:
        if pokemon.status is None:
            return True, ""
        return True, f"Developer mode ignored {pokemon.status} action restrictions."
    if pokemon.volatile_statuses.get("flinch", 0) > 0:
        pokemon.volatile_statuses.pop("flinch", None)
        return False, f"{pokemon.name.title()} flinched and couldn't move!"
    confusion_turns = pokemon.volatile_statuses.get("confusion", 0)
    if confusion_turns > 0:
        pokemon.volatile_statuses["confusion"] = confusion_turns - 1
        if random.random() < (1 / 3):
            return False, f"{pokemon.name.title()} hurt itself in confusion and couldn't move!"
        if confusion_turns == 1:
            pokemon.volatile_statuses.pop("confusion", None)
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


def maybe_apply_ailment(
    attacker_move: Move,
    defender: PokemonBattleData,
    attacker: PokemonBattleData | None = None,
    force_effect: bool = False,
) -> str:
    """Apply an ailment to its intended target when chance and immunity allow."""
    ailment = attacker_move.ailment
    if ailment not in SUPPORTED_AILMENTS:
        return ""
    target = (
        attacker
        if getattr(attacker_move, "ailment_target", None) == "user" and attacker is not None
        else defender
    )
    if target.status is not None:
        return ""
    if ailment in target.volatile_statuses:
        return ""

    effects = target.battle_effects
    if effects.get("safeguard", 0) > 0 and ailment in {
        "burn", "poison", "paralysis", "sleep", "freeze", "confusion", "infatuation"
    }:
        return f"{target.name.title()} is protected by Safeguard."
    terrain = effects.get("terrain")
    terrain_name = terrain.get("name") if isinstance(terrain, dict) else None
    if (
        ailment == "sleep"
        and terrain_name in {"electric", "misty"}
        and not (
            "flying" in target.types
            or target.ability.lower() == "levitate"
            or "magnet-rise" in target.volatile_statuses
            or "telekinesis" in target.volatile_statuses
        )
    ):
        return f"{target.name.title()} is protected from sleep by the terrain."

    if attacker_move.name == "yawn":
        if "yawn" in target.volatile_statuses:
            return ""
        target.volatile_statuses["yawn"] = 2
        return f"{target.name.title()} grew drowsy!"

    immune_types = AILMENT_TYPE_IMMUNITIES.get(ailment, set())
    if any(type_name.lower() in immune_types for type_name in target.types):
        return f"{target.name.title()} is immune to {ailment}."

    chance = ailment_application_chance(attacker_move)
    if not force_effect and (
        chance <= 0 or (chance < 100 and random.randint(1, 100) > chance)
    ):
        return ""

    if ailment in {"burn", "poison", "paralysis", "sleep", "freeze"}:
        target.status = ailment
        record_status_apply(target, ailment)
        return f"{target.name.title()} is now {ailment}!"

    if ailment == "confusion":
        target.volatile_statuses[ailment] = random.randint(2, 5)
    elif ailment == "flinch":
        target.volatile_statuses[ailment] = 1
    elif ailment == "trap":
        target.volatile_statuses[ailment] = random.randint(4, 5)
    else:
        target.volatile_statuses[ailment] = 1
    record_status_apply(target, ailment)
    return f"{target.name.title()} was afflicted with {ailment}!"


def apply_stat_changes(
    attacker: PokemonBattleData,
    defender: PokemonBattleData,
    move: Move,
    force_effect: bool = False,
) -> List[str]:
    """Apply a move's stat stages to its documented user or target."""
    logs = []
    chance = move.effect_chance
    if not force_effect and chance is not None and 0 < chance < 100:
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
        if (
            target is defender
            and delta < 0
            and defender.battle_effects.get("mist", 0) > 0
        ):
            logs.append(f"{defender.name.title()} is protected from stat drops by Mist.")
            continue
        if target.ability.lower() == "simple":
            delta *= 2
        old = target.stat_stages.get(stat, 0)
        new = max(-6, min(6, old + delta))
        target.stat_stages[stat] = new

        # Track whether a stat was lowered this turn (used by Lash Out).
        if delta < 0 and new < old:
            target.stat_lowered_this_turn = True

        stat_name = stat.replace("_", " ")
        if new == old:
            direction = "rise" if delta > 0 else "fall"
            logs.append(f"{target.name.title()}'s {stat_name} cannot {direction} any further.")
            continue

        record_stat_change(target, stat, new - old)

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
        record_status_damage(pokemon, dmg, max(0, current_hp - dmg), "burn")
        return max(0, current_hp - dmg), f"{pokemon.name.title()} is hurt by burn ({dmg})."
    if pokemon.status == "poison":
        dmg = max(1, max_hp // 8)
        record_status_damage(pokemon, dmg, max(0, current_hp - dmg), "poison")
        return max(0, current_hp - dmg), f"{pokemon.name.title()} is hurt by poison ({dmg})."
    return current_hp, ""
