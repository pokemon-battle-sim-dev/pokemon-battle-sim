"""Strict functional tests for the formerly-unimplemented moves.

These tests verify that each move produces its documented *effect*, not merely
that the battle engine stops reporting "not implemented yet". They run offline
against locally constructed Move objects, so they do not require the local
PokéAPI to be reachable.
"""

from __future__ import annotations

import unittest
from unittest.mock import patch

from src.battle import _perform_attack, apply_end_of_turn_effects
from src.damage import type_effectiveness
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


def attack(user, target, move, *, user_hp=1000, target_hp=1000, metronome_catalog=None):
    """Resolve one attack and return the updated HP and battle log."""
    return _perform_attack(
        user, target, move, user_hp, target_hp,
        force_hit=True, force_effect=True, ignore_status_restrictions=True,
        metronome_catalog=metronome_catalog,
    )


class ZMoveTests(unittest.TestCase):
    Z_NAMES = [
        "acid-downpour--physical", "acid-downpour--special",
        "all-out-pummeling--physical", "all-out-pummeling--special",
        "black-hole-eclipse--physical", "black-hole-eclipse--special",
        "bloom-doom--physical", "bloom-doom--special",
        "breakneck-blitz--physical", "breakneck-blitz--special",
        "continental-crush--physical", "continental-crush--special",
        "corkscrew-crash--physical", "corkscrew-crash--special",
        "devastating-drake--physical", "devastating-drake--special",
        "gigavolt-havoc--physical", "gigavolt-havoc--special",
        "hydro-vortex--physical", "hydro-vortex--special",
        "inferno-overdrive--physical", "inferno-overdrive--special",
        "never-ending-nightmare--physical", "never-ending-nightmare--special",
        "savage-spin-out--physical", "savage-spin-out--special",
        "shattered-psyche--physical", "shattered-psyche--special",
        "subzero-slammer--physical", "subzero-slammer--special",
        "supersonic-skystrike--physical", "supersonic-skystrike--special",
        "tectonic-rage--physical", "tectonic-rage--special",
        "twinkle-tackle--physical", "twinkle-tackle--special",
    ]

    def test_every_z_move_deals_damage(self):
        """Every z move deals damage."""
        for name in self.Z_NAMES:
            damage_class = "special" if name.endswith("--special") else "physical"
            move = make_move(name, damage_class=damage_class, power=0, move_type="normal")
            user = make_pokemon("user", moves=[move])
            target = make_pokemon("target", types=["rock"])
            with patch("src.damage.random.random", return_value=0.99), patch(
                "src.damage.random.uniform", return_value=1.0
            ):
                _, target_hp, logs = attack(user, target, move)
            self.assertLess(target_hp, 1000, f"{name} should deal damage")
            self.assertFalse(any("not implemented" in line for line in logs), f"{name} should be implemented")


