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


from concurrent.futures import ThreadPoolExecutor

from src.api import (
    get_pokemon_choices,
    get_pokemon_details,
    get_pokemon_sprite_image,
)
# import os
# from dotenv import load_dotenv

# load_dotenv()

# BASE_URL = os.getenv("POKEAPI_BASE_URL")
# if not BASE_URL:
#     raise RuntimeError("POKEAPI_BASE_URL is not set. Refusing to fallback to public API.")
# BASE_URL = BASE_URL.rstrip("/")
# print(f"[DEBUG] Using POKEAPI BASE_URL = {BASE_URL}")

@st.cache_data(show_spinner=False, ttl=3600)
def cached_pokemon_preview(name: str):
    return get_pokemon_details(name, randomize_ivs=False, nature_style="neutral", level=50)

# 图片线程池
@st.cache_resource
def get_sprite_executor():
    return ThreadPoolExecutor(max_workers=4)


# Future 保存后台图片任务
def get_sprite_future(name: str):
    """Get an independent image-loading task for each Pokémon."""

    name = name.strip().lower()

    # 每个 Session 单独维护图片任务
    if "sprite_futures" not in st.session_state:
        st.session_state["sprite_futures"] = {}

    futures = st.session_state["sprite_futures"]

    # 每个 Pokémon 使用自己的 Future
    if name not in futures:
        print(f"[SPRITE REQUEST] {name}")

        futures[name] = get_sprite_executor().submit(
            get_pokemon_sprite_image,
            name
        )

    return futures[name]


# 单独渲染图片区域
@st.fragment(run_every="1s")
def render_sprite_gallery():
    """Render images using the latest Pokémon names in session state."""

    # 每次 Fragment 刷新，都读取最新的选择
    names = st.session_state.get("_sprite_gallery_names", ())

    if not names:
        return

    columns = st.columns(len(names))

    for col, name in zip(columns, names):

        with col:
            name = name.strip().lower()

            future = get_sprite_future(name)

            if not future.done():
                st.caption(f"{name.title()}: Loading image...")
                continue

            try:
                image_bytes = future.result()
            except Exception as exc:
                print(f"[SPRITE ERROR] {name}: {exc}")
                image_bytes = None

            if image_bytes:
                st.image(
                    image_bytes,
                    width=180,
                    caption=name.title()
                )
            else:
                st.caption(
                    f"{name.title()}: Image unavailable."
                )
                
                
                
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
    """Render Pokémon building / initialization screen."""
    st.title("🎮 Pokémon Battle Simulator (v4)")
    st.write("Build your Pokémon and battle a random opponent fetched live from PokéAPI.")

    with st.spinner("Fetching Pokémon list from PokéAPI..."):
        choices = get_pokemon_choices(limit=151)  # Kanto for speed/stability

    if not choices:
        st.error("Failed to load Pokémon data from PokéAPI. Please try again.")
        return

    col1, col2 = st.columns([1, 1])

    with col1:
        player_species = st.selectbox("Choose your Pokémon species", choices, index=24)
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

    # 关键：预览当前选中的宝可梦（图片 + 招式）
    with col2:
        st.subheader("Preview")
        with st.spinner("Loading selected Pokémon preview..."):
            preview = cached_pokemon_preview(player_species)

        if preview is None:
            st.warning("Could not load preview.")
        else:
            # 调试信息：检查选择框和预览数据是否一致
            # st.caption(
            #     f"Selected: {player_species} | "
            #     f"Preview: {preview.name}"
            # )

            # 异步加载图片
            st.session_state["_sprite_gallery_names"] = (
                player_species.lower(),
            )

            render_sprite_gallery()

            # 基本信息
            st.caption(
                f"Types: {', '.join([t.title() for t in preview.types])} | "
                f"Ability: {preview.ability.title()} | Lv.{preview.level}"
            )

            # 招式预览（你要的）
            st.markdown("#### Moves Preview")
            for mv in preview.moves:
                st.markdown(
                    f"**{mv.name.replace('-', ' ').title()}** "
                    f"(Type: {mv.move_type.title()}, Class: {mv.damage_class.title()}, "
                    f"Power: {mv.power}, Acc: {mv.accuracy}, PP: {mv.current_pp}/{mv.pp})"
                )

                # 效果文本（从 PokeAPI 来）
                if mv.effect_entries:
                    st.caption(f"Effect: {mv.effect_entries[0]}")
                else:
                    st.caption("Effect: No effect text available.")

                if mv.stat_changes:
                    change_text = ", ".join([f"{k} {v:+d}" for k, v in mv.stat_changes.items()])
                    st.caption(f"Stat changes: {change_text}")

                if mv.ailment and mv.ailment not in {"none", "unknown"}:
                    chance = mv.ailment_chance if mv.ailment_chance is not None else 0
                    st.caption(f"Ailment: {mv.ailment} ({chance}%)")

                st.markdown("---")

    if st.button("Start Battle", type="primary"):
        with st.spinner("Loading battle data from PokéAPI..."):
            player = get_pokemon_details(player_species, randomize_ivs=randomize_ivs, nature_style=nature_style)
            if player is None:
                st.error("Could not load your Pokémon. Try another species.")
                return

            opponent_species = choose_random_opponent(player_species, choices)
            opponent = get_pokemon_details(opponent_species, randomize_ivs=True, nature_style="neutral")
            if opponent is None:
                st.error("Could not load opponent Pokémon. Please try again.")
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
    
    def _stage_text(stages: dict) -> str:
        return (
            f"Atk {stages['attack']:+d} | Def {stages['defense']:+d} | "
            f"SpA {stages['sp_attack']:+d} | SpD {stages['sp_defense']:+d} | Spe {stages['speed']:+d}"
        )
        
    st.write(f"Stat Stages: {_stage_text(pokemon.stat_stages)}")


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

    # Load both Pokémon images independently
    st.session_state["_sprite_gallery_names"] = (
        player.name.lower(),
        opponent.name.lower(),
    )

    render_sprite_gallery()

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

    st.session_state["_sprite_gallery_names"] = (
        player.name.lower(),
        opponent.name.lower(),
    )

    render_sprite_gallery()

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