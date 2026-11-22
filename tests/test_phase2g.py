"""Phase 2G tests: Substitute damage-record fix and sound status move bypass.

These verify the two P1 fixes from the Phase 2F audit against real engine
state, not just log text.
"""

from __future__ import annotations

import unittest
from unittest.mock import patch

from src.battle import _perform_attack
from src.damage import calculate_damage
from src.models import Move, PokemonBattleData, Stats


def _move(name, *, power=0, damage_class="physical", move_type="normal", pp=20,
          min_hits=1, max_hits=1, ailment=None, ailment_target=None,
          stat_changes=None, stat_change_target=None):
    return Move(
        name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
        move_type=move_type, damage_class=damage_class, effect_chance=None,
        stat_changes=stat_changes or {}, stat_change_target=stat_change_target,
        ailment_target=ailment_target, ailment=ailment, ailment_chance=0,
        min_hits=min_hits, max_hits=max_hits,
    )


def _pk(name, *, hp=200, ability="none", types=None, moves=None):
    return PokemonBattleData(
        name=name, level=50, types=types or ["normal"], ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, current_hp=hp,
        moves=moves if moves is not None else [_move("tackle", power=40)],
    )


def _hit(user, target, move, *, user_hp=1000, target_hp=200, force_effect=True):
    """Resolve one damaging hit deterministically (no crit, max roll)."""
    with patch("src.damage.random.random", return_value=0.99), \
         patch("src.damage.random.uniform", return_value=1.0):
        return _perform_attack(
            user, target, move, user_hp, target_hp,
            force_hit=True, force_effect=force_effect,
            ignore_status_restrictions=True, skip_pp=True,
        )


class LastDamageTakenTests(unittest.TestCase):
    """Substitute damage must not pollute ``last_damage_taken``."""

    def test_substitute_absorption_does_not_set_last_damage_taken(self):
        attacker = _pk("a", types=["fighting"])
        defender = _pk("b")
        defender.substitute_hp = 30
        _hit(attacker, defender, _move("tackle", power=40))  # 19 damage absorbed
        self.assertEqual(defender.last_damage_taken, 0)
        self.assertEqual(defender.substitute_hp, 11)

    def test_body_hit_records_last_damage_taken(self):
        attacker = _pk("a", types=["fighting"])
        defender = _pk("b")
        _hit(attacker, defender, _move("tackle", power=40))  # 19 damage to body
        self.assertEqual(defender.last_damage_taken, 19)

    def test_multi_hit_records_only_body_damage(self):
        attacker = _pk("a", types=["fighting"])
        defender = _pk("b")
        defender.substitute_hp = 30
        # 4 hits × 10: hits 1-3 absorbed (30), hit 4 hits body (10).
        _hit(attacker, defender, _move("multi", power=20, min_hits=4, max_hits=4))
        self.assertEqual(defender.last_damage_taken, 10)


