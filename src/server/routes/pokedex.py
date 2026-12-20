"""Pokédex, team-building and battle-planning endpoints for the React frontend.

The Pokédex catalog is now managed by an explicit initialization flow:

* ``POST /pokedex/cache/initialize`` — starts (or reuses) the one background
  catalog build with real progress.
* ``GET  /pokedex/cache/status``   — reports the current cache status.
* ``GET  /pokedex``                — serves the ready catalog (or 503).

The catalog is persisted to a local JSON file (``~/.pokemon_battle_sim_pokedex.json``)
so a server restart reuses it instead of re-fetching all 1025 species + the full
move index. It is never mutated after it is built. A persisted catalog that has
fewer than the full-dex species count (e.g. a leftover 151-species cache from
an older build) is treated as stale and rebuilt.

"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from src.api import (
    POKEDEX_FULL_LIMIT,
    POKEAPI_BASE_URL,
    get_pokemon_details,
    load_pokedex_catalog,
)
from src.damage import TYPE_CHART
from src.models import Move
from src.server.planning import compute_stats_preview, recommend_ability, recommend_moves
from src.server.schemas import (
    CacheInitializeResponse,
    CacheStatusResponse,
    RecommendResponse,
    StatsPreviewResponse,
)

router = APIRouter()

logger = logging.getLogger("pokemon.server.pokedex")

_POKEDEX_LIMIT = POKEDEX_FULL_LIMIT
_CACHE_PATH = Path.home() / ".pokemon_battle_sim_pokedex.json"


# ---------------------------------------------------------------------------
# Disk cache (JSON; Move objects round-trip through to_dict/from_dict)
# ---------------------------------------------------------------------------
def _serialize(catalog: Dict) -> Dict:
    """Convert a catalog (with ``Move`` objects) to a JSON-safe dict."""
    return {
        "names": catalog["names"],
        "pokemon": catalog["pokemon"],
        "moves": {k: v.to_dict() for k, v in catalog["moves"].items()},
        "move_index_complete": bool(catalog.get("move_index_complete")),
        "missing_pokemon": catalog.get("missing_pokemon", []),
        "missing_moves": catalog.get("missing_moves", []),
    }


def _deserialize(data: Dict) -> Dict:
    """Rebuild a catalog from a JSON-safe dict (``Move.from_dict``)."""
    return {
        "names": data["names"],
        "pokemon": data["pokemon"],
        "moves": {k: Move.from_dict(v) for k, v in data["moves"].items()},
        "move_index_complete": data.get("move_index_complete", False),
        "missing_pokemon": data.get("missing_pokemon", []),
        "missing_moves": data.get("missing_moves", []),
    }


def _cache_is_complete(catalog: Dict) -> bool:
    """Return True when a persisted catalog covers the full species limit.

    Older builds cached only the first 151 species. After the Pokédex limit was
    raised to the full National Dex those files must not be served as if they
    were complete, otherwise a returning user would stay stuck on 151 species.
    """
    return len(catalog.get("names") or []) >= _POKEDEX_LIMIT


def _read_disk_cache() -> Optional[Dict]:
    """Load the catalog from disk, or None on any failure or incomplete cache."""
    try:
        if _CACHE_PATH.exists():
            catalog = _deserialize(json.loads(_CACHE_PATH.read_text(encoding="utf-8")))
            return catalog if _cache_is_complete(catalog) else None
    except Exception:
        return None
    return None


def _write_disk_cache(catalog: Dict) -> None:
    """Persist the catalog to disk, ignoring failures."""
    try:
        _CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        _CACHE_PATH.write_text(
            json.dumps(_serialize(catalog), ensure_ascii=False), encoding="utf-8"
        )
    except Exception:
        pass


def _get_status(app) -> Dict:
    """Return the app's catalog build-status dict."""
    return app.state._catalog_status


def _get_catalog(app) -> Dict:
    """Return the ready catalog, falling back to the disk cache once."""
    catalog = getattr(app.state, "_pokedex_cache", None)
    if catalog is None:
        catalog = _read_disk_cache()
        if catalog and catalog.get("names"):
            app.state._pokedex_cache = catalog
    if catalog is None:
        raise HTTPException(
            status_code=503,
            detail={"code": "POKEDEX_NOT_READY",
                    "message": "The Pokédex cache has not been initialized yet."},
        )
    return catalog


