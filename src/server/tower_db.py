"""SQLite persistence for Battle Tower runs and per-trainer records.

Follows the same lightweight storage pattern as :mod:`src.server.pvp_db` and
:mod:`src.server.account_db`: short-lived connections, WAL journaling, a
process-wide ``threading.Lock`` guarding writes, and a database path that tests
can redirect through ``TOWER_DB_PATH`` (default
``~/.pokemon_battle_sim_tower.db``).

Public functions return camelCase dictionaries, matching the account database
conventions.  Expected business-rule failures (unknown run, inactive run, wrong
floor) raise :class:`TowerRunError` with a stable ``code``; SQLite failures are
allowed to propagate.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

_DEFAULT_DB_PATH = str(Path.home() / ".pokemon_battle_sim_tower.db")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS tower_runs (
    run_id          TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL,
    run_seed        TEXT NOT NULL,
    team_json       TEXT NOT NULL,
    current_floor   INTEGER NOT NULL,
    best_floor      INTEGER NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active',
    earned_cp       INTEGER NOT NULL DEFAULT 0,
    started_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tower_records (
    user_id    TEXT PRIMARY KEY,
    best_floor INTEGER NOT NULL DEFAULT 0,
    best_run_id TEXT,
    total_wins INTEGER NOT NULL DEFAULT 0,
    total_runs INTEGER NOT NULL DEFAULT 0,
    total_cp   INTEGER NOT NULL DEFAULT 0,
    milestones TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tower_one_active
    ON tower_runs(user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_tower_runs_user
    ON tower_runs(user_id, started_at DESC);
"""


