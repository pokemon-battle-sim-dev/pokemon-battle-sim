"""Classic-style single-player battle screen.

The screen is organised into five regions: a header, the battle arena
(opponent / field environment / player), the interaction panel, a collapsible
battle log, and a result screen once the battle ends. All battle outcomes come
from the existing Battle Engine (``execute_turn`` / ``apply_end_of_turn_effects``);
this module only renders the current state and forwards the player's chosen
actions to that engine.
"""

import random

import streamlit as st

from src.battle import (
    LOCKED_COMBO_MOVES,
    _apply_entry_abilities,
    _apply_entry_hazards,
    _perform_attack,
    _reset_on_switch_out,
    apply_end_of_turn_effects,
    execute_turn,
)
from src.battle_events import (
    BATTLE_END,
    DAMAGE,
    FAINT,
    FIELD_CHANGE,
    HEAL,
    ITEM_EFFECT,
    MOVE_FAILED,
    MOVE_HIT,
    MOVE_MISS,
    MOVE_START,
    STAT_CHANGE,
    STATUS_APPLY,
    STATUS_DAMAGE,
    SWITCH_IN,
    SWITCH_OUT,
    TURN_END,
    WEATHER_CHANGE,
    _record,
    active_recorder,
    begin_recording,
    stop_recording,
)
from src.models import BattleState, Move, PokemonBattleData, ReservePokemon, title_name
from src.ui.components import MOVE_TYPE_COLORS, hp_bar, hp_color, stat_stages_html, status_badge
from src.ui.layout import render_layout_selector
from src.ui.presentation import (
    finish_presentation,
    next_event,
    pause_playback,
    resume_playback,
    set_speed,
    skip_turn,
    start_presentation,
    sync_playback,
)
from src.ui.sprites import get_sprite_bytes


_MOVE_CLASS_LABELS = {"physical": "物理", "special": "特殊", "status": "变化"}

_WEATHER_LABELS = {
    "sun": "☀️ 晴天", "rain": "🌧️ 雨天", "sandstorm": "🏜️ 沙暴",
    "hail": "❄️ 冰雹", "snow": "🌨️ 下雪", "shadow-sky": "🌑 暗影天空",
}
_TERRAIN_LABELS = {
    "electric": "⚡ 电气场地", "grassy": "🌿 青草场地",
    "misty": "🌫️ 薄雾场地", "psychic": "🔮 精神场地",
}
_FIELD_LABELS = {
    "trick-room": "🔁 戏法空间", "tailwind": "🌬️ 顺风",
    "wonder-room": "🪞 奇妙空间", "gravity": "🪐 重力",
    "mud-sport": "💧 泥浆竞技", "water-sport": "💦 水之竞技",
    "safeguard": "🛡️ 神秘守护", "mist": "🌫️ 白雾",
}
_SCREEN_LABELS = {"reflect": "🛡️ 反射壁", "light-screen": "🛡️ 光墙", "aurora-veil": "🌈 极光幕"}

_STATUS_TITLE = {
    None: "🔴 对战中", "player": "🟢 胜利", "opponent": "🔴 失败", "draw": "⚪ 平局",
}

# Human-readable labels + emoji for each battle event type in the timeline.
_EVENT_LABELS = {
    MOVE_START: "🎯 使用招式",
    MOVE_HIT: "✅ 命中",
    MOVE_MISS: "❌ 未命中",
    MOVE_FAILED: "🚫 招式失败",
    DAMAGE: "💥 造成伤害",
    HEAL: "💚 回复",
    STAT_CHANGE: "📈 能力变化",
    STATUS_APPLY: "🌀 状态施加",
    STATUS_DAMAGE: "🩸 状态伤害",
    SWITCH_OUT: "🔙 退场",
    SWITCH_IN: "🔜 登场",
    FAINT: "💀 倒下",
    WEATHER_CHANGE: "🌦️ 天气变化",
    FIELD_CHANGE: "🟩 场地变化",
    ITEM_EFFECT: "🎁 道具效果",
    TURN_END: "⏭️ 回合结束",
    BATTLE_END: "🏁 战斗结束",
}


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
    move_class = _MOVE_CLASS_LABELS.get(move.damage_class, move.damage_class)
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


def _forced_move_of(player: PokemonBattleData):
    """Return the move the player is locked into (charge/combo), or None."""
    charging = getattr(player, "charging_move", None)
    consecutive = getattr(player, "consecutive_move", None)
    count = getattr(player, "consecutive_move_count", 0)
    if consecutive in LOCKED_COMBO_MOVES and count > 0:
        return consecutive
    return charging


def _move_is_usable(move: Move, player: PokemonBattleData, forced_move) -> tuple:
    """Return ``(usable, reason)`` for a move, mirroring the engine's checks."""
    if forced_move:
        return False, "正在蓄力/连续攻击中"
    if move.current_pp <= 0:
        return False, "PP 耗尽"
    if player.disabled_moves.get(move.name, 0) > 0:
        return False, "被封印（Disable）"
    if player.volatile_statuses.get("taunt", 0) > 0 and move.damage_class == "status":
        return False, "被挑衅（Taunt）"
    if (
        player.volatile_statuses.get("torment", 0) > 0
        and player.last_used_move is not None
        and move.name == player.last_used_move.name
    ):
        return False, "被折磨（Torment）"
    return True, ""


