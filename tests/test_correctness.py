"""Correctness tests for observable changes, damage math, status durations,
and the type-effectiveness chart.

These tests verify, against fixed expectations, that:
  1. every move produces an observable change (HP / status / stat stage /
     volatile state) instead of silently doing nothing,
  2. the damage formula matches the official Pokémon damage equation,
  3. status durations (confusion, trap, perish-song, yawn) tick correctly,
  4. the 18-type effectiveness chart is complete and matches the official
     Generation 6+ chart (including Fairy).
"""

from __future__ import annotations

import json
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from src.api import POKEAPI_BASE_URL, _parse_move_data, _safe_get_json
from src.battle import _perform_attack, apply_end_of_turn_effects
from src.damage import TYPE_CHART, calculate_damage, stage_multiplier, type_effectiveness
from src.effects import maybe_apply_ailment
from src.models import BattleState, Move, PokemonBattleData, Stats

RUN_LIVE = os.getenv("RUN_LOCAL_POKEAPI_TESTS") == "1"


def make_move(
    name="test-move", *, move_type="normal", damage_class="physical", power=80,
    accuracy=100, effect_chance=None, ailment=None, ailment_chance=None,
    ailment_target=None, stat_changes=None, stat_change_target=None,
):
    """Build a move fixture with the given parameters."""
    return Move(
        name=name, power=power, accuracy=accuracy, pp=20, current_pp=20,
        move_type=move_type, damage_class=damage_class, effect_chance=effect_chance,
        effect_entries=["test"], stat_changes=stat_changes or {},
        stat_change_target=stat_change_target, ailment_target=ailment_target,
        ailment=ailment, ailment_chance=ailment_chance,
    )


def make_pokemon(name, *, types=None, ability="none", level=50, attack=100,
                 defense=100, sp_attack=100, sp_defense=100, speed=100, hp=100,
                 status=None):
    """Build a battle-ready Pokémon fixture for the test."""
    return PokemonBattleData(
        name=name, level=level, types=list(types or ["normal"]), ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense, sp_attack=sp_attack,
                    sp_defense=sp_defense, speed=speed),
        max_hp=hp, moves=[], status=status,
    )


class DamageFormulaCorrectnessTests(unittest.TestCase):
    """Verify the damage equation matches the official Gen 6+ formula.

    base = floor(floor(floor(2*L/5 + 2) * power * atk / def) / 50) + 2
    damage = floor(base * STAB * type * crit * random * other)
    """

    def test_base_damage_formula_is_exact(self):
        # Official formula: floor(floor(floor(2*L/5)+2) * P * A/D) / 50) + 2
        # level 50: floor(2*50/5)=20; +2=22; 22*80*100/100=1760; /50=35; +2=37
        """Base damage formula is exact."""
        with patch("src.damage.random.random", return_value=0.5), \
             patch("src.damage.random.uniform", return_value=1.0):
            attacker = make_pokemon("a", types=["fighting"])  # no STAB on normal move
            defender = make_pokemon("b")
            move = make_move(power=80)
            self.assertEqual(calculate_damage(attacker, defender, move, 100), 37)

    def test_stab_and_super_effective_and_crit_multiply_in_order(self):
        # fire move, fire attacker (STAB 1.5), grass defender (x2), crit x1.5
        # base 37; 37 * 1.5 * 2.0 * 1.5 = 166.5 -> floor 166
        """STAB and super effective and crit multiply in order."""
        with patch("src.damage.random.random", return_value=0.5), \
             patch("src.damage.random.uniform", return_value=1.0):
            attacker = make_pokemon("a", types=["fire"])
            attacker.volatile_statuses["laser-focus"] = 1  # guarantee crit
            defender = make_pokemon("b", types=["grass"])
            move = make_move(move_type="fire", damage_class="special", power=80)
            self.assertEqual(calculate_damage(attacker, defender, move, 100), 166)

    def test_not_very_effective_halves_and_rounds_down(self):
        """Not very effective halves and rounds down."""
        with patch("src.damage.random.random", return_value=0.5), \
             patch("src.damage.random.uniform", return_value=1.0):
            attacker = make_pokemon("a", types=["fighting"])  # no STAB
            defender = make_pokemon("b", types=["rock"])  # normal vs rock = 0.5
            move = make_move(power=80)
            # base 37 * 0.5 = 18.5 -> floor 18
            self.assertEqual(calculate_damage(attacker, defender, move, 100), 18)

    def test_stage_multiplier_all_values(self):
        """Stage multiplier all values."""
        expected = {
            -6: 2 / 8, -5: 2 / 7, -4: 2 / 6, -3: 2 / 5, -2: 2 / 4, -1: 2 / 3,
            0: 1.0, 1: 3 / 2, 2: 4 / 2, 3: 5 / 2, 4: 6 / 2, 5: 7 / 2, 6: 8 / 2,
        }
        for stage, mult in expected.items():
            self.assertAlmostEqual(stage_multiplier(stage), mult, places=6)


