"""Full battle history page.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from html import escape

import streamlit as st

from src.ui.layout import render_layout_selector


def render_battle_log_screen() -> None:
    """Show the complete battle log in a dedicated, scrollable detail view."""
    title_col, layout_col, back_col = st.columns([2.8, 1.35, 1.2])
    with title_col:
        st.title("📜 完整战斗记录")
    with layout_col:
        render_layout_selector(compact=True)
    with back_col:
        if st.button("← 返回对战", use_container_width=True):
            st.session_state.screen = "battle"
            st.rerun()

    log_lines = st.session_state.get("battle_log", [])
    st.caption(f"共 {len(log_lines)} 条记录 · 按发生顺序显示")
    container_height = 440 if st.session_state.get("layout_preset", "auto") in {"auto", "laptop"} else 560
    with st.container(height=container_height, border=True):
        if log_lines:
            st.markdown(
                "\n".join(
                    f"{index + 1}. {escape(line)}"
                    for index, line in enumerate(log_lines)
                )
            )
        else:
            st.caption("还没有战斗记录。")
