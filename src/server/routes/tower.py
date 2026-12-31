"""Battle Tower endpoints (server-authoritative, persistent, deterministic).

A tower run locks the player's team and a server-issued ``run_seed``.  Every
floor's opponent and AI battle are derived from ``run_seed + floor``.  The
client drives each floor through the ordinary ``/battles/{battle_id}`` routes
and only calls ``POST /tower/runs/{run_id}/next`` after the battle has finished;
this router re-reads the authoritative battle session winner, validates the
locked team and floor sequence, advances the run, and creates the next floor's
battle (or ends the run).

Error envelope matches the rest of the API:
``{"detail": {"code": "...", "message": "..."}}``.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import random
import threading
import time
import uuid
from typing import Any, Callable, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from src.models import PokemonBattleData
from src.server import account_db, tower_db
from src.server.routes.accounts import _guard, get_current_user
from src.server.routes.pokedex import _get_catalog
from src.server.schemas import TeamEntry
from src.server.session_manager import BattleSessionManager
from src.server.tower_db import TowerRunError
from src.server.tower_teams import (
    band_for_floor,
    build_tower_opponent_entries,
    floor_seed,
    max_floors,
    opponent_preview,
    reward_cp_for_floor,
    tower_config,
)

router = APIRouter()

_MAX_TEAM_SIZE = 6
_GENERATION_LOCK = threading.Lock()

# The subset of a team member that identifies the build.  Mutable battle state
# (current HP/PP, status, stat stages, consumed items, ...) is deliberately
# excluded: it changes while the battle is played and must not trip the lock.
_LOCKED_POKEMON_FIELDS = (
    "name",
    "level",
    "types",
    "ability",
    "stats",
    "max_hp",
    "nature",
    "base_stats",
    "weight",
    "held_item",
)
_LOCKED_MOVE_FIELDS = (
    "name",
    "power",
    "accuracy",
    "pp",
    "move_type",
    "damage_class",
    "effect_chance",
    "priority",
    "stat_changes",
)


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------
class TowerStartRequest(BaseModel):
    """Body for starting a tower run (1–6 team entries)."""

    team: List[TeamEntry] = Field(min_length=1, max_length=_MAX_TEAM_SIZE)


class TowerNextRequest(BaseModel):
    """Body for advancing after a floor battle has finished."""

    floorResult: Literal["won", "lost"]
    floor: Optional[int] = None


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _http_error(status_code: int, code: str, message: str) -> HTTPException:
    """Build an ``HTTPException`` with the uniform error envelope."""
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


def get_manager(request: Request) -> BattleSessionManager:
    """Resolve the app's ``BattleSessionManager`` (same instance as battles)."""
    return request.app.state.manager


def _public_run(run: Dict[str, Any]) -> Dict[str, Any]:
    """Expose a run using the snake_case tower API shape."""
    return {
        "run_id": run["runId"],
        "run_seed": run["runSeed"],
        "current_floor": int(run["currentFloor"]),
        "best_floor": int(run["bestFloor"]),
        "status": run["status"],
        "earned_cp": int(run["earnedCp"]),
        "started_at": int(run["startedAt"]),
        "updated_at": int(run["updatedAt"]),
    }


def _public_record(record: Dict[str, Any]) -> Dict[str, Any]:
    """Expose only the public record counters (camelCase per the API contract)."""
    return {
        "bestFloor": int(record["bestFloor"]),
        "totalWins": int(record["totalWins"]),
        "totalRuns": int(record["totalRuns"]),
        "totalCp": int(record["totalCp"]),
    }


def _validate_team(entries: List[Any]) -> List[Dict[str, Any]]:
    """Validate team entries and return their JSON-safe stored form."""
    if not entries or len(entries) > _MAX_TEAM_SIZE:
        raise _http_error(
            422,
            "INVALID_TEAM",
            f"A team must have between 1 and {_MAX_TEAM_SIZE} Pokémon.",
        )
    stored: List[Dict[str, Any]] = []
    for entry in entries:
        try:
            PokemonBattleData.from_dict(entry.pokemon)
        except Exception:
            raise _http_error(
                422,
                "INVALID_TEAM",
                "One or more team entries contain invalid Pokémon data.",
            )
        stored.append({"id": entry.id, "pokemon": entry.pokemon})
    return stored


