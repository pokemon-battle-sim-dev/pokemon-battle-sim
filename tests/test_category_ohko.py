"""Opt-in tests for the one-hit-KO (ohko) move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_ohko.py``.
"""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from src.battle import _perform_attack
from category_helpers import fetch_moves, make_pokemon, refresh_moves

OHKO_MOVES = ["fissure", "guillotine", "horn-drill", "sheer-cold"]


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class OHKOMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.moves = fetch_moves(OHKO_MOVES)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_each_ohko_move_faints_an_equal_or_lower_level_target(self):
        """Each OHKO move faints an equal or lower level target."""
        for name, move in self.moves.items():
            user = make_pokemon("user", level=50)
            target = make_pokemon("target", level=50, hp=10000)
            user.moves = [move]
            _, target_hp, logs = _perform_attack(
                user, target, move, 10000, 10000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertEqual(target_hp, 0, f"{name} should KO an equal-level target")
            self.assertTrue(
                any("damage" in line for line in logs),
                f"{name} should report damage in its log",
            )

    def test_ohko_fails_against_higher_level_target(self):
        """OHKO fails against higher level target."""
        for name, move in self.moves.items():
            user = make_pokemon("user", level=50)
            target = make_pokemon("target", level=60, hp=10000)
            user.moves = [move]
            _, target_hp, logs = _perform_attack(
                user, target, move, 10000, 10000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertEqual(
                target_hp, 10000,
                f"{name} should fail against a higher-level target",
            )
            self.assertTrue(any("fail" in line for line in logs), f"{name} should report failure")


if __name__ == "__main__":
    unittest.main()
