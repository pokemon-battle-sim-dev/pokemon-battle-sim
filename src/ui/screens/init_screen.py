"""Pokémon selection, local Pokédex, and battle initialization screen."""

import random
from typing import Dict, List

import streamlit as st

from src.api import POKEAPI_BASE_URL, get_pokemon_details
from src.damage import TYPE_CHART
from src.models import BattleState, Move
from src.ui.cache import cached_pokedex_catalog, get_pokedex_catalog
from src.ui.sprites import get_local_sprite_bytes, render_sprite_gallery


def _choose_random_opponent(exclude_name: str, all_choices: List[str]) -> str:
    """Choose a random opponent different from the player's Pokémon."""
    candidates = [name for name in all_choices if name != exclude_name]
    if not candidates:
        raise ValueError("At least two Pokémon are required to start a battle.")
    return random.choice(candidates)


def _display_name(name: str) -> str:
    return name.replace("-", " ").title()


def _ability_labels(profile: Dict) -> List[str]:
    hidden = set(profile.get("hidden_abilities", []))
    return [
        f"{_display_name(ability)}（隐藏特性）" if ability in hidden else _display_name(ability)
        for ability in profile["abilities"]
    ]


def _render_stat_summary(stats: Dict[str, int]) -> None:
    stat_labels = [
        ("hp", "HP"),
        ("attack", "攻击"),
        ("defense", "防御"),
        ("special-attack", "特攻"),
        ("special-defense", "特防"),
        ("speed", "速度"),
    ]
    columns = st.columns(3)
    for index, (key, label) in enumerate(stat_labels):
        with columns[index % 3]:
            st.metric(label, stats.get(key, 0))
    st.caption(f"基础能力值总和：{sum(stats.values())}")


def _type_matchups(types: List[str]) -> Dict[str, List[str]]:
    """Summarize attacking types that are strong, resisted, or ineffective."""
    matchups = {"weak": [], "resist": [], "immune": []}
    for attack_type in TYPE_CHART:
        multiplier = 1.0
        for defender_type in types:
            multiplier *= TYPE_CHART.get(attack_type, {}).get(defender_type, 1.0)
        label = attack_type.title()
        if multiplier == 0:
            matchups["immune"].append(label)
        elif multiplier > 1:
            matchups["weak"].append(f"{label} ×{multiplier:g}")
        elif multiplier < 1:
            matchups["resist"].append(f"{label} ×{multiplier:g}")
    return matchups


def _move_row(move: Move) -> Dict[str, str]:
    effect = move.effect_entries[0] if move.effect_entries else "暂无效果说明"
    extra = []
    if move.effect_chance is not None:
        extra.append(f"效果触发率 {move.effect_chance}%")
    if move.ailment and move.ailment not in {"none", "unknown"}:
        extra.append(f"异常：{move.ailment}（{move.ailment_chance or 0}%）")
    if move.stat_changes:
        changes = ", ".join(
            f"{key.replace('_', ' ')} {value:+d}"
            for key, value in move.stat_changes.items()
        )
        extra.append(f"能力变化：{changes}")
    if extra:
        effect = f"{effect}；{'；'.join(extra)}"

    return {
        "招式": _display_name(move.name),
        "属性": move.move_type.title(),
        "类别": {"physical": "物理", "special": "特殊", "status": "变化"}.get(
            move.damage_class, move.damage_class.title()
        ),
        "威力": str(move.power) if move.power else "—",
        "命中率": f"{move.accuracy}%" if move.accuracy else "—",
        "PP": str(move.pp),
        "效果": effect,
    }