def _catalog_payload(catalog: Dict) -> Dict:
    """Build the Pokédex payload served to the frontend."""
    moves = {name: move.to_dict() for name, move in catalog["moves"].items()}
    return {
        "names": catalog["names"],
        "pokemon": catalog["pokemon"],
        "moves": moves,
        "type_chart": TYPE_CHART,
        "missing_pokemon": catalog.get("missing_pokemon", []),
        "missing_moves": catalog.get("missing_moves", []),
    }


# ---------------------------------------------------------------------------
# Cache lifecycle
# ---------------------------------------------------------------------------
@router.post(
    "/pokedex/cache/initialize",
    response_model=CacheInitializeResponse,
    tags=["pokedex"],
    summary="Initialize Pokédex cache",
    description="Start (or reuse) the background Pokédex catalog build.",
)
async def initialize_cache(request: Request) -> Dict:
    """Start (or reuse) the background Pokédex catalog build."""
    app = request.app
    status = _get_status(app)
    if status["status"] == "INITIALIZING":
        return {"task_id": status["task_id"], "status": status["status"]}
    if status["status"] == "READY":
        return {"task_id": status["task_id"], "status": status["status"]}

    # Fast path: a previous run already persisted a valid catalog.
    cached = _read_disk_cache()
    if cached and cached.get("names"):
        app.state._pokedex_cache = cached
        status.update(
            status="READY", completed=True, progress=100, step=3, total_steps=3,
            message=f"缓存已就绪：{len(cached['names'])} 只宝可梦 · {len(cached['moves'])} 种招式",
            error=None, error_code=None, task_id=str(uuid.uuid4()),
        )
        return {"task_id": status["task_id"], "status": "READY"}

    task_id = str(uuid.uuid4())
    status.update(
        status="INITIALIZING", task_id=task_id, completed=False, error=None,
        error_code=None, step=0, total_steps=3, progress=0, message="开始初始化图鉴缓存",
    )

    def run() -> None:
        """Build the catalog in a background thread and update status."""
        def cb(step: int, total: int, message: str) -> None:
            """Update build progress from the loader's callback."""
            status["step"] = step
            status["total_steps"] = total
            status["message"] = message
            status["progress"] = int(step / total * 100) if total else 0

        try:
            catalog = load_pokedex_catalog(
                limit=_POKEDEX_LIMIT, base_url=POKEAPI_BASE_URL, progress_callback=cb
            )
        except Exception:  # noqa: BLE001 - log server-side, report a stable code
            logger.exception("Pokédex catalog build raised an unexpected error")
            status.update(
                status="FAILED", error_code="POKEDEX_BUILD_FAILED",
                error="图鉴数据加载失败，请查看后端错误日志。",
            )
            return

        if not catalog.get("names"):
            # The local PokéAPI returned no species: it is unreachable or empty.
            status.update(
                status="FAILED", error_code="POKEDEX_UPSTREAM_FAILED",
                error="无法连接本地 PokéAPI，请检查数据服务是否启动。",
            )
            return

        app.state._pokedex_cache = catalog
        _write_disk_cache(catalog)
        status.update(
            status="READY", completed=True, progress=100, step=3, total_steps=3,
            message=f"缓存就绪：{len(catalog['names'])} 只宝可梦 · {len(catalog['moves'])} 种招式",
            error=None, error_code=None,
        )

    asyncio.create_task(asyncio.to_thread(run))
    return {"task_id": task_id, "status": "INITIALIZING"}


@router.get(
    "/pokedex/cache/status",
    response_model=CacheStatusResponse,
    tags=["pokedex"],
    summary="Get cache status",
    description="Return the current Pokédex catalog build status.",
)
async def cache_status(request: Request) -> Dict:
    """Return the current catalog build status."""
    return dict(_get_status(request.app))


@router.get(
    "/pokedex",
    tags=["pokedex"],
    summary="Get Pokédex catalog",
    description="Serve the ready Pokédex catalog (species, moves, type chart). Returns 503 until the cache is initialized.",
)
def get_pokedex(request: Request) -> Dict:
    """Serve the ready Pokédex catalog."""
    return _catalog_payload(_get_catalog(request.app))


# ---------------------------------------------------------------------------
# Planning: move recommendation + stat preview
# ---------------------------------------------------------------------------
class RecommendRequest(BaseModel):
    name: str
    style: str = "均衡型"
    lang: Optional[str] = "en"


