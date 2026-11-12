"""Pokémon Battle Simulator: Streamlit application entry point."""

import streamlit as st

from src.state import init_session
from src.ui.sprites import render_sprite_source_selector
from src.ui.screens.battle_screen import render_battle_screen
from src.ui.screens.init_screen import render_init_screen
from src.ui.screens.result_screen import render_result_screen


def main() -> None:
    """Configure the app, show image-source controls, and route screens."""
    st.set_page_config(
        page_title="Pokémon Battle Simulator",
        page_icon="🎮",
        layout="wide",
    )

    init_session()

    # Available on every screen so the image backend can be switched at any time.
    render_sprite_source_selector()

    screen = st.session_state.screen

    if screen == "init":
        render_init_screen()
    elif screen == "battle":
        render_battle_screen()
    elif screen == "result":
        render_result_screen()
    else:
        st.session_state.screen = "init"
        st.rerun()


if __name__ == "__main__":
    main()