class ItemMoveTests(unittest.TestCase):
    def test_fling_with_item_deals_damage_and_consumes_item(self):
        """Fling with item deals damage and consumes item."""
        move = make_move("fling", damage_class="physical", power=0, move_type="dark")
        user = make_pokemon("user", moves=[move])
        user.held_item = "iron-ball"
        target = make_pokemon("target")
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, target_hp, _ = attack(user, target, move)
        self.assertLess(target_hp, 1000)
        self.assertIsNone(user.held_item)
        self.assertEqual(user.consumed_item, "iron-ball")

    def test_fling_without_item_fails(self):
        """Fling without item fails."""
        move = make_move("fling", damage_class="physical", power=0, move_type="dark")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        _, target_hp, logs = attack(user, target, move)
        self.assertEqual(target_hp, 1000)
        self.assertTrue(any("failed" in line for line in logs))

    def test_bestow_transfers_held_item(self):
        """Bestow transfers held item."""
        move = make_move("bestow")
        user = make_pokemon("user", moves=[move])
        user.held_item = "leftovers"
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertIsNone(user.held_item)
        self.assertEqual(target.held_item, "leftovers")

    def test_trick_swaps_held_items(self):
        """Trick swaps held items."""
        move = make_move("trick")
        user = make_pokemon("user", moves=[move])
        user.held_item = "leftovers"
        target = make_pokemon("target")
        target.held_item = "choice-band"
        attack(user, target, move)
        self.assertEqual(user.held_item, "choice-band")
        self.assertEqual(target.held_item, "leftovers")

    def test_switcheroo_swaps_held_items(self):
        """Switcheroo swaps held items."""
        move = make_move("switcheroo")
        user = make_pokemon("user", moves=[move])
        user.held_item = "toxic-orb"
        target = make_pokemon("target")
        target.held_item = "flame-orb"
        attack(user, target, move)
        self.assertEqual(user.held_item, "flame-orb")
        self.assertEqual(target.held_item, "toxic-orb")

    def test_corrosive_gas_removes_target_item(self):
        """Corrosive gas removes target item."""
        move = make_move("corrosive-gas")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        target.held_item = "leftovers"
        attack(user, target, move)
        self.assertIsNone(target.held_item)
        self.assertEqual(target.consumed_item, "leftovers")

    def test_recycle_recovers_consumed_item(self):
        """Recycle recovers consumed item."""
        move = make_move("recycle")
        user = make_pokemon("user", moves=[move])
        user.consumed_item = "sitrus-berry"
        attack(user, make_pokemon("target"), move)
        self.assertEqual(user.held_item, "sitrus-berry")

    def test_embargo_blocks_item_use(self):
        """Embargo blocks item use."""
        move = make_move("embargo")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("embargo", 0), 0)

    def test_teatime_consumes_both_berries(self):
        """Teatime consumes both berries."""
        move = make_move("teatime")
        user = make_pokemon("user", moves=[move])
        user.held_item = "oran-berry"
        target = make_pokemon("target")
        target.held_item = "sitrus-berry"
        attack(user, target, move)
        self.assertIsNone(user.held_item)
        self.assertIsNone(target.held_item)

    def test_magic_room_negates_items(self):
        """Magic room negates items."""
        move = make_move("magic-room")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.battle_effects.get("magic-room", 0), 0)