class TowerRunError(ValueError):
    """An expected tower-run state error with a stable machine-readable code."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


_lock = threading.Lock()
_initialized_path: Optional[str] = None


def db_path() -> str:
    """Return the SQLite file used for tower persistence (honours ``TOWER_DB_PATH``)."""
    return os.environ.get("TOWER_DB_PATH", _DEFAULT_DB_PATH)


def _now_ms() -> int:
    return int(time.time() * 1000)


def _connect() -> sqlite3.Connection:
    path = db_path()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    """Create the tower tables if needed (idempotent)."""
    global _initialized_path
    path = db_path()
    with _lock:
        conn = _connect()
        try:
            conn.executescript(_SCHEMA)
            columns = {
                row[1]
                for row in conn.execute("PRAGMA table_info(tower_records)").fetchall()
            }
            if "milestones" not in columns:
                # Additive migration for tower databases created before the
                # milestone/reward-curve change.  Existing rows read as '[]'
                # and are backfilled from best_floor when accessed.
                conn.execute(
                    "ALTER TABLE tower_records "
                    "ADD COLUMN milestones TEXT NOT NULL DEFAULT '[]'"
                )
            conn.commit()
            _initialized_path = path
        finally:
            conn.close()


def _ensure_init() -> None:
    # Tests switch database paths through the environment between cases.
    if _initialized_path != db_path():
        init_db()


def _run_dict(row: sqlite3.Row) -> Dict[str, Any]:
    """Map a ``tower_runs`` row to the public camelCase run dictionary."""
    return {
        "runId": row["run_id"],
        "userId": row["user_id"],
        "runSeed": row["run_seed"],
        "team": json.loads(row["team_json"]),
        "currentFloor": int(row["current_floor"]),
        "bestFloor": int(row["best_floor"]),
        "status": row["status"],
        "earnedCp": int(row["earned_cp"]),
        "startedAt": int(row["started_at"]),
        "updatedAt": int(row["updated_at"]),
    }


def _parse_milestones(raw: Any) -> List[str]:
    """Parse a persisted milestone JSON set into a de-duplicated list."""
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw) if raw.strip() else []
        except (TypeError, ValueError):
            return []
    elif isinstance(raw, list):
        parsed = raw
    else:
        return []
    if not isinstance(parsed, list):
        return []
    result: List[str] = []
    seen = set()
    for item in parsed:
        if isinstance(item, str) and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _earned_milestones_for_best_floor(best_floor: int) -> List[str]:
    """Derive the cumulative milestone set for legacy rows from best_floor."""
    if best_floor <= 0:
        return []
    # Imported lazily: tower_teams imports the Pokédex/battle modules, which
    # should not be required merely to open an existing tower database.
    from src.server.tower_teams import earned_milestones_for_floor

    return earned_milestones_for_floor(best_floor)


def _record_milestones(row: sqlite3.Row) -> List[str]:
    """Return persisted milestones, backfilling legacy/empty rows on read."""
    milestones = _parse_milestones(row["milestones"])
    if milestones:
        return milestones
    return _earned_milestones_for_best_floor(int(row["best_floor"]))


def _record_dict(row: sqlite3.Row) -> Dict[str, Any]:
    """Map a ``tower_records`` row to the public camelCase record dictionary."""
    return {
        "userId": row["user_id"],
        "bestFloor": int(row["best_floor"]),
        "bestRunId": row["best_run_id"],
        "totalWins": int(row["total_wins"]),
        "totalRuns": int(row["total_runs"]),
        "totalCp": int(row["total_cp"]),
        "milestones": _record_milestones(row),
        "updatedAt": int(row["updated_at"]),
    }


def _empty_record(user_id: str) -> Dict[str, Any]:
    return {
        "userId": user_id,
        "bestFloor": 0,
        "bestRunId": None,
        "totalWins": 0,
        "totalRuns": 0,
        "totalCp": 0,
        "milestones": [],
        "updatedAt": None,
    }


def _get_run_in_conn(conn: sqlite3.Connection, run_id: str) -> Optional[Dict[str, Any]]:
    row = conn.execute(
        "SELECT * FROM tower_runs WHERE run_id = ?", (run_id,)
    ).fetchone()
    return _run_dict(row) if row is not None else None


# ---------------------------------------------------------------------------
# Run lifecycle
# ---------------------------------------------------------------------------
def start_run(
    user_id: str,
    team: List[Dict[str, Any]],
    run_seed: str,
    *,
    now: Optional[int] = None,
) -> Dict[str, Any]:
    """Retire any active run for ``user_id`` and create a fresh floor-1 run.

    ``team`` is deep-copied through JSON so later caller mutations cannot alter
    the locked roster snapshot.  Starting a run increments ``total_runs`` in
    the user's record immediately.
    """
    if not isinstance(user_id, str) or not user_id.strip():
        raise ValueError("user_id is required")
    if not isinstance(run_seed, str) or not run_seed.strip():
        raise ValueError("run_seed is required")
    if not isinstance(team, list) or not team:
        raise ValueError("team must be a non-empty list")

    timestamp = _now_ms() if now is None else int(now)
    run_id = str(uuid.uuid4())
    team_json = json.dumps(team, separators=(",", ":"))
    _ensure_init()
    with _lock:
        conn = _connect()
        try:
            # D4: one active run per user; starting a new run retires the old.
            conn.execute(
                "UPDATE tower_runs SET status = 'retired', updated_at = ? "
                "WHERE user_id = ? AND status = 'active'",
                (timestamp, user_id),
            )
            conn.execute(
                "INSERT INTO tower_runs "
                "(run_id, user_id, run_seed, team_json, current_floor, best_floor, "
                " status, earned_cp, started_at, updated_at) "
                "VALUES (?, ?, ?, ?, 1, 0, 'active', 0, ?, ?)",
                (run_id, user_id, run_seed, team_json, timestamp, timestamp),
            )
            conn.execute(
                "INSERT INTO tower_records "
                "(user_id, best_floor, best_run_id, total_wins, total_runs, total_cp, updated_at) "
                "VALUES (?, 0, NULL, 0, 1, 0, ?) "
                "ON CONFLICT(user_id) DO UPDATE SET "
                "total_runs = total_runs + 1, updated_at = excluded.updated_at",
                (user_id, timestamp),
            )
            conn.commit()
            run = _get_run_in_conn(conn, run_id)
            assert run is not None  # just inserted in this transaction
            return run
        finally:
            conn.close()


def get_active_run(user_id: str) -> Optional[Dict[str, Any]]:
    """Return the user's single active run, or ``None``."""
    _ensure_init()
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT * FROM tower_runs WHERE user_id = ? AND status = 'active' "
            "ORDER BY started_at DESC LIMIT 1",
            (user_id,),
        ).fetchone()
        return _run_dict(row) if row is not None else None
    finally:
        conn.close()


