"""Opt-in tests for the net-good-stats (stat-change) move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_net_good_stats.py``.

Despite the category name, these moves change stats in either direction: some
raise the user's stats (Swords Dance), some lower the target's (Growl). The
test verifies that each move's documented stat change is applied when forced.
"""

from __future__ import annotations

import os
import unittest

from src.battle import _perform_attack
from category_helpers import fetch_moves, load_category, make_pokemon, refresh_moves


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class NetGoodStatsMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.names = load_category("net-good-stats")
        cls.moves = fetch_moves(cls.names)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_every_move_executes_cleanly(self):
        """Every move executes cleanly."""
        for name in self.names:
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, logs = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertFalse(
                "not implemented" in " ".join(logs).lower(),
                f"{name} must be implemented",
            )

    def test_stat_changes_are_applied_when_forced(self):
        """Stat changes are applied when forced."""
        for name in self.names:
            move = self.moves[name]
            if not move.stat_changes:
                continue
            # Geomancy is a charge move; its first turn only charges.
            if move.is_charge_move:
                continue
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            for stat, delta in move.stat_changes.items():
                if move.stat_change_target == "target":
                    # Moves that target the opponent/ally (Growl, Charm, Coaching).
                    applied = target.stat_stages.get(stat, 0)
                else:
                    applied = user.stat_stages.get(stat, 0)
                self.assertNotEqual(
                    applied, 0,
                    f"{name} should change stat {stat} (delta {delta})",
                )


if __name__ == "__main__":
    unittest.main()
