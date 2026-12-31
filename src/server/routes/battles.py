"""Battle HTTP routes.

Every state-mutating request acquires the battle's own ``asyncio.Lock`` (see
``BattleSessionManager``) so concurrent requests on one battle serialize, while
different battles stay parallel. Read endpoints acquire the same lock to return
a consistent snapshot.

Errors use a uniform JSON envelope ``{"detail": {"code", "message"}}``. Expected
business errors (``ValueError`` from ``BattleSession``) map to 400/409; unknown
battles map to 404; anything unexpected maps to a generic 500 and is logged.

"""

from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request

from src.models import PokemonBattleData
from src.server import dto
from src.server.schemas import (
    BattleEventsResponse,
    BattleResultResponse,
    BattleStateResponse,
    CreateBattleRequest,
    CreateBattleResponse,
    ModeUpdateRequest,
    ModeUpdateResponse,
    MoveRequest,
    SwitchRequest,
    TurnActionResponse,
)
from src.server.session_manager import BattleSessionManager, UnknownBattleError
from src.server.routes.accounts import _guard, get_current_user
from src.server.security import extract_client_ip

router = APIRouter()


# ---------------------------------------------------------------------------
# Dependencies / helpers
# ---------------------------------------------------------------------------
def get_manager(request: Request) -> BattleSessionManager:
    """FastAPI dependency resolving the app's ``BattleSessionManager``."""
    return request.app.state.manager


def _http_error(status_code: int, code: str, message: str) -> HTTPException:
    """Build an ``HTTPException`` with the uniform error envelope."""
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


def _map_value_error(exc: ValueError) -> HTTPException:
    """Translate a ``ValueError`` from ``BattleSession`` to a typed HTTP error."""
    msg = str(exc)
    if "already finished" in msg:
        return _http_error(409, "BATTLE_FINISHED", "The battle is already finished.")
    if "not been initialized" in msg:
        return _http_error(409, "INVALID_STATE", "The battle has not been initialized.")
    if "substitute must be chosen" in msg:
        return _http_error(409, "SWITCH_REQUIRED", "A substitute must be chosen before acting.")
    if "not awaiting an action" in msg:
        return _http_error(409, "NOT_YOUR_TURN", "It is not your turn to act.")
    if "has no PP left" in msg:
        return _http_error(400, "NO_PP", "The selected move has no PP left.")
    if "invalid move index" in msg or "unknown move" in msg or "invalid move specifier" in msg:
        return _http_error(400, "INVALID_MOVE", "The selected move is invalid.")
    if "invalid team index" in msg or "active Pokémon" in msg or "fainted" in msg:
        return _http_error(400, "INVALID_SWITCH", "The switch target is invalid.")
    if "unknown battle mode" in msg:
        return _http_error(422, "INVALID_MODE", "The battle mode is invalid.")
    return _http_error(409, "INVALID_STATE", msg)


def _reconstruct_team(entries) -> List[dict]:
    """Rebuild ``{"id", "pokemon": PokemonBattleData}`` from request entries."""
    return [
        {"id": entry.id, "pokemon": PokemonBattleData.from_dict(entry.pokemon)}
        for entry in entries
    ]


def _authorize_battle(
    manager: BattleSessionManager,
    battle_id: str,
    authorization: Optional[str],
) -> Optional[str]:
    """Authorize access to a battle and return the caller's PvP seat.

    Legacy AI battles are public and return ``None`` (no seat). PvP battles
    require a valid ``Authorization: Bearer <token>`` (401) that belongs to the
    host or guest (403 otherwise) and return ``"player"`` (host) or
    ``"opponent"`` (guest). Unknown battles raise 404.
    """
    participants = manager.get_participants(battle_id)  # triggers lazy restore
    if not manager.has_session(battle_id):
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    if participants is None:
        return None
    user_id = get_current_user(authorization)
    seat = manager.seat_for_user(battle_id, user_id)
    if seat is None:
        raise _http_error(403, "NOT_A_PARTICIPANT", "You are not a participant in this battle.")
    return seat