class CopyMoveTests(unittest.TestCase):
    def test_copycat_uses_target_last_move(self):
        """Copycat uses target last move."""
        last = make_move("thunderbolt", damage_class="special", power=90, move_type="electric")
        target = make_pokemon("target", moves=[last])
        target.last_used_move = last
        copycat = make_move("copycat")
        user = make_pokemon("user", moves=[copycat])
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, target_hp, logs = attack(user, target, copycat)
        self.assertLess(target_hp, 1000)
        self.assertTrue(any("thunderbolt" in line.lower() for line in logs))

    def test_mirror_move_uses_target_last_move(self):
        """Mirror move uses target last move."""
        last = make_move("flamethrower", damage_class="special", power=90, move_type="fire")
        target = make_pokemon("target", moves=[last])
        target.last_used_move = last
        mirror = make_move("mirror-move")
        user = make_pokemon("user", moves=[mirror])
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, target_hp, _ = attack(user, target, mirror)
        self.assertLess(target_hp, 1000)

    def test_mimic_copies_target_last_move(self):
        """Mimic copies target last move."""
        last = make_move("tackle", damage_class="physical", power=40)
        target = make_pokemon("target", moves=[last])
        target.last_used_move = last
        mimic = make_move("mimic")
        user = make_pokemon("user", moves=[mimic])
        attack(user, target, mimic)
        self.assertTrue(any(m.name == "tackle" for m in user.moves))

    def test_sketch_permanently_learns_target_move(self):
        """Sketch permanently learns target move."""
        last = make_move("surf", damage_class="special", power=90, move_type="water")
        target = make_pokemon("target", moves=[last])
        target.last_used_move = last
        sketch = make_move("sketch")
        user = make_pokemon("user", moves=[sketch])
        attack(user, target, sketch)
        self.assertTrue(any(m.name == "surf" for m in user.moves))

    def test_metronome_calls_a_random_move(self):
        """Metronome calls a random move from the injected catalog."""
        metronome = make_move("metronome")
        user = make_pokemon("user", moves=[metronome, make_move("tackle", damage_class="physical", power=40)])
        target = make_pokemon("target")
        catalog = {
            "earthquake": make_move("earthquake", damage_class="physical", power=100, move_type="ground"),
        }
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            _, _, logs = attack(user, target, metronome, metronome_catalog=catalog)
        self.assertTrue(any("earthquake" in line.lower() for line in logs))

    def test_sleep_talk_calls_another_move(self):
        """Sleep talk calls another move."""
        sleep_talk = make_move("sleep-talk")
        other = make_move("tackle", damage_class="physical", power=40)
        user = make_pokemon("user", moves=[sleep_talk, other], status="sleep")
        target = make_pokemon("target")
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            _, _, logs = attack(user, target, sleep_talk)
        self.assertTrue(any("tackle" in line.lower() for line in logs))

    def test_sleep_talk_fails_when_awake(self):
        """Sleep talk fails when awake."""
        sleep_talk = make_move("sleep-talk")
        user = make_pokemon("user", moves=[sleep_talk])
        target = make_pokemon("target")
        _, _, logs = attack(user, target, sleep_talk)
        self.assertTrue(any("not asleep" in line for line in logs))

    def test_assist_calls_ally_move(self):
        """Assist calls ally move."""
        assist = make_move("assist")
        ally_move = make_move("tackle", damage_class="physical", power=40)
        ally = make_pokemon("ally", moves=[ally_move])
        user = make_pokemon("user", moves=[assist])
        user.reserves = [ReservePokemon(ally, 100)]
        target = make_pokemon("target")
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            _, _, logs = attack(user, target, assist)
        self.assertTrue(any("tackle" in line.lower() for line in logs))

    def test_nature_power_uses_terrain(self):
        """Nature power uses terrain."""
        nature_power = make_move("nature-power")
        user = make_pokemon("user", moves=[nature_power])
        user.battle_effects["terrain"] = {"name": "electric", "turns": 5}
        target = make_pokemon("target", types=["water"])
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, target_hp, logs = attack(user, target, nature_power)
        self.assertLess(target_hp, 1000)
        self.assertTrue(any("thunderbolt" in line.lower() for line in logs))

    def test_me_first_uses_target_selected_move(self):
        """Me first uses target selected move."""
        me_first = make_move("me-first")
        user = make_pokemon("user", moves=[me_first])
        target = make_pokemon("target")
        target.selected_move = make_move("surf", damage_class="special", power=90, move_type="water")
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, target_hp, _ = attack(user, target, me_first)
        self.assertLess(target_hp, 1000)


