"""Unit tests for damage, effect, and turn-resolution battle mechanics.

Covers the damage formula, type effectiveness, stat stages, status effects,
multihit/charge moves, and end-of-turn resolution. These tests are fully
offline (no PokéAPI required) and construct move/Pokémon objects directly.
"""

import unittest
from unittest.mock import patch

from src.api import _parse_move_data
from src.battle import _perform_attack, _roll_hit_count, _transform, apply_end_of_turn_effects
from src.damage import calculate_damage, stage_multiplier, type_effectiveness
from src.effects import (
    accuracy_check,
    ailment_application_chance,
    apply_stat_changes,
    can_act,
    end_of_turn_status_damage,
    maybe_apply_ailment,
)
from src.models import BattleState, Move, PokemonBattleData, Stats


def make_move(
    name="test-move",
    *,
    move_type="normal",
    damage_class="physical",
    power=80,
    accuracy=100,
    effect_chance=None,
    ailment=None,
    ailment_chance=None,
    ailment_target=None,
    stat_changes=None,
    stat_change_target=None,
    min_hits=1,
    max_hits=1,
    is_charge_move=False,
    accuracy_per_hit=False,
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
        effect_chance=effect_chance,
        effect_entries=["A test effect."],
        stat_changes=stat_changes or {},
        stat_change_target=stat_change_target,
        ailment_target=ailment_target,
        ailment=ailment,
        ailment_chance=ailment_chance,
        min_hits=min_hits,
        max_hits=max_hits,
        is_charge_move=is_charge_move,
        accuracy_per_hit=accuracy_per_hit,
    )


def make_pokemon(
    name,
    *,
    types=None,
    ability="none",
    level=50,
    attack=100,
    defense=100,
    sp_attack=100,
    sp_defense=100,
    speed=100,
    hp=100,
    moves=None,
    status=None,
    weight=0,
    friendship=70,
):
    """Build a battle-ready Pokémon fixture for the test."""
    return PokemonBattleData(
        name=name,
        level=level,
        types=list(types or ["normal"]),
        ability=ability,
        stats=Stats(
            hp=hp,
            attack=attack,
            defense=defense,
            sp_attack=sp_attack,
            sp_defense=sp_defense,
            speed=speed,
        ),
        max_hp=hp,
        moves=list(moves or []),
        weight=weight,
        friendship=friendship,
        status=status,
    )