def _handle_knockouts(state, player_team, opponent_team, player_hps, opponent_hps,
                      *, player_choice: bool = False):
    """Switch in replacements for any active that just fainted.

    Returns ``(logs, needs_player_switch)``. A FAINT event is recorded for every
    Pokémon that went down — including the final one, which previously slipped
    through silently. The opponent always auto-switches to its first alive
    reserve (the AI choice). For the player's side:

    * When ``player_choice`` is False (fast mode) the first alive reserve is
      auto-selected, preserving the original fast-battle behaviour.
    * When ``player_choice`` is True (normal-speed mode) no reserve is chosen:
      ``needs_player_switch`` is returned True so the caller can pause playback
      and let the player pick a substitute before the turn is finalized.
    """
    logs = []
    pi = state.player_idx
    oi = state.opponent_idx
    player_out = player_hps[pi] <= 0
    opponent_out = opponent_hps[oi] <= 0

    player_remaining = [i for i, hp in enumerate(player_hps) if hp > 0]
    opponent_remaining = [i for i, hp in enumerate(opponent_hps) if hp > 0]

    needs_player_switch = False

    # Record FAINT for every side that went down (including the final knockout).
    if player_out:
        fallen = player_team[pi]["pokemon"]
        _record(FAINT, actor="player", text=f"{title_name(fallen)} 倒下了！",
                hp_updates={"player": 0})
        logs.append(f"{title_name(fallen)} 倒下了！")
    if opponent_out:
        fallen = opponent_team[oi]["pokemon"]
        _record(FAINT, actor="opponent", text=f"Wild {title_name(fallen)} fainted!",
                hp_updates={"opponent": 0})
        logs.append(f"Wild {title_name(fallen)} fainted!")

    if not player_remaining and not opponent_remaining:
        state.winner = "draw"
    elif not player_remaining:
        state.winner = "opponent"
    elif not opponent_remaining:
        state.winner = "player"
    else:
        # The opponent's replacement is always chosen by the AI.
        if opponent_out:
            new_oi = _next_alive_index(opponent_hps, oi)
            state.opponent_idx = new_oi
            recorder = active_recorder()
            if recorder is not None:
                recorder.remap(opponent=opponent_team[new_oi]["pokemon"])
            _record(SWITCH_IN, actor="opponent",
                    text=f"Opponent sent out {title_name(opponent_team[new_oi]['pokemon'])}!",
                    hp_updates={"opponent": int(opponent_hps[new_oi])})
            logs.append(f"Opponent sent out {title_name(opponent_team[new_oi]['pokemon'])}!")
        # The player's replacement: auto-select in fast mode, or defer to the
        # player's choice in normal-speed mode.
        if player_out:
            if player_choice:
                needs_player_switch = True
            else:
                new_pi = _next_alive_index(player_hps, pi)
                state.player_idx = new_pi
                recorder = active_recorder()
                if recorder is not None:
                    recorder.remap(player=player_team[new_pi]["pokemon"])
                _record(SWITCH_IN, actor="player",
                        text=f"Go! {title_name(player_team[new_pi]['pokemon'])}!",
                        hp_updates={"player": int(player_hps[new_pi])})
                logs.append(f"Go! {title_name(player_team[new_pi]['pokemon'])}!")

    state.player_hp = player_hps[state.player_idx]
    state.opponent_hp = opponent_hps[state.opponent_idx]
    return logs, needs_player_switch


# ---------------------------------------------------------------------------
# Rendering helpers
# ---------------------------------------------------------------------------

def _render_battle_header(state: BattleState) -> None:
    """Render the top navigation row: title, mode switch, settings, exit."""
    title_col, mode_col, right_col = st.columns([2.6, 1.9, 2.0])
    with title_col:
        st.markdown("## ⚔️ 宝可梦对战")
    with mode_col:
        _render_battle_mode_selector()
    with right_col:
        layout_col, exit_col = st.columns([1.35, 1])
        with layout_col:
            render_layout_selector(compact=True)
        with exit_col:
            if st.button("🚪 退出", key="battle_exit", use_container_width=True):
                stop_recording()
                st.session_state.screen = "init"
                st.session_state.battle_interaction_mode = "main"
                st.session_state.presentation = None
                st.session_state.pending_player_switch = False
                st.rerun()


def _render_pokemon_panel(pokemon: PokemonBattleData, current_hp: int, role_label: str) -> None:
    """Render one Pokémon's sprite, identity, HP bar, status and stat stages."""
    with st.container(border=True):
        st.caption(role_label)
        sprite_col, info_col = st.columns([1, 2.1])
        with sprite_col:
            sprite_name = (pokemon.transformed_into or pokemon.name).lower()
            image_bytes = get_sprite_bytes(sprite_name)
            if image_bytes:
                st.image(image_bytes, width=140)
            else:
                st.caption("暂无图片")
        with info_col:
            identity = title_name(pokemon)
            if pokemon.transformed_into:
                identity += f" → {pokemon.transformed_into.title()}"
            st.markdown(f"**{identity}** · Lv. {pokemon.level}")
            if pokemon.nickname:
                st.caption(f"物种：{pokemon.name.replace('-', ' ').title()}")
            st.caption(
                f"属性：{' / '.join(t.title() for t in pokemon.types)} · "
                f"特性：{pokemon.ability.title()}"
            )
            hp_bar(current_hp, pokemon.max_hp)
            badge = status_badge(pokemon.status)
            if badge:
                st.markdown(badge, unsafe_allow_html=True)
        st.markdown("**能力等级变化**")
        st.markdown(stat_stages_html(pokemon.stat_stages), unsafe_allow_html=True)


