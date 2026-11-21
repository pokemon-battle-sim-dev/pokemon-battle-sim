"""Tests for the Metronome (挥指) move.

Covers the move pool (banned moves, already-known moves, empty pool), PP
accounting (Metronome spends 1 PP, the called move spends none and its catalog
PP is untouched), execution effects (damage / stat change / healing / status
ailment), and battle-flow logging (original move vs. called move, no double
execution). These tests run offline against locally constructed Move objects
and use an injectable catalog + patched random choice for reproducibility.
"""

import unittest
from unittest.mock import patch

from src.battle import (
    METRONOME_EXCLUDED_MOVES,
    _perform_attack,
    build_metronome_pool,
    set_metronome_move_catalog,
)
from src.models import Move, PokemonBattleData, Stats


def make_move(
    name,
    *,
    move_type="normal",
    damage_class="status",
    power=0,
    accuracy=100,
    pp=10,
    stat_changes=None,
    stat_change_target=None,
    ailment=None,
    ailment_chance=None,
    ailment_target=None,
):
    """Build a move fixture with the given parameters."""
    return Move(
        name=name,
        power=power,
        accuracy=accuracy,
        pp=pp,
        current_pp=pp,
        move_type=move_type,
        damage_class=damage_class,
        effect_chance=None,
        effect_entries=["A test effect."],
        stat_changes=stat_changes or {},
        stat_change_target=stat_change_target,
        ailment_target=ailment_target,
        ailment=ailment,
        ailment_chance=ailment_chance,
        min_hits=1,
        max_hits=1,
    )


def make_pokemon(
    name,
    *,
    types=None,
    ability="none",
    level=50,
    hp=100,
    attack=100,
    defense=100,
    sp_attack=100,
    sp_defense=100,
    speed=100,
    moves=None,
    status=None,
):
    """Build a battle-ready Pokémon fixture."""
    return PokemonBattleData(
        name=name,
        level=level,
        types=list(types or ["normal"]),
        ability=ability,
        stats=Stats(
            hp=hp, attack=attack, defense=defense,
            sp_attack=sp_attack, sp_defense=sp_defense, speed=speed,
        ),
        max_hp=hp,
        moves=list(moves or []),
        status=status,
    )


def attack(user, target, move, *, user_hp=None, target_hp=None):
    """Resolve one attack and return the updated HP and battle log."""
    return _perform_attack(
        user, target, move,
        user_hp if user_hp is not None else user.max_hp,
        target_hp if target_hp is not None else target.max_hp,
        force_hit=True, force_effect=True, ignore_status_restrictions=True,
    )


class MetronomePoolTests(unittest.TestCase):
    """Move-pool filtering: banned moves, known moves, metronome itself, empty."""

    def tearDown(self):
        set_metronome_move_catalog(None)

    def test_banned_moves_are_excluded(self):
        catalog = {name: make_move(name) for name in METRONOME_EXCLUDED_MOVES}
        catalog["tackle"] = make_move("tackle", damage_class="physical", power=40)
        pool = build_metronome_pool([], catalog)
        names = {move.name for move in pool}
        self.assertNotIn("protect", names)
        self.assertNotIn("metronome", names)
        self.assertNotIn("thief", names)
        self.assertNotIn("counter", names)
        self.assertIn("tackle", names)

    def test_known_moves_are_excluded(self):
        known = make_move("tackle", damage_class="physical", power=40)
        catalog = {
            "tackle": make_move("tackle", damage_class="physical", power=40),
            "flamethrower": make_move("flamethrower", damage_class="special", power=90, move_type="fire"),
        }
        pool = build_metronome_pool([known], catalog)
        names = {move.name for move in pool}
        self.assertNotIn("tackle", names)
        self.assertIn("flamethrower", names)

    def test_metronome_never_calls_itself(self):
        pool = build_metronome_pool([], {"metronome": make_move("metronome")})
        self.assertEqual(pool, [])

    def test_legal_move_is_selectable(self):
        catalog = {"thunderbolt": make_move("thunderbolt", damage_class="special", power=90, move_type="electric")}
        pool = build_metronome_pool([], catalog)
        self.assertEqual([move.name for move in pool], ["thunderbolt"])

    def test_empty_pool_when_no_catalog(self):
        self.assertEqual(build_metronome_pool([], None), [])

    def test_empty_catalog_returns_empty(self):
        self.assertEqual(build_metronome_pool([], {}), [])


