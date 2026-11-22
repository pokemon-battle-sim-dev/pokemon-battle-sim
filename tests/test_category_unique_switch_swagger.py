"""Strict functional tests for the unique, force-switch, and swagger categories.

These three move categories were previously skipped. This file verifies the
real effects of each move using locally-constructed Move objects (offline, like
``test_move_implementations.py``), so it does not require the local PokéAPI.

Covered here:
  - unique mechanics newly implemented (memento, strength-sap, tar-shot, defog,
    flower-shield, doom-desire, future-sight)
  - force-switch (roar, whirlwind)
  - swagger (flatter, swagger, tar-shot, toxic-thread)
"""

from __future__ import annotations

import unittest

from src.battle import _perform_attack, apply_end_of_turn_effects
from src.models import BattleState, Move, PokemonBattleData, ReservePokemon, Stats
from src.party import party_from_pokemon


def make_move(
    name,
    *,
    move_type="normal",
    damage_class="status",
    power=0,
    accuracy=100,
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
    """Resolve one attack and return the updated HP and battle log."""
    return _perform_attack(
        user, target, move, user_hp, target_hp,
        force_hit=True, force_effect=True, ignore_status_restrictions=True,
    )


class UniqueMechanicTests(unittest.TestCase):
    """The unique-category moves that needed dedicated mechanics."""

    def test_memento_lowers_target_and_faints_user(self):
        """Memento lowers target and faints user."""
        move = make_move("memento", stat_changes={"attack": -2, "sp_attack": -2})
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        user_hp, target_hp, logs = attack(user, target, move)
        self.assertEqual(user_hp, 0, "Memento should faint the user")
        self.assertEqual(target.stat_stages["attack"], -2)
        self.assertEqual(target.stat_stages["sp_attack"], -2)
        self.assertTrue(any("fainted" in line for line in logs))

    def test_strength_sap_heals_user_by_target_attack(self):
        """Strength sap heals user by target attack."""
        move = make_move("strength-sap", stat_changes={"attack": -1})
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", attack=100)
        user_hp, _, logs = attack(user, target, move, user_hp=500)
        self.assertEqual(target.stat_stages["attack"], -1)
        # Heal = target's attack (100, stage -1 -> 66) capped by missing HP.
        self.assertGreater(user_hp, 500, "Strength Sap should heal the user")
        self.assertLessEqual(user_hp, 1000)
        self.assertTrue(any("drained" in line for line in logs))

    def test_strength_sap_blocked_by_heal_block(self):
        """Strength sap blocked by heal block."""
        move = make_move("strength-sap", stat_changes={"attack": -1})
        user = make_pokemon("user", moves=[move])
        user.volatile_statuses["heal-block"] = 3
        target = make_pokemon("target", attack=100)
        user_hp, _, _ = attack(user, target, move, user_hp=500)
        self.assertEqual(user_hp, 500, "Heal Block should prevent Strength Sap heal")

    def test_tar_shot_sets_fire_doubling_state(self):
        """Tar shot sets fire doubling state."""
        move = make_move("tar-shot", stat_changes={"speed": -1})
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.stat_stages["speed"], -1)
        self.assertEqual(target.volatile_statuses.get("tar-shot"), 1)

    def test_tar_shot_doubles_fire_damage(self):
        """Tar shot doubles fire damage."""
        tar = make_move("tar-shot", stat_changes={"speed": -1})
        flamethrower = make_move("flamethrower", move_type="fire", damage_class="special", power=90)
        user = make_pokemon("user", moves=[tar, flamethrower], sp_attack=100)
        target = make_pokemon("target")
        attack(user, target, tar)
        _, target_hp_tarred, _ = attack(user, target, flamethrower)
        target2 = make_pokemon("target2")
        _, target_hp_plain, _ = attack(user, target2, flamethrower)
        damage_tarred = 1000 - target_hp_tarred
        damage_plain = 1000 - target_hp_plain
        # With random spread, tarred damage should be roughly double; assert a
        # generous lower bound so the test is not flaky.
        self.assertGreater(damage_tarred, damage_plain * 1.5,
                           "Tar Shot should double Fire damage")

    def test_defog_clears_entry_hazards_and_screens(self):
        """Defog clears entry hazards and screens."""
        move = make_move("defog", stat_changes={"evasion": -1})
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.side_conditions["spikes"] = 2
        target.side_conditions["stealth-rock"] = 1
        target.battle_effects["screens"] = {"reflect": 3, "light-screen": 3}
        attack(user, target, move)
        self.assertEqual(target.stat_stages["evasion"], -1)
        self.assertNotIn("spikes", target.side_conditions)
        self.assertNotIn("stealth-rock", target.side_conditions)
        self.assertEqual(target.battle_effects.get("screens"), {})

    def test_flower_shield_raises_only_grass_defense(self):
        """Flower shield raises only grass defense."""
        move = make_move("flower-shield", stat_changes={"defense": 1})
        user = make_pokemon("user", types=["grass"], moves=[move])
        target = make_pokemon("target", types=["water"])
        attack(user, target, move)
        self.assertEqual(user.stat_stages["defense"], 1,
                         "Flower Shield should raise the grass user's defense")
        self.assertEqual(target.stat_stages["defense"], 0,
                         "Flower Shield should not raise a non-grass target's defense")

    def test_doom_desire_strikes_two_turns_later(self):
        """Doom desire strikes two turns later."""
        move = make_move("doom-desire", move_type="steel", damage_class="special", power=140)
        user = make_pokemon("user", moves=[move], sp_attack=100)
        target = make_pokemon("target")
        state = BattleState(player_hp=1000, opponent_hp=1000, turn_count=1, winner=None)
        user_hp, target_hp, logs = attack(user, target, move)
        state.player_hp, state.opponent_hp = user_hp, target_hp
        self.assertEqual(state.opponent_hp, 1000,
                         "Doom Desire should not deal damage immediately")
        apply_end_of_turn_effects(state, user, target)
        self.assertEqual(state.opponent_hp, 1000,
                         "Doom Desire should not strike after one turn")
        end_logs = apply_end_of_turn_effects(state, user, target)
        self.assertLess(state.opponent_hp, 1000,
                        "Doom Desire should strike after two turns")
        self.assertTrue(any("struck" in line for line in end_logs))

    def test_future_sight_strikes_two_turns_later(self):
        """Future sight strikes two turns later."""
        move = make_move("future-sight", move_type="psychic", damage_class="special", power=120)
        user = make_pokemon("user", moves=[move], sp_attack=100)
        target = make_pokemon("target")
        state = BattleState(player_hp=1000, opponent_hp=1000, turn_count=1, winner=None)
        user_hp, target_hp, _ = attack(user, target, move)
        state.player_hp, state.opponent_hp = user_hp, target_hp
        self.assertEqual(state.opponent_hp, 1000)
        apply_end_of_turn_effects(state, user, target)
        apply_end_of_turn_effects(state, user, target)
        self.assertLess(state.opponent_hp, 1000,
                        "Future Sight should strike after two turns")


