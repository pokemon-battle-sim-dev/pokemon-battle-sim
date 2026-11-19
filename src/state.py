"""Initialize and reset Streamlit session state."""

from copy import deepcopy

import streamlit as st


_SESSION_DEFAULTS = {
    "screen": "landing",
    "player": None,
    "opponent": None,
    "battle_state": None,
    "battle_log": [],
    "last_turn_summary": [],
    "init_view": "开始对战",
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
    """Reset battle data while retaining image-source choice and image cache."""
    st.session_state.screen = "init"
    st.session_state.player = None
    st.session_state.opponent = None
    st.session_state.battle_state = None
    st.session_state.battle_log = []
    st.session_state.last_turn_summary = []
    st.session_state.init_view = "开始对战"
    st.session_state["_sprite_gallery_names"] = ()
