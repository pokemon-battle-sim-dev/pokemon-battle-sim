"""Deterministic Battle Tower configuration and opponent team generation.

The tower is server-authoritative: a run stores a random ``run_seed`` and the
opponent for a given floor is derived from that seed alone.  This module keeps
the tuning constants (bands, team sizes, AI levels, IV ranges, CP rewards) in
one place so the API, tests and the golden vector stay in lockstep.
"""

from __future__ import annotations

import hashlib
import os
import random
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

from src.api import calculate_battle_stats, get_pokemon_details
from src.models import Move
from src.server.planning import recommend_moves

SEED_VERSION = 1
SEED_PREFIX = "pbs-tower-v1"
TOWER_LEVEL = 50
# Legacy global value kept in the public config for wire compatibility.  New
# wins pay the band-scaled ``TOWER_BAND_REWARD_CP`` amounts below.
TOWER_REWARD_CP_PER_FLOOR = 20
# Per-floor CP for bands B1..B5 (floors 1-2, 3-4, 5-6, 7-8, 9-10).
TOWER_BAND_REWARD_CP: Tuple[int, ...] = (10, 15, 20, 30, 40)
TOWER_BAND_FIRST_CLEAR_BONUS_CP = 50
TOWER_CHAMPION_FLOOR = 10
TOWER_CHAMPION_BONUS_CP = 100
TOWER_REPEAT_CLEAR_BONUS_CP = 25
TOWER_CHAMPION_MILESTONE = "CHAMPION"
DEFAULT_MAX_FLOORS = 10
MAX_FLOORS_ENV = "TOWER_MAX_FLOORS"

# Nature styles accepted by ``calculate_battle_stats``.  The first entry is the
# neutral default so opponent stats never depend on an implicit random nature.
TOWER_NATURES: Tuple[str, ...] = (
    "neutral",
    "offense (+Atk, -Def)",
    "defense (+Def, -SpA)",
    "speed (+Spe, -SpD)",
    "special (+SpA, -Atk)",
)


@dataclass(frozen=True)
class TowerBand:
    """One difficulty band of the tower ladder."""

    floor_min: int
    floor_max: int
    team_size: int
    ai_level: str
    iv_min: float
    iv_max: float
    bst_min: int
    bst_max: int

    def as_config(self) -> Dict[str, Any]:
        """Return the public (API/config) view of the band."""
        return {
            "floorMin": self.floor_min,
            "floorMax": self.floor_max,
            "teamSize": self.team_size,
            "aiLevel": self.ai_level,
            "ivMin": self.iv_min,
            "ivMax": self.iv_max,
            "rewardCp": TOWER_BAND_REWARD_CP[TOWER_BANDS.index(self)],
        }


# Five bands cover the default ten-floor climb.  ``floor_max`` on the last band
# is clipped to the configured maximum at runtime (see ``tower_config``).
TOWER_BANDS: Tuple[TowerBand, ...] = (
    TowerBand(1, 2, 3, "easy", 0.82, 0.90, 260, 399),
    TowerBand(3, 4, 3, "normal", 0.84, 0.92, 400, 439),
    TowerBand(5, 6, 4, "hard", 0.88, 0.96, 440, 479),
    TowerBand(7, 8, 4, "hard", 0.96, 1.02, 480, 569),
    TowerBand(9, 10, 5, "hard", 0.90, 0.98, 570, 720),
)


def max_floors() -> int:
    """Return the configured climb length (1–10, default 10)."""
    raw = os.environ.get(MAX_FLOORS_ENV)
    if raw is None or not raw.strip():
        return DEFAULT_MAX_FLOORS
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_MAX_FLOORS
    return max(1, min(DEFAULT_MAX_FLOORS, value))


def tower_config() -> Dict[str, Any]:
    """Return the public tower configuration, clipped to ``max_floors()``."""
    limit = max_floors()
    bands: List[Dict[str, Any]] = []
    for band in TOWER_BANDS:
        if band.floor_min > limit:
            break
        public = band.as_config()
        public["floorMax"] = min(band.floor_max, limit)
        bands.append(public)
    return {
        "maxFloors": limit,
        "bands": bands,
        "rewardCpPerFloor": TOWER_REWARD_CP_PER_FLOOR,
        "seedVersion": SEED_VERSION,
        "bonuses": {
            "bandFirstClearCp": TOWER_BAND_FIRST_CLEAR_BONUS_CP,
            "championFloor": TOWER_CHAMPION_FLOOR,
            "championFirstClearCp": TOWER_CHAMPION_BONUS_CP,
            "championRepeatClearCp": TOWER_REPEAT_CLEAR_BONUS_CP,
        },
    }


