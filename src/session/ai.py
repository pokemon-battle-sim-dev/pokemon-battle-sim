"""Opponent action selection (battle AI), independent of Streamlit.

The opponent's "AI" was previously a UI helper in ``battle_screen.py``. Moving
it here lets ``BattleSession`` choose the opponent's move without touching the
UI, and makes the choice deterministic when a seeded ``random.Random`` is
injected.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import random
from typing import List, Optional

from src.models import PokemonBattleData


def choose_opponent_move(opponent: PokemonBattleData, rng=None):
    """Choose a move the opponent can currently use.

    Prefers a random move with PP remaining. Falls back to the first move
    (whose 0 PP the engine treats as Struggle) when every move is depleted.
    Raises ``ValueError`` when the opponent has no moves at all.

    ``rng`` defaults to the process ``random`` module; pass a ``random.Random``
    instance for deterministic, per-session behaviour.
    """
    rng = rng if rng is not None else random
    usable_moves = [move for move in opponent.moves if move.current_pp > 0]
    if usable_moves:
        return rng.choice(usable_moves)
    if not opponent.moves:
        raise ValueError(f"{opponent.name} has no moves available.")
    # The battle engine is expected to handle Struggle when PP is exhausted.
    return opponent.moves[0]


def next_alive_index(hps: List[int], current: int) -> int:
    """Return the first party slot with HP remaining, excluding ``current``."""
    for index, hp in enumerate(hps):
        if index != current and hp > 0:
            return index
    return current
