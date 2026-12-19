"""Tests for newly completed moves and non-item condition-dependent branches."""

from __future__ import annotations

import unittest
from unittest.mock import patch

from src.battle import (
    SPREAD_MOVES,
    _perform_attack,
    apply_end_of_turn_effects,
    execute_switch_turn,
    execute_turn,
)
from src.damage import calculate_damage
from src.effects import accuracy_check
from src.models import BattleState, Move, PokemonBattleData, Stats
from src.party import PartyState


def _move(
    name: str,
    *,
    power: int = 60,
    accuracy: int = 100,
    pp: int = 15,
    move_type: str = "normal",
    damage_class: str = "physical",
    priority: int = 0,
    stat_changes: dict[str, int] | None = None,
    stat_change_target: str | None = None,
    ailment: str | None = None,
    is_charge_move: bool = False,
) -> Move:
    return Move(
        name=name,
        power=power,
        accuracy=accuracy,
        pp=pp,
        current_pp=pp,
        move_type=move_type,
        damage_class=damage_class,
        effect_chance=100 if stat_changes else None,
        stat_changes=dict(stat_changes or {}),
        stat_change_target=stat_change_target,
        ailment=ailment,
        priority=priority,
        is_charge_move=is_charge_move,
    )


def _poke(
    name: str,
    *,
    types: list[str] | None = None,
    ability: str = "none",
    hp: int = 200,
    speed: int = 100,
    moves: list[Move] | None = None,
) -> PokemonBattleData:
    return PokemonBattleData(
        name=name,
        level=50,
        types=list(types or ["normal"]),
        ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100, sp_defense=100, speed=speed),
        max_hp=hp,
        current_hp=hp,
        moves=list(moves or []),
    )