def _stored_to_battle_team(stored: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Rebuild session-ready team entries (PokemonBattleData objects)."""
    try:
        return [
            {"id": entry.get("id"), "pokemon": PokemonBattleData.from_dict(entry["pokemon"])}
            for entry in stored
        ]
    except Exception:
        raise _http_error(
            422, "INVALID_TEAM", "One or more team entries contain invalid Pokémon data."
        )


def _pokemon_to_dict(pokemon: Any) -> Dict[str, Any]:
    if isinstance(pokemon, dict):
        return pokemon
    return pokemon.to_dict()


def _normalize_entries(entries: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Return JSON-safe ``{"id", "pokemon": dict}`` entries from a live session."""
    normalized: List[Dict[str, Any]] = []
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        normalized.append({
            "id": entry.get("id"),
            "pokemon": _pokemon_to_dict(entry.get("pokemon")),
        })
    return normalized


def _locked_pokemon_view(pokemon: Any) -> Dict[str, Any]:
    """Canonical build identity of one Pokémon, excluding mutable battle state."""
    data = _pokemon_to_dict(pokemon)
    view: Dict[str, Any] = {key: data.get(key) for key in _LOCKED_POKEMON_FIELDS}
    # Transform temporarily overwrites types/ability/stats/moves.  The engine
    # snapshots the original build; fingerprint that instead so a finished
    # battle that ended while transformed does not look like a team swap.
    snapshot = data.get("transform_snapshot")
    if isinstance(snapshot, dict):
        for key in ("types", "ability", "stats", "base_stats", "weight"):
            if key in snapshot:
                view[key] = snapshot[key]
    moves = snapshot.get("moves") if isinstance(snapshot, dict) and snapshot.get("moves") else data.get("moves")
    view["moves"] = [
        {key: move.get(key) for key in _LOCKED_MOVE_FIELDS}
        for move in (moves or [])
        if isinstance(move, dict)
    ]
    return view


def _team_fingerprint(entries: List[Dict[str, Any]]) -> str:
    """Stable SHA-256 fingerprint of a team's locked build identity."""
    canonical = []
    for entry in entries:
        pokemon = entry.get("pokemon", entry)
        canonical.append({
            "id": entry.get("id") if isinstance(entry, dict) else None,
            "pokemon": _locked_pokemon_view(pokemon),
        })
    payload = json.dumps(canonical, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _battle_id_for(run_id: str, floor: int) -> str:
    """Deterministic battle id so a restarted manager can regenerate a floor."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"pbs-tower-v1|{run_id}|floor:{floor}"))


def _ensure_floor_battle(
    request: Request,
    run: Dict[str, Any],
    *,
    catalog: Optional[Dict[str, Any]] = None,
) -> tuple[str, List[Dict[str, Any]]]:
    """Return ``(battle_id, opponent_entries)`` for the run's current floor.

    If the battle is already registered in the manager (normal in-progress
    play), it is reused untouched.  After a manager swap/restart the battle is
    rebuilt deterministically from the run seed and the locked team snapshot.
    """
    floor = int(run["currentFloor"])
    battle_id = _battle_id_for(run["runId"], floor)
    manager: BattleSessionManager = request.app.state.manager
    try:
        if manager.has_session(battle_id):
            session = manager.get_session(battle_id)
            opponent_team = _normalize_entries(getattr(session, "opponent_team", []) or [])
            return battle_id, opponent_team
    except Exception:
        # A missing/unhydratable in-memory session is regenerated below.
        pass

    if catalog is None:
        catalog = _get_catalog(request.app)
    band = band_for_floor(floor)
    try:
        opponent_entries = build_tower_opponent_entries(catalog, run["runSeed"], floor)
    except ValueError as exc:
        raise _http_error(
            503,
            "TOWER_ROSTER_UNAVAILABLE",
            f"Could not generate the floor {floor} opponent: {exc}",
        )
    player_team = _stored_to_battle_team(run["team"])
    opponent_team = _stored_to_battle_team(opponent_entries)
    seed = floor_seed(run["runSeed"], floor)
    with _GENERATION_LOCK:
        try:
            exists = manager.has_session(battle_id)
        except Exception:
            exists = False
        if exists:
            session = manager.get_session(battle_id)
            opponent_team = _normalize_entries(getattr(session, "opponent_team", []) or [])
            return battle_id, opponent_team
        session = manager.factory.create(
            player_team,
            opponent_team,
            mode="normal",
            rng=random.Random(seed),
            lang="en",
        )
        # AI difficulty is read from the session at turn resolution time.
        session.ai_difficulty = band.ai_level
        manager._sessions[battle_id] = session
        manager._locks[battle_id] = asyncio.Lock()
    return battle_id, opponent_entries


def _get_owned_run(request: Request, run_id: str, user_id: str) -> Dict[str, Any]:
    """Fetch a run and enforce ownership (foreign runs behave like missing ones)."""
    run = tower_db.get_run(run_id)
    if run is None or run.get("userId") != user_id:
        raise _http_error(404, "RUN_NOT_FOUND", "Tower run not found.")
    return run


def _map_run_error(exc: TowerRunError) -> HTTPException:
    status_by_code = {
        "RUN_NOT_FOUND": 404,
        "RUN_NOT_ACTIVE": 409,
        "INVALID_FLOOR": 409,
    }
    return _http_error(status_by_code.get(exc.code, 409), exc.code, exc.message)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.get(
    "/tower/config",
    tags=["tower"],
    summary="Get Battle Tower configuration",
    description="Static ladder tuning: floors, bands, AI levels, IV ranges and CP reward.",
)
async def get_tower_config() -> Dict[str, Any]:
    """Return the public tower configuration (no authentication required)."""
    return tower_config()


@router.post(
    "/tower/runs",
    tags=["tower"],
    summary="Start a Battle Tower run",
    description="Lock the supplied team, issue a server seed and create the floor-1 battle.",
)
async def start_tower_run(
    req: TowerStartRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    """Create a new tower run at floor 1 and register its first AI battle."""
    _guard(request).check_tower_start_rate(user_id)
    team = _validate_team(req.team)
    catalog = _get_catalog(request.app)
    run_seed = random.SystemRandom().getrandbits(128).to_bytes(16, "big").hex()
    run = tower_db.start_run(user_id, team, run_seed)
    try:
        battle_id, opponent_entries = _ensure_floor_battle(request, run, catalog=catalog)
    except HTTPException:
        # The run must not stay active without a playable floor-1 battle.
        try:
            tower_db.retire_run(run["runId"], now=int(time.time() * 1000))
        except Exception:
            pass
        raise
    return {
        "run": _public_run(run),
        "battle_id": battle_id,
        "floor": int(run["currentFloor"]),
        "opponent_preview": opponent_preview(opponent_entries),
    }


@router.get(
    "/tower/runs/active",
    tags=["tower"],
    summary="Get the active Battle Tower run",
    description="Return the user's active run and its current-floor battle, or {active:false}.",
)
async def get_active_tower_run(
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    """Resume the active run, regenerating its battle session if needed."""
    run = tower_db.get_active_run(user_id)
    if run is None:
        return {"active": False}
    # The catalog is resolved lazily inside ``_ensure_floor_battle`` only when
    # the live session has to be regenerated; resuming an in-memory battle
    # must keep working even if the Pokédex cache is temporarily unavailable.
    battle_id, opponent_entries = _ensure_floor_battle(request, run)
    return {
        "active": True,
        "run": _public_run(run),
        "battle_id": battle_id,
        "floor": int(run["currentFloor"]),
        "opponent_preview": opponent_preview(opponent_entries),
    }


@router.post(
    "/tower/runs/{run_id}/next",
    tags=["tower"],
    summary="Advance after a finished floor battle",
    description=(
        "Validate the current floor battle against its authoritative winner, "
        "apply the result, and either create the next floor battle or finish the run."
    ),
)
async def advance_tower_run(
    run_id: str,
    req: TowerNextRequest,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    """Apply the finished floor's authoritative result and advance/end the run."""
    _guard(request).check_tower_rate(user_id)
    run = _get_owned_run(request, run_id, user_id)
    if run["status"] != "active":
        raise _http_error(409, "RUN_NOT_ACTIVE", "This tower run is no longer active.")
    floor = int(run["currentFloor"])
    if req.floor is not None and req.floor != floor:
        raise _http_error(
            409, "INVALID_FLOOR", f"Expected floor {floor}, got floor {req.floor}."
        )

    battle_id, _ = _ensure_floor_battle(request, run)
    manager: BattleSessionManager = request.app.state.manager
    try:
        session = manager.get_session(battle_id)
    except Exception:
        raise _http_error(409, "RESULT_MISMATCH", "The floor battle could not be found.")
    result = session.get_result()
    if not result or not result.get("winner"):
        raise _http_error(
            409, "RESULT_MISMATCH", "The floor battle has not finished yet."
        )
    winner = result.get("winner")
    if winner == "draw" or winner not in ("player", "opponent"):
        raise _http_error(
            409, "RESULT_MISMATCH", "The floor battle ended without a winner."
        )
    claimed_won = req.floorResult == "won"
    if (winner == "player") != claimed_won:
        raise _http_error(
            409,
            "RESULT_MISMATCH",
            "The reported floor result does not match the battle result.",
        )

    # Team lock: compare the battle's player roster with the run snapshot.
    live_team = session.get_state().get("player_team", []) or []
    if _team_fingerprint(live_team) != _team_fingerprint(run["team"]):
        raise _http_error(
            409,
            "TEAM_LOCK_VIOLATION",
            "The team used in the battle does not match the locked run team.",
        )

    won = winner == "player"
    is_top_floor = floor >= max_floors()
    finished = (not won) or is_top_floor
    # ``reward_cp`` is the band-scaled per-floor reward.  Band first-clear,
    # first champion and repeat-clear bonuses are applied atomically with the
    # run/record update and returned as additive fields below.
    reward_cp = reward_cp_for_floor(floor) if won else 0
    now_ms = int(time.time() * 1000)
    try:
        updated, reward_info = tower_db.advance_run_with_rewards(
            run_id,
            floor,
            won,
            reward_cp,
            finished=finished,
            now=now_ms,
        )
    except TowerRunError as exc:
        raise _map_run_error(exc)

    if won:
        # Append the authoritative floor win to the account's battle history.
        player_names = [
            (entry.get("pokemon", {}) or {}).get("name", "")
            for entry in run["team"]
        ]
        opponent_names = [
            _pokemon_to_dict(entry.get("pokemon")).get("name", "")
            for entry in (session.get_state().get("opponent_team") or [])
            if isinstance(entry, dict)
        ]
        try:
            account_db.add_battle(
                user_id,
                {
                    "endedAt": now_ms,
                    "winner": "player",
                    "turnCount": int(result.get("turn_count", 0) or 0),
                    "mode": "tower",
                    "aiDifficulty": band_for_floor(floor).ai_level,
                    "playerTeamNames": player_names,
                    "opponentTeamNames": opponent_names,
                    "summarySnapshot": None,
                },
            )
        except Exception:
            # The tower result is already committed; history is best-effort.
            pass

    next_info: Optional[Dict[str, Any]] = None
    if not finished:
        try:
            next_battle_id, _ = _ensure_floor_battle(request, updated)
        except HTTPException:
            # Leave the advanced run active; a later `/active` call can retry
            # deterministic generation.  Report no next battle minted yet.
            next_battle_id = None
        if next_battle_id is not None:
            next_info = {"battle_id": next_battle_id, "floor": int(updated["currentFloor"])}

    return {
        "run": _public_run(updated),
        "finished": finished,
        "rewardCp": reward_cp,
        "bonusCp": reward_info["bonusCp"],
        "totalRewardCp": reward_info["totalRewardCp"],
        "milestonesUnlocked": reward_info["milestonesUnlocked"],
        "next": next_info,
    }


@router.post(
    "/tower/runs/{run_id}/retire",
    tags=["tower"],
    summary="Retire a Battle Tower run",
    description="End the active run early; already-earned CP is kept in the run's banked CP.",
)
async def retire_tower_run(
    run_id: str,
    request: Request,
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    """Retire an active run (idempotent for an already-inactive owned run)."""
    run = _get_owned_run(request, run_id, user_id)
    try:
        updated = tower_db.retire_run(run_id)
    except TowerRunError as exc:
        raise _map_run_error(exc)
    return {"run": _public_run(updated), "bankedCp": int(updated["earnedCp"])}


@router.get(
    "/tower/record",
    tags=["tower"],
    summary="Get the all-time Battle Tower record",
    description="Return the authenticated trainer's best floor and cumulative counters.",
)
async def get_tower_record(
    user_id: str = Depends(get_current_user),
) -> Dict[str, Any]:
    """Return the user's all-time tower record."""
    return _public_record(tower_db.get_record(user_id))


__all__ = ["router", "get_manager"]
