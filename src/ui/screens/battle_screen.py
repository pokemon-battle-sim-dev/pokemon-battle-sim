"""Active Pokémon battle screen."""

import random

import streamlit as st

from src.battle import apply_end_of_turn_effects, execute_turn, is_battle_over
from src.models import BattleState, Move, PokemonBattleData
from src.state import reset_game
from src.ui.components import (
    format_move_label,
    render_move_details,
    render_pokemon_card,
)
from src.ui.sprites import render_sprite_gallery


def _choose_opponent_move(opponent: PokemonBattleData) -> Move:
    """Choose a move the opponent can currently use."""
    usable_moves = [move for move in opponent.moves if move.current_pp > 0]
    if usable_moves:
        return random.choice(usable_moves)
    if not opponent.moves:
        raise ValueError(f"{opponent.name} has no moves available.")
    # The battle engine is expected to handle Struggle when PP is exhausted.
    return opponent.moves[0]


def render_battle_screen() -> None:
    """Render the current turn and handle the player's move."""
    player: PokemonBattleData = st.session_state.player
    opponent: PokemonBattleData = st.session_state.opponent
    state: BattleState = st.session_state.battle_state

    st.title("⚔️ Battle Screen")

    st.session_state["_sprite_gallery_names"] = (
        (player.transformed_into or player.name).lower(),
        (opponent.transformed_into or opponent.name).lower(),
    )
    render_sprite_gallery()

    left, right = st.columns(2)
    with left:
        render_pokemon_card(player, state.player_hp, "Player")
    with right:
        render_pokemon_card(opponent, state.opponent_hp, "Opponent")

    st.divider()
    st.subheader(f"Turn {state.turn_count}")

    move_labels = [format_move_label(move) for move in player.moves]
    if not move_labels:
        st.error("Your Pokémon has no usable moves.")
        return

    selected_label = st.selectbox("Choose your move", move_labels, index=0)
    selected_move = player.moves[move_labels.index(selected_label)]

    with st.expander(
        "查看所选招式具体效果 / Show selected move effects",
        expanded=True,
    ):
        render_move_details(selected_move)

    if st.button("Use Move", type="primary"):
        try:
            opponent_move = _choose_opponent_move(opponent)
        except ValueError as exc:
            st.error(str(exc))
            return

        summary_lines = execute_turn(
            state=state,
            player=player,
            opponent=opponent,
            player_move=selected_move,
            opponent_move=opponent_move,
        )
        summary_lines += apply_end_of_turn_effects(
            state=state,
            player=player,
            opponent=opponent,
        )

        st.session_state.last_turn_summary = summary_lines
        st.session_state.battle_log.extend(summary_lines)

        if is_battle_over(state):
            if state.player_hp <= 0 and state.opponent_hp <= 0:
                state.winner = "draw"
            elif state.opponent_hp <= 0:
                state.winner = "player"
            else:
                state.winner = "opponent"
            st.session_state.screen = "result"
        else:
            state.turn_count += 1

        st.session_state.battle_state = state
        st.session_state.player = player
        st.session_state.opponent = opponent
        st.rerun()

    st.divider()
    st.subheader("Last Turn Summary")
    if st.session_state.last_turn_summary:
        for line in st.session_state.last_turn_summary:
            st.write(f"- {line}")
    else:
        st.caption("No turns yet.")

    st.subheader("Battle Log")
    for line in st.session_state.battle_log[-25:]:
        st.write(f"- {line}")
