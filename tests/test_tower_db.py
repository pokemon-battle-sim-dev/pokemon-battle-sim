"""Unit tests for the SQLite Battle Tower persistence layer (tower_db.py)."""

from __future__ import annotations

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
