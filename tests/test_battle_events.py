"""Tests for the battle event recorder and the presentation controller.

These verify two things without a live Streamlit runtime:

1. **Event generation** — running the real battle engine with the recorder
   enabled produces a faithful, ordered event sequence (move start / hit / miss,
   damage, heal, stat change, status, weather, switch, faint) with per-event HP
   and stat-stage snapshots that converge on the authoritative final state.

2. **Presentation controller** — the playback index advances according to
   per-event durations and speed, and pause / resume / next / skip / finish all
   behave correctly with a mocked clock.
"""

import unittest
from unittest.mock import patch

import streamlit as st

from src.battle import _perform_attack, apply_end_of_turn_effects, execute_turn
from src.battle_events import (
    BATTLE_END,
    DAMAGE,
    FAINT,
    HEAL,
    MOVE_HIT,
    MOVE_MISS,
    MOVE_START,
    STAT_CHANGE,
    STATUS_APPLY,
    STATUS_DAMAGE,
    SWITCH_IN,
    SWITCH_OUT,
    TURN_END,
    WEATHER_CHANGE,
    BattleEvent,
    advance_index,
    begin_recording,
    event_duration,
    is_finished,
    stop_recording,
)
from src.models import BattleState, Move, PokemonBattleData, ReservePokemon, Stats
from src.ui import presentation as presentation_module


def make_move(
    name,
    *,
    move_type="normal",
    damage_class="physical",
    power=40,
    accuracy=100,
    pp=20,
    stat_changes=None,
    stat_change_target=None,
    ailment=None,
    ailment_chance=None,
    ailment_target=None,
    max_hits=1,
    priority=0,
):
    return Move(
        name=name,
        power=power,
        accuracy=accuracy,
        pp=pp,
        current_pp=pp,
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
        max_hits=max_hits,
        priority=priority,
    )


def make_pokemon(name, *, hp=200, types=None, ability="none", moves=None, speed=100,
                 status=None, attack=100, defense=100, sp_attack=100, sp_defense=100):
    return PokemonBattleData(
        name=name,
        level=50,
        types=list(types or ["normal"]),
        ability=ability,
        stats=Stats(hp=hp, attack=attack, defense=defense,
                    sp_attack=sp_attack, sp_defense=sp_defense, speed=speed),
        max_hp=hp,
        moves=list(moves or []),
        status=status,
    )


def recorded_attack(user, target, move, *, user_hp=None, target_hp=None):
    """Run one attack with recording enabled and return ``(events, (uhp, thp))``."""
    uhp = user_hp if user_hp is not None else user.max_hp
    thp = target_hp if target_hp is not None else target.max_hp
    begin_recording(user, target, uhp, thp)
    new_uhp, new_thp, _ = _perform_attack(
        user, target, move, uhp, thp, force_hit=True, force_effect=True,
        ignore_status_restrictions=True,
    )
    events = stop_recording()
    return events, (new_uhp, new_thp)