class DamageMechanicsTests(unittest.TestCase):
    def setUp(self):
        """Prepare a fresh state before each test case."""
        self.attacker = make_pokemon("attacker", types=["fighting"])
        self.defender = make_pokemon("defender")

    def damage(self, move, *, attacker=None, defender=None, hp=100, crit_roll=0.99):
        """Compute damage under deterministic random values."""
        with patch("src.damage.random.random", return_value=crit_roll), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            return calculate_damage(
                attacker or self.attacker,
                defender or self.defender,
                move,
                hp,
            )

    def test_neutral_damage_uses_physical_attack_and_defense(self):
        """Neutral damage uses physical attack and defense."""
        move = make_move(power=80)
        self.assertEqual(self.damage(move), 37)

    def test_special_move_uses_special_stats(self):
        """Special move uses special stats."""
        attacker = make_pokemon("attacker", sp_attack=200, attack=50)
        defender = make_pokemon("defender", sp_defense=100, defense=200)
        move = make_move(damage_class="special", move_type="fire", power=80)
        self.assertEqual(self.damage(move, attacker=attacker, defender=defender), 72)

    def test_stab_and_type_effectiveness_multiply_damage(self):
        """STAB and type effectiveness multiply damage."""
        move = make_move(move_type="fire", power=80)
        attacker = make_pokemon("attacker", types=["fire"])
        defender = make_pokemon("defender", types=["grass"])
        self.assertEqual(self.damage(move, attacker=attacker, defender=defender), 111)

    def test_type_immunity_makes_damage_zero(self):
        """Type immunity makes damage zero."""
        move = make_move(move_type="normal")
        defender = make_pokemon("ghost", types=["ghost"])
        self.assertEqual(self.damage(move, defender=defender), 0)

    def test_levitate_blocks_ground_damage(self):
        """Levitate blocks ground damage."""
        move = make_move(move_type="ground")
        defender = make_pokemon("levitator", ability="levitate")
        self.assertEqual(type_effectiveness("ground", defender.types, "levitate"), 0)
        self.assertEqual(self.damage(move, defender=defender), 0)

    def test_stat_stages_follow_the_standard_multipliers_and_caps(self):
        """Stat stages follow the standard multipliers and caps."""
        self.assertEqual(stage_multiplier(1), 1.5)
        self.assertEqual(stage_multiplier(2), 2.0)
        self.assertAlmostEqual(stage_multiplier(-1), 2 / 3)
        self.assertEqual(stage_multiplier(99), stage_multiplier(6))
        self.assertEqual(stage_multiplier(-99), stage_multiplier(-6))

    def test_attack_stage_changes_damage(self):
        """Attack stage changes damage."""
        attacker = make_pokemon("attacker", types=["fighting"])
        attacker.stat_stages["attack"] = 2
        damage = self.damage(make_move(), attacker=attacker)
        self.assertEqual(damage, 72)

    def test_low_hp_starter_ability_boosts_matching_move_only(self):
        """Low HP starter ability boosts matching move only."""
        attacker = make_pokemon("attacker", ability="blaze")
        fire_move = make_move(move_type="fire")
        water_move = make_move(move_type="water")
        self.assertEqual(self.damage(fire_move, attacker=attacker, hp=33), 55)
        self.assertEqual(self.damage(fire_move, attacker=attacker, hp=34), 37)
        self.assertEqual(self.damage(water_move, attacker=attacker, hp=1), 37)

    def test_burn_reduces_physical_but_not_special_damage(self):
        """Burn reduces physical but not special damage."""
        burned = make_pokemon("attacker", types=["fighting"], status="burn")
        physical = self.damage(make_move(), attacker=burned)
        special = self.damage(
            make_move(damage_class="special"), attacker=burned
        )
        self.assertEqual(physical, 19)
        self.assertEqual(special, 37)

    def test_facade_doubles_when_statused_and_ignores_burn_penalty(self):
        """Facade doubles when statused and ignores burn penalty."""
        burned = make_pokemon("attacker", types=["fighting"], status="burn")
        facade = make_move(name="facade", power=70)
        self.assertEqual(self.damage(facade), 32)
        self.assertEqual(self.damage(facade, attacker=burned), 63)

    def test_hex_and_venoshock_double_against_statused_targets(self):
        """Hex and venoshock double against statused targets."""
        hex_move = make_move(name="hex", move_type="ghost", damage_class="special", power=65)
        venoshock = make_move(name="venoshock", move_type="poison", damage_class="special", power=65)
        poisoned = make_pokemon("poisoned", status="poison")
        ghost_target = make_pokemon("ghost", types=["ghost"])
        self.assertEqual(self.damage(hex_move, defender=ghost_target), 60)
        ghost_target.status = "poison"
        self.assertEqual(self.damage(hex_move, defender=ghost_target), 118)
        self.assertEqual(self.damage(venoshock, defender=poisoned), 59)

    def test_brine_doubles_at_half_hp_or_below(self):
        """Brine doubles at half HP or below."""
        brine = make_move(name="brine", move_type="water", damage_class="special", power=65)
        self.assertEqual(self.damage(brine), 30)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            self.assertEqual(
                calculate_damage(
                    self.attacker,
                    self.defender,
                    brine,
                    100,
                    defender_current_hp=50,
                ),
                59,
            )

    def test_gust_doubles_damage_against_a_flying_charge_target(self):
        """Gust doubles damage against a flying charge target."""
        target = make_pokemon("target")
        target.charging_move = "fly"
        gust = make_move(
            name="gust",
            move_type="flying",
            damage_class="special",
            power=40,
        )
        self.assertEqual(self.damage(gust, defender=make_pokemon("target")), 19)
        self.assertEqual(self.damage(gust, defender=target), 37)

    def test_status_move_deals_no_damage(self):
        """Status move deals no damage."""
        self.assertEqual(self.damage(make_move(damage_class="status")), 0)

    def test_critical_hit_uses_critical_multiplier(self):
        """Critical hit uses critical multiplier."""
        self.assertEqual(self.damage(make_move(), crit_roll=0.0), 55)

    def test_critical_hit_ignores_negative_attack_and_positive_defense_stages(self):
        """Critical hit ignores negative attack and positive defense stages."""
        attacker = make_pokemon("attacker", types=["fighting"])
        attacker.stat_stages["attack"] = -2
        defender = make_pokemon("defender")
        defender.stat_stages["defense"] = 2
        self.assertEqual(
            self.damage(make_move(), attacker=attacker, defender=defender, crit_roll=0.0),
            55,
        )

    def test_fixed_damage_moves_use_their_documented_damage(self):
        """Fixed damage moves use their documented damage."""
        attacker = make_pokemon("attacker", types=["fighting"], level=50)
        self.assertEqual(
            self.damage(
                make_move(name="seismic-toss", move_type="fighting", power=0),
                attacker=attacker,
            ),
            50,
        )
        self.assertEqual(
            self.damage(make_move(name="dragon-rage", move_type="dragon", power=0)),
            40,
        )

    def test_super_fang_uses_current_target_hp(self):
        """Super fang uses current target HP."""
        move = make_move(name="super-fang", power=0)
        self.assertEqual(
            calculate_damage(self.attacker, self.defender, move, 100, defender_current_hp=81),
            40,
        )

    def test_variable_power_moves_use_speed_weight_hp_and_friendship(self):
        """Variable power moves use speed weight HP and friendship."""
        fast = make_pokemon("fast", speed=400)
        slow = make_pokemon("slow", speed=100)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            electro_ball = calculate_damage(
                fast, slow, make_move(name="electro-ball", move_type="electric", power=0), 100
            )
            maximum_electro_ball = calculate_damage(
                fast, slow, make_move(move_type="electric", power=150), 100
            )
            self.assertEqual(electro_ball, maximum_electro_ball)

            heavy = make_pokemon("heavy", weight=1000)
            light = make_pokemon("light", weight=100)
            heavy_slam = calculate_damage(
                heavy, light, make_move(name="heavy-slam", move_type="steel", power=0), 100
            )
            maximum_heavy_slam = calculate_damage(
                heavy, light, make_move(move_type="steel", power=120), 100
            )
            self.assertEqual(heavy_slam, maximum_heavy_slam)

            happy = make_pokemon("happy", friendship=255)
            returned = calculate_damage(
                happy, self.defender, make_move(name="return", power=0), 100
            )
            maximum_return = calculate_damage(
                happy, self.defender, make_move(power=102), 100
            )
            self.assertEqual(returned, maximum_return)

            flail = calculate_damage(
                self.attacker, self.defender, make_move(name="flail", power=0), 1
            )
            maximum_flail = calculate_damage(
                self.attacker, self.defender, make_move(power=200), 1
            )
            self.assertEqual(flail, maximum_flail)

    def test_weather_and_screen_effects_modify_damage(self):
        """Weather and screen effects modify damage."""
        attacker = make_pokemon("attacker", types=["water"])
        defender = make_pokemon("defender")
        move = make_move(move_type="water", damage_class="special", power=80)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            baseline = calculate_damage(attacker, defender, move, 100)
            attacker.battle_effects = {"weather": {"name": "rain", "turns": 5}}
            rain_damage = calculate_damage(attacker, defender, move, 100)
            attacker.battle_effects["screens"] = {"light-screen": 5}
            screened_damage = calculate_damage(attacker, defender, move, 100)
        self.assertGreater(rain_damage, baseline)
        self.assertLess(screened_damage, rain_damage)

    def test_fractional_hp_and_one_hit_ko_damage(self):
        """Fractional HP and one hit KO damage."""
        natures_madness = make_move(name="natures-madness", move_type="fairy", power=0)
        guardian = make_move(name="guardian-of-alola", move_type="fairy", power=0)
        self.assertEqual(
            calculate_damage(self.attacker, self.defender, natures_madness, 100, 81), 40
        )
        self.assertEqual(
            calculate_damage(self.attacker, self.defender, guardian, 100, 81), 60
        )
        fissure = make_move(name="fissure", move_type="ground", power=0)
        self.assertEqual(calculate_damage(self.attacker, self.defender, fissure, 100, 81), 81)

    def test_unsupported_zero_power_move_does_not_fake_normal_damage(self):
        """Unsupported zero power move does not fake normal damage."""
        move = make_move(name="counter", move_type="fighting", power=0)
        self.assertEqual(self.damage(move), 0)

    def test_special_physical_defense_moves_use_the_correct_stat_source(self):
        """Special physical defense moves use the correct stat source."""
        attacker = make_pokemon("attacker", types=["water"], attack=20, defense=200)
        defender = make_pokemon("defender", types=["water"], defense=100, sp_defense=50)
        self.assertEqual(self.damage(make_move(name="body-press", move_type="fighting"), attacker=attacker, defender=defender), 72)
        self.assertEqual(self.damage(make_move(name="foul-play", move_type="dark", power=95), attacker=attacker, defender=defender), 43)
        self.assertEqual(self.damage(make_move(name="psyshock", move_type="psychic", damage_class="special"), attacker=attacker, defender=defender), 37)

    def test_triple_axel_power_increases_with_each_hit(self):
        """Triple axel power increases with each hit."""
        move = make_move(name="triple-axel", move_type="ice", power=20)
        self.assertEqual(self.damage(move), 10)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            damages = [
                calculate_damage(self.attacker, self.defender, move, 100, hit_number=index)
                for index in (1, 2, 3)
            ]
        self.assertEqual(damages, [10, 19, 28])

    def test_critical_foul_play_ignores_target_negative_attack_stage(self):
        """Critical foul play ignores target negative attack stage."""
        attacker = make_pokemon("attacker", attack=20)
        defender = make_pokemon("defender", attack=100)
        defender.stat_stages["attack"] = -2
        damage = self.damage(
            make_move(name="foul-play", move_type="dark", power=95),
            attacker=attacker,
            defender=defender,
            crit_roll=0.0,
        )
        self.assertEqual(damage, 64)


