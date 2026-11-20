"""Opt-in tests for the direct-damage (damage) move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_damage.py``.

The ``damage`` category is large (479 moves) and includes both ordinary
fixed-power moves and special-mechanism moves (fixed damage, variable power,
counter-style retaliation, self-KO moves, Z-moves). This test verifies that:

1. every move executes without error and without an "unimplemented" fallback;
2. ordinary fixed-power moves actually reduce the defender's HP.
"""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from src.battle import _perform_attack
from category_helpers import fetch_moves, load_category, make_pokemon, refresh_moves

# Moves that need a prerequisite (prior damage, an item, a charge, a selected
# opposing move, or a Stockpile) to deal damage, so a bare invocation may
# legitimately deal 0 damage without being broken. They are still required to
# execute cleanly.
CONDITIONAL_DAMAGE_MOVES = {
    "beat-up", "bide", "counter", "endeavor", "final-gambit", "fling",
    "me-first", "metal-burst", "mirror-coat", "natural-gift", "spit-up",
    "present",
    # Need a selected opposing attacking move / first-turn / prior damage.
    "sucker-punch", "focus-punch", "fake-out", "first-impression",
}

# Moves that sacrifice or otherwise act specially and may KO the user or deal
# fixed damage; they are excluded from the "must reduce defender HP" check.
NON_STANDARD_DAMAGE_MOVES = CONDITIONAL_DAMAGE_MOVES | {
    "explosion", "self-destruct", "misty-explosion", "mind-blown",
    "memento", "healing-wish", "lunar-dance",
    # Charge moves need two turns; the first turn only begins charging.
    "bounce", "dig", "dive", "fly", "freeze-shock", "geomancy", "ice-burn",
    "meteor-beam", "phantom-force", "razor-wind", "shadow-force", "skull-bash",
    "sky-attack", "sky-drop", "solar-beam", "solar-blade",
}


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class DamageMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.names = load_category("damage")
        cls.moves = fetch_moves(cls.names)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_every_damage_move_executes_cleanly(self):
        """Every damage move executes cleanly."""
        for name in self.names:
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target", types=["normal"])
            user.moves = [move]
            with patch("src.damage.random.random", return_value=0.99), patch(
                "src.damage.random.uniform", return_value=1.0
            ):
                _, _, logs = _perform_attack(
                    user, target, move, 1000, 1000,
                    force_hit=True, force_effect=True, ignore_status_restrictions=True,
                )
            joined = " ".join(logs).lower()
            self.assertFalse(
                "not implemented" in joined, f"{name} must not fall back to 'not implemented'"
            )

    def test_ordinary_damage_moves_reduce_defender_hp(self):
        """Ordinary damage moves reduce defender HP."""
        for name in self.names:
            if name in NON_STANDARD_DAMAGE_MOVES:
                continue
            move = self.moves[name]
            # A water-type defender avoids full type immunity (normal-type would
            # be immune to ghost moves), letting the move resolve to damage.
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
            if "doesn't affect" in joined or "missed" in joined or "began charging" in joined:
                # Type immunity, a legitimate miss, or a charge-turn move.
                continue
            self.assertLess(
                target_hp, 1000,
                f"{name} should deal damage to a water-type target",
            )


if __name__ == "__main__":
    unittest.main()
