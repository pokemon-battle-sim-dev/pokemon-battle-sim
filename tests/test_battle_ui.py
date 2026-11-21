"""Tests for the redesigned battle screen's pure UI helpers.

These cover the move-availability rules (mirroring the engine's disable / taunt
/ torment checks), the forced-move (charge / combo lock) detection, and the HP
bar color tiers — the new interaction logic introduced by the UI refactor.
"""

import unittest

import streamlit as st

from src.models import Move, PokemonBattleData, Stats
from src.ui.components import hp_color, status_badge
from src.ui.screens.battle_screen import _forced_move_of, _move_is_usable


def _move(name, power=80, pp=15, move_type="normal", damage_class="physical", current_pp=None):
    return Move(
        name=name, power=power, accuracy=100, pp=pp, move_type=move_type,
        damage_class=damage_class, effect_chance=None, effect_entries=["effect"],
        stat_changes={}, ailment=None, ailment_chance=None,
        current_pp=pp if current_pp is None else current_pp,
    )


def _pokemon(moves=None):
    return PokemonBattleData(
        name="pikachu", level=50, types=["electric"], ability="static",
        stats=Stats(hp=35, attack=55, defense=40, sp_attack=50, sp_defense=50, speed=90),
        max_hp=100, moves=moves or [_move("tackle")],
    )


class MoveUsableTests(unittest.TestCase):
    def test_pp_zero_is_unusable(self):
        move = _move("tackle", current_pp=0)
        usable, reason = _move_is_usable(move, _pokemon([move]), None)
        self.assertFalse(usable)
        self.assertIn("PP", reason)

    def test_disabled_move_is_unusable(self):
        move = _move("tackle")
        pokemon = _pokemon([move])
        pokemon.disabled_moves["tackle"] = 3
        usable, reason = _move_is_usable(move, pokemon, None)
        self.assertFalse(usable)
        self.assertIn("Disable", reason)

    def test_taunt_blocks_status_moves_only(self):
        status_move = _move("agility", power=0, damage_class="status")
        attack_move = _move("tackle")
        pokemon = _pokemon([status_move, attack_move])
        pokemon.volatile_statuses["taunt"] = 2
        usable, _ = _move_is_usable(status_move, pokemon, None)
        self.assertFalse(usable)
        usable_attack, _ = _move_is_usable(attack_move, pokemon, None)
        self.assertTrue(usable_attack)

    def test_torment_blocks_repeat_move(self):
        move = _move("tackle")
        other = _move("quick-attack", pp=20)
        pokemon = _pokemon([move, other])
        pokemon.volatile_statuses["torment"] = 1
        pokemon.last_used_move = move
        usable, _ = _move_is_usable(move, pokemon, None)
        self.assertFalse(usable)
        usable_other, _ = _move_is_usable(other, pokemon, None)
        self.assertTrue(usable_other)

    def test_forced_move_locks_all(self):
        move = _move("tackle")
        usable, _ = _move_is_usable(move, _pokemon([move]), "tackle")
        self.assertFalse(usable)

    def test_normal_move_is_usable(self):
        move = _move("tackle")
        usable, reason = _move_is_usable(move, _pokemon([move]), None)
        self.assertTrue(usable)
        self.assertEqual(reason, "")


class ForcedMoveTests(unittest.TestCase):
    def test_no_forced_move(self):
        self.assertIsNone(_forced_move_of(_pokemon()))

    def test_charging_move(self):
        pokemon = _pokemon()
        pokemon.charging_move = "solar-beam"
        self.assertEqual(_forced_move_of(pokemon), "solar-beam")

    def test_locked_combo(self):
        pokemon = _pokemon()
        pokemon.consecutive_move = "rollout"
        pokemon.consecutive_move_count = 2
        self.assertEqual(_forced_move_of(pokemon), "rollout")


class HPColorTests(unittest.TestCase):
    def test_fainted_grey(self):
        self.assertEqual(hp_color(0, 100), "#64748b")

    def test_low_red(self):
        self.assertEqual(hp_color(15, 100), "#ef4444")

    def test_mid_yellow(self):
        self.assertEqual(hp_color(40, 100), "#eab308")

    def test_high_green(self):
        self.assertEqual(hp_color(80, 100), "#22c55e")


class StatusBadgeTests(unittest.TestCase):
    def test_none_is_empty(self):
        self.assertEqual(status_badge(None), "")

    def test_burn_badge(self):
        self.assertIn("灼伤", status_badge("burn"))

    def test_unknown_falls_back_to_title(self):
        self.assertIn("Custom", status_badge("custom-status"))


if __name__ == "__main__":
    unittest.main()
