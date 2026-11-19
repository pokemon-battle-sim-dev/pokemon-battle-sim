"""Active Pokémon battle screen."""

import random

import streamlit as st

from src.battle import (
    LOCKED_COMBO_MOVES,
    apply_end_of_turn_effects,
    execute_turn,
    is_battle_over,
)
from src.models import BattleState, Move, PokemonBattleData
from src.ui.layout import render_layout_selector
from src.ui.components import render_pokemon_card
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


def _move_hover_details(move: Move) -> str:
    """Build the full move summary shown when its battle button is hovered."""
    move_class = {"physical": "物理", "special": "特殊", "status": "变化"}.get(
        move.damage_class, move.damage_class
    )
    accuracy = f"{move.accuracy}%" if move.accuracy is not None else "—"
    lines = [
        f"属性：{move.move_type.title()} · 类别：{move_class}",
        f"威力：{move.power or '—'} · 命中率：{accuracy} · PP：{move.current_pp}/{move.pp}",
        f"效果：{move.effect_entries[0] if move.effect_entries else '暂无效果说明'}",
    ]
    if move.effect_chance is not None:
        lines.append(f"附加效果触发率：{move.effect_chance}%")
    if move.ailment and move.ailment not in {"none", "unknown"}:
        lines.append(f"异常状态：{move.ailment}")
    if move.stat_changes:
        changes = ", ".join(
            f"{key.replace('_', ' ')} {value:+d}"
            for key, value in move.stat_changes.items()
        )
        lines.append(f"能力变化：{changes}")
    min_hits = getattr(move, "min_hits", 1)
    max_hits = getattr(move, "max_hits", 1)
    if min_hits > 1 or max_hits > 1:
        lines.append(
            f"连击次数：{min_hits}–{max_hits} 次"
            if min_hits != max_hits
            else f"连击次数：{min_hits} 次"
        )
    if getattr(move, "is_charge_move", False):
        lines.append("需要蓄力一回合，下一回合自动释放。")
    if getattr(move, "accuracy_per_hit", False):
        lines.append("每一击分别判定命中；失手后本次连击结束。")
    if move.name in LOCKED_COMBO_MOVES:
        lines.append("连续攻击时威力逐回合翻倍，最多连续五回合。")
    elif move.name == "fury-cutter":
        lines.append("连续选择时威力逐回合翻倍，最多提升至五段。")
    return "\n\n".join(lines)


def render_battle_screen() -> None:
    """Render the current turn and handle the player's move."""
    player: PokemonBattleData = st.session_state.player
    opponent: PokemonBattleData = st.session_state.opponent
    state: BattleState = st.session_state.battle_state
    charging_move = getattr(player, "charging_move", None)
    consecutive_move = getattr(player, "consecutive_move", None)
    consecutive_move_count = getattr(player, "consecutive_move_count", 0)
    locked_combo = (
        consecutive_move
        if consecutive_move in LOCKED_COMBO_MOVES and consecutive_move_count > 0
        else None
    )
    forced_move = charging_move or locked_combo

    title_col, layout_col, turn_col = st.columns([2.8, 1.45, 1])
    with title_col:
        st.title("⚔️ Battle")
    with layout_col:
        render_layout_selector(compact=True)
    with turn_col:
        st.markdown(f"### Turn {state.turn_count}")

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

    if not player.moves:
        st.error("Your Pokémon has no usable moves.")
        return

    selected_move_name = forced_move or st.session_state.get("battle_selected_move")
    if selected_move_name not in {move.name for move in player.moves}:
        selected_move_name = player.moves[0].name
        st.session_state["battle_selected_move"] = selected_move_name
    selected_move = next(move for move in player.moves if move.name == selected_move_name)

    move_panel, log_panel = st.columns([1.05, .95])
    with move_panel:
        st.subheader("选择招式")
        if charging_move:
            st.info(
                f"正在蓄力：{charging_move.replace('-', ' ').title()}。"
                "下一回合会自动释放。"
            )
        elif locked_combo:
            st.info(
                f"连续攻击进行中：{locked_combo.replace('-', ' ').title()}。"
                "下一回合会自动继续。"
            )
        if getattr(player, "charged", False):
            st.caption("蓄电效果已就绪：下一次电属性攻击威力翻倍。")
        move_columns = st.columns(2)
        for index, move in enumerate(player.moves):
            accuracy = f"{move.accuracy}%" if move.accuracy is not None else "—"
            move_class = {"physical": "物理", "special": "特殊", "status": "变化"}.get(
                move.damage_class, move.damage_class
            )
            with move_columns[index % 2]:
                with st.container(border=True):
                    if st.button(
                        f"{move.name.replace('-', ' ').title()} · {move.move_type.title()}",
                        key=f"battle_move_choice_{index}",
                        type=("primary" if move.name == selected_move_name else "secondary"),
                        help=_move_hover_details(move),
                        use_container_width=True,
                        disabled=bool(forced_move),
                    ):
                        st.session_state["battle_selected_move"] = move.name
                        st.rerun()
                    st.caption(
                        f"{move_class} · 威力 {move.power or '变化'} · "
                        f"命中 {accuracy} · PP {move.current_pp}/{move.pp}"
                    )

        st.caption(f"当前选择：{selected_move.name.replace('-', ' ').title()}")
        use_move = st.button(
            "继续连续攻击  →" if locked_combo else (
                "释放蓄力招式  →" if charging_move else "使用招式  →"
            ),
            type="primary",
            key="use_battle_move",
            use_container_width=True,
        )

    with log_panel:
        st.subheader("上一回合战斗记录")
        with st.container(height=300, border=True):
            last_turn = st.session_state.get("last_turn_summary", [])
            if last_turn:
                st.markdown("\n".join(f"- {line}" for line in last_turn))
            else:
                st.caption("第一回合尚未开始。选择左侧招式后开始对战。")
        if st.button(
            "查看完整战斗记录  →",
            key="open_battle_log",
            use_container_width=True,
        ):
            st.session_state.screen = "battle_log"
            st.rerun()

    if use_move:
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

    if st.session_state.last_turn_summary:
        st.caption("本回合：" + " · ".join(st.session_state.last_turn_summary[:3]))