class ForceSwitchMoveTests(unittest.TestCase):
    """roar / whirlwind force the target to switch out."""

    def test_roar_forces_target_switch(self):
        """Roar forces target switch."""
        move = make_move("roar")
        replacement = make_pokemon("replacement", hp=400)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(replacement, 300)]
        target_party = party_from_pokemon(target)  # [target, replacement]
        target_idx = [0]
        _, _, logs = _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            defender_party=target_party, defender_idx=target_idx,
        )
        self.assertEqual(target_idx[0], 1)
        self.assertEqual(target_party.pokemon_at(target_idx[0]).name, "replacement")
        self.assertTrue(any("Go!" in line for line in logs))

    def test_whirlwind_forces_target_switch(self):
        """Whirlwind forces target switch."""
        move = make_move("whirlwind")
        replacement = make_pokemon("replacement", hp=400)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.reserves = [ReservePokemon(replacement, 300)]
        target_party = party_from_pokemon(target)  # [target, replacement]
        target_idx = [0]
        _, _, _ = _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            defender_party=target_party, defender_idx=target_idx,
        )
        self.assertEqual(target_idx[0], 1)
        self.assertEqual(target_party.pokemon_at(target_idx[0]).name, "replacement")


class SwaggerMoveTests(unittest.TestCase):
    """flatter / swagger / tar-shot / toxic-thread raise/lower stats and inflict status."""

    def test_flatter_raises_sp_attack_and_confuses(self):
        """Flatter raises sp attack and confuses."""
        move = make_move("flatter", stat_changes={"sp_attack": 1},
                         stat_change_target="target", ailment="confusion")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.stat_stages["sp_attack"], 1)
        self.assertIn("confusion", target.volatile_statuses)

    def test_swagger_raises_attack_and_confuses(self):
        """Swagger raises attack and confuses."""
        move = make_move("swagger", stat_changes={"attack": 2},
                         stat_change_target="target", ailment="confusion")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.stat_stages["attack"], 2)
        self.assertIn("confusion", target.volatile_statuses)

    def test_tar_shot_lowers_speed(self):
        """Tar shot lowers speed."""
        move = make_move("tar-shot", stat_changes={"speed": -1},
                         stat_change_target="target")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.stat_stages["speed"], -1)
        self.assertEqual(target.volatile_statuses.get("tar-shot"), 1)

    def test_toxic_thread_poisons_and_lowers_speed(self):
        """Toxic thread poisons and lowers speed."""
        move = make_move("toxic-thread", stat_changes={"speed": -1},
                         stat_change_target="target", ailment="poison",
                         ailment_chance=100)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.stat_stages["speed"], -1)
        self.assertEqual(target.status, "poison")


if __name__ == "__main__":
    unittest.main()
