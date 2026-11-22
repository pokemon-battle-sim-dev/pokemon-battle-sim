"""UI integration tests: the battle screen delegates actions to BattleSession.

These render the real battle screen through Streamlit's AppTest harness with a
pre-built ``BattleSession`` and then *click* the action buttons, asserting that
the session drives the battle (presentation starts, forced switch is offered,
fast mode advances) rather than the UI reimplementing the flow.
"""

import unittest

from streamlit.testing.v1 import AppTest

_SCENE = '''
import streamlit as st

from src.models import Move, PokemonBattleData, Stats
from src.session import BattleSession
from src.ui.screens.battle_screen import render_battle_screen


def _move(name="tackle", power=40, pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type="normal", damage_class="physical", effect_chance=None)


def _pokemon(name, hp=200, speed=100):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=speed),
        max_hp=hp, moves=[_move()],
    )


def _seed(mode="normal", player_hp=200):
    pt = [{"id": "p1", "pokemon": _pokemon("bulbasaur", hp=player_hp)},
          {"id": "p2", "pokemon": _pokemon("pikachu")}]
    ot = [{"id": "o1", "pokemon": _pokemon("charmander", speed=200)},
          {"id": "o2", "pokemon": _pokemon("squirtle")}]
    session = BattleSession(pt, ot, mode=mode)
    session.initialize()
    st.session_state.battle_session = session
    st.session_state.player_team = session.player_team
    st.session_state.opponent_team = session.opponent_team
    st.session_state.player_team_hps = session.player_team_hps
    st.session_state.opponent_team_hps = session.opponent_team_hps
    st.session_state.battle_state = session.state
    st.session_state.battle_log = session.battle_log
    st.session_state.battle_log_turns = session.battle_log_turns
    st.session_state.last_turn_summary = session.last_turn_summary
    st.session_state.player = session.player_team[0]["pokemon"]
    st.session_state.opponent = session.opponent_team[0]["pokemon"]
    st.session_state.battle_mode = mode
    st.session_state.battle_interaction_mode = "move"
    st.session_state.presentation = None
    st.session_state.pending_player_switch = False
    st.session_state.layout_preset = "auto"
    st.session_state.sprite_source = "local"
    st.session_state.battle_selected_move = "tackle"


if "battle_session" not in st.session_state:
    _seed()
render_battle_screen()
'''

_SCENE_FORCED = _SCENE.replace(
    '_seed()', '_seed(mode="normal", player_hp=1)'
)
_SCENE_FAST = _SCENE.replace(
    '_seed()', '_seed(mode="fast", player_hp=200)'
)


def _click(at, key):
    at.button(key=key).click()
    at.run()


class BattleScreenSessionTests(unittest.TestCase):
    def test_normal_mode_submit_move_starts_presentation(self):
        at = AppTest.from_string(_SCENE)
        at.run()
        self.assertEqual(len(at.exception), 0, at.exception)
        _click(at, "use_battle_move")
        self.assertEqual(len(at.exception), 0, at.exception)
        pres = at.session_state.get("presentation")
        self.assertIsNotNone(pres, "presentation should start after a move")
        self.assertTrue(len(pres["events"]) > 0)

    def test_normal_mode_forced_switch_then_substitute(self):
        at = AppTest.from_string(_SCENE_FORCED)
        at.run()
        _click(at, "use_battle_move")
        self.assertEqual(len(at.exception), 0, at.exception)
        # The active (1 HP) fainted; the session must wait for a substitute.
        self.assertTrue(at.session_state.get("pending_player_switch"))
        self.assertEqual(at.session_state.get("battle_interaction_mode"), "forced_switch")
        # Pick the reserve (index 1).
        _click(at, "forced_switch_to_1")
        self.assertEqual(len(at.exception), 0, at.exception)
        pres = at.session_state.get("presentation")
        self.assertIsNotNone(pres, "presentation should start after the substitute")

    def test_fast_mode_submit_move_advances_without_presentation(self):
        at = AppTest.from_string(_SCENE_FAST)
        at.run()
        _click(at, "use_battle_move")
        self.assertEqual(len(at.exception), 0, at.exception)
        # Fast mode never starts presentation; the turn advanced or battle ended.
        self.assertIsNone(at.session_state.get("presentation"))
        state = at.session_state.get("battle_state")
        self.assertTrue(state.turn_count >= 2 or state.winner is not None)


if __name__ == "__main__":
    unittest.main()
