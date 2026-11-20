"""Opt-in tests for the heal move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_heal.py``.
"""

from __future__ import annotations

import os
import unittest

from src.battle import _perform_attack
from category_helpers import fetch_moves, make_pokemon, refresh_moves

HEAL_MOVES = [
    "floral-healing", "heal-order", "heal-pulse", "life-dew", "milk-drink",
    "moonlight", "morning-sun", "recover", "roost", "shore-up", "slack-off",
    "soft-boiled", "swallow", "synthesis",
]

# Moves that heal the user directly (most). The remainder heal the target or
# require prior setup (Swallow needs a Stockpile).
SELF_HEAL_MOVES = [
    "heal-order", "milk-drink", "moonlight", "morning-sun", "recover",
    "roost", "shore-up", "slack-off", "soft-boiled", "synthesis",
]


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class HealMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.moves = fetch_moves(HEAL_MOVES)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_self_healing_moves_restore_hp(self):
        """Self healing moves restore HP."""
        for name in SELF_HEAL_MOVES:
            move = self.moves[name]
            user = make_pokemon("user", hp=1000)
            user.moves = [move]
            target = make_pokemon("target")
            user_hp, _, logs = _perform_attack(
                user, target, move, 400, 1000,  # start at 400 HP
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertGreater(user_hp, 400, f"{name} should restore HP")
            self.assertFalse(
                any("not implemented" in line for line in logs),
                f"{name} should not report unimplemented",
            )

    def test_floral_healing_heals_target(self):
        """Floral healing heals target."""
        move = self.moves["floral-healing"]
        user = make_pokemon("user")
        user.moves = [move]
        target = make_pokemon("target", hp=1000)
        _, target_hp, _ = _perform_attack(
            user, target, move, 1000, 300,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
        )
        self.assertGreater(target_hp, 300, "floral-healing should heal the target")

    def test_heal_pulse_heals_target(self):
        """Heal pulse heals target."""
        move = self.moves["heal-pulse"]
        user = make_pokemon("user")
        user.moves = [move]
        target = make_pokemon("target", hp=1000)
        _, target_hp, _ = _perform_attack(
            user, target, move, 1000, 300,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
        )
        self.assertGreater(target_hp, 300, "heal-pulse should heal the target")


if __name__ == "__main__":
    unittest.main()