class CounterReflectionTests(unittest.TestCase):
    """Counter / Mirror Coat / Metal Burst must ignore Substitute damage."""

    def _counter_user(self, *, absorb=True):
        defender = _pk("b", hp=200)
        if absorb:
            defender.substitute_hp = 30
        return defender

    def test_counter_fails_when_substitute_absorbs(self):
        attacker = _pk("a", types=["fighting"])
        defender = self._counter_user(absorb=True)
        _hit(attacker, defender, _move("tackle", power=40))
        self.assertEqual(defender.last_damage_taken, 0)
        # Counter now fails because the user's body took no damage.
        ah, _, logs = _perform_attack(
            defender, attacker, _move("counter", power=0, move_type="fighting"),
            200, 200, force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
        )
        self.assertEqual(ah, 200)
        self.assertTrue(any("no matching hit" in line for line in logs))

    def test_counter_reflects_body_damage(self):
        attacker = _pk("a", types=["fighting"])
        defender = self._counter_user(absorb=False)
        _hit(attacker, defender, _move("tackle", power=40))
        self.assertEqual(defender.last_damage_taken, 19)
        _, target_hp, _ = _perform_attack(
            defender, attacker, _move("counter", power=0, move_type="fighting"),
            200, 200, force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
        )
        self.assertLess(target_hp, 200)  # Counter reflected damage

    def test_mirror_coat_fails_when_substitute_absorbs(self):
        attacker = _pk("a", types=["fighting"])
        defender = self._counter_user(absorb=True)
        _hit(attacker, defender, _move("psychic", damage_class="special", move_type="psychic", power=40))
        self.assertEqual(defender.last_damage_taken, 0)
        _, _, logs = _perform_attack(
            defender, attacker, _move("mirror-coat", power=0, move_type="psychic", damage_class="special"),
            200, 200, force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
        )
        self.assertTrue(any("no matching hit" in line for line in logs))

    def test_metal_burst_fails_when_substitute_absorbs(self):
        attacker = _pk("a", types=["fighting"])
        defender = self._counter_user(absorb=True)
        _hit(attacker, defender, _move("tackle", power=40))
        self.assertEqual(defender.last_damage_taken, 0)
        _, _, logs = _perform_attack(
            defender, attacker, _move("metal-burst", power=0, move_type="steel"),
            200, 200, force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
        )
        self.assertTrue(any("no matching hit" in line for line in logs))


class SecondaryPowerBoostTests(unittest.TestCase):
    """Assurance / Avalanche / Revenge must not boost on Substitute damage."""

    def _assurance_damage(self, defender_last_damage):
        attacker = _pk("a")  # normal type: no STAB on the dark move
        defender = _pk("b")
        defender.last_damage_taken = defender_last_damage
        move = _move("assurance", power=40, move_type="dark")
        with patch("src.damage.random.random", return_value=0.99), \
             patch("src.damage.random.uniform", return_value=1.0):
            return calculate_damage(attacker, defender, move, 100)

    def test_assurance_no_boost_when_substitute_absorbed(self):
        # last_damage_taken == 0 → power stays 40 (no doubling).
        no_boost = self._assurance_damage(0)
        self.assertEqual(no_boost, 19)  # 40-power, no STAB

    def test_assurance_boosts_on_body_damage(self):
        boosted = self._assurance_damage(1)  # power 80 → higher damage
        self.assertEqual(boosted, 37)

    def test_avalanche_no_boost_when_substitute_absorbed(self):
        attacker = _pk("a")  # no STAB on the ice move
        attacker.last_damage_taken = 0  # substitute absorbed, body took nothing
        defender = _pk("b")
        move = _move("avalanche", power=60, move_type="ice")
        with patch("src.damage.random.random", return_value=0.99), \
             patch("src.damage.random.uniform", return_value=1.0):
            no_boost = calculate_damage(attacker, defender, move, 100)
        self.assertEqual(no_boost, 28)  # 60-power, no boost

    def test_avalanche_boosts_on_body_damage(self):
        attacker = _pk("a")
        attacker.last_damage_taken = 1
        defender = _pk("b")
        move = _move("avalanche", power=60, move_type="ice")
        with patch("src.damage.random.random", return_value=0.99), \
             patch("src.damage.random.uniform", return_value=1.0):
            boosted = calculate_damage(attacker, defender, move, 100)
        self.assertEqual(boosted, 54)  # 120-power (doubled)


