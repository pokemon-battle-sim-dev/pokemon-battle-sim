"""Account HTTP routes: auth (register/login) plus authenticated profile CRUD.

Accounts persist in SQLite (``src.server.account_db``) so they survive a backend
restart and sync across devices. Auth issues short-lived HS256 JWTs
(``src.server.auth``); clients send them as ``Authorization: Bearer <token>``.
Every mutation returns the full public profile (camelCase) so the frontend can
replace its local state in one round-trip.

Expected business failures raise ``AccountError`` and are mapped to a typed HTTP
``{"detail": {"code", "message"}}`` envelope by the handler registered in
``src.server.app`` — the routes themselves stay thin.

"""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header, HTTPException

from src.server import account_db
from src.server.auth import create_token, decode_token
from src.server.schemas import (
    AuthResponse,
    LoginRequest,
    ProfilePatchRequest,
    RecordBattleRequest,
    RegisterRequest,
    SavePokemonRequest,
    SaveTeamRequest,
    TeamPatchRequest,
)

router = APIRouter()


def _http_error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


def get_current_user(authorization: Optional[str] = Header(default=None)) -> str:
    """Resolve the authenticated user id from a ``Bearer`` token (401 if absent/invalid)."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _http_error(401, "AUTH_REQUIRED", "Authentication required.")
    token = authorization[7:].strip()
    user_id = decode_token(token)
    if user_id is None or not account_db.user_exists(user_id):
        raise _http_error(401, "INVALID_TOKEN", "Invalid or expired token.")
    return user_id


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
@router.post("/auth/register", response_model=AuthResponse, tags=["account"], status_code=201)
def register(body: RegisterRequest) -> Dict[str, Any]:
    user_id = account_db.register(body.username, body.password, body.displayName)
    return {"token": create_token(user_id), "profile": account_db.get_profile(user_id)}


@router.post("/auth/login", response_model=AuthResponse, tags=["account"])
def login(body: LoginRequest) -> Dict[str, Any]:
    user_id = account_db.authenticate(body.username, body.password)
    return {"token": create_token(user_id), "profile": account_db.get_profile(user_id)}


# ---------------------------------------------------------------------------
# Profile
# ---------------------------------------------------------------------------
@router.get("/account", tags=["account"])
def get_account(user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.get_profile(user_id)


@router.patch("/account", tags=["account"])
def patch_account(
    body: ProfilePatchRequest, user_id: str = Depends(get_current_user)
) -> Dict[str, Any]:
    return account_db.update_profile(user_id, body.model_dump(exclude_none=True))


# ---------------------------------------------------------------------------
# Saved Pokémon
# ---------------------------------------------------------------------------
@router.post("/account/pokemon", tags=["account"], status_code=201)
def save_pokemon(
    body: SavePokemonRequest, user_id: str = Depends(get_current_user)
) -> Dict[str, Any]:
    return account_db.add_pokemon(user_id, body.label or "", body.pokemon, body.side)


@router.delete("/account/pokemon/{pokemon_id}", tags=["account"])
def delete_pokemon(pokemon_id: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.delete_pokemon(user_id, pokemon_id)


# ---------------------------------------------------------------------------
# Saved teams
# ---------------------------------------------------------------------------
@router.post("/account/teams", tags=["account"], status_code=201)
def save_team(body: SaveTeamRequest, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    entries = body.model_dump(exclude_none=True).get("entries", [])
    return account_db.add_team(user_id, body.name, entries, body.side)


@router.patch("/account/teams/{team_id}", tags=["account"])
def patch_team(
    team_id: str, body: TeamPatchRequest, user_id: str = Depends(get_current_user)
) -> Dict[str, Any]:
    return account_db.update_team(user_id, team_id, body.model_dump(exclude_none=True))


@router.post("/account/teams/{team_id}/duplicate", tags=["account"], status_code=201)
def duplicate_team(team_id: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.duplicate_team(user_id, team_id)


@router.delete("/account/teams/{team_id}", tags=["account"])
def delete_team(team_id: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.delete_team(user_id, team_id)


# ---------------------------------------------------------------------------
# Battle history
# ---------------------------------------------------------------------------
@router.post("/account/battles", tags=["account"], status_code=201)
def record_battle(
    body: RecordBattleRequest, user_id: str = Depends(get_current_user)
) -> Dict[str, Any]:
    return account_db.add_battle(user_id, body.model_dump(exclude_none=True))


@router.delete("/account/battles/{battle_id}", tags=["account"])
def delete_battle(battle_id: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.delete_battle(user_id, battle_id)
