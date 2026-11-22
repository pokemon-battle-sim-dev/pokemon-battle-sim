"""Phase 2E tests: Ditto new-battle init, Focus Energy, and Substitute absorption.

These verify the three fixes from the Phase 2D audit against real engine state,
not just log text. Crit and damage tests use deterministic RNG.
"""

from __future__ import annotations

import json
import unittest
from copy import deepcopy
from unittest.mock import patch

from src.battle import _perform_attack, _reset_on_switch_out, _transform
from src.damage import calculate_damage
from src.models import Move, PokemonBattleData, ReservePokemon, Stats, reset_for_battle
from src.party import party_from_pokemon


def _move(name, *, power=0, damage_class="physical", move_type="normal", pp=20,
          min_hits=1, max_hits=1, ailment=None, ailment_target=None,
          stat_changes=None, stat_change_target=None):
    return Move(
        name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
        move_type=move_type, damage_class=damage_class, effect_chance=None,
        stat_changes=stat_changes or {}, stat_change_target=stat_change_target,
        ailment_target=ailment_target, ailment=ailment, ailment_chance=100,
        min_hits=min_hits, max_hits=max_hits,
    )


def _pk(name, *, hp=200, ability="none", types=None, moves=None, attack=100,
        defense=100, sp_attack=100, sp_defense=100, speed=100, base_stats=None,
        weight=0):
    return PokemonBattleData(
        name=name, level=50, types=types or ["normal"], ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense, sp_attack=sp_attack,
                    sp_defense=sp_defense, speed=speed),
        max_hp=hp, current_hp=hp,
        moves=moves if moves is not None else [_move("tackle", power=40)],
        base_stats=base_stats, weight=weight,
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


class DittoResetTests(unittest.TestCase):
    """reset_for_battle() restores a still-transformed Pokémon's original build."""

    def _ditto_and_target(self):
        ditto = _pk("ditto", ability="limber", types=["normal"],
                    moves=[_move("transform", damage_class="status", power=0)],
                    base_stats={"hp": 48, "attack": 48}, weight=40)
        target = _pk("gengar", ability="levitate", types=["ghost", "poison"],
                     moves=[_move("shadow-ball", damage_class="special", move_type="ghost", power=80)],
                     base_stats={"hp": 60, "attack": 65}, weight=405)
        return ditto, target

    def test_a1_reset_restores_original_moves_and_attributes(self):
        ditto, target = self._ditto_and_target()
        _transform(ditto, target)
        self.assertEqual(ditto.moves[0].name, "shadow-ball")
        self.assertEqual(ditto.transformed_into, "gengar")

        fresh = reset_for_battle(ditto)
        self.assertEqual([m.name for m in fresh.moves], ["transform"])
        self.assertIsNone(fresh.transformed_into)
        self.assertIsNone(fresh.transform_snapshot)
        self.assertEqual(fresh.types, ["normal"])
        self.assertEqual(fresh.ability, "limber")
        self.assertEqual(fresh.base_stats, {"hp": 48, "attack": 48})
        self.assertEqual(fresh.weight, 40)
        self.assertEqual(fresh.current_hp, fresh.max_hp)

    def test_a2_reset_after_ko_restores_moves(self):
        ditto, target = self._ditto_and_target()
        _transform(ditto, target)
        ditto.current_hp = 0  # fainted while still transformed
        fresh = reset_for_battle(ditto)
        self.assertEqual([m.name for m in fresh.moves], ["transform"])
        self.assertIsNone(fresh.transformed_into)
        self.assertIsNone(fresh.transform_snapshot)
        self.assertEqual(fresh.current_hp, fresh.max_hp)

    def test_a3_untranformed_reset_unchanged(self):
        ditto, _ = self._ditto_and_target()
        fresh = reset_for_battle(ditto)
        self.assertEqual([m.name for m in fresh.moves], ["transform"])
        self.assertEqual(fresh.ability, "limber")
        self.assertIsNone(fresh.transformed_into)
        self.assertIsNone(fresh.transform_snapshot)

    def test_a4_no_shared_mutable_references(self):
        ditto, target = self._ditto_and_target()
        _transform(ditto, target)
        fresh = reset_for_battle(ditto)
        # Restored moves/stats must be independent copies, not the snapshot's
        # or the original's objects.
        self.assertIsNot(fresh.moves, ditto.moves)
        self.assertIsNot(fresh.moves[0], ditto.moves[0])
        self.assertIsNot(fresh.stats, ditto.stats)
        self.assertIsNot(fresh.types, ditto.types)

    def test_a5_multiple_resets_stay_correct(self):
        ditto, target = self._ditto_and_target()
        _transform(ditto, target)
        for _ in range(3):
            ditto = reset_for_battle(ditto)
            self.assertEqual([m.name for m in ditto.moves], ["transform"])
            self.assertIsNone(ditto.transform_snapshot)
            self.assertIsNone(ditto.transformed_into)