def get_run(run_id: str) -> Optional[Dict[str, Any]]:
    """Return a run by id (any status), or ``None``."""
    _ensure_init()
    conn = _connect()
    try:
        return _get_run_in_conn(conn, run_id)
    finally:
        conn.close()


def advance_run(
    run_id: str,
    floor: int,
    won: bool,
    reward_cp: int = 0,
    *,
    finished: bool = False,
    now: Optional[int] = None,
) -> Dict[str, Any]:
    """Apply one floor result with an explicit CP amount (legacy low-level API).

    The Battle Tower HTTP route uses :func:`advance_run_with_rewards` so the
    band reward and milestone bonuses are applied atomically.  This wrapper
    keeps the original persistence-only contract for direct callers/tests.
    """
    run, _ = _advance_run(
        run_id,
        floor,
        won,
        reward_cp,
        finished=finished,
        now=now,
        apply_reward_rules=False,
    )
    return run


def advance_run_with_rewards(
    run_id: str,
    floor: int,
    won: bool,
    base_reward_cp: int,
    *,
    finished: bool = False,
    now: Optional[int] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Advance a run and atomically apply band-scaled CP and milestone bonuses.

    ``base_reward_cp`` is the band's per-floor reward.  On a win, one-time
    band milestones (B1..B5) each add +50 CP, the first floor-10 clear adds a
    one-time +100 CP CHAMPION bonus, and repeat floor-10 clears add +25 CP.
    Milestones live on ``tower_records`` and are read/updated in the same
    write-locked transaction as the run, so concurrent or repeated requests
    cannot grant a milestone twice.

    Returns ``(run, reward_info)`` where ``reward_info`` contains ``rewardCp``
    (base floor reward), ``bonusCp``, ``totalRewardCp`` and the list of newly
    unlocked milestone ids for this result.
    """
    return _advance_run(
        run_id,
        floor,
        won,
        base_reward_cp,
        finished=finished,
        now=now,
        apply_reward_rules=True,
    )


def _advance_run(
    run_id: str,
    floor: int,
    won: bool,
    reward_cp: int,
    *,
    finished: bool,
    now: Optional[int],
    apply_reward_rules: bool,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Shared locked transaction for :func:`advance_run` and reward advancement."""
    if not isinstance(floor, int) or isinstance(floor, bool) or floor < 1:
        raise ValueError("floor must be a positive integer")
    if not isinstance(reward_cp, int) or isinstance(reward_cp, bool) or reward_cp < 0:
        raise ValueError("reward_cp must be a non-negative integer")

    timestamp = _now_ms() if now is None else int(now)
    _ensure_init()
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM tower_runs WHERE run_id = ?", (run_id,)
            ).fetchone()
            if row is None:
                raise TowerRunError("RUN_NOT_FOUND", "Tower run not found.")
            if row["status"] != "active":
                raise TowerRunError(
                    "RUN_NOT_ACTIVE", "This tower run is no longer active."
                )
            current_floor = int(row["current_floor"])
            if current_floor != floor:
                raise TowerRunError(
                    "INVALID_FLOOR",
                    f"Expected floor {current_floor}, got floor {floor}.",
                )

            best_floor = int(row["best_floor"])
            earned_cp = int(row["earned_cp"])
            user_id = row["user_id"]
            # Ensure the record exists before computing its milestone deltas so
            # the read and the writes below all happen in this transaction.
            conn.execute(
                "INSERT OR IGNORE INTO tower_records "
                "(user_id, best_floor, best_run_id, total_wins, total_runs, total_cp, "
                " milestones, updated_at) "
                "VALUES (?, 0, NULL, 0, 0, 0, '[]', ?)",
                (user_id, timestamp),
            )
            record = conn.execute(
                "SELECT * FROM tower_records WHERE user_id = ?", (user_id,)
            ).fetchone()
            assert record is not None  # inserted above when missing
            record_best = int(record["best_floor"])
            best_run_id = record["best_run_id"]
            stored_milestones = _parse_milestones(record["milestones"])
            if not stored_milestones:
                stored_milestones = _earned_milestones_for_best_floor(record_best)

            base_reward_cp = 0
            bonus_cp = 0
            total_reward_cp = 0
            newly_unlocked: List[str] = []
            if won:
                base_reward_cp = int(reward_cp)
                if apply_reward_rules:
                    from src.server.tower_teams import (
                        TOWER_BAND_FIRST_CLEAR_BONUS_CP,
                        TOWER_CHAMPION_BONUS_CP,
                        TOWER_CHAMPION_FLOOR,
                        TOWER_CHAMPION_MILESTONE,
                        TOWER_REPEAT_CLEAR_BONUS_CP,
                        earned_milestones_for_floor,
                    )

                    champion_already = TOWER_CHAMPION_MILESTONE in stored_milestones
                    for milestone in earned_milestones_for_floor(floor):
                        if milestone in stored_milestones:
                            continue
                        stored_milestones.append(milestone)
                        newly_unlocked.append(milestone)
                        if milestone == TOWER_CHAMPION_MILESTONE:
                            bonus_cp += TOWER_CHAMPION_BONUS_CP
                        else:
                            bonus_cp += TOWER_BAND_FIRST_CLEAR_BONUS_CP
                    # Repeat floor-10 clears pay +25 instead of the one-time
                    # +100 CHAMPION bonus (which was already granted before).
                    if floor >= TOWER_CHAMPION_FLOOR and champion_already:
                        bonus_cp += TOWER_REPEAT_CLEAR_BONUS_CP

                total_reward_cp = base_reward_cp + bonus_cp
                best_floor = max(best_floor, floor)
                earned_cp += total_reward_cp
                if finished:
                    # The final floor stays as the run's recorded floor.
                    new_current_floor = floor
                    new_status = "finished"
                else:
                    new_current_floor = floor + 1
                    new_status = "active"
            else:
                # Loss on this floor: keep it as the floor reached/attempted.
                new_current_floor = floor
                new_status = "finished"

            conn.execute(
                "UPDATE tower_runs SET current_floor = ?, best_floor = ?, status = ?, "
                "earned_cp = ?, updated_at = ? WHERE run_id = ?",
                (new_current_floor, best_floor, new_status, earned_cp, timestamp, run_id),
            )

            if best_floor > record_best:
                record_best = best_floor
                best_run_id = run_id
            conn.execute(
                "UPDATE tower_records SET best_floor = ?, best_run_id = ?, "
                "total_wins = total_wins + ?, total_cp = total_cp + ?, "
                "milestones = ?, updated_at = ? "
                "WHERE user_id = ?",
                (
                    record_best,
                    best_run_id,
                    1 if won else 0,
                    total_reward_cp,
                    json.dumps(stored_milestones, separators=(",", ":")),
                    timestamp,
                    user_id,
                ),
            )
            conn.commit()
            run = _get_run_in_conn(conn, run_id)
            assert run is not None
            reward_info = {
                "rewardCp": base_reward_cp,
                "bonusCp": bonus_cp,
                "totalRewardCp": total_reward_cp,
                "milestonesUnlocked": newly_unlocked,
            }
            return run, reward_info
        finally:
            conn.close()


