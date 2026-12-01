"""BattleSessionManager — in-memory session registry with per-session locking.

Responsibilities:

* Create a ``BattleSession`` (via the existing ``BattleSessionFactory``) and
  register it under a unique ``battle_id`` (a UUID — never a team/pokémon name
  or an array index).
* Look up a session / its lock by ``battle_id`` (raising ``UnknownBattleError``
  when absent, which the HTTP layer maps to 404).
* Serialize all writes (and reads) to a single session through one
  ``asyncio.Lock`` per battle, so concurrent requests on the same battle can
  never interleave. Different battles use different locks and run in parallel.
* Delete a session and its lock safely.

Prototype limitations (documented on purpose):

* Sessions are stored **in memory only** and are lost on restart.
* No database, no Redis, no disk persistence, no automatic expiry.

The manager is a thin coordinator: it never computes damage, deducts PP,
mutates HP, or decides a winner — all of that stays in ``BattleSession``.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Dict, List, Optional

from src.session import BattleSession, BattleSessionFactory


class UnknownBattleError(KeyError):
    """Raised when a ``battle_id`` is not registered in the manager."""

    def __init__(self, battle_id: str):
        """Store the offending ``battle_id``."""
        super().__init__(battle_id)
        self.battle_id = battle_id


class BattleSessionManager:
    """Own the registry and per-battle locks for live sessions."""

    def __init__(self, factory: Optional[BattleSessionFactory] = None):
        """Create the registry with an optional factory."""
        self._factory = factory if factory is not None else BattleSessionFactory()
        self._sessions: Dict[str, BattleSession] = {}
        self._locks: Dict[str, asyncio.Lock] = {}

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
    ) -> str:
        """Create + initialize a battle, register it, and return its battle_id."""
        battle_id = str(uuid.uuid4())
        session = self._factory.create(player_team, opponent_team, mode=mode)
        self._sessions[battle_id] = session
        self._locks[battle_id] = asyncio.Lock()
        return battle_id

    # -- lookup --------------------------------------------------------------
    def get_session(self, battle_id: str) -> BattleSession:
        """Return the session registered under ``battle_id`` (raises if absent)."""
        session = self._sessions.get(battle_id)
        if session is None:
            raise UnknownBattleError(battle_id)
        return session

    def get_lock(self, battle_id: str) -> asyncio.Lock:
        """Return the per-battle lock (raises if absent)."""
        lock = self._locks.get(battle_id)
        if lock is None:
            raise UnknownBattleError(battle_id)
        return lock

    def has_session(self, battle_id: str) -> bool:
        """Return True when ``battle_id`` is registered."""
        return battle_id in self._sessions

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

    # -- introspection (tests / debugging) -----------------------------------
    def list_battle_ids(self) -> List[str]:
        """Return all registered battle ids."""
        return list(self._sessions.keys())