def _render_pokemon_details(name: str, catalog: Dict) -> None:
    profile = catalog["pokemon"].get(name)
    if not profile:
        st.warning("当前没有这只宝可梦的缓存资料。")
        return

    st.divider()
    national_number = profile.get("id")
    number_label = f"{national_number:03}" if national_number else "—"
    st.subheader(f"#{number_label} · {_display_name(name)}")

    image_col, data_col = st.columns([1, 2])
    with image_col:
        image_bytes = get_local_sprite_bytes(name)
        if image_bytes:
            st.image(image_bytes, width=230, caption=_display_name(name))
        else:
            # Respect the existing image-source switch if a local asset is absent.
            st.session_state["_sprite_gallery_names"] = (name,)
            render_sprite_gallery()

    with data_col:
        types = profile["types"]
        st.markdown(f"**属性：** {' · '.join(t.title() for t in types)}")
        st.markdown(
            "**特性：** "
            + " · ".join(_ability_labels(profile))
        )
        if st.button("选为出战宝可梦", key=f"pokedex_choose_{name}"):
            st.session_state["player_species"] = name
            st.success(f"已选择 {_display_name(name)}，可切换到“开始对战”设置战斗。")
        matchups = _type_matchups(types)
        matchup_columns = st.columns(3)
        for column, label, key in zip(
            matchup_columns,
            ("弱点", "抵抗", "免疫"),
            ("weak", "resist", "immune"),
        ):
            with column:
                values = matchups[key]
                st.caption(f"{label}：{'、'.join(values) if values else '无'}")

    st.markdown("#### 基础能力值")
    _render_stat_summary(profile["stats"])

    available_moves = [
        catalog["moves"][move_name]
        for move_name in profile["move_names"]
        if move_name in catalog["moves"]
    ]
    st.markdown(f"#### 可学招式 · {len(profile['move_names'])} 个")
    query = st.text_input(
        "搜索招式名称、属性或效果",
        key=f"pokedex_move_search_{name}",
        placeholder="例如：火、烧伤、tackle",
    ).strip().lower()

    rows = [_move_row(move) for move in available_moves]
    if query:
        rows = [
            row
            for row in rows
            if query in " ".join(str(value) for value in row.values()).lower()
        ]
    if rows:
        st.dataframe(rows, use_container_width=True, hide_index=True, height=420)
    else:
        st.info("没有符合搜索条件的招式。")


