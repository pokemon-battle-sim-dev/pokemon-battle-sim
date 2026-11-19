"""Pokémon selection, local Pokédex, and battle initialization screen."""

import random
from typing import Dict, List

import streamlit as st

from src.api import POKEAPI_BASE_URL, get_pokemon_details
from src.damage import TYPE_CHART
from src.effects import ailment_application_chance
from src.models import BattleState, Move
from src.ui.cache import cached_pokedex_catalog, get_pokedex_catalog
from src.ui.sprites import get_local_sprite_bytes, render_sprite_gallery


BUILD_STYLES = ["均衡型", "物理强攻", "特殊强攻", "高速压制", "耐久防守", "异常控制"]
BUILD_MODE_GUIDED = "引导式推荐"
BUILD_MODE_MANUAL = "高级手动"
BUILD_MODES = [BUILD_MODE_GUIDED, BUILD_MODE_MANUAL]
NATURE_LABELS = {
    "neutral": "均衡",
    "offense (+Atk, -Def)": "物理进攻（攻击↑ 防御↓）",
    "defense (+Def, -SpA)": "防守（防御↑ 特攻↓）",
    "speed (+Spe, -SpD)": "速度（速度↑ 特防↓）",
    "special (+SpA, -Atk)": "特殊进攻（特攻↑ 攻击↓）",
}
STYLE_NATURES = {
    "均衡型": "neutral",
    "物理强攻": "offense (+Atk, -Def)",
    "特殊强攻": "special (+SpA, -Atk)",
    "高速压制": "speed (+Spe, -SpD)",
    "耐久防守": "defense (+Def, -SpA)",
    "异常控制": "neutral",
}
SUPPORTED_AILMENTS = {"burn", "poison", "paralysis", "sleep", "freeze"}
ABILITY_EFFECTS = {
    "levitate": "免疫地面属性招式。",
    "blaze": "HP 低于 1/3 时，火属性攻击威力提高。",
    "torrent": "HP 低于 1/3 时，水属性攻击威力提高。",
    "overgrow": "HP 低于 1/3 时，草属性攻击威力提高。",
    "swarm": "HP 低于 1/3 时，虫属性攻击威力提高。",
}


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
        chance = ailment_application_chance(move)
        extra.append(f"异常：{move.ailment}（命中后 {chance}%）")
    if move.stat_changes:
        target = getattr(move, "stat_change_target", None)
        target_label = {"user": "自身", "target": "目标"}.get(
            target, "按变化方向推定"
        )
        changes = ", ".join(
            f"{key.replace('_', ' ')} {value:+d}"
            for key, value in move.stat_changes.items()
        )
        extra.append(f"能力变化（{target_label}）：{changes}")
    if not _move_effect_is_simulated(move):
        extra.append("当前战斗尚未实现此招式的额外效果")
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


def _move_effect_is_simulated(move: Move) -> bool:
    """Return whether the current battle engine handles the move's main effect."""
    return (
        move.name == "transform"
        or move.damage_class in {"physical", "special"}
        or bool(move.stat_changes)
        or move.ailment in SUPPORTED_AILMENTS
    )


def _cached_move_names(profile: Dict, _catalog: Dict) -> List[str]:
    # Keep learned moves selectable even if one move-detail request failed
    # during catalog preload; battle setup can recover that detail on demand.
    return list(profile.get("move_names", []))


def _recommended_moves(profile: Dict, catalog: Dict, style: str, count: int = 6) -> List[str]:
    """Rank a short list using the move effects and battle rules already supported."""
    types = set(profile.get("types", []))
    candidates = []
    all_candidates = []
    for index, name in enumerate(profile.get("move_names", [])):
        move = catalog["moves"].get(name)
        if move is None:
            continue
        all_candidates.append((index, move))
        if _move_effect_is_simulated(move):
            candidates.append((index, move))
    if len(candidates) < 4:
        candidates = all_candidates

    def score(move: Move) -> float:
        damaging = move.damage_class in {"physical", "special"}
        value = (min(move.power, 150) * 0.28 + move.accuracy * 0.08) if damaging else 0
        if move.move_type in types:
            value += 18
        if move.ailment in SUPPORTED_AILMENTS:
            value += 18
        if move.stat_changes:
            value += 14

        if style == "物理强攻":
            value += 28 if move.damage_class == "physical" else -18 if damaging else 0
        elif style == "特殊强攻":
            value += 28 if move.damage_class == "special" else -18 if damaging else 0
        elif style == "高速压制":
            value += 18 if damaging else 0
        elif style == "耐久防守":
            value += 16 if move.damage_class == "status" else 0
            value += 12 if move.ailment in SUPPORTED_AILMENTS or move.stat_changes else 0
            value += 8 if damaging else 0
        elif style == "异常控制":
            value += 24 if move.ailment in SUPPORTED_AILMENTS else 0
            value += 16 if move.stat_changes else 0
            value -= 8 if damaging else 0
        else:
            value += 8 if damaging else 0
        return value

    ranked = sorted(candidates, key=lambda item: (-score(item[1]), item[0]))
    return [move.name for _, move in ranked[:count]]


