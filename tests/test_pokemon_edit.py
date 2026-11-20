"""Verify editing a saved Pokémon and the move list shown in the hover tooltip.

The build-pool cards now expose an "edit" action that reloads a saved build
into the builder. This covers:

* ``_pokemon_details_for_tooltip`` including the equipped moves,
* ``_invert_nature_stats`` recovering the pre-nature base stats exactly, and
* ``_load_pokemon_for_editing`` restoring species/moves/ability/nature/nickname
  and the stat spread back into session state.
"""

from __future__ import annotations

import unittest

import streamlit as st

from src.api import calculate_battle_stats
from src.models import Move, PokemonBattleData, Stats
from src.ui.screens.init_screen import (
    _clear_editing_state,
    _current_editing_label,
    _invert_nature_stats,
    _load_pokemon_for_editing,
    _persist_built_pokemon,
    _pokemon_details_for_tooltip,
)


def _bulbasaur_base_stats() -> dict:
    return {
        "hp": 45,
        "attack": 49,
        "defense": 49,
        "special-attack": 65,
        "special-defense": 65,
        "speed": 45,
    }


def _tackle() -> Move:
    return Move(
        name="tackle",
        power=40,
        accuracy=100,
        pp=35,
        move_type="normal",
        damage_class="physical",
        effect_chance=None,
    )


class InvertNatureStatsTests(unittest.TestCase):
    def test_roundtrip_preset_natures(self):
        base = _bulbasaur_base_stats()
        natures = [
            "offense (+Atk, -Def)",
            "defense (+Def, -SpA)",
            "speed (+Spe, -SpD)",
            "special (+SpA, -Atk)",
        ]
        for nature in natures:
            final = calculate_battle_stats(base, randomize_ivs=False, nature_style=nature)
            final_map = {
                "hp": final.hp,
                "attack": final.attack,
                "defense": final.defense,
                "special-attack": final.sp_attack,
                "special-defense": final.sp_defense,
                "speed": final.speed,
            }
            self.assertEqual(_invert_nature_stats(final_map, nature), base, nature)

    def test_neutral_and_custom_are_identity(self):
        stats = {"hp": 1, "attack": 2, "defense": 3, "special-attack": 4, "special-defense": 5, "speed": 6}
        self.assertEqual(_invert_nature_stats(stats, "neutral"), stats)
        self.assertEqual(_invert_nature_stats(stats, "custom"), stats)


class TooltipMovesTests(unittest.TestCase):
    def test_tooltip_includes_moves(self):
        pokemon = PokemonBattleData(
            name="bulbasaur",
            level=50,
            types=["grass", "poison"],
            ability="overgrow",
            stats=Stats(hp=45, attack=49, defense=49, sp_attack=65, sp_defense=65, speed=45),
            max_hp=45,
            moves=[_tackle()],
            nature="neutral",
            base_stats=_bulbasaur_base_stats(),
        )
        details = _pokemon_details_for_tooltip(pokemon)
        moves = details["moves"]
        self.assertEqual(len(moves), 1)
        move = moves[0]
        self.assertEqual(move["name"], "Tackle")
        self.assertEqual(move["type"], "Normal")
        self.assertEqual(move["cls"], "物理")
        self.assertEqual(move["power"], "40")
        self.assertEqual(move["accuracy"], "100%")
        self.assertTrue(move["color"].startswith("#"))


class LoadPokemonForEditingTests(unittest.TestCase):
    def tearDown(self):
        st.session_state.clear()

    def _pokemon(self, nature: str = "special (+SpA, -Atk)") -> PokemonBattleData:
        return PokemonBattleData(
            name="bulbasaur",
            level=50,
            types=["grass", "poison"],
            ability="overgrow",
            stats=Stats(hp=45, attack=43, defense=49, sp_attack=71, sp_defense=65, speed=45),
            max_hp=45,
            moves=[_tackle()],
            nickname="Leafy",
            nature=nature,
            base_stats=_bulbasaur_base_stats(),
        )

    def test_loads_build_config_into_session(self):
        _load_pokemon_for_editing(self._pokemon())
        self.assertEqual(st.session_state["selected_species"], "bulbasaur")
        self.assertEqual(st.session_state["player_species_widget"], "bulbasaur")
        self.assertEqual(st.session_state["_builder_species"], "bulbasaur")
        self.assertEqual(st.session_state["player_moves"], ["tackle"])
        self.assertEqual(st.session_state["player_ability"], "overgrow")
        self.assertEqual(st.session_state["nature_style"], "special (+SpA, -Atk)")
        self.assertEqual(st.session_state["player_nickname"], "Leafy")
        self.assertFalse(st.session_state["randomize_ivs"])
        self.assertEqual(st.session_state["init_view"], "构建宝可梦")

    def test_loads_inverted_base_stats_for_preset_nature(self):
        _load_pokemon_for_editing(self._pokemon("special (+SpA, -Atk)"))
        base = st.session_state["_randomized_base_stats_by_species"]["bulbasaur"]
        self.assertEqual(base["special-attack"], 65)
        self.assertEqual(base["attack"], 49)

    def test_loads_custom_stats_into_sliders(self):
        _load_pokemon_for_editing(self._pokemon("custom"))
        custom = st.session_state["_custom_stats_by_species"]["bulbasaur"]
        self.assertEqual(custom["special-attack"], 71)
        self.assertEqual(custom["attack"], 43)
        self.assertEqual(st.session_state["custom_stat_bulbasaur_special-attack"], 71)