def _latest_sequence(session) -> int:
    """Return the highest event sequence currently assigned (``-1`` if none).

    ``session._event_sequence`` is the authoritative next-to-assign counter, so
    the last assigned sequence is ``_event_sequence - 1``. This reads the real
    cursor without re-generating any sequence in the API layer.
    """
    return session._event_sequence - 1


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@router.post(
    "/battles",
    response_model=CreateBattleResponse,
    status_code=201,
    tags=["battle"],
    summary="Create a battle",
    description="Create and initialize a battle, returning its id and status.",
)
async def create_battle(
    req: CreateBattleRequest,
    request: Request,
    manager: BattleSessionManager = Depends(get_manager),
):
    """Create and initialize a battle, returning its id and status."""
    _guard(request).check_battle_create_rate(extract_client_ip(request))
    player_team = _reconstruct_team(req.player_team)
    opponent_team = _reconstruct_team(req.opponent_team)
    try:
        battle_id = manager.create_session(
            player_team, opponent_team, mode=req.mode, lang=req.lang or "en"
        )
    except ValueError as exc:
        raise _map_value_error(exc)
    session = manager.get_session(battle_id)
    return {"battle_id": battle_id, "status": session.status.value}


@router.get(
    "/battles/{battle_id}",
    response_model=BattleStateResponse,
    tags=["battle"],
    summary="Get battle state",
    description="Return the full authoritative state DTO for a battle.",
)
async def get_battle_state(
    battle_id: str,
    manager: BattleSessionManager = Depends(get_manager),
    authorization: Optional[str] = Header(default=None),
):
    """Return the full state DTO for a battle."""
    seat = _authorize_battle(manager, battle_id, authorization)
    try:
        lock = manager.get_lock(battle_id)
    except UnknownBattleError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    async with lock:
        try:
            session = manager.get_session(battle_id)
        except UnknownBattleError:
            raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
        return dto.session_state_dict(battle_id, session, seat=seat)


@router.patch(
    "/battles/{battle_id}/mode",
    response_model=ModeUpdateResponse,
    tags=["battle"],
    summary="Update battle mode",
    description="Update a battle's playback mode (fast/normal). Fast skips visual pacing; normal replays events one at a time.",
)
async def update_battle_mode(
    battle_id: str,
    req: ModeUpdateRequest,
    manager: BattleSessionManager = Depends(get_manager),
    authorization: Optional[str] = Header(default=None),
):
    """Update a battle's playback mode (fast/normal)."""
    if req.mode not in ("fast", "normal"):
        raise _http_error(422, "INVALID_MODE", "The battle mode is invalid.")
    _authorize_battle(manager, battle_id, authorization)
    try:
        lock = manager.get_lock(battle_id)
    except UnknownBattleError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    async with lock:
        try:
            session = manager.get_session(battle_id)
        except UnknownBattleError:
            raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
        session.mode = req.mode
        manager.save_session(battle_id)
        return {"battle_id": battle_id, "mode": session.mode}


@router.post(
    "/battles/{battle_id}/moves",
    response_model=TurnActionResponse,
    tags=["battle"],
    summary="Submit a move",
    description="Resolve a turn where the player uses the move at `move_index`.",
)
async def submit_move(
    battle_id: str,
    req: MoveRequest,
    request: Request,
    manager: BattleSessionManager = Depends(get_manager),
    authorization: Optional[str] = Header(default=None),
):
    """Resolve a turn in which the player uses the given move."""
    _guard(request).check_battle_action_rate(extract_client_ip(request))
    seat = _authorize_battle(manager, battle_id, authorization)
    try:
        lock = manager.get_lock(battle_id)
    except UnknownBattleError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    async with lock:
        try:
            session = manager.get_session(battle_id)
        except UnknownBattleError:
            raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")

        if seat is None:
            # AI battle: API-level pre-validation (0-PP must never consume a turn).
            active = session.player_team[session.state.player_idx]["pokemon"]
            if not (0 <= req.move_index < len(active.moves)):
                raise _http_error(400, "INVALID_MOVE", "The selected move is invalid.")
            if active.moves[req.move_index].current_pp <= 0:
                raise _http_error(400, "NO_PP", "The selected move has no PP left.")

            actions = session.get_available_actions()
            if not actions["move"]:
                if actions["finished"]:
                    raise _http_error(409, "BATTLE_FINISHED", "The battle is already finished.")
                raise _http_error(409, "SWITCH_REQUIRED", "A substitute must be chosen before acting.")
            try:
                result = session.submit_move(req.move_index)
            except ValueError as exc:
                raise _map_value_error(exc)
        else:
            # PvP battle: BattleSession validates seat ownership, phase, index and PP.
            try:
                result = session.submit_pvp_move(seat, req.move_index)
            except ValueError as exc:
                raise _map_value_error(exc)
        manager.save_session(battle_id)
        return dto.turn_result_dict(result)


