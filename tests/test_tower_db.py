"""Unit tests for the SQLite Battle Tower persistence layer (tower_db.py)."""

from __future__ import annotations

import json
import sqlite3

import pytest

from src.server import tower_db
from src.server.tower_db import TowerRunError

TEAM = [
    {"id": "p1", "pokemon": {"name": "pikachu", "level": 50}},
    {"id": "p2", "pokemon": {"name": "charizard", "level": 50}},
]
SEED = "0123456789abcdef0123456789abcdef"


@pytest.fixture()
def db(monkeypatch, tmp_path):
    monkeypatch.setenv("TOWER_DB_PATH", str(tmp_path / "tower.db"))
    tower_db.init_db()
    return tower_db


def test_start_run_creates_active_floor_one_and_record(db):
    run = db.start_run("u1", TEAM, SEED, now=1000)
    assert run["userId"] == "u1"
    assert run["runSeed"] == SEED
    assert run["team"] == TEAM
    assert run["currentFloor"] == 1
    assert run["bestFloor"] == 0
    assert run["status"] == "active"
    assert run["earnedCp"] == 0
    assert run["startedAt"] == 1000 and run["updatedAt"] == 1000

    assert db.get_run(run["runId"]) == run
    assert db.get_active_run("u1") == run
    assert db.get_active_run("someone-else") is None

    record = db.get_record("u1")
    assert record["bestFloor"] == 0
    assert record["bestRunId"] is None
    assert record["totalWins"] == 0
    assert record["totalRuns"] == 1
    assert record["totalCp"] == 0
    assert record["updatedAt"] == 1000


def test_start_run_deep_copies_team_and_default_record_is_zeroed(db):
    team = [{"id": "p1", "pokemon": {"name": "pikachu", "stats": {"attack": 10}}}]
    run = db.start_run("u1", team, SEED, now=10)
    team[0]["pokemon"]["stats"]["attack"] = 9999
    team.append({"id": "p2", "pokemon": {"name": "hacked"}})
    stored = db.get_run(run["runId"])
    assert stored["team"] == [{"id": "p1", "pokemon": {"name": "pikachu", "stats": {"attack": 10}}}]

    empty = db.get_record("nobody")
    assert empty == {
        "userId": "nobody",
        "bestFloor": 0,
        "bestRunId": None,
        "totalWins": 0,
        "totalRuns": 0,
        "totalCp": 0,
        "updatedAt": None,
        "milestones": [],
    }


def test_start_run_validates_arguments(db):
    with pytest.raises(ValueError):
        db.start_run("", TEAM, SEED)
    with pytest.raises(ValueError):
        db.start_run("u1", [], SEED)
    with pytest.raises(ValueError):
        db.start_run("u1", TEAM, "")
    assert db.get_active_run("u1") is None
    assert db.get_record("u1")["totalRuns"] == 0


def test_start_new_run_retires_previous_active_run(db):
    first = db.start_run("u1", TEAM, SEED, now=100)
    second = db.start_run("u1", TEAM, "f" * 32, now=200)

    assert first["runId"] != second["runId"]
    assert db.get_run(first["runId"])["status"] == "retired"
    assert db.get_active_run("u1")["runId"] == second["runId"]
    record = db.get_record("u1")
    assert record["totalRuns"] == 2
    assert record["totalWins"] == 0

    with pytest.raises(TowerRunError) as excinfo:
        db.advance_run(first["runId"], 1, True, 20)
    assert excinfo.value.code == "RUN_NOT_ACTIVE"


def test_win_advances_floor_banks_cp_and_updates_record(db):
    run = db.start_run("u1", TEAM, SEED, now=1000)
    run_id = run["runId"]

    after_first = db.advance_run(run_id, 1, True, 20, now=2000)
    assert after_first["currentFloor"] == 2
    assert after_first["bestFloor"] == 1
    assert after_first["earnedCp"] == 20
    assert after_first["status"] == "active"
    assert after_first["updatedAt"] == 2000
    record = db.get_record("u1")
    assert record["bestFloor"] == 1
    assert record["bestRunId"] == run_id
    assert record["totalWins"] == 1
    assert record["totalCp"] == 20
    assert record["totalRuns"] == 1

    after_second = db.advance_run(run_id, 2, True, 20, now=3000)
    assert after_second["currentFloor"] == 3
    assert after_second["bestFloor"] == 2
    assert after_second["earnedCp"] == 40
    record = db.get_record("u1")
    assert record["bestFloor"] == 2
    assert record["totalWins"] == 2
    assert record["totalCp"] == 40
    assert record["updatedAt"] == 3000


