"""Pydantic request/response models for the Battle HTTP API.

DTOs are transport/display shapes only — never a second source of battle truth.
HP, PP, winner and turn counts always come from ``BattleSession``; these models
merely describe how that state is serialized over HTTP.

"""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field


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
    mode: Literal["fast", "normal"] = "normal"
    lang: Optional[str] = "en"


class MoveRequest(BaseModel):
    move_index: int


class SwitchRequest(BaseModel):
    target_index: int


class ModeUpdateRequest(BaseModel):
    mode: Literal["fast", "normal"]


# ---------------------------------------------------------------------------
# Responses
# ---------------------------------------------------------------------------
class DatabaseHealth(BaseModel):
    """Result of the SQLite ping performed by ``GET /health``."""

    status: Literal["ok", "error"] = Field(
        description='``"ok"`` when a ``SELECT 1`` against the accounts DB succeeded.'
    )
    latency_ms: Optional[float] = Field(
        default=None, description="Round-trip time of the ping in milliseconds (null on error)."
    )


class HealthResponse(BaseModel):
    """Deep health payload: liveness plus cheap runtime/dependency facts."""

    status: str = Field(
        description='``"ok"`` when every dependency is healthy, ``"degraded"`` when the SQLite ping fails.'
    )
    version: str = Field(description="API version reported by the FastAPI app.")
    uptime_seconds: float = Field(description="Seconds since the app instance was created.")
    request_count: int = Field(
        description="HTTP requests received since app start, including this health check."
    )
    database: DatabaseHealth = Field(
        description="SQLite (accounts DB) ping status and latency."
    )
    battle_sessions: int = Field(
        description="Number of in-memory battle sessions currently registered."
    )


class CreateBattleResponse(BaseModel):
    battle_id: str
    status: Literal["created", "waiting_for_action", "waiting_for_switch", "finished"]


class ModeUpdateResponse(BaseModel):
    battle_id: str = Field(description="The battle whose mode was updated.")
    mode: Literal["fast", "normal"] = Field(description="The new playback mode.")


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
    battle_id: str = Field(description="Unique battle identifier (UUID).")
    status: Literal["created", "waiting_for_action", "waiting_for_switch", "finished"] = Field(
        description="Session lifecycle state (mirrors SessionStatus)."
    )
    mode: Literal["fast", "normal"] = Field(description="Playback mode: fast skips visual pacing, normal replays events one at a time.")
    turn_count: int = Field(description="Current turn number (0 before the first action).")
    winner: Optional[Literal["player", "opponent", "draw"]] = Field(default=None, description="Winner, or null while the battle is in progress.")
    player_idx: int = Field(description="Index of the player's active Pokémon (0-based).")
    opponent_idx: int = Field(description="Index of the opponent's active Pokémon (0-based).")
    needs_switch: bool = Field(description="True when the player must choose a substitute (active fainted).")
    available_actions: Dict[str, bool] = Field(description="Which player actions are currently legal (move/switch/needs_switch/finished).")
    environment: Dict[str, Any] = Field(default={}, description="Shared battle environment (weather/terrain/field effects).")
    player_team: List[TeamMemberInfo]
    opponent_team: List[TeamMemberInfo]
    player_active: TeamMemberInfo
    opponent_active: TeamMemberInfo
    battle_type: Literal["ai", "pvp"] = Field(
        default="ai",
        description="'pvp' for two-human battles with seat ownership; 'ai' for legacy single-player battles.",
    )
    pending_sides: List[Literal["player", "opponent"]] = Field(
        default_factory=list,
        description="PvP seats whose action for this turn is already parked.",
    )
    owed_sides: List[Literal["player", "opponent"]] = Field(
        default_factory=list,
        description="PvP seats from which an action (move/switch or forced substitute) is still expected.",
    )


class CreateLobbyRequest(BaseModel):
    """Host's team when opening an invite-code lobby."""

    team: List[TeamEntry] = Field(min_length=1, max_length=6)


class JoinLobbyRequest(BaseModel):
    """Guest's team when joining an invite-code lobby."""

    team: List[TeamEntry] = Field(min_length=1, max_length=6)


class LobbyResponse(BaseModel):
    """Invite-code lobby state (teams are intentionally not echoed back)."""

    code: str
    status: Literal["waiting", "active"]
    host_user_id: str
    guest_user_id: Optional[str] = None
    battle_id: Optional[str] = None
    created_at: int


class PvpForfeitResponse(BaseModel):
    """Result of a PvP forfeit; ``winner`` is in canonical seat terms."""

    battle_id: str
    status: Literal["finished"]
    winner: Literal["player", "opponent"]
    forfeited_by: Literal["player", "opponent"]


class BattleEventResponse(BaseModel):
    type: str = Field(description="Event type (see BATTLE_EVENT_PROTOCOL.md).")
    actor: Optional[str] = Field(default=None, description="The acting/instigating side: 'player' | 'opponent' | null.")
    target: Optional[str] = Field(default=None, description="The affected side: 'player' | 'opponent' | null.")
    move: Optional[str] = Field(default=None, description="Move name, if the event is move-related.")
    amount: Optional[int] = Field(default=None, description="HP delta (positive = damage or heal magnitude).")
    stat: Optional[str] = Field(default=None, description="Stat key, for stat_change events.")
    delta: Optional[int] = Field(default=None, description="Stat-stage delta, for stat_change events.")
    status: Optional[str] = Field(default=None, description="Status condition, for status_apply events.")
    text: str = Field(default="", description="Human-readable line for the battle log.")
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
    sequence: int = Field(default=0, description="Global monotonic event sequence (battle-wide).")
    turn: int = Field(default=0, description="Turn number the event belongs to (0 = opening events).")


