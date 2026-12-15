"""Pydantic request/response models for the Battle HTTP API.

DTOs are transport/display shapes only — never a second source of battle truth.
HP, PP, winner and turn counts always come from ``BattleSession``; these models
merely describe how that state is serialized over HTTP.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel


# ---------------------------------------------------------------------------
# Requests
# ---------------------------------------------------------------------------
class TeamEntry(BaseModel):
    """One team slot: a stable id plus the Pokémon's serialized battle data.

    ``pokemon`` is the same JSON-serializable dict shape that
    ``PokemonBattleData.to_dict()`` produces (and ``from_dict`` consumes), so the
    existing model is reused unchanged rather than re-designed.
    """

    id: Optional[str] = None
    pokemon: Dict[str, Any]


class CreateBattleRequest(BaseModel):
    player_team: List[TeamEntry]
    opponent_team: List[TeamEntry]
    mode: str = "normal"
    lang: Optional[str] = "en"


class MoveRequest(BaseModel):
    move_index: int


class SwitchRequest(BaseModel):
    target_index: int


class ModeUpdateRequest(BaseModel):
    mode: str


# ---------------------------------------------------------------------------
# Responses
# ---------------------------------------------------------------------------
class HealthResponse(BaseModel):
    status: str


class CreateBattleResponse(BaseModel):
    battle_id: str
    status: str


class MoveInfo(BaseModel):
    name: str
    current_pp: int
    pp: int
    move_type: str
    power: int
    accuracy: int
    damage_class: str
    effect_chance: Optional[int] = None
    effect_entries: List[str] = []
    priority: int = 0
    ailment: Optional[str] = None
    ailment_chance: Optional[int] = None
    stat_changes: Dict[str, int] = {}


class TeamMemberInfo(BaseModel):
    id: Optional[str] = None
    name: str
    # ``species`` is the transform-aware sprite key (Ditto -> copied species)
    # while ``name`` keeps the original identity; ``transformed_into`` records
    # the copied species name (None when not transformed). Without these, the
    # response model silently drops them and the frontend can only fall back to
    # ``name``, so a transformed Ditto would render (and then revert to) Ditto.
    species: Optional[str] = None
    transformed_into: Optional[str] = None
    level: int
    ability: str
    current_hp: int
    max_hp: int
    fainted: bool
    status: Optional[str] = None
    types: List[str]
    stat_stages: Dict[str, int]
    substitute_hp: int
    volatile_statuses: Dict[str, int] = {}
    moves: List[MoveInfo]


class BattleStateResponse(BaseModel):
    battle_id: str
    status: str
    mode: str
    turn_count: int
    winner: Optional[str] = None
    player_idx: int
    opponent_idx: int
    needs_switch: bool
    available_actions: Dict[str, bool]
    environment: Dict[str, Any] = {}
    player_team: List[TeamMemberInfo]
    opponent_team: List[TeamMemberInfo]
    player_active: TeamMemberInfo
    opponent_active: TeamMemberInfo


class BattleEventResponse(BaseModel):
    type: str
    actor: Optional[str] = None
    target: Optional[str] = None
    move: Optional[str] = None
    amount: Optional[int] = None
    stat: Optional[str] = None
    delta: Optional[int] = None
    status: Optional[str] = None
    text: str = ""
    hp_player: Optional[int] = None
    hp_opponent: Optional[int] = None
    max_hp_player: Optional[int] = None
    max_hp_opponent: Optional[int] = None
    name_player: Optional[str] = None
    name_opponent: Optional[str] = None
    species_player: Optional[str] = None
    species_opponent: Optional[str] = None
    stat_player: Optional[Dict[str, int]] = None
    stat_opponent: Optional[Dict[str, int]] = None
    status_player: Optional[str] = None
    status_opponent: Optional[str] = None
    volatile_status_player: Optional[Dict[str, int]] = None
    volatile_status_opponent: Optional[Dict[str, int]] = None
    substitute_hp_player: Optional[int] = None
    substitute_hp_opponent: Optional[int] = None
    sequence: int = 0
    turn: int = 0


class BattleEventsResponse(BaseModel):
    events: List[BattleEventResponse]
    latest_sequence: int


class TurnActionResponse(BaseModel):
    turn: int
    logs: List[str]
    events: List[BattleEventResponse]
    winner: Optional[str] = None
    needs_switch: bool
    status: str


class BattleResultResponse(BaseModel):
    battle_id: str
    status: str
    finished: bool
    winner: Optional[str] = None
    turn_count: Optional[int] = None
    player_alive: Optional[int] = None
    opponent_alive: Optional[int] = None


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    detail: ErrorDetail