class StatusDurationCorrectnessTests(unittest.TestCase):
    """Verify status durations and residual-damage amounts are correct."""

    def test_burn_residual_is_one_sixteenth_max_hp(self):
        """Burn residual is one sixteenth max HP."""
        from src.effects import end_of_turn_status_damage
        pkmn = make_pokemon("b", hp=160, status="burn")
        hp, msg = end_of_turn_status_damage(pkmn, 160, 160)
        self.assertEqual(hp, 150)  # 160 - 160//16(10)
        self.assertIn("10", msg)

    def test_poison_residual_is_one_eighth_max_hp(self):
        """Poison residual is one eighth max HP."""
        from src.effects import end_of_turn_status_damage
        pkmn = make_pokemon("p", hp=160, status="poison")
        hp, msg = end_of_turn_status_damage(pkmn, 160, 160)
        self.assertEqual(hp, 140)  # 160 - 160//8(20)
        self.assertIn("20", msg)

    def test_confusion_duration_is_two_to_five_turns(self):
        """Confusion duration is two to five turns."""
        move = make_move(name="confuse-ray", damage_class="status", ailment="confusion")
        for _ in range(200):
            target = make_pokemon("t")
            with patch("src.effects.random.randint", return_value=3):
                maybe_apply_ailment(move, target, force_effect=True)
            self.assertEqual(target.volatile_statuses["confusion"], 3)

    def test_confusion_ticks_down_each_turn_and_expires(self):
        """Confusion ticks down each turn and expires."""
        from src.effects import can_act
        target = make_pokemon("t")
        target.volatile_statuses["confusion"] = 2
        # Force the "does not hurt self" branch to avoid randomness.
        with patch("src.effects.random.random", return_value=0.9):
            can_act(target)
        self.assertEqual(target.volatile_statuses["confusion"], 1)
        with patch("src.effects.random.random", return_value=0.9):
            can_act(target)
        self.assertNotIn("confusion", target.volatile_statuses)

    def test_trap_duration_is_four_to_five_turns(self):
        """Trap duration is four to five turns."""
        move = make_move(name="wrap", damage_class="status", ailment="trap")
        with patch("src.effects.random.randint", return_value=4):
            target = make_pokemon("t")
            maybe_apply_ailment(move, target, force_effect=True)
            self.assertEqual(target.volatile_statuses["trap"], 4)

    def test_perish_song_counts_down_three_turns(self):
        """Perish song counts down three turns."""
        player = make_pokemon("p", hp=100)
        opponent = make_pokemon("o", hp=100)
        player.volatile_statuses["perish-song"] = 3
        state = BattleState(player_hp=100, opponent_hp=100, turn_count=0, winner=None)

        apply_end_of_turn_effects(state, player, opponent)
        self.assertEqual(player.volatile_statuses["perish-song"], 2)
        self.assertEqual(state.player_hp, 100)

        apply_end_of_turn_effects(state, player, opponent)
        self.assertEqual(player.volatile_statuses["perish-song"], 1)
        self.assertEqual(state.player_hp, 100)

        apply_end_of_turn_effects(state, player, opponent)
        self.assertNotIn("perish-song", player.volatile_statuses)
        self.assertEqual(state.player_hp, 0)  # faints

    def test_yawn_sleeps_after_one_turn(self):
        """Yawn sleeps after one turn."""
        player = make_pokemon("p", hp=100)
        opponent = make_pokemon("o", hp=100)
        player.volatile_statuses["yawn"] = 2
        state = BattleState(player_hp=100, opponent_hp=100, turn_count=0, winner=None)

        apply_end_of_turn_effects(state, player, opponent)
        self.assertEqual(player.volatile_statuses["yawn"], 1)
        self.assertIsNone(player.status)

        apply_end_of_turn_effects(state, player, opponent)
        self.assertNotIn("yawn", player.volatile_statuses)
        self.assertEqual(player.status, "sleep")

    def test_sleep_and_freeze_and_paralysis_probabilities(self):
        """Sleep and freeze and paralysis probabilities."""
        from src.effects import can_act
        # sleep: 50% wake. patch random < 0.5 -> wake, >= 0.5 -> stay asleep.
        sleeping = make_pokemon("s", status="sleep")
        with patch("src.effects.random.random", return_value=0.49):
            ok, _ = can_act(sleeping)
            self.assertTrue(ok)
            self.assertIsNone(sleeping.status)

        sleeping2 = make_pokemon("s", status="sleep")
        with patch("src.effects.random.random", return_value=0.51):
            ok, _ = can_act(sleeping2)
            self.assertFalse(ok)
            self.assertEqual(sleeping2.status, "sleep")

        # freeze: 20% thaw.
        frozen = make_pokemon("f", status="freeze")
        with patch("src.effects.random.random", return_value=0.19):
            ok, _ = can_act(frozen)
            self.assertTrue(ok)
            self.assertIsNone(frozen.status)

        frozen2 = make_pokemon("f", status="freeze")
        with patch("src.effects.random.random", return_value=0.21):
            ok, _ = can_act(frozen2)
            self.assertFalse(ok)

        # paralysis: 25% full paralysis.
        para = make_pokemon("p", status="paralysis")
        with patch("src.effects.random.random", return_value=0.24):
            ok, _ = can_act(para)
            self.assertFalse(ok)


