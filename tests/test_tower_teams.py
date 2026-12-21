"""Determinism and contract tests for Battle Tower opponent generation."""

from __future__ import annotations

import copy
import hashlib
import json
import random
from pathlib import Path

import pytest

from src.models import Move
from src.server import tower_teams
from src.server.tower_teams import (
    DEFAULT_MAX_FLOORS,
    SEED_PREFIX,
    SEED_VERSION,
    TOWER_BANDS,
    TOWER_LEVEL,
    TOWER_NATURES,
    TOWER_BAND_FIRST_CLEAR_BONUS_CP,
    TOWER_BAND_REWARD_CP,
    TOWER_CHAMPION_BONUS_CP,
    TOWER_CHAMPION_FLOOR,
    TOWER_CHAMPION_MILESTONE,
    TOWER_REPEAT_CLEAR_BONUS_CP,
    TOWER_REWARD_CP_PER_FLOOR,
    band_for_floor,
    build_tower_opponent_entries,
    earned_milestones_for_floor,
    floor_seed,
    max_floors,
    opponent_preview,
    reward_cp_for_floor,
    tower_config,
)

VECTOR_PATH = Path(__file__).resolve().parent / "vectors" / "tower_floor1.json"


def _load_vector():
    return json.loads(VECTOR_PATH.read_text(encoding="utf-8"))


def _vector_catalog():
    raw = _load_vector()["catalog"]
    return {
        "names": list(raw["names"]),
        "pokemon": copy.deepcopy(raw["pokemon"]),
        "moves": {name: Move.from_dict(move) for name, move in raw["moves"].items()},
    }


def _bst(profile):
    return sum(int(profile["stats"].get(key, 0) or 0) for key in (
        "hp", "attack", "defense", "special-attack", "special-defense", "speed"
    ))


def test_default_config_matches_design_bands():
    config = tower_config()
    assert config == {
        "maxFloors": 10,
        "rewardCpPerFloor": 20,
        "seedVersion": 1,
        "bonuses": {
            "bandFirstClearCp": 50,
            "championFloor": 10,
            "championFirstClearCp": 100,
            "championRepeatClearCp": 25,
        },
        "bands": [
            {"floorMin": 1, "floorMax": 2, "teamSize": 3, "aiLevel": "easy", "ivMin": 0.82, "ivMax": 0.90, "rewardCp": 10},
            {"floorMin": 3, "floorMax": 4, "teamSize": 3, "aiLevel": "normal", "ivMin": 0.84, "ivMax": 0.92, "rewardCp": 15},
            {"floorMin": 5, "floorMax": 6, "teamSize": 4, "aiLevel": "hard", "ivMin": 0.88, "ivMax": 0.96, "rewardCp": 20},
            {"floorMin": 7, "floorMax": 8, "teamSize": 4, "aiLevel": "hard", "ivMin": 0.96, "ivMax": 1.02, "rewardCp": 30},
            {"floorMin": 9, "floorMax": 10, "teamSize": 5, "aiLevel": "hard", "ivMin": 0.90, "ivMax": 0.98, "rewardCp": 40},
        ],
    }
    assert SEED_VERSION == 1
    assert SEED_PREFIX == "pbs-tower-v1"
    assert TOWER_LEVEL == 50
    assert TOWER_REWARD_CP_PER_FLOOR == 20
    assert TOWER_BAND_REWARD_CP == (10, 15, 20, 30, 40)
    assert TOWER_BAND_FIRST_CLEAR_BONUS_CP == 50
    assert TOWER_CHAMPION_FLOOR == 10
    assert TOWER_CHAMPION_BONUS_CP == 100
    assert TOWER_REPEAT_CLEAR_BONUS_CP == 25
    assert TOWER_CHAMPION_MILESTONE == "CHAMPION"
    assert len(TOWER_NATURES) == len(set(TOWER_NATURES))
    assert sum(band.team_size for band in TOWER_BANDS) > 0


def test_max_floors_env_clips_config_and_band_lookup(monkeypatch):
    monkeypatch.setenv("TOWER_MAX_FLOORS", "6")
    config = tower_config()
    assert config["maxFloors"] == 6
    assert [(b["floorMin"], b["floorMax"]) for b in config["bands"]] == [(1, 2), (3, 4), (5, 6)]
    assert band_for_floor(6).ai_level == "hard"
    assert band_for_floor(6).iv_min == 0.88
    assert band_for_floor(6).iv_max == 0.96
    with pytest.raises(ValueError):
        band_for_floor(7)

    monkeypatch.setenv("TOWER_MAX_FLOORS", "2")
    assert [(b["floorMin"], b["floorMax"]) for b in tower_config()["bands"]] == [(1, 2)]
    with pytest.raises(ValueError):
        build_tower_opponent_entries(_vector_catalog(), "seed", 3)


