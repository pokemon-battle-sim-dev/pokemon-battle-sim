"""
AI-GENERATED FILE: models.py
Purpose: Typed models for battle simulator.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional


@dataclass
class Stats:
    """Core battle stats."""
    hp: int
    attack: int
    defense: int
    sp_attack: int
    sp_defense: int
    speed: int


@dataclass
class Move:
    """Move data fetched from PokéAPI."""
    name: str
    power: int
    accuracy: int
    pp: int
    move_type: str
    damage_class: str  # physical/special/status
    effect_chance: Optional[int]
    effect_entries: List[str] = field(default_factory=list)
    stat_changes: Dict[str, int] = field(default_factory=dict)
    stat_change_target: Optional[str] = None  # user/target when supplied by move effect data
    ailment: Optional[str] = None
    ailment_chance: Optional[int] = None
    current_pp: int = 0


@dataclass
class PokemonBattleData:
    """Battle-ready Pokémon data."""
    name: str
    level: int
    types: List[str]
    ability: str
    stats: Stats
    max_hp: int
    moves: List[Move]
    sprite_url: Optional[str] = None  # v3 bonus: sprite image URL
    status: Optional[str] = None
    stat_stages: Dict[str, int] = field(default_factory=lambda: {
        "attack": 0,
        "defense": 0,
        "sp_attack": 0,
        "sp_defense": 0,
        "speed": 0,
    })
    transformed_into: Optional[str] = None


@dataclass
class BattleState:
    """Mutable battle state."""
    player_hp: int
    opponent_hp: int
    turn_count: int
    winner: Optional[str]