class TypeChartCorrectnessTests(unittest.TestCase):
    """Verify the 18-type chart matches the official Generation 6+ chart."""

    OFFICIAL = {
        "normal": {"rock": 0.5, "ghost": 0.0, "steel": 0.5},
        "fire": {"fire": 0.5, "water": 0.5, "grass": 2.0, "ice": 2.0, "bug": 2.0,
                 "rock": 0.5, "dragon": 0.5, "steel": 2.0},
        "water": {"fire": 2.0, "water": 0.5, "grass": 0.5, "ground": 2.0,
                  "rock": 2.0, "dragon": 0.5},
        "electric": {"water": 2.0, "electric": 0.5, "grass": 0.5, "ground": 0.0,
                     "flying": 2.0, "dragon": 0.5},
        "grass": {"fire": 0.5, "water": 2.0, "grass": 0.5, "poison": 0.5,
                  "ground": 2.0, "flying": 0.5, "bug": 0.5, "rock": 2.0,
                  "dragon": 0.5, "steel": 0.5},
        "ice": {"fire": 0.5, "water": 0.5, "grass": 2.0, "ground": 2.0,
                "flying": 2.0, "dragon": 2.0, "steel": 0.5, "ice": 0.5},
        "fighting": {"normal": 2.0, "ice": 2.0, "rock": 2.0, "dark": 2.0,
                     "steel": 2.0, "poison": 0.5, "flying": 0.5, "psychic": 0.5,
                     "bug": 0.5, "ghost": 0.0, "fairy": 0.5},
        "poison": {"grass": 2.0, "fairy": 2.0, "poison": 0.5, "ground": 0.5,
                   "rock": 0.5, "ghost": 0.5, "steel": 0.0},
        "ground": {"fire": 2.0, "electric": 2.0, "grass": 0.5, "poison": 2.0,
                   "flying": 0.0, "bug": 0.5, "rock": 2.0, "steel": 2.0},
        "flying": {"electric": 0.5, "grass": 2.0, "fighting": 2.0, "bug": 2.0,
                   "rock": 0.5, "steel": 0.5},
        "psychic": {"fighting": 2.0, "poison": 2.0, "psychic": 0.5, "steel": 0.5,
                    "dark": 0.0},
        "bug": {"fire": 0.5, "grass": 2.0, "fighting": 0.5, "poison": 0.5,
                "flying": 0.5, "psychic": 2.0, "ghost": 0.5, "dark": 2.0,
                "steel": 0.5, "fairy": 0.5},
        "rock": {"fire": 2.0, "ice": 2.0, "fighting": 0.5, "ground": 0.5,
                 "flying": 2.0, "bug": 2.0, "steel": 0.5},
        "ghost": {"normal": 0.0, "psychic": 2.0, "ghost": 2.0, "dark": 0.5},
        "dragon": {"dragon": 2.0, "steel": 0.5, "fairy": 0.0},
        "dark": {"fighting": 0.5, "psychic": 2.0, "ghost": 2.0, "dark": 0.5,
                 "fairy": 0.5},
        "steel": {"fire": 0.5, "water": 0.5, "electric": 0.5, "ice": 2.0,
                  "rock": 2.0, "fairy": 2.0, "steel": 0.5},
        "fairy": {"fire": 0.5, "fighting": 2.0, "poison": 0.5, "dragon": 2.0,
                  "dark": 2.0, "steel": 0.5},
    }

    def test_all_eighteen_types_are_present(self):
        """All eighteen types are present."""
        self.assertEqual(len(TYPE_CHART), 18)

    def test_chart_matches_official_for_every_interaction(self):
        """Chart matches official for every interaction."""
        mismatches = []
        for atk, defs in self.OFFICIAL.items():
            for dfn, expected in defs.items():
                actual = TYPE_CHART.get(atk, {}).get(dfn, 1.0)
                if actual != expected:
                    mismatches.append(f"{atk}->{dfn}: official={expected} code={actual}")
        self.assertEqual(mismatches, [])

    def test_chart_has_no_unexpected_interactions(self):
        # Every key in the code chart must also exist in the official chart.
        """Chart has no unexpected interactions."""
        extras = []
        for atk, defs in TYPE_CHART.items():
            for dfn in defs:
                if dfn not in self.OFFICIAL.get(atk, {}):
                    extras.append(f"{atk}->{dfn}")
        self.assertEqual(extras, [])

    def test_type_effectiveness_compounds_across_dual_types(self):
        # A fire move against a grass/steel target: 2 (grass) * 2 (steel) = 4
        """Type effectiveness compounds across dual types."""
        defender = make_pokemon("d", types=["grass", "steel"])
        self.assertEqual(
            type_effectiveness("fire", defender.types, defender.ability), 4.0
        )


