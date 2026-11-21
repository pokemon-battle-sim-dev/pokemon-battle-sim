"""AppTest smoke tests for the battle screen (default mode, status banner,
forced-switch UI) and the default battle-mode configuration.

These render the real battle screen through Streamlit's AppTest harness with a
hand-built party (no PokéAPI catalog needed) and assert the key regressions the
normal-speed fix introduced: the mode defaults to normal, the battle status
banner sits below the arena, and a fainted active with live reserves renders the
mandatory substitute picker.
"""

import unittest

import streamlit as st
from streamlit.testing.v1 import AppTest

# Self-contained script source: ``AppTest.from_string`` runs this in a fresh
# module, so every import and helper must live inside the string itself.
_SCENE = '''
import streamlit as st

from src.models import BattleState, Move, PokemonBattleData, Stats
from src.ui.screens.battle_screen import render_battle_screen


def _move(name="tackle", power=40, pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type="normal", damage_class="physical", effect_chance=None)


def _pokemon(name, hp=200):
    return PokemonBattleData(
        name=name, level=50, types=["normal"], ability="none",
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=100),
        max_hp=hp, moves=[_move()],
    )


def _seed(mode="main", player_hp=200):
    p1, p2 = _pokemon("bulbasaur"), _pokemon("pikachu")
    o1, o2 = _pokemon("charmander"), _pokemon("squirtle")
    st.session_state.player_team = [
        {"id": "p1", "pokemon": p1}, {"id": "p2", "pokemon": p2},
    ]
    st.session_state.opponent_team = [
        {"id": "o1", "pokemon": o1}, {"id": "o2", "pokemon": o2},
    ]
    st.session_state.player_team_hps = [player_hp, 200]
    st.session_state.opponent_team_hps = [200, 200]
    st.session_state.player = p1
    st.session_state.opponent = o1
    st.session_state.battle_state = BattleState(
        player_hp=player_hp, opponent_hp=200, turn_count=3, winner=None,
    )
    st.session_state.battle_log = ["opening"]
    st.session_state.battle_log_turns = [0]
    st.session_state.last_turn_summary = []
    st.session_state.battle_interaction_mode = mode
    st.session_state.battle_mode = "normal"
    st.session_state.presentation = None
    st.session_state.pending_player_switch = False
    st.session_state.layout_preset = "auto"
    st.session_state.sprite_source = "local"
    st.session_state.battle_selected_move = "tackle"


_seed()
render_battle_screen()
'''

_SCENE_FORCED = _SCENE.replace('_seed()', '_seed(mode="forced_switch", player_hp=0)')


class BattleScreenAppTests(unittest.TestCase):
    def test_default_battle_mode_is_normal(self):
        from src.state import init_session

        init_session()
        self.assertEqual(st.session_state.battle_mode, "normal")

    def test_main_battle_renders_with_status_banner(self):
        at = AppTest.from_string(_SCENE)
        at.run()
        self.assertEqual(len(at.exception), 0, at.exception)
        radio = [w for w in at.radio if w.key == "battle_mode"]
        self.assertTrue(radio, "battle_mode radio missing")
        self.assertEqual(radio[0].value, "normal")
        markdown = [m.value for m in at.markdown if isinstance(m.value, str)]
        self.assertTrue(any("回合" in m for m in markdown), "turn banner missing")

    def test_forced_switch_renders_substitute_picker(self):
        at = AppTest.from_string(_SCENE_FORCED)
        at.run()
        self.assertEqual(len(at.exception), 0, at.exception)
        buttons = [b.label for b in at.button]
        self.assertTrue(any("替换上场" in label for label in buttons),
                        "substitute buttons missing")
        warnings = [str(w.value) for w in at.warning]
        self.assertTrue(any("倒下" in w for w in warnings), "faint warning missing")


if __name__ == "__main__":
    unittest.main()