_PHASE_LABELS = {
    "main": "选择行动",
    "move": "选择招式",
    "bag": "背包",
    "pokemon": "替换宝可梦",
    "forced_switch": "选择替补",
}


def _render_battle_status(state: BattleState, phase: str) -> None:
    """Render the battle status / current-turn banner between the arena and the log.

    A neutral, low-key style is used during normal play; once the battle has a
    winner the banner switches to a prominent success / defeat / draw colour.
    """
    if state.winner is not None:
        if state.winner == "player":
            text, style = "🏁 战斗结束！你获胜了！", (
                "background:rgba(34,197,94,.16);border-color:rgba(34,197,94,.55);"
                "color:#86efac;"
            )
        elif state.winner == "opponent":
            text, style = "🏁 战斗结束！对手获胜！", (
                "background:rgba(239,68,68,.16);border-color:rgba(239,68,68,.55);"
                "color:#fca5a5;"
            )
        else:
            text, style = "🏁 战斗结束！平局！", (
                "background:rgba(148,163,184,.16);border-color:rgba(148,163,184,.55);"
                "color:#cbd5e1;"
            )
    else:
        phase_label = _PHASE_LABELS.get(phase)
        text = f"第 {state.turn_count} 回合"
        if phase_label:
            text += f" · {phase_label}"
        style = (
            "background:rgba(120,150,190,.08);border-color:rgba(120,150,190,.3);"
            "color:#9fb3cc;"
        )
    st.markdown(
        f"<div style='margin:.3rem 0 .55rem;padding:.42rem .7rem;border-radius:10px;"
        f"border:1px solid;{style}font-size:.88rem;font-weight:600;'>{text}</div>",
        unsafe_allow_html=True,
    )


def _render_field_environment(player: PokemonBattleData) -> None:
    """Render the weather/terrain line plus any active field effects.

    Weather and terrain are always shown (falling back to "无" when absent).
    Trick Room is only shown while active, with its remaining turn count read
    straight from the battle state. This panel now sits below the header.
    """
    effects = getattr(player, "battle_effects", {}) or {}
    with st.container(border=True):
        st.markdown("**🌦️ 战场环境**")

        weather = effects.get("weather")
        if isinstance(weather, dict) and weather.get("name"):
            name = weather["name"]
            turns = weather.get("turns")
            weather_text = _WEATHER_LABELS.get(name, name.title()) + (
                f"（剩余 {turns} 回合）" if turns else ""
            )
        else:
            weather_text = "无（Clear）"
        terrain = effects.get("terrain")
        if isinstance(terrain, dict) and terrain.get("name"):
            name = terrain["name"]
            turns = terrain.get("turns")
            terrain_text = _TERRAIN_LABELS.get(name, name.title()) + (
                f"（剩余 {turns} 回合）" if turns else ""
            )
        else:
            terrain_text = "无（None）"
        st.markdown(f"天气：{weather_text}　·　场地：{terrain_text}")

        trick_room = effects.get("trick-room", 0)
        if trick_room > 0:
            st.markdown(f"🔁 戏法空间 · 剩余 {trick_room} 回合")

        extra = []
        for key, label in _FIELD_LABELS.items():
            if key == "trick-room":
                continue
            if effects.get(key, 0) > 0:
                extra.append(f"{label}（{effects[key]} 回合）")
        screens = effects.get("screens")
        if isinstance(screens, dict):
            for key, turns in screens.items():
                if turns > 0:
                    extra.append(
                        f"{_SCREEN_LABELS.get(key, key.replace('-', ' ').title())}（{turns} 回合）"
                    )
        if extra:
            st.caption("其他效果：" + " · ".join(extra))


# ---------------------------------------------------------------------------
# Interaction panels
# ---------------------------------------------------------------------------

def _render_main_menu() -> None:
    """Render the 2x2 main action grid: Fight / Bag / Pokémon / Run."""
    st.markdown("#### 选择行动")
    top = st.columns(2)
    bottom = st.columns(2)
    items = [
        ("Fight", "⚔️", "选择招式进行攻击", "move"),
        ("Bag", "🎒", "使用背包中的道具", "bag"),
        ("Pokémon", "🔄", "替换上场的宝可梦", "pokemon"),
        ("Run", "🏃", "尝试逃离战斗", "run"),
    ]
    for index, (title, icon, desc, target) in enumerate(items):
        column = (top if index < 2 else bottom)[index % 2]
        with column:
            if st.button(f"{icon} {title}", key=f"battle_menu_{target}", use_container_width=True):
                if target == "run":
                    st.toast("这是训练家对战，无法逃跑！", icon="🚫")
                else:
                    st.session_state.battle_interaction_mode = target
                    st.rerun()
            st.caption(desc)