class NewlyCompletedMoveTests(unittest.TestCase):
    def test_brutal_swing_is_spread_and_blocked_by_wide_guard(self):
        self.assertIn("brutal-swing", SPREAD_MOVES)
        attacker = _poke("incineroar", types=["fire", "dark"])
        defender = _poke("pikachu", types=["electric"])
        defender.volatile_statuses["wide-guard"] = 1
        _, def_hp, logs = _perform_attack(
            attacker, defender, _move("brutal-swing", move_type="dark"), 200, 200, force_hit=True
        )
        self.assertEqual(def_hp, 200)
        self.assertTrue(any("wide guard" in line.lower() for line in logs))

    def test_silk_trap_blocks_damage_and_lowers_attacker_speed(self):
        attacker = _poke("pikachu")
        defender = _poke("spidops", types=["bug"])
        _perform_attack(
            defender, attacker, _move("silk-trap", power=0, damage_class="status"), 200, 200, force_hit=True
        )
        _, def_hp, logs = _perform_attack(
            attacker, defender, _move("tackle", power=50), 200, 200, force_hit=True
        )
        self.assertEqual(def_hp, 200)
        self.assertEqual(attacker.stat_stages["speed"], -1)
        self.assertTrue(any("protected itself" in line.lower() for line in logs))
        # End of turn clears both protected and variant marker.
        state = BattleState(player_hp=200, opponent_hp=200, turn_count=0, winner=None)
        apply_end_of_turn_effects(state, attacker, defender)
        self.assertNotIn("protected", defender.volatile_statuses)
        self.assertNotIn("silk-trap", defender.volatile_statuses)

    def test_protect_variants_apply_secondary_effects(self):
        cases = [
            ("kings-shield", lambda a, d, hp: self.assertEqual(a.stat_stages["attack"], -1)),
            ("obstruct", lambda a, d, hp: self.assertEqual(a.stat_stages["defense"], -2)),
            ("spiky-shield", lambda a, d, hp: self.assertLess(hp, 200)),
            ("baneful-bunker", lambda a, d, hp: self.assertEqual(a.status, "poison")),
            ("burning-bulwark", lambda a, d, hp: self.assertEqual(a.status, "burn")),
        ]
        for move_name, check in cases:
            with self.subTest(move=move_name):
                attacker = _poke("pikachu")
                defender = _poke("shielder")
                _perform_attack(
                    defender, attacker, _move(move_name, power=0, damage_class="status"), 200, 200, force_hit=True
                )
                atk_hp, def_hp, _ = _perform_attack(
                    attacker, defender, _move("tackle", power=50), 200, 200, force_hit=True
                )
                self.assertEqual(def_hp, 200)
                check(attacker, defender, atk_hp)

    def test_feint_breaks_protect_variant(self):
        attacker = _poke("scizor")
        defender = _poke("spidops")
        _perform_attack(
            defender, attacker, _move("silk-trap", power=0, damage_class="status"), 200, 200, force_hit=True
        )
        _, def_hp, logs = _perform_attack(
            attacker, defender, _move("feint", power=30), 200, 200, force_hit=True
        )
        self.assertLess(def_hp, 200)
        self.assertNotIn("silk-trap", defender.volatile_statuses)
        self.assertTrue(any("pierced" in line.lower() for line in logs))

    def test_syrup_bomb_lowers_speed_for_three_turns(self):
        attacker = _poke("hydrapple", types=["grass", "dragon"])
        defender = _poke("snorlax")
        _, def_hp, logs = _perform_attack(
            attacker,
            defender,
            _move("syrup-bomb", power=60, move_type="grass", damage_class="special"),
            200,
            200,
            force_hit=True,
        )
        self.assertLess(def_hp, 200)
        self.assertEqual(defender.volatile_statuses.get("syrup-bomb"), 3)
        self.assertTrue(any("syrup" in line.lower() for line in logs))

        state = BattleState(player_hp=200, opponent_hp=def_hp, turn_count=0, winner=None)
        for expected_stage in (-1, -2, -3):
            apply_end_of_turn_effects(state, attacker, defender)
            self.assertEqual(defender.stat_stages["speed"], expected_stage)
        self.assertNotIn("syrup-bomb", defender.volatile_statuses)

    def test_grassy_glide_priority_on_grassy_terrain(self):
        slow = _poke("rillaboom", types=["grass"], speed=60)
        fast = _poke("jolteon", types=["electric"], speed=140)
        slow.battle_effects["terrain"] = {"name": "grassy", "turns": 5}
        fast.battle_effects = slow.battle_effects
        glide = _move("grassy-glide", power=55, move_type="grass", priority=0)
        tackle = _move("tackle", power=40, priority=0)
        state = BattleState(player_hp=1, opponent_hp=200, turn_count=0, winner=None)
        with patch("src.damage.random.uniform", return_value=1.0), patch("src.damage.random.random", return_value=0.9):
            logs = execute_turn(state, slow, fast, glide, tackle)
        # Slow Grass-type has only 1 HP, so fast opponent would KO it first
        # unless Grassy Glide gained +1 priority on Grassy Terrain.
        self.assertLess(state.opponent_hp, 200)
        self.assertGreater(len(logs), 0)
        # Quick Guard blocks priority-boosted Grassy Glide.
        fast.volatile_statuses["quick-guard"] = 1
        _, fast_hp, blocked_logs = _perform_attack(slow, fast, glide, 200, 200, force_hit=True)
        self.assertEqual(fast_hp, 200)
        self.assertTrue(any("quick guard" in line.lower() for line in blocked_logs))
        # Flying user is not grounded so Quick Guard does not block it.
        flying_user = _poke("tropius", types=["grass", "flying"], speed=60)
        flying_user.battle_effects = slow.battle_effects
        _, fast_hp, _ = _perform_attack(flying_user, fast, glide, 200, 200, force_hit=True)
        self.assertLess(fast_hp, 200)

    def test_upper_hand_flinches_priority_and_fails_otherwise(self):
        attacker = _poke("hariyama", types=["fighting"])
        defender = _poke("pikachu", types=["electric"])
        upper_hand = _move("upper-hand", power=65, move_type="fighting", priority=3)
        # Fails against non-priority move.
        defender.selected_move = _move("tackle", power=40, priority=0)
        _, def_hp, logs = _perform_attack(attacker, defender, upper_hand, 200, 200, force_hit=True)
        self.assertEqual(def_hp, 200)
        self.assertTrue(any("failed" in line.lower() for line in logs))
        # Succeeds and flinches against priority damaging move.
        defender.selected_move = _move("quick-attack", power=40, priority=1)
        _, def_hp, _ = _perform_attack(attacker, defender, upper_hand, 200, 200, force_hit=True)
        self.assertLess(def_hp, 200)
        self.assertEqual(defender.volatile_statuses.get("flinch"), 1)

    def test_rage_boosts_attack_when_hit_and_clears_on_other_move(self):
        rager = _poke("primeape", types=["fighting"])
        foe = _poke("snorlax")
        _perform_attack(rager, foe, _move("rage", power=20), 200, 200, force_hit=True)
        self.assertEqual(rager.volatile_statuses.get("rage"), 1)
        _perform_attack(foe, rager, _move("tackle", power=20), 200, 200, force_hit=True)
        self.assertEqual(rager.stat_stages["attack"], 1)
        # Using a different move clears Rage.
        _perform_attack(rager, foe, _move("tackle", power=20), 200, 200, force_hit=True)
        self.assertNotIn("rage", rager.volatile_statuses)

    def test_pursuit_hits_switching_target_with_double_power(self):
        lead = _poke("abra", types=["psychic"], hp=200, speed=120)
        bench = _poke("snorlax", hp=200, speed=50)
        pursuer = _poke("tyranitar", types=["rock", "dark"], hp=200, speed=70)
        pursuit = _move("pursuit", power=40, move_type="dark")
        player_party = PartyState([{"id": "p1", "pokemon": lead}, {"id": "p2", "pokemon": bench}])
        opponent_party = PartyState([{"id": "o1", "pokemon": pursuer}])
        p_idx, o_idx = [0], [0]
        state = BattleState(player_hp=200, opponent_hp=200, turn_count=0, winner=None)
        with patch("src.damage.random.uniform", return_value=1.0), patch("src.damage.random.random", return_value=0.9):
            logs = execute_switch_turn(
                state,
                lead,
                pursuer,
                1,
                pursuit,
                player_party=player_party,
                opponent_party=opponent_party,
                player_idx=p_idx,
                opponent_idx=o_idx,
            )
        # Lead took Pursuit damage BEFORE switching (and bench remained untouched).
        self.assertLess(lead.current_hp, 200)
        self.assertEqual(bench.current_hp, 200)
        self.assertTrue(any("it dealt" in line.lower() for line in logs))
        # Normal non-switching hit should deal roughly half as much.
        fresh_lead = _poke("abra", types=["psychic"], hp=200, speed=120)
        with patch("src.damage.random.uniform", return_value=1.0), patch("src.damage.random.random", return_value=0.9):
            normal_dmg = calculate_damage(pursuer, fresh_lead, pursuit, 200, defender_current_hp=200)
        self.assertGreater(200 - lead.current_hp, normal_dmg * 1.5)

    def test_shell_smash_applies_mixed_stat_changes(self):
        user = _poke("cloyster", types=["water", "ice"])
        foe = _poke("pikachu")
        smash = _move(
            "shell-smash",
            power=0,
            damage_class="status",
            stat_changes={"attack": 2, "sp_attack": 2, "speed": 2, "defense": -1, "sp_defense": -1},
            stat_change_target="user",
        )
        _perform_attack(user, foe, smash, 200, 200, force_hit=True, force_effect=True)
        self.assertEqual(user.stat_stages["attack"], 2)
        self.assertEqual(user.stat_stages["sp_attack"], 2)
        self.assertEqual(user.stat_stages["speed"], 2)
        self.assertEqual(user.stat_stages["defense"], -1)
        self.assertEqual(user.stat_stages["sp_defense"], -1)


