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

import time
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from src.server import account_db
from src.server.account_db import AccountError
from src.server.auth import create_token, decode_token_claims
from src.server.schemas import (
    AuthResponse,
    ChangePasswordRequest,
    DeleteAccountRequest,
    DeleteAccountResponse,
    LoginRequest,
    LogoutAllResponse,
    ProfilePatchRequest,
    RecordBattleRequest,
    RegisterRequest,
    SavePokemonRequest,
    SaveTeamRequest,
    TeamPatchRequest,
)
from src.server.security import SecurityGuard, extract_client_ip

router = APIRouter()
_FALLBACK_GUARD = SecurityGuard()


def _guard(request: Optional[Request]) -> SecurityGuard:
    if request is None:
        return _FALLBACK_GUARD
    guard = getattr(request.app.state, "security", None)
    return guard if guard is not None else _FALLBACK_GUARD


def _http_error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


def get_current_user(authorization: Optional[str] = Header(default=None)) -> str:
    """Resolve the authenticated user id from a ``Bearer`` token (401 if absent/invalid)."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _http_error(401, "AUTH_REQUIRED", "Authentication required.")
    token = authorization[7:].strip()
    claims = decode_token_claims(token)
    if claims is None:
        raise _http_error(401, "INVALID_TOKEN", "Invalid or expired token.")
    user_id, tv = claims
    active_tv = account_db.get_token_version(user_id)
    if active_tv is None or active_tv != tv:
        raise _http_error(401, "INVALID_TOKEN", "Invalid or expired token.")
    return user_id


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
@router.post("/auth/register", response_model=AuthResponse, tags=["account"], status_code=201)
def register(body: RegisterRequest, request: Request) -> Dict[str, Any]:
    _guard(request).check_register_rate(extract_client_ip(request))
    user_id = account_db.register(body.username, body.password, body.displayName)
    tv = account_db.get_token_version(user_id) or 1
    return {
        "token": create_token(user_id, token_version=tv),
        "profile": account_db.get_profile(user_id),
    }


@router.post("/auth/login", response_model=AuthResponse, tags=["account"])
def login(body: LoginRequest, request: Request) -> Dict[str, Any]:
    guard = _guard(request)
    ip = extract_client_ip(request)
    guard.check_login_allowed(ip, body.username)
    try:
        user_id, tv = account_db.authenticate_with_version(body.username, body.password)
    except AccountError:
        guard.record_login_failure(body.username)
        raise
    guard.clear_login_failures(body.username)
    return {
        "token": create_token(user_id, token_version=tv),
        "profile": account_db.get_profile(user_id),
    }


@router.post("/auth/change-password", response_model=AuthResponse, tags=["account"])
def change_password(
    body: ChangePasswordRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    _guard(request).check_mutation_rate(user_id)
    new_tv = account_db.change_password(user_id, body.currentPassword, body.newPassword)
    return {
        "token": create_token(user_id, token_version=new_tv),
        "profile": account_db.get_profile(user_id),
    }


@router.post("/auth/logout-all", response_model=LogoutAllResponse, tags=["account"])
def logout_all(
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, bool]:
    _guard(request).check_mutation_rate(user_id)
    account_db.bump_token_version(user_id)
    return {"revoked": True}


@router.delete("/account", response_model=DeleteAccountResponse, tags=["account"])
def delete_account(
    body: DeleteAccountRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, bool]:
    _guard(request).check_mutation_rate(user_id)
    account_db.delete_account(user_id, body.password)
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Profile
# ---------------------------------------------------------------------------
@router.get("/account", tags=["account"])
def get_account(user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.get_profile(user_id)


@router.patch("/account", tags=["account"])
def patch_account(
    body: ProfilePatchRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    _guard(request).check_account_write_rate(user_id)
    return account_db.update_profile(user_id, body.model_dump(exclude_none=True))


# ---------------------------------------------------------------------------
# Saved Pokémon
# ---------------------------------------------------------------------------
@router.post("/account/pokemon", tags=["account"], status_code=201)
def save_pokemon(
    body: SavePokemonRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    _guard(request).check_account_write_rate(user_id)
    return account_db.add_pokemon(user_id, body.label or "", body.pokemon, body.side)


@router.delete("/account/pokemon/{pokemon_id}", tags=["account"])
def delete_pokemon(pokemon_id: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.delete_pokemon(user_id, pokemon_id)


# ---------------------------------------------------------------------------
# Saved teams
# ---------------------------------------------------------------------------
@router.post("/account/teams", tags=["account"], status_code=201)
def save_team(
    body: SaveTeamRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    _guard(request).check_account_write_rate(user_id)
    entries = body.model_dump(exclude_none=True).get("entries", [])
    return account_db.add_team(user_id, body.name, entries, body.side)


@router.patch("/account/teams/{team_id}", tags=["account"])
def patch_team(
    team_id: str,
    body: TeamPatchRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    _guard(request).check_account_write_rate(user_id)
    return account_db.update_team(user_id, team_id, body.model_dump(exclude_none=True))


@router.post("/account/teams/{team_id}/duplicate", tags=["account"], status_code=201)
def duplicate_team(
    team_id: str,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    _guard(request).check_account_write_rate(user_id)
    return account_db.duplicate_team(user_id, team_id)


@router.delete("/account/teams/{team_id}", tags=["account"])
def delete_team(team_id: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.delete_team(user_id, team_id)


# ---------------------------------------------------------------------------
# Battle history
# ---------------------------------------------------------------------------
@router.post("/account/battles", tags=["account"], status_code=201)
def record_battle(
    body: RecordBattleRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    _guard(request).check_battle_record_rate(user_id, extract_client_ip(request))
    now_ms = int(time.time() * 1000)
    if body.endedAt > now_ms + 300_000:
        raise AccountError(
            "INVALID_BATTLE_RECORD",
            "Battle completion timestamp cannot be in the future.",
        )
    return account_db.add_battle(user_id, body.model_dump(exclude_none=True))


@router.delete("/account/battles/{battle_id}", tags=["account"])
def delete_battle(battle_id: str, user_id: str = Depends(get_current_user)) -> Dict[str, Any]:
    return account_db.delete_battle(user_id, battle_id)
