"""Shared helpers for per-category move tests that query the local PokéAPI.

These tests follow the same opt-in pattern as ``test_live_pokeapi_*``: they only
run when ``RUN_LOCAL_POKEAPI_TESTS=1`` because they fetch live move data from the
configured local PokéAPI instance.
"""

from __future__ import annotations

import json
import os
from concurrent.futures import ThreadPoolExecutor

from src.api import POKEAPI_BASE_URL, _parse_move_data, _safe_get_json
from src.models import PokemonBattleData, Stats

# Directory holding one JSON manifest per category (see move_categories/).
_CATEGORIES_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)), "move_categories"
)


def load_category(category: str) -> list[str]:
    """Return the move-name list for a category from its saved JSON manifest."""
    path = os.path.join(_CATEGORIES_DIR, f"{category}.json")
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    return sorted(data.get("moves", []))


def make_pokemon(
    name: str,
    *,
    hp: int = 1000,
    types: list[str] | None = None,
    ability: str = "none",
    level: int = 50,
    attack: int = 100,
    defense: int = 100,
    sp_attack: int = 100,
    sp_defense: int = 100,
    speed: int = 100,
    status: str | None = None,
):
    """Build a battle-ready Pokémon for category tests."""
    return PokemonBattleData(
        name=name,
        level=level,
        types=types or ["normal"],
        ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense, sp_attack=sp_attack, sp_defense=sp_defense, speed=speed),
        max_hp=hp,
        moves=[],
        status=status,
    )


def fetch_moves(names: list[str], workers: int = 24) -> dict[str, object]:
    """Fetch and parse the given move names from the local PokéAPI in parallel.

    A bounded worker pool (default 24) avoids overwhelming the local PokéAPI
    with hundreds of concurrent requests. Missing records are retried once
    before failing, since a transient timeout can drop a single move.
    """
    def _load(name: str):
        """Fetch a single move's raw JSON from the local PokéAPI."""
        data = _safe_get_json(f"{POKEAPI_BASE_URL}/move/{name}", timeout=30)
        if data is None:
            # Single retry for transient failures.
            data = _safe_get_json(f"{POKEAPI_BASE_URL}/move/{name}", timeout=30)
        return name, data

    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(_load, names))

    missing = [name for name, data in results if data is None]
    if missing:
        raise RuntimeError(
            f"Could not load {len(missing)} moves from {POKEAPI_BASE_URL}: "
            f"{', '.join(missing[:20])}"
        )
    return {
        name: _parse_move_data(name, data)
        for name, data in results
    }


def refresh_moves(moves: dict[str, object]) -> None:
    """Reset each move's PP so test methods can share a parsed move catalog."""
    for move in moves.values():
        move.current_pp = move.pp
