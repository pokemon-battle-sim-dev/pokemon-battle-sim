"""Tests for Ditto's Transform move, Imposter ability and switch-out reversion.

Covers the full Transform lifecycle: copying the target's battle attributes,
restoring the original form on switch-out (manual and forced), Imposter entry
triggering, PP handling, non-pollution of the original data, and the rules for
copying (or refusing to copy) Boss / Dynamax / Tera targets. These tests are
fully offline and construct Pokémon / move objects directly.
"""

import unittest

from src.battle import (
    SWITCH_FORCED,
    SWITCH_MANUAL,
    _apply_entry_abilities,
    _force_switch,
    _reset_on_switch_out,
    _switch_active,
    _transform,
    _transform_target_blocked,
)
from src.models import Move, PokemonBattleData, ReservePokemon, Stats
from src.party import party_from_pokemon


def make_move(name="tackle", *, move_type="normal", power=40, pp=20, damage_class="physical"):
    """Build a minimal move fixture."""
    return Move(
        name=name,
        power=power,
        accuracy=100,
        pp=pp,
        current_pp=pp,
        move_type=move_type,
        damage_class=damage_class,
        effect_chance=None,
        effect_entries=["A test effect."],
        stat_changes={},
        ailment=None,
        ailment_chance=None,
    )


def make_pokemon(name, *, types=None, ability="none", level=50, hp=100, attack=100,
                 defense=100, sp_attack=100, sp_defense=100, speed=100,
                 moves=None, weight=0, status=None, held_item=None):
    """Build a battle-ready Pokémon fixture."""
    return PokemonBattleData(
        name=name,
        level=level,
        types=list(types or ["normal"]),
        ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense,
                    sp_attack=sp_attack, sp_defense=sp_defense, speed=speed),
        max_hp=hp,
        moves=list(moves or []),
        weight=weight,
        status=status,
        held_item=held_item,
    )