def _recommended_ability(profile: Dict, move_names: List[str], catalog: Dict, style: str) -> str:
    abilities = profile.get("abilities", [])
    if not abilities:
        return "unknown"
    move_types = [
        catalog["moves"][name].move_type
        for name in move_names
        if name in catalog["moves"]
    ]
    boost_types = {
        "blaze": "fire",
        "torrent": "water",
        "overgrow": "grass",
        "swarm": "bug",
    }

    def score(ability: str) -> int:
        value = move_types.count(boost_types.get(ability, "")) * 10
        if style in {"耐久防守", "异常控制"} and ability == "levitate":
            value += 5
        return value

    return max(abilities, key=score)


def _move_option_label(name: str, catalog: Dict) -> str:
    move = catalog["moves"].get(name)
    if move is None:
        return _display_name(name)
    power = str(move.power) if move.power else "变化"
    accuracy = f"{move.accuracy}%" if move.accuracy else "—"
    return (
        f"{_display_name(name)} · {move.move_type.title()} · "
        f"威力 {power} · 命中 {accuracy}"
    )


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
            st.session_state["selected_species"] = name
            st.session_state["_sync_species_widget"] = True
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
        selected_name = st.session_state.get("selected_species")
    if selected_name in catalog["pokemon"]:
        _render_pokemon_details(selected_name, catalog)