class EventGenerationTests(unittest.TestCase):
    def test_damage_move_emits_start_hit_damage(self):
        user = make_pokemon("user", moves=[make_move("tackle")])
        target = make_pokemon("target", defense=50)
        events, _ = recorded_attack(user, target, make_move("tackle"), target_hp=200)
        types = [e.type for e in events]
        self.assertEqual(types, [MOVE_START, MOVE_HIT, DAMAGE])
        self.assertEqual(events[0].actor, "player")
        self.assertEqual(events[0].target, "opponent")
        self.assertGreater(events[-1].amount, 0)
        # The last event's HP snapshot must equal the resolved HP.
        self.assertEqual(events[-1].hp_opponent, 200 - events[-1].amount)

    def test_miss_emits_move_miss(self):
        user = make_pokemon("user", moves=[make_move("tackle")])
        target = make_pokemon("target")
        begin_recording(user, target, 200, 200)
        with patch("src.battle.accuracy_check", return_value=False):
            _perform_attack(user, target, make_move("tackle"), 200, 200,
                            force_hit=False, ignore_status_restrictions=True)
        events = stop_recording()
        self.assertEqual(events[-1].type, MOVE_MISS)

    def test_stat_change_move_emits_stat_change(self):
        user = make_pokemon("user", moves=[make_move("swords-dance")])
        target = make_pokemon("target")
        events, _ = recorded_attack(
            user, target, make_move("swords-dance", damage_class="status", power=0,
                                    stat_changes={"attack": 2}, stat_change_target="user")
        )
        self.assertIn(STAT_CHANGE, [e.type for e in events])
        stat_event = next(e for e in events if e.type == STAT_CHANGE)
        self.assertEqual(stat_event.stat, "attack")
        self.assertEqual(stat_event.delta, 2)
        self.assertEqual(stat_event.stat_player["attack"], 2)

    def test_status_move_emits_status_apply(self):
        user = make_pokemon("user", moves=[make_move("thunder-wave")])
        target = make_pokemon("target")
        events, _ = recorded_attack(
            user, target,
            make_move("thunder-wave", damage_class="status", power=0,
                      ailment="paralysis", ailment_chance=100, ailment_target="target")
        )
        self.assertIn(STATUS_APPLY, [e.type for e in events])
        apply_event = next(e for e in events if e.type == STATUS_APPLY)
        self.assertEqual(apply_event.status, "paralysis")
        self.assertEqual(apply_event.status_opponent, "paralysis")

    def test_recover_emits_heal(self):
        user = make_pokemon("user", moves=[make_move("recover")])
        target = make_pokemon("target")
        events, (uhp, _) = recorded_attack(
            user, target, make_move("recover", damage_class="status", power=0), user_hp=100
        )
        self.assertIn(HEAL, [e.type for e in events])
        self.assertGreater(uhp, 100)
        heal_event = next(e for e in events if e.type == HEAL)
        self.assertEqual(heal_event.hp_player, uhp)

    def test_weather_move_emits_weather_change(self):
        user = make_pokemon("user", moves=[make_move("rain-dance")])
        target = make_pokemon("target")
        events, _ = recorded_attack(
            user, target, make_move("rain-dance", damage_class="status", power=0)
        )
        self.assertIn(WEATHER_CHANGE, [e.type for e in events])

    def test_multi_hit_emits_multiple_damage(self):
        user = make_pokemon("user", moves=[make_move("double-slap")])
        target = make_pokemon("target", defense=100)
        events, _ = recorded_attack(
            user, target, make_move("double-slap", max_hits=5)
        )
        damages = [e for e in events if e.type == DAMAGE]
        self.assertGreaterEqual(len(damages), 1)

    def test_burn_status_damage_at_turn_end(self):
        player = make_pokemon("player", moves=[make_move("tackle")], status="burn")
        opponent = make_pokemon("opponent", moves=[make_move("tackle")])
        state = BattleState(player_hp=200, opponent_hp=200, turn_count=1, winner=None)
        begin_recording(player, opponent, 200, 200)
        apply_end_of_turn_effects(state, player, opponent)
        events = stop_recording()
        self.assertIn(STATUS_DAMAGE, [e.type for e in events])
        self.assertLess(state.player_hp, 200)


class SwitchEventTests(unittest.TestCase):
    def test_knockout_switch_emits_faint_and_switch_in(self):
        player_a = make_pokemon("bulbasaur", moves=[make_move("tackle")])
        player_b = make_pokemon("charmander", moves=[make_move("tackle")])
        opponent = make_pokemon("opponent", moves=[make_move("tackle")])
        # Two-player party so a knockout can switch in the reserve.
        player_a.reserves = [ReservePokemon(player_b, player_b.max_hp)]
        state = BattleState(player_hp=0, opponent_hp=200, turn_count=1, winner=None)
        begin_recording(player_a, opponent, 0, 200)
        # Emulate a manual switch path: faint + remap + switch-in.
        from src.battle_events import _record, active_recorder

        _record(FAINT, actor="player", text="Bulbasaur 倒下了！", hp_updates={"player": 0})
        recorder = active_recorder()
        recorder.remap(player=player_b)
        _record(SWITCH_IN, actor="player", text="Go! Charmander!", hp_updates={"player": player_b.max_hp})
        events = stop_recording()
        types = [e.type for e in events]
        self.assertIn(FAINT, types)
        self.assertIn(SWITCH_IN, types)
        self.assertEqual(events[-1].hp_player, player_b.max_hp)
        self.assertEqual(events[-1].name_player, "charmander")


class RecorderSnapshotTests(unittest.TestCase):
    def test_final_event_snapshot_matches_authoritative_hp(self):
        player = make_pokemon("player", moves=[make_move("tackle")])
        opponent = make_pokemon("opponent", moves=[make_move("tackle")])
        state = BattleState(player_hp=200, opponent_hp=200, turn_count=1, winner=None)
        begin_recording(player, opponent, 200, 200)
        execute_turn(state, player, opponent, make_move("tackle"), make_move("tackle"))
        events = stop_recording()
        self.assertEqual(events[-1].hp_player, state.player_hp)
        self.assertEqual(events[-1].hp_opponent, state.opponent_hp)

    def test_side_mapping_is_identity_based(self):
        player = make_pokemon("player")
        opponent = make_pokemon("opponent")
        recorder = begin_recording(player, opponent, 200, 200)
        self.assertEqual(recorder.side_of(player), "player")
        self.assertEqual(recorder.side_of(opponent), "opponent")
        self.assertIsNone(recorder.side_of(make_pokemon("stranger")))
        stop_recording()