def _render_move_selection(player: PokemonBattleData, forced_move, state: BattleState) -> None:
    """Render the move-selection panel and execute the chosen move."""
    st.markdown("#### 选择招式")
    if forced_move:
        st.info(
            f"正在蓄力/连续攻击：{forced_move.replace('-', ' ').title()}，本回合自动继续。"
        )
    if getattr(player, "charged", False):
        st.caption("蓄电效果已就绪：下一次电属性攻击威力翻倍。")

    moves = list(player.moves)[:4]
    if not moves:
        st.warning("当前宝可梦没有可用招式。")
        return

    selected_name = forced_move or st.session_state.get("battle_selected_move")
    if selected_name not in {move.name for move in moves}:
        selected_name = moves[0].name
        st.session_state["battle_selected_move"] = selected_name
    selected_move = next(move for move in moves if move.name == selected_name)

    # 2x2 move-card grid.
    for row in range(2):
        columns = st.columns(2)
        for col_index, column in enumerate(columns):
            idx = row * 2 + col_index
            if idx >= len(moves):
                continue
            move = moves[idx]
            usable, reason = _move_is_usable(move, player, forced_move)
            with column:
                with st.container(border=True):
                    is_selected = move.name == selected_name
                    if st.button(
                        move.name.replace("-", " ").title(),
                        key=f"battle_move_card_{idx}",
                        type="primary" if is_selected else "secondary",
                        use_container_width=True,
                        disabled=not usable,
                        help=_move_hover_details(move),
                    ):
                        st.session_state["battle_selected_move"] = move.name
                        st.rerun()
                    type_color = MOVE_TYPE_COLORS.get(move.move_type, "#77839a")
                    st.markdown(
                        f'<span style="display:inline-block;padding:0 8px;border-radius:999px;'
                        f'background:{type_color};color:#fff;font-size:.68rem;font-weight:700;">'
                        f'{move.move_type.title()}</span>'
                        f'<span style="margin-left:6px;color:#8fa3bf;font-size:.72rem;">'
                        f'{_MOVE_CLASS_LABELS.get(move.damage_class, move.damage_class)}</span>',
                        unsafe_allow_html=True,
                    )
                    power = move.power if move.power else "—"
                    accuracy = f"{move.accuracy}%" if move.accuracy is not None else "—"
                    st.caption(f"威力 {power} · 命中 {accuracy} · PP {move.current_pp}/{move.pp}")
                    effect = move.effect_entries[0] if move.effect_entries else "暂无效果说明"
                    st.caption(effect)
                    if reason:
                        st.caption(f"🚫 {reason}")

    # Execute / confirm buttons.
    if forced_move:
        use_label = (
            "继续连续攻击 →" if forced_move in LOCKED_COMBO_MOVES else "释放蓄力招式 →"
        )
    else:
        use_label = f"使用 {selected_move.name.replace('-', ' ').title()} →"
    if st.button(use_label, key="use_battle_move", type="primary", use_container_width=True):
        _resolve_player_turn(state, selected_move)
    if st.button("← 返回", key="move_back", use_container_width=True):
        st.session_state.battle_interaction_mode = "main"
        st.rerun()


def _render_bag_selection() -> None:
    """Render the battle bag. The project has no bag system yet, so this is
    an honest placeholder rather than fabricated items."""
    st.markdown("#### 背包")
    st.info("当前版本尚未实现在战斗中使用道具，背包为空。")
    st.caption("道具系统暂未接入战斗流程，敬请期待。")
    if st.button("← 返回", key="bag_back", use_container_width=True):
        st.session_state.battle_interaction_mode = "main"
        st.rerun()


def _render_pokemon_switch_selection(team, hps, active_idx: int, state: BattleState) -> None:
    """Render the party and allow switching to a healthy benched Pokémon."""
    st.markdown("#### 替换宝可梦")
    st.caption("选择一只存活的队友替换上场（会消耗本回合行动，对手随后会攻击新上场的宝可梦）。")
    for idx, entry in enumerate(team):
        pokemon = entry["pokemon"]
        hp = int(hps[idx])
        fainted = hp <= 0
        active = idx == active_idx
        with st.container(border=True):
            sprite_col, info_col, action_col = st.columns([0.8, 2.4, 1.05])
            with sprite_col:
                image_bytes = get_sprite_bytes(pokemon.name)
                if image_bytes:
                    st.image(image_bytes, width=52)
            with info_col:
                identity = title_name(pokemon)
                marker = "⚔️ 在场" if active else ("💀 濒死" if fainted else "")
                st.markdown(f"**{identity}** · Lv. {pokemon.level} {marker}")
                hp_bar(hp, pokemon.max_hp)
                badge = status_badge(pokemon.status)
                if badge:
                    st.markdown(badge, unsafe_allow_html=True)
            with action_col:
                if active:
                    st.caption("当前在场")
                elif fainted:
                    st.caption("无法上场")
                else:
                    if st.button("替换上场", key=f"switch_to_{idx}", use_container_width=True):
                        _perform_manual_switch(state, idx)
    if st.button("← 返回", key="switch_back", use_container_width=True):
        st.session_state.battle_interaction_mode = "main"
        st.rerun()


