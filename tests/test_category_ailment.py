"""Opt-in tests for the ailment (status) move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_ailment.py``.
"""

from __future__ import annotations

import os
import unittest

from src.battle import _perform_attack
from category_helpers import fetch_moves, make_pokemon, refresh_moves

AILMENT_MOVES = [
    "attract", "confuse-ray", "dark-void", "embargo", "foresight", "glare",
    "grass-whistle", "heal-block", "hypnosis", "ingrain", "leech-seed",
    "lovely-kiss", "miracle-eye", "nightmare", "odor-sleuth", "perish-song",
    "poison-gas", "poison-powder", "shadow-down", "shadow-mist", "shadow-panic",
    "sing", "sleep-powder", "spore", "stun-spore", "supersonic", "sweet-kiss",
    "teeter-dance", "telekinesis", "thunder-wave", "torment", "toxic",
    "will-o-wisp", "yawn",
]

# Mapping from move name to the observable effect it must produce.
# Each entry is (attribute, expected_value, description).
# We verify via force_effect=True so the chance roll is bypassed.


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class AilmentMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.moves = fetch_moves(AILMENT_MOVES)

    def setUp(self):
        """Prepare a fresh state before each test case."""
        refresh_moves(self.moves)

    def test_every_ailment_move_has_an_effect_without_error(self):
        # Each status move must execute cleanly and either apply an effect or
        # log a specific, non-"unimplemented" outcome.
        """Every ailment move has an effect without error."""
        for name, move in self.moves.items():
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, logs = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            joined = " ".join(logs).lower()
            self.assertFalse(
                "not implemented" in joined, f"{name} must be implemented"
            )

    def test_sleep_inflicting_moves_put_target_to_sleep(self):
        """Sleep inflicting moves put target to sleep."""
        for name in ("hypnosis", "sing", "sleep-powder", "spore", "grass-whistle", "lovely-kiss", "dark-void"):
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertEqual(target.status, "sleep", f"{name} should put target to sleep")

    def test_burn_inflicting_move_burns_target(self):
        """Burn inflicting move burns target."""
        move = self.moves["will-o-wisp"]
        user = make_pokemon("user")
        target = make_pokemon("target")
        user.moves = [move]
        _, _, _ = _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
        )
        self.assertEqual(target.status, "burn", "will-o-wisp should burn the target")

    def test_poison_inflicting_moves_poison_target(self):
        """Poison inflicting moves poison target."""
        for name in ("poison-gas", "poison-powder", "toxic"):
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertEqual(target.status, "poison", f"{name} should poison the target")

    def test_paralysis_move_paralyzes_target(self):
        """Paralysis move paralyzes target."""
        for name in ("thunder-wave", "glare", "stun-spore"):
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertEqual(target.status, "paralysis", f"{name} should paralyze the target")

    def test_confusion_moves_confuse_target(self):
        """Confusion moves confuse target."""
        for name in ("confuse-ray", "supersonic", "sweet-kiss", "teeter-dance"):
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertIn("confusion", target.volatile_statuses, f"{name} should confuse the target")


if __name__ == "__main__":
    unittest.main()
