"""SQLite persistence for PvP lobbies and active player-vs-player battles.

Follows the same lightweight pattern as :mod:`src.server.account_db`: one
short-lived connection per operation, a process-wide ``threading.Lock`` around
writes, WAL journaling, and a path that can be redirected for tests through the
``PVP_DB_PATH`` environment variable (default ``~/.pokemon_battle_sim_pvp.db``).

Two tables are owned here:

* ``pvp_lobbies`` — invite-code lobbies. The host's team is stored when the
  lobby is created; the guest's team and the resulting ``battle_id`` are written
  atomically when the guest joins.
* ``pvp_battles`` — the latest serialized ``BattleSession.to_dict()`` payload
  for every active PvP battle, plus the two participant user ids. AI battles
  are never persisted.

Expected business conditions (unknown lobby, already-joined lobby, ...) are
reported through small return values; the HTTP/service layer turns them into
typed errors. Storage failures propagate as ``sqlite3.Error``.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, Optional

_DEFAULT_DB_PATH = str(Path.home() / ".pokemon_battle_sim_pvp.db")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS pvp_lobbies (
    code TEXT PRIMARY KEY,
    host_user_id TEXT NOT NULL,
    guest_user_id TEXT,
    host_team TEXT NOT NULL,
    guest_team TEXT,
    battle_id TEXT,
    status TEXT NOT NULL DEFAULT 'waiting',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pvp_battles (
    battle_id TEXT PRIMARY KEY,
    host_user_id TEXT NOT NULL,
    guest_user_id TEXT NOT NULL,
    session_state TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
"""

_lock = threading.Lock()
_initialized_path: Optional[str] = None


def db_path() -> str:
    """Return the SQLite file used for PvP persistence (honours ``PVP_DB_PATH``)."""
    return os.environ.get("PVP_DB_PATH", _DEFAULT_DB_PATH)


def _connect() -> sqlite3.Connection:
    path = db_path()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    """Create the PvP tables if needed (idempotent)."""
    global _initialized_path
    path = db_path()
    with _lock:
        conn = _connect()
        try:
            conn.executescript(_SCHEMA)
            conn.commit()
            _initialized_path = path
        finally:
            conn.close()


def _ensure_init() -> None:
    # The path can change between tests through the environment variable, so the
    # fast path compares the concrete file path rather than a single boolean.
    if _initialized_path != db_path():
        init_db()


# ---------------------------------------------------------------------------
# Lobbies
# ---------------------------------------------------------------------------
def _lobby_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "code": row["code"],
        "host_user_id": row["host_user_id"],
        "guest_user_id": row["guest_user_id"],
        "host_team": json.loads(row["host_team"]),
        "guest_team": json.loads(row["guest_team"]) if row["guest_team"] else None,
        "battle_id": row["battle_id"],
        "status": row["status"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def create_lobby(
    code: str,
    host_user_id: str,
    host_team: list,
    created_at: Optional[int] = None,
) -> bool:
    """Insert a waiting lobby; return False when the invite code already exists."""
    _ensure_init()
    now = int(time.time()) if created_at is None else int(created_at)
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO pvp_lobbies "
                "(code, host_user_id, guest_user_id, host_team, guest_team, battle_id, status, created_at, updated_at) "
                "VALUES (?, ?, NULL, ?, NULL, NULL, 'waiting', ?, ?)",
                (code, host_user_id, json.dumps(host_team, separators=(",", ":")), now, now),
            )
            conn.commit()
            return True
        except sqlite3.IntegrityError:
            return False
        finally:
            conn.close()


def get_lobby(code: str) -> Optional[Dict[str, Any]]:
    """Return the lobby with ``code`` or ``None`` when it does not exist."""
    _ensure_init()
    conn = _connect()
    try:
        row = conn.execute("SELECT * FROM pvp_lobbies WHERE code = ?", (code,)).fetchone()
        return _lobby_dict(row) if row is not None else None
    finally:
        conn.close()


def claim_lobby(
    code: str,
    guest_user_id: str,
    guest_team: list,
    battle_id: str,
    updated_at: Optional[int] = None,
) -> bool:
    """Atomically join a waiting lobby; return False when another join won the race."""
    _ensure_init()
    now = int(time.time()) if updated_at is None else int(updated_at)
    with _lock:
        conn = _connect()
        try:
            cursor = conn.execute(
                "UPDATE pvp_lobbies SET guest_user_id = ?, guest_team = ?, battle_id = ?, "
                "status = 'active', updated_at = ? "
                "WHERE code = ? AND status = 'waiting' AND guest_user_id IS NULL",
                (
                    guest_user_id,
                    json.dumps(guest_team, separators=(",", ":")),
                    battle_id,
                    now,
                    code,
                ),
            )
            conn.commit()
            return cursor.rowcount == 1
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Active battles
# ---------------------------------------------------------------------------
def save_battle(
    battle_id: str,
    host_user_id: str,
    guest_user_id: str,
    session_state: Dict[str, Any],
    updated_at: Optional[int] = None,
) -> None:
    """Insert or replace the persisted state for a PvP battle."""
    _ensure_init()
    now = int(time.time()) if updated_at is None else int(updated_at)
    payload = json.dumps(session_state, separators=(",", ":"))
    with _lock:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO pvp_battles "
                "(battle_id, host_user_id, guest_user_id, session_state, updated_at) "
                "VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(battle_id) DO UPDATE SET "
                "host_user_id = excluded.host_user_id, "
                "guest_user_id = excluded.guest_user_id, "
                "session_state = excluded.session_state, "
                "updated_at = excluded.updated_at",
                (battle_id, host_user_id, guest_user_id, payload, now),
            )
            conn.commit()
        finally:
            conn.close()


def load_battle(battle_id: str) -> Optional[Dict[str, Any]]:
    """Return the persisted PvP battle row (with decoded state) or ``None``."""
    _ensure_init()
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT * FROM pvp_battles WHERE battle_id = ?", (battle_id,)
        ).fetchone()
        if row is None:
            return None
        return {
            "battle_id": row["battle_id"],
            "host_user_id": row["host_user_id"],
            "guest_user_id": row["guest_user_id"],
            "session_state": json.loads(row["session_state"]),
            "updated_at": row["updated_at"],
        }
    finally:
        conn.close()


def delete_battle(battle_id: str) -> None:
    """Remove a persisted PvP battle (used when a battle is deleted)."""
    _ensure_init()
    with _lock:
        conn = _connect()
        try:
            conn.execute("DELETE FROM pvp_battles WHERE battle_id = ?", (battle_id,))
            conn.commit()
        finally:
            conn.close()