def _render_forced_switch_selection(team, hps, state: BattleState) -> None:
    """Render the mandatory substitute picker after the active Pokémon fainted.

    Unlike a manual switch there is no "back" action — the player must send out
    one of their alive reserves to continue the battle.
    """
    st.markdown("#### 🔄 选择替补宝可梦")
    st.warning("你的宝可梦倒下了！请选择一只存活的宝可梦替换上场。")
    alive = [idx for idx, hp in enumerate(hps) if hp > 0 and idx != state.player_idx]
    if not alive:
        st.error("没有可用的替补宝可梦。")
        return
    for idx in alive:
        pokemon = team[idx]["pokemon"]
        hp = int(hps[idx])
        with st.container(border=True):
            sprite_col, info_col, action_col = st.columns([0.8, 2.4, 1.05])
            with sprite_col:
                image_bytes = get_sprite_bytes(pokemon.name)
                if image_bytes:
                    st.image(image_bytes, width=52)
            with info_col:
                st.markdown(f"**{title_name(pokemon)}** · Lv. {pokemon.level}")
                hp_bar(hp, pokemon.max_hp)
                badge = status_badge(pokemon.status)
                if badge:
                    st.markdown(badge, unsafe_allow_html=True)
            with action_col:
                if st.button("替换上场", key=f"forced_switch_to_{idx}", use_container_width=True):
                    _perform_forced_switch(state, idx)


def _group_log_by_turn(log, turns):
    """Group flat log lines into ``[(turn, [lines]), ...]`` by turn number.

    Consecutive lines sharing the same turn are kept together in order. Lines
    without a turn entry (older sessions) fall into a ``None`` group.
    """
    grouped = []
    current_turn = None
    for index, line in enumerate(log):
        turn = turns[index] if index < len(turns) else None
        if turn != current_turn:
            current_turn = turn
            grouped.append((turn, [line]))
        else:
            grouped[-1][1].append(line)
    return grouped


def _render_battle_log() -> None:
    """Render the Recent Battle summary and the turn-grouped full battle log."""
    log = st.session_state.get("battle_log", [])
    turns = st.session_state.get("battle_log_turns", [])
    last_turn = st.session_state.get("last_turn_summary", [])

    # --- Recent Battle (kept; shows the latest turn's events) --------------
    if last_turn:
        recent_turn = turns[-1] if turns else None
        st.markdown("#### 📋 最近战况")
        if recent_turn:
            st.markdown(f"**第 {recent_turn} 回合**")
        for line in last_turn[:3]:
            st.markdown(f"- {line}")

    # --- Full Battle Log, grouped by turn -----------------------------------
    with st.expander(f"📜 完整战斗记录（{len(log)} 条）"):
        if not log:
            st.caption("战斗尚未开始。")
            return
        for turn, lines in _group_log_by_turn(log, turns):
            if turn is None:
                st.markdown("**——**")
            elif turn == 0:
                st.markdown("**开局**")
            else:
                st.markdown(f"**第 {turn} 回合**")
            for line in lines:
                st.markdown(f"- {line}")


# ---------------------------------------------------------------------------
# Action handlers
# ---------------------------------------------------------------------------

def _finalize_resolved_turn(state: BattleState, logs, recording: bool,
                            needs_player_switch: bool) -> None:
    """Persist a resolved turn and transition to presentation / result / next turn.

    When ``needs_player_switch`` is True (normal-speed mode and the player's
    active fainted but reserves remain), the turn is *not* finalized yet: the
    active recorder is kept open, the player is asked to pick a substitute, and
    the switch-in + turn end are appended once that choice is made.
    """
    player_team = st.session_state.player_team
    opponent_team = st.session_state.opponent_team
    player_hps = st.session_state.player_team_hps
    opponent_hps = st.session_state.opponent_team_hps

    st.session_state.last_turn_summary = logs
    st.session_state.battle_log.extend(logs)
    st.session_state.battle_log_turns.extend([state.turn_count] * len(logs))
    st.session_state.player = player_team[state.player_idx]["pokemon"]
    st.session_state.opponent = opponent_team[state.opponent_idx]["pokemon"]
    st.session_state.battle_state = state
    st.session_state.player_team_hps = player_hps
    st.session_state.opponent_team_hps = opponent_hps

    if recording and needs_player_switch:
        st.session_state.pending_player_switch = True
        st.session_state.battle_interaction_mode = "forced_switch"
        # The recorder stays open so the switch-in + turn end can be appended.
        st.rerun()

    events = []
    if recording:
        recorder = active_recorder()
        if recorder is not None:
            recorder.finalize(
                TURN_END,
                text=f"第 {state.turn_count} 回合结束",
                hp_player=state.player_hp,
                hp_opponent=state.opponent_hp,
            )
            if state.winner is not None:
                recorder.finalize(
                    BATTLE_END,
                    text="🏁 战斗结束！" if state.winner == "player" else "🏁 战斗结束……",
                    hp_player=state.player_hp,
                    hp_opponent=state.opponent_hp,
                )
        events = stop_recording()

    st.session_state.battle_interaction_mode = "main"
    if recording:
        start_presentation(events, state.turn_count)
    elif state.winner is not None:
        st.session_state.screen = "result"
    else:
        state.turn_count += 1
        st.session_state.battle_state = state
    st.rerun()