def test_top_floor_win_finishes_run_at_last_floor(db):
    run = db.start_run("u1", TEAM, SEED)
    run_id = run["runId"]
    db.advance_run(run_id, 1, True, 20)
    top = db.advance_run(run_id, 2, True, 20, finished=True)

    assert top["status"] == "finished"
    assert top["currentFloor"] == 2
    assert top["bestFloor"] == 2
    assert top["earnedCp"] == 40
    assert db.get_active_run("u1") is None
    assert db.get_record("u1")["totalWins"] == 2
    assert db.get_record("u1")["totalCp"] == 40

    with pytest.raises(TowerRunError) as excinfo:
        db.advance_run(run_id, 3, True, 20)
    assert excinfo.value.code == "RUN_NOT_ACTIVE"


def test_loss_finishes_run_without_reward_and_keeps_best_floor(db):
    run = db.start_run("u1", TEAM, SEED)
    run_id = run["runId"]
    db.advance_run(run_id, 1, True, 20)

    lost = db.advance_run(run_id, 2, False, 20)
    assert lost["status"] == "finished"
    assert lost["currentFloor"] == 2
    assert lost["bestFloor"] == 1
    assert lost["earnedCp"] == 20
    record = db.get_record("u1")
    assert record["totalWins"] == 1
    assert record["totalCp"] == 20
    assert record["bestFloor"] == 1
    assert db.get_active_run("u1") is None


def test_loss_on_floor_one_records_zero_best_floor(db):
    run = db.start_run("u1", TEAM, SEED)
    lost = db.advance_run(run["runId"], 1, False, 20)

    assert lost["status"] == "finished"
    assert lost["currentFloor"] == 1
    assert lost["bestFloor"] == 0
    assert lost["earnedCp"] == 0
    record = db.get_record("u1")
    assert record["bestFloor"] == 0
    assert record["bestRunId"] is None
    assert record["totalWins"] == 0
    assert record["totalCp"] == 0
    assert record["totalRuns"] == 1


def test_advance_rejects_wrong_floor_and_unknown_run(db):
    run = db.start_run("u1", TEAM, SEED)
    run_id = run["runId"]

    with pytest.raises(TowerRunError) as excinfo:
        db.advance_run(run_id, 2, True, 20)
    assert excinfo.value.code == "INVALID_FLOOR"
    assert db.get_run(run_id)["currentFloor"] == 1
    assert db.get_record("u1")["totalWins"] == 0

    with pytest.raises(TowerRunError) as excinfo:
        db.advance_run("missing", 1, True, 20)
    assert excinfo.value.code == "RUN_NOT_FOUND"

    with pytest.raises(ValueError):
        db.advance_run(run_id, 0, True, 20)


def test_best_floor_only_moves_to_strictly_better_run(db):
    first = db.start_run("u1", TEAM, SEED)
    db.advance_run(first["runId"], 1, True, 20)
    db.advance_run(first["runId"], 2, True, 20, finished=True)

    second = db.start_run("u1", TEAM, SEED)
    db.advance_run(second["runId"], 1, True, 20, finished=True)

    record = db.get_record("u1")
    assert record["bestFloor"] == 2
    assert record["bestRunId"] == first["runId"]
    assert record["totalWins"] == 3
    assert record["totalCp"] == 60
    assert record["totalRuns"] == 2


def test_retire_is_idempotent_and_banks_earned_cp(db):
    run = db.start_run("u1", TEAM, SEED)
    run_id = run["runId"]
    db.advance_run(run_id, 1, True, 20)

    retired = db.retire_run(run_id, now=5000)
    assert retired["status"] == "retired"
    assert retired["earnedCp"] == 20
    assert retired["updatedAt"] == 5000
    assert db.get_active_run("u1") is None
    assert db.get_record("u1")["totalCp"] == 20

    again = db.retire_run(run_id, now=6000)
    assert again["status"] == "retired"
    assert again["updatedAt"] == 5000  # already retired: untouched
    with pytest.raises(TowerRunError) as excinfo:
        db.advance_run(run_id, 2, True, 20)
    assert excinfo.value.code == "RUN_NOT_ACTIVE"

    with pytest.raises(TowerRunError) as excinfo:
        db.retire_run("missing")
    assert excinfo.value.code == "RUN_NOT_FOUND"