class BattleEventsResponse(BaseModel):
    events: List[BattleEventResponse]
    latest_sequence: int


class TurnActionResponse(BaseModel):
    turn: int = Field(description="Turn number after this action resolved.")
    logs: List[str] = Field(description="Human-readable battle log lines for this turn.")
    events: List[BattleEventResponse] = Field(description="Ordered events recorded during this turn.")
    winner: Optional[Literal["player", "opponent", "draw"]] = Field(default=None, description="Winner, or null if still in progress.")
    needs_switch: bool = Field(description="True when the player must choose a substitute next.")
    status: Literal["created", "waiting_for_action", "waiting_for_switch", "finished"] = Field(
        description="Session status after this action."
    )


class BattleResultResponse(BaseModel):
    battle_id: str
    status: Literal["created", "waiting_for_action", "waiting_for_switch", "finished"]
    finished: bool = Field(description="True when the battle has a winner/draw.")
    winner: Optional[Literal["player", "opponent", "draw"]] = Field(default=None, description="Winner, or null while in progress.")
    turn_count: Optional[int] = Field(default=None, description="Final turn count, or null while in progress.")
    player_alive: Optional[int] = Field(default=None, description="Number of player Pokémon with HP > 0.")
    opponent_alive: Optional[int] = Field(default=None, description="Number of opponent Pokémon with HP > 0.")


class ErrorDetail(BaseModel):
    code: str = Field(description="Stable machine-readable error code (e.g. BATTLE_NOT_FOUND).")
    message: str = Field(description="Human-readable error message.")


class ErrorResponse(BaseModel):
    detail: ErrorDetail


# ---------------------------------------------------------------------------
# Team-building / Pokédex responses
# ---------------------------------------------------------------------------
class CacheInitializeResponse(BaseModel):
    task_id: Optional[str] = Field(default=None, description="ID of the catalog build task (UUID).")
    status: Literal["NOT_STARTED", "INITIALIZING", "READY"] = Field(
        description="Catalog build status after this call."
    )


class CacheStatusResponse(BaseModel):
    status: Literal["NOT_STARTED", "INITIALIZING", "READY", "FAILED"] = Field(
        description="Catalog build status."
    )
    task_id: Optional[str] = Field(default=None, description="ID of the current/previous build task.")
    step: int = Field(default=0, description="Current build step (0-based index).")
    total_steps: int = Field(default=3, description="Total build steps.")
    progress: int = Field(default=0, description="Progress percentage (0-100).")
    message: str = Field(default="", description="Human-readable progress message.")
    completed: bool = Field(default=False, description="True when the catalog is ready.")
    error: Optional[str] = Field(default=None, description="Error message, if the build failed.")
    error_code: Optional[str] = Field(default=None, description="Stable error code, if failed.")


class RecommendedMoveResponse(BaseModel):
    name: str = Field(description="Move name.")
    reason: str = Field(description="Why this move was recommended.")


class RecommendResponse(BaseModel):
    style: str = Field(description="The requested build style.")
    moves: List[Dict[str, Any]] = Field(description="Recommended moves (extends MoveProfile with a reason).")
    ability: str = Field(description="Recommended ability.")


class StatsPreviewResponse(BaseModel):
    stats: Dict[str, int] = Field(description="Six in-battle stat values.")
    total: int = Field(description="Sum of the six stats.")
    max_hp: int = Field(description="HP stat value.")


# ---------------------------------------------------------------------------
# Accounts / auth
# ---------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    username: str
    password: str
    displayName: Optional[str] = None


class LoginRequest(BaseModel):
    username: str
    password: str


class AuthResponse(BaseModel):
    token: str = Field(description="Short-lived HS256 JWT for the authenticated session.")
    profile: Dict[str, Any] = Field(description="Full public account profile (camelCase).")


class ChangePasswordRequest(BaseModel):
    currentPassword: str
    newPassword: str


class DeleteAccountRequest(BaseModel):
    password: str


class LogoutAllResponse(BaseModel):
    revoked: bool = True


class DeleteAccountResponse(BaseModel):
    deleted: bool = True


class ProfilePatchRequest(BaseModel):
    displayName: Optional[str] = None
    bio: Optional[str] = None
    avatarSpecies: Optional[str] = None
    bannerColor: Optional[str] = None
    favoriteType: Optional[str] = None
    equippedTitle: Optional[str] = None
    preferredLanguage: Optional[Literal["en", "zh"]] = None


class SavePokemonRequest(BaseModel):
    label: Optional[str] = None
    side: str = "any"
    pokemon: Dict[str, Any]


class SaveTeamRequest(BaseModel):
    name: str
    side: str = "any"
    entries: List[TeamEntry] = []


class TeamPatchRequest(BaseModel):
    name: Optional[str] = None
    side: Optional[str] = None
    entries: Optional[List[TeamEntry]] = None


class RecordBattleRequest(BaseModel):
    endedAt: int = Field(ge=0)
    winner: Literal["player", "opponent", "draw"]
    turnCount: int = Field(ge=0, le=1000)
    mode: Literal["local", "online", "tower", "pvp"]
    category: Optional[Literal["local", "online", "tower", "pvp"]] = None
    aiDifficulty: Optional[str] = Field(default=None, max_length=32)
    playerTeamNames: List[str] = Field(default_factory=list, max_length=6)
    opponentTeamNames: List[str] = Field(default_factory=list, max_length=6)
    summarySnapshot: Optional[Dict[str, Any]] = None
