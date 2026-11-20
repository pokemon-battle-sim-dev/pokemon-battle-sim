"""Pokémon selection, local Pokédex, and battle initialization screen."""

import random
from html import escape
from typing import Dict, List, Optional

import streamlit as st

from src.api import POKEAPI_BASE_URL, calculate_battle_stats, get_pokemon_details
from src.damage import TYPE_CHART, SUPPORTED_POWERLESS_DAMAGE_MOVES
from src.effects import ailment_application_chance
from src.models import BattleState, Move
from src.ui.cache import get_pokedex_catalog
from src.ui.layout import render_layout_selector
from src.ui.sprites import get_local_sprite_bytes, render_sprite_gallery


BUILD_STYLES = ["均衡型", "物理强攻", "特殊强攻", "高速压制", "耐久防守", "异常控制"]
BUILD_STYLE_META = {
    "均衡型": ("⚖️", "攻防兼顾，适合初次组队"),
    "物理强攻": ("⚔️", "优先推荐物理攻击招式"),
    "特殊强攻": ("✨", "优先推荐特殊攻击招式"),
    "高速压制": ("⚡", "偏向速度与先手输出"),
    "耐久防守": ("🛡️", "兼顾生存、强化与反制"),
    "异常控制": ("🌀", "优先考虑异常与能力变化"),
}
BUILD_MODE_GUIDED = "引导式推荐"
BUILD_MODE_MANUAL = "高级手动"
NATURE_LABELS = {
    "neutral": "均衡",
    "offense (+Atk, -Def)": "物理进攻（攻击↑ 防御↓）",
    "defense (+Def, -SpA)": "防守（防御↑ 特攻↓）",
    "speed (+Spe, -SpD)": "速度（速度↑ 特防↓）",
    "special (+SpA, -Atk)": "特殊进攻（特攻↑ 攻击↓）",
    "custom": "自定义",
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
MOVE_TYPE_COLORS = {
    "normal": "#8a8f98", "fire": "#e8754d", "water": "#4f8edb",
    "electric": "#d6a91d", "grass": "#55a66b", "ice": "#56aeb2",
    "fighting": "#c45151", "poison": "#9a62b3", "ground": "#b98b45",
    "flying": "#7387cf", "psychic": "#cf5e89", "bug": "#7b9d38",
    "rock": "#988044", "ghost": "#7564a8", "dragon": "#6256bd",
    "dark": "#5f5e68", "steel": "#7d8a9c", "fairy": "#c875a2",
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


STAT_FIELDS = [
    ("hp", "HP"),
    ("special-attack", "特攻"),
    ("attack", "攻击"),
    ("special-defense", "特防"),
    ("defense", "防御"),
    ("speed", "速度"),
]


def _render_stat_summary(
    stats: Dict[str, int],
    total_cap: Optional[int] = None,
) -> None:
    stat_labels = [
        ("hp", "HP"),
        ("special-attack", "特攻"),
        ("attack", "攻击"),
        ("special-defense", "特防"),
        ("defense", "防御"),
        ("speed", "速度"),
    ]
    columns = st.columns(6)
    for index, (key, label) in enumerate(stat_labels):
        with columns[index % len(columns)]:
            st.metric(label, stats.get(key, 0))
    total = sum(stats.values())
    if total_cap is None:
        st.caption(f"实战能力值总和：{total}")
    else:
        st.caption(f"已分配能力值：{total} / {total_cap}")
        st.progress(min(1.0, total / total_cap if total_cap else 0))


def _stats_to_mapping(stats) -> Dict[str, int]:
    return {
        "hp": stats.hp,
        "attack": stats.attack,
        "defense": stats.defense,
        "special-attack": stats.sp_attack,
        "special-defense": stats.sp_defense,
        "speed": stats.speed,
    }


def _get_battle_stats_preview(
    species: str,
    profile: Dict,
    nature_style: str,
    randomize_ivs: bool,
) -> Dict[str, int]:
    """Keep randomized base values stable while the selected nature changes."""
    randomized_bases = st.session_state.get("_randomized_base_stats_by_species", {})
    base_stats = (
        profile["stats"]
        if randomize_ivs
        else randomized_bases.get(species, profile["stats"])
    )
    signature = (species, randomize_ivs, tuple(sorted(base_stats.items())))
    if st.session_state.get("_player_stats_base_signature") != signature:
        base_values = calculate_battle_stats(
            base_stats,
            randomize_ivs=randomize_ivs,
            nature_style="neutral",
        )
        st.session_state["_player_stats_base_signature"] = signature
        st.session_state["_player_stats_base"] = _stats_to_mapping(base_values)

    # Nature only moves points between the paired stats. The random base roll
    # above stays fixed, so changing the nature cannot change the total.
    stats = calculate_battle_stats(
        st.session_state["_player_stats_base"],
        randomize_ivs=False,
        nature_style=nature_style,
    )
    return _stats_to_mapping(stats)


def _randomize_stat_distribution(
    profile: Dict,
    nature_style: str,
    total_budget: Optional[int] = None,
) -> Dict[str, int]:
    """Randomize a stat spread while preserving the requested point budget."""
    base_stats = profile["stats"]
    stat_keys = [key for key, _ in STAT_FIELDS]
    budget = (
        sum(int(base_stats[key]) for key in stat_keys)
        if total_budget is None
        else int(total_budget)
    )
    nature_biases = {
        "offense (+Atk, -Def)": {"attack": 1.4, "defense": 0.7},
        "defense (+Def, -SpA)": {"defense": 1.4, "special-attack": 0.7},
        "speed (+Spe, -SpD)": {"speed": 1.4, "special-defense": 0.7},
        "special (+SpA, -Atk)": {"special-attack": 1.4, "attack": 0.7},
    }
    biases = nature_biases.get(nature_style, {})
    weights = {
        key: max(1, int(base_stats[key])) * random.uniform(0.7, 1.3) * biases.get(key, 1.0)
        for key in stat_keys
    }
    weight_total = sum(weights.values())
    values = {
        key: max(1, min(255, int(budget * weights[key] / weight_total)))
        for key in stat_keys
    }

    while sum(values.values()) < budget:
        eligible = [key for key in stat_keys if values[key] < 255]
        if not eligible:
            break
        key = random.choices(eligible, weights=[weights[item] for item in eligible], k=1)[0]
        values[key] += 1
    while sum(values.values()) > budget:
        eligible = [key for key in stat_keys if values[key] > 1]
        if not eligible:
            break
        key = random.choice(eligible)
        values[key] -= 1
    return values


def _refresh_individual_configuration(species: str, profile: Dict) -> None:
    """Reroll ability, nature, and stats while respecting the random-IV toggle."""
    abilities = profile.get("abilities", ["unknown"])
    st.session_state["player_ability"] = random.choice(abilities) if abilities else "unknown"
    previous_nature = st.session_state.get("nature_style", "neutral")
    randomize_ivs = bool(st.session_state.get("randomize_ivs", False)) and previous_nature != "custom"
    randomized_by_species = st.session_state.setdefault("_randomized_base_stats_by_species", {})

    if previous_nature == "custom":
        saved = st.session_state.setdefault("_custom_stats_by_species", {}).get(species, profile["stats"])
        current_values = {
            stat_key: int(st.session_state.get(f"custom_stat_{species}_{stat_key}", saved[stat_key]))
            for stat_key, _ in STAT_FIELDS
        }
        current_total = sum(current_values.values())
    elif randomize_ivs:
        current_total = None
    else:
        current_total = sum(randomized_by_species.get(species, profile["stats"]).values())

    # Keep the advanced custom sliders under direct user control; reroll between
    # the built-in nature profiles instead.
    nature_options = [nature for nature in NATURE_LABELS if nature != "custom"]
    nature_style = random.choice(nature_options)
    st.session_state["nature_style"] = nature_style

    if randomize_ivs:
        # Clearing this signature makes the next preview produce a fresh ±10% roll.
        st.session_state.pop("_player_stats_base_signature", None)
    else:
        randomized_by_species[species] = _randomize_stat_distribution(
            profile,
            nature_style,
            total_budget=current_total,
        )
        st.session_state.pop("_player_stats_base_signature", None)

    st.session_state.pop("_player_stats_preview_signature", None)


def _render_custom_stat_sliders(species: str, profile: Dict) -> Dict[str, int]:
    """Let the user reallocate a species' base-stat budget without exceeding it."""
    base_stats = profile["stats"]
    budget = sum(base_stats.values())
    saved_by_species = st.session_state.setdefault("_custom_stats_by_species", {})
    values = saved_by_species.setdefault(species, dict(base_stats))
    for key, base_value in base_stats.items():
        values.setdefault(key, int(base_value))

    st.markdown("#### 自定义能力值")
    st.caption(f"总分上限为该宝可梦的基础能力值总和：{budget}。先降低一项即可释放分数。")
    columns = st.columns(3)
    for index, (stat_key, label) in enumerate(STAT_FIELDS):
        widget_key = f"custom_stat_{species}_{stat_key}"
        if widget_key not in st.session_state:
            st.session_state[widget_key] = int(values[stat_key])

        current_value = int(st.session_state[widget_key])
        other_total = sum(
            int(st.session_state.get(f"custom_stat_{species}_{other_key}", values[other_key]))
            for other_key, _ in STAT_FIELDS
            if other_key != stat_key
        )
        maximum = max(1, min(255, budget - other_total))
        current_value = min(current_value, maximum)
        st.session_state[widget_key] = current_value

        with columns[index % len(columns)]:
            values[stat_key] = st.slider(
                label,
                min_value=1,
                max_value=maximum,
                key=widget_key,
                help=f"基础值 {base_stats[stat_key]} · 当前分配上限 {maximum}",
            )

    custom_stats = {key: int(value) for key, value in values.items()}
    total = sum(custom_stats.values())
    randomized_by_species = st.session_state.setdefault("_randomized_base_stats_by_species", {})
    randomized_by_species[species] = dict(custom_stats)
    st.caption(f"能力值总和：{total} / {budget}")
    st.progress(min(1.0, total / budget if budget else 0))
    st.session_state.pop("_player_stats_preview_signature", None)
    return custom_stats


def _render_selected_move_chips(move_names: List[str], catalog: Dict) -> None:
    """Show selected moves as compact type-colored cards with hover details."""
    if not move_names:
        st.caption("至少选择 1 个、最多 4 个；悬停卡片可查看效果详情。")
        return

    chips = []
    for name in move_names:
        move = catalog["moves"].get(name)
        if move is None:
            detail = f"{_display_name(name)}\n详细资料未缓存"
            summary = "资料加载时可继续补取"
            move_type = "unknown"
        else:
            move_class = {"physical": "物理", "special": "特殊", "status": "变化"}.get(
                move.damage_class, move.damage_class
            )
            accuracy = f"{move.accuracy}%" if move.accuracy is not None else "—"
            effect = move.effect_entries[0] if move.effect_entries else "暂无效果说明"
            lines = [
                _display_name(move.name),
                f"属性：{move.move_type.title()} · 类别：{move_class}",
                f"威力：{move.power or '—'} · 命中：{accuracy} · PP：{move.pp}",
                f"效果：{effect}",
            ]
            if move.stat_changes:
                lines.append(
                    "能力变化：" + ", ".join(
                        f"{key.replace('_', ' ')} {value:+d}"
                        for key, value in move.stat_changes.items()
                    )
                )
            if move.ailment and move.ailment not in {"none", "unknown"}:
                lines.append(f"异常：{move.ailment}")
            detail = "\n".join(lines)
            summary = (
                f"{move.move_type.title()} · {move.power or '变化'}威力 · "
                f"命中 {accuracy}"
            )
            move_type = move.move_type

        tooltip = escape(detail, quote=True).replace("\n", "&#10;")
        chips.append(
            f'<div class="selected-move-card" title="{tooltip}" '
            f'style="--move-color:{MOVE_TYPE_COLORS.get(move_type, "#77839a")}">'
            f'<div class="selected-move-card-heading">'
            f'<strong>{escape(_display_name(name))}</strong>'
            f'<span class="move-type-badge">{escape(move_type.title())}</span></div>'
            f'<small>{escape(summary)}</small></div>'
        )

    st.markdown(
        '<div class="selected-move-card-grid">' + "".join(chips) + "</div>",
        unsafe_allow_html=True,
    )


def _render_builder_choice_styles() -> None:
    """Polish the in-app choice buttons without changing Streamlit's theme."""
    st.markdown(
        """
        <style>
        div[data-testid="stButton"] > button {
            min-height: 2.8rem;
            border-radius: 13px;
            font-weight: 650;
            transition: transform .15s ease, box-shadow .15s ease;
        }
        div[data-testid="stButton"] > button:hover {
            transform: translateY(-1px);
            box-shadow: 0 6px 18px rgba(20, 43, 82, .12);
        }
        .move-selector-heading {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: .35rem;
        }
        .move-selector-heading span {
            padding: .08rem .45rem;
            border-radius: 999px;
            background: rgba(90,130,190,.12);
            font-size: .78rem;
            font-weight: 700;
        }
        .selected-move-card-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: .4rem;
            margin-top: .45rem;
        }
        .selected-move-card {
            min-width: 0;
            padding: .42rem .55rem;
            border: 1px solid rgba(82, 108, 148, .28);
            border-left: 3px solid var(--move-color);
            border-radius: 12px;
            background: rgba(90,130,190,.045);
            cursor: help;
            transition: transform .15s ease, box-shadow .15s ease;
        }
        .selected-move-card:hover {
            transform: translateY(-1px);
            box-shadow: 0 5px 14px rgba(20,43,82,.12);
        }
        .selected-move-card-heading {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: .4rem;
        }
        .selected-move-card-heading strong {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .move-type-badge {
            flex: 0 0 auto;
            padding: .08rem .4rem;
            border-radius: 999px;
            background: var(--move-color);
            color: white;
            font-size: .68rem;
            font-weight: 700;
        }
        .selected-move-card small {
            display: block;
            margin-top: .12rem;
            overflow: hidden;
            opacity: .72;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        div[data-testid="stMultiSelect"] [data-baseweb="select"] {
            border-radius: 12px;
        }
        </style>
        """,
        unsafe_allow_html=True,
    )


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
        "命中率": f"{move.accuracy}%" if move.accuracy is not None else "—",
        "PP": str(move.pp),
        "效果": effect,
    }


def _move_effect_is_simulated(move: Move) -> bool:
    """Return whether the current battle engine handles the move's main effect."""
    supported_damage = move.damage_class in {"physical", "special"} and (
        move.power > 0 or move.name in SUPPORTED_POWERLESS_DAMAGE_MOVES
    )
    return (
        move.name == "transform"
        or supported_damage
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
    accuracy = f"{move.accuracy}%" if move.accuracy is not None else "—"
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
        if st.button("选为出战宝可梦并去构筑", key=f"pokedex_choose_{name}"):
            st.session_state["selected_species"] = name
            st.session_state["player_species_widget"] = name
            st.session_state["_sync_species_widget"] = True
            st.session_state["_force_recommendations"] = True
            st.session_state["init_view"] = "开始对战"
            st.session_state.pop("_player_stats_preview_signature", None)
            st.rerun()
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
    selected_name = st.session_state.get("_pokedex_selected_name")
    if selected_name in catalog["pokemon"]:
        if st.button("← 返回图鉴", key="pokedex_back"):
            st.session_state.pop("_pokedex_selected_name", None)
            st.rerun()
        st.caption("宝可梦图鉴 · 详细资料")
        _render_pokemon_details(selected_name, catalog)
        return

    names = sorted(
        catalog["names"],
        key=lambda name: (catalog["pokemon"][name].get("id") or 99999, name),
    )
    st.header("宝可梦图鉴")
    st.caption(
        f"已缓存 {len(names)} 只宝可梦、{len(catalog['moves'])} 种招式的资料。"
        "图片使用项目内的本地资源。"
    )

    type_options = sorted(TYPE_CHART)
    filters = st.columns([2, 1, 1])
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
    with filters[2]:
        sort_order = st.selectbox(
            "图鉴编号",
            ["升序", "降序"],
            key="pokedex_number_sort",
        )
    if sort_order == "降序":
        names.reverse()

    filtered_names = []
    for name in names:
        profile = catalog["pokemon"][name]
        if query and query not in name.lower():
            continue
        if selected_type != "全部属性" and selected_type.lower() not in profile["types"]:
            continue
        filtered_names.append(name)

    page_size = {
        "auto": 8,
        "laptop": 8,
        "standard": 12,
        "large": 16,
    }.get(st.session_state.get("layout_preset", "auto"), 8)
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
            with st.container(border=True):
                image_bytes = get_local_sprite_bytes(name)
                if image_bytes:
                    st.image(image_bytes, width=145)
                else:
                    st.caption("暂无本地图片")
                national_number = profile.get("id")
                number_label = f"#{national_number:03}" if national_number else "—"
                st.markdown(f"**{number_label} · {_display_name(name)}**")
                st.caption(" / ".join(t.title() for t in profile["types"]))
                if st.button(
                    "查看详情  →",
                    key=f"pokedex_select_{name}",
                    use_container_width=True,
                ):
                    st.session_state["_pokedex_selected_name"] = name
                    st.rerun()

@st.fragment
def _render_battle_setup(catalog: Dict) -> None:
    choices = catalog["names"]
    if len(choices) < 2:
        st.error("没有读取到足够的宝可梦资料，请确认本地 PokéAPI 可访问后重试。")
        return

    top_row = st.columns([3.25, 1])
    with top_row[1]:
        if st.button("🎲 一键随机", key="random_build", use_container_width=True):
            random_species = random.choice(choices)
            random_profile = catalog["pokemon"][random_species]
            random_style = random.choice(BUILD_STYLES)
            suggestions = _recommended_moves(random_profile, catalog, random_style, count=6)
            if len(suggestions) < 4:
                suggestions = _cached_move_names(random_profile, catalog)[:6]
            random_moves = random.sample(suggestions, k=min(4, len(suggestions)))
            ability_pool = random_profile.get("abilities", ["unknown"])

            # This control runs before the species selector so its state can
            # be updated before the selector is instantiated below.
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
            st.session_state["_random_build_notice"] = f"已随机生成 {_display_name(random_species)} 的配置。"
            if not st.session_state["randomize_ivs"]:
                st.session_state.get("_randomized_base_stats_by_species", {}).pop(random_species, None)
            st.session_state.pop("_player_stats_base_signature", None)
            st.session_state.pop("_player_stats_preview_signature", None)
            st.rerun(scope="fragment")

    notice = st.session_state.pop("_random_build_notice", None)
    if notice:
        st.toast(notice, icon="🎲")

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
    with top_row[0]:
        # The widget's value is owned entirely by ``player_species_widget`` in
        # session state (synced above), so no ``index`` default is supplied.
        # Passing ``index`` together with a session-state-backed ``key`` raises
        # Streamlit's "created with a default value but also had its value set
        # via the Session State API" warning.
        player_species = st.selectbox(
            "出战宝可梦",
            choices,
            format_func=_display_name,
            key="player_species_widget",
        )
    st.session_state["selected_species"] = player_species
    profile = catalog["pokemon"][player_species]
    left, right = st.columns([1.15, 1])
    with left:
        st.markdown("#### 招式构筑")
        build_mode = st.radio(
            "构筑方式",
            [BUILD_MODE_GUIDED, BUILD_MODE_MANUAL],
            format_func=lambda value: (
                "✨ 引导式推荐" if value == BUILD_MODE_GUIDED else "🎛️ 高级手动"
            ),
            horizontal=True,
            key="build_mode",
            label_visibility="collapsed",
        )
        style = BUILD_STYLES[0]
        if build_mode == BUILD_MODE_GUIDED:
            style = st.radio(
                "技能构筑方向",
                BUILD_STYLES,
                format_func=lambda value: f"{BUILD_STYLE_META[value][0]} {value}",
                horizontal=True,
                key="build_style",
                label_visibility="collapsed",
            )
            st.caption(BUILD_STYLE_META[style][1])

        species_changed = st.session_state.get("_builder_species") != player_species
        force_recommendations = st.session_state.pop("_force_recommendations", False)
        mode_changed = previous_mode is not None and previous_mode != build_mode
        style_changed = build_mode == BUILD_MODE_GUIDED and previous_style != style
        reset_recommendations = species_changed or force_recommendations or (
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
            if species_changed or (
                style_changed and st.session_state.get("nature_style") != "custom"
            ):
                st.session_state["nature_style"] = STYLE_NATURES.get(style, "neutral")

        st.session_state["_builder_species"] = player_species
        st.session_state["_builder_style"] = style
        st.session_state["_builder_mode"] = build_mode

        if build_mode == BUILD_MODE_GUIDED:
            move_options = _recommended_moves(profile, catalog, style, count=6)
            if not move_options:
                move_options = _cached_move_names(profile, catalog)
                st.caption("暂无缓存推荐，显示图鉴可学招式。")
        else:
            move_options = _cached_move_names(profile, catalog)
        move_options = list(dict.fromkeys(
            move_options
            + [
                move_name
                for move_name in st.session_state.get("player_moves", [])
                if move_name in profile.get("move_names", [])
            ]
        ))

        with st.container(border=True):
            st.markdown(
                '<div class="move-selector-heading"><strong>招式搭配</strong>'
                f'<span>{len(st.session_state.get("player_moves", []))}/4</span></div>',
                unsafe_allow_html=True,
            )
            selected_moves = st.multiselect(
                "选择招式 moves（最多 4 个）",
                move_options,
                format_func=lambda value: _move_option_label(value, catalog),
                key="player_moves",
                max_selections=4,
                label_visibility="collapsed",
                placeholder="搜索或添加招式…",
            )
            _render_selected_move_chips(selected_moves, catalog)

    with right:
        config_heading, refresh_column = st.columns([1.2, 1])
        with config_heading:
            st.markdown("#### 个体配置")
        with refresh_column:
            if st.button(
                "🔄 刷新个体",
                key="refresh_individual",
                help="随机更换宝可梦特性与性格倾向并刷新能力值。开启随机浮动时重新抽取实战总和；关闭时保持当前总和。",
                use_container_width=True,
            ):
                _refresh_individual_configuration(player_species, profile)

        image_col, name_col = st.columns([0.7, 1.3])
        with image_col:
            image_bytes = get_local_sprite_bytes(player_species)
            if image_bytes:
                st.image(image_bytes, width=92)
        with name_col:
            st.markdown(f"**{_display_name(player_species)}**")
            st.caption(" / ".join(t.title() for t in profile["types"]))

        available_abilities = profile.get("abilities", ["unknown"])
        hidden_abilities = set(profile.get("hidden_abilities", []))
        option_columns = st.columns(2)
        with option_columns[0]:
            ability = st.selectbox(
                "特性 ability",
                available_abilities,
                format_func=lambda value: (
                    f"{_display_name(value)}（隐藏）"
                    if value in hidden_abilities
                    else _display_name(value)
                ),
                key="player_ability",
            )
        with option_columns[1]:
            nature_style = st.selectbox(
                "性格倾向",
                list(NATURE_LABELS),
                format_func=lambda value: NATURE_LABELS[value],
                key="nature_style",
                help="预设会在关联能力间重新分配点数并保持总和；自定义可分配全部六项。",
            )
        if ability in ABILITY_EFFECTS:
            st.caption(f"特性效果：{ABILITY_EFFECTS[ability]}")

        if nature_style == "custom":
            st.session_state["randomize_ivs"] = False
            randomize_ivs = False
            player_stats = _render_custom_stat_sliders(player_species, profile)
        else:
            randomize_ivs = st.checkbox(
                "能力值随机浮动 ±10%",
                value=False,
                key="randomize_ivs",
            )
            player_stats = _get_battle_stats_preview(
                player_species,
                profile,
                nature_style,
                randomize_ivs,
            )
            _render_stat_summary(player_stats)

        custom_budget = sum(profile["stats"].values())
        custom_total = sum(player_stats.values())
        stats_valid = nature_style != "custom" or custom_total <= custom_budget
        if st.button(
            "开始对战  →",
            type="primary",
            key="start_battle",
            disabled=not selected_moves or len(selected_moves) > 4 or not stats_valid,
            use_container_width=True,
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
                stats_override=player_stats,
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
            st.session_state["battle_selected_move"] = player.moves[0].name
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
    if not st.session_state.get("_catalog_ready"):
        st.session_state.screen = "landing"
        st.rerun()
        return

    _render_builder_choice_styles()

    try:
        catalog = get_pokedex_catalog(limit=151, base_url=POKEAPI_BASE_URL)
    except Exception as exc:
        st.session_state["_catalog_ready"] = False
        st.session_state["_catalog_load_error"] = str(exc)
        st.session_state.screen = "landing"
        st.rerun()
        return

    if not catalog["names"]:
        st.session_state["_catalog_ready"] = False
        st.session_state["_catalog_load_error"] = "本地缓存中没有宝可梦资料。"
        st.session_state.screen = "landing"
        st.rerun()
        return

    if catalog["missing_pokemon"] or catalog["missing_moves"]:
        st.warning(
            "图鉴缓存有部分未获取到的数据："
            f"宝可梦 {len(catalog['missing_pokemon'])} 条，"
            f"招式 {len(catalog['missing_moves'])} 条。"
        )

    header_columns = st.columns([3.5, 1.35, 1.5])
    with header_columns[0]:
        st.title("准备你的队伍")
        st.caption("自定义出战宝可梦，或按图鉴编号浏览宝可梦资料。")
    with header_columns[1]:
        render_layout_selector(compact=True)
    with header_columns[2]:
        current_view = st.session_state.get("init_view", "开始对战")
        button_label = (
            "←  返回队伍设置"
            if current_view == "宝可梦图鉴"
            else "📖  宝可梦图鉴"
        )
        if st.button(
            button_label,
            key="toggle_pokedex_view",
            type="secondary",
            use_container_width=True,
        ):
            st.session_state["init_view"] = (
                "开始对战" if current_view == "宝可梦图鉴" else "宝可梦图鉴"
            )
            st.rerun()

    view = st.session_state.get("init_view", "开始对战")
    if view == "宝可梦图鉴":
        _render_pokedex(catalog)
    else:
        _render_battle_setup(catalog)