def test_new_run_after_finished_run_keeps_cumulative_record(db):
    first = db.start_run("u1", TEAM, SEED)
    db.advance_run(first["runId"], 1, True, 20, finished=True)
    second = db.start_run("u1", TEAM, "b" * 32)
    db.advance_run(second["runId"], 1, True, 20, finished=False)

    assert db.get_active_run("u1")["runId"] == second["runId"]
    record = db.get_record("u1")
    assert record["totalRuns"] == 2
    assert record["totalWins"] == 2
    assert record["totalCp"] == 40
    assert record["bestFloor"] == 1
    assert record["bestRunId"] == first["runId"]


def test_data_survives_reinitialization_of_the_module_state(db):
    run = db.start_run("u1", TEAM, SEED)
    db.advance_run(run["runId"], 1, True, 20)
    # Simulate a process restart: module-level init marker is cleared.
    tower_db._initialized_path = None
    restored = db.get_active_run("u1")
    assert restored["runId"] == run["runId"]
    assert restored["earnedCp"] == 20
    assert restored["currentFloor"] == 2


# ---------------------------------------------------------------------------
# T1.2 reward rules and legacy record migration
# ---------------------------------------------------------------------------
_LEGACY_RECORDS_SCHEMA = """
CREATE TABLE tower_records (
    user_id      TEXT PRIMARY KEY,
    best_floor   INTEGER NOT NULL DEFAULT 0,
    best_run_id  TEXT,
    total_wins   INTEGER NOT NULL DEFAULT 0,
    total_runs   INTEGER NOT NULL DEFAULT 0,
    total_cp     INTEGER NOT NULL DEFAULT 0,
    updated_at   INTEGER NOT NULL
);
"""


def _seed_legacy_record(path, *, user_id, best_floor, total_cp, total_wins=10, total_runs=1):
    conn = sqlite3.connect(str(path))
    conn.executescript(_LEGACY_RECORDS_SCHEMA)
    conn.execute(
        "INSERT INTO tower_records "
        "(user_id, best_floor, best_run_id, total_wins, total_runs, total_cp, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, 1000)",
        (user_id, best_floor, "legacy-run" if best_floor else None, total_wins, total_runs, total_cp),
    )
    conn.commit()
    conn.close()


def _stored_record(path, user_id):
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    try:
        return conn.execute("SELECT * FROM tower_records WHERE user_id = ?", (user_id,)).fetchone()
    finally:
        conn.close()


def test_init_db_adds_milestones_column_to_legacy_records_and_preserves_data(monkeypatch, tmp_path):
    path = tmp_path / "tower.db"
    monkeypatch.setenv("TOWER_DB_PATH", str(path))
    tower_db._initialized_path = None
    _seed_legacy_record(path, user_id="legacy", best_floor=6, total_cp=145)

    tower_db.init_db()
    tower_db.init_db()  # idempotent: the column already exists the second time

    conn = sqlite3.connect(str(path))
    try:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(tower_records)")}
    finally:
        conn.close()
    assert "milestones" in columns
    raw = _stored_record(path, "legacy")
    assert raw["best_floor"] == 6
    assert raw["total_cp"] == 145
    assert raw["milestones"] == "[]"  # additive default leaves backfill to access

    record = tower_db.get_record("legacy")
    assert record["bestFloor"] == 6
    assert record["totalCp"] == 145
    assert record["milestones"] == ["B1", "B2", "B3"]

    run = tower_db.start_run("legacy", TEAM, SEED, now=2000)
    advanced, info = tower_db.advance_run_with_rewards(
        run["runId"], 1, True, 10, now=3000
    )
    assert info == {
        "rewardCp": 10,
        "bonusCp": 0,
        "totalRewardCp": 10,
        "milestonesUnlocked": [],
    }
    assert advanced["earnedCp"] == 10
    after = tower_db.get_record("legacy")
    assert after["totalCp"] == 155
    assert after["totalRuns"] == 2
    assert after["milestones"] == ["B1", "B2", "B3"]
    assert json.loads(_stored_record(path, "legacy")["milestones"]) == ["B1", "B2", "B3"]