def band_for_floor(floor: int) -> TowerBand:
    """Return the difficulty band for ``floor`` (1-based, up to max floors)."""
    if not isinstance(floor, int) or isinstance(floor, bool) or floor < 1:
        raise ValueError("floor must be a positive integer")
    if floor > max_floors():
        raise ValueError(f"floor must be <= {max_floors()}")
    for band in TOWER_BANDS:
        if band.floor_min <= floor <= band.floor_max:
            return band
    raise ValueError(f"no tower band configured for floor {floor}")


def reward_cp_for_floor(floor: int) -> int:
    """Return the base CP for winning ``floor`` (band-scaled 10/15/20/30/40)."""
    band = band_for_floor(floor)
    return TOWER_BAND_REWARD_CP[TOWER_BANDS.index(band)]


def earned_milestones_for_floor(floor: int) -> List[str]:
    """Return the cumulative milestone set earned by reaching ``floor``.

    ``B1``..``B5`` unlock on the first clear of any floor in their band, and
    ``CHAMPION`` unlocks only on a floor-10 clear.  The result is cumulative
    so it can also backfill the set for legacy records from ``best_floor``.
    """
    if not isinstance(floor, int) or isinstance(floor, bool) or floor < 0:
        raise ValueError("floor must be a non-negative integer")
    milestones = [
        f"B{index}"
        for index, band in enumerate(TOWER_BANDS, start=1)
        if floor >= band.floor_min
    ]
    if floor >= TOWER_CHAMPION_FLOOR:
        milestones.append(TOWER_CHAMPION_MILESTONE)
    return milestones


def floor_seed(run_seed: str, floor: int) -> int:
    """Derive the deterministic 32-bit seed for one tower floor.

    The digest prefix is interpreted as a big-endian unsigned integer.  The
    formula is part of the public opponent contract (golden vector): changing
    it requires bumping ``SEED_VERSION``.
    """
    if not isinstance(run_seed, str) or not run_seed.strip():
        raise ValueError("run_seed must be a non-empty string")
    if not isinstance(floor, int) or isinstance(floor, bool) or floor < 1:
        raise ValueError("floor must be a positive integer")
    payload = f"{SEED_PREFIX}|{run_seed}|floor:{floor}".encode("utf-8")
    return int.from_bytes(hashlib.sha256(payload).digest()[:4], "big")


def _bst(profile: Dict[str, Any]) -> int:
    stats = profile.get("stats", {}) or {}
    return sum(int(stats.get(key, 0) or 0) for key in (
        "hp", "attack", "defense", "special-attack", "special-defense", "speed"
    ))


def _candidate_pool(catalog: Dict[str, Any], band: TowerBand) -> List[str]:
    """All catalog species whose base stat total lies within ``band``."""
    profiles = catalog.get("pokemon", {}) or {}
    names: List[str] = []
    for name in catalog.get("names", []) or profiles.keys():
        profile = profiles.get(name)
        if not isinstance(profile, dict):
            continue
        total = _bst(profile)
        if band.bst_min <= total <= band.bst_max:
            names.append(name)
    # Sort explicitly so the pool is independent of catalog ordering.
    return sorted(set(names))


def _style_for(profile: Dict[str, Any]) -> str:
    stats = profile.get("stats", {}) or {}
    attack = int(stats.get("attack", 0) or 0)
    sp_attack = int(stats.get("special-attack", 0) or 0)
    if attack >= sp_attack * 1.1:
        return "物理强攻"
    if sp_attack >= attack * 1.1:
        return "特殊强攻"
    return "均衡型"