class FocusEnergyTests(unittest.TestCase):
    """Focus Energy raises crit stage, never heals, and is transferable."""

    def _use(self, user, target, move, user_hp=100):
        with patch("src.damage.random.random", return_value=0.99):
            return _perform_attack(
                user, target, move, user_hp, 100,
                force_hit=True, force_effect=True,
                ignore_status_restrictions=True, skip_pp=True,
            )

    def test_raises_crit_stage_by_two(self):
        user = _pk("user")
        target = _pk("target")
        _, _, _ = self._use(user, target, _move("focus-energy", damage_class="status", power=0))
        self.assertEqual(user.volatile_statuses.get("critical-stage"), 2)
        self.assertIn("focus-energy", user.volatile_statuses)

    def test_does_not_change_hp(self):
        user = _pk("user")
        target = _pk("target")
        uhp, _, _ = self._use(user, target, _move("focus-energy", damage_class="status", power=0), user_hp=37)
        self.assertEqual(uhp, 37)
        self.assertEqual(user.current_hp, 200)
        self.assertEqual(user.substitute_hp, 0)

    def _crit_damage(self, crit_stage, crit_roll):
        attacker = _pk("a", types=["fighting"])
        defender = _pk("b")
        attacker.volatile_statuses["critical-stage"] = crit_stage
        move = _move("test", power=80)
        with patch("src.damage.random.random", return_value=crit_roll), \
             patch("src.damage.random.uniform", return_value=1.0):
            return calculate_damage(attacker, defender, move, 100)

    def test_crit_stage_two_is_half_chance(self):
        # +2 stage = 1/2 chance: roll 0.3 (< 0.5) crits, roll 0.7 does not.
        self.assertEqual(self._crit_damage(2, 0.3), 55)
        self.assertEqual(self._crit_damage(2, 0.7), 37)

    def test_base_crit_rate_is_one_in_twenty_four(self):
        # +0 stage = 1/24: roll 0.03 (< 1/24) crits, roll 0.05 does not.
        self.assertEqual(self._crit_damage(0, 0.03), 55)
        self.assertEqual(self._crit_damage(0, 0.05), 37)

    def test_reuse_fails_and_does_not_stack(self):
        user = _pk("user")
        target = _pk("target")
        move = _move("focus-energy", damage_class="status", power=0)
        self._use(user, target, move)
        _, _, logs = self._use(user, target, move)
        self.assertEqual(user.volatile_statuses.get("critical-stage"), 2)
        self.assertTrue(any("failed" in line for line in logs))

    def test_cleared_on_switch_out(self):
        user = _pk("user")
        target = _pk("target")
        self._use(user, target, _move("focus-energy", damage_class="status", power=0))
        _reset_on_switch_out(user)
        self.assertNotIn("critical-stage", user.volatile_statuses)
        self.assertNotIn("focus-energy", user.volatile_statuses)

    def test_baton_pass_transfers_focus_energy(self):
        user = _pk("user", hp=1000, moves=[_move("baton-pass", damage_class="status", power=0)])
        user.volatile_statuses["focus-energy"] = 1
        user.volatile_statuses["critical-stage"] = 2
        replacement = _pk("replacement", hp=400)
        user.reserves = [ReservePokemon(replacement, 400)]
        target = _pk("target")

        party = party_from_pokemon(user)
        ui = [0]
        _perform_attack(
            user, target, _move("baton-pass", damage_class="status", power=0),
            1000, 200, force_hit=True, force_effect=True,
            ignore_status_restrictions=True, skip_pp=True,
            attacker_party=party, defender_party=party_from_pokemon(target),
            attacker_idx=ui, defender_idx=[0],
        )
        incoming = party.pokemon_at(ui[0])
        self.assertEqual(incoming.name, "replacement")
        self.assertEqual(incoming.volatile_statuses.get("critical-stage"), 2)
        self.assertIn("focus-energy", incoming.volatile_statuses)
        # The outgoing member must not retain the transferred effect.
        self.assertNotIn("critical-stage", user.volatile_statuses)
        self.assertNotIn("focus-energy", user.volatile_statuses)

    def test_serialization_preserves_crit_state(self):
        user = _pk("user")
        target = _pk("target")
        self._use(user, target, _move("focus-energy", damage_class="status", power=0))
        data = json.loads(json.dumps(user.to_dict()))
        restored = PokemonBattleData.from_dict(data)
        self.assertEqual(restored.volatile_statuses.get("critical-stage"), 2)
        self.assertIn("focus-energy", restored.volatile_statuses)

    def test_focus_energy_and_laser_focus_independent(self):
        user = _pk("user")
        target = _pk("target")
        self._use(user, target, _move("focus-energy", damage_class="status", power=0))
        self._use(user, target, _move("laser-focus", damage_class="status", power=0))
        self.assertEqual(user.volatile_statuses.get("critical-stage"), 2)
        self.assertIn("focus-energy", user.volatile_statuses)
        self.assertIn("laser-focus", user.volatile_statuses)


