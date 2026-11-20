"""Opt-in integration checks for move data from the configured local PokéAPI.

Run with ``RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest -q
tests/test_live_pokeapi_move_mechanics.py``.
"""

from __future__ import annotations

import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from src.api import POKEAPI_BASE_URL, _parse_move_data, _safe_get_json
from src.battle import _perform_attack, apply_end_of_turn_effects
from src.models import BattleState, PokemonBattleData, Stats


def make_pokemon(name: str, *, hp: int = 1000, types: list[str] | None = None):
    """Build a battle-ready Pokémon fixture for the test."""
    return PokemonBattleData(
        name=name,
        level=50,
        types=types or ["normal"],
        ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100, sp_defense=100, speed=100),
        max_hp=hp,
        moves=[],
    )


@unittest.skipUnless(
    os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1",
    "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the configured local PokéAPI.",
)
class LocalPokeAPIMoveIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        names = (
            "bullet-seed",
            "triple-axel",
            "population-bomb",
            "solar-beam",
            "meteor-beam",
            "charge",
        )
        with ThreadPoolExecutor(max_workers=len(names)) as pool:
            results = list(pool.map(
                lambda name: (name, _safe_get_json(f"{POKEAPI_BASE_URL}/move/{name}", timeout=10)),
                names,
            ))

        missing = [name for name, data in results if data is None]
        if missing:
            raise RuntimeError(
                f"Could not load moves from {POKEAPI_BASE_URL}: {', '.join(missing)}"
            )
        cls.moves = {
            name: _parse_move_data(name, data)
            for name, data in results
        }

    def test_live_move_metadata_has_combo_and_charge_values(self):
        """Live move metadata has combo and charge values."""
        self.assertEqual((self.moves["bullet-seed"].min_hits, self.moves["bullet-seed"].max_hits), (2, 5))
        self.assertEqual((self.moves["population-bomb"].min_hits, self.moves["population-bomb"].max_hits), (1, 10))
        self.assertTrue(self.moves["population-bomb"].accuracy_per_hit)
        self.assertTrue(self.moves["triple-axel"].accuracy_per_hit)
        self.assertTrue(self.moves["solar-beam"].is_charge_move)
        self.assertTrue(self.moves["meteor-beam"].is_charge_move)
        self.assertFalse(self.moves["charge"].is_charge_move)

    def test_live_meteor_beam_boosts_on_charge_turn_and_releases_next_turn(self):
        """Live meteor beam boosts on charge turn and releases next turn."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        meteor_beam = self.moves["meteor-beam"]
        other_move = self.moves["bullet-seed"]
        user.moves = [meteor_beam, other_move]

        _, first_hp, first_logs = _perform_attack(user, target, meteor_beam, 1000, 1000)
        self.assertEqual(first_hp, 1000)
        self.assertEqual(user.stat_stages["sp_attack"], 1)
        self.assertEqual(user.charging_move, "meteor-beam")
        self.assertTrue(any("began charging" in line for line in first_logs))

        with patch("src.effects.random.randint", return_value=1), patch(
            "src.battle.random.choices", return_value=[2]
        ), patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, second_hp, second_logs = _perform_attack(
                user, target, other_move, 1000, 1000
            )
        self.assertLess(second_hp, 1000)
        self.assertEqual(meteor_beam.current_pp, meteor_beam.pp - 1)
        self.assertEqual(user.stat_stages["sp_attack"], 1)
        self.assertIsNone(user.charging_move)
        self.assertTrue(any("must finish charging meteor beam" in line.lower() for line in second_logs))

    def test_live_population_bomb_checks_accuracy_for_each_strike(self):
        """Live population bomb checks accuracy for each strike."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        population_bomb = self.moves["population-bomb"]
        user.moves = [population_bomb]

        with patch("src.effects.random.randint", side_effect=[1, 91]), patch(
            "src.damage.random.random", return_value=0.99
        ), patch("src.damage.random.uniform", return_value=1.0):
            _, target_hp, logs = _perform_attack(
                user, target, population_bomb, 1000, 1000
            )

        self.assertLess(target_hp, 1000)
        self.assertIn("hit 1 times", " ".join(logs))
        self.assertIn("missed after 1 hit", " ".join(logs))

    def test_live_charge_buff_expires_after_its_next_turn(self):
        """Live charge buff expires after its next turn."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        charge = self.moves["charge"]
        _perform_attack(user, target, charge, 1000, 1000)
        self.assertEqual(user.stat_stages["sp_defense"], 1)
        self.assertTrue(user.charged)

        state = BattleState(player_hp=1000, opponent_hp=1000, turn_count=1, winner=None)
        apply_end_of_turn_effects(state, user, target)
        self.assertTrue(user.charged)
        apply_end_of_turn_effects(state, user, target)
        self.assertFalse(user.charged)


if __name__ == "__main__":
    unittest.main()