def test_legacy_best_floor_nine_floor_ten_win_only_grants_champion(monkeypatch, tmp_path):
    path = tmp_path / "tower.db"
    monkeypatch.setenv("TOWER_DB_PATH", str(path))
    tower_db._initialized_path = None
    _seed_legacy_record(path, user_id="veteran", best_floor=9, total_cp=318)

    run = tower_db.start_run("veteran", TEAM, SEED, now=2000)
    # Reaching floor 10 in the new run pays the normal band curve without
    # re-granting B1..B5, which are derived from the legacy best_floor.
    for floor, base in enumerate([10, 10, 15, 15, 20, 20, 30, 30, 40], start=1):
        _, info = tower_db.advance_run_with_rewards(
            run["runId"], floor, True, base, now=2000 + floor
        )
        assert info["bonusCp"] == 0
        assert info["milestonesUnlocked"] == []

    advanced, info = tower_db.advance_run_with_rewards(
        run["runId"], 10, True, 40, finished=True, now=3000
    )
    assert advanced["status"] == "finished"
    assert advanced["earnedCp"] == 230 + 100
    assert info == {
        "rewardCp": 40,
        "bonusCp": 100,
        "totalRewardCp": 140,
        "milestonesUnlocked": ["CHAMPION"],
    }
    after = tower_db.get_record("veteran")
    assert after["bestFloor"] == 10
    assert after["totalCp"] == 318 + 330
    assert after["milestones"] == ["B1", "B2", "B3", "B4", "B5", "CHAMPION"]
    assert json.loads(_stored_record(path, "veteran")["milestones"]) == after["milestones"]


def test_legacy_best_floor_ten_floor_ten_win_only_grants_repeat_bonus(monkeypatch, tmp_path):
    path = tmp_path / "tower.db"
    monkeypatch.setenv("TOWER_DB_PATH", str(path))
    tower_db._initialized_path = None
    _seed_legacy_record(path, user_id="champion", best_floor=10, total_cp=500)

    run = tower_db.start_run("champion", TEAM, SEED, now=2000)
    for floor, base in enumerate([10, 10, 15, 15, 20, 20, 30, 30, 40], start=1):
        _, info = tower_db.advance_run_with_rewards(
            run["runId"], floor, True, base, now=2000 + floor
        )
        assert info["bonusCp"] == 0
        assert info["milestonesUnlocked"] == []

    advanced, info = tower_db.advance_run_with_rewards(
        run["runId"], 10, True, 40, finished=True, now=3000
    )
    assert advanced["earnedCp"] == 255
    assert info == {
        "rewardCp": 40,
        "bonusCp": 25,
        "totalRewardCp": 65,
        "milestonesUnlocked": [],
    }
    after = tower_db.get_record("champion")
    assert after["totalCp"] == 755
    assert after["milestones"] == ["B1", "B2", "B3", "B4", "B5", "CHAMPION"]


def test_advance_run_with_rewards_persists_one_time_band_bonuses_and_loss_pays_zero(db):
    run = db.start_run("u1", TEAM, SEED, now=1000)
    run_id = run["runId"]

    first, info = db.advance_run_with_rewards(run_id, 1, True, 10, now=2000)
    assert info == {
        "rewardCp": 10,
        "bonusCp": 50,
        "totalRewardCp": 60,
        "milestonesUnlocked": ["B1"],
    }
    assert first["earnedCp"] == 60
    assert first["currentFloor"] == 2
    assert db.get_record("u1")["milestones"] == ["B1"]
    assert db.get_record("u1")["totalCp"] == 60

    second, info = db.advance_run_with_rewards(run_id, 2, True, 10, now=3000)
    assert info == {
        "rewardCp": 10,
        "bonusCp": 0,
        "totalRewardCp": 10,
        "milestonesUnlocked": [],
    }
    assert second["earnedCp"] == 70
    assert second["currentFloor"] == 3
    assert db.get_record("u1")["milestones"] == ["B1"]

    lost, info = db.advance_run_with_rewards(run_id, 3, False, 15, now=4000)
    assert info == {
        "rewardCp": 0,
        "bonusCp": 0,
        "totalRewardCp": 0,
        "milestonesUnlocked": [],
    }
    assert lost["status"] == "finished"
    assert lost["bestFloor"] == 2
    assert lost["earnedCp"] == 70
    record = db.get_record("u1")
    assert record["totalCp"] == 70
    assert record["totalWins"] == 2
    assert record["milestones"] == ["B1"]
