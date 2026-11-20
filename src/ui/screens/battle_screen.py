"""Active Pokémon battle screen with multi-Pokémon team support."""

import random

import streamlit as st

from src.battle import (
    LOCKED_COMBO_MOVES,
    apply_end_of_turn_effects,
    execute_turn,
)
from src.models import BattleState, Move, PokemonBattleData, title_name
from src.ui.layout import render_layout_selector
from src.ui.components import render_pokemon_card
from src.ui.sprites import get_sprite_bytes, render_sprite_gallery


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


def _next_alive_index(hps, current: int) -> int:
    """Return the first party slot with HP remaining, excluding ``current``."""
    for index, hp in enumerate(hps):
        if index != current and hp > 0:
            return index
    return current


def _render_team_roster(team, hps, active_idx: int, title: str) -> None:
    """Render a compact roster of one side's party with HP and active marker."""
    st.markdown(f"**{title}**")
    columns = st.columns(len(team))
    for index, entry in enumerate(team):
        pokemon = entry["pokemon"]
        hp = int(hps[index])
        fainted = hp <= 0
        active = index == active_idx
        with columns[index]:
            with st.container(border=True):
                image_bytes = get_sprite_bytes(pokemon.name)
                if image_bytes:
                    st.image(image_bytes, width=46)
                label = title_name(pokemon)
                if fainted:
                    st.markdown(f"~~{label}~~ 💀")
                elif active:
                    st.markdown(f"**{label}** ⚔️")
                else:
                    st.markdown(label)
                ratio = max(0.0, min(1.0, hp / pokemon.max_hp if pokemon.max_hp else 0))
                st.progress(ratio, text=f"{max(0, hp)}/{pokemon.max_hp}")


def _handle_knockouts(state: BattleState, player_team, opponent_team, player_hps, opponent_hps):
    """Switch in the next Pokémon for any side whose active just fainted.

    Returns the log lines describing faints and switch-ins.
    """
    logs = []
    pi = state.player_idx
    oi = state.opponent_idx
    player_out = player_hps[pi] <= 0
    opponent_out = opponent_hps[oi] <= 0

    player_remaining = [i for i, hp in enumerate(player_hps) if hp > 0]
    opponent_remaining = [i for i, hp in enumerate(opponent_hps) if hp > 0]

    if not player_remaining and not opponent_remaining:
        state.winner = "draw"
    elif not player_remaining:
        state.winner = "opponent"
    elif not opponent_remaining:
        state.winner = "player"
    else:
        if player_out:
            fallen = player_team[pi]["pokemon"]
            new_pi = _next_alive_index(player_hps, pi)
            state.player_idx = new_pi
            logs.append(f"{title_name(fallen)} 倒下了！")
            logs.append(f"Go! {title_name(player_team[new_pi]['pokemon'])}!")
        if opponent_out:
            fallen = opponent_team[oi]["pokemon"]
            new_oi = _next_alive_index(opponent_hps, oi)
            state.opponent_idx = new_oi
            logs.append(f"Wild {title_name(fallen)} fainted!")
            logs.append(f"Opponent sent out {title_name(opponent_team[new_oi]['pokemon'])}!")

    # Re-sync the HP shown in the top-level state to the newly active Pokémon.
    state.player_hp = player_hps[state.player_idx]
    state.opponent_hp = opponent_hps[state.opponent_idx]
    return logs


def render_battle_screen() -> None:
    """Render the current turn and handle the player's move."""
    state: BattleState = st.session_state.battle_state
    player_team = st.session_state.player_team
    opponent_team = st.session_state.opponent_team
    player_hps = st.session_state.player_team_hps
    opponent_hps = st.session_state.opponent_team_hps

    pi = state.player_idx
    oi = state.opponent_idx
    player: PokemonBattleData = player_team[pi]["pokemon"]
    opponent: PokemonBattleData = opponent_team[oi]["pokemon"]

    # Keep the top-level HP in sync with the active party slots.
    state.player_hp = int(player_hps[pi])
    state.opponent_hp = int(opponent_hps[oi])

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

    _render_team_roster(player_team, player_hps, pi, "我方队伍")
    _render_team_roster(opponent_team, opponent_hps, oi, "敌方队伍")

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

        # Persist the active slots' HP before deciding on switch-ins.
        player_hps[pi] = state.player_hp
        opponent_hps[oi] = state.opponent_hp

        summary_lines += _handle_knockouts(
            state, player_team, opponent_team, player_hps, opponent_hps
        )

        st.session_state.last_turn_summary = summary_lines
        st.session_state.battle_log.extend(summary_lines)

        st.session_state.player = player_team[state.player_idx]["pokemon"]
        st.session_state.opponent = opponent_team[state.opponent_idx]["pokemon"]
        st.session_state["battle_selected_move"] = st.session_state.player.moves[0].name

        if state.winner is not None:
            st.session_state.screen = "result"
        else:
            state.turn_count += 1

        st.session_state.battle_state = state
        st.session_state.player_team_hps = player_hps
        st.session_state.opponent_team_hps = opponent_hps
        st.rerun()

    if st.session_state.last_turn_summary:
        st.caption("本回合：" + " · ".join(st.session_state.last_turn_summary[:3]))