class StatsPreviewRequest(BaseModel):
    name: str
    nature: str = "neutral"
    randomize_ivs: bool = False
    custom_stats: Optional[Dict[str, int]] = None
    seed: Optional[int] = None


@router.post(
    "/pokemon/recommend",
    response_model=RecommendResponse,
    tags=["battle-planning"],
    summary="Recommend moves and ability",
    description="Recommend moves and an ability for a species and build style.",
)
def recommend(req: RecommendRequest, request: Request) -> Dict:
    """Recommend moves and an ability for a species and build style."""
    catalog = _get_catalog(request.app)
    name = req.name.strip().lower()
    profile = catalog["pokemon"].get(name)
    if profile is None:
        raise HTTPException(404, detail={"code": "POKEMON_NOT_FOUND",
                                         "message": f"Unknown Pokémon: {req.name}"})
    moves = recommend_moves(profile, catalog["moves"], req.style, count=6, lang=req.lang or "en")
    ability = recommend_ability(profile, [m["name"] for m in moves], catalog["moves"], req.style)
    return {"style": req.style, "moves": moves, "ability": ability}


@router.post(
    "/pokemon/stats",
    response_model=StatsPreviewResponse,
    tags=["team-building"],
    summary="Preview stats",
    description="Preview a species' six in-battle stat values for a nature/IV configuration.",
)
def stats_preview(req: StatsPreviewRequest, request: Request) -> Dict:
    """Preview a species' six in-battle stat values."""
    catalog = _get_catalog(request.app)
    name = req.name.strip().lower()
    profile = catalog["pokemon"].get(name)
    if profile is None:
        raise HTTPException(404, detail={"code": "POKEMON_NOT_FOUND",
                                         "message": f"Unknown Pokémon: {req.name}"})
    return compute_stats_preview(
        profile, req.nature, req.randomize_ivs, req.custom_stats, req.seed
    )


# ---------------------------------------------------------------------------
# Build one battle-ready Pokémon
# ---------------------------------------------------------------------------
class BuildPokemonRequest(BaseModel):
    name: str
    level: int = 50
    nature: str = "neutral"
    nickname: Optional[str] = None
    ability: Optional[str] = None
    moves: Optional[List[str]] = None
    randomize_ivs: bool = False
    stats_override: Optional[Dict[str, int]] = None


@router.post(
    "/pokemon/build",
    tags=["team-building"],
    summary="Build a Pokémon",
    description="Build one battle-ready Pokémon from a species + options. Returns the serialized `PokemonBattleData` shape (see docs/api/POKEDEX_API.md).",
)
def build_pokemon(req: BuildPokemonRequest, request: Request) -> Dict:
    """Build one battle-ready Pokémon from a species + options.

    ``stats_override`` (PokéAPI stat keys) carries the exact previewed stat
    values so the saved Pokémon matches the individual-config preview.
    """
    catalog = _get_catalog(request.app)
    name = req.name.strip().lower()
    profile = catalog["pokemon"].get(name)
    if profile is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "POKEMON_NOT_FOUND",
                    "message": f"Unknown Pokémon: {req.name}"},
        )

    # Guard: reject an ability that does not belong to this species.
    if req.ability:
        legal = list(profile.get("abilities", []))
        if req.ability not in legal:
            raise HTTPException(
                status_code=400,
                detail={"code": "INVALID_ABILITY",
                        "message": f"{req.ability} is not a valid ability for {req.name}."},
            )

    pokemon = get_pokemon_details(
        name,
        randomize_ivs=req.randomize_ivs and req.stats_override is None,
        # Always persist the user's chosen nature. When ``stats_override`` is
        # supplied the stats already bake the nature in (so it is not re-applied
        # inside get_pokemon_details), but the nature field must still round-trip
        # for later editing.
        nature_style=req.nature,
        level=req.level,
        pokemon_profile=profile,
        move_catalog=catalog["moves"],
        ability_choice=req.ability,
        selected_moves=req.moves,
        stats_override=req.stats_override,
        nickname=req.nickname,
    )
    if pokemon is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "POKEMON_NOT_FOUND",
                    "message": f"Could not build Pokémon: {req.name}"},
        )
    return pokemon.to_dict()
