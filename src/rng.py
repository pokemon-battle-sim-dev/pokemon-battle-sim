"""Scoped, thread-safe RNG injection for the battle engine.

The battle engine modules (``src.battle``, ``src.effects``, ``src.damage``)
resolve their random numbers through ``get_rng()``, which reads a
:mod:`contextvars` variable. By default it returns the standard ``random``
module, so behaviour is unchanged when no scope is active (all existing tests
and the fast path stay identical).

A ``BattleSession`` supplies its own ``random.Random`` instance through
``rng_scope``, which installs it into the context variable for the duration of
a single turn's execution and resets it afterwards. Because context variables
are context- and thread-local, two sessions running in different threads (a
future FastAPI thread pool) can never leak randomness into each other.

Why a context variable instead of explicit parameter threading?

    The engine's random calls sit ~30 functions deep (``execute_turn`` ->
    ``_perform_attack`` -> ``_perform_special_status_move`` -> ``calculate_damage``
    / ``accuracy_check`` / ``maybe_apply_ailment`` / ...). Threading an ``rng``
    parameter through every one of those call sites is a large, high-risk diff.
    A context variable reaches them all with zero signature changes.

Why a ``RngProxy`` instead of ``import random``?

    Roughly 100 existing tests patch ``src.<mod>.random.<method>`` directly.
    The proxy keeps ``random.choice(...)`` as valid, patchable module-level
    syntax while the *actual* RNG is resolved through ``get_rng()`` at call
    time. ``unittest.mock.patch`` sets the mock via ``setattr`` (lands in the
    proxy's ``__dict__``) and restores it via ``delattr``, after which the
    proxy resumes delegating to ``get_rng()`` — so patching still works.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import contextvars
import random as _stdlib

# The default is the standard ``random`` *module*, which exposes the same
# ``randint`` / ``choice`` / ``choices`` / ``uniform`` / ``random`` interface
# as a ``random.Random`` instance.
_current_rng: contextvars.ContextVar = contextvars.ContextVar(
    "battle_session_rng", default=None
)


def get_rng():
    """Return the RNG active for the current execution context."""
    rng = _current_rng.get()
    return rng if rng is not None else _stdlib


class RngProxy:
    """Delegates attribute access to the context-resolved RNG.

    Installed as the module-level ``random`` name in each engine module so the
    existing ``random.<method>(...)`` calls — and the tests that patch them —
    keep working while the RNG comes from the active context.
    """

    def __getattr__(self, name):
        # Avoid recursing on dunder lookups (copy/pickle/repr) — the proxy has
        # no dunders of its own.
        """Delegate attribute access to the context-resolved RNG."""
        if name.startswith("__"):
            raise AttributeError(name)
        return getattr(get_rng(), name)


class rng_scope:
    """Run the enclosed code with ``rng`` as the active random generator."""

    __slots__ = ("_rng", "_token")

    def __init__(self, rng):
        """Store the RNG to install while the scope is active."""
        self._rng = rng
        self._token = None

    def __enter__(self):
        """Install ``rng`` as the active RNG and return it."""
        self._token = _current_rng.set(self._rng)
        return self._rng

    def __exit__(self, exc_type, exc, tb):
        """Restore the previously active RNG."""
        _current_rng.reset(self._token)
        return False
