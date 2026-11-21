"""Parity tests: fast mode and normal-speed mode must converge on identical state.

The normal-speed mode only *records* events while the engine runs; it must never
change any battle outcome. These tests run the exact same turn twice — once with
recording disabled (fast) and once enabled (normal) — under an identical RNG
seed, and assert that every piece of battle state (HP, stat stages, status, PP,
types, winner) is byte-for-byte identical.
"""

import random
import unittest
from copy import deepcopy

from src.battle import apply_end_of_turn_effects, execute_turn
from src.battle_events import begin_recording, stop_recording
from src.models import BattleState, Move, PokemonBattleData, Stats


def make_move(name, *, move_type="normal", damage_class="physical", power=40, pp=20,
              stat_changes=None, stat_change_target=None, ailment=None,
              ailment_chance=None, ailment_target=None, priority=0, max_hits=1):
    return Move(
        name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
        move_type=move_type, damage_class=damage_class, effect_chance=None,
        effect_entries=["x"], stat_changes=stat_changes or {},
        stat_change_target=stat_change_target, ailment_target=ailment_target,
        ailment=ailment, ailment_chance=ailment_chance, min_hits=1,
        max_hits=max_hits, priority=priority,
    )


def make_pokemon(name, *, hp=200, types=None, ability="none", moves=None, speed=100,
                 attack=100, defense=100, sp_attack=100, sp_defense=100):
    return PokemonBattleData(
        name=name, level=50, types=list(types or ["normal"]), ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense,
                    sp_attack=sp_attack, sp_defense=sp_defense, speed=speed),
        max_hp=hp, moves=list(moves or []),
    )


def snapshot(player, opponent, state):
    return {
        "player_hp": state.player_hp,
        "opponent_hp": state.opponent_hp,
        "winner": state.winner,
        "player_stages": dict(player.stat_stages),
        "opponent_stages": dict(opponent.stat_stages),
        "player_status": player.status,
        "opponent_status": opponent.status,
        "player_pp": [m.current_pp for m in player.moves],
        "opponent_pp": [m.current_pp for m in opponent.moves],
        "player_types": list(player.types),
        "opponent_types": list(opponent.types),
        "player_ability": player.ability,
        "opponent_ability": opponent.ability,
    }


def run_turn(player_moves, opponent_moves, *, recording, player_hp=200, opponent_hp=200):
    # Deepcopy the move objects: the engine mutates ``current_pp`` in place, and
    # the two runs must start from identical, independent fixtures.
    player = make_pokemon("player", moves=deepcopy(list(player_moves)), speed=120)
    opponent = make_pokemon("opponent", moves=deepcopy(list(opponent_moves)), speed=100)
    state = BattleState(player_hp=player_hp, opponent_hp=opponent_hp,
                        turn_count=1, winner=None)
    random.seed(12345)
    if recording:
        begin_recording(player, opponent, state.player_hp, state.opponent_hp)
    execute_turn(state, player, opponent, player.moves[0], opponent.moves[0])
    apply_end_of_turn_effects(state, player, opponent)
    if recording:
        stop_recording()
    return snapshot(player, opponent, state)


class ModeParityTests(unittest.TestCase):
    def assert_same_battle(self, player_moves, opponent_moves, **kwargs):
        fast = run_turn(player_moves, opponent_moves, recording=False, **kwargs)
        normal = run_turn(player_moves, opponent_moves, recording=True, **kwargs)
        self.assertEqual(fast, normal)

    def test_plain_damage_parity(self):
        self.assert_same_battle(
            [make_move("tackle", power=40)],
            [make_move("tackle", power=40)],
        )

    def test_stat_boost_parity(self):
        self.assert_same_battle(
            [make_move("swords-dance", damage_class="status", power=0,
                       stat_changes={"attack": 2}, stat_change_target="user")],
            [make_move("tackle", power=40)],
        )

    def test_status_ailment_parity(self):
        self.assert_same_battle(
            [make_move("thunder-wave", damage_class="status", power=0,
                       ailment="paralysis", ailment_chance=100, ailment_target="target")],
            [make_move("tackle", power=40)],
        )

    def test_damaging_ailment_parity(self):
        self.assert_same_battle(
            [make_move("poison-jab", move_type="poison", power=80,
                       ailment="poison", ailment_chance=30, ailment_target="target")],
            [make_move("tackle", power=40)],
        )

    def test_multi_hit_parity(self):
        self.assert_same_battle(
            [make_move("double-slap", power=15, max_hits=5)],
            [make_move("tackle", power=40)],
        )

    def test_recovery_parity(self):
        self.assert_same_battle(
            [make_move("recover", damage_class="status", power=0)],
            [make_move("tackle", power=40)],
            player_hp=100,
        )

    def test_type_immunity_parity(self):
        # Ghost is immune to Normal, exercising the "no effect" path.
        self.assert_same_battle(
            [make_move("shadow-ball", move_type="ghost", damage_class="special", power=80)],
            [make_move("tackle", power=40)],
        )

    def test_weather_move_parity(self):
        self.assert_same_battle(
            [make_move("rain-dance", damage_class="status", power=0)],
            [make_move("tackle", power=40)],
        )


if __name__ == "__main__":
    unittest.main()
