"""BattleSessionManager — session registry with per-session locking.

Responsibilities:

* Create a ``BattleSession`` (via the existing ``BattleSessionFactory``) and
  register it under a unique ``battle_id`` (a UUID — never a team/pokémon name
  or an array index).
* Look up a session / its lock by ``battle_id`` (raising ``UnknownBattleError``
  when absent, which the HTTP layer maps to 404).
* Serialize all writes (and reads) to a single session through one
  ``asyncio.Lock`` per battle, so concurrent requests on the same battle can
  never interleave. Different battles use different locks and run in parallel.
* Persist PvP battles in SQLite after every state-changing request and lazily
  restore them (with their seat mapping) after a process restart. AI battles
  and hand-written fake factories used by unit tests stay in memory only.
* Delete a session and its lock safely.

The manager is a thin coordinator: it never computes damage, deducts PP,
mutates HP, or decides a winner — all of that stays in ``BattleSession``.
"""

from __future__ import annotations

import asyncio
import logging
import threading
import time
import uuid
from typing import Any, Dict, List, Optional

from src.server import pvp_db
from src.session import BattleSession, BattleSessionFactory

logger = logging.getLogger(__name__)


class UnknownBattleError(KeyError):
    """Raised when a ``battle_id`` is not registered in the manager."""

    def __init__(self, battle_id: str):
        """Store the offending ``battle_id``."""
        super().__init__(battle_id)
        self.battle_id = battle_id


