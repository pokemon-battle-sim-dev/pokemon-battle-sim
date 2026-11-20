"""Verify Pokémon builds carry ability/nature/base/battle stat metadata.

The pool and team sortable cards show a hover tooltip with the configured
ability, nature, base stats, and battle stats. These fields must survive the
``get_pokemon_details`` build step and be summarized by
``_pokemon_details_for_tooltip``.
"""

from __future__ import annotations

import unittest

from src.api import get_pokemon_details
from src.models import Move, PokemonBattleData, Stats
from src.ui.screens.init_screen import _pokemon_details_for_tooltip


def _bulbasaur_profile() -> dict:
    return {
        "id": 1,
        "name": "bulbasaur",
        "weight": 69,
        "stats": {
            "hp": 45,
            "attack": 49,
            "defense": 49,
            "special-attack": 65,
            "special-defense": 65,
            "speed": 45,
        },
        "types": ["grass", "poison"],
        "abilities": ["overgrow", "chlorophyll"],
        "hidden_abilities": ["chlorophyll"],
        "move_names": ["tackle", "growl", "vine-whip"],
        "level_up_moves": ["tackle", "growl", "vine-whip"],
    }


def _tackle_move() -> Move:
    return Move(
        name="tackle",
        power=40,
        accuracy=100,
        pp=35,
        move_type="normal",
        damage_class="physical",
        effect_chance=None,
    )


class PokemonBuildFieldsTests(unittest.TestCase):
    def test_default_nature_and_base_stats(self):
        pokemon = PokemonBattleData(
            name="x",
            level=50,
            types=["normal"],
            ability="a",
            stats=Stats(1, 2, 3, 4, 5, 6),
            max_hp=10,
            moves=[],
        )
        self.assertEqual(pokemon.nature, "neutral")
        self.assertIsNone(pokemon.base_stats)

    def test_get_pokemon_details_fills_build_fields(self):
        profile = _bulbasaur_profile()
        built = get_pokemon_details(
            "bulbasaur",
            randomize_ivs=False,
            nature_style="special (+SpA, -Atk)",
            pokemon_profile=profile,
            move_catalog={"tackle": _tackle_move()},
            ability_choice="overgrow",
            selected_moves=["tackle"],
        )

        self.assertIsNotNone(built)
        self.assertEqual(built.ability, "overgrow")
        self.assertEqual(built.nature, "special (+SpA, -Atk)")
        self.assertEqual(built.base_stats, profile["stats"])

        # The "special" nature moves 10% (rounded) from attack into sp. attack.
        self.assertEqual(built.stats.sp_attack, 71)
        self.assertEqual(built.stats.attack, 43)


class PokemonTooltipDetailsTests(unittest.TestCase):
    def setUp(self):
        self.pokemon = PokemonBattleData(
            name="bulbasaur",
            level=50,
            types=["grass", "poison"],
            ability="overgrow",
            stats=Stats(hp=45, attack=49, defense=49, sp_attack=65, sp_defense=65, speed=45),
            max_hp=45,
            moves=[],
            nature="special (+SpA, -Atk)",
            base_stats={
                "hp": 45,
                "attack": 49,
                "defense": 49,
                "special-attack": 65,
                "special-defense": 65,
                "speed": 45,
            },
        )

    def test_tooltip_summary_structure(self):
        details = _pokemon_details_for_tooltip(self.pokemon)
        self.assertEqual(details["ability"], "Overgrow")
        self.assertEqual(details["nature"], "特殊进攻（特攻↑ 攻击↓）")

        labels = ["HP", "攻击", "防御", "特攻", "特防", "速度"]
        self.assertEqual([s["label"] for s in details["base"]], labels)
        self.assertEqual([s["label"] for s in details["battle"]], labels)
        self.assertEqual(details["base"][3], {"label": "特攻", "value": 65})
        self.assertEqual(details["battle"][3], {"label": "特攻", "value": 65})

    def test_tooltip_without_base_stats_falls_back_to_zero(self):
        pokemon = PokemonBattleData(
            name="y",
            level=50,
            types=["normal"],
            ability="none",
            stats=Stats(1, 2, 3, 4, 5, 6),
            max_hp=1,
            moves=[],
        )
        details = _pokemon_details_for_tooltip(pokemon)
        self.assertEqual(details["nature"], "均衡")
        self.assertEqual([s["value"] for s in details["base"]], [0, 0, 0, 0, 0, 0])


if __name__ == "__main__":
    unittest.main()