def _build_member(
    name: str,
    index: int,
    band: TowerBand,
    catalog: Dict[str, Any],
    rng: random.Random,
) -> Dict[str, Any]:
    """Build one deterministic opponent ``TeamEntryInput`` dict for ``name``."""
    profiles = catalog.get("pokemon", {}) or {}
    moves_catalog: Dict[str, Move] = catalog.get("moves", {}) or {}
    profile = profiles[name]
    style = _style_for(profile)

    recommended = recommend_moves(profile, moves_catalog, style, count=6, lang="en")
    selected_moves = [entry["name"] for entry in recommended if entry.get("name")][:4]
    if not selected_moves:
        # Keep generation deterministic even for a profile without ranked moves.
        learnable = [m for m in profile.get("move_names", []) if m in moves_catalog]
        selected_moves = sorted(learnable)[:4]

    nature = rng.choice(TOWER_NATURES)
    # Scale base stats directly (never call calculate_battle_stats with its
    # module-level random jitter) so the global RNG stays untouched.
    base = calculate_battle_stats(profile.get("stats", {}), randomize_ivs=False, nature_style=nature)
    factors = [rng.uniform(band.iv_min, band.iv_max) for _ in range(6)]
    scaled = {
        "hp": max(1, int(base.hp * factors[0])),
        "attack": max(1, int(base.attack * factors[1])),
        "defense": max(1, int(base.defense * factors[2])),
        "special-attack": max(1, int(base.sp_attack * factors[3])),
        "special-defense": max(1, int(base.sp_defense * factors[4])),
        "speed": max(1, int(base.speed * factors[5])),
    }

    abilities = list(profile.get("abilities", []) or [])
    hidden_abilities = list(profile.get("hidden_abilities", []) or [])
    ability_pool = sorted(set(abilities + hidden_abilities))
    ability_choice = rng.choice(ability_pool) if ability_pool else None

    pokemon = get_pokemon_details(
        name,
        randomize_ivs=False,
        nature_style=nature,
        level=TOWER_LEVEL,
        pokemon_profile=profile,
        move_catalog=moves_catalog,
        ability_choice=ability_choice,
        selected_moves=selected_moves,
        stats_override=scaled,
    )
    if pokemon is None:
        raise ValueError(f"could not build tower opponent for species {name!r}")
    return {"id": f"tower-floor-{index + 1}", "pokemon": pokemon.to_dict()}


def build_tower_opponent_entries(
    catalog: Dict[str, Any],
    run_seed: str,
    floor: int,
) -> List[Dict[str, Any]]:
    """Build the deterministic opponent team for ``floor`` of ``run_seed``.

    Raises ``ValueError`` when the floor is out of range, the band's BST pool is
    empty, or it cannot fill a team of distinct species.
    """
    band = band_for_floor(floor)
    pool = _candidate_pool(catalog, band)
    if len(pool) < band.team_size:
        raise ValueError(
            f"tower band {band.floor_min}-{band.floor_max} needs {band.team_size} "
            f"species in BST range {band.bst_min}-{band.bst_max}, found {len(pool)}"
        )
    rng = random.Random(floor_seed(run_seed, floor))
    picked = rng.sample(pool, band.team_size)
    return [
        _build_member(name, index, band, catalog, rng)
        for index, name in enumerate(picked)
    ]


def opponent_preview(entries: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Return the light opponent summary exposed before a floor battle."""
    preview: List[Dict[str, Any]] = []
    for entry in entries:
        pokemon = entry.get("pokemon", {}) or {}
        preview.append({
            "name": pokemon.get("name"),
            "nickname": pokemon.get("nickname"),
            "level": pokemon.get("level"),
            "types": list(pokemon.get("types", []) or []),
        })
    return preview


__all__ = [
    "SEED_VERSION",
    "SEED_PREFIX",
    "TOWER_LEVEL",
    "TOWER_REWARD_CP_PER_FLOOR",
    "TOWER_BAND_REWARD_CP",
    "TOWER_BAND_FIRST_CLEAR_BONUS_CP",
    "TOWER_CHAMPION_FLOOR",
    "TOWER_CHAMPION_BONUS_CP",
    "TOWER_REPEAT_CLEAR_BONUS_CP",
    "TOWER_CHAMPION_MILESTONE",
    "DEFAULT_MAX_FLOORS",
    "MAX_FLOORS_ENV",
    "TOWER_NATURES",
    "TowerBand",
    "TOWER_BANDS",
    "max_floors",
    "tower_config",
    "band_for_floor",
    "reward_cp_for_floor",
    "earned_milestones_for_floor",
    "floor_seed",
    "build_tower_opponent_entries",
    "opponent_preview",
]
