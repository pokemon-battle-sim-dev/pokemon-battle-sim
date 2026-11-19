"""Battle result screen."""

import streamlit as st

from src.models import BattleState, PokemonBattleData
from src.state import reset_game
from src.ui.layout import render_layout_selector
from src.ui.sprites import render_sprite_gallery


def render_result_screen() -> None:
    """Render the winner, final HP, images, and full battle log."""
    state: BattleState = st.session_state.battle_state
    player: PokemonBattleData = st.session_state.player
    opponent: PokemonBattleData = st.session_state.opponent

    heading_col, layout_col, restart_col = st.columns([2.8, 1.25, 1.15])
    with heading_col:
        st.title("🏁 Battle Result")
    with layout_col:
        render_layout_selector(compact=True)
    with restart_col:
        if st.button("再来一局", type="primary", use_container_width=True):
            reset_game()
            st.rerun()

    if state.winner == "player":
        st.success(f"{player.name.title()} wins!")
    elif state.winner == "opponent":
        st.error(f"{opponent.name.title()} wins!")
    else:
        st.info("It's a draw!")

    st.session_state["_sprite_gallery_names"] = (
        player.name.lower(),
        opponent.name.lower(),
    )
    render_sprite_gallery()

    st.write(
        f"Final HP — {player.name.title()}: {state.player_hp}, "
        f"{opponent.name.title()}: {state.opponent_hp}"
    )

    with st.expander(f"完整战斗记录 · {len(st.session_state.battle_log)} 条", expanded=False):
        for line in st.session_state.battle_log:
            st.write(f"- {line}")