class EffectMechanicsTests(unittest.TestCase):
    def test_accuracy_roll_respects_hit_and_miss_boundaries(self):
        """Accuracy roll respects hit and miss boundaries."""
        move = make_move(accuracy=90)
        with patch("src.effects.random.randint", return_value=90):
            self.assertTrue(accuracy_check(move))
        with patch("src.effects.random.randint", return_value=91):
            self.assertFalse(accuracy_check(move))
        with patch("src.effects.random.randint", return_value=1):
            self.assertTrue(accuracy_check(make_move(accuracy=None)))
        self.assertFalse(accuracy_check(make_move(accuracy=0)))

    def test_accuracy_and_evasion_stages_change_hit_probability(self):
        """Accuracy and evasion stages change hit probability."""
        move = make_move(accuracy=50)
        attacker = make_pokemon("attacker")
        defender = make_pokemon("defender")
        attacker.stat_stages["accuracy"] = 1
        with patch("src.effects.random.randint", return_value=66):
            self.assertTrue(accuracy_check(move, attacker, defender))
        with patch("src.effects.random.randint", return_value=67):
            self.assertFalse(accuracy_check(move, attacker, defender))

        attacker.stat_stages["accuracy"] = 0
        defender.stat_stages["evasion"] = 1
        with patch("src.effects.random.randint", return_value=76):
            self.assertFalse(accuracy_check(make_move(accuracy=100), attacker, defender))

    def test_zero_metadata_chance_means_guaranteed_direct_ailment(self):
        """Zero metadata chance means guaranteed direct ailment."""
        move = make_move(
            name="thunder-wave",
            damage_class="status",
            power=0,
            move_type="electric",
            ailment="paralysis",
            ailment_chance=0,
            effect_chance=0,
        )
        self.assertEqual(ailment_application_chance(move), 100)
        target = make_pokemon("target")
        with patch("src.effects.random.randint", return_value=1):
            self.assertIn("paralysis", maybe_apply_ailment(move, target))
        self.assertEqual(target.status, "paralysis")

    def test_secondary_ailment_uses_ailment_chance(self):
        """Secondary ailment uses ailment chance."""
        move = make_move(ailment="burn", ailment_chance=30, effect_chance=100)
        self.assertEqual(ailment_application_chance(move), 30)
        target = make_pokemon("target")
        with patch("src.effects.random.randint", return_value=30):
            self.assertTrue(maybe_apply_ailment(move, target))
        target.status = None
        with patch("src.effects.random.randint", return_value=31):
            self.assertEqual(maybe_apply_ailment(move, target), "")

    def test_ailments_respect_type_immunities(self):
        """Ailments respect type immunities."""
        cases = [
            ("burn", ["fire"]),
            ("poison", ["poison"]),
            ("poison", ["steel"]),
            ("paralysis", ["electric"]),
            ("freeze", ["ice"]),
        ]
        for ailment, types in cases:
            with self.subTest(ailment=ailment, types=types):
                target = make_pokemon("target", types=types)
                move = make_move(ailment=ailment, ailment_chance=100)
                self.assertIn("immune", maybe_apply_ailment(move, target))
                self.assertIsNone(target.status)

    def test_ailment_does_not_overwrite_existing_status(self):
        """Ailment does not overwrite existing status."""
        target = make_pokemon("target", status="burn")
        self.assertEqual(maybe_apply_ailment(make_move(ailment="poison"), target), "")
        self.assertEqual(target.status, "burn")

    def test_stat_changes_apply_to_documented_side_and_cap_at_six(self):
        """Stat changes apply to documented side and cap at six."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        target.stat_stages["attack"] = 5
        move = make_move(
            damage_class="status",
            power=0,
            stat_changes={"attack": -2},
            stat_change_target="target",
        )
        logs = apply_stat_changes(user, target, move)
        self.assertEqual(target.stat_stages["attack"], 3)
        self.assertEqual(user.stat_stages["attack"], 0)
        self.assertTrue(logs)

        capped = make_move(stat_changes={"speed": 2}, stat_change_target="user")
        user.stat_stages["speed"] = 5
        apply_stat_changes(user, target, capped)
        self.assertEqual(user.stat_stages["speed"], 6)

    def test_move_parser_preserves_zero_accuracy_and_power(self):
        """Move parser preserves zero accuracy and power."""
        move = _parse_move_data(
            "zero-accuracy",
            {
                "power": 0,
                "accuracy": 0,
                "pp": 10,
                "type": {"name": "normal"},
                "damage_class": {"name": "physical"},
                "effect_chance": None,
                "effect_entries": [],
                "stat_changes": [],
                "meta": {"ailment": {"name": "none"}, "ailment_chance": 0},
            },
        )
        self.assertEqual(move.power, 0)
        self.assertEqual(move.accuracy, 0)

    def test_move_parser_reads_multihit_and_charge_metadata(self):
        """Move parser reads multihit and charge metadata."""
        common = {
            "power": 25,
            "accuracy": 100,
            "pp": 15,
            "type": {"name": "grass"},
            "damage_class": {"name": "physical"},
            "effect_chance": None,
            "effect_entries": [],
            "stat_changes": [],
            "meta": {
                "ailment": {"name": "none"},
                "ailment_chance": 0,
                "min_hits": 2,
                "max_hits": 5,
            },
        }
        multi_hit = _parse_move_data("bullet-seed", common)
        self.assertEqual((multi_hit.min_hits, multi_hit.max_hits), (2, 5))

        population_data = dict(common)
        population_data["meta"] = {
            "ailment": {"name": "none"},
            "ailment_chance": 0,
        }
        population = _parse_move_data("population-bomb", population_data)
        self.assertTrue(population.accuracy_per_hit)
        self.assertEqual((population.min_hits, population.max_hits), (1, 10))

        solar_data = dict(common)
        solar_data["effect_entries"] = [{
            "language": {"name": "en"},
            "short_effect": "Charges on the first turn, then attacks on the second turn.",
        }]
        solar_data["meta"] = {"ailment": {"name": "none"}, "ailment_chance": 0}
        self.assertTrue(_parse_move_data("solar-beam", solar_data).is_charge_move)

    def test_variable_multihit_uses_the_common_2_to_5_distribution(self):
        """Variable multihit uses the common 2 to 5 distribution."""
        move = make_move(min_hits=2, max_hits=5)
        with patch("src.battle.random.choices", return_value=[4]) as choices:
            self.assertEqual(_roll_hit_count(move), 4)
        choices.assert_called_once_with((2, 3, 4, 5), weights=(3, 3, 1, 1), k=1)

    def test_move_parser_marks_rest_ailment_as_self_targeted(self):
        """Move parser marks rest ailment as self targeted."""
        move = _parse_move_data(
            "rest",
            {
                "power": None,
                "accuracy": None,
                "pp": 10,
                "type": {"name": "psychic"},
                "damage_class": {"name": "status"},
                "effect_chance": None,
                "effect_entries": [],
                "stat_changes": [],
                "meta": {"ailment": {"name": "sleep"}, "ailment_chance": 0},
            },
        )
        self.assertEqual(move.ailment, "sleep")
        self.assertEqual(move.ailment_target, "user")

    def test_move_parser_infers_stat_change_target_from_effect_text(self):
        """Move parser infers stat change target from effect text."""
        def parsed(name, effect):
            """Parse and return the move metadata from PokéAPI data."""
            return _parse_move_data(
                name,
                {
                    "power": 0,
                    "accuracy": None,
                    "pp": 10,
                    "type": {"name": "normal"},
                    "damage_class": {"name": "status"},
                    "effect_chance": None,
                    "effect_entries": [{
                        "language": {"name": "en"},
                        "short_effect": effect,
                    }],
                    "stat_changes": [{
                        "stat": {"name": "special-attack"},
                        "change": -2,
                    }],
                    "meta": {"ailment": {"name": "none"}, "ailment_chance": 0},
                },
            )

        self.assertEqual(
            parsed("overheat", "Lowers the user's Special Attack by two stages.").stat_change_target,
            "user",
        )
        self.assertEqual(
            parsed("growl", "Lowers the target's Attack by one stage.").stat_change_target,
            "target",
        )

    def test_self_targeted_ailment_is_applied_to_the_user(self):
        """Self targeted ailment is applied to the user."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        move = make_move(
            ailment="sleep",
            ailment_target="user",
            ailment_chance=0,
            damage_class="status",
            power=0,
        )
        log = maybe_apply_ailment(move, target, attacker=user)
        self.assertEqual(user.status, "sleep")
        self.assertIsNone(target.status)
        self.assertIn("User is now sleep", log)

    def test_burn_and_poison_residual_damage(self):
        """Burn and poison residual damage."""
        burned = make_pokemon("burned", status="burn", hp=160)
        poisoned = make_pokemon("poisoned", status="poison", hp=160)
        self.assertEqual(end_of_turn_status_damage(burned, 100, 160)[0], 90)
        self.assertEqual(end_of_turn_status_damage(poisoned, 100, 160)[0], 80)