def _resolve_player_turn(state: BattleState, selected_move: Move) -> None:
    """Execute the player's chosen move and update all battle state."""
    player_team = st.session_state.player_team
    opponent_team = st.session_state.opponent_team
    player_hps = st.session_state.player_team_hps
    opponent_hps = st.session_state.opponent_team_hps
    pi = state.player_idx
    oi = state.opponent_idx
    player = player_team[pi]["pokemon"]
    opponent = opponent_team[oi]["pokemon"]

    recording = st.session_state.get("battle_mode") == "normal"
    if recording:
        begin_recording(player, opponent, state.player_hp, state.opponent_hp)

    try:
        opponent_move = _choose_opponent_move(opponent)
    except ValueError as exc:
        if recording:
            stop_recording()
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

    player_hps[pi] = state.player_hp
    opponent_hps[oi] = state.opponent_hp

    knockout_logs, needs_player_switch = _handle_knockouts(
        state, player_team, opponent_team, player_hps, opponent_hps,
        player_choice=recording,
    )
    summary_lines += knockout_logs

    # Reset the move selection to the active Pokémon's first move.
    active = player_team[state.player_idx]["pokemon"]
    st.session_state["battle_selected_move"] = active.moves[0].name

    _finalize_resolved_turn(state, summary_lines, recording, needs_player_switch)


def _perform_manual_switch(state: BattleState, new_idx: int) -> None:
    """Switch the active player Pokémon to a healthy benched teammate.

    A manual switch costs the player's action for the turn: the outgoing Pokémon
    is benched (its transient state is cleared), the replacement enters and
    triggers entry hazards and entry abilities, and the opponent then attacks
    the replacement. The replacement does not attack this turn.
    """
    player_team = st.session_state.player_team
    opponent_team = st.session_state.opponent_team
    player_hps = st.session_state.player_team_hps
    opponent_hps = st.session_state.opponent_team_hps
    old_idx = state.player_idx
    oi = state.opponent_idx
    if new_idx == old_idx or player_hps[new_idx] <= 0:
        return

    old_pokemon = player_team[old_idx]["pokemon"]
    new_pokemon = player_team[new_idx]["pokemon"]
    opponent = opponent_team[oi]["pokemon"]

    recording = st.session_state.get("battle_mode") == "normal"
    if recording:
        begin_recording(old_pokemon, opponent, state.player_hp, state.opponent_hp)

    # The replacement inherits the side's entry hazards and shared field effects
    # (weather/terrain/screens), exactly like the engine's switch path.
    new_pokemon.side_conditions = old_pokemon.side_conditions
    new_pokemon.battle_effects = old_pokemon.battle_effects
    _record(SWITCH_OUT, actor="player", text=f"Come back, {title_name(old_pokemon)}!")
    _reset_on_switch_out(old_pokemon)

    state.player_idx = new_idx
    state.player_hp = int(player_hps[new_idx])
    recorder = active_recorder()
    if recorder is not None:
        recorder.remap(player=new_pokemon)
    _record(SWITCH_IN, actor="player", text=f"Go! {title_name(new_pokemon)}!",
            hp_updates={"player": state.player_hp})

    logs = [
        f"Come back, {title_name(old_pokemon)}!",
        f"Go! {title_name(new_pokemon)}!",
    ]

    # Entry hazards and entry abilities fire on the incoming Pokémon.
    state.player_hp, hazard_logs = _apply_entry_hazards(new_pokemon, state.player_hp)
    logs.extend(hazard_logs)
    logs.extend(_apply_entry_abilities(new_pokemon, opponent))

    try:
        opponent_move = _choose_opponent_move(opponent)
    except ValueError as exc:
        if recording:
            stop_recording()
        st.error(str(exc))
        return

    # The opponent acts this turn and its move targets the newly switched-in
    # Pokémon (the replacement itself does not attack).
    if state.opponent_hp > 0 and state.player_hp > 0:
        state.opponent_hp, state.player_hp, attack_logs = _perform_attack(
            opponent, new_pokemon, opponent_move, state.opponent_hp, state.player_hp
        )
        logs.extend(attack_logs)

    logs += apply_end_of_turn_effects(state=state, player=new_pokemon, opponent=opponent)

    player_hps[new_idx] = state.player_hp
    opponent_hps[oi] = state.opponent_hp

    knockout_logs, needs_player_switch = _handle_knockouts(
        state, player_team, opponent_team, player_hps, opponent_hps,
        player_choice=recording,
    )
    logs += knockout_logs

    _finalize_resolved_turn(state, logs, recording, needs_player_switch)


