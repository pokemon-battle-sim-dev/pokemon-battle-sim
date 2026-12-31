"""PvP invite-code lobby routes.

Phase 1 matchmaking is deliberately minimal: an authenticated host creates a
lobby with a short unguessable code and shares it out-of-band; a second
authenticated user joins with that code and their team. Joining atomically
creates a two-human ``mode="pvp"`` battle session (host = canonical ``player``
seat, guest = ``opponent`` seat) and binds the lobby to the new ``battle_id``.
The lobby stays readable afterwards via ``GET /pvp/lobbies/{code}`` for both
participants (poll it for ``status == "active"`` and ``battle_id``).

Errors use the same ``{"detail": {"code", "message"}}`` envelope as the battle
routes. Lobby rows live in ``src.server.pvp_db`` so a waiting lobby survives a
restart; the battle itself is persisted by ``BattleSessionManager``.
"""

from __future__ import annotations

import secrets
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request

from src.models import PokemonBattleData
from src.server import pvp_db
from src.server.routes.accounts import _guard, get_current_user
from src.server.schemas import (
    CreateLobbyRequest,
    JoinLobbyRequest,
    LobbyResponse,
    PvpForfeitResponse,
)
from src.server.session_manager import BattleSessionManager

router = APIRouter()

# Unambiguous uppercase alphabet (no 0/O, 1/I/L): 32 ** 6 ≈ 1.07e9 codes.
_INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_INVITE_CODE_LENGTH = 6
_MAX_TEAM_SIZE = 6
_CODE_ATTEMPTS = 10


def get_manager(request: Request) -> BattleSessionManager:
    """Resolve the app's ``BattleSessionManager`` (same instance as battles)."""
    return request.app.state.manager


def _http_error(status_code: int, code: str, message: str) -> HTTPException:
    """Build an ``HTTPException`` with the uniform error envelope."""
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


def _normalize_code(code: str) -> str:
    return code.strip().upper()


def _generate_code() -> str:
    return "".join(secrets.choice(_INVITE_ALPHABET) for _ in range(_INVITE_CODE_LENGTH))


def _validate_team(entries: List[Any]) -> List[Dict[str, Any]]:
    """Validate team entries/log and return the JSON-safe stored form."""
    if not entries or len(entries) > _MAX_TEAM_SIZE:
        raise _http_error(
            422, "INVALID_TEAM", f"A team must have between 1 and {_MAX_TEAM_SIZE} Pokémon."
        )
    stored: List[Dict[str, Any]] = []
    for entry in entries:
        try:
            PokemonBattleData.from_dict(entry.pokemon)
        except Exception:
            raise _http_error(422, "INVALID_TEAM", "One or more team entries contain invalid Pokémon data.")
        stored.append({"id": entry.id, "pokemon": entry.pokemon})
    return stored