class ControlMoveTests(unittest.TestCase):
    def test_disable_blocks_last_move(self):
        """Disable blocks last move."""
        disable = make_move("disable")
        last = make_move("tackle", damage_class="physical", power=40)
        user = make_pokemon("user", moves=[disable])
        target = make_pokemon("target", moves=[last])
        target.last_used_move = last
        attack(user, target, disable)
        self.assertGreater(target.disabled_moves.get("tackle", 0), 0)

    def test_encore_forces_repeat(self):
        """Encore forces repeat."""
        encore = make_move("encore")
        last = make_move("tackle", damage_class="physical", power=40)
        user = make_pokemon("user", moves=[encore])
        target = make_pokemon("target", moves=[last])
        target.last_used_move = last
        attack(user, target, encore)
        self.assertEqual(target.encored_move, "tackle")
        self.assertGreater(target.encore_turns, 0)

    def test_spite_reduces_last_move_pp(self):
        """Spite reduces last move PP."""
        spite = make_move("spite")
        last = make_move("tackle", damage_class="physical", power=40)
        last.current_pp = 20
        user = make_pokemon("user", moves=[spite])
        target = make_pokemon("target", moves=[last])
        target.last_used_move = last
        attack(user, target, spite)
        self.assertEqual(target.last_used_move.current_pp, 16)

    def test_torment_prevents_consecutive_use(self):
        """Torment prevents consecutive use."""
        torment = make_move("torment")
        user = make_pokemon("user", moves=[torment])
        target = make_pokemon("target")
        attack(user, target, torment)
        self.assertGreater(target.volatile_statuses.get("torment", 0), 0)

    def test_imprison_blocks_shared_moves(self):
        """Imprison blocks shared moves."""
        imprison = make_move("imprison")
        shared = make_move("tackle", damage_class="physical", power=40)
        user = make_pokemon("user", moves=[imprison, shared])
        target = make_pokemon("target")
        attack(user, target, imprison)
        self.assertGreater(user.volatile_statuses.get("imprison", 0), 0)

    def test_block_prevents_escape(self):
        """Block prevents escape."""
        block = make_move("block")
        user = make_pokemon("user", moves=[block])
        target = make_pokemon("target")
        attack(user, target, block)
        self.assertGreater(target.volatile_statuses.get("escape-prevention", 0), 0)

    def test_mean_look_prevents_escape(self):
        """Mean look prevents escape."""
        mean_look = make_move("mean-look")
        user = make_pokemon("user", moves=[mean_look])
        target = make_pokemon("target")
        attack(user, target, mean_look)
        self.assertGreater(target.volatile_statuses.get("escape-prevention", 0), 0)


class ShadowMoveTests(unittest.TestCase):
    def test_shadow_down_lowers_defense_two_stages(self):
        """Shadow down lowers defense two stages."""
        move = make_move("shadow-down")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.stat_stages["defense"], -2)

    def test_shadow_mist_lowers_evasion_two_stages(self):
        """Shadow mist lowers evasion two stages."""
        move = make_move("shadow-mist")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.stat_stages["evasion"], -2)

    def test_shadow_panic_confuses_target(self):
        """Shadow panic confuses target."""
        move = make_move("shadow-panic")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertIn("confusion", target.volatile_statuses)

    def test_shadow_hold_prevents_escape(self):
        """Shadow hold prevents escape."""
        move = make_move("shadow-hold")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("escape-prevention", 0), 0)

    def test_shadow_shed_removes_screens(self):
        """Shadow shed removes screens."""
        move = make_move("shadow-shed")
        user = make_pokemon("user", moves=[move])
        user.battle_effects["screens"] = {"reflect": 5}
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertNotIn("screens", user.battle_effects)

    def test_shadow_sky_sets_weather(self):
        """Shadow sky sets weather."""
        move = make_move("shadow-sky")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(user.battle_effects.get("weather", {}).get("name"), "shadow-sky")