def _render_pokedex(catalog: Dict) -> None:
    names = catalog["names"]
    st.header("宝可梦图鉴")
    st.caption(
        f"已缓存 {len(names)} 只宝可梦、{len(catalog['moves'])} 种招式的资料。"
        "图片使用项目内的本地资源。"
    )

    type_options = sorted(TYPE_CHART)
    filters = st.columns([2, 1])
    with filters[0]:
        query = st.text_input(
            "搜索宝可梦",
            key="pokedex_search",
            placeholder="输入名称，例如 pikachu",
        ).strip().lower()
    with filters[1]:
        selected_type = st.selectbox(
            "按属性筛选",
            ["全部属性"] + [type_name.title() for type_name in type_options],
            key="pokedex_type_filter",
        )

    filtered_names = []
    for name in names:
        profile = catalog["pokemon"][name]
        if query and query not in name.lower():
            continue
        if selected_type != "全部属性" and selected_type.lower() not in profile["types"]:
            continue
        filtered_names.append(name)

    page_size = 24
    page_count = max(1, (len(filtered_names) + page_size - 1) // page_size)
    page = min(max(1, st.session_state.get("_pokedex_page", 1)), page_count)
    st.session_state["_pokedex_page"] = page

    previous, page_label, next_page = st.columns([1, 2, 1])
    with previous:
        if st.button("上一页", disabled=page <= 1, key="pokedex_previous"):
            st.session_state["_pokedex_page"] = page - 1
            st.rerun()
    with page_label:
        st.caption(f"第 {page} / {page_count} 页 · 共 {len(filtered_names)} 只")
    with next_page:
        if st.button("下一页", disabled=page >= page_count, key="pokedex_next"):
            st.session_state["_pokedex_page"] = page + 1
            st.rerun()

    start = (page - 1) * page_size
    page_names = filtered_names[start:start + page_size]
    grid = st.columns(4)
    for index, name in enumerate(page_names):
        profile = catalog["pokemon"][name]
        with grid[index % 4]:
            image_bytes = get_local_sprite_bytes(name)
            if image_bytes:
                st.image(image_bytes, width=125)
            else:
                st.caption("暂无本地图片")
            national_number = profile.get("id")
            number_label = f"{national_number:03}" if national_number else "—"
            st.caption(f"#{number_label} · {' / '.join(t.title() for t in profile['types'])}")
            if st.button(
                _display_name(name),
                key=f"pokedex_select_{name}",
                use_container_width=True,
            ):
                st.session_state["_pokedex_selected_name"] = name

    selected_name = st.session_state.get("_pokedex_selected_name")
    if selected_name not in catalog["pokemon"]:
        selected_name = st.session_state.get("player_species")
    if selected_name in catalog["pokemon"]:
        _render_pokemon_details(selected_name, catalog)

def _render_battle_setup(catalog: Dict) -> None:
    choices = catalog["names"]
    if len(choices) < 2:
        st.error("没有读取到足够的宝可梦资料，请确认本地 PokéAPI 可访问后重试。")
        return

    col1, col2 = st.columns([1, 1])
    with col1:
        default_index = min(24, len(choices) - 1)
        player_species = st.selectbox(
            "选择出战宝可梦",
            choices,
            index=default_index,
            format_func=_display_name,
            key="player_species",
        )
        randomize_ivs = st.checkbox(
            "随机浮动基础能力值（±10%）",
            value=True,
            key="randomize_ivs",
        )
        nature_style = st.selectbox(
            "性格倾向",
            options=[
                "neutral",
                "offense (+Atk, -Def)",
                "defense (+Def, -SpA)",
                "speed (+Spe, -SpD)",
                "special (+SpA, -Atk)",
            ],
            format_func=lambda value: {
                "neutral": "均衡",
                "offense (+Atk, -Def)": "进攻（攻击↑ 防御↓）",
                "defense (+Def, -SpA)": "防御（防御↑ 特攻↓）",
                "speed (+Spe, -SpD)": "速度（速度↑ 特防↓）",
                "special (+SpA, -Atk)": "特攻（特攻↑ 攻击↓）",
            }[value],
            key="nature_style",
        )

    profile = catalog["pokemon"][player_species]
    with col2:
        st.subheader("出战预览")
        image_bytes = get_local_sprite_bytes(player_species)
        if image_bytes:
            st.image(image_bytes, width=190, caption=_display_name(player_species))
        st.write(
            f"**属性：** {' · '.join(t.title() for t in profile['types'])}  \n"
            f"**特性：** {' · '.join(_ability_labels(profile))}"
        )
        _render_stat_summary(profile["stats"])
        st.caption(
            f"可学 {len(profile['move_names'])} 个招式；开战时会从缓存中选出 4 个。"
        )

    if st.button("开始对战", type="primary", key="start_battle"):
        opponent_species = _choose_random_opponent(player_species, choices)
        player = get_pokemon_details(
            player_species,
            randomize_ivs=randomize_ivs,
            nature_style=nature_style,
            pokemon_profile=catalog["pokemon"][player_species],
            move_catalog=catalog["moves"],
        )
        opponent = get_pokemon_details(
            opponent_species,
            randomize_ivs=True,
            nature_style="neutral",
            pokemon_profile=catalog["pokemon"][opponent_species],
            move_catalog=catalog["moves"],
        )

        if player is None or opponent is None:
            st.error("无法从缓存建立战斗资料，请重新加载图鉴缓存后再试。")
            return

        st.session_state.player = player
        st.session_state.opponent = opponent
        st.session_state.battle_state = BattleState(
            player_hp=player.max_hp,
            opponent_hp=opponent.max_hp,
            turn_count=1,
            winner=None,
        )
        st.session_state.battle_log = [
            f"A wild {opponent.name.title()} appeared!"
        ]
        st.session_state.last_turn_summary = []
        st.session_state.screen = "battle"
        st.session_state["_sprite_gallery_names"] = (
            player.name.lower(),
            opponent.name.lower(),
        )
        st.rerun()


def render_init_screen() -> None:
    """Show the battle setup and Pokédex backed by one persistent data cache."""
    st.title("🎮 Pokémon Battle Simulator")
    st.write("从缓存图鉴查看宝可梦资料，选择出战队伍并开始对战。")

    try:
        with st.spinner("首次建立图鉴缓存（宝可梦资料与可学招式）…"):
            catalog = get_pokedex_catalog(limit=151, base_url=POKEAPI_BASE_URL)
    except Exception as exc:
        st.error("连接本地 PokéAPI 失败，图鉴资料没有写入缓存。")
        st.caption(f"当前 API 地址：{POKEAPI_BASE_URL} · {exc}")
        if st.button("清除图鉴缓存并重试", type="primary"):
            get_pokedex_catalog.clear()
            cached_pokedex_catalog.clear()
            st.rerun()
        return

    if not catalog["names"]:
        st.error("无法连接本地 PokéAPI，暂时无法加载图鉴。请确认 API 服务已启动。")
        return

    if catalog["missing_pokemon"] or catalog["missing_moves"]:
        st.warning(
            "图鉴缓存有部分未获取到的数据："
            f"宝可梦 {len(catalog['missing_pokemon'])} 条，"
            f"招式 {len(catalog['missing_moves'])} 条。"
        )

    view = st.radio(
        "页面",
        ["开始对战", "宝可梦图鉴"],
        horizontal=True,
        key="init_view",
        label_visibility="collapsed",
    )
    if view == "宝可梦图鉴":
        _render_pokedex(catalog)
    else:
        _render_battle_setup(catalog)