class FocusPunchTests(unittest.TestCase):
    """Focus Punch must not lose focus when the Substitute absorbs the hit."""

    def test_focus_punch_not_interrupted_by_substitute(self):
        attacker = _pk("a", types=["fighting"])
        user = _pk("b", hp=200, moves=[_move("focus-punch", power=150, move_type="fighting")])
        user.substitute_hp = 30
        # Opponent attacks first; the Substitute absorbs it, body takes nothing.
        _hit(attacker, user, _move("tackle", power=40))
        self.assertEqual(user.last_damage_taken, 0)
        # Focus Punch should now execute (not "lose focus").
        _, target_hp, logs = _perform_attack(
            user, attacker, _move("focus-punch", power=150, move_type="fighting"),
            200, 200, force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
        )
        self.assertLess(target_hp, 200)
        self.assertFalse(any("lost focus" in line for line in logs))

    def test_focus_punch_fails_on_body_damage(self):
        attacker = _pk("a", types=["fighting"])
        user = _pk("b", hp=200, moves=[_move("focus-punch", power=150, move_type="fighting")])
        _hit(attacker, user, _move("tackle", power=40))  # body takes 19
        self.assertEqual(user.last_damage_taken, 19)
        _, target_hp, logs = _perform_attack(
            user, attacker, _move("focus-punch", power=150, move_type="fighting"),
            200, 200, force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
        )
        self.assertEqual(target_hp, 200)
        self.assertTrue(any("lost focus" in line for line in logs))


class SoundStatusBypassTests(unittest.TestCase):
    """Sound-based status moves bypass Substitute; others do not."""

    def _status(self, attacker, defender, move):
        with patch("src.damage.random.random", return_value=0.99):
            return _perform_attack(
                attacker, defender, move, 200, 200,
                force_hit=True, force_effect=True,
                ignore_status_restrictions=True, skip_pp=True,
            )

    def test_screech_bypasses_substitute(self):
        attacker = _pk("a")
        defender = _pk("b")
        defender.substitute_hp = 30
        self._status(attacker, defender, _move(
            "screech", damage_class="status", power=0,
            stat_changes={"defense": -2}, stat_change_target="target"))
        self.assertEqual(defender.stat_stages["defense"], -2)
        self.assertEqual(defender.substitute_hp, 30)  # substitute untouched

    def test_growl_bypasses_substitute(self):
        attacker = _pk("a")
        defender = _pk("b")
        defender.substitute_hp = 30
        self._status(attacker, defender, _move(
            "growl", damage_class="status", power=0,
            stat_changes={"attack": -1}, stat_change_target="target"))
        self.assertEqual(defender.stat_stages["attack"], -1)

    def test_sing_bypasses_substitute(self):
        attacker = _pk("a")
        defender = _pk("b")
        defender.substitute_hp = 30
        self._status(attacker, defender, _move(
            "sing", damage_class="status", power=0,
            ailment="sleep", ailment_target="target"))
        self.assertEqual(defender.status, "sleep")

    def test_taunt_still_blocked_by_substitute(self):
        attacker = _pk("a")
        defender = _pk("b")
        defender.substitute_hp = 30
        _, _, logs = self._status(attacker, defender, _move("taunt", damage_class="status", power=0))
        self.assertNotIn("taunt", defender.volatile_statuses)
        self.assertTrue(any("substitute blocked" in line for line in logs))

    def test_thunder_wave_still_blocked_by_substitute(self):
        attacker = _pk("a")
        defender = _pk("b")
        defender.substitute_hp = 30
        self._status(attacker, defender, _move(
            "thunder-wave", damage_class="status", power=0, move_type="electric",
            ailment="paralysis", ailment_target="target"))
        self.assertIsNone(defender.status)

    def test_toxic_still_blocked_by_substitute(self):
        attacker = _pk("a")
        defender = _pk("b")
        defender.substitute_hp = 30
        self._status(attacker, defender, _move(
            "toxic", damage_class="status", power=0, move_type="poison",
            ailment="poison", ailment_target="target"))
        self.assertIsNone(defender.status)

    def test_infiltrator_status_move_bypasses(self):
        attacker = _pk("a", ability="infiltrator")
        defender = _pk("b")
        defender.substitute_hp = 30
        self._status(attacker, defender, _move("taunt", damage_class="status", power=0))
        self.assertIn("taunt", defender.volatile_statuses)


if __name__ == "__main__":
    unittest.main()