class FieldEffectMoveTests(unittest.TestCase):
    def test_spikes_stacks_up_to_three(self):
        """Spikes stacks up to three."""
        move = make_move("spikes")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        for expected in (1, 2, 3, 3):
            attack(user, target, move)
            self.assertEqual(target.side_conditions.get("spikes"), expected)

    def test_stealth_rock_single_layer(self):
        """Stealth rock single layer."""
        move = make_move("stealth-rock")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.side_conditions.get("stealth-rock"), 1)

    def test_sticky_web_single_layer(self):
        """Sticky web single layer."""
        move = make_move("sticky-web")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.side_conditions.get("sticky-web"), 1)

    def test_toxic_spikes_stacks_up_to_two(self):
        """Toxic spikes stacks up to two."""
        move = make_move("toxic-spikes")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        attack(user, target, move)
        self.assertEqual(target.side_conditions.get("toxic-spikes"), 2)

    def test_court_change_swaps_side_conditions(self):
        """Court change swaps side conditions."""
        move = make_move("court-change")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        user.side_conditions = {"spikes": 1}
        target.side_conditions = {"stealth-rock": 1}
        attack(user, target, move)
        self.assertEqual(user.side_conditions.get("stealth-rock"), 1)
        self.assertEqual(target.side_conditions.get("spikes"), 1)

    def test_ion_deluge_flags_effect(self):
        """Ion deluge flags effect."""
        move = make_move("ion-deluge")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.battle_effects.get("ion-deluge", 0), 0)

    def test_lucky_chant_flags_effect(self):
        """Lucky chant flags effect."""
        move = make_move("lucky-chant")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.battle_effects.get("lucky-chant", 0), 0)

    def test_magnet_rise_levitates_user(self):
        """Magnet rise levitates user."""
        move = make_move("magnet-rise")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("magnet-rise", 0), 0)

    def test_fairy_lock_prevents_switching(self):
        """Fairy lock prevents switching."""
        move = make_move("fairy-lock")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("fairy-lock", 0), 0)

    def test_heal_block_prevents_healing(self):
        """Heal block prevents healing."""
        move = make_move("heal-block")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("heal-block", 0), 0)


class TypeChangeMoveTests(unittest.TestCase):
    def test_conversion_changes_to_a_move_type(self):
        """Conversion changes to a move type."""
        move = make_move("conversion")
        fire_move = make_move("ember", move_type="fire", damage_class="special", power=40)
        user = make_pokemon("user", moves=[move, fire_move])
        target = make_pokemon("target")
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            attack(user, target, move)
        self.assertEqual(user.types, ["fire"])

    def test_conversion_2_picks_resistant_type(self):
        """Conversion 2 picks resistant type."""
        move = make_move("conversion-2")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        user.last_move_received_type = "water"
        with patch("src.battle.random.choice", side_effect=lambda seq: seq[0]):
            attack(user, target, move)
        self.assertTrue(type_effectiveness("water", user.types) < 1)

    def test_magic_powder_changes_target_to_psychic(self):
        """Magic powder changes target to psychic."""
        move = make_move("magic-powder")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["normal"])
        attack(user, target, move)
        self.assertEqual(target.types, ["psychic"])

    def test_electrify_flags_target_move_as_electric(self):
        """Electrify flags target move as electric."""
        move = make_move("electrify")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("electrify", 0), 0)


class AbilityMoveTests(unittest.TestCase):
    def test_gastro_acid_suppresses_ability(self):
        """Gastro acid suppresses ability."""
        move = make_move("gastro-acid")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", ability="levitate")
        attack(user, target, move)
        self.assertEqual(target.ability, "none")
        self.assertGreater(target.volatile_statuses.get("ability-suppressed", 0), 0)

    def test_simple_beam_changes_ability(self):
        """Simple beam changes ability."""
        move = make_move("simple-beam")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", ability="none")
        attack(user, target, move)
        self.assertEqual(target.ability, "simple")

    def test_doodle_copies_target_ability(self):
        """Doodle copies target ability."""
        move = make_move("doodle")
        user = make_pokemon("user", moves=[move], ability="none")
        target = make_pokemon("target", ability="levitate")
        attack(user, target, move)
        self.assertEqual(user.ability, "levitate")