class EditingSourceTests(unittest.TestCase):
    def tearDown(self):
        st.session_state.clear()

    def _entry(self, entry_id: str) -> dict:
        pokemon = PokemonBattleData(
            name="bulbasaur",
            level=50,
            types=["grass", "poison"],
            ability="overgrow",
            stats=Stats(hp=45, attack=49, defense=49, sp_attack=65, sp_defense=65, speed=45),
            max_hp=45,
            moves=[_tackle()],
            nature="neutral",
            base_stats=_bulbasaur_base_stats(),
        )
        return {"id": entry_id, "pokemon": pokemon}

    def test_clear_editing_state_removes_both_keys(self):
        st.session_state["_editing_source"] = ("pool", "abc")
        st.session_state["_editing_pool_id"] = "abc"
        _clear_editing_state()
        self.assertNotIn("_editing_source", st.session_state)
        self.assertNotIn("_editing_pool_id", st.session_state)

    def test_current_editing_label_for_pool_entry(self):
        st.session_state.build_pool = [self._entry("p1")]
        st.session_state["_editing_source"] = ("pool", "p1")
        self.assertEqual(_current_editing_label(), "Bulbasaur")

    def test_current_editing_label_for_team_entry(self):
        st.session_state.player_team = [self._entry("t1")]
        st.session_state["_editing_source"] = ("team", "t1")
        self.assertEqual(_current_editing_label(), "Bulbasaur")

    def test_current_editing_label_none_for_new_build(self):
        self.assertIsNone(_current_editing_label())

    def test_current_editing_label_clears_missing_target(self):
        st.session_state.build_pool = []
        st.session_state["_editing_source"] = ("pool", "missing")
        self.assertIsNone(_current_editing_label())
        self.assertNotIn("_editing_source", st.session_state)


class PersistBuiltPokemonTests(unittest.TestCase):
    def tearDown(self):
        st.session_state.clear()

    def _pokemon(self, name: str = "bulbasaur") -> PokemonBattleData:
        return PokemonBattleData(
            name=name,
            level=50,
            types=["grass", "poison"],
            ability="overgrow",
            stats=Stats(hp=45, attack=49, defense=49, sp_attack=65, sp_defense=65, speed=45),
            max_hp=45,
            moves=[_tackle()],
            nature="neutral",
            base_stats=_bulbasaur_base_stats(),
        )

    def test_new_build_appends_to_pool(self):
        st.session_state.build_pool = []
        message = _persist_built_pokemon(self._pokemon())
        self.assertEqual(len(st.session_state.build_pool), 1)
        self.assertIn("已保存", message)

    def test_pool_edit_overwrites_in_place(self):
        original = {"id": "p1", "pokemon": self._pokemon("bulbasaur")}
        st.session_state.build_pool = [original]
        st.session_state["_editing_source"] = ("pool", "p1")

        message = _persist_built_pokemon(self._pokemon("charizard"))

        self.assertEqual(len(st.session_state.build_pool), 1)
        self.assertEqual(st.session_state.build_pool[0]["id"], "p1")
        self.assertEqual(st.session_state.build_pool[0]["pokemon"].name, "charizard")
        self.assertIn("已更新", message)
        self.assertNotIn("_editing_source", st.session_state)

    def test_team_edit_overwrites_in_place_and_keeps_source_id(self):
        team_entry = {
            "id": "t1",
            "source_id": "p9",
            "pokemon": self._pokemon("bulbasaur"),
        }
        st.session_state.player_team = [team_entry]
        st.session_state["_editing_source"] = ("team", "t1")

        _persist_built_pokemon(self._pokemon("charizard"))

        self.assertEqual(len(st.session_state.player_team), 1)
        self.assertEqual(st.session_state.player_team[0]["id"], "t1")
        self.assertEqual(st.session_state.player_team[0]["source_id"], "p9")
        self.assertEqual(st.session_state.player_team[0]["pokemon"].name, "charizard")
        self.assertNotIn("_editing_source", st.session_state)

    def test_missing_edit_target_falls_back_to_pool(self):
        st.session_state.build_pool = []
        st.session_state["_editing_source"] = ("pool", "gone")

        _persist_built_pokemon(self._pokemon())

        self.assertEqual(len(st.session_state.build_pool), 1)
        self.assertNotIn("_editing_source", st.session_state)


if __name__ == "__main__":
    unittest.main()
