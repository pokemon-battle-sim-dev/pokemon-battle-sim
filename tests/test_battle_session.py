"""Unit tests for ``BattleSession`` — the Streamlit-free battle manager.

These tests run entirely outside Streamlit. They verify the session's lifecycle,
action validation, turn resolution, knockout/substitute handling and event
stream.
"""

import random
import unittest

from src.battle_events import (
    BATTLE_END,
    FAINT,
    SWITCH_IN,
    TURN_END,
    begin_recording,
    stop_recording,
)
from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSession, SessionStatus


def _move(name="tackle", power=40, pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type="normal", damage_class="physical", effect_chance=None)


def _pokemon(name, hp=200, attack=100, speed=100):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=attack, defense=100, sp_attack=100,
                    sp_defense=100, speed=speed),
        max_hp=hp, moves=[_move()],
    )


def _team(*names, hp=200):
    return [{"id": f"id-{n}", "pokemon": _pokemon(n, hp=hp)} for n in names]


def _session(player_hp=200, opponent_hp=200, mode="normal", seed=0):
    pt = _team("bulbasaur", "pikachu", hp=player_hp)
    ot = _team("charmander", "squirtle", hp=opponent_hp)
    s = BattleSession(pt, ot, mode=mode, rng=random.Random(seed))
    s.initialize()
    return s


class BattleSessionLifecycleTests(unittest.TestCase):
    def test_initialize_sets_initial_state(self):
        s = _session()
        self.assertEqual(s.status, SessionStatus.WAITING_FOR_ACTION)
        self.assertEqual(s.state.turn_count, 1)
        self.assertIsNone(s.state.winner)
        self.assertEqual(s.player_team_hps, [200, 200])
        self.assertEqual(s.opponent_team_hps, [200, 200])
        self.assertEqual(len(s.battle_log), 2)
        # reserves are populated for engine switch mechanics
        self.assertEqual(len(s.player_team[0]["pokemon"].reserves), 1)

    def test_get_state_returns_authoritative_state(self):
        s = _session()
        state = s.get_state()
        self.assertIs(state["state"], s.state)
        self.assertIs(state["player_team"], s.player_team)
        self.assertEqual(state["mode"], "normal")

    def test_get_available_actions_waiting_for_action(self):
        s = _session()
        actions = s.get_available_actions()
        self.assertTrue(actions["move"])
        self.assertTrue(actions["switch"])
        self.assertFalse(actions["needs_switch"])
        self.assertFalse(actions["finished"])

    def test_submit_move_resolves_turn_and_advances(self):
        s = _session()
        result = s.submit_move(0)
        self.assertEqual(result.status, SessionStatus.WAITING_FOR_ACTION)
        self.assertEqual(result.winner, None)
        self.assertEqual(s.state.turn_count, 2)
        self.assertTrue(result.events)
        # events carry a stable global ordering
        seqs = [e.sequence for e in result.events]
        self.assertEqual(seqs, sorted(seqs))
        self.assertTrue(all(e.turn == 1 for e in result.events))
        self.assertIn(TURN_END, [e.type for e in result.events])

    def test_submit_move_by_name_and_object(self):
        s = _session()
        s.submit_move("tackle")
        s2 = _session(seed=0)
        s2.submit_move(s2.player_team[0]["pokemon"].moves[0])

    def test_submit_move_invalid_index_raises(self):
        s = _session()
        with self.assertRaises(ValueError):
            s.submit_move(99)

    def test_submit_move_unknown_name_raises(self):
        s = _session()
        with self.assertRaises(ValueError):
            s.submit_move("no-such-move")

    def test_switch_manual_resolves(self):
        s = _session()
        result = s.submit_switch(1)
        self.assertEqual(result.status, SessionStatus.WAITING_FOR_ACTION)
        self.assertEqual(s.state.player_idx, 1)
        self.assertIn(SWITCH_IN, [e.type for e in result.events])

    def test_switch_invalid_fainted_target_raises(self):
        s = _session()
        s.player_team[1]["pokemon"].current_hp = 0
        with self.assertRaises(ValueError):
            s.submit_switch(1)

    def test_switch_to_active_raises(self):
        s = _session()
        with self.assertRaises(ValueError):
            s.submit_switch(0)

    def test_switch_invalid_index_raises(self):
        s = _session()
        with self.assertRaises(ValueError):
            s.submit_switch(5)

    def test_reject_action_after_finished(self):
        s = _session()
        s.state.winner = "player"
        s._status = SessionStatus.FINISHED
        with self.assertRaises(ValueError):
            s.submit_move(0)
        with self.assertRaises(ValueError):
            s.submit_switch(1)

    def test_get_events_incremental(self):
        s = _session()
        r1 = s.submit_move(0)
        r2 = s.submit_move(0)
        last_seq = r1.events[-1].sequence
        newer = s.get_events(after_sequence=last_seq)
        self.assertEqual(len(newer), len(r2.events))
        self.assertTrue(all(e.sequence > last_seq for e in newer))
        self.assertEqual(len(s.get_events()), len(r1.events) + len(r2.events))