class BattleSessionManager:
    """Own the registry and per-battle locks for live sessions."""

    def __init__(
        self,
        factory: Optional[BattleSessionFactory] = None,
        *,
        max_ai_sessions: int = 512,
        idle_ttl_seconds: float = 3600.0,
    ):
        """Create the registry with an optional factory."""
        self._factory = factory if factory is not None else BattleSessionFactory()
        self._sessions: Dict[str, BattleSession] = {}
        self._locks: Dict[str, asyncio.Lock] = {}
        self._participants: Dict[str, Dict[str, str]] = {}
        self._last_accessed: Dict[str, float] = {}
        self._max_ai_sessions = max(16, int(max_ai_sessions))
        self._idle_ttl_seconds = max(60.0, float(idle_ttl_seconds))
        self._hydrate_lock = threading.Lock()
        # Persistence is enabled only for the real factory: tests inject fake
        # factories/sessions that have no to_dict/restore support.
        self._persist = isinstance(self._factory, BattleSessionFactory)

    def _prune_ai_sessions(self, now: float) -> None:
        """Evict expired or excess non-PvP battles to keep RAM bounded."""
        ai_ids = [bid for bid in self._sessions if bid not in self._participants]
        for bid in ai_ids:
            last = self._last_accessed.get(bid, now)
            if now - last > self._idle_ttl_seconds:
                self._sessions.pop(bid, None)
                self._locks.pop(bid, None)
                self._last_accessed.pop(bid, None)
        remaining = [bid for bid in self._sessions if bid not in self._participants]
        if len(remaining) >= self._max_ai_sessions:
            remaining.sort(key=lambda bid: self._last_accessed.get(bid, 0.0))
            to_drop = len(remaining) - self._max_ai_sessions + 1
            for bid in remaining[:to_drop]:
                self._sessions.pop(bid, None)
                self._locks.pop(bid, None)
                self._last_accessed.pop(bid, None)

    @property
    def factory(self) -> BattleSessionFactory:
        """The factory used to create new sessions."""
        return self._factory

    # -- creation ------------------------------------------------------------
    def create_session(
        self,
        player_team: List[Dict],
        opponent_team: List[Dict],
        *,
        mode: str = "normal",
        lang: str = "en",
        participants: Optional[Dict[str, str]] = None,
    ) -> str:
        """Create + initialize a battle, register it, and return its battle_id.

        ``participants`` maps the canonical seats to user ids
        (``{"player": host_id, "opponent": guest_id}``). It is required for
        persisted PvP battles and ignored for AI battles.
        """
        now = time.monotonic()
        if participants is None:
            self._prune_ai_sessions(now)
        battle_id = str(uuid.uuid4())
        session = self._factory.create(player_team, opponent_team, mode=mode, lang=lang)
        self._sessions[battle_id] = session
        self._locks[battle_id] = asyncio.Lock()
        self._last_accessed[battle_id] = now
        if getattr(session, "is_pvp", False) and participants is not None:
            self._participants[battle_id] = {
                "player": str(participants["player"]),
                "opponent": str(participants["opponent"]),
            }
            self.save_session(battle_id)
        return battle_id

    # -- lazy hydration ------------------------------------------------------
    def _hydrate(self, battle_id: str) -> None:
        """Restore a persisted PvP battle into memory if it is not loaded yet."""
        if not self._persist:
            return
        if battle_id in self._sessions:
            return
        with self._hydrate_lock:
            if battle_id in self._sessions:
                return
            try:
                row = pvp_db.load_battle(battle_id)
            except Exception:  # pragma: no cover - storage failure is logged, not fatal
                logger.exception("Failed to load persisted PvP battle %s", battle_id)
                return
            if row is None:
                return
            try:
                session = self._factory.restore(row["session_state"])
            except Exception:  # pragma: no cover - corrupt payload behaves like unknown
                logger.exception("Failed to restore persisted PvP battle %s", battle_id)
                return
            self._sessions[battle_id] = session
            self._locks[battle_id] = asyncio.Lock()
            self._participants[battle_id] = {
                "player": row["host_user_id"],
                "opponent": row["guest_user_id"],
            }

    # -- lookup --------------------------------------------------------------
    def get_session(self, battle_id: str) -> BattleSession:
        """Return the session registered under ``battle_id`` (raises if absent)."""
        self._hydrate(battle_id)
        session = self._sessions.get(battle_id)
        if session is None:
            raise UnknownBattleError(battle_id)
        self._last_accessed[battle_id] = time.monotonic()
        return session

    def get_lock(self, battle_id: str) -> asyncio.Lock:
        """Return the per-battle lock (raises if absent)."""
        self._hydrate(battle_id)
        lock = self._locks.get(battle_id)
        if lock is None:
            raise UnknownBattleError(battle_id)
        self._last_accessed[battle_id] = time.monotonic()
        return lock

    def has_session(self, battle_id: str) -> bool:
        """Return True when ``battle_id`` is registered."""
        return battle_id in self._sessions

    def get_participants(self, battle_id: str) -> Optional[Dict[str, str]]:
        """Return ``{"player": host_id, "opponent": guest_id}`` for PvP battles.

        Returns ``None`` for AI battles, unknown battles, and fake sessions.
        """
        self._hydrate(battle_id)
        participants = self._participants.get(battle_id)
        return dict(participants) if participants is not None else None

    def seat_for_user(self, battle_id: str, user_id: str) -> Optional[str]:
        """Return the seat (``"player"`` or ``"opponent"``) owned by ``user_id``."""
        participants = self.get_participants(battle_id)
        if participants is None:
            return None
        if participants.get("player") == user_id:
            return "player"
        if participants.get("opponent") == user_id:
            return "opponent"
        return None

    # -- persistence ---------------------------------------------------------
    def save_session(self, battle_id: str) -> None:
        """Persist the current state of a PvP battle (no-op for AI/fake battles)."""
        if not self._persist:
            return
        session = self._sessions.get(battle_id)
        participants = self._participants.get(battle_id)
        if session is None or participants is None or not getattr(session, "is_pvp", False):
            return
        pvp_db.save_battle(
            battle_id,
            participants["player"],
            participants["opponent"],
            session.to_dict(),
        )

    # -- deletion ------------------------------------------------------------
    async def delete_session(self, battle_id: str) -> None:
        """Remove a session and its lock.

        Acquires the battle's own lock first, so removal never races with an
        in-flight request still holding (or about to hold) that lock. The lock
        object is only dropped from the registry after no one holds it.
        """
        lock = self.get_lock(battle_id)  # raises UnknownBattleError -> 404
        async with lock:
            self._sessions.pop(battle_id, None)
            self._locks.pop(battle_id, None)
            self._participants.pop(battle_id, None)
            self._last_accessed.pop(battle_id, None)
            if self._persist:
                try:
                    pvp_db.delete_battle(battle_id)
                except Exception:  # pragma: no cover - deletion should still succeed
                    logger.exception("Failed to delete persisted PvP battle %s", battle_id)

    # -- introspection (tests / debugging) -----------------------------------
    def list_battle_ids(self) -> List[str]:
        """Return all registered battle ids."""
        return list(self._sessions.keys())


__all__ = ["BattleSessionManager", "UnknownBattleError"]