class TimingTests(unittest.TestCase):
    def test_event_durations_known(self):
        for ev_type in (MOVE_START, MOVE_HIT, MOVE_MISS, DAMAGE, HEAL, STAT_CHANGE,
                        STATUS_APPLY, STATUS_DAMAGE, SWITCH_OUT, SWITCH_IN, FAINT,
                        TURN_END, BATTLE_END):
            self.assertGreater(event_duration(BattleEvent(type=ev_type)), 0)

    def test_speed_2x_halves_duration(self):
        ev = BattleEvent(type=DAMAGE)
        self.assertAlmostEqual(event_duration(ev, 2.0), event_duration(ev, 1.0) / 2)

    def test_advance_index_respects_elapsed(self):
        events = [BattleEvent(type=MOVE_START), BattleEvent(type=DAMAGE), BattleEvent(type=TURN_END)]
        self.assertEqual(advance_index(events, 0.0), 0)
        self.assertEqual(advance_index(events, 100.0), 2)

    def test_is_finished(self):
        events = [BattleEvent(type=MOVE_START), BattleEvent(type=TURN_END)]
        self.assertFalse(is_finished(0, events))
        self.assertTrue(is_finished(1, events))
        self.assertTrue(is_finished(0, []))


class PlaybackControllerTests(unittest.TestCase):
    def setUp(self):
        st.session_state.presentation = None
        st.session_state.battle_state = None
        self.events = [
            BattleEvent(type=MOVE_START),
            BattleEvent(type=DAMAGE),
            BattleEvent(type=TURN_END),
        ]

    def tearDown(self):
        st.session_state.presentation = None
        st.session_state.battle_state = None

    def _clock(self, start=1000.0):
        return [start]

    def test_sync_playback_advances_index(self):
        pres = {"events": self.events, "index": 0, "status": "playing",
                "speed": 1.0, "start_time": 1000.0, "turn": 1}
        st.session_state.presentation = pres
        with patch("src.ui.presentation.time.monotonic", return_value=1000.0 + 10.0):
            presentation_module.sync_playback(pres)
        self.assertEqual(pres["index"], 2)
        self.assertEqual(pres["status"], "finished")

    def test_pause_freezes_index(self):
        pres = {"events": self.events, "index": 0, "status": "playing",
                "speed": 1.0, "start_time": 1000.0, "turn": 1}
        st.session_state.presentation = pres
        # Advance to the middle event, then pause.
        with patch("src.ui.presentation.time.monotonic", return_value=1000.0 + 0.7):
            presentation_module.pause_playback()
        self.assertEqual(pres["status"], "paused")
        index_at_pause = pres["index"]
        # Time keeps flowing, but a paused presentation must not advance.
        with patch("src.ui.presentation.time.monotonic", return_value=1000.0 + 999.0):
            presentation_module.sync_playback(pres)
        self.assertEqual(pres["index"], index_at_pause)

    def test_next_event_steps_one_and_pauses(self):
        pres = {"events": self.events, "index": 0, "status": "playing",
                "speed": 1.0, "start_time": 1000.0, "turn": 1}
        st.session_state.presentation = pres
        presentation_module.next_event()
        self.assertEqual(pres["index"], 1)
        self.assertEqual(pres["status"], "paused")

    def test_skip_turn_jumps_to_end(self):
        pres = {"events": self.events, "index": 0, "status": "playing",
                "speed": 1.0, "start_time": 1000.0, "turn": 1}
        st.session_state.presentation = pres
        presentation_module.skip_turn()
        self.assertEqual(pres["index"], 2)
        self.assertEqual(pres["status"], "finished")

    def test_finish_presentation_advances_turn(self):
        st.session_state.battle_state = BattleState(
            player_hp=100, opponent_hp=100, turn_count=3, winner=None
        )
        st.session_state.presentation = {
            "events": self.events, "index": 2, "status": "finished",
            "speed": 1.0, "start_time": 1000.0, "turn": 3,
        }
        presentation_module.finish_presentation()
        self.assertIsNone(st.session_state.presentation)
        self.assertEqual(st.session_state.battle_state.turn_count, 4)
        self.assertEqual(st.session_state.battle_interaction_mode, "main")

    def test_finish_presentation_goes_to_result(self):
        st.session_state.battle_state = BattleState(
            player_hp=0, opponent_hp=100, turn_count=3, winner="opponent"
        )
        st.session_state.presentation = {
            "events": self.events, "index": 2, "status": "finished",
            "speed": 1.0, "start_time": 1000.0, "turn": 3,
        }
        presentation_module.finish_presentation()
        self.assertEqual(st.session_state.screen, "result")


if __name__ == "__main__":
    unittest.main()
