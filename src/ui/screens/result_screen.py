"""Battle result screen.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

import streamlit as st

from src.models import BattleState, PokemonBattleData, title_name
from src.state import reset_game
from src.ui.layout import render_layout_selector
from src.ui.sprites import render_sprite_gallery


def render_result_screen() -> None:
    """Render the winner, remaining party summary, and full battle log."""
    state: BattleState = st.session_state.battle_state
    player: PokemonBattleData = st.session_state.player
    opponent: PokemonBattleData = st.session_state.opponent
    player_team = st.session_state.get("player_team", [])
    opponent_team = st.session_state.get("opponent_team", [])
    player_hps = st.session_state.get("player_team_hps", [])
    opponent_hps = st.session_state.get("opponent_team_hps", [])

    heading_col, layout_col, action_col = st.columns([2.4, 1.25, 2.0])
    with heading_col:
        st.title("🏁 Battle Result")
    with layout_col:
        render_layout_selector(compact=True)
    with action_col:
        rematch_col, back_col = st.columns(2)
        with rematch_col:
            if st.button("🔁 再来一局", type="primary", use_container_width=True):
                reset_game()
                st.rerun()
        with back_col:
            if st.button("↩️ 返回队伍设置", use_container_width=True):
                reset_game()
                st.rerun()

    if state.winner == "player":
        st.success("🎉 你获胜了！")
    elif state.winner == "opponent":
        st.error("对手获胜！")
    else:
        st.info("平局！")
    st.caption(f"战斗共进行了 {state.turn_count} 回合。")

    player_alive = sum(1 for hp in player_hps if hp > 0)
    opponent_alive = sum(1 for hp in opponent_hps if hp > 0)
    st.write(
        f"我方剩余 {player_alive}/{len(player_team)} 只宝可梦 · "
        f"敌方剩余 {opponent_alive}/{len(opponent_team)} 只宝可梦"
    )

    st.session_state["_sprite_gallery_names"] = (
        player.name.lower(),
        opponent.name.lower(),
    )
    render_sprite_gallery()

    st.write(
        f"最后上场 — 我方：{title_name(player)}，敌方：{title_name(opponent)}"
    )

    with st.expander(f"完整战斗记录 · {len(st.session_state.battle_log)} 条", expanded=False):
        for line in st.session_state.battle_log:
            st.write(f"- {line}")
