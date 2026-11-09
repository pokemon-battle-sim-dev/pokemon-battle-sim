"""
AI-GENERATED FILE: damage.py
Purpose: Damage calculation helpers (type chart, STAB, crit, stat stages, abilities).
"""

from __future__ import annotations

import random
from typing import Dict, List

from src.models import Move, PokemonBattleData

TYPE_CHART: Dict[str, Dict[str, float]] = {
    "normal": {"rock": 0.5, "ghost": 0.0, "steel": 0.5},
    "fire": {"fire": 0.5, "water": 0.5, "grass": 2.0, "ice": 2.0, "bug": 2.0, "rock": 0.5, "dragon": 0.5, "steel": 2.0},
    "water": {"fire": 2.0, "water": 0.5, "grass": 0.5, "ground": 2.0, "rock": 2.0, "dragon": 0.5},
    "electric": {"water": 2.0, "electric": 0.5, "grass": 0.5, "ground": 0.0, "flying": 2.0, "dragon": 0.5},
    "grass": {"fire": 0.5, "water": 2.0, "grass": 0.5, "poison": 0.5, "ground": 2.0, "flying": 0.5, "bug": 0.5, "rock": 2.0, "dragon": 0.5, "steel": 0.5},
    "ice": {"fire": 0.5, "water": 0.5, "grass": 2.0, "ground": 2.0, "flying": 2.0, "dragon": 2.0, "steel": 0.5, "ice": 0.5},
    "fighting": {"normal": 2.0, "ice": 2.0, "rock": 2.0, "dark": 2.0, "steel": 2.0, "poison": 0.5, "flying": 0.5, "psychic": 0.5, "bug": 0.5, "ghost": 0.0, "fairy": 0.5},
    "poison": {"grass": 2.0, "fairy": 2.0, "poison": 0.5, "ground": 0.5, "rock": 0.5, "ghost": 0.5, "steel": 0.0},
    "ground": {"fire": 2.0, "electric": 2.0, "grass": 0.5, "poison": 2.0, "flying": 0.0, "bug": 0.5, "rock": 2.0, "steel": 2.0},
    "flying": {"electric": 0.5, "grass": 2.0, "fighting": 2.0, "bug": 2.0, "rock": 0.5, "steel": 0.5},
    "psychic": {"fighting": 2.0, "poison": 2.0, "psychic": 0.5, "steel": 0.5, "dark": 0.0},
    "bug": {"fire": 0.5, "grass": 2.0, "fighting": 0.5, "poison": 0.5, "flying": 0.5, "psychic": 2.0, "ghost": 0.5, "dark": 2.0, "steel": 0.5, "fairy": 0.5},
    "rock": {"fire": 2.0, "ice": 2.0, "fighting": 0.5, "ground": 0.5, "flying": 2.0, "bug": 2.0, "steel": 0.5},
    "ghost": {"normal": 0.0, "psychic": 2.0, "ghost": 2.0, "dark": 0.5},
    "dragon": {"dragon": 2.0, "steel": 0.5, "fairy": 0.0},
    "dark": {"fighting": 0.5, "psychic": 2.0, "ghost": 2.0, "dark": 0.5, "fairy": 0.5},
    "steel": {"fire": 0.5, "water": 0.5, "electric": 0.5, "ice": 2.0, "rock": 2.0, "fairy": 2.0, "steel": 0.5},
    "fairy": {"fire": 0.5, "fighting": 2.0, "poison": 0.5, "dragon": 2.0, "dark": 2.0, "steel": 0.5},
}


def stage_multiplier(stage: int) -> float:
    """Convert stat stage [-6, 6] to multiplier."""
    stage = max(-6, min(6, stage))
    if stage >= 0:
        return (2 + stage) / 2
    return 2 / (2 + abs(stage))


def type_effectiveness(move_type: str, defender_types: List[str], defender_ability: str = "") -> float:
    """Compute type effectiveness multiplier with basic ability interactions."""
    # v2 bonus: Levitate gives ground immunity
    if defender_ability == "levitate" and move_type == "ground":
        return 0.0

    multiplier = 1.0
    atk_row = TYPE_CHART.get(move_type, {})
    for t in defender_types:
        multiplier *= atk_row.get(t, 1.0)
    return multiplier


def ability_attack_boost(attacker: PokemonBattleData, move: Move, current_hp: int) -> float:
    """v2 bonus: starter-like low HP ability boosts."""
    if current_hp > attacker.max_hp / 3:
        return 1.0

    ability = attacker.ability.lower()
    if ability == "blaze" and move.move_type == "fire":
        return 1.5
    if ability == "torrent" and move.move_type == "water":
        return 1.5
    if ability == "overgrow" and move.move_type == "grass":
        return 1.5
    if ability == "swarm" and move.move_type == "bug":
        return 1.5
    return 1.0


def calculate_damage(attacker: PokemonBattleData, defender: PokemonBattleData, move: Move, attacker_current_hp: int) -> int:
    """Simplified Pokémon damage formula with STAB, crit, random, type multiplier, ability boost."""
    if move.damage_class == "status":
        return 0

    if move.damage_class == "physical":
        atk_stat = attacker.stats.attack * stage_multiplier(attacker.stat_stages["attack"])
        def_stat = defender.stats.defense * stage_multiplier(defender.stat_stages["defense"])
    else:
        atk_stat = attacker.stats.sp_attack * stage_multiplier(attacker.stat_stages["sp_attack"])
        def_stat = defender.stats.sp_defense * stage_multiplier(defender.stat_stages["sp_defense"])

    power = max(1, move.power)
    level = attacker.level

    base_damage = (((2 * level / 5 + 2) * power * max(1, atk_stat) / max(1, def_stat)) / 50) + 2

    stab = 1.5 if move.move_type in attacker.types else 1.0
    type_mult = type_effectiveness(move.move_type, defender.types, defender.ability.lower())
    crit = 1.5 if random.random() < 0.0625 else 1.0
    rand = random.uniform(0.85, 1.0)
    ability_mult = ability_attack_boost(attacker, move, attacker_current_hp)

    damage = int(base_damage * stab * type_mult * crit * rand * ability_mult)
    return max(1 if type_mult > 0 else 0, damage)