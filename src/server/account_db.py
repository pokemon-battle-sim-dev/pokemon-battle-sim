"""SQLite persistence for trainer accounts, teams, and battle history.

The battle API is intentionally in-memory, but accounts must survive a backend
restart and sync across devices, so they live in a small SQLite database.

Schema: ``users`` (credentials + profile), ``saved_pokemon``, ``saved_teams``,
``battle_history`` — all keyed by a UUID user id with cascading deletes.

Functions return dicts shaped exactly like the frontend ``PublicAccountProfile``
(camelCase keys) so no extra mapping layer is needed on either side. Expected
business failures raise :class:`AccountError` with a stable machine-readable
``code``.

"""

from __future__ import annotations

import json
import logging
import os
import re
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from src.server.auth import (
    MAX_PASSWORD_LENGTH,
    dummy_verify,
    hash_password,
    is_legacy_hash,
    new_salt,
    verify_password,
)

logger = logging.getLogger("pokemon.server.accounts")

_DEFAULT_DB_PATH = str(Path.home() / ".pokemon_battle_sim_accounts.db")

# Caps mirror the frontend local store so behaviour is identical server-side.
_MAX_SAVED_POKEMON = 100
_MAX_SAVED_TEAMS = 50
_MAX_BATTLE_HISTORY = 50
_MAX_TEAM_ENTRIES = 6
_MAX_TEAM_NAME = 48
_MAX_DISPLAY_NAME = 32
_MAX_BIO = 160
_MAX_POKEMON_JSON_BYTES = 24_576
_MAX_TEAM_JSON_BYTES = 65_536
_MAX_SNAPSHOT_JSON_BYTES = 65_536
MIN_PASSWORD_LENGTH = 8
_COMMON_WEAK_PASSWORDS = frozenset(
    {
        "12345678",
        "123456789",
        "1234567890",
        "87654321",
        "00000000",
        "11111111",
        "abcdefgh",
        "password",
        "password1",
        "password123",
        "qwerty123",
        "qwertyui",
        "admin123",
        "iloveyou",
        "letmein1",
    }
)
_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,23}$")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    avatar_species TEXT,
    banner_color TEXT,
    favorite_type TEXT,
    equipped_title TEXT,
    preferred_language TEXT,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    token_version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS saved_pokemon (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    side TEXT NOT NULL,
    pokemon TEXT NOT NULL,
    saved_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS saved_teams (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    side TEXT NOT NULL,
    entries TEXT NOT NULL,
    saved_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS battle_history (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ended_at INTEGER NOT NULL,
    winner TEXT NOT NULL,
    turn_count INTEGER NOT NULL,
    mode TEXT NOT NULL,
    category TEXT,
    ai_difficulty TEXT,
    player_team_names TEXT NOT NULL,
    opponent_team_names TEXT NOT NULL,
    summary_snapshot TEXT
);
CREATE INDEX IF NOT EXISTS idx_pokemon_user ON saved_pokemon(user_id);
CREATE INDEX IF NOT EXISTS idx_teams_user ON saved_teams(user_id);
CREATE INDEX IF NOT EXISTS idx_history_user ON battle_history(user_id);
"""

_lock = threading.Lock()


class AccountError(Exception):
    """Expected account failure carrying a stable error code + message."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def db_path() -> str:
    return os.environ.get("ACCOUNT_DB_PATH", _DEFAULT_DB_PATH)


def _connect() -> sqlite3.Connection:
    path = db_path()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    """Create the schema if needed (idempotent, safe to call on startup)."""
    with _lock:
        conn = _connect()
        try:
            conn.executescript(_SCHEMA)
            cols = {
                r["name"]
                for r in conn.execute("PRAGMA table_info(battle_history)").fetchall()
            }
            if "category" not in cols:
                conn.execute("ALTER TABLE battle_history ADD COLUMN category TEXT")
            user_cols = {
                r["name"]
                for r in conn.execute("PRAGMA table_info(users)").fetchall()
            }
            if "token_version" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1")
            if "preferred_language" not in user_cols:
                conn.execute("ALTER TABLE users ADD COLUMN preferred_language TEXT")
            conn.commit()
        finally:
            conn.close()


def ping(timeout: float = 1.0) -> float:
    """Run a trivial ``SELECT 1`` and return the round-trip latency in ms.

    Uses a short-lived, plain connection (no schema writes) so a busy writer
    cannot stall the ``GET /health`` probe for long. Raises ``sqlite3.Error``
    when the accounts database cannot be reached.
    """
    started = time.perf_counter()
    conn = sqlite3.connect(db_path(), timeout=timeout)
    try:
        row = conn.execute("SELECT 1").fetchone()
        if row is None or row[0] != 1:
            raise sqlite3.OperationalError("SELECT 1 returned no row")
    finally:
        conn.close()
    return (time.perf_counter() - started) * 1000.0


def _profile_dict(user_id: str, conn: sqlite3.Connection) -> Dict[str, Any]:
    """Build the full public profile dict (camelCase) for ``user_id``."""
    user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if user is None:
        raise AccountError("ACCOUNT_NOT_FOUND", "Account not found.")

    pokemon_rows = conn.execute(
        "SELECT id, label, side, pokemon, saved_at FROM saved_pokemon "
        "WHERE user_id = ? ORDER BY saved_at DESC, rowid DESC",
        (user_id,),
    ).fetchall()
    team_rows = conn.execute(
        "SELECT id, name, side, entries, saved_at FROM saved_teams "
        "WHERE user_id = ? ORDER BY saved_at DESC, rowid DESC",
        (user_id,),
    ).fetchall()
    history_rows = conn.execute(
        "SELECT id, ended_at, winner, turn_count, mode, category, ai_difficulty, "
        "player_team_names, opponent_team_names, summary_snapshot "
        "FROM battle_history WHERE user_id = ? ORDER BY ended_at DESC, rowid DESC",
        (user_id,),
    ).fetchall()

    history: List[Dict[str, Any]] = []
    for r in history_rows:
        item: Dict[str, Any] = {
            "id": r["id"],
            "endedAt": r["ended_at"],
            "winner": r["winner"],
            "turnCount": r["turn_count"],
            "mode": r["mode"],
            "category": r["category"] or r["mode"],
            "aiDifficulty": r["ai_difficulty"],
            "playerTeamNames": json.loads(r["player_team_names"]),
            "opponentTeamNames": json.loads(r["opponent_team_names"]),
        }
        if r["summary_snapshot"]:
            item["summarySnapshot"] = json.loads(r["summary_snapshot"])
        history.append(item)

    return {
        "username": user["username"],
        "displayName": user["display_name"],
        "bio": user["bio"] or "",
        "avatarSpecies": user["avatar_species"],
        "bannerColor": user["banner_color"],
        "favoriteType": user["favorite_type"],
        "equippedTitle": user["equipped_title"],
        "preferredLanguage": user["preferred_language"] if "preferred_language" in user.keys() else None,
        "createdAt": user["created_at"],
        "savedPokemon": [
            {
                "id": r["id"],
                "label": r["label"],
                "side": r["side"],
                "pokemon": json.loads(r["pokemon"]),
                "savedAt": r["saved_at"],
            }
            for r in pokemon_rows
        ],
        "savedTeams": [
            {
                "id": r["id"],
                "name": r["name"],
                "side": r["side"],
                "entries": json.loads(r["entries"]),
                "savedAt": r["saved_at"],
            }
            for r in team_rows
        ],
        "battleHistory": history,
    }


def _normalize_username(username: str) -> str:
    return username.strip().lower()


def _trim_entries(entries: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return entries[: _MAX_TEAM_ENTRIES]


def _cap_and_return(
    user_id: str, conn: sqlite3.Connection, table: str, limit: int, order_col: str = "saved_at"
) -> Dict[str, Any]:
    """Delete oldest rows beyond ``limit`` for ``table``, then return the profile."""
    conn.execute(
        f"DELETE FROM {table} WHERE user_id = ? AND rowid NOT IN ("
        f"SELECT rowid FROM {table} WHERE user_id = ? ORDER BY {order_col} DESC, rowid DESC LIMIT ?"
        ")",
        (user_id, user_id, limit),
    )
    conn.commit()
    return _profile_dict(user_id, conn)


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------
def _serialize_bounded(obj: Any, max_bytes: int, label: str) -> str:
    encoded = json.dumps(obj, separators=(",", ":"))
    if len(encoded.encode("utf-8")) > max_bytes:
        raise AccountError(
            "PAYLOAD_TOO_LARGE",
            f"{label} exceeds the {max_bytes}-byte storage limit.",
        )
    return encoded


def _validate_password_policy(password: str, username: Optional[str] = None) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise AccountError(
            "PASSWORD_TOO_SHORT",
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters.",
        )
    if len(password) > MAX_PASSWORD_LENGTH:
        raise AccountError(
            "PASSWORD_TOO_LONG",
            f"Password must be at most {MAX_PASSWORD_LENGTH} characters.",
        )
    lowered = password.strip().lower()
    if not lowered:
        raise AccountError("WEAK_PASSWORD", "Password cannot be only whitespace.")
    if username and lowered == username.strip().lower():
        raise AccountError("WEAK_PASSWORD", "Password cannot be the same as your username.")
    if lowered in _COMMON_WEAK_PASSWORDS or len(set(password)) < 3:
        raise AccountError(
            "WEAK_PASSWORD",
            "Password is too common or repetitive; choose a stronger passphrase.",
        )
    has_lower = any("a" <= ch <= "z" for ch in password)
    has_upper = any("A" <= ch <= "Z" for ch in password)
    has_digit = any(ch.isdigit() for ch in password)
    has_symbol = any(not ch.isalnum() and not ch.isspace() for ch in password)
    has_letter = has_lower or has_upper or any(ch.isalpha() for ch in password)
    classes = sum((has_lower, has_upper, has_digit, has_symbol))
    if not has_letter or classes < 2:
        raise AccountError(
            "WEAK_PASSWORD",
            "Password must include letters plus at least one number, symbol, or uppercase/lowercase mix.",
        )


def register(username: str, password: str, display_name: Optional[str]) -> str:
    """Create an account and return its id (raises AccountError on failure)."""
    key = _normalize_username(username)
    if len(key) < 2:
        raise AccountError("USERNAME_TOO_SHORT", "Username must be at least 2 characters.")
    if not _USERNAME_RE.fullmatch(key):
        raise AccountError(
            "INVALID_USERNAME",
            "Username must be 2–24 characters using letters, numbers, '.', '_' or '-'.",
        )
    _validate_password_policy(password, username=key)
    with _lock:
        conn = _connect()
        try:
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (key,)).fetchone():
                raise AccountError("USERNAME_EXISTS", "Username already exists.")
            user_id = str(uuid.uuid4())
            salt = new_salt()
            name = (display_name or "").strip()[:_MAX_DISPLAY_NAME] or key
            conn.execute(
                "INSERT INTO users (id, username, display_name, salt, password_hash, token_version, created_at) "
                "VALUES (?, ?, ?, ?, ?, 1, ?)",
                (user_id, key, name, salt, hash_password(password, salt), int(time.time() * 1000)),
            )
            conn.commit()
            return user_id
        finally:
            conn.close()


def authenticate_with_version(username: str, password: str) -> Tuple[str, int]:
    """Verify credentials and return ``(user_id, token_version)``."""
    key = _normalize_username(username)
    if len(password) > MAX_PASSWORD_LENGTH:
        raise AccountError("INCORRECT_PASSWORD", "Incorrect password.")
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM users WHERE username = ?", (key,)).fetchone()
            if row is None:
                # Constant-work PBKDF2 to eliminate user-existence timing leak.
                dummy_verify(password)
                raise AccountError("ACCOUNT_NOT_FOUND", "Account not found.")
            if not verify_password(password, row["salt"], row["password_hash"]):
                raise AccountError("INCORRECT_PASSWORD", "Incorrect password.")
            if is_legacy_hash(password, row["salt"], row["password_hash"]):
                new_s = new_salt()
                conn.execute(
                    "UPDATE users SET salt = ?, password_hash = ? WHERE id = ?",
                    (new_s, hash_password(password, new_s), row["id"]),
                )
                conn.commit()
            tv = int(row["token_version"]) if "token_version" in row.keys() else 1
            return (row["id"], tv)
        finally:
            conn.close()


def authenticate(username: str, password: str) -> str:
    """Verify credentials and return the user id (raises AccountError on failure)."""
    user_id, _ = authenticate_with_version(username, password)
    return user_id


def get_token_version(user_id: str) -> Optional[int]:
    """Return active ``token_version`` for ``user_id`` or ``None`` if deleted."""
    with _lock:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT token_version FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            return int(row["token_version"]) if row is not None else None
        finally:
            conn.close()


def bump_token_version(user_id: str) -> int:
    """Increment ``token_version`` to immediately revoke all prior JWTs."""
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            conn.execute(
                "UPDATE users SET token_version = token_version + 1 WHERE id = ?",
                (user_id,),
            )
            conn.commit()
            row = conn.execute(
                "SELECT token_version FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            return int(row["token_version"])
        finally:
            conn.close()


def change_password(user_id: str, current_password: str, new_password: str) -> int:
    """Rotate password hash/salt and bump ``token_version`` (revoking prior tokens)."""
    _validate_password_policy(new_password)
    if current_password == new_password:
        raise AccountError(
            "SAME_PASSWORD",
            "New password must be different from your current password.",
        )
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if row is None:
                raise AccountError("ACCOUNT_NOT_FOUND", "Account not found.")
            _validate_password_policy(new_password, username=row["username"])
            if not verify_password(current_password, row["salt"], row["password_hash"]):
                raise AccountError("INCORRECT_PASSWORD", "Current password is incorrect.")
            fresh_salt = new_salt()
            fresh_hash = hash_password(new_password, fresh_salt)
            conn.execute(
                "UPDATE users SET salt = ?, password_hash = ?, token_version = token_version + 1 "
                "WHERE id = ?",
                (fresh_salt, fresh_hash, user_id),
            )
            conn.commit()
            updated = conn.execute(
                "SELECT token_version FROM users WHERE id = ?", (user_id,)
            ).fetchone()
            return int(updated["token_version"])
        finally:
            conn.close()


def delete_account(user_id: str, password: str) -> None:
    """Verify password and permanently delete the account + cascading data."""
    with _lock:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if row is None:
                raise AccountError("ACCOUNT_NOT_FOUND", "Account not found.")
            if not verify_password(password, row["salt"], row["password_hash"]):
                raise AccountError("INCORRECT_PASSWORD", "Incorrect password.")
            conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
            conn.commit()
        finally:
            conn.close()


def user_exists(user_id: str) -> bool:
    with _lock:
        conn = _connect()
        try:
            return conn.execute("SELECT 1 FROM users WHERE id = ?", (user_id,)).fetchone() is not None
        finally:
            conn.close()


def get_profile(user_id: str) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            return _profile_dict(user_id, conn)
        finally:
            conn.close()


def update_profile(user_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if user is None:
                raise AccountError("ACCOUNT_NOT_FOUND", "Account not found.")

            if "displayName" in patch and patch["displayName"] is not None:
                name = str(patch["displayName"]).strip()
                if name:
                    conn.execute(
                        "UPDATE users SET display_name = ? WHERE id = ?",
                        (name[:_MAX_DISPLAY_NAME], user_id),
                    )
            if "bio" in patch and patch["bio"] is not None:
                conn.execute(
                    "UPDATE users SET bio = ? WHERE id = ?",
                    (str(patch["bio"]).strip()[:_MAX_BIO], user_id),
                )
            for field, column in (
                ("avatarSpecies", "avatar_species"),
                ("bannerColor", "banner_color"),
                ("favoriteType", "favorite_type"),
                ("equippedTitle", "equipped_title"),
                ("preferredLanguage", "preferred_language"),
            ):
                if field in patch and patch[field] is not None:
                    val = patch[field]
                    if field == "preferredLanguage" and val not in ("en", "zh"):
                        continue
                    conn.execute(
                        f"UPDATE users SET {column} = ? WHERE id = ?",
                        (val, user_id),
                    )
            conn.commit()
            return _profile_dict(user_id, conn)
        finally:
            conn.close()


def add_pokemon(user_id: str, label: str, pokemon: Dict[str, Any], side: str) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            record_id = str(uuid.uuid4())
            final_label = label.strip()[:_MAX_DISPLAY_NAME] or str(pokemon.get("name", "Pokémon"))[:_MAX_DISPLAY_NAME]
            serialized_mon = _serialize_bounded(pokemon, _MAX_POKEMON_JSON_BYTES, "Saved Pokémon payload")
            conn.execute(
                "INSERT INTO saved_pokemon (id, user_id, label, side, pokemon, saved_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (record_id, user_id, final_label, side, serialized_mon, int(time.time() * 1000)),
            )
            return _cap_and_return(user_id, conn, "saved_pokemon", _MAX_SAVED_POKEMON)
        finally:
            conn.close()


def delete_pokemon(user_id: str, pokemon_id: str) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            conn.execute(
                "DELETE FROM saved_pokemon WHERE id = ? AND user_id = ?", (pokemon_id, user_id)
            )
            conn.commit()
            return _profile_dict(user_id, conn)
        finally:
            conn.close()


def add_team(user_id: str, name: str, entries: List[Dict[str, Any]], side: str) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            record_id = str(uuid.uuid4())
            final_name = name.strip()[:_MAX_TEAM_NAME] or f"{side} team ({len(entries)})"
            serialized_entries = _serialize_bounded(
                _trim_entries(entries), _MAX_TEAM_JSON_BYTES, "Saved team payload"
            )
            conn.execute(
                "INSERT INTO saved_teams (id, user_id, name, side, entries, saved_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (record_id, user_id, final_name, side, serialized_entries, int(time.time() * 1000)),
            )
            return _cap_and_return(user_id, conn, "saved_teams", _MAX_SAVED_TEAMS)
        finally:
            conn.close()


def update_team(user_id: str, team_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            row = conn.execute(
                "SELECT * FROM saved_teams WHERE id = ? AND user_id = ?", (team_id, user_id)
            ).fetchone()
            if row is None:
                return _profile_dict(user_id, conn)

            next_name = row["name"]
            if patch.get("name") is not None and str(patch["name"]).strip():
                next_name = str(patch["name"]).strip()[:_MAX_TEAM_NAME]
            next_entries = row["entries"]
            if patch.get("entries") is not None:
                next_entries = _serialize_bounded(
                    _trim_entries(patch["entries"]), _MAX_TEAM_JSON_BYTES, "Saved team payload"
                )
            next_side = patch.get("side") if patch.get("side") is not None else row["side"]

            conn.execute(
                "UPDATE saved_teams SET name = ?, side = ?, entries = ?, saved_at = ? "
                "WHERE id = ? AND user_id = ?",
                (next_name, next_side, next_entries, int(time.time() * 1000), team_id, user_id),
            )
            conn.commit()
            return _profile_dict(user_id, conn)
        finally:
            conn.close()


def duplicate_team(user_id: str, team_id: str) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            row = conn.execute(
                "SELECT * FROM saved_teams WHERE id = ? AND user_id = ?", (team_id, user_id)
            ).fetchone()
            if row is None:
                return _profile_dict(user_id, conn)
            entries = json.loads(row["entries"])
            new_entries = [
                {"id": str(uuid.uuid4()), "pokemon": e.get("pokemon")} for e in entries
            ]
            conn.execute(
                "INSERT INTO saved_teams (id, user_id, name, side, entries, saved_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    str(uuid.uuid4()),
                    user_id,
                    f"{row['name']} (Copy)",
                    row["side"],
                    json.dumps(new_entries),
                    int(time.time() * 1000),
                ),
            )
            return _cap_and_return(user_id, conn, "saved_teams", _MAX_SAVED_TEAMS)
        finally:
            conn.close()


def rename_team(user_id: str, team_id: str, name: str) -> Dict[str, Any]:
    return update_team(user_id, team_id, {"name": name})


def delete_team(user_id: str, team_id: str) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            conn.execute("DELETE FROM saved_teams WHERE id = ? AND user_id = ?", (team_id, user_id))
            conn.commit()
            return _profile_dict(user_id, conn)
        finally:
            conn.close()


def add_battle(user_id: str, entry: Dict[str, Any]) -> Dict[str, Any]:
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            record_id = str(uuid.uuid4())
            snapshot = entry.get("summarySnapshot")
            serialized_snapshot = (
                _serialize_bounded(snapshot, _MAX_SNAPSHOT_JSON_BYTES, "Battle summary snapshot")
                if snapshot is not None
                else None
            )
            player_names = [str(n).strip()[:48] for n in (entry.get("playerTeamNames") or [])[:_MAX_TEAM_ENTRIES]]
            opponent_names = [str(n).strip()[:48] for n in (entry.get("opponentTeamNames") or [])[:_MAX_TEAM_ENTRIES]]
            category = entry.get("category") or entry["mode"]
            conn.execute(
                "INSERT INTO battle_history (id, user_id, ended_at, winner, turn_count, mode, category, "
                "ai_difficulty, player_team_names, opponent_team_names, summary_snapshot) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    record_id,
                    user_id,
                    int(entry["endedAt"]),
                    entry["winner"],
                    int(entry["turnCount"]),
                    entry["mode"],
                    category,
                    entry.get("aiDifficulty"),
                    json.dumps(player_names),
                    json.dumps(opponent_names),
                    serialized_snapshot,
                ),
            )
            return _cap_and_return(user_id, conn, "battle_history", _MAX_BATTLE_HISTORY, order_col="ended_at")
        finally:
            conn.close()


def delete_battle(user_id: str, battle_id: str) -> Dict[str, Any]:
    """Delete a local battle record. PvP and Battle Tower records cannot be deleted."""
    with _lock:
        conn = _connect()
        try:
            _ensure_user(conn, user_id)
            row = conn.execute(
                "SELECT mode, category FROM battle_history WHERE id = ? AND user_id = ?",
                (battle_id, user_id),
            ).fetchone()
            if row is None:
                return _profile_dict(user_id, conn)
            category = (row["category"] or row["mode"] or "").lower()
            if category in ("pvp", "tower") or row["mode"] != "local":
                raise AccountError(
                    "BATTLE_DELETE_FORBIDDEN",
                    "Only local battle records can be deleted; PvP and Battle Tower records are permanent.",
                )
            conn.execute(
                "DELETE FROM battle_history WHERE id = ? AND user_id = ?",
                (battle_id, user_id),
            )
            conn.commit()
            return _profile_dict(user_id, conn)
        finally:
            conn.close()


def _ensure_user(conn: sqlite3.Connection, user_id: str) -> None:
    if conn.execute("SELECT 1 FROM users WHERE id = ?", (user_id,)).fetchone() is None:
        raise AccountError("ACCOUNT_NOT_FOUND", "Account not found.")