def _stored_team_to_battle_team(stored: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Convert the JSON stored team form to the manager's battle-team form."""
    try:
        return [
            {"id": entry.get("id"), "pokemon": PokemonBattleData.from_dict(entry["pokemon"])}
            for entry in stored
        ]
    except Exception:
        raise _http_error(422, "INVALID_TEAM", "One or more team entries contain invalid Pokémon data.")


def _lobby_response(lobby: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if lobby is None:  # pragma: no cover - callers re-read a row they just wrote
        raise _http_error(404, "LOBBY_NOT_FOUND", "Lobby not found.")
    return {
        "code": lobby["code"],
        "status": lobby["status"],
        "host_user_id": lobby["host_user_id"],
        "guest_user_id": lobby["guest_user_id"],
        "battle_id": lobby["battle_id"],
        "created_at": lobby["created_at"],
    }


@router.post(
    "/pvp/lobbies",
    response_model=LobbyResponse,
    status_code=201,
    tags=["pvp"],
    summary="Create a PvP lobby",
    description="Create an invite-code lobby with your team as the host (player seat).",
)
def create_lobby(
    body: CreateLobbyRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    """Create a waiting lobby owned by the authenticated host."""
    _guard(request).check_pvp_rate(user_id)
    stored_team = _validate_team(body.team)
    now = int(time.time())
    for _ in range(_CODE_ATTEMPTS):
        code = _generate_code()
        if pvp_db.create_lobby(code, user_id, stored_team, created_at=now):
            return _lobby_response(pvp_db.get_lobby(code))
    raise _http_error(503, "INVITE_CODE_UNAVAILABLE", "Could not allocate an invite code; try again.")


@router.get(
    "/pvp/lobbies/{code}",
    response_model=LobbyResponse,
    tags=["pvp"],
    summary="Get a PvP lobby",
    description="Participants poll the lobby; status becomes 'active' with a battle_id once joined.",
)
def get_lobby(code: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    """Return lobby state to its host or (after joining) its guest."""
    lobby = pvp_db.get_lobby(_normalize_code(code))
    if lobby is None:
        raise _http_error(404, "LOBBY_NOT_FOUND", "Lobby not found.")
    if user_id not in (lobby["host_user_id"], lobby["guest_user_id"]):
        raise _http_error(403, "NOT_A_PARTICIPANT", "You are not a participant in this lobby.")
    return _lobby_response(lobby)


@router.post(
    "/pvp/lobbies/{code}/join",
    response_model=LobbyResponse,
    tags=["pvp"],
    summary="Join a PvP lobby",
    description="Join as the guest (opponent seat). Creates the PvP battle and returns its battle_id.",
)
async def join_lobby(
    code: str,
    body: JoinLobbyRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
    manager: BattleSessionManager = Depends(get_manager),
) -> Dict[str, Any]:
    """Atomically claim a waiting lobby and create the two-human battle."""
    _guard(request).check_pvp_rate(user_id)
    normalized = _normalize_code(code)
    lobby = pvp_db.get_lobby(normalized)
    if lobby is None:
        raise _http_error(404, "LOBBY_NOT_FOUND", "Lobby not found.")
    if lobby["status"] != "waiting" or lobby["guest_user_id"] is not None:
        raise _http_error(409, "LOBBY_FULL", "This lobby has already been joined.")
    if lobby["host_user_id"] == user_id:
        raise _http_error(409, "LOBBY_OWN_INVITE", "You cannot join your own lobby.")

    stored_guest_team = _validate_team(body.team)
    host_team = _stored_team_to_battle_team(lobby["host_team"])
    guest_team = _stored_team_to_battle_team(stored_guest_team)
    try:
        battle_id = manager.create_session(
            host_team,
            guest_team,
            mode="pvp",
            participants={"player": lobby["host_user_id"], "opponent": user_id},
        )
    except ValueError as exc:
        raise _http_error(422, "INVALID_TEAM", str(exc))

    if not pvp_db.claim_lobby(
        normalized, user_id, stored_guest_team, battle_id, updated_at=int(time.time())
    ):
        # Another join won the race; discard the battle we just created.
        try:
            await manager.delete_session(battle_id)
        except Exception:  # pragma: no cover - best-effort cleanup
            pass
        fresh = pvp_db.get_lobby(normalized)
        if fresh is None:
            raise _http_error(404, "LOBBY_NOT_FOUND", "Lobby not found.")
        raise _http_error(409, "LOBBY_FULL", "This lobby has already been joined.")
    return _lobby_response(pvp_db.get_lobby(normalized))


@router.post(
    "/pvp/battles/{battle_id}/forfeit",
    response_model=PvpForfeitResponse,
    tags=["pvp"],
    summary="Forfeit a PvP battle",
    description=(
        "Concede an in-progress PvP battle. Only a participant may forfeit; the "
        "other seat is declared the winner and polling clients observe FINISHED."
    ),
)
async def forfeit_battle(
    battle_id: str,
    user_id: str = Depends(get_current_user),
    manager: BattleSessionManager = Depends(get_manager),
) -> Dict[str, Any]:
    """Mark a PvP battle finished with the opponent as winner."""
    participants = manager.get_participants(battle_id)
    if participants is None:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    seat = manager.seat_for_user(battle_id, user_id)
    if seat is None:
        raise _http_error(403, "NOT_A_PARTICIPANT", "You are not a participant in this battle.")

    try:
        lock = manager.get_lock(battle_id)
    except KeyError:
        raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
    async with lock:
        try:
            session = manager.get_session(battle_id)
        except KeyError:
            raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
        try:
            result = session.forfeit_pvp(seat)
        except ValueError as exc:
            message = str(exc)
            if message == "battle is already finished":
                raise _http_error(409, "BATTLE_FINISHED", "This battle has already finished.")
            if message == "battle is not a pvp battle":
                raise _http_error(404, "BATTLE_NOT_FOUND", "Battle not found.")
            raise _http_error(409, "INVALID_STATE", message)
        manager.save_session(battle_id)

    return {
        "battle_id": battle_id,
        "status": "finished",
        "winner": result.winner,
        "forfeited_by": seat,
    }
