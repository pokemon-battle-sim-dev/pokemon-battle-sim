"""Opt-in tests for the damage-ailment move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_damage_ailment.py``.

These moves deal damage and can additionally inflict a status ailment. The test
verifies that every move deals damage and executes without an "unimplemented"
fallback. For moves with a known ailment, it also verifies the ailment is
applied when the effect is forced.
"""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from src.battle import _perform_attack
from category_helpers import fetch_moves, load_category, make_pokemon, refresh_moves

# Ailments that map to a persistent status (not a volatile condition).
STATUS_AILMENTS = {
    "burn", "poison", "paralysis", "sleep", "freeze", "confusion",
}


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class DamageAilmentMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.names = load_category("damage-ailment")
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
            if "doesn't affect" in joined or "began charging" in joined:
                # Type immunity or a charge-turn move legitimately deals no damage yet.
                continue
            self.assertLess(target_hp, 1000, f"{name} should deal damage")

    def test_ailment_moves_apply_status_when_forced(self):
        """Ailment moves apply status when forced."""
        for name in self.names:
            move = self.moves[name]
            ailment = move.ailment
            if ailment not in STATUS_AILMENTS:
                continue
            # Charge moves (Bounce, Freeze Shock, Ice Burn) need two turns; the
            # first turn only begins charging and applies no ailment.
            if move.is_charge_move:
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
            if ailment == "confusion":
                self.assertIn("confusion", target.volatile_statuses, f"{name} should confuse")
            else:
                self.assertEqual(target.status, ailment, f"{name} should apply {ailment}")


if __name__ == "__main__":
    unittest.main()