class TurnResolutionTests(unittest.TestCase):
    def setUp(self):
        """Prepare a fresh state before each test case."""
        self.player = make_pokemon("player", speed=120, moves=[make_move()])
        self.opponent = make_pokemon("opponent", speed=80, moves=[make_move()])
        self.state = BattleState(player_hp=100, opponent_hp=100, turn_count=1, winner=None)

    def test_missed_move_consumes_pp_but_has_no_damage_or_ailment(self):
        """Missed move consumes PP but has no damage or ailment."""
        move = make_move(accuracy=1, ailment="burn", ailment_chance=100)
        self.player.moves = [move]
        with patch("src.effects.random.randint", return_value=100):
            player_hp, opponent_hp, logs = _perform_attack(
                self.player, self.opponent, move, 100, 100
            )
        self.assertEqual(move.current_pp, 19)
        self.assertEqual((player_hp, opponent_hp), (100, 100))
        self.assertIsNone(self.opponent.status)
        self.assertIn("missed", " ".join(logs))

    def test_multihit_move_applies_damage_for_every_hit(self):
        """Multihit move applies damage for every hit."""
        move = make_move(min_hits=3, max_hits=3, power=40)
        self.player.moves = [move]
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, hp, logs = _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(hp, 16)
        self.assertIn("hit 3 times", " ".join(logs))
        self.assertEqual(move.current_pp, 19)

    def test_multihit_move_stops_when_target_faints_mid_sequence(self):
        """Multihit move stops when target faints mid sequence."""
        move = make_move(min_hits=5, max_hits=5, power=40)
        self.player.moves = [move]
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, hp, logs = _perform_attack(self.player, self.opponent, move, 100, 1)
        self.assertEqual(hp, 0)
        self.assertIn("hit 1 times and dealt 1 damage", " ".join(logs))

    def test_multihit_move_rolls_secondary_ailment_per_hit(self):
        """Multihit move rolls secondary ailment per hit."""
        move = make_move(
            name="twineedle",
            move_type="bug",
            power=25,
            min_hits=2,
            max_hits=2,
            ailment="poison",
            ailment_chance=20,
        )
        self.player.moves = [move]
        with patch("src.effects.random.randint", side_effect=[1, 100, 1]), patch(
            "src.damage.random.random", return_value=0.99
        ), patch("src.damage.random.uniform", return_value=1.0):
            _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(self.opponent.status, "poison")

    def test_triple_axel_stops_on_first_failed_hit_accuracy_check(self):
        """Triple axel stops on first failed hit accuracy check."""
        move = make_move(
            name="triple-axel",
            move_type="ice",
            power=20,
            accuracy=90,
            min_hits=3,
            max_hits=3,
            accuracy_per_hit=True,
        )
        self.player.moves = [move]
        with patch("src.effects.random.randint", side_effect=[1, 91]), patch(
            "src.damage.random.random", return_value=0.99
        ), patch("src.damage.random.uniform", return_value=1.0):
            _, hp, logs = _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(hp, 90)
        self.assertIn("hit 1 times", " ".join(logs))
        self.assertIn("missed after 1 hit", " ".join(logs))

    def test_population_bomb_repeats_accuracy_check_until_a_hit_misses(self):
        """Population bomb repeats accuracy check until a hit misses."""
        move = make_move(
            name="population-bomb",
            power=20,
            accuracy=90,
            min_hits=1,
            max_hits=10,
            accuracy_per_hit=True,
        )
        self.player.moves = [move]
        with patch("src.effects.random.randint", side_effect=[1, 1, 91]), patch(
            "src.damage.random.random", return_value=0.99
        ), patch("src.damage.random.uniform", return_value=1.0):
            _, hp, logs = _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(hp, 70)
        self.assertIn("hit 2 times", " ".join(logs))
        self.assertIn("missed after 2 hits", " ".join(logs))

    def test_charge_move_waits_one_turn_then_releases_without_extra_pp(self):
        """Charge move waits one turn then releases without extra PP."""
        solar_beam = make_move(
            name="solar-beam",
            move_type="grass",
            damage_class="special",
            power=120,
            is_charge_move=True,
        )
        other_move = make_move(name="tackle", power=40)
        self.player.moves = [solar_beam, other_move]

        with patch("src.battle.accuracy_check", side_effect=AssertionError("charge turn should not roll accuracy")):
            _, first_turn_hp, first_logs = _perform_attack(
                self.player, self.opponent, solar_beam, 100, 100
            )
        self.assertEqual(first_turn_hp, 100)
        self.assertEqual(solar_beam.current_pp, 19)
        self.assertEqual(self.player.charging_move, "solar-beam")
        self.assertIn("began charging", " ".join(first_logs))

        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, second_turn_hp, second_logs = _perform_attack(
                self.player, self.opponent, other_move, 100, 100
            )
        self.assertLess(second_turn_hp, 100)
        self.assertEqual(solar_beam.current_pp, 19)
        self.assertEqual(other_move.current_pp, 20)
        self.assertIsNone(self.player.charging_move)
        self.assertIn("must finish charging solar beam", " ".join(second_logs).lower())
        self.assertIn("used solar beam", " ".join(second_logs).lower())

    def test_charge_move_miss_on_release_clears_charge_state(self):
        """Charge move miss on release clears charge state."""
        move = make_move(is_charge_move=True, accuracy=1)
        self.player.moves = [move]
        _perform_attack(self.player, self.opponent, move, 100, 100)
        with patch("src.effects.random.randint", return_value=100):
            _, hp, logs = _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(hp, 100)
        self.assertIsNone(self.player.charging_move)
        self.assertIn("missed", " ".join(logs))

    def test_rollout_forces_repeats_and_doubles_power_without_extra_pp(self):
        """Rollout forces repeats and doubles power without extra PP."""
        rollout = make_move(name="rollout", move_type="rock", power=30)
        other_move = make_move(name="tackle", power=40)
        self.player.types = ["rock"]
        self.player.moves = [rollout, other_move]
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, hp_after_first, _ = _perform_attack(
                self.player, self.opponent, rollout, 100, 100
            )
            _, hp_after_second, logs = _perform_attack(
                self.player, self.opponent, other_move, 100, hp_after_first
            )
        self.assertEqual(hp_after_first, 78)
        self.assertEqual(hp_after_second, 36)
        self.assertEqual(rollout.current_pp, 19)
        self.assertEqual(other_move.current_pp, 20)
        self.assertEqual(self.player.consecutive_move_count, 2)
        self.assertIn("must continue rollout", " ".join(logs).lower())

    def test_rollout_sequence_ends_after_five_successful_uses(self):
        """Rollout sequence ends after five successful uses."""
        rollout = make_move(name="rollout", move_type="rock", power=30)
        self.player.types = ["rock"]
        self.player.moves = [rollout]
        target = make_pokemon("target", hp=1000)
        target_hp = 1000
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            for _ in range(5):
                _, target_hp, _ = _perform_attack(
                    self.player, target, rollout, 100, target_hp
                )
        self.assertLess(target_hp, 1000)
        self.assertIsNone(self.player.consecutive_move)
        self.assertEqual(self.player.consecutive_move_count, 0)
        self.assertEqual(rollout.current_pp, 19)

    def test_fury_cutter_doubles_only_when_selected_consecutively(self):
        """Fury cutter doubles only when selected consecutively."""
        fury_cutter = make_move(name="fury-cutter", move_type="bug", power=40)
        other_move = make_move(name="tackle", power=40)
        self.player.moves = [fury_cutter, other_move]
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, after_first, _ = _perform_attack(
                self.player, self.opponent, fury_cutter, 100, 100
            )
            _, after_second, _ = _perform_attack(
                self.player, self.opponent, fury_cutter, 100, after_first
            )
            self.assertEqual(self.player.consecutive_move_count, 2)
            _, after_other, _ = _perform_attack(
                self.player, self.opponent, other_move, 100, after_second
            )
        self.assertEqual(after_first, 81)
        self.assertEqual(after_second, 44)
        self.assertIsNone(self.player.consecutive_move)
        self.assertLess(after_other, after_second)
        self.assertEqual(fury_cutter.current_pp, 18)

    def test_meteor_beam_boosts_special_attack_on_charge_turn_only(self):
        """Meteor beam boosts special attack on charge turn only."""
        move = _parse_move_data(
            "meteor-beam",
            {
                "power": 120,
                "accuracy": 90,
                "pp": 10,
                "type": {"name": "rock"},
                "damage_class": {"name": "special"},
                "effect_chance": None,
                "effect_entries": [{
                    "language": {"name": "en"},
                    "short_effect": (
                        "Requires a turn to charge before attacking. "
                        "Raises the users Special Attack by 1 stage after the first turn."
                    ),
                }],
                "stat_changes": [],
                "meta": {"ailment": {"name": "none"}, "ailment_chance": 0},
            },
        )
        self.assertTrue(move.is_charge_move)
        self.assertFalse(move.stat_changes)
        self.player.moves = [move]
        _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(self.player.stat_stages["sp_attack"], 1)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(self.player.stat_stages["sp_attack"], 1)

    def test_semi_invulnerable_charge_avoids_most_moves_but_allows_counters(self):
        """Semi invulnerable charge avoids most moves but allows counters."""
        self.opponent.charging_move = "fly"
        quick_attack = make_move(name="quick-attack", power=40)
        thunder = make_move(name="thunder", move_type="electric", power=110)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, hp_after_quick_attack, quick_logs = _perform_attack(
                self.player, self.opponent, quick_attack, 100, 100
            )
            _, hp_after_thunder, thunder_logs = _perform_attack(
                self.player, self.opponent, thunder, 100, hp_after_quick_attack
            )
        self.assertEqual(hp_after_quick_attack, 100)
        self.assertLess(hp_after_thunder, hp_after_quick_attack)
        self.assertIn("avoided the attack", " ".join(quick_logs))
        self.assertFalse(any("avoided the attack" in line for line in thunder_logs))

    def test_charge_status_move_doubles_next_electric_attack_once(self):
        """Charge status move doubles next electric attack once."""
        charge = _parse_move_data(
            "charge",
            {
                "power": None,
                "accuracy": None,
                "pp": 20,
                "type": {"name": "electric"},
                "damage_class": {"name": "status"},
                "effect_chance": None,
                "effect_entries": [{
                    "language": {"name": "en"},
                    "short_effect": (
                        "Raises the user's Special Defense by one stage. "
                        "The next Electric-type attack the user uses has double power."
                    ),
                }],
                "stat_changes": [{
                    "stat": {"name": "special-defense"},
                    "change": 1,
                }],
                "meta": {"ailment": {"name": "none"}, "ailment_chance": 0},
            },
        )
        self.assertEqual(charge.stat_change_target, "user")
        self.assertFalse(charge.is_charge_move)
        electric_move = make_move(
            name="thunderbolt",
            move_type="electric",
            damage_class="special",
            power=80,
        )
        self.player.moves = [charge, electric_move]
        self.opponent = make_pokemon("opponent", hp=500)
        _, _, charge_logs = _perform_attack(self.player, self.opponent, charge, 100, 500)
        self.assertTrue(self.player.charged)
        self.assertEqual(self.player.stat_stages["sp_defense"], 1)
        self.assertFalse(any("no noticeable effect" in line for line in charge_logs))

        non_electric = make_move(name="tackle", move_type="normal", power=40)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, after_normal, _ = _perform_attack(
                self.player, self.opponent, non_electric, 100, 500
            )
            self.assertTrue(self.player.charged)
            _, after_electric, _ = _perform_attack(
                self.player, self.opponent, electric_move, 100, after_normal
            )
            self.assertFalse(self.player.charged)
            _, after_next_electric, _ = _perform_attack(
                self.player, self.opponent, electric_move, 100, after_electric
            )
        self.assertLess(after_electric, after_normal)
        self.assertLess(after_next_electric, after_electric)

    def test_charge_status_boost_expires_after_the_following_turn(self):
        """Charge status boost expires after the following turn."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        charge = make_move(name="charge", damage_class="status", power=0)
        _perform_attack(user, target, charge, 100, 100)
        state = BattleState(player_hp=100, opponent_hp=100, turn_count=1, winner=None)

        apply_end_of_turn_effects(state, user, target)
        self.assertTrue(user.charged)
        self.assertEqual(user.charged_turns, 1)

        logs = apply_end_of_turn_effects(state, user, target)
        self.assertFalse(user.charged)
        self.assertEqual(user.charged_turns, 0)
        self.assertTrue(any("Charge effect wore off" in line for line in logs))

    def test_immune_damaging_move_does_not_apply_secondary_effect(self):
        """Immune damaging move does not apply secondary effect."""
        move = make_move(
            move_type="electric",
            ailment="paralysis",
            ailment_chance=100,
        )
        target = make_pokemon("ground", types=["ground"])
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, hp, logs = _perform_attack(self.player, target, move, 100, 100)
        self.assertEqual(hp, 100)
        self.assertIsNone(target.status)
        self.assertTrue(any("doesn't affect" in line for line in logs))
        self.assertFalse(any("dealt 0 damage" in line for line in logs))

    def test_counter_without_matching_hit_reports_failure(self):
        """Counter without matching hit reports failure."""
        move = make_move(name="counter", move_type="fighting", power=0)
        _, hp, logs = _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(hp, 100)
        self.assertTrue(any("no matching hit" in line for line in logs))
        self.assertFalse(any("dealt 0 damage" in line for line in logs))

    def test_immune_status_move_does_not_apply_ailment(self):
        """Immune status move does not apply ailment."""
        move = make_move(
            name="thunder-wave",
            move_type="electric",
            damage_class="status",
            power=0,
            ailment="paralysis",
            ailment_chance=0,
        )
        target = make_pokemon("ground", types=["ground"])
        with patch("src.effects.random.randint", return_value=1):
            _, hp, logs = _perform_attack(self.player, target, move, 100, 100)
        self.assertEqual(hp, 100)
        self.assertIsNone(target.status)
        self.assertTrue(any("doesn't affect" in line for line in logs))

    def test_non_electric_status_moves_can_affect_type_immune_targets(self):
        """Non electric status moves can affect type immune targets."""
        cases = [
            ("glare", "normal", "paralysis", ["ghost"]),
            ("yawn", "normal", "sleep", ["ghost"]),
            ("hypnosis", "psychic", "sleep", ["dark"]),
        ]
        for name, move_type, ailment, target_types in cases:
            with self.subTest(move=name):
                move = make_move(
                    name=name,
                    move_type=move_type,
                    damage_class="status",
                    power=0,
                    ailment=ailment,
                    ailment_chance=0,
                )
                target = make_pokemon("target", types=target_types)
                with patch("src.effects.random.randint", return_value=1):
                    _perform_attack(self.player, target, move, 100, 100)
                if name == "yawn":
                    self.assertIn("yawn", target.volatile_statuses)
                else:
                    self.assertEqual(target.status, ailment)

    def test_status_move_applies_stat_change_and_direct_ailment(self):
        """Status move applies stat change and direct ailment."""
        move = make_move(
            name="test-status",
            damage_class="status",
            power=0,
            stat_changes={"attack": -1},
            stat_change_target="target",
            ailment="paralysis",
            ailment_chance=0,
        )
        with patch("src.effects.random.randint", return_value=1):
            _, hp, logs = _perform_attack(self.player, self.opponent, move, 100, 100)
        self.assertEqual(hp, 100)
        self.assertEqual(self.opponent.stat_stages["attack"], -1)
        self.assertEqual(self.opponent.status, "paralysis")
        self.assertGreaterEqual(len(logs), 3)

    def test_rest_heals_and_puts_the_user_to_sleep(self):
        """Rest heals and puts the user to sleep."""
        move = make_move(
            name="rest",
            move_type="psychic",
            damage_class="status",
            power=0,
            ailment="sleep",
            ailment_target="user",
            ailment_chance=0,
        )
        user = make_pokemon("user", hp=100, status="burn")
        target = make_pokemon("dark-target", types=["dark"])
        _, target_hp, logs = _perform_attack(user, target, move, 40, 100)
        self.assertEqual(user.status, "sleep")
        self.assertEqual(target.status, None)
        self.assertEqual(target_hp, 100)
        self.assertIn("restored", " ".join(logs))

    def test_confusion_can_prevent_action_and_causes_self_damage(self):
        """Confusion can prevent action and causes self damage."""
        user = make_pokemon("confused")
        target = make_pokemon("target")
        user.volatile_statuses["confusion"] = 2
        with patch("src.effects.random.random", return_value=0.1):
            can_move, message = can_act(user)
            self.assertFalse(can_move)
            self.assertIn("hurt itself", message)
        user.volatile_statuses["confusion"] = 2
        with patch("src.effects.random.random", return_value=0.1):
            user_hp, target_hp, logs = _perform_attack(
                user, target, make_move(), 100, 100
            )
        self.assertLess(user_hp, 100)
        self.assertEqual(target_hp, 100)
        self.assertTrue(any("confusion damage" in line.lower() for line in logs))

    def test_yawn_applies_sleep_at_the_end_of_the_following_turn(self):
        """Yawn applies sleep at the end of the following turn."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        yawn = make_move(name="yawn", damage_class="status", power=0, ailment="sleep")
        _perform_attack(user, target, yawn, 100, 100)
        self.assertIsNone(target.status)
        state = BattleState(100, 100, 1, None)
        apply_end_of_turn_effects(state, user, target)
        self.assertIsNone(target.status)
        apply_end_of_turn_effects(state, user, target)
        self.assertEqual(target.status, "sleep")

    def test_protect_and_endure_block_fainting_until_turn_end(self):
        """Protect and endure block fainting until turn end."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        protect = make_move(name="protect", damage_class="status", power=0)
        _perform_attack(user, target, protect, 100, 100)
        _, target_hp, blocked_logs = _perform_attack(
            target, user, make_move(name="tackle", power=200), 100, 100
        )
        self.assertEqual(target_hp, 100)
        self.assertTrue(any("protected itself" in line.lower() for line in blocked_logs))

        target.volatile_statuses["protected"] = 0
        endure = make_move(name="endure", damage_class="status", power=0)
        _perform_attack(target, user, endure, 10, 100)
        _, target_hp, _ = _perform_attack(
            user, target, make_move(name="tackle", power=200), 100, 10
        )
        self.assertEqual(target_hp, 1)

    def test_recover_present_and_final_gambit_resolve_their_hp_effects(self):
        """Recover present and final gambit resolve their HP effects."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        recover = make_move(name="recover", damage_class="status", power=0)
        user.moves = [recover]
        user_hp, target_hp, logs = _perform_attack(user, target, recover, 40, 100)
        self.assertEqual((user_hp, target_hp), (90, 100))
        self.assertTrue(any("restored 50 hp" in line.lower() for line in logs))

        present = make_move(name="present", power=0)
        user.moves = [present]
        with patch("src.battle.random.random", return_value=0.9):
            _, target_hp, logs = _perform_attack(user, target, present, 100, 50, force_hit=True)
        self.assertEqual(target_hp, 75)
        self.assertTrue(any("by 25" in line.lower() for line in logs))

        final_gambit = make_move(name="final-gambit", move_type="fighting", power=0)
        user.moves = [final_gambit]
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            user_hp, target_hp, logs = _perform_attack(
                user, target, final_gambit, 30, 100, force_hit=True
            )
        self.assertEqual((user_hp, target_hp), (0, 70))
        self.assertTrue(any("fainted" in line.lower() for line in logs))

    def test_stockpile_spit_up_and_swallow_share_stored_energy(self):
        """Stockpile spit up and swallow share stored energy."""
        user = make_pokemon("user")
        target = make_pokemon("target")
        stockpile = make_move(name="stockpile", damage_class="status", power=0)
        spit_up = make_move(name="spit-up", damage_class="special", power=0)
        swallow = make_move(name="swallow", damage_class="status", power=0)
        user.moves = [stockpile, spit_up, swallow]

        _perform_attack(user, target, stockpile, 100, 100)
        self.assertEqual(user.stockpile_count, 1)
        self.assertEqual(user.stat_stages["defense"], 1)
        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _, target_hp, _ = _perform_attack(
                user, target, spit_up, 100, 100, force_hit=True
            )
        self.assertLess(target_hp, 100)
        self.assertEqual(user.stockpile_count, 0)
        self.assertEqual(user.stat_stages["defense"], 0)

        _perform_attack(user, target, stockpile, 40, target_hp)
        user_hp, _, logs = _perform_attack(user, target, swallow, 40, target_hp)
        self.assertEqual(user_hp, 65)
        self.assertEqual(user.stockpile_count, 0)
        self.assertTrue(any("restored 25 hp" in line.lower() for line in logs))

    def test_stockpile_removes_only_boosts_that_actually_took_effect(self):
        """Stockpile removes only the defensive boosts that actually took effect."""
        stockpile = make_move(name="stockpile", damage_class="status", power=0)
        spit_up = make_move(name="spit-up", damage_class="special", power=0)
        user = make_pokemon("user", moves=[stockpile, spit_up])
        target = make_pokemon("target")
        # Defense is already maxed (+6): the Stockpile boost does not change it
        # and must not be removed later. Special Defense is at 0 and should be
        # boosted then removed normally.
        user.stat_stages["defense"] = 6
        user.stat_stages["sp_defense"] = 0

        _perform_attack(user, target, stockpile, 100, 100)
        self.assertEqual(user.stat_stages["defense"], 6)
        self.assertEqual(user.stat_stages["sp_defense"], 1)
        self.assertEqual(user.stockpile_stat_boosts, {"sp_defense": 1})

        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _perform_attack(user, target, spit_up, 100, 100, force_hit=True)

        # Only the Special Defense boost is removed; the capped Defense stays +6.
        self.assertEqual(user.stat_stages["defense"], 6)
        self.assertEqual(user.stat_stages["sp_defense"], 0)
        self.assertEqual(user.stockpile_count, 0)

    def test_stockpile_restores_external_stat_drop_after_release(self):
        """Spit Up restores a pre-existing stat drop after removing the Stockpile boost."""
        stockpile = make_move(name="stockpile", damage_class="status", power=0)
        spit_up = make_move(name="spit-up", damage_class="special", power=0)
        user = make_pokemon("user", moves=[stockpile, spit_up])
        target = make_pokemon("target")
        # An external -1 drop on both defenses, then a +1 Stockpile boost.
        user.stat_stages["defense"] = -1
        user.stat_stages["sp_defense"] = -1

        _perform_attack(user, target, stockpile, 100, 100)
        self.assertEqual(user.stat_stages["defense"], 0)
        self.assertEqual(user.stat_stages["sp_defense"], 0)

        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _perform_attack(user, target, spit_up, 100, 100, force_hit=True)

        # Removing the +1 boost leaves the original external -1 drop in place.
        self.assertEqual(user.stat_stages["defense"], -1)
        self.assertEqual(user.stat_stages["sp_defense"], -1)

    def test_stockpile_multiple_layers_remove_correctly(self):
        """Stacking three Stockpiles then Spit Up returns both defenses to baseline."""
        stockpile = make_move(name="stockpile", damage_class="status", power=0)
        spit_up = make_move(name="spit-up", damage_class="special", power=0)
        user = make_pokemon("user", moves=[stockpile, spit_up])
        target = make_pokemon("target")

        for _ in range(3):
            _perform_attack(user, target, stockpile, 100, 100)
        self.assertEqual(user.stockpile_count, 3)
        self.assertEqual(user.stat_stages["defense"], 3)
        self.assertEqual(user.stat_stages["sp_defense"], 3)

        with patch("src.damage.random.random", return_value=0.99), patch(
            "src.damage.random.uniform", return_value=1.0
        ):
            _perform_attack(user, target, spit_up, 100, 100, force_hit=True)

        self.assertEqual(user.stockpile_count, 0)
        self.assertEqual(user.stat_stages["defense"], 0)
        self.assertEqual(user.stat_stages["sp_defense"], 0)

    def test_counter_uses_the_damage_taken_this_turn(self):
        """Counter uses the damage taken this turn."""
        user = make_pokemon("counter-user")
        target = make_pokemon("target", moves=[make_move(name="tackle", power=40)])
        counter = make_move(name="counter", move_type="fighting", power=0)
        user.moves = [counter]

        _, user_hp, _ = _perform_attack(target, user, target.moves[0], 100, 100)
        taken = user.last_damage_taken
        self.assertGreater(taken, 0)
        _, target_hp, logs = _perform_attack(user, target, counter, user_hp, 100)
        self.assertLess(target_hp, 100)
        self.assertTrue(any("dealt" in line.lower() for line in logs))
        self.assertEqual(user.last_damage_taken, taken)

    def test_bide_stores_hits_for_two_turns_then_releases_double_damage(self):
        """Bide stores hits for two turns then releases double damage."""
        user = make_pokemon("bide-user")
        target = make_pokemon("target", moves=[make_move(name="tackle", power=40)])
        bide = make_move(name="bide", move_type="normal", power=0)
        user.moves = [bide]

        _, _, first_logs = _perform_attack(user, target, bide, 100, 100)
        self.assertEqual(user.bide_turns, 2)
        target_hp, user_hp, _ = _perform_attack(target, user, target.moves[0], 100, 100)
        _, _, second_logs = _perform_attack(user, target, bide, user_hp, target_hp)
        self.assertEqual(user.bide_turns, 1)
        target_hp, user_hp, _ = _perform_attack(target, user, target.moves[0], target_hp, user_hp)
        _, remaining_hp, release_logs = _perform_attack(user, target, bide, user_hp, target_hp)
        self.assertEqual(user.bide_turns, 0)
        self.assertLess(remaining_hp, target_hp)
        self.assertTrue(any("began storing" in line.lower() for line in first_logs))
        self.assertTrue(any("storing energy" in line.lower() for line in second_logs))
        self.assertTrue(any("unleashed" in line.lower() for line in release_logs))

    def test_super_fang_uses_the_target_current_hp_in_attack_resolution(self):
        """Super fang uses the target current HP in attack resolution."""
        move = make_move(name="super-fang", power=0)
        target = make_pokemon("target", hp=120)
        _, target_hp, _ = _perform_attack(self.player, target, move, 100, 81)
        self.assertEqual(target_hp, 41)

    def test_transform_copies_stages_ability_types_but_keeps_own_hp(self):
        """Transform copies stages, ability and types but keeps own HP."""
        transform_user = make_pokemon("ditto", ability="limber", hp=120)
        transform_target = make_pokemon("target", ability="levitate", types=["ghost", "poison"])
        transform_target.stat_stages["attack"] = 2
        transform_target.moves = [make_move(name="shadow-ball", move_type="ghost")]
        logs = _transform(transform_user, transform_target)
        self.assertEqual(transform_user.stats.hp, 120)
        self.assertEqual(transform_user.stats.attack, transform_target.stats.attack)
        self.assertEqual(transform_user.stat_stages["attack"], 2)
        self.assertEqual(transform_user.types, ["ghost", "poison"])
        self.assertEqual(transform_user.ability, "levitate")
        self.assertEqual(transform_user.moves[0].current_pp, 5)
        self.assertTrue(logs)

    def test_end_of_turn_updates_both_hp_bars(self):
        """End of turn updates both HP bars."""
        self.player.status = "burn"
        self.opponent.status = "poison"
        self.state.player_hp = 100
        self.state.opponent_hp = 100
        logs = apply_end_of_turn_effects(self.state, self.player, self.opponent)
        self.assertEqual(self.state.player_hp, 94)
        self.assertEqual(self.state.opponent_hp, 88)

    def test_weather_and_grassy_terrain_tick_at_end_of_turn(self):
        """Weather and grassy terrain tick at end of turn."""
        player = make_pokemon("player", hp=100)
        opponent = make_pokemon("opponent", hp=100)
        shared = {
            "weather": {"name": "sandstorm", "turns": 1},
            "terrain": {"name": "grassy", "turns": 1},
        }
        player.battle_effects = shared
        opponent.battle_effects = shared
        state = BattleState(50, 50, 1, None)
        logs = apply_end_of_turn_effects(state, player, opponent)
        self.assertEqual(state.player_hp, 50)
        self.assertEqual(state.opponent_hp, 50)
        self.assertIsNone(player.battle_effects.get("weather"))
        self.assertIsNone(player.battle_effects.get("terrain"))
        self.assertTrue(any("sandstorm" in line.lower() for line in logs))
        self.assertTrue(any("grassy terrain" in line.lower() for line in logs))


if __name__ == "__main__":
    unittest.main()