def _perform_forced_switch(state: BattleState, new_idx: int) -> None:
    """Switch in the player-chosen substitute after their active fainted.

    The turn has already been resolved (the engine ran and the knockout was
    detected); this only appends the switch-in event, re-points the active
    Pokémon, and finalizes the turn end (and battle end if the winner is now
    known) before starting presentation.
    """
    player_team = st.session_state.player_team
    opponent_team = st.session_state.opponent_team
    player_hps = st.session_state.player_team_hps
    opponent_hps = st.session_state.opponent_team_hps
    if new_idx == state.player_idx or player_hps[new_idx] <= 0:
        return

    new_pokemon = player_team[new_idx]["pokemon"]
    state.player_idx = new_idx
    state.player_hp = int(player_hps[new_idx])

    recorder = active_recorder()
    if recorder is not None:
        recorder.remap(player=new_pokemon)
    _record(SWITCH_IN, actor="player",
            text=f"Go! {title_name(new_pokemon)}!",
            hp_updates={"player": state.player_hp})

    # Finalize the turn now that the replacement is known.
    if recorder is not None:
        recorder.finalize(
            TURN_END,
            text=f"第 {state.turn_count} 回合结束",
            hp_player=state.player_hp,
            hp_opponent=state.opponent_hp,
        )
        if state.winner is not None:
            recorder.finalize(
                BATTLE_END,
                text="🏁 战斗结束！" if state.winner == "player" else "🏁 战斗结束……",
                hp_player=state.player_hp,
                hp_opponent=state.opponent_hp,
            )
    events = stop_recording()

    switch_log = f"Go! {title_name(new_pokemon)}!"
    st.session_state.battle_log.append(switch_log)
    st.session_state.battle_log_turns.append(state.turn_count)
    st.session_state.last_turn_summary.append(switch_log)

    st.session_state.player = new_pokemon
    st.session_state.opponent = opponent_team[state.opponent_idx]["pokemon"]
    st.session_state["battle_selected_move"] = new_pokemon.moves[0].name
    st.session_state.pending_player_switch = False
    st.session_state.battle_interaction_mode = "main"
    st.session_state.battle_state = state
    st.session_state.player_team_hps = player_hps
    st.session_state.opponent_team_hps = opponent_hps

    start_presentation(events, state.turn_count)
    st.rerun()


# ---------------------------------------------------------------------------
# Normal-speed presentation
# ---------------------------------------------------------------------------

def _render_battle_mode_selector() -> None:
    """Render the fast / normal battle mode switch in the header area."""
    st.radio(
        "对战模式",
        options=["fast", "normal"],
        index=1,
        format_func=lambda v: "⚡ 快速" if v == "fast" else "🎬 正常速度",
        horizontal=True,
        label_visibility="collapsed",
        key="battle_mode",
    )


def _event_text(event) -> str:
    """Return a short display line for one battle event."""
    if event.text:
        return event.text
    move = (event.move or "").replace("-", " ").title()
    label = _EVENT_LABELS.get(event.type, event.type.replace("_", " ").title())
    if event.type == DAMAGE:
        return f"{label}：{event.amount} 点伤害" + (f"（{move}）" if move else "")
    if event.type == HEAL:
        return f"{label}：{event.amount} 点"
    if event.type == STAT_CHANGE:
        stat = (event.stat or "").replace("_", " ")
        return f"{label}：{stat} {'+' if (event.delta or 0) > 0 else ''}{event.delta}"
    if event.type == STATUS_APPLY:
        return f"{label}：{event.status}"
    return label + (f"（{move}）" if move else "")


def _render_snapshot_panel(side: str, event, role_label: str) -> None:
    """Render one Pokémon panel from an event's snapshot (no live object access)."""
    hp_val = event.hp_player if side == "player" else event.hp_opponent
    max_hp = event.max_hp_player if side == "player" else event.max_hp_opponent
    name = event.name_player if side == "player" else event.name_opponent
    species = event.species_player if side == "player" else event.species_opponent
    stages = event.stat_player if side == "player" else event.stat_opponent
    status = event.status_player if side == "player" else event.status_opponent

    with st.container(border=True):
        st.caption(role_label)
        sprite_col, info_col = st.columns([1, 2.1])
        with sprite_col:
            image_bytes = get_sprite_bytes(species) if species else None
            if image_bytes:
                st.image(image_bytes, width=120)
            else:
                st.caption("暂无图片")
        with info_col:
            st.markdown(f"**{(name or '?').replace('-', ' ').title()}**")
            hp_bar(hp_val or 0, max_hp or 1)
            badge = status_badge(status)
            if badge:
                st.markdown(badge, unsafe_allow_html=True)
        st.markdown("**能力等级变化**")
        st.markdown(stat_stages_html(stages), unsafe_allow_html=True)


def _render_arena_from_event(event) -> None:
    """Render the opponent and player panels plus the current action banner."""
    st.markdown(
        f"<div style='margin:.2rem 0 .5rem;padding:.45rem .7rem;border-radius:10px;"
        f"background:rgba(120,150,190,.12);border:1px solid rgba(120,150,190,.3);"
        f"color:#e7edf6;font-size:.9rem;font-weight:600;'>"
        f"{_event_text(event)}</div>",
        unsafe_allow_html=True,
    )
    _render_snapshot_panel("opponent", event, "👾 对手宝可梦")
    _render_snapshot_panel("player", event, "🧑 我方宝可梦")