class BattleSessionKnockoutTests(unittest.TestCase):
    def test_opponent_knockout_auto_switches_in_reserve(self):
        s = _session()
        # Force the opponent's active to 0 HP, with a live reserve.
        s.opponent_team[0]["pokemon"].current_hp = 0
        s.state.opponent_hp = 0
        begin_recording(s.player_team[0]["pokemon"],
                        s.opponent_team[0]["pokemon"], s.state.player_hp, 0)
        logs, needs_switch = s._handle_knockouts(player_choice=True)
        events = stop_recording()
        self.assertIsNone(s.state.winner)
        self.assertFalse(needs_switch)
        self.assertEqual(s.state.opponent_idx, 1)
        self.assertIn(FAINT, [e.type for e in events])
        self.assertIn(SWITCH_IN, [e.type for e in events])

    def test_player_knockout_normal_mode_defers_to_choice(self):
        s = _session(mode="normal")
        s.player_team[0]["pokemon"].current_hp = 0
        s.state.player_hp = 0
        begin_recording(s.player_team[0]["pokemon"],
                        s.opponent_team[0]["pokemon"], 0, s.state.opponent_hp)
        _, needs_switch = s._handle_knockouts(player_choice=True)
        events = stop_recording()
        self.assertTrue(needs_switch)
        self.assertEqual(s.state.player_idx, 0)
        self.assertNotIn(SWITCH_IN, [e.type for e in events])

    def test_player_knockout_fast_mode_auto_switches(self):
        s = _session(mode="fast")
        s.player_team[0]["pokemon"].current_hp = 0
        s.state.player_hp = 0
        begin_recording(s.player_team[0]["pokemon"],
                        s.opponent_team[0]["pokemon"], 0, s.state.opponent_hp)
        _, needs_switch = s._handle_knockouts(player_choice=False)
        events = stop_recording()
        self.assertFalse(needs_switch)
        self.assertEqual(s.state.player_idx, 1)
        self.assertIn(SWITCH_IN, [e.type for e in events])

    def test_both_final_knockout_is_draw(self):
        s = _session()
        for entry in s.player_team + s.opponent_team:
            entry["pokemon"].current_hp = 0
        s.state.player_hp = 0
        s.state.opponent_hp = 0
        begin_recording(s.player_team[0]["pokemon"],
                        s.opponent_team[0]["pokemon"], 0, 0)
        _, needs_switch = s._handle_knockouts(player_choice=True)
        stop_recording()
        self.assertEqual(s.state.winner, "draw")
        self.assertFalse(needs_switch)

    def test_full_forced_switch_flow(self):
        # Player's active is at 1 HP so the opponent KOs it this turn; the
        # session must pause for a substitute, then resume after submit_switch.
        s = _session(mode="normal")
        s.player_team[0]["pokemon"].current_hp = 1
        s.state.player_hp = 1
        r1 = s.submit_move(0)
        self.assertTrue(r1.needs_switch)
        self.assertEqual(s.status, SessionStatus.WAITING_FOR_SWITCH)
        # A move is illegal while a substitute is required.
        with self.assertRaises(ValueError):
            s.submit_move(0)

        r2 = s.submit_switch(1)
        self.assertFalse(r2.needs_switch)
        self.assertEqual(s.state.player_idx, 1)
        self.assertIn(SWITCH_IN, [e.type for e in r2.events])
        self.assertIn(TURN_END, [e.type for e in r2.events])
        # The full turn (attack phase + switch-in) is a single ordered stream.
        self.assertTrue(all(e.turn == 1 for e in r2.events))

    def test_full_forced_switch_flow_fast_mode(self):
        # Fast mode is only a display-speed hint: a player knockout must still
        # defer to an explicit substitute choice (it must NOT auto-switch).
        s = _session(mode="fast")
        s.player_team[0]["pokemon"].current_hp = 1
        s.state.player_hp = 1
        r1 = s.submit_move(0)
        self.assertTrue(r1.needs_switch)
        self.assertEqual(s.status, SessionStatus.WAITING_FOR_SWITCH)
        self.assertEqual(s.state.player_idx, 0)  # not auto-switched
        # A move is illegal while a substitute is required.
        with self.assertRaises(ValueError):
            s.submit_move(0)

        r2 = s.submit_switch(1)
        self.assertFalse(r2.needs_switch)
        self.assertEqual(s.state.player_idx, 1)
        self.assertIn(SWITCH_IN, [e.type for e in r2.events])
        self.assertIn(TURN_END, [e.type for e in r2.events])
        self.assertTrue(all(e.turn == 1 for e in r2.events))

    def test_winner_reported_and_actions_rejected(self):
        s = _session()
        s.state.winner = "player"
        s._status = SessionStatus.FINISHED
        self.assertEqual(s.check_battle_result(), "player")
        self.assertEqual(s.get_result()["winner"], "player")
        with self.assertRaises(ValueError):
            s.submit_move(0)


if __name__ == "__main__":
    unittest.main()
