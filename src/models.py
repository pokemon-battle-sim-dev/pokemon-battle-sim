"""
AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
Purpose: Typed models for battle simulator.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, fields as dataclass_fields, replace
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

    def to_dict(self) -> dict:
        """Serialize this ``Stats`` to a plain dict."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Stats":
        """Build a ``Stats`` from a plain dict."""
        return cls(**data)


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
    # PokéAPI's ``meta.category`` (e.g. "damage", "force-switch", "unique").
    # Kept for reference/classification, but battle switch behaviour is decided
    # by the explicit effect mapping in ``src/battle.py`` — PokéAPI's category
    # cannot fully express moves such as Dragon Tail (category "damage" but with
    # a damage-then-force-switch effect).
    meta_category: Optional[str] = None

    def to_dict(self) -> dict:
        """Serialize this ``Move`` to a plain dict."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "Move":
        """Build a ``Move`` from a dict, ignoring unknown keys."""
        known = {f.name for f in dataclass_fields(cls)}
        return cls(**{k: v for k, v in data.items() if k in known})


@dataclass
class TransformSnapshot:
    """The Pokémon's original battle attributes, saved the moment it transforms.

    Transform overwrites several battle-relevant fields (types, ability, stats,
    base stats, weight, moves and stat stages) with copies of the target's.
    Those copied values are strictly temporary and must never leak back into the
    Pokémon's base data, so the originals are snapshotted here and restored when
    the Pokémon switches out. HP (current and max), level, held item, nickname
    and permanent status are intentionally absent — they are never copied by
    Transform and therefore need no restoration.
    """
    types: List[str]
    ability: str
    stats: "Stats"
    base_stats: Optional[Dict[str, int]]
    weight: int
    moves: List["Move"]
    stat_stages: Dict[str, int]

    def to_dict(self) -> dict:
        """Serialize this ``TransformSnapshot`` to a plain dict."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "TransformSnapshot":
        """Build a ``TransformSnapshot`` from a dict."""
        data = dict(data)
        if data.get("stats"):
            data["stats"] = Stats.from_dict(data["stats"])
        data["moves"] = [Move.from_dict(m) for m in data.get("moves") or []]
        known = {f.name for f in dataclass_fields(cls)}
        return cls(**{k: v for k, v in data.items() if k in known})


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
    # The Pokémon's single persistent current HP. This is the authoritative
    # battle HP for this individual (0 means fainted); it replaces the three
    # previously-parallel HP views (BattleState.active HP, player_team_hps,
    # reserves[].current_hp). ``max_hp`` is still the maximum.
    current_hp: int = 0
    nickname: Optional[str] = None
    nature: str = "neutral"  # 性格倾向（nature_style），如 "offense (+Atk, -Def)"
    base_stats: Optional[Dict[str, int]] = None  # 基础能力值（PokéAPI base stats，键为 PokéAPI 标准名）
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
    # Snapshot of the pre-Transform data, restored when the Pokémon switches out.
    transform_snapshot: Optional["TransformSnapshot"] = None
    # --- Boss / special battle-entity attributes. ---------------------------
    # These belong to the battle entity (a Boss, a Dynamaxed or Terastallized
    # Pokémon), not to the Pokémon's base form. Transform / Imposter must never
    # copy any of them: they are intentionally left out of the transform copy.
    is_boss: bool = False
    boss_hp_multiplier: float = 1.0
    boss_damage_multiplier: float = 1.0
    boss_phase: Optional[str] = None
    boss_action_script: Optional[str] = None
    boss_shield_hp: int = 0
    boss_turn_timer: int = 0
    dynamax: bool = False
    gigantamax: bool = False
    gigantamax_factor: bool = False
    terastallized: bool = False
    tera_type: Optional[str] = None
    # Species name shown while under Illusion; non-None means Illusion is active.
    illusion_disguise: Optional[str] = None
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

    def to_dict(self) -> dict:
        # ``reserves`` forms an object cycle between teammates (each reserve
        # points back at another team member), which ``asdict`` cannot handle.
        # Drop it here — it is rebuilt by ``BattleSession`` from the full team.
        """Serialize this Pokémon to a dict, dropping the cyclic ``reserves``."""
        return asdict(replace(self, reserves=[]))

    @classmethod
    def from_dict(cls, data: dict) -> "PokemonBattleData":
        """Rebuild a Pokémon from a dict, restoring nested objects."""
        data = dict(data)
        # ``reserves`` is always empty in the serialized form and is rebuilt by
        # ``BattleSession.from_dict``; ignore any residual value.
        data["reserves"] = []
        # Backward-compatible default: data without an explicit ``current_hp``
        # (older snapshots / hand-built dicts) starts at full HP.
        if data.get("current_hp") is None:
            data["current_hp"] = data.get("max_hp", 0)
        if data.get("stats"):
            data["stats"] = Stats.from_dict(data["stats"])
        data["moves"] = [Move.from_dict(m) for m in data.get("moves") or []]
        if data.get("transform_snapshot"):
            data["transform_snapshot"] = TransformSnapshot.from_dict(data["transform_snapshot"])
        data["reserves"] = [
            ReservePokemon.from_dict(r) for r in data.get("reserves") or []
        ]
        if data.get("last_used_move"):
            data["last_used_move"] = Move.from_dict(data["last_used_move"])
        if data.get("selected_move"):
            data["selected_move"] = Move.from_dict(data["selected_move"])
        known = {f.name for f in dataclass_fields(cls)}
        return cls(**{k: v for k, v in data.items() if k in known})