@router.post(
    "/battles/{battle_id}/switch",
    response_model=TurnActionResponse,
    tags=["battle"],
    summary="Submit a switch",
    description="Resolve a player switch to the team member at `target_index`.",
)
async def submit_switch(
    battle_id: str,
    req: SwitchRequest,
    request: Request,
    manager: BattleSessionManager = Depends(get_manager),
    authorization: Optional[str] = Header(default=None),
):
    """Resolve a player switch to the given team index."""
    _guard(request).check_battle_action_rate(extract_client_ip(request))
    seat = _authorize_battle(manager, battle_id, authorization)
    try:
        lock = manager.get_lock(battle_id)
    except UnknownBattleError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    async with lock:
        try:
            session = manager.get_session(battle_id)
        except UnknownBattleError:
            raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
        try:
            if seat is None:
                # Switch rules are decided by BattleSession (valid target, fainted,
                # WAITING_FOR_SWITCH, finished) — not re-implemented here.
                result = session.submit_switch(req.target_index)
            else:
                result = session.submit_pvp_switch(seat, req.target_index)
        except ValueError as exc:
            raise _map_value_error(exc)
        manager.save_session(battle_id)
        return dto.turn_result_dict(result)


@router.get(
    "/battles/{battle_id}/events",
    response_model=BattleEventsResponse,
    tags=["battle-events"],
    summary="Get battle events",
    description=(
        "Return the battle's ordered events. Pass `after_sequence` to fetch only "
        "events with a strictly greater sequence number (incremental polling)."
    ),
)
async def get_battle_events(
    battle_id: str,
    after_sequence: Optional[int] = Query(default=None, ge=0),
    manager: BattleSessionManager = Depends(get_manager),
    authorization: Optional[str] = Header(default=None),
):
    """Return the battle's events (optionally only newer ones)."""
    _authorize_battle(manager, battle_id, authorization)
    try:
        lock = manager.get_lock(battle_id)
    except UnknownBattleError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    async with lock:
        try:
            session = manager.get_session(battle_id)
        except UnknownBattleError:
            raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
        events = session.get_events(after_sequence=after_sequence)
        return {
            "events": [e.to_dict() for e in events],
            "latest_sequence": _latest_sequence(session),
        }


@router.get(
    "/battles/{battle_id}/result",
    response_model=BattleResultResponse,
    tags=["battle"],
    summary="Get battle result",
    description="Return the final result summary (winner, turn count, survivors) if finished.",
)
async def get_battle_result(
    battle_id: str,
    manager: BattleSessionManager = Depends(get_manager),
    authorization: Optional[str] = Header(default=None),
):
    """Return the final result summary if the battle finished."""
    _authorize_battle(manager, battle_id, authorization)
    try:
        lock = manager.get_lock(battle_id)
    except UnknownBattleError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    async with lock:
        try:
            session = manager.get_session(battle_id)
        except UnknownBattleError:
            raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
        result = session.get_result()
        return {
            "battle_id": battle_id,
            "status": session.status.value,
            "finished": result is not None,
            "winner": result["winner"] if result else None,
            "turn_count": result["turn_count"] if result else None,
            "player_alive": result["player_alive"] if result else None,
            "opponent_alive": result["opponent_alive"] if result else None,
        }


@router.delete(
    "/battles/{battle_id}",
    status_code=204,
    tags=["battle"],
    summary="Delete a battle",
    description="Delete a battle and its lock (204 on success).",
)
async def delete_battle(
    battle_id: str,
    manager: BattleSessionManager = Depends(get_manager),
    authorization: Optional[str] = Header(default=None),
):
    """Delete a battle and its lock (204 on success)."""
    _authorize_battle(manager, battle_id, authorization)
    try:
        await manager.delete_session(battle_id)
    except UnknownBattleError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    return None