def _render_event_timeline(pres) -> None:
    """Render the Recent Battle event list with played / current / pending states."""
    events = pres["events"]
    current = pres["index"]
    st.markdown(f"#### 📋 最近战况 · 第 {pres['turn']} 回合")
    for idx, event in enumerate(events):
        if idx < current:
            style = "color:#64748b;"
            prefix = "✔ "
        elif idx == current:
            style = "color:#e7edf6;font-weight:700;background:rgba(120,150,190,.14);border-radius:6px;"
            prefix = "▶ "
        else:
            style = "color:#3b4657;"
            prefix = "· "
        st.markdown(
            f"<div style='padding:2px 6px;{style}font-size:.82rem;'>{prefix}"
            f"{_event_text(event)}</div>",
            unsafe_allow_html=True,
        )


@st.fragment(run_every=0.12)
def _playback_fragment(state: BattleState) -> None:
    """Auto-advance playback and render the arena, timeline and controls.

    The controls are rendered *inside* this auto-refreshing fragment so that the
    "下一回合 / 查看结果" continue button appears as soon as ``sync_playback``
    flips the presentation to ``finished``. If they were rendered outside the
    fragment (in the main script run), they would be stale and the battle would
    appear stuck at the end of every turn.
    """
    pres = st.session_state.get("presentation")
    if not pres:
        return
    sync_playback(pres)
    _render_arena_from_event(pres["events"][pres["index"]])
    _render_event_timeline(pres)
    st.divider()
    _render_playback_controls(state)


def _render_playback_controls(state: BattleState) -> None:
    """Render the pause / speed / step / skip controls and the continue action."""
    pres = st.session_state.presentation
    playing = pres["status"] == "playing"

    ctrl_cols = st.columns([1, 1, 1, 1, 1])
    with ctrl_cols[0]:
        if playing:
            if st.button("⏸️ 暂停", key="pres_pause", use_container_width=True):
                pause_playback()
                st.rerun()
        else:
            if st.button("▶️ 继续", key="pres_resume", use_container_width=True, disabled=pres["status"] == "finished"):
                resume_playback()
                st.rerun()
    with ctrl_cols[1]:
        speed = pres["speed"]
        if st.button(f"⏩ {speed:.0f}×", key="pres_speed", use_container_width=True):
            set_speed(2.0 if speed == 1.0 else 1.0)
            st.rerun()
    with ctrl_cols[2]:
        if st.button("⏭️ 下一事件", key="pres_next", use_container_width=True, disabled=pres["status"] == "finished"):
            next_event()
            st.rerun()
    with ctrl_cols[3]:
        if st.button("⏩ 跳过本回合", key="pres_skip", use_container_width=True):
            skip_turn()
            st.rerun()

    if pres["status"] == "finished":
        with ctrl_cols[4]:
            next_label = "查看结果 →" if state.winner is not None else "下一回合 →"
            if st.button(next_label, key="pres_continue", type="primary", use_container_width=True):
                finish_presentation()
                st.rerun()


def _render_presentation_screen(state: BattleState, player, opponent) -> None:
    """Render the normal-speed playback view while a turn's events are playing."""
    _render_battle_header(state)
    _render_field_environment(player)
    _playback_fragment(state)


# ---------------------------------------------------------------------------
# Screen entry point
# ---------------------------------------------------------------------------


def render_battle_screen() -> None:
    """Render the battle arena and handle the player's chosen action."""
    state: BattleState = st.session_state.battle_state

    # In normal-speed mode the winner may already be known while the turn's
    # events are still playing; defer the result screen until playback ends.
    if state.winner is not None and st.session_state.get("presentation") is None:
        st.session_state.screen = "result"
        st.rerun()

    player_team = st.session_state.player_team
    opponent_team = st.session_state.opponent_team
    player_hps = st.session_state.player_team_hps
    opponent_hps = st.session_state.opponent_team_hps

    pi = state.player_idx
    oi = state.opponent_idx
    player: PokemonBattleData = player_team[pi]["pokemon"]
    opponent: PokemonBattleData = opponent_team[oi]["pokemon"]

    state.player_hp = int(player_hps[pi])
    state.opponent_hp = int(opponent_hps[oi])

    # Normal-speed playback view replaces the interaction panel while active.
    if st.session_state.get("presentation") is not None:
        _render_presentation_screen(state, player, opponent)
        return

    forced_move = _forced_move_of(player)

    # 1. Header
    _render_battle_header(state)

    # 2. Field environment (weather / terrain / trick room), below the header.
    _render_field_environment(player)

    # 3. Arena: opponent on top, player on the bottom.
    _render_pokemon_panel(opponent, state.opponent_hp, "👾 对手宝可梦")
    _render_pokemon_panel(player, state.player_hp, "🧑 我方宝可梦")

    # 4. Battle status / current-turn banner (below the arena, above the log).
    mode = st.session_state.get("battle_interaction_mode", "main")
    _render_battle_status(state, mode)

    # 5. Interaction panel (state-driven; only this region changes).
    if mode == "forced_switch":
        _render_forced_switch_selection(player_team, player_hps, state)
    elif mode == "move":
        _render_move_selection(player, forced_move, state)
    elif mode == "bag":
        _render_bag_selection()
    elif mode == "pokemon":
        _render_pokemon_switch_selection(player_team, player_hps, pi, state)
    else:
        _render_main_menu()

    # 6. Recent Battle + Full Battle Log.
    _render_battle_log()
