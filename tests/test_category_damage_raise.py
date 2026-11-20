"""Opt-in tests for the damage-raise move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_damage_raise.py``.

These moves deal damage and change the user's stats (some raise, some lower as
a recoil-like penalty, e.g. Close Combat). The test verifies that every move
deals damage and that the documented stat change is applied when forced.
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
class DamageRaiseMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.names = load_category("damage-raise")
        cls.moves = fetch_moves(cls.names)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_every_move_deals_damage(self):
        """Every move deals damage."""
        for name in self.names:
            move = self.moves[name]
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

    def test_user_stat_change_is_applied_when_forced(self):
        """User stat change is applied when forced."""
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
                if move.stat_change_target == "target":
                    # Some moves (e.g. Clangorous Soulblaze) change the target.
                    applied = target.stat_stages.get(stat, 0)
                else:
                    applied = user.stat_stages.get(stat, 0)
                self.assertNotEqual(
                    applied, 0,
                    f"{name} should change stat {stat} (delta {delta})",
                )


if __name__ == "__main__":
    unittest.main()
