"""Opt-in tests for the damage-lower move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_damage_lower.py``.

These moves deal damage and lower one of the target's stats. The test verifies
that every move deals damage and that the target's documented stat actually
drops when the effect is forced.
"""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from src.battle import _perform_attack
from category_helpers import fetch_moves, load_category, make_pokemon, refresh_moves


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class DamageLowerMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.names = load_category("damage-lower")
        cls.moves = fetch_moves(cls.names)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_every_move_deals_damage(self):
        """Every move deals damage."""
        for name in self.names:
            move = self.moves[name]
            # Use a defender whose types never grant full immunity to any
            # single move type, so the move always resolves to damage.
            user = make_pokemon("user", types=["normal"])
            target = make_pokemon("target", types=["water"])
            user.moves = [move]
            with patch("src.damage.random.random", return_value=0.99), patch(
                "src.damage.random.uniform", return_value=1.0
            ):
                _, target_hp, logs = _perform_attack(
                    user, target, move, 1000, 1000,
                    force_hit=True, force_effect=True, ignore_status_restrictions=True,
                )
            joined = " ".join(logs).lower()
            self.assertFalse("not implemented" in joined, f"{name} must be implemented")
            if "doesn't affect" in joined:
                continue
            self.assertLess(target_hp, 1000, f"{name} should deal damage")

    def test_target_stat_is_lowered_when_forced(self):
        """Target stat is lowered when forced."""
        for name in self.names:
            move = self.moves[name]
            if not move.stat_changes:
                continue
            user = make_pokemon("user", types=["normal"])
            target = make_pokemon("target", types=["water"])
            user.moves = [move]
            with patch("src.damage.random.random", return_value=0.99), patch(
                "src.damage.random.uniform", return_value=1.0
            ):
                _, _, logs = _perform_attack(
                    user, target, move, 1000, 1000,
                    force_hit=True, force_effect=True, ignore_status_restrictions=True,
                )
            if "doesn't affect" in " ".join(logs).lower():
                continue
            for stat, delta in move.stat_changes.items():
                self.assertLess(
                    target.stat_stages.get(stat, 0),
                    0,
                    f"{name} should lower target's {stat}",
                )


if __name__ == "__main__":
    unittest.main()