def retire_run(run_id: str, *, now: Optional[int] = None) -> Dict[str, Any]:
    """Retire an active run; already retired/finished runs are returned as-is."""
    timestamp = _now_ms() if now is None else int(now)
    _ensure_init()
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM tower_runs WHERE run_id = ?", (run_id,)
            ).fetchone()
            if row is None:
                raise TowerRunError("RUN_NOT_FOUND", "Tower run not found.")
            if row["status"] == "active":
                conn.execute(
                    "UPDATE tower_runs SET status = 'retired', updated_at = ? "
                    "WHERE run_id = ? AND status = 'active'",
                    (timestamp, run_id),
                )
                conn.commit()
            run = _get_run_in_conn(conn, run_id)
            assert run is not None
            return run
        finally:
            conn.close()


def get_record(user_id: str) -> Dict[str, Any]:
    """Return the user's all-time tower record (zeroed when none exists)."""
    _ensure_init()
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT * FROM tower_records WHERE user_id = ?", (user_id,)
        ).fetchone()
        return _record_dict(row) if row is not None else _empty_record(user_id)
    finally:
        conn.close()


__all__ = [
    "TowerRunError",
    "db_path",
    "init_db",
    "start_run",
    "get_active_run",
    "get_run",
    "advance_run",
    "advance_run_with_rewards",
    "retire_run",
    "get_record",
]
