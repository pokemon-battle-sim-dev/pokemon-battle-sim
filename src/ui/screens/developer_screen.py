"""Developer move-and-status sandbox backed by the cached move catalog.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from copy import deepcopy
from typing import Dict, List

import streamlit as st

from src.api import POKEAPI_BASE_URL, calculate_battle_stats
from src.battle import _perform_attack, apply_end_of_turn_effects
from src.models import BattleState, Move, PokemonBattleData
from src.ui.cache import get_pokedex_catalog
from src.ui.layout import render_layout_selector


STATUS_OPTIONS = {
    "健康": None,
    "灼伤": "burn",
    "中毒": "poison",
    "麻痹": "paralysis",
    "睡眠": "sleep",
    "冰冻": "freeze",
}

# Non-real "test dummy" species injected into the species selector so that a
# developer can exercise moves against an arbitrary, neutral target instead of
# a real Pokédex entry. Each entry defines a label and a factory profile whose
# stats/typing can be tuned on the fly without touching the live catalog.
TEST_DUMMY_LABEL = "🧪 测试木桩 (Test Dummy)"
TEST_DUMMY_PROFILE = {
    "name": "test-dummy",
    "weight": 0,
    "stats": {
        "hp": 100,
        "attack": 100,
        "defense": 100,
        "special-attack": 100,
        "special-defense": 100,
        "speed": 100,
    },
    "types": ["normal"],
    "abilities": ["none"],
    "hidden_abilities": [],
    "move_names": [],
    "level_up_moves": [],
}

# All type names the engine understands, for the dummy's type selector.
DUMMY_TYPE_CHOICES = [
    "normal", "fire", "water", "electric", "grass", "ice",
    "fighting", "poison", "ground", "flying", "psychic", "bug",
    "rock", "ghost", "dragon", "dark", "steel", "fairy",
]
STAGE_FIELDS = [
    ("attack", "攻击"),
    ("defense", "防御"),
    ("sp_attack", "特攻"),
    ("sp_defense", "特防"),
    ("speed", "速度"),
    ("accuracy", "命中"),
    ("evasion", "闪避"),
]


def _build_sandbox_pokemon(
    species: str,
    profile: Dict,
    ability: str,
    status: str | None,
    hp: int,
    stages: Dict[str, int],
) -> PokemonBattleData:
    """Build a battle-ready Pokémon from the sandbox inputs."""
    stats = calculate_battle_stats(
        profile.get("stats", {}),
        randomize_ivs=False,
        nature_style="neutral",
    )
    max_hp = max(10, int((2 * stats.hp * 50) / 100) + 50 + 10)
    # Prefer the profile's normalized name so the test dummy renders as
    # "test-dummy" instead of the selector label that carries emoji text.
    display_name = profile.get("name") or species
    return PokemonBattleData(
        name=display_name,
        level=50,
        types=list(profile.get("types", ["normal"])),
        ability=ability,
        stats=stats,
        max_hp=max_hp,
        moves=[],
        weight=int(profile.get("weight", 0) or 0),
        status=status,
        stat_stages=dict(stages),
    )


def _stage_configuration(side: str) -> Dict[str, int]:
    """Render the ±6 stat-stage sliders for one side."""
    values: Dict[str, int] = {}
    st.markdown("**能力阶级（-6 到 +6）**")
    columns = st.columns(2)
    for index, (key, label) in enumerate(STAGE_FIELDS):
        with columns[index % 2]:
            values[key] = st.slider(
                f"{label}阶段",
                min_value=-6,
                max_value=6,
                value=0,
                key=f"developer_{side}_stage_{key}",
            )
    return values


def _side_configuration(side: str, title: str, species_names: List[str], catalog: Dict):
    """Render one side's species/ability/status/HP configuration."""
    st.markdown(f"#### {title}")
    # Species choices: real Pokédex entries plus the non-real test dummy.
    choices = [TEST_DUMMY_LABEL, *species_names]
    species = st.selectbox(
        "物种",
        choices,
        key=f"developer_{side}_species",
        format_func=lambda name: name if name == TEST_DUMMY_LABEL else name.replace("-", " ").title(),
    )

    is_dummy = species == TEST_DUMMY_LABEL
    if is_dummy:
        # The dummy lets a developer pick its typing and base stats freely so
        # moves can be tested against a controlled, neutral target.
        profile = dict(TEST_DUMMY_PROFILE)
        dummy_types = st.multiselect(
            "属性（1 或 2 种）",
            DUMMY_TYPE_CHOICES,
            default=["normal"],
            key=f"developer_{side}_dummy_types",
            max_selections=2,
        )
        profile["types"] = dummy_types or ["normal"]
        ability = "none"
    else:
        profile = catalog["pokemon"][species]
        abilities = profile.get("abilities") or ["unknown"]
        ability = st.selectbox(
            "特性",
            abilities,
            key=f"developer_{side}_ability_{species}",
            format_func=lambda name: name.replace("-", " ").title(),
        )

    status_label = st.selectbox(
        "异常状态",
        list(STATUS_OPTIONS),
        key=f"developer_{side}_status",
    )
    base_hp = int(profile.get("stats", {}).get("hp", 50))
    max_hp = max(10, int((2 * base_hp * 50) / 100) + 60)
    hp = st.slider(
        "初始 HP",
        min_value=1,
        max_value=max_hp,
        value=max_hp,
        key=f"developer_{side}_hp_{species}",
    )
    stages = _stage_configuration(side)
    return species, profile, ability, STATUS_OPTIONS[status_label], hp, stages


