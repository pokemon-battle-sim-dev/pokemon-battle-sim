"""Initialize and reset Streamlit session state.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from copy import deepcopy

import streamlit as st


_SESSION_DEFAULTS = {
    "screen": "landing",
    "player": None,
    "opponent": None,
    "battle_state": None,
    # The active BattleSession (owns the authoritative battle state). The UI is
    # only a client that submits actions and renders the session's state/events.
    "battle_session": None,
    "battle_log": [],
    "last_turn_summary": [],
    # Parallel to ``battle_log``: the turn number each log line was produced in.
    # Turn 0 marks the opening ("Go! ...") lines, before the first turn.
    "battle_log_turns": [],
    # Build pool: every Pokémon the player has built and saved. Each entry is
    # a dict {"id": str, "pokemon": PokemonBattleData}.
    "build_pool": [],
    # The player's active party, a selection/ordering from the build pool.
    "player_team": [],
    # The opponent's randomly generated party mirroring the player's size.
    "opponent_team": [],
    # Per-slot current HP for each side's party, synced during battle.
    "player_team_hps": [],
    "opponent_team_hps": [],
    "init_view": "开始对战",
    # Battle interaction panel: "main" | "move" | "bag" | "pokemon".
    "battle_interaction_mode": "main",
    # Battle presentation mode: "fast" (resolve a full turn at once) or "normal"
    # (play the turn's events one by one). Normal speed is the default; the fast
    # path keeps the original behaviour fully intact and remains switchable.
    "battle_mode": "normal",
    # Active normal-speed presentation state (None when not presenting). Holds
    # the recorded event sequence and playback position — see src/ui/presentation.py.
    "presentation": None,
    # True while the player's active fainted and the battle is paused for the
    # player to pick a substitute (normal-speed mode only). Cleared once chosen.
    "pending_player_switch": False,
    # Which saved entry the editor is overwriting, as ("pool"|"team", entry_id).
    # None means a brand-new build.
    "_editing_source": None,
    "_catalog_ready": False,
    "_catalog_summary": None,
    "randomize_ivs": False,
    "selected_species": None,
    "_pokedex_page": 1,
    "_sprite_gallery_names": (),
    # Local mode is the default: no network is needed to display images.
    "sprite_source": "local",
    # Online image requests are kept separately from local file reads.
    "online_sprite_futures": {},
}


def init_session() -> None:
    """Populate missing session-state keys without overwriting existing state."""
    for key, default in _SESSION_DEFAULTS.items():
        if key not in st.session_state:
            st.session_state[key] = deepcopy(default)

    # Existing Streamlit sessions may still hold the old initial screen value.
    if st.session_state.screen in {"init", "developer"} and not st.session_state["_catalog_ready"]:
        st.session_state.screen = "landing"


def reset_game() -> None:
    """Reset battle data while retaining the built team, pool, and image cache."""
    st.session_state.screen = "init"
    st.session_state.player = None
    st.session_state.opponent = None
    st.session_state.battle_state = None
    st.session_state.battle_session = None
    st.session_state.battle_log = []
    st.session_state.last_turn_summary = []
    st.session_state.battle_log_turns = []
    st.session_state.opponent_team = []
    st.session_state.player_team_hps = []
    st.session_state.opponent_team_hps = []
    st.session_state.init_view = "开始对战"
    st.session_state["_editing_source"] = None
    st.session_state["_sprite_gallery_names"] = ()
    st.session_state.presentation = None
    st.session_state.pending_player_switch = False
    st.session_state.battle_interaction_mode = "main"
