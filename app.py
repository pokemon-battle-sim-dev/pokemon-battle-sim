"""
AI-GENERATED FILE: app.py
Purpose: Streamlit entry point for Pokémon Battle Simulator.
"""

from __future__ import annotations

import random
from typing import List, Optional

import streamlit as st

from src.api import get_pokemon_choices, get_pokemon_details
from src.battle import apply_end_of_turn_effects, execute_turn, is_battle_over
from src.models import BattleState, Move, PokemonBattleData


def init_session() -> None:
    if "screen" not in st.session_state:
        st.session_state.screen = "init"
    if "player" not in st.session_state:
        st.session_state.player = None
    if "opponent" not in st.session_state:
        st.session_state.opponent = None
    if "battle_state" not in st.session_state:
        st.session_state.battle_state = None
    if "battle_log" not in st.session_state:
        st.session_state.battle_log = []
    if "last_turn_summary" not in st.session_state:
        st.session_state.last_turn_summary = []


def reset_game() -> None:
    st.session_state.screen = "init"
    st.session_state.player = None
    st.session_state.opponent = None
    st.session_state.battle_state = None
    st.session_state.battle_log = []
    st.session_state.last_turn_summary = []


def choose_random_opponent(exclude_name: str, all_choices: List[str]) -> str:
    candidates = [p for p in all_choices if p != exclude_name]
    return random.choice(candidates)


def format_move_label(m: Move) -> str:
    return f"{m.name.replace('-', ' ').title()} [PP {m.current_pp}/{m.pp}]"


def render_move_details(move: Move) -> None:
    """显示招式详细效果（你要求的部分）。"""
    st.markdown("#### 招式详情 / Move Details")
    st.write(
        f"- **Name**: {move.name.replace('-', ' ').title()}  \n"
        f"- **Type**: {move.move_type.title()}  \n"
        f"- **Class**: {move.damage_class.title()}  \n"
        f"- **Power**: {move.power}  \n"
        f"- **Accuracy**: {move.accuracy}  \n"
        f"- **PP**: {move.current_pp}/{move.pp}"
    )

    if move.stat_changes:
        change_text = ", ".join([f"{k} {v:+d}" for k, v in move.stat_changes.items()])
        st.write(f"- **Stat Changes**: {change_text}")

    if move.ailment and move.ailment not in {"none", "unknown"}:
        ail_ch = move.ailment_chance if move.ailment_chance is not None else 0
        st.write(f"- **Ailment**: {move.ailment} ({ail_ch}%)")

    if move.effect_entries:
        st.write("- **Effect text (from PokéAPI)**:")
        for e in move.effect_entries[:2]:
            st.caption(f"• {e}")


def render_init_screen() -> None:
    st.title("🎮 Pokémon Battle Simulator (v2)")
    st.write("Build your Pokémon and battle a random opponent fetched live from PokéAPI.")

    with st.spinner("Fetching Pokémon list from PokéAPI..."):
        choices = get_pokemon_choices(limit=151)

    if not choices:
        st.error("Failed to load Pokémon data from PokéAPI. Please try again.")
        return

    col1, col2 = st.columns(2)
    with col1:
        player_species = st.selectbox("Choose your Pokémon species", choices, index=24)
    with col2:
        randomize_ivs = st.checkbox("Randomize IV-style stat variation (+/-10%)", value=True)

    nature_style = st.selectbox(
        "Nature-like preference",
        options=[
            "neutral",
            "offense (+Atk, -Def)",
            "defense (+Def, -SpA)",
            "speed (+Spe, -SpD)",
            "special (+SpA, -Atk)",
        ],
        index=0,
    )

    if st.button("Start Battle", type="primary"):
        with st.spinner("Loading battle data from PokéAPI..."):
            player = get_pokemon_details(player_species, randomize_ivs=randomize_ivs, nature_style=nature_style)
            if player is None:
                st.error("Could not load your Pokémon.")
                return

            opponent_species = choose_random_opponent(player_species, choices)
            opponent = get_pokemon_details(opponent_species, randomize_ivs=True, nature_style="neutral")
            if opponent is None:
                st.error("Could not load opponent Pokémon.")
                return

        st.session_state.player = player
        st.session_state.opponent = opponent
        st.session_state.battle_state = BattleState(
            player_hp=player.max_hp,
            opponent_hp=opponent.max_hp,
            turn_count=1,
            winner=None,
        )
        st.session_state.battle_log = [f"A wild {opponent.name.title()} appeared!"]
        st.session_state.last_turn_summary = []
        st.session_state.screen = "battle"
        st.rerun()