class MissingConditionMovesTests(unittest.TestCase):
    def test_core_enforcer_suppresses_ability_only_if_target_acted(self):
        zygarde = _poke("zygarde", types=["dragon", "ground"])
        target = _poke("levitator", types=["poison"], ability="levitate")
        move = _move("core-enforcer", power=100, move_type="dragon", damage_class="special")
        # Before target acts -> ability remains.
        target.acted_this_turn = False
        _perform_attack(zygarde, target, move, 200, 200, force_hit=True)
        self.assertEqual(target.ability, "levitate")
        # After target acts -> ability suppressed.
        target.acted_this_turn = True
        _perform_attack(zygarde, target, move, 200, 200, force_hit=True)
        self.assertEqual(target.ability, "none")
        self.assertEqual(target.original_ability, "levitate")

    def test_rapid_spin_clears_hazards_leech_seed_and_trap(self):
        spinner = _poke("donphan", types=["ground"])
        foe = _poke("ferrothorn", types=["grass", "steel"])
        spinner.side_conditions = {"spikes": 2, "stealth-rock": 1, "toxic-spikes": 1, "sticky-web": 1}
        spinner.volatile_statuses = {"leech-seed": 1, "trap": 3}
        spin = _move(
            "rapid-spin",
            power=50,
            move_type="normal",
            stat_changes={"speed": 1},
            stat_change_target="user",
        )
        _perform_attack(spinner, foe, spin, 200, 200, force_hit=True, force_effect=True)
        self.assertEqual(spinner.side_conditions, {})
        self.assertNotIn("leech-seed", spinner.volatile_statuses)
        self.assertNotIn("trap", spinner.volatile_statuses)
        self.assertEqual(spinner.stat_stages["speed"], 1)

    def test_weather_ball_changes_type_and_doubles_power(self):
        user = _poke("castform", types=["normal"])
        grass_target = _poke("bulbasaur", types=["grass"])
        wb = _move("weather-ball", power=50, move_type="normal", damage_class="special")
        with patch("src.damage.random.uniform", return_value=1.0), patch("src.damage.random.random", return_value=0.9):
            clear_dmg = calculate_damage(user, grass_target, wb, 200, defender_current_hp=200)
            user.battle_effects["weather"] = {"name": "sun", "turns": 5}
            sun_dmg = calculate_damage(user, grass_target, wb, 200, defender_current_hp=200)
        # Clear: Normal STAB (1.5x) * 50 BP; Sun: Fire (no STAB) * 100 BP * 1.5 sun * 2.0 SE (~3.8x).
        self.assertGreater(sun_dmg, clear_dmg * 3)

    def test_solar_beam_skips_charge_in_sun_and_halves_in_rain(self):
        user = _poke("venusaur", types=["grass"])
        target = _poke("squirtle", types=["water"])
        solar = _move("solar-beam", power=120, move_type="grass", damage_class="special", is_charge_move=True)
        user.battle_effects["weather"] = {"name": "sun", "turns": 5}
        _, hp_after, _ = _perform_attack(user, target, solar, 200, 200, force_hit=True)
        self.assertIsNone(user.charging_move)
        self.assertLess(hp_after, 200)

        with patch("src.damage.random.uniform", return_value=1.0), patch("src.damage.random.random", return_value=0.9):
            sun_dmg = calculate_damage(user, target, solar, 200, defender_current_hp=200)
            user.battle_effects["weather"] = {"name": "rain", "turns": 5}
            rain_dmg = calculate_damage(user, target, solar, 200, defender_current_hp=200)
        self.assertLess(rain_dmg, sun_dmg)

    def test_rising_voltage_requires_grounded_defender(self):
        user = _poke("regieleki", types=["electric"])
        grounded = _poke("pikachu", types=["normal"])
        levitating = _poke("rotom-mock", types=["normal"], ability="levitate")
        user.battle_effects["terrain"] = {"name": "electric", "turns": 5}
        grounded.battle_effects = user.battle_effects
        levitating.battle_effects = user.battle_effects
        rv = _move("rising-voltage", power=70, move_type="electric", damage_class="special")
        with patch("src.damage.random.uniform", return_value=1.0), patch("src.damage.random.random", return_value=0.9):
            grounded_dmg = calculate_damage(user, grounded, rv, 200, defender_current_hp=200)
            levitating_dmg = calculate_damage(user, levitating, rv, 200, defender_current_hp=200)
        self.assertGreater(grounded_dmg, levitating_dmg * 1.8)


