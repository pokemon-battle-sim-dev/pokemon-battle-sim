"""BattleSessionFactory — create and restore battle sessions with dependencies.

The factory owns the *shared read-only* static data a battle needs (the
Metronome move catalog) and an optional RNG factory. Per-battle mutable state
(HP / PP / status / RNG / recorder / log) is either created fresh by
:meth:`create` or rebuilt by :meth:`restore` from ``BattleSession.to_dict``.

Dependency classification (single source of truth):

    +---------------------------+----------------------------------------+
    | Dependency                | Management                             |
    +---------------------------+----------------------------------------+
    | HP / PP / status / stages | per battle (owned by the session)      |
    | RNG                       | per battle (created or restored)       |
    | EventRecorder             | per turn (context-scoped, not injected)|
    | battle log / events       | per battle (owned by the session)      |
    | Metronome move catalog    | shared read-only, injected on restore  |
    +---------------------------+----------------------------------------+

Only the Metronome catalog is re-injected on restore — it is the one dependency
``BattleSession.from_dict`` deliberately drops (see its docstring), because it
is static read-only data that should come from the host, not from battle state.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import random
from typing import Callable, Dict, List, Optional

from src.models import Move
from src.session.battle_session import BattleSession


class BattleSessionFactory:
    """Create and restore :class:`BattleSession` instances with their dependencies."""

    def __init__(
        self,
        *,
        metronome_catalog: Optional[Dict[str, Move]] = None,
        rng_factory: Optional[Callable[[], random.Random]] = None,
    ):
        """Store the shared Metronome catalog and RNG factory."""
        self._metronome_catalog = metronome_catalog
        self._rng_factory = rng_factory or (lambda: random.Random())

    # -- public API ----------------------------------------------------------
    def create(
        self,
        player_team: List[Dict],
        opponent_team: List[Dict],
        *,
        mode: str = "normal",
        rng: Optional[random.Random] = None,
    ) -> BattleSession:
        """Create and initialize a brand-new battle session."""
        session = BattleSession(
            player_team,
            opponent_team,
            mode=mode,
            rng=rng if rng is not None else self._rng_factory(),
            metronome_catalog=self._metronome_catalog,
        )
        session.initialize()
        return session

    def restore(self, data: dict) -> BattleSession:
        """Rebuild a session from ``BattleSession.to_dict`` output.

        Re-injects the shared read-only Metronome catalog that
        ``from_dict`` cannot restore on its own, so Metronome keeps working
        after a restore.
        """
        session = BattleSession.from_dict(data)
        self._inject_metronome_catalog(session)
        return session

    # -- internals -----------------------------------------------------------
    def _inject_metronome_catalog(self, session: BattleSession) -> None:
        # The catalog is a shared read-only dependency. Storing it on the
        # session is enough: Metronome now reads the session's own catalog via
        # an explicit parameter, so no process-global re-pointing is needed.
        """Attach the shared Metronome catalog to a restored session."""
        session._metronome_catalog = self._metronome_catalog