def _render_battle_setup(catalog: Dict) -> None:
    choices = catalog["names"]
    if len(choices) < 2:
        st.error("没有读取到足够的宝可梦资料，请确认本地 PokéAPI 可访问后重试。")
        return

    st.subheader("自定义你的宝可梦")
    if st.button("🎲 一键随机生成整套配置", key="random_build", use_container_width=True):
        random_species = random.choice(choices)
        random_profile = catalog["pokemon"][random_species]
        random_style = random.choice(BUILD_STYLES)
        suggestions = _recommended_moves(random_profile, catalog, random_style, count=6)
        if len(suggestions) < 4:
            suggestions = _cached_move_names(random_profile, catalog)[:6]
        random_moves = random.sample(suggestions, k=min(4, len(suggestions)))
        ability_pool = random_profile.get("abilities", ["unknown"])

        # This button is rendered before these widgets, so their values can be
        # set safely before Streamlit instantiates them on the next run.
        st.session_state["selected_species"] = random_species
        st.session_state["player_species_widget"] = random_species
        st.session_state.pop("_sync_species_widget", None)
        st.session_state["build_mode"] = BUILD_MODE_GUIDED
        st.session_state["build_style"] = random_style
        st.session_state["player_ability"] = random.choice(ability_pool)
        st.session_state["player_moves"] = random_moves
        st.session_state["nature_style"] = STYLE_NATURES[random_style]
        st.session_state["randomize_ivs"] = random.choice([True, False])
        st.session_state["_builder_species"] = random_species
        st.session_state["_builder_style"] = random_style
        st.session_state["_builder_mode"] = BUILD_MODE_GUIDED
        st.session_state["_random_build_notice"] = f"已随机生成 {_display_name(random_species)} 的配置，可继续调整。"
        st.rerun()

    notice = st.session_state.pop("_random_build_notice", None)
    if notice:
        st.success(notice)

    default_index = min(24, len(choices) - 1)
    if st.session_state.get("selected_species") not in choices:
        previous_species = st.session_state.get("player_species")
        st.session_state["selected_species"] = (
            previous_species if previous_species in choices else choices[default_index]
        )
    if (
        st.session_state.pop("_sync_species_widget", False)
        or st.session_state.get("player_species_widget") not in choices
    ):
        st.session_state["player_species_widget"] = st.session_state["selected_species"]

    previous_mode = st.session_state.get("_builder_mode")
    previous_style = st.session_state.get("_builder_style", BUILD_STYLES[0])
    player_species = st.selectbox(
        "选择宝可梦 species",
        choices,
        index=default_index,
        format_func=_display_name,
        key="player_species_widget",
    )
    st.session_state["selected_species"] = player_species
    build_mode = st.radio(
        "构筑方式",
        BUILD_MODES,
        horizontal=True,
        key="build_mode",
    )

    profile = catalog["pokemon"][player_species]
    style = BUILD_STYLES[0]
    if build_mode == BUILD_MODE_GUIDED:
        style = st.radio(
            "构筑方向",
            BUILD_STYLES,
            horizontal=True,
            key="build_style",
        )

    species_changed = st.session_state.get("_builder_species") != player_species
    mode_changed = previous_mode is not None and previous_mode != build_mode
    style_changed = build_mode == BUILD_MODE_GUIDED and previous_style != style
    reset_recommendations = species_changed or (
        build_mode == BUILD_MODE_GUIDED and (style_changed or mode_changed)
    )
    if reset_recommendations:
        default_moves = _recommended_moves(profile, catalog, style, count=6)
        if len(default_moves) < 4:
            default_moves = _cached_move_names(profile, catalog)[:6]
        selected_defaults = default_moves[:4]
        st.session_state["player_moves"] = selected_defaults
        if species_changed or style_changed:
            st.session_state["player_ability"] = _recommended_ability(
                profile,
                selected_defaults,
                catalog,
                style,
            )
            st.session_state["nature_style"] = STYLE_NATURES.get(style, "neutral")

    st.session_state["_builder_species"] = player_species
    st.session_state["_builder_style"] = style
    st.session_state["_builder_mode"] = build_mode

    left, right = st.columns([1.15, 1])
    with left:
        available_abilities = profile.get("abilities", ["unknown"])
        hidden_abilities = set(profile.get("hidden_abilities", []))
        ability = st.selectbox(
            "选择特性 ability",
            available_abilities,
            format_func=lambda value: (
                f"{_display_name(value)}（隐藏特性）"
                if value in hidden_abilities
                else _display_name(value)
            ),
            key="player_ability",
        )
        if ability in ABILITY_EFFECTS:
            st.caption(f"当前战斗效果：{ABILITY_EFFECTS[ability]}")
        else:
            st.caption("图鉴已记录此特性；当前战斗引擎尚未实现它的额外效果。")

        nature_style = st.selectbox(
            "选择性格倾向 characteristic",
            list(NATURE_LABELS),
            format_func=lambda value: NATURE_LABELS[value],
            key="nature_style",
        )
        randomize_ivs = st.checkbox(
            "基础能力值随机浮动（±10%）",
            value=True,
            key="randomize_ivs",
        )

        if build_mode == BUILD_MODE_GUIDED:
            move_options = _recommended_moves(profile, catalog, style, count=6)
            if not move_options:
                move_options = _cached_move_names(profile, catalog)
                st.caption(
                    "暂无缓存推荐招式，已显示图鉴中的可学招式；"
                    "最多选择 4 个，至少选 1 个即可开战。"
                )
            else:
                st.caption(
                    "已按属性、招式类别和战斗支持的效果推荐；"
                    "最多选择 4 个，至少选 1 个即可开战。"
                )
        else:
            move_options = _cached_move_names(profile, catalog)
            st.caption("高级手动：可搜索这只宝可梦在图鉴中的全部可学招式。")

        selected_moves = st.multiselect(
            "选择招式 moves（最多 4 个）",
            move_options,
            format_func=lambda value: _move_option_label(value, catalog),
            key="player_moves",
            max_selections=4,
        )
        st.caption(f"已选择 {len(selected_moves)}/4 个；至少选择 1 个，不足 4 个也可以开始。")

    with right:
        st.subheader("自定义宝可梦预览")
        image_bytes = get_local_sprite_bytes(player_species)
        if image_bytes:
            st.image(image_bytes, width=200, caption=_display_name(player_species))
        st.markdown(f"### {_display_name(player_species)}")
        st.write(
            f"**属性：** {' · '.join(t.title() for t in profile['types'])}  \n"
            f"**特性：** {_display_name(ability)}  \n"
            f"**构筑：** {style if build_mode == BUILD_MODE_GUIDED else '高级手动'}  \n"
            f"**性格倾向：** {NATURE_LABELS[nature_style]}"
        )
        _render_stat_summary(profile["stats"])

    selected_move_models = [
        catalog["moves"][name]
        for name in selected_moves
        if name in catalog["moves"]
    ]
    if selected_move_models:
        st.markdown("#### 已选招式详情")
        st.dataframe(
            [_move_row(move) for move in selected_move_models],
            use_container_width=True,
            hide_index=True,
        )

    if st.button(
        "开始对战",
        type="primary",
        key="start_battle",
        disabled=not selected_moves or len(selected_moves) > 4,
    ):
        opponent_species = _choose_random_opponent(player_species, choices)
        player = get_pokemon_details(
            player_species,
            randomize_ivs=randomize_ivs,
            nature_style=nature_style,
            pokemon_profile=catalog["pokemon"][player_species],
            move_catalog=catalog["moves"],
            ability_choice=ability,
            selected_moves=selected_moves,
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