@dataclass
class ReservePokemon:
    """A benched Pokémon and its current HP, for optional switching mechanics."""
    pokemon: PokemonBattleData
    current_hp: int

    def to_dict(self) -> dict:
        """Serialize this reserve entry to a plain dict."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "ReservePokemon":
        """Build a reserve entry from a dict."""
        data = dict(data)
        data["pokemon"] = PokemonBattleData.from_dict(data["pokemon"])
        return cls(**data)


@dataclass
class BattleState:
    """Mutable battle state."""
    player_hp: int
    opponent_hp: int
    turn_count: int
    winner: Optional[str]
    # Index of the currently active Pokémon in each side's team (0-based).
    player_idx: int = 0
    opponent_idx: int = 0

    def to_dict(self) -> dict:
        """Serialize this battle state to a plain dict."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "BattleState":
        """Build a battle state from a dict."""
        return cls(**data)


def display_name(pokemon: "PokemonBattleData") -> str:
    """Return the Pokémon's nickname if set, otherwise its species name."""
    nickname = (pokemon.nickname or "").strip()
    return nickname if nickname else pokemon.name


def title_name(pokemon: "PokemonBattleData") -> str:
    """Return the display name formatted for user-facing headings."""
    return display_name(pokemon).replace("-", " ").title()


def reset_for_battle(pokemon: "PokemonBattleData") -> "PokemonBattleData":
    """Return a deep copy of ``pokemon`` cleared of any in-battle mutation.

    The configured build (species, nickname, stats, ability, moves) is kept,
    but per-battle state — PP, status, volatile statuses, stat stages, charge
    and combo progress, and any held/consumed item — is restored to a fresh
    start so the same build can be used for a new battle.
    """
    from copy import deepcopy

    fresh = deepcopy(pokemon)
    # If the Pokémon ended the previous battle still transformed (never switched
    # out to trigger `_restore_transform`), its copied species data — moves,
    # types, ability, stats, base stats and weight — must be reverted to the
    # pre-Transform originals before the snapshot is discarded. Without this, a
    # Ditto that transformed (or Imposter auto-transformed) and then ended the
    # battle would permanently keep the target's moveset and lose "transform".
    # Stat stages are NOT restored here: they are reset to zero below, matching
    # the normal new-battle rule that transient boosts never carry over.
    snapshot = fresh.transform_snapshot
    if snapshot is not None:
        fresh.moves = deepcopy(snapshot.moves)
        fresh.types = list(snapshot.types)
        fresh.ability = snapshot.ability
        fresh.stats = deepcopy(snapshot.stats)
        fresh.base_stats = deepcopy(snapshot.base_stats)
        fresh.weight = snapshot.weight
    fresh.status = None
    fresh.current_hp = fresh.max_hp
    fresh.volatile_statuses = {}
    fresh.stat_stages = {key: 0 for key in fresh.stat_stages}
    for move in fresh.moves:
        move.current_pp = move.pp
    fresh.stockpile_count = 0
    fresh.stockpile_stat_boosts = {}
    fresh.bide_turns = 0
    fresh.bide_damage = 0
    fresh.last_damage_taken = 0
    fresh.last_damage_class = None
    fresh.charging_move = None
    fresh.charged = False
    fresh.charged_turns = 0
    fresh.consecutive_move = None
    fresh.consecutive_move_count = 0
    fresh.held_item = None
    fresh.consumed_item = None
    fresh.last_used_move = None
    fresh.last_move_received_type = None
    fresh.selected_move = None
    fresh.substitute_hp = 0
    fresh.disabled_moves = {}
    fresh.encored_move = None
    fresh.encore_turns = 0
    fresh.original_ability = None
    fresh.turns_active = 0
    fresh.acted_this_turn = False
    fresh.last_move_failed = False
    fresh.stat_lowered_this_turn = False
    fresh.battle_effects = {}
    fresh.side_conditions = {}
    fresh.transformed_into = None
    fresh.transform_snapshot = None
    fresh.reserves = []
    return fresh
