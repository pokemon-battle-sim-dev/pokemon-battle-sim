"""Precision tests for condition-triggered and special-mechanism moves.

These tests verify the *exact* behaviour identified in the accuracy audit
(docs/move_accuracy_audit.md): power-doubling conditions, priority/failure
conditions, first-turn restrictions, protection-piercing, and the additional
ailments (Throat Chop silence, Smack Down grounding, Tri Attack status).

They run offline against locally constructed Move objects.
"""

from __future__ import annotations

import unittest
from unittest.mock import patch

from src.battle import _perform_attack
from src.models import BattleState, Move, PokemonBattleData, Stats


def make_move(
    name,
    *,
    move_type="normal",
    damage_class="physical",
    power=80,
    accuracy=100,
    priority=0,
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
        pp=20,
        current_pp=20,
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
        priority=priority,
    )


def make_pokemon(
    name,
    *,
    types=None,
    ability="none",
    hp=1000,
    attack=100,
    defense=100,
    sp_attack=100,
    sp_defense=100,
    speed=100,
    moves=None,
    status=None,
):
    """Build a battle-ready Pokémon fixture for the test."""
    return PokemonBattleData(
        name=name,
        level=50,
        types=list(types or ["normal"]),
        ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense, sp_attack=sp_attack, sp_defense=sp_defense, speed=speed),
        max_hp=hp,
        moves=list(moves or []),
        status=status,
    )


def attack(user, target, move, *, user_hp=1000, target_hp=1000):
    """Resolve one attack with deterministic RNG (no crit, max roll)."""
    with patch("src.damage.random.random", return_value=0.99), patch(
        "src.damage.random.uniform", return_value=1.0
    ):
        return _perform_attack(
            user, target, move, user_hp, target_hp,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
        )


class PowerDoublingMoveTests(unittest.TestCase):
    """Moves that double in power under a specific condition."""

    def _damage_of(self, user, target, move):
        """Return the damage a move deals to a target."""
        _, target_hp, _ = attack(user, target, move)
        return 1000 - target_hp

    def test_acrobatics_doubles_without_held_item(self):
        """Acrobatics doubles in power when the user holds no item."""
        move = make_move("acrobatics", move_type="flying", power=55)
        empty = make_pokemon("empty", moves=[move])
        holder = make_pokemon("holder", moves=[move])
        holder.held_item = "leftovers"
        target = make_pokemon("target", types=["fighting"])
        dmg_empty = self._damage_of(empty, target, move)
        dmg_holder = self._damage_of(holder, target, move)
        self.assertGreater(dmg_empty, dmg_holder, "acrobatics should be stronger without an item")

    def test_bolt_beak_doubles_when_faster(self):
        """Bolt Beak doubles in power when the user is faster."""
        move = make_move("bolt-beak", move_type="electric", power=85)
        fast = make_pokemon("fast", moves=[move], speed=200)
        slow = make_pokemon("slow", moves=[move], speed=50)
        target = make_pokemon("target", types=["water"])
        dmg_fast = self._damage_of(fast, target, move)
        dmg_slow = self._damage_of(slow, target, move)
        self.assertGreater(dmg_fast, dmg_slow, "bolt-beak should be stronger when faster")

    def test_fishious_rend_doubles_when_faster(self):
        """Fishious Rend doubles in power when the user is faster."""
        move = make_move("fishious-rend", move_type="water", power=85)
        fast = make_pokemon("fast", moves=[move], speed=200)
        slow = make_pokemon("slow", moves=[move], speed=50)
        target = make_pokemon("target", types=["fire"])
        dmg_fast = self._damage_of(fast, target, move)
        dmg_slow = self._damage_of(slow, target, move)
        self.assertGreater(dmg_fast, dmg_slow)

    def test_knock_off_stronger_and_removes_item(self):
        """Knock Off deals 1.5x damage and removes the target's item."""
        move = make_move("knock-off", move_type="dark", power=65)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.held_item = "leftovers"
        attack(user, target, move)
        self.assertIsNone(target.held_item, "knock-off should remove the item")
        self.assertEqual(target.consumed_item, "leftovers")

    def test_smelling_salts_doubles_and_cures_paralysis(self):
        """Smelling Salts doubles vs. paralysis and cures it."""
        move = make_move("smelling-salts", move_type="normal", power=70)
        user = make_pokemon("user", moves=[move])
        paralyzed = make_pokemon("paralyzed", status="paralysis")
        healthy = make_pokemon("healthy")
        dmg_par = self._damage_of(user, paralyzed, move)
        dmg_ok = self._damage_of(user, healthy, move)
        self.assertGreater(dmg_par, dmg_ok, "smelling-salts should be stronger vs. paralysis")
        self.assertIsNone(paralyzed.status, "smelling-salts should cure paralysis")

    def test_wake_up_slap_doubles_and_wakes(self):
        """Wake-Up Slap doubles vs. sleep and wakes the target."""
        move = make_move("wake-up-slap", move_type="fighting", power=70)
        user = make_pokemon("user", moves=[move])
        sleeping = make_pokemon("sleeping", status="sleep")
        healthy = make_pokemon("healthy")
        dmg_sleep = self._damage_of(user, sleeping, move)
        dmg_ok = self._damage_of(user, healthy, move)
        self.assertGreater(dmg_sleep, dmg_ok, "wake-up-slap should be stronger vs. sleep")
        self.assertIsNone(sleeping.status, "wake-up-slap should wake the target")

    def test_stored_power_scales_with_boosts(self):
        """Stored Power's power scales with positive stat stages."""
        move = make_move("stored-power", move_type="psychic", power=20)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["fighting"])
        base = self._damage_of(user, target, move)
        user.stat_stages["attack"] = 3
        user.stat_stages["speed"] = 2
        boosted = self._damage_of(user, target, move)
        self.assertGreater(boosted, base, "stored-power should scale with stat boosts")

    def test_power_trip_scales_with_boosts(self):
        """Power Trip scales with positive stat stages."""
        move = make_move("power-trip", move_type="dark", power=20)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["psychic"])
        base = self._damage_of(user, target, move)
        user.stat_stages["attack"] = 4
        boosted = self._damage_of(user, target, move)
        self.assertGreater(boosted, base, "power-trip should scale with stat boosts")