class TransformMechanicsTests(unittest.TestCase):
    def test_transform_copies_target_battle_attributes(self):
        """Transform copies types, ability, stats, base stats, weight, stages."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"], hp=120, attack=60)
        target = make_pokemon(
            "gengar", ability="levitate", types=["ghost", "poison"],
            hp=80, attack=130, defense=90, sp_attack=170, sp_defense=95, speed=160,
            weight=40, moves=[make_move("shadow-ball", move_type="ghost", power=80)],
        )
        target.base_stats = {"hp": 60, "attack": 65, "defense": 60,
                             "sp-attack": 130, "sp-defense": 75, "speed": 110}
        target.stat_stages["attack"] = 2

        logs = _transform(ditto, target)

        self.assertTrue(logs)
        self.assertEqual(ditto.transformed_into, "gengar")
        self.assertEqual(ditto.types, ["ghost", "poison"])
        self.assertEqual(ditto.ability, "levitate")
        self.assertEqual(ditto.weight, 40)
        self.assertEqual(ditto.base_stats, target.base_stats)
        self.assertEqual(ditto.stat_stages["attack"], 2)
        # All battle stats are copied except the HP stat (kept from the user).
        self.assertEqual(ditto.stats.hp, 120)
        self.assertEqual(ditto.stats.attack, 130)
        self.assertEqual(ditto.stats.sp_attack, 170)
        self.assertEqual(ditto.stats.speed, 160)
        # Level and identity are preserved, not copied.
        self.assertEqual(ditto.level, 50)
        self.assertEqual(ditto.name, "ditto")

    def test_manual_switch_restores_original_form(self):
        """A transformed Ditto reverts after a manual (player) switch-out."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"], hp=120,
                             moves=[make_move("transform", move_type="normal", power=0)])
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        bulbasaur = make_pokemon("bulbasaur", ability="overgrow", types=["grass", "poison"])
        ditto.reserves = [ReservePokemon(bulbasaur, 100)]

        _transform(ditto, target)
        self.assertEqual(ditto.transformed_into, "gengar")

        party = party_from_pokemon(ditto)  # [ditto, bulbasaur]
        new_idx, _, _ = _switch_active(party, 0, 1, reason=SWITCH_MANUAL, opponent=target, active_hp=60)
        self.assertEqual(new_idx, 1)

        # The benched (outgoing) Ditto is still party slot 0 and is restored.
        restored = party.pokemon_at(0)
        self.assertEqual(restored.name, "ditto")
        self.assertEqual(restored.ability, "limber")
        self.assertEqual(restored.types, ["normal"])
        self.assertIsNone(restored.transformed_into)
        self.assertIsNone(restored.transform_snapshot)
        self.assertEqual([move.name for move in restored.moves], ["transform"])

    def test_forced_switch_restores_original_form(self):
        """A transformed Ditto reverts after a forced switch (Roar/Whirlwind)."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"], hp=120,
                             moves=[make_move("transform", move_type="normal", power=0)])
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        bulbasaur = make_pokemon("bulbasaur", ability="overgrow", types=["grass", "poison"])
        ditto.reserves = [ReservePokemon(bulbasaur, 100)]

        _transform(ditto, target)
        self.assertEqual(ditto.transformed_into, "gengar")

        party = party_from_pokemon(ditto)  # [ditto, bulbasaur]
        new_idx, _, _, switched = _force_switch(party, 0, reason=SWITCH_FORCED, opponent=target, active_hp=55)

        self.assertTrue(switched)
        self.assertEqual(new_idx, 1)
        restored = party.pokemon_at(0)
        self.assertEqual(restored.name, "ditto")
        self.assertEqual(restored.ability, "limber")
        self.assertEqual(restored.types, ["normal"])
        self.assertIsNone(restored.transformed_into)

    def test_damage_status_and_item_preserved_on_revert(self):
        """Reverting restores the form but keeps HP, status and held item."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"], hp=120,
                             status="poison", held_item="leftovers")
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])

        _transform(ditto, target)
        ditto.status = "poison"  # status survives the transform
        _reset_on_switch_out(ditto)

        # Form is restored.
        self.assertEqual(ditto.name, "ditto")
        self.assertEqual(ditto.types, ["normal"])
        self.assertEqual(ditto.ability, "limber")
        # HP (max_hp and the HP stat) and permanent status / item are untouched.
        self.assertEqual(ditto.max_hp, 120)
        self.assertEqual(ditto.stats.hp, 120)
        self.assertEqual(ditto.status, "poison")
        self.assertEqual(ditto.held_item, "leftovers")

    def test_revert_does_not_revive_or_heal(self):
        """Reverting never changes max HP, so a fainted Ditto stays fainted."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"], hp=120)
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        _transform(ditto, target)
        # The copied HP stat differs from the original; reverting must restore
        # the original HP stat (base stat), which is unrelated to current HP.
        ditto.stats.hp = 80
        _restore_via_reset = _reset_on_switch_out(ditto)
        self.assertIsNone(_restore_via_reset)
        self.assertEqual(ditto.stats.hp, 120)
        self.assertEqual(ditto.max_hp, 120)

    def test_imposter_triggers_on_first_entry(self):
        """Imposter auto-transforms a Ditto the moment it enters battle."""
        ditto = make_pokemon("ditto", ability="imposter", types=["normal"], hp=120)
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        logs = _apply_entry_abilities(ditto, target)
        self.assertTrue(any("transformed into" in line.lower() for line in logs))
        self.assertEqual(ditto.transformed_into, "gengar")
        self.assertEqual(ditto.types, ["ghost", "poison"])
        self.assertEqual(ditto.ability, "levitate")

    def test_imposter_retriggers_on_reentry(self):
        """Imposter fires again after the Ditto reverts and re-enters."""
        ditto = make_pokemon("ditto", ability="imposter", types=["normal"], hp=120)
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        _apply_entry_abilities(ditto, target)
        self.assertEqual(ditto.transformed_into, "gengar")

        _reset_on_switch_out(ditto)
        self.assertIsNone(ditto.transformed_into)

        logs = _apply_entry_abilities(ditto, target)
        self.assertTrue(any("transformed into" in line.lower() for line in logs))
        self.assertEqual(ditto.transformed_into, "gengar")

    def test_imposter_stays_untransformed_when_blocked(self):
        """Imposter keeps the original form when the target cannot be copied."""
        # Already-transformed target.
        ditto = make_pokemon("ditto", ability="imposter", types=["normal"])
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        target.transformed_into = "pikachu"
        _apply_entry_abilities(ditto, target)
        self.assertIsNone(ditto.transformed_into)

        # Illusion-disguised target.
        ditto = make_pokemon("ditto", ability="imposter", types=["normal"])
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        target.illusion_disguise = "pikachu"
        _apply_entry_abilities(ditto, target)
        self.assertIsNone(ditto.transformed_into)

        # Target behind a Substitute.
        ditto = make_pokemon("ditto", ability="imposter", types=["normal"])
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        target.substitute_hp = 25
        _apply_entry_abilities(ditto, target)
        self.assertIsNone(ditto.transformed_into)

        # Dynamaxed target.
        ditto = make_pokemon("ditto", ability="imposter", types=["normal"])
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        target.dynamax = True
        _apply_entry_abilities(ditto, target)
        self.assertIsNone(ditto.transformed_into)

    def test_transformed_moves_have_five_pp(self):
        """Copied moves each have 5 PP (current and maximum)."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"])
        target = make_pokemon(
            "gengar", ability="levitate", types=["ghost", "poison"],
            moves=[
                make_move("shadow-ball", move_type="ghost", pp=15),
                make_move("sludge-bomb", move_type="poison", pp=10),
            ],
        )
        _transform(ditto, target)
        self.assertEqual([move.current_pp for move in ditto.moves], [5, 5])
        self.assertEqual([move.pp for move in ditto.moves], [5, 5])

    def test_transform_does_not_pollute_original_data(self):
        """Transforming a copy never mutates the original Pokémon object."""
        original = make_pokemon(
            "ditto", ability="limber", types=["normal"],
            moves=[make_move("transform", move_type="normal", power=0)],
        )
        target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"],
                              moves=[make_move("shadow-ball", move_type="ghost")])

        import copy
        battle_copy = copy.deepcopy(original)
        _transform(battle_copy, target)

        # The battle copy changed, the original did not.
        self.assertEqual(battle_copy.ability, "levitate")
        self.assertEqual(original.ability, "limber")
        self.assertEqual(original.types, ["normal"])
        self.assertEqual([move.name for move in original.moves], ["transform"])
        self.assertIsNone(original.transform_snapshot)
        self.assertIsNone(original.transformed_into)

    def test_normal_boss_can_be_copied(self):
        """A normal Boss's base form is copied; its boss attributes are not."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"])
        boss = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        boss.is_boss = True
        boss.boss_hp_multiplier = 3.0
        boss.boss_damage_multiplier = 1.5

        _transform(ditto, boss)

        # Base form is copied.
        self.assertEqual(ditto.transformed_into, "gengar")
        self.assertEqual(ditto.types, ["ghost", "poison"])
        self.assertEqual(ditto.ability, "levitate")
        # Boss-only attributes are not copied.
        self.assertFalse(ditto.is_boss)
        self.assertEqual(ditto.boss_hp_multiplier, 1.0)
        self.assertEqual(ditto.boss_damage_multiplier, 1.0)

    def test_boss_exclusive_attributes_never_copied(self):
        """Boss phase, script, shield and timer stay at their defaults."""
        ditto = make_pokemon("ditto", ability="limber", types=["normal"])
        boss = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        boss.is_boss = True
        boss.boss_phase = "phase-2"
        boss.boss_action_script = "script-id"
        boss.boss_shield_hp = 500
        boss.boss_turn_timer = 3

        _transform(ditto, boss)

        self.assertIsNone(ditto.boss_phase)
        self.assertIsNone(ditto.boss_action_script)
        self.assertEqual(ditto.boss_shield_hp, 0)
        self.assertEqual(ditto.boss_turn_timer, 0)

    def test_dynamax_and_tera_target_rules(self):
        """Dynamax targets are refused; Tera targets copy the base form only."""
        # Dynamax: transform is blocked.
        ditto = make_pokemon("ditto", ability="limber", types=["normal"])
        dynamax_target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        dynamax_target.dynamax = True
        logs = _transform(ditto, dynamax_target)
        self.assertIsNone(ditto.transformed_into)
        self.assertTrue(any("failed" in line.lower() for line in logs))

        # Gigantamax: transform is blocked too.
        ditto = make_pokemon("ditto", ability="limber", types=["normal"])
        gmax_target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        gmax_target.gigantamax = True
        gmax_target.gigantamax_factor = True
        _transform(ditto, gmax_target)
        self.assertIsNone(ditto.transformed_into)

        # Terastallized: allowed, but the Tera state/type is not copied.
        ditto = make_pokemon("ditto", ability="limber", types=["normal"])
        tera_target = make_pokemon("gengar", ability="levitate", types=["ghost", "poison"])
        tera_target.terastallized = True
        tera_target.tera_type = "fire"
        _transform(ditto, tera_target)
        self.assertEqual(ditto.transformed_into, "gengar")
        self.assertEqual(ditto.types, ["ghost", "poison"])
        self.assertFalse(ditto.terastallized)
        self.assertIsNone(ditto.tera_type)

    def test_transform_target_blocked_covers_all_cases(self):
        """The shared eligibility helper reports the correct block reason."""
        self.assertEqual(_transform_target_blocked(None), "there is no opponent to transform into")

        already = make_pokemon("gengar")
        already.transformed_into = "pikachu"
        self.assertIn("already transformed", _transform_target_blocked(already))

        sub = make_pokemon("gengar")
        sub.substitute_hp = 10
        self.assertIn("substitute", _transform_target_blocked(sub))

        dyna = make_pokemon("gengar")
        dyna.dynamax = True
        self.assertIn("dynamaxed", _transform_target_blocked(dyna).lower())

        normal = make_pokemon("gengar")
        self.assertIsNone(_transform_target_blocked(normal))


if __name__ == "__main__":
    unittest.main()
