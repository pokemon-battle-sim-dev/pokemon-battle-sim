"""Pokémon Battle Simulator: Streamlit application entry point.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

import streamlit as st

from src.state import init_session
from src.ui.layout import apply_layout_styles
from src.ui.sprites import render_sprite_source_selector
from src.ui.screens.battle_screen import render_battle_screen
from src.ui.screens.battle_log_screen import render_battle_log_screen
from src.ui.screens.developer_screen import render_developer_screen
from src.ui.screens.init_screen import render_init_screen
from src.ui.screens.landing_screen import render_landing_screen
from src.ui.screens.result_screen import render_result_screen


def main() -> None:
    """Configure the app, show image-source controls, and route screens."""
    st.set_page_config(
        page_title="Pokémon Battle Simulator",
        page_icon="🎮",
        layout="wide",
        initial_sidebar_state="collapsed",
    )

    init_session()
    apply_layout_styles()

    screen = st.session_state.screen
    with st.sidebar:
        st.markdown("### 开发者工具")
        if screen == "developer":
            if st.button("← 返回队伍设置", use_container_width=True):
                st.session_state.screen = "init"
                st.rerun()
        elif st.session_state.get("_catalog_ready"):
            if st.button("🧪 招式实验室", use_container_width=True):
                st.session_state.screen = "developer"
                st.rerun()
        else:
            st.button(
                "🧪 招式实验室",
                disabled=True,
                use_container_width=True,
                help="请先在开始界面完成数据加载和缓存。",
            )
            st.caption("完成开始界面的数据加载后即可使用。")

    if screen == "landing":
        render_landing_screen()
    elif screen == "init":
        render_sprite_source_selector()
        render_init_screen()
    elif screen == "battle":
        render_sprite_source_selector()
        render_battle_screen()
    elif screen == "battle_log":
        render_sprite_source_selector()
        render_battle_log_screen()
    elif screen == "developer":
        render_developer_screen()
    elif screen == "result":
        render_sprite_source_selector()
        render_result_screen()
    else:
        st.session_state.screen = "landing"
        st.rerun()


if __name__ == "__main__":
    main()