class FaintAndSwitchMoveTests(unittest.TestCase):
    def test_healing_wish_fully_heals_replacement(self):
        """Healing wish fully heals replacement."""
        move = make_move("healing-wish")
        replacement = make_pokemon("replacement", hp=500)
        user = make_pokemon("user", moves=[move], hp=100)
        user.reserves = [ReservePokemon(replacement, 50)]
        target = make_pokemon("target")
        user_party = party_from_pokemon(user)  # [user, replacement]
        user_idx = [0]
        _, _, logs = _perform_attack(
            user, target, move, 100, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            attacker_party=user_party, attacker_idx=user_idx,
        )
        self.assertTrue(any("healed" in line for line in logs))
        self.assertEqual(user_idx[0], 1)
        self.assertEqual(user_party.pokemon_at(user_idx[0]).name, "replacement")
        self.assertEqual(user_party.pokemon_at(user_idx[0]).current_hp, 500)

    def test_lunar_dance_restores_replacement_pp(self):
        """Lunar dance restores replacement PP."""
        move = make_move("lunar-dance")
        replacement = make_pokemon("replacement", hp=500)
        spent = make_move("tackle", damage_class="physical", power=40)
        spent.current_pp = 0
        replacement.moves = [spent]
        user = make_pokemon("user", moves=[move], hp=100)
        user.reserves = [ReservePokemon(replacement, 50)]
        target = make_pokemon("target")
        user_party = party_from_pokemon(user)  # [user, replacement]
        user_idx = [0]
        _perform_attack(
            user, target, move, 100, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            attacker_party=user_party, attacker_idx=user_idx,
        )
        self.assertEqual(user_idx[0], 1)
        switched = user_party.pokemon_at(user_idx[0])
        self.assertEqual(switched.name, "replacement")
        self.assertEqual(switched.moves[0].current_pp, switched.moves[0].pp)

    def test_revival_blessing_revives_fainted_reserve(self):
        """Revival blessing revives fainted reserve."""
        move = make_move("revival-blessing")
        fainted = make_pokemon("fainted", hp=400)
        user = make_pokemon("user", moves=[move])
        user.reserves = [ReservePokemon(fainted, 0)]
        target = make_pokemon("target")
        user_party = party_from_pokemon(user)  # [user, fainted]
        user_idx = [0]
        _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            attacker_party=user_party, attacker_idx=user_idx,
        )
        self.assertGreater(user_party.pokemon_at(1).current_hp, 0)

    def test_roar_forces_target_switch(self):
        """Roar forces target switch."""
        move = make_move("roar")
        replacement = make_pokemon("replacement", hp=400)
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", hp=1000)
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
        target = make_pokemon("target", hp=1000)
        target.reserves = [ReservePokemon(replacement, 300)]
        target_party = party_from_pokemon(target)  # [target, replacement]
        target_idx = [0]
        _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            defender_party=target_party, defender_idx=target_idx,
        )
        self.assertEqual(target_idx[0], 1)
        self.assertEqual(target_party.pokemon_at(target_idx[0]).name, "replacement")

    def test_baton_pass_transfers_stat_stages(self):
        """Baton pass transfers stat stages."""
        move = make_move("baton-pass")
        replacement = make_pokemon("replacement", hp=400)
        user = make_pokemon("user", moves=[move], hp=1000)
        user.stat_stages["attack"] = 2
        user.reserves = [ReservePokemon(replacement, 300)]
        target = make_pokemon("target")
        user_party = party_from_pokemon(user)  # [user, replacement]
        user_idx = [0]
        _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            attacker_party=user_party, attacker_idx=user_idx,
        )
        self.assertEqual(user_idx[0], 1)
        switched = user_party.pokemon_at(user_idx[0])
        self.assertEqual(switched.name, "replacement")
        self.assertEqual(switched.stat_stages["attack"], 2)

    def test_shed_tail_creates_substitute_and_switches(self):
        """Shed tail creates substitute and switches."""
        move = make_move("shed-tail")
        replacement = make_pokemon("replacement", hp=400)
        user = make_pokemon("user", moves=[move], hp=1000)
        user.reserves = [ReservePokemon(replacement, 300)]
        target = make_pokemon("target")
        user_party = party_from_pokemon(user)  # [user, replacement]
        user_idx = [0]
        _perform_attack(
            user, target, move, 1000, 1000,
            force_hit=True, force_effect=True, ignore_status_restrictions=True,
            attacker_party=user_party, attacker_idx=user_idx,
        )
        self.assertEqual(user_idx[0], 1)
        switched = user_party.pokemon_at(user_idx[0])
        self.assertEqual(switched.name, "replacement")
        self.assertGreater(switched.substitute_hp, 0)