def test_max_floors_env_handles_invalid_and_out_of_range_values(monkeypatch):
    monkeypatch.delenv("TOWER_MAX_FLOORS", raising=False)
    assert max_floors() == DEFAULT_MAX_FLOORS
    for raw in ("", "   ", "abc", "3.5"):
        monkeypatch.setenv("TOWER_MAX_FLOORS", raw)
        assert max_floors() == DEFAULT_MAX_FLOORS
    monkeypatch.setenv("TOWER_MAX_FLOORS", "999")
    assert max_floors() == 10
    monkeypatch.setenv("TOWER_MAX_FLOORS", "0")
    assert max_floors() == 1
    monkeypatch.setenv("TOWER_MAX_FLOORS", "-4")
    assert max_floors() == 1


@pytest.mark.parametrize("floor", [0, -1, 11, True, "1"])
def test_band_for_floor_rejects_invalid_floors(monkeypatch, floor):
    monkeypatch.delenv("TOWER_MAX_FLOORS", raising=False)
    with pytest.raises(ValueError):
        band_for_floor(floor)


def test_band_for_floor_maps_every_floor_to_the_design_band(monkeypatch):
    monkeypatch.delenv("TOWER_MAX_FLOORS", raising=False)
    expected = {
        1: ("easy", 3), 2: ("easy", 3),
        3: ("normal", 3), 4: ("normal", 3),
        5: ("hard", 4), 6: ("hard", 4),
        7: ("hard", 4), 8: ("hard", 4),
        9: ("hard", 5), 10: ("hard", 5),
    }
    for floor, (ai_level, team_size) in expected.items():
        band = band_for_floor(floor)
        assert band.ai_level == ai_level
        assert band.team_size == team_size


def test_band_tuning_uses_hard_ai_in_b3_and_monotonic_iv_ranges(monkeypatch):
    monkeypatch.delenv("TOWER_MAX_FLOORS", raising=False)
    b3 = band_for_floor(5)
    b5 = band_for_floor(9)
    assert b3 == tower_teams.TowerBand(5, 6, 4, "hard", 0.88, 0.96, 440, 479)
    assert b5 == tower_teams.TowerBand(9, 10, 5, "hard", 0.90, 0.98, 570, 720)
    # B1/B2/B4 remain unchanged from the original tuning.
    assert band_for_floor(1) == tower_teams.TowerBand(1, 2, 3, "easy", 0.82, 0.90, 260, 399)
    assert band_for_floor(3) == tower_teams.TowerBand(3, 4, 3, "normal", 0.84, 0.92, 400, 439)
    assert band_for_floor(7) == tower_teams.TowerBand(7, 8, 4, "hard", 0.96, 1.02, 480, 569)


def test_reward_curve_and_milestones_match_the_design(monkeypatch):
    monkeypatch.delenv("TOWER_MAX_FLOORS", raising=False)
    assert [reward_cp_for_floor(floor) for floor in range(1, 11)] == [
        10, 10, 15, 15, 20, 20, 30, 30, 40, 40,
    ]
    assert sum(reward_cp_for_floor(floor) for floor in range(1, 11)) == 230
    # The public config exposes the same per-band amounts the UI previews.
    config = tower_config()
    assert [band["rewardCp"] for band in config["bands"]] == [10, 15, 20, 30, 40]
    for floor in range(1, 11):
        band = next(
            item for item in config["bands"] if item["floorMin"] <= floor <= item["floorMax"]
        )
        assert band["rewardCp"] == reward_cp_for_floor(floor)
    assert earned_milestones_for_floor(1) == ["B1"]
    assert earned_milestones_for_floor(2) == ["B1"]
    assert earned_milestones_for_floor(3) == ["B1", "B2"]
    assert earned_milestones_for_floor(6) == ["B1", "B2", "B3"]
    assert earned_milestones_for_floor(8) == ["B1", "B2", "B3", "B4"]
    assert earned_milestones_for_floor(9) == ["B1", "B2", "B3", "B4", "B5"]
    assert earned_milestones_for_floor(10) == ["B1", "B2", "B3", "B4", "B5", "CHAMPION"]


def test_reward_helpers_validate_floors(monkeypatch):
    monkeypatch.delenv("TOWER_MAX_FLOORS", raising=False)
    for floor in (0, -1, 11, True, "1"):
        with pytest.raises(ValueError):
            reward_cp_for_floor(floor)  # type: ignore[arg-type]
    for floor in (-1, True, "1"):
        with pytest.raises(ValueError):
            earned_milestones_for_floor(floor)  # type: ignore[arg-type]


def test_floor_seed_follows_documented_sha256_formula():
    run_seed = "0123456789abcdef0123456789abcdef"
    for floor in (1, 2, 7, 10):
        payload = f"pbs-tower-v1|{run_seed}|floor:{floor}".encode("utf-8")
        expected = int.from_bytes(hashlib.sha256(payload).digest()[:4], "big")
        assert floor_seed(run_seed, floor) == expected
    assert floor_seed(run_seed, 1) == 219950223
    assert floor_seed(run_seed, 1) != floor_seed(run_seed, 2)
    assert floor_seed(run_seed, 1) != floor_seed("f" * 32, 1)


@pytest.mark.parametrize("args", [("", 1), ("  ", 1), ("seed", 0), ("seed", -1), ("seed", True), (None, 1)])
def test_floor_seed_rejects_invalid_input(args):
    with pytest.raises(ValueError):
        floor_seed(*args)


