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
    ailment_target: Optional[str] = None  # user/target, inferred from effect text
    ailment: Optional[str] = None
    ailment_chance: Optional[int] = None
    current_pp: int = 0
    min_hits: int = 1
    max_hits: int = 1
    is_charge_move: bool = False
    accuracy_per_hit: bool = False
    priority: int = 0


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
    weight: int = 0  # PokéAPI hectograms; only ratios are used by weight-based moves.
    friendship: int = 70
    stockpile_count: int = 0
    # How many Stockpile uses actually raised each defensive stat. Stockpiles
    # that hit the +6 cap (and therefore did not change the stat) are excluded,
    # so Spit Up / Swallow can remove exactly the boosts that took effect.
    stockpile_stat_boosts: Dict[str, int] = field(default_factory=dict)
    last_damage_taken: int = 0
    last_damage_class: Optional[str] = None
    bide_turns: int = 0
    bide_damage: int = 0
    battle_effects: Dict[str, object] = field(default_factory=dict)
    sprite_url: Optional[str] = None  # v3 bonus: sprite image URL
    status: Optional[str] = None
    volatile_statuses: Dict[str, int] = field(default_factory=dict)
    stat_stages: Dict[str, int] = field(default_factory=lambda: {
        "attack": 0,
        "defense": 0,
        "sp_attack": 0,
        "sp_defense": 0,
        "speed": 0,
        "accuracy": 0,
        "evasion": 0,
    })
    transformed_into: Optional[str] = None
    charging_move: Optional[str] = None
    charged: bool = False
    charged_turns: int = 0
    consecutive_move: Optional[str] = None
    consecutive_move_count: int = 0
    held_item: Optional[str] = None
    consumed_item: Optional[str] = None
    last_used_move: Optional[Move] = None
    last_move_received_type: Optional[str] = None
    selected_move: Optional[Move] = None
    substitute_hp: int = 0
    disabled_moves: Dict[str, int] = field(default_factory=dict)
    encored_move: Optional[str] = None
    encore_turns: int = 0
    original_ability: Optional[str] = None
    turns_active: int = 0
    side_conditions: Dict[str, object] = field(default_factory=dict)
    reserves: List["ReservePokemon"] = field(default_factory=list)
    # Whether the Pokémon has already acted this turn (used by Payback, which
    # doubles in power if the target has already moved).
    acted_this_turn: bool = False
    # Whether the Pokémon's last move attempt failed (used by Stomping Tantrum,
    # which doubles in power if the previous move failed).
    last_move_failed: bool = False
    # Whether any of the Pokémon's stats were lowered this turn (used by Lash
    # Out, which doubles in power if a stat was lowered this turn).
    stat_lowered_this_turn: bool = False


@dataclass
class ReservePokemon:
    """A benched Pokémon and its current HP, for optional switching mechanics."""
    pokemon: PokemonBattleData
    current_hp: int


@dataclass
class BattleState:
    """Mutable battle state."""
    player_hp: int
    opponent_hp: int
    turn_count: int
    winner: Optional[str]