def hp_bar(current: int, max_hp: int, label: str) -> None:
    pct = max(0.0, min(1.0, current / max_hp if max_hp else 0))
    st.write(f"**{label} HP:** {current}/{max_hp}")
    st.progress(pct)


def render_pokemon_card(pokemon: PokemonBattleData, current_hp: int, role: str) -> None:
    st.markdown(f"### {role}: {pokemon.name.title()} (Lv. {pokemon.level})")
    st.caption(f"Types: {', '.join([t.title() for t in pokemon.types])} | Ability: {pokemon.ability.title()}")
    hp_bar(current_hp, pokemon.max_hp, label=pokemon.name.title())
    status_text = pokemon.status if pokemon.status else "healthy"
    st.write(f"Status: **{status_text.title()}**")


def get_move_by_name(pokemon: PokemonBattleData, move_name: str) -> Optional[Move]:
    for mv in pokemon.moves:
        if mv.name == move_name:
            return mv
    return None


def choose_opponent_move(opponent: PokemonBattleData) -> Move:
    usable = [m for m in opponent.moves if m.current_pp > 0]
    if usable:
        return random.choice(usable)
    # all 0 PP -> pick first; battle engine will auto Struggle
    return opponent.moves[0]


def render_battle_screen() -> None:
    player: PokemonBattleData = st.session_state.player
    opponent: PokemonBattleData = st.session_state.opponent
    state: BattleState = st.session_state.battle_state

    st.title("⚔️ Battle Screen")

    left, right = st.columns(2)
    with left:
        render_pokemon_card(player, state.player_hp, "Player")
    with right:
        render_pokemon_card(opponent, state.opponent_hp, "Opponent")

    st.divider()
    st.subheader(f"Turn {state.turn_count}")

    move_labels = [format_move_label(m) for m in player.moves]
    selected_label = st.selectbox("Choose your move", move_labels, index=0)
    selected_index = move_labels.index(selected_label)
    selected_move = player.moves[selected_index]

    # 你要的：显示招式具体效果
    with st.expander("查看所选招式具体效果 / Show selected move effects", expanded=True):
        render_move_details(selected_move)

    if st.button("Use Move", type="primary"):
        opp_move = choose_opponent_move(opponent)

        summary_lines = execute_turn(
            state=state,
            player=player,
            opponent=opponent,
            player_move=selected_move,
            opponent_move=opp_move,
        )
        summary_lines += apply_end_of_turn_effects(state=state, player=player, opponent=opponent)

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


def render_result_screen() -> None:
    state: BattleState = st.session_state.battle_state
    player: PokemonBattleData = st.session_state.player
    opponent: PokemonBattleData = st.session_state.opponent

    st.title("🏁 Battle Result")
    if state.winner == "player":
        st.success(f"{player.name.title()} wins!")
    elif state.winner == "opponent":
        st.error(f"{opponent.name.title()} wins!")
    else:
        st.info("It's a draw!")

    st.write(f"Final HP — {player.name.title()}: {state.player_hp}, {opponent.name.title()}: {state.opponent_hp}")

    st.subheader("Full Battle Log")
    for line in st.session_state.battle_log:
        st.write(f"- {line}")

    if st.button("Play Again"):
        reset_game()
        st.rerun()


def main() -> None:
    st.set_page_config(page_title="Pokémon Battle Simulator", page_icon="🎮", layout="wide")
    init_session()

    if st.session_state.screen == "init":
        render_init_screen()
    elif st.session_state.screen == "battle":
        render_battle_screen()
    else:
        render_result_screen()


if __name__ == "__main__":
    main()