"""Opt-in tests for the field-effect and whole-field-effect move category.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_category_field_effect.py``.

These moves set a field condition: weather, terrain, entry hazards, screens,
or a battle-wide rule. The test verifies that every move executes without an
"unimplemented" fallback and that weather/terrain/hazard moves actually record
their effect on the shared battle-effects or side-conditions state.
"""

from __future__ import annotations

import os
import unittest

from src.battle import _perform_attack
from category_helpers import fetch_moves, load_category, make_pokemon, refresh_moves

WEATHER_MOVES = {
    "rain-dance": "rain", "sunny-day": "sun", "sandstorm": "sandstorm",
    "hail": "hail", "snowscape": "snow", "chilly-reception": "snow",
    "shadow-sky": "shadow-sky",
}

TERRAIN_MOVES = {
    "electric-terrain": "electric", "grassy-terrain": "grassy",
    "misty-terrain": "misty", "psychic-terrain": "psychic",
}

HAZARD_MOVES = {"spikes", "stealth-rock", "sticky-web", "toxic-spikes"}


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class FieldEffectMoveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        cls.names = load_category("field-effect")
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

    def test_weather_moves_set_weather(self):
        """Weather moves set weather."""
        for name, expected in WEATHER_MOVES.items():
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            weather = user.battle_effects.get("weather", {})
            self.assertEqual(
                weather.get("name"), expected,
                f"{name} should set {expected} weather",
            )

    def test_terrain_moves_set_terrain(self):
        """Terrain moves set terrain."""
        for name, expected in TERRAIN_MOVES.items():
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            terrain = user.battle_effects.get("terrain", {})
            self.assertEqual(
                terrain.get("name"), expected,
                f"{name} should set {expected} terrain",
            )

    def test_hazard_moves_set_side_conditions(self):
        """Hazard moves set side conditions."""
        for name in HAZARD_MOVES:
            move = self.moves[name]
            user = make_pokemon("user")
            target = make_pokemon("target")
            user.moves = [move]
            _, _, _ = _perform_attack(
                user, target, move, 1000, 1000,
                force_hit=True, force_effect=True, ignore_status_restrictions=True,
            )
            self.assertIn(
                name, target.side_conditions,
                f"{name} should set a side condition on the target",
            )


if __name__ == "__main__":
    unittest.main()