def _scenario_pokemon(side: str) -> PokemonBattleData | None:
    """Return the built Pokémon for a side from session state."""
    return st.session_state.get(f"developer_{side}_pokemon")


def _ensure_move(actor: PokemonBattleData, catalog: Dict, move_name: str) -> Move:
    """Return the named move from the actor, adding it if absent."""
    move = next((item for item in actor.moves if item.name == move_name), None)
    if move is not None:
        return move
    move = deepcopy(catalog["moves"][move_name])
    move.current_pp = move.pp
    actor.moves.append(move)
    return move


def _status_label(pokemon: PokemonBattleData) -> str:
    """Return the UI label for a Pokémon's status."""
    return next(
        (label for label, value in STATUS_OPTIONS.items() if value == pokemon.status),
        str(pokemon.status),
    )


def _effect_summary(effects: Dict) -> str:
    """Return a human-readable summary of battle effects."""
    parts = []
    for name, value in effects.items():
        label = name.replace("-", " ").title()
        if isinstance(value, dict):
            value_name = value.get("name", "active")
            turns = value.get("turns")
            parts.append(f"{label}: {str(value_name).title()}" + (f" ({turns} 回合)" if turns else ""))
        elif name == "critical-stage":
            parts.append(f"会心阶段 +{value}")
        else:
            parts.append(f"{label} ({value})" if value != 1 else label)
    return " · ".join(parts)