class ConditionBranchRegressionTests(unittest.TestCase):
    def test_ability_interaction_moves(self):
        user = _poke("mew", ability="synchronize")
        foe = _poke("gengar", ability="levitate")
        _perform_attack(user, foe, _move("role-play", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertEqual(user.ability, "levitate")

        user2 = _poke("alakazam", ability="inner-focus")
        foe2 = _poke("gengar", ability="levitate")
        _perform_attack(user2, foe2, _move("skill-swap", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertEqual(user2.ability, "levitate")
        self.assertEqual(foe2.ability, "inner-focus")

        user3 = _poke("durant", ability="swarm")
        foe3 = _poke("pikachu", ability="static")
        _perform_attack(user3, foe3, _move("entrainment", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertEqual(foe3.ability, "swarm")

        foe4 = _poke("pikachu", ability="static")
        _perform_attack(user3, foe4, _move("worry-seed", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertEqual(foe4.ability, "insomnia")

        foe5 = _poke("pikachu", ability="static")
        _perform_attack(user3, foe5, _move("gastro-acid", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertEqual(foe5.ability, "none")

        foe6 = _poke("pikachu", ability="static")
        _perform_attack(user3, foe6, _move("simple-beam", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertEqual(foe6.ability, "simple")

    def test_weather_accuracy_and_aurora_veil(self):
        user = _poke("ninetales-alola", types=["ice"])
        foe = _poke("snorlax")
        # Aurora Veil fails outside hail/snow.
        _perform_attack(user, foe, _move("aurora-veil", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertNotIn("aurora-veil", user.battle_effects.get("screens", {}))
        # Succeeds under hail.
        user.battle_effects["weather"] = {"name": "hail", "turns": 5}
        _perform_attack(user, foe, _move("aurora-veil", power=0, damage_class="status"), 200, 200, force_hit=True)
        self.assertEqual(user.battle_effects["screens"].get("aurora-veil"), 5)
        # Blizzard bypasses accuracy under hail; Thunder & Hurricane under rain.
        self.assertTrue(accuracy_check(_move("blizzard", accuracy=0, move_type="ice"), user, foe))
        user.battle_effects["weather"] = {"name": "rain", "turns": 5}
        self.assertTrue(accuracy_check(_move("thunder", accuracy=0, move_type="electric"), user, foe))
        self.assertTrue(accuracy_check(_move("hurricane", accuracy=0, move_type="flying"), user, foe))


if __name__ == "__main__":
    unittest.main()