class MetronomePPTests(unittest.TestCase):
    """PP accounting: Metronome spends 1 PP, the called move spends none."""

    def tearDown(self):
        set_metronome_move_catalog(None)

    def test_metronome_consumes_one_pp(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        set_metronome_move_catalog({"tackle": make_move("tackle", damage_class="physical", power=40)})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            attack(user, target, metronome)
        self.assertEqual(metronome.current_pp, 9)

    def test_called_move_does_not_consume_pp(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        called = make_move("tackle", damage_class="physical", power=40, pp=20)
        set_metronome_move_catalog({"tackle": called})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            attack(user, target, metronome)
        # The catalog's Move object is never mutated.
        self.assertEqual(called.current_pp, 20)
        self.assertEqual(called.pp, 20)


class MetronomeEffectTests(unittest.TestCase):
    """Called-move effects reuse the existing engine."""

    def tearDown(self):
        set_metronome_move_catalog(None)

    def test_calls_damage_move(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target", hp=100, defense=50)
        set_metronome_move_catalog({"tackle": make_move("tackle", damage_class="physical", power=40)})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            _, target_hp, logs = attack(user, target, metronome, target_hp=100)
        self.assertLess(target_hp, 100)
        self.assertTrue(any("tackle" in line.lower() for line in logs))

    def test_calls_stat_change_move(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        swords = make_move("swords-dance", stat_changes={"attack": 2}, stat_change_target="user")
        set_metronome_move_catalog({"swords-dance": swords})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            attack(user, target, metronome)
        self.assertEqual(user.stat_stages["attack"], 2)

    def test_calls_recovery_move(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome], hp=100)
        target = make_pokemon("target")
        recover = make_move("recover")
        set_metronome_move_catalog({"recover": recover})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            user_hp, _, _ = attack(user, target, metronome, user_hp=40)
        self.assertGreater(user_hp, 40)

    def test_calls_status_ailment_move(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        twave = make_move("thunder-wave", ailment="paralysis", ailment_chance=100, ailment_target="target")
        set_metronome_move_catalog({"thunder-wave": twave})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            attack(user, target, metronome)
        self.assertEqual(target.status, "paralysis")


class MetronomeFlowTests(unittest.TestCase):
    """Battle-flow logging and single-execution guarantees."""

    def tearDown(self):
        set_metronome_move_catalog(None)

    def test_logs_original_and_called_move(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        set_metronome_move_catalog({"tackle": make_move("tackle", damage_class="physical", power=40)})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            _, _, logs = attack(user, target, metronome)
        lowered = [line.lower() for line in logs]
        self.assertTrue(any("used metronome" in line for line in lowered))
        self.assertTrue(any("metronome called tackle" in line for line in lowered))

    def test_called_move_executed_once(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        set_metronome_move_catalog({"tackle": make_move("tackle", damage_class="physical", power=40)})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            _, _, logs = attack(user, target, metronome)
        used_tackle = sum(1 for line in logs if "used tackle" in line.lower())
        self.assertEqual(used_tackle, 1)

    def test_no_double_pp_consumption(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        set_metronome_move_catalog({"tackle": make_move("tackle", damage_class="physical", power=40)})
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            attack(user, target, metronome)
        self.assertEqual(metronome.current_pp, 9)  # exactly one PP spent

    def test_empty_pool_fails_gracefully(self):
        metronome = make_move("metronome", pp=10)
        user = make_pokemon("user", moves=[metronome])
        target = make_pokemon("target")
        set_metronome_move_catalog(None)
        _, target_hp, logs = attack(user, target, metronome)
        self.assertEqual(target_hp, target.max_hp)  # no damage, no crash
        self.assertTrue(any("metronome failed" in line.lower() for line in logs))
        self.assertEqual(metronome.current_pp, 9)  # Metronome still spent its PP


if __name__ == "__main__":
    unittest.main()