def test_golden_floor_one_vector_matches_checked_in_expectation():
    vector = _load_vector()
    assert vector["seedVersion"] == SEED_VERSION
    assert vector["floor"] == 1
    assert vector["floorSeed"] == floor_seed(vector["runSeed"], 1) == 219950223

    catalog = _vector_catalog()
    entries = build_tower_opponent_entries(catalog, vector["runSeed"], 1)
    assert entries == vector["expected"]["opponent"]
    assert [entry["id"] for entry in entries] == ["tower-floor-1", "tower-floor-2", "tower-floor-3"]
    assert [entry["pokemon"]["name"] for entry in entries] == ["squirtle", "pidgeotto", "pikachu"]
    assert [entry["pokemon"]["level"] for entry in entries] == [50, 50, 50]
    assert [len(entry["pokemon"]["moves"]) for entry in entries] == [4, 4, 4]
    for entry in entries:
        pokemon = entry["pokemon"]
        assert pokemon["max_hp"] > 0
        assert pokemon["stats"]["hp"] > 0
        assert pokemon["ability"]
        assert pokemon["moves"][0]["current_pp"] == pokemon["moves"][0]["pp"]


def test_generation_is_deterministic_and_ignores_global_random_state():
    catalog = _vector_catalog()
    run_seed = "0123456789abcdef0123456789abcdef"
    random.seed(1)
    first = build_tower_opponent_entries(catalog, run_seed, 3)
    random.seed(2)
    random.random()
    second = build_tower_opponent_entries(catalog, run_seed, 3)
    assert first == second

    first[0]["pokemon"]["name"] = "mutated"
    again = build_tower_opponent_entries(catalog, run_seed, 3)
    assert again[0]["pokemon"]["name"] != "mutated"
    assert first != again


def test_different_seed_or_floor_changes_the_opponent_team():
    catalog = _vector_catalog()
    run_seed = "0123456789abcdef0123456789abcdef"
    other_seed = "fedcba98765432100123456789abcdef"
    team_one = build_tower_opponent_entries(catalog, run_seed, 1)
    team_same = build_tower_opponent_entries(catalog, run_seed, 1)
    team_other_seed = build_tower_opponent_entries(catalog, other_seed, 1)
    team_other_floor = build_tower_opponent_entries(catalog, run_seed, 2)
    assert team_one == team_same
    assert team_one != team_other_seed
    assert team_other_seed != team_one
    assert [e["pokemon"]["name"] for e in team_other_seed] != [e["pokemon"]["name"] for e in team_one]
    assert [e["id"] for e in team_other_floor] == ["tower-floor-1", "tower-floor-2", "tower-floor-3"]


def test_every_floor_pulls_distinct_species_inside_its_bst_band(monkeypatch):
    monkeypatch.delenv("TOWER_MAX_FLOORS", raising=False)
    catalog = _vector_catalog()
    run_seed = "0123456789abcdef0123456789abcdef"
    for floor in range(1, 11):
        band = band_for_floor(floor)
        entries = build_tower_opponent_entries(catalog, run_seed, floor)
        assert len(entries) == band.team_size
        names = [entry["pokemon"]["name"] for entry in entries]
        assert len(set(names)) == len(names)
        for name in names:
            profile = catalog["pokemon"][name]
            assert profile is not None
            assert band.bst_min <= _bst(profile) <= band.bst_max
        for entry in entries:
            pokemon = entry["pokemon"]
            assert pokemon["level"] == 50
            assert 1 <= len(pokemon["moves"]) <= 4
            assert set(pokemon["moves"][0]) >= {"name", "power", "pp", "current_pp", "move_type", "damage_class"}
            assert all(value > 0 for value in pokemon["stats"].values())


def test_opponent_preview_is_a_light_summary_of_the_real_team():
    catalog = _vector_catalog()
    entries = build_tower_opponent_entries(catalog, "0123456789abcdef0123456789abcdef", 1)
    preview = opponent_preview(entries)
    assert len(preview) == 3
    for item, entry in zip(preview, entries):
        pokemon = entry["pokemon"]
        assert item == {
            "name": pokemon["name"],
            "nickname": pokemon["nickname"],
            "level": 50,
            "types": pokemon["types"],
        }
        assert "moves" not in item and "stats" not in item


def test_generation_rejects_a_pool_that_cannot_fill_the_band_team():
    catalog = _vector_catalog()
    catalog["pokemon"] = {"bulbasaur": catalog["pokemon"]["bulbasaur"]}
    catalog["names"] = ["bulbasaur"]
    with pytest.raises(ValueError, match="needs 3 species"):
        build_tower_opponent_entries(catalog, "0123456789abcdef0123456789abcdef", 1)


def test_seed_is_required_for_generation():
    catalog = _vector_catalog()
    with pytest.raises(ValueError):
        build_tower_opponent_entries(catalog, "", 1)
    with pytest.raises(ValueError):
        build_tower_opponent_entries(catalog, "seed", 11)