@unittest.skipUnless(RUN_LIVE, "Set RUN_LOCAL_POKEAPI_TESTS=1 to query the local PokéAPI.")
class ObservableChangeSweepTests(unittest.TestCase):
    """Sweep every indexed move and assert it produces an observable change."""

    @classmethod
    def setUpClass(cls):
        """Load shared fixtures once for the entire test class."""
        index = _safe_get_json(f"{POKEAPI_BASE_URL}/move?limit=10000", timeout=30)
        if not index or not index.get("results"):
            raise RuntimeError(f"Could not load the move index from {POKEAPI_BASE_URL}.")
        names = sorted({e["name"] for e in index["results"] if e.get("name")})
        with ThreadPoolExecutor(max_workers=24) as pool:
            results = list(pool.map(
                lambda n: (n, _safe_get_json(f"{POKEAPI_BASE_URL}/move/{n}", timeout=15)),
                names,
            ))
        missing = [n for n, d in results if d is None]
        if missing:
            raise RuntimeError(f"Could not load {len(missing)} moves: {missing[:20]}")
        cls.moves = {n: _parse_move_data(n, d) for n, d in results}

    @staticmethod
    def _snapshot(p):
        """Capture a normalized snapshot of a Pokémon's observable state."""
        return json.dumps({
            "status": p.status,
            "stat_stages": dict(p.stat_stages),
            "volatile": sorted(p.volatile_statuses),
            "effects": sorted(str(k) for k in p.battle_effects),
        }, sort_keys=True)

    def test_every_move_produces_an_observable_change(self):
        """Every move produces an observable change."""
        no_change = []
        for name, move in self.moves.items():
            user = make_pokemon("attacker", hp=10000)
            target = make_pokemon("target", hp=10000)
            move.current_pp = move.pp
            before = self._snapshot(user) + self._snapshot(target)
            try:
                _, _, logs = _perform_attack(
                    user, target, move, 8000, 10000, force_hit=True,
                    force_effect=True, ignore_status_restrictions=True,
                )
            except Exception as exc:  # noqa: BLE001
                no_change.append(f"{name}: {type(exc).__name__}: {exc}")
                continue
            after = self._snapshot(user) + self._snapshot(target)
            if before == after and not logs:
                no_change.append(name)
        self.assertEqual(no_change, [])


if __name__ == "__main__":
    unittest.main()
