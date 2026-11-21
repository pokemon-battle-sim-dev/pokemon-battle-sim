"""Tests for the revised knockout / substitute-selection flow.

``_handle_knockouts`` now records a FAINT event for the *final* Pokémon that
goes down (previously skipped), and — in normal-speed mode — defers the player's
replacement to an interactive choice instead of auto-selecting it. These tests
exercise that logic through the real recorder without a live Streamlit runtime.
"""

import unittest

from src.battle_events import (
    FAINT,
    SWITCH_IN,
    active_recorder,
    begin_recording,
    stop_recording,
)
from src.models import BattleState, Move, PokemonBattleData, Stats
from src.ui.screens.battle_screen import _handle_knockouts


def _move(name="tackle", power=40):
    return Move(name=name, power=power, accuracy=100, pp=20, current_pp=20,
                move_type="normal", damage_class="physical", effect_chance=None)


def _pokemon(name):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=200, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=200, moves=[_move()],
    )


def _team(*names):
    return [{"pokemon": _pokemon(name)} for name in names]


class KnockoutFlowTests(unittest.TestCase):
    def test_final_player_knockout_records_faint_and_sets_winner(self):
        # Player's last Pokémon faints, opponent still alive → opponent wins.
        player_team = _team("bulbasaur")
        opponent_team = _team("charmander")
        player_hps = [0]
        opponent_hps = [200]
        state = BattleState(player_hp=0, opponent_hp=200, turn_count=1, winner=None)
        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 0, 200)
        logs, needs_switch = _handle_knockouts(
            state, player_team, opponent_team, player_hps, opponent_hps,
        )
        events = stop_recording()
        self.assertEqual(state.winner, "opponent")
        self.assertFalse(needs_switch)
        self.assertIn(FAINT, [e.type for e in events])
        # The final faint is recorded (a regression fix: it used to be skipped).
        faint = next(e for e in events if e.type == FAINT)
        self.assertEqual(faint.actor, "player")
        self.assertEqual(faint.hp_player, 0)
        self.assertTrue(any("倒下了" in line for line in logs))

    def test_final_opponent_knockout_records_faint_and_sets_winner(self):
        player_team = _team("bulbasaur")
        opponent_team = _team("charmander")
        player_hps = [200]
        opponent_hps = [0]
        state = BattleState(player_hp=200, opponent_hp=0, turn_count=1, winner=None)
        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 200, 0)
        _, needs_switch = _handle_knockouts(
            state, player_team, opponent_team, player_hps, opponent_hps,
        )
        events = stop_recording()
        self.assertEqual(state.winner, "player")
        self.assertFalse(needs_switch)
        faint = next(e for e in events if e.type == FAINT)
        self.assertEqual(faint.actor, "opponent")

    def test_opponent_knockout_auto_switches_in_reserve(self):
        player_team = _team("bulbasaur")
        opponent_team = _team("charmander", "squirtle")
        player_hps = [200]
        opponent_hps = [0, 200]
        state = BattleState(player_hp=200, opponent_hp=0, turn_count=1, winner=None,
                            opponent_idx=0)
        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 200, 0)
        logs, needs_switch = _handle_knockouts(
            state, player_team, opponent_team, player_hps, opponent_hps,
        )
        events = stop_recording()
        self.assertIsNone(state.winner)
        self.assertFalse(needs_switch)
        self.assertEqual(state.opponent_idx, 1)
        self.assertEqual(state.opponent_hp, 200)
        self.assertIn(FAINT, [e.type for e in events])
        self.assertIn(SWITCH_IN, [e.type for e in events])

    def test_player_knockout_fast_mode_auto_switches(self):
        player_team = _team("bulbasaur", "pikachu")
        opponent_team = _team("charmander")
        player_hps = [0, 200]
        opponent_hps = [200]
        state = BattleState(player_hp=0, opponent_hp=200, turn_count=1, winner=None)
        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 0, 200)
        _, needs_switch = _handle_knockouts(
            state, player_team, opponent_team, player_hps, opponent_hps,
            player_choice=False,
        )
        events = stop_recording()
        self.assertFalse(needs_switch)
        self.assertEqual(state.player_idx, 1)
        self.assertEqual(state.player_hp, 200)
        self.assertIn(SWITCH_IN, [e.type for e in events])

    def test_player_knockout_normal_mode_defers_to_choice(self):
        player_team = _team("bulbasaur", "pikachu")
        opponent_team = _team("charmander")
        player_hps = [0, 200]
        opponent_hps = [200]
        state = BattleState(player_hp=0, opponent_hp=200, turn_count=1, winner=None)
        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 0, 200)
        _, needs_switch = _handle_knockouts(
            state, player_team, opponent_team, player_hps, opponent_hps,
            player_choice=True,
        )
        events = stop_recording()
        self.assertTrue(needs_switch)
        # No switch-in yet: the player must choose first.
        self.assertEqual(state.player_idx, 0)
        self.assertNotIn(SWITCH_IN, [e.type for e in events])
        self.assertIn(FAINT, [e.type for e in events])

    def test_both_knockout_normal_mode(self):
        player_team = _team("bulbasaur", "pikachu")
        opponent_team = _team("charmander", "squirtle")
        player_hps = [0, 200]
        opponent_hps = [0, 200]
        state = BattleState(player_hp=0, opponent_hp=0, turn_count=1, winner=None)
        begin_recording(player_team[0]["pokemon"], opponent_team[0]["pokemon"], 0, 0)
        _, needs_switch = _handle_knockouts(
            state, player_team, opponent_team, player_hps, opponent_hps,
            player_choice=True,
        )
        events = stop_recording()
        self.assertTrue(needs_switch)
        # Opponent auto-switches; player side does not yet.
        self.assertEqual(state.opponent_idx, 1)
        self.assertEqual(state.player_idx, 0)
        types = [e.type for e in events]
        self.assertEqual(types.count(FAINT), 2)
        self.assertEqual(types.count(SWITCH_IN), 1)  # opponent only


if __name__ == "__main__":
    unittest.main()