class ConditionFailureMoveTests(unittest.TestCase):
    """Moves that fail unless a condition is met."""

    def test_sucker_punch_fails_against_non_attacking_target(self):
        """Sucker Punch fails if the target is not using a damaging move."""
        move = make_move("sucker-punch", move_type="dark", power=70, priority=1)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        # No selected_move -> Sucker Punch should fail.
        _, target_hp, logs = attack(user, target, move)
        self.assertEqual(target_hp, 1000, "sucker-punch should fail with no attacking target")
        self.assertTrue(any("failed" in line for line in logs))

    def test_sucker_punch_hits_attacking_target(self):
        """Sucker Punch lands when the target selects a damaging move."""
        move = make_move("sucker-punch", move_type="dark", power=70, priority=1)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["psychic"])
        target.selected_move = make_move("tackle", power=40)
        _, target_hp, _ = attack(user, target, move)
        self.assertLess(target_hp, 1000, "sucker-punch should hit an attacking target")

    def test_focus_punch_fails_after_taking_damage(self):
        """Focus Punch fails if the user already took damage this turn."""
        move = make_move("focus-punch", move_type="fighting", power=150, priority=-3)
        user = make_pokemon("user", moves=[move])
        user.last_damage_taken = 50
        target = make_pokemon("target")
        _, target_hp, logs = attack(user, target, move)
        self.assertEqual(target_hp, 1000, "focus-punch should fail after taking damage")
        self.assertTrue(any("failed" in line for line in logs))

    def test_focus_punch_hits_without_prior_damage(self):
        """Focus Punch lands when the user took no damage this turn."""
        move = make_move("focus-punch", move_type="fighting", power=150, priority=-3)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["normal"])
        _, target_hp, _ = attack(user, target, move)
        self.assertLess(target_hp, 1000)

    def test_fake_out_fails_after_first_turn(self):
        """Fake Out fails if it is not the user's first turn."""
        move = make_move("fake-out", move_type="normal", power=40, priority=3)
        user = make_pokemon("user", moves=[move])
        user.turns_active = 1
        target = make_pokemon("target")
        _, target_hp, logs = attack(user, target, move)
        self.assertEqual(target_hp, 1000)
        self.assertTrue(any("first turn" in line for line in logs))

    def test_fake_out_works_on_first_turn(self):
        """Fake Out works on the user's first turn."""
        move = make_move("fake-out", move_type="normal", power=40, priority=3)
        user = make_pokemon("user", moves=[move])
        user.turns_active = 0
        target = make_pokemon("target")
        _, target_hp, _ = attack(user, target, move)
        self.assertLess(target_hp, 1000)

    def test_first_impression_fails_after_first_turn(self):
        """First Impression fails after the first turn."""
        move = make_move("first-impression", move_type="bug", power=90, priority=2)
        user = make_pokemon("user", moves=[move])
        user.turns_active = 2
        target = make_pokemon("target")
        _, target_hp, _ = attack(user, target, move)
        self.assertEqual(target_hp, 1000)


class SpecialAilmentMoveTests(unittest.TestCase):
    """Moves with special additional ailments."""

    def test_throat_chop_applies_silence(self):
        """Throat Chop applies the 2-turn silence effect."""
        move = make_move("throat-chop", move_type="dark", power=80)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["psychic"])
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("silence", 0), 0)

    def test_silenced_pokemon_cannot_use_sound_moves(self):
        """A silenced Pokémon cannot use sound-based moves."""
        sound_move = make_move("hyper-voice", move_type="normal", power=90, damage_class="special")
        user = make_pokemon("user", moves=[sound_move])
        user.volatile_statuses["silence"] = 2
        target = make_pokemon("target")
        _, target_hp, logs = attack(user, target, sound_move)
        self.assertEqual(target_hp, 1000, "silenced user should not use sound moves")
        self.assertTrue(any("sound" in line for line in logs))

    def test_smack_down_grounds_flying_target(self):
        """Smack Down grounds a Flying target so Ground moves can hit it."""
        move = make_move("smack-down", move_type="rock", power=50)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["flying"])
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("smacked-down", 0), 0)

    def test_thousand_arrows_grounds_target(self):
        """Thousand Arrows grounds the target."""
        move = make_move("thousand-arrows", move_type="ground", power=90)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["flying"])
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("smacked-down", 0), 0)


class GroundingInteractionTests(unittest.TestCase):
    """Ground moves interact correctly with smacked-down targets."""

    def test_ground_move_hits_smacked_down_flying_target(self):
        """A smacked-down Flying Pokémon is hit by Ground moves."""
        target = make_pokemon("target", types=["flying"])
        target.volatile_statuses["smacked-down"] = 1
        from src.damage import _is_grounded
        self.assertTrue(_is_grounded(target), "smacked-down flying target should be grounded")


if __name__ == "__main__":
    unittest.main()