class RedirectionAndMiscMoveTests(unittest.TestCase):
    def test_follow_me_redirects(self):
        """Follow me redirects."""
        move = make_move("follow-me")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("redirection", 0), 0)

    def test_rage_powder_redirects(self):
        """Rage powder redirects."""
        move = make_move("rage-powder")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("redirection", 0), 0)

    def test_spotlight_redirects_to_target(self):
        """Spotlight redirects to target."""
        move = make_move("spotlight")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("redirection", 0), 0)

    def test_helping_hand_boosts_ally(self):
        """Helping hand boosts ally."""
        move = make_move("helping-hand")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("helping-hand", 0), 0)

    def test_dragon_cheer_raises_crit_stage(self):
        """Dragon cheer raises crit stage."""
        move = make_move("dragon-cheer")
        user = make_pokemon("user", moves=[move], types=["dragon"])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("critical-stage", 0), 0)

    def test_mind_reader_locks_on(self):
        """Mind reader locks on."""
        move = make_move("mind-reader")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("lock-on", 0), 0)

    def test_octolock_traps_and_flags(self):
        """Octolock traps and flags."""
        move = make_move("octolock")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("octolock", 0), 0)
        self.assertGreater(target.volatile_statuses.get("escape-prevention", 0), 0)

    def test_octolock_lowers_defense_and_sp_defense_each_turn(self):
        """Octolock lowers the target's Defense and Sp. Def by one stage every turn."""
        move = make_move("octolock")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        # Before any end-of-turn tick the stats are unchanged.
        self.assertEqual(target.stat_stages["defense"], 0)
        self.assertEqual(target.stat_stages["sp_defense"], 0)
        # Each end-of-turn tick lowers both stats by one stage, and the effect
        # persists (it is a permanent trap, not a one-turn timer).
        for expected in (-1, -2, -3):
            state = BattleState(player_hp=1000, opponent_hp=1000, turn_count=1, winner=None)
            apply_end_of_turn_effects(state, user, target)
            self.assertEqual(target.stat_stages["defense"], expected)
            self.assertEqual(target.stat_stages["sp_defense"], expected)
            self.assertGreater(
                target.volatile_statuses.get("octolock", 0), 0,
                "Octolock must persist across turns instead of expiring after one turn",
            )

    def test_trap_moves_persist_across_multiple_turns(self):
        """Block/Mean Look style traps must persist instead of expiring after one turn."""
        for trap_name in ("block", "mean-look", "spider-web", "shadow-hold"):
            with self.subTest(move_name=trap_name):
                move = make_move(trap_name)
                user = make_pokemon("user", moves=[move])
                target = make_pokemon("target")
                attack(user, target, move)
                self.assertGreater(target.volatile_statuses.get("escape-prevention", 0), 0)
                # The trap must still be active after several end-of-turn ticks.
                for _ in range(3):
                    state = BattleState(player_hp=1000, opponent_hp=1000, turn_count=1, winner=None)
                    apply_end_of_turn_effects(state, user, target)
                self.assertGreater(
                    target.volatile_statuses.get("escape-prevention", 0), 0,
                    f"{trap_name} trap must persist across turns instead of expiring after one turn",
                )

    def test_powder_flags_target(self):
        """Powder flags target."""
        move = make_move("powder")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("powder", 0), 0)

    def test_psycho_shift_transfers_status(self):
        """Psycho shift transfers status."""
        move = make_move("psycho-shift")
        user = make_pokemon("user", moves=[move], status="burn")
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertEqual(target.status, "burn")
        self.assertIsNone(user.status)

    def test_pain_split_averages_hp(self):
        """Pain split averages HP."""
        move = make_move("pain-split")
        user = make_pokemon("user", moves=[move], hp=1000)
        target = make_pokemon("target", hp=1000)
        _, defender_hp, _ = attack(user, target, move, user_hp=100, target_hp=500)
        self.assertEqual(defender_hp, 300)

    def test_speed_swap_swaps_speed(self):
        """Speed swap swaps speed."""
        move = make_move("speed-swap")
        user = make_pokemon("user", moves=[move], speed=50)
        target = make_pokemon("target", speed=150)
        attack(user, target, move)
        self.assertEqual(user.stats.speed, 150)
        self.assertEqual(target.stats.speed, 50)

    def test_destiny_bond_flags_user(self):
        """Destiny bond flags user."""
        move = make_move("destiny-bond")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("destiny-bond", 0), 0)

    def test_grudge_flags_user(self):
        """Grudge flags user."""
        move = make_move("grudge")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("grudge", 0), 0)

    def test_magic_coat_flags_user(self):
        """Magic coat flags user."""
        move = make_move("magic-coat")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("magic-coat", 0), 0)

    def test_snatch_flags_user(self):
        """Snatch flags user."""
        move = make_move("snatch")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("snatch", 0), 0)

    def test_after_you_flags_target(self):
        """After you flags target."""
        move = make_move("after-you")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("act-next", 0), 0)

    def test_quash_flags_target_last(self):
        """Quash flags target last."""
        move = make_move("quash")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("act-last", 0), 0)

    def test_foresight_identifies_ghost(self):
        """Foresight identifies ghost."""
        move = make_move("foresight")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["ghost"])
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("identified", 0), 0)

    def test_odor_sleuth_identifies_ghost(self):
        """Odor sleuth identifies ghost."""
        move = make_move("odor-sleuth")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["ghost"])
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("identified", 0), 0)

    def test_miracle_eye_identifies_dark(self):
        """Miracle eye identifies dark."""
        move = make_move("miracle-eye")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target", types=["dark"])
        attack(user, target, move)
        self.assertGreater(target.volatile_statuses.get("miracle-eye", 0), 0)

    def test_substitute_creates_substitute(self):
        """Substitute creates substitute."""
        move = make_move("substitute")
        user = make_pokemon("user", moves=[move], hp=1000)
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.substitute_hp, 0)

    def test_mat_block_protects_first_turn(self):
        """Mat block protects first turn."""
        move = make_move("mat-block")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("mat-block", 0), 0)

    def test_crafty_shield_protects(self):
        """Crafty shield protects."""
        move = make_move("crafty-shield")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("crafty-shield", 0), 0)

    def test_quick_guard_protects(self):
        """Quick guard protects."""
        move = make_move("quick-guard")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("quick-guard", 0), 0)

    def test_wide_guard_protects(self):
        """Wide guard protects."""
        move = make_move("wide-guard")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        attack(user, target, move)
        self.assertGreater(user.volatile_statuses.get("wide-guard", 0), 0)

    def test_instruct_repeats_target_last_move(self):
        """Instruct repeats target last move."""
        instruct = make_move("instruct")
        last = make_move("tackle", damage_class="physical", power=40)
        user = make_pokemon("user", moves=[instruct], hp=1000)
        target = make_pokemon("target", moves=[last], hp=1000)
        target.last_used_move = last
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            user_hp, _, _ = attack(user, target, instruct)
        self.assertLess(user_hp, 1000)

    def test_ally_switch_reports_failure(self):
        """Ally switch reports failure."""
        move = make_move("ally-switch")
        user = make_pokemon("user", moves=[move])
        target = make_pokemon("target")
        _, _, logs = attack(user, target, move)
        self.assertTrue(any("failed" in line for line in logs))


if __name__ == "__main__":
    unittest.main()