def render_developer_screen() -> None:
    """Configure a battle sandbox and execute cached moves one action at a time."""
    if not st.session_state.get("_catalog_ready"):
        st.session_state.screen = "landing"
        st.rerun()
        return
    st.session_state.screen = "developer"
    try:
        catalog = get_pokedex_catalog(limit=151, base_url=POKEAPI_BASE_URL)
    except Exception as exc:
        st.error("开始界面的本地图鉴缓存不可用，请返回开始界面重新加载。")
        st.caption(str(exc))
        if st.button("返回开始界面", type="primary"):
            st.session_state.screen = "landing"
            st.rerun()
        return

    title_col, layout_col, back_col = st.columns([2.8, 1.3, 1.3])
    with title_col:
        st.title("🧪 开发者模式 · 招式实验室")
    with layout_col:
        render_layout_selector(compact=True)
    with back_col:
        if st.button("← 开始界面", use_container_width=True):
            st.session_state.screen = "landing"
            st.rerun()

    move_names = sorted(catalog["moves"], key=lambda name: name.replace("-", " "))
    if catalog.get("move_index_complete"):
        st.caption(
            f"从开始界面建立的完整招式缓存中测试 {len(move_names)} 种招式。"
            "每次只执行一个动作，可分别检查命中、伤害、PP、异常、能力阶级和蓄力状态。"
        )
    else:
        st.caption(
            f"本地 PokéAPI 未提供招式索引，当前可测试图鉴学习招式的缓存并集（{len(move_names)} 种）。"
        )
    if not move_names:
        st.error("缓存中没有招式资料，请返回开始界面重新加载本地图鉴。")
        return
    st.caption("招式按当前战斗引擎结算；尚未实现的独立机制会在日志中明确标出。")

    with st.expander("配置测试双方", expanded=_scenario_pokemon("a") is None):
        left, right = st.columns(2)
        with left:
            a_config = _side_configuration("a", "A 方 / 攻击测试方", catalog["names"], catalog)
        with right:
            b_config = _side_configuration("b", "B 方 / 目标", catalog["names"], catalog)

        if st.button("应用配置并重置测试", type="primary", use_container_width=True):
            a_species, a_profile, a_ability, a_status, a_hp, a_stages = a_config
            b_species, b_profile, b_ability, b_status, b_hp, b_stages = b_config
            st.session_state.developer_a_pokemon = _build_sandbox_pokemon(
                a_species, a_profile, a_ability, a_status, a_hp, a_stages
            )
            st.session_state.developer_b_pokemon = _build_sandbox_pokemon(
                b_species, b_profile, b_ability, b_status, b_hp, b_stages
            )
            st.session_state.developer_a_hp = a_hp
            st.session_state.developer_b_hp = b_hp
            st.session_state.developer_turn = 1
            st.session_state.developer_logs = []
            st.rerun()

    attacker = _scenario_pokemon("a")
    defender = _scenario_pokemon("b")
    if attacker is None or defender is None:
        st.info("配置双方状态后，应用测试场景即可开始单步测试。")
        return

    state_columns = st.columns(2)
    with state_columns[0]:
        st.metric(f"A · {attacker.name.title()} HP", f"{st.session_state.developer_a_hp}/{attacker.max_hp}")
        st.caption(
            f"状态：{_status_label(attacker)} · 特性：{attacker.ability.title()} · "
            f"属性：{' / '.join(value.title() for value in attacker.types)}"
        )
        st.caption("阶级：" + " · ".join(
            f"{label} {attacker.stat_stages[key]:+d}" for key, label in STAGE_FIELDS
        ))
        if attacker.charging_move:
            st.warning(f"蓄力中：{attacker.charging_move.replace('-', ' ').title()}")
        elif attacker.consecutive_move:
            st.warning(
                f"连续使用：{attacker.consecutive_move.replace('-', ' ').title()} "
                f"({attacker.consecutive_move_count}/5)"
            )
        if attacker.charged:
            st.caption(f"Charge 蓄电剩余回合：{attacker.charged_turns}")
        if attacker.stockpile_count:
            st.caption(f"Stockpile 储能：{attacker.stockpile_count}/3")
        if attacker.volatile_statuses:
            st.caption("持续状态：" + _effect_summary(attacker.volatile_statuses))
    with state_columns[1]:
        st.metric(f"B · {defender.name.title()} HP", f"{st.session_state.developer_b_hp}/{defender.max_hp}")
        st.caption(
            f"状态：{_status_label(defender)} · 特性：{defender.ability.title()} · "
            f"属性：{' / '.join(value.title() for value in defender.types)}"
        )
        st.caption("阶级：" + " · ".join(
            f"{label} {defender.stat_stages[key]:+d}" for key, label in STAGE_FIELDS
        ))
        if defender.stockpile_count:
            st.caption(f"Stockpile 储能：{defender.stockpile_count}/3")
        if defender.volatile_statuses:
            st.caption("持续状态：" + _effect_summary(defender.volatile_statuses))

    if attacker.battle_effects:
        st.caption("场地效果：" + _effect_summary(attacker.battle_effects))

    st.divider()
    action_col, move_col = st.columns([1, 2.2])
    with action_col:
        acting_side = st.selectbox(
            "执行方",
            ["a", "b"],
            format_func=lambda value: f"{'A · ' + attacker.name.title() if value == 'a' else 'B · ' + defender.name.title()}",
            key="developer_acting_side",
        )
    with move_col:
        selected_move_name = st.selectbox(
            "测试招式（可输入名称搜索）",
            move_names,
            format_func=lambda name: name.replace("-", " ").title(),
            key="developer_selected_move",
        )

    selected_move = catalog["moves"][selected_move_name]
    effect_text = selected_move.effect_entries[0] if selected_move.effect_entries else "暂无效果说明"
    st.info(
        f"{selected_move.name.replace('-', ' ').title()} · {selected_move.move_type.title()} · "
        f"{selected_move.damage_class.title()} · 威力 {selected_move.power or '变化'} · "
        f"命中 {selected_move.accuracy if selected_move.accuracy is not None else '—'}% · "
        f"PP {selected_move.pp}\n\n{effect_text}"
    )

    options = st.columns(3)
    with options[0]:
        force_hit = st.checkbox(
            "强制命中",
            key="developer_force_hit",
            help="忽略招式命中率，方便检查命中后的结算。",
        )
    with options[1]:
        force_effect = st.checkbox(
            "保证触发附加效果",
            key="developer_force_effect",
            help="忽略异常与能力阶级变化的概率；属性免疫和已有异常仍正常生效。",
        )
    with options[2]:
        ignore_status_restrictions = st.checkbox(
            "忽略行动限制",
            key="developer_ignore_status_restrictions",
            help="允许睡眠、冰冻或麻痹的测试方执行招式，用来单独检查招式效果。",
        )

    button_col, turn_col = st.columns(2)
    with button_col:
        run_move = st.button("执行招式", type="primary", use_container_width=True)
    with turn_col:
        end_turn = st.button("结束回合 / 结算异常", use_container_width=True)

    if run_move:
        if acting_side == "a":
            actor, target = attacker, defender
            actor_hp = st.session_state.developer_a_hp
            target_hp = st.session_state.developer_b_hp
        else:
            actor, target = defender, attacker
            actor_hp = st.session_state.developer_b_hp
            target_hp = st.session_state.developer_a_hp

        action_move = _ensure_move(actor, catalog, selected_move_name)
        actor_hp, target_hp, logs = _perform_attack(
            actor,
            target,
            action_move,
            actor_hp,
            target_hp,
            force_hit=force_hit,
            force_effect=force_effect,
            ignore_status_restrictions=ignore_status_restrictions,
        )
        if acting_side == "a":
            st.session_state.developer_a_hp = actor_hp
            st.session_state.developer_b_hp = target_hp
        else:
            st.session_state.developer_b_hp = actor_hp
            st.session_state.developer_a_hp = target_hp
        st.session_state.developer_logs.extend(
            [f"动作 {st.session_state.developer_turn} · {'A' if acting_side == 'a' else 'B'} 方", *logs]
        )
        st.session_state.developer_turn += 1
        st.rerun()

    if end_turn:
        state = BattleState(
            player_hp=st.session_state.developer_a_hp,
            opponent_hp=st.session_state.developer_b_hp,
            turn_count=st.session_state.developer_turn,
            winner=None,
        )
        logs = apply_end_of_turn_effects(state, attacker, defender)
        st.session_state.developer_a_hp = state.player_hp
        st.session_state.developer_b_hp = state.opponent_hp
        st.session_state.developer_logs.extend(
            [f"回合 {st.session_state.developer_turn} 结束", *logs]
        )
        st.session_state.developer_turn += 1
        st.rerun()

    st.subheader("测试日志")
    logs = st.session_state.get("developer_logs", [])
    with st.container(height=260, border=True):
        if logs:
            st.markdown("\n".join(f"- {line}" for line in reversed(logs)))
        else:
            st.caption("选择招式并执行，结果会按时间顺序记录在这里。")