class SubstituteAbsorptionTests(unittest.TestCase):
    """A Substitute absorbs damage; the breaking hit does not overflow."""

    def test_physical_attack_absorbed_by_substitute(self):
        # "fighting" user has no STAB on a normal-type move → 19 damage.
        user = _pk("user", types=["fighting"])
        target = _pk("target")
        target.substitute_hp = 30
        uhp, thp, _ = _hit(user, target, _move("tackle", power=40))
        self.assertEqual(thp, 200)  # body untouched
        self.assertEqual(target.substitute_hp, 30 - 19)

    def test_special_attack_absorbed_by_substitute(self):
        user = _pk("user", types=["fighting"])
        target = _pk("target")
        target.substitute_hp = 30
        uhp, thp, _ = _hit(user, target, _move("psychic", damage_class="special", move_type="psychic", power=40))
        self.assertEqual(thp, 200)
        self.assertEqual(target.substitute_hp, 30 - 19)

    def test_damage_less_than_substitute_hp(self):
        user = _pk("user", types=["fighting"])
        target = _pk("target")
        target.substitute_hp = 50
        uhp, thp, _ = _hit(user, target, _move("tackle", power=40))  # 19 damage
        self.assertEqual(thp, 200)
        self.assertEqual(target.substitute_hp, 50 - 19)

    def test_breaking_hit_does_not_overflow(self):
        user = _pk("user", types=["fighting"])
        target = _pk("target")
        target.substitute_hp = 30
        uhp, thp, logs = _hit(user, target, _move("tackle", power=80))  # 37 damage
        self.assertEqual(thp, 200)  # body untouched (no overflow)
        self.assertEqual(target.substitute_hp, 0)
        self.assertTrue(any("substitute faded" in line for line in logs))

    def test_multi_hit_consumes_substitute_per_hit(self):
        user = _pk("user", types=["fighting"])
        target = _pk("target")
        target.substitute_hp = 30
        # 4 hits × 10 damage: 30 → 20 → 10 → 0 (break), then 4th hit hits body.
        move = _move("multi", power=20, min_hits=4, max_hits=4)
        uhp, thp, _ = _hit(user, target, move)
        self.assertEqual(target.substitute_hp, 0)
        self.assertEqual(thp, 200 - 10)  # only the 4th hit reached the body

    def test_fixed_damage_absorbed_by_substitute(self):
        user = _pk("user")
        target = _pk("target")
        target.substitute_hp = 30
        uhp, thp, _ = _hit(user, target, _move("night-shade", damage_class="special", power=0))
        self.assertEqual(thp, 200)  # 50 fixed damage fully absorbed, no overflow
        self.assertEqual(target.substitute_hp, 0)

    def test_infiltrator_bypasses_substitute(self):
        user = _pk("user", ability="infiltrator")
        target = _pk("target")
        target.substitute_hp = 30
        uhp, thp, _ = _hit(user, target, _move("tackle", power=40))
        self.assertLess(thp, 200)  # body took the hit
        self.assertEqual(target.substitute_hp, 30)  # substitute untouched

    def test_sound_move_bypasses_substitute(self):
        user = _pk("user")
        target = _pk("target")
        target.substitute_hp = 30
        uhp, thp, _ = _hit(user, target, _move("hyper-voice", damage_class="special", power=40))
        self.assertLess(thp, 200)
        self.assertEqual(target.substitute_hp, 30)

    def test_substitute_blocks_secondary_status(self):
        user = _pk("user")
        target = _pk("target")
        target.substitute_hp = 30
        move = _move("flamethrower", damage_class="special", move_type="fire", power=40,
                     ailment="burn", ailment_target="target")
        with patch("src.damage.random.random", return_value=0.99), \
             patch("src.damage.random.uniform", return_value=1.0):
            _perform_attack(
                user, target, move, 1000, 200, force_hit=True, force_effect=True,
                ignore_status_restrictions=True, skip_pp=True,
            )
        self.assertIsNone(target.status)  # burn blocked by substitute

    def test_substitute_preserves_recoil_basis(self):
        # Struggle recoil is based on damage dealt (including substitute).
        user = _pk("user", moves=[_move("tackle")])
        target = _pk("target")
        target.substitute_hp = 30
        # Struggle deals ~19 damage; recoil = damage // 4.
        move = _move("struggle", damage_class="physical", move_type="normal", power=50)
        uhp, thp, logs = _hit(user, target, move)
        self.assertEqual(thp, 200)
        self.assertLess(target.substitute_hp, 30)

    def test_drain_heals_based_on_substitute_damage(self):
        # A draining move still heals the user based on the damage the
        # Substitute absorbed (Gen 8/9), while the body takes nothing.
        user = _pk("user", types=["fighting"])
        target = _pk("target")
        target.substitute_hp = 30
        uhp, thp, _ = _hit(
            user, target,
            _move("giga-drain", damage_class="special", move_type="grass", power=40),
            user_hp=50,
        )
        self.assertEqual(thp, 200)
        self.assertEqual(target.substitute_hp, 11)
        self.assertGreater(uhp, 50)  # drained from the 19 substitute damage

    def test_substitute_break_emits_event(self):
        from src.battle_events import FIELD_CHANGE, begin_recording, stop_recording
        user = _pk("user")
        target = _pk("target")
        target.substitute_hp = 30
        begin_recording(user, target, 1000, 200)
        try:
            _hit(user, target, _move("tackle", power=80))
        finally:
            events = stop_recording()
        self.assertTrue(any(e.type == FIELD_CHANGE and e.status == "substitute-broke" for e in events))

    def test_normal_switch_clears_substitute(self):
        target = _pk("target")
        target.substitute_hp = 30
        _reset_on_switch_out(target)
        self.assertEqual(target.substitute_hp, 0)

    def test_substitute_cost_rounds_for_odd_max_hp(self):
        # Substitute cost = max(1, max_hp // 4). Odd max HP floors correctly.
        user = _pk("user", hp=101)
        target = _pk("target")
        uhp, _, logs = self._substitute_use(user, target, 101)
        self.assertEqual(uhp, 101 - 25)  # 101 // 4 = 25
        self.assertEqual(user.substitute_hp, 25)

    def test_shed_tail_odd_hp_cost_rounds_up(self):
        # Gen 9 Shed Tail costs ceil(max HP / 2): 101 → 51.
        user = _pk("user", hp=101, moves=[_move("shed-tail", damage_class="status", power=0)])
        user.reserves = [ReservePokemon(_pk("replacement", hp=400), 400)]
        target = _pk("target")
        party = party_from_pokemon(user)
        ui = [0]
        with patch("src.damage.random.random", return_value=0.99):
            _perform_attack(
                user, target, _move("shed-tail", damage_class="status", power=0),
                101, 200, force_hit=True, force_effect=True,
                ignore_status_restrictions=True, skip_pp=True,
                attacker_party=party, defender_party=party_from_pokemon(target),
                attacker_idx=ui, defender_idx=[0],
            )
        incoming = party.pokemon_at(ui[0])
        self.assertEqual(incoming.name, "replacement")
        self.assertEqual(incoming.substitute_hp, 51)
        # The benched user paid 51 HP (101 → 50), never healed.
        self.assertEqual(user.current_hp, 50)

    def _substitute_use(self, user, target, user_hp):
        with patch("src.damage.random.random", return_value=0.99):
            return _perform_attack(
                user, target, _move("substitute", damage_class="status", power=0),
                user_hp, 200, force_hit=True, force_effect=True,
                ignore_status_restrictions=True, skip_pp=True,
            )


if __name__ == "__main__":
    unittest.main()
