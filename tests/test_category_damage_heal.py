"""Opt-in tests for the damage-heal (draining) move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_damage_heal.py``.
"""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from src.battle import _perform_attack
from category_helpers import fetch_moves, make_pokemon, refresh_moves

DRAIN_MOVES = [
    "absorb", "bouncy-bubble", "drain-punch", "draining-kiss", "dream-eater",
    "giga-drain", "horn-leech", "leech-life", "mega-drain", "oblivion-wing",
    "parabolic-charge",
]

# Official drain ratios: most heal half, draining-kiss and oblivion-wing heal 75%.
THREE_QUARTER_DRAINS = {"draining-kiss", "oblivion-wing"}


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class DamageHealMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.moves = fetch_moves(DRAIN_MOVES)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_each_drain_move_deals_damage(self):
        """Each drain move deals damage."""
        for name, move in self.moves.items():
            user = make_pokemon("user")
            target = make_pokemon("target", types=["grass"])  # grass takes neutral from most
            user.moves = [move]
            with patch("src.damage.random.random", return_value=0.99), patch(
                "src.damage.random.uniform", return_value=1.0
            ):
                _, target_hp, _ = _perform_attack(
                    user, target, move, 1000, 1000,
                    force_hit=True, force_effect=True, ignore_status_restrictions=True,
                )
            self.assertLess(target_hp, 1000, f"{name} should deal damage")

    def test_dream_eater_requires_sleeping_target(self):
        # Dream Eater only works on a sleeping target; this is documented behavior.
        """Dream eater requires sleeping target."""
        move = self.moves["dream-eater"]
        user = make_pokemon("user")
        target = make_pokemon("target", status="sleep")
        user.moves = [move]
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, target_hp, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
        self.assertLess(target_hp, 1000, "Dream Eater should deal damage to a sleeping target")

    def test_each_drain_move_heals_the_user(self):
        """Every draining move must restore HP to the user, not just damage.

        Start the user at half HP so the heal is observable; assert the user
        gains HP in proportion to the damage dealt (50% or 75%).
        """
        for name, move in self.moves.items():
            user = make_pokemon("user", hp=1000, attack=100, sp_attack=100)
            # grass/water targets keep every drain type at least neutral.
            target = make_pokemon("target", types=["water"])
            user.moves = [move]
            with patch("src.damage.random.random", return_value=0.99), patch(
                "src.damage.random.uniform", return_value=1.0
            ):
                user_hp, target_hp, logs = _perform_attack(
                    user, target, move, 500, 1000,
                    force_hit=True, force_effect=True, ignore_status_restrictions=True,
                )
            damage = 1000 - target_hp
            self.assertGreater(damage, 0, f"{name} should deal damage")
            healed = user_hp - 500
            self.assertGreater(healed, 0, f"{name} should heal the user")
            expected_ratio = 0.75 if name in THREE_QUARTER_DRAINS else 0.5
            # int() flooring means the healed amount is within 1 HP of the ratio.
            self.assertAlmostEqual(
                healed, int(damage * expected_ratio), delta=1,
                msg=f"{name} should heal ~{int(expected_ratio * 100)}% of damage dealt",
            )
            joined = " ".join(logs).lower()
            self.assertIn("drained", joined, f"{name} should log a drain message")

    def test_drain_is_blocked_by_heal_block(self):
        """Drain is blocked by heal block."""
        move = self.moves["absorb"]
        user = make_pokemon("user", hp=1000)
        target = make_pokemon("target", types=["water"])
        user.moves = [move]
        user.volatile_statuses["heal-block"] = 3
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            user_hp, target_hp, _ = _perform_attack(
                user, target, move, 500, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
        self.assertLess(target_hp, 1000, "Absorb should still deal damage")
        self.assertEqual(user_hp, 500, "Heal Block should prevent Absorb from healing")


if __name__ == "__main__":
    unittest.main()
