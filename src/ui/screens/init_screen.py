"""Pokémon selection, local Pokédex, and battle initialization screen.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

import base64
import io
import random
import uuid
from copy import deepcopy
from html import escape
from typing import Dict, List, Optional

import streamlit as st
from PIL import Image

from src.api import POKEAPI_BASE_URL, calculate_battle_stats, get_pokemon_details
from src.damage import TYPE_CHART, SUPPORTED_POWERLESS_DAMAGE_MOVES
from src.effects import ailment_application_chance
from src.models import Move, PokemonBattleData, reset_for_battle, title_name
from src.session import BattleSession
from src.ui.cache import get_pokedex_catalog
from src.ui.components import MOVE_TYPE_COLORS
from src.ui.layout import render_layout_selector
from src.ui.sortable import render_sortable
from src.ui.sprites import (
    get_local_sprite_path,
    get_sprite_bytes,
    get_thumbnail_bytes,
    render_sprite_gallery,
)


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
MOVE_CLASS_LABELS = {"physical": "物理", "special": "特殊", "status": "变化"}

# Maximum number of Pokémon allowed in the player's party. The opponent party
# is generated to match the player's actual party size (not this cap) at battle
# time.
MAX_TEAM_SIZE = 6


def _display_name(name: str) -> str:
    """Return a title-cased display name for a slug."""
    return name.replace("-", " ").title()


def _ability_labels(profile: Dict) -> List[str]:
    """Return ability labels, marking hidden abilities."""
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
    """Render the six base stats as metrics with a total."""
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
    """Convert a ``Stats`` object to a PokéAPI-key dict."""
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
    """Build the Pokédex table row dict for a move."""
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
    """Return a profile's learnable move names."""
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
        """Score a move for the current build style."""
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
    """Pick the species ability best matching the move set and style."""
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
        """Score an ability by how often its boosted type appears."""
        value = move_types.count(boost_types.get(ability, "")) * 10
        if style in {"耐久防守", "异常控制"} and ability == "levitate":
            value += 5
        return value

    return max(abilities, key=score)


def _move_option_label(name: str, catalog: Dict) -> str:
    """Return the selectbox label for a move option."""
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
    """Render a Pokémon's details, matchups, and move list."""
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
        image_bytes = get_sprite_bytes(name)
        if image_bytes:
            st.image(image_bytes, width=230, caption=_display_name(name))
        else:
            # get_sprite_bytes already honors the sidebar source switch; if it
            # still returned nothing, defer to the gallery for a final attempt.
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
            # Jump straight into the builder with this species pre-selected, as
            # a fresh build (not an edit of an existing pool/team entry).
            _clear_editing_state()
            st.session_state["selected_species"] = name
            st.session_state["player_species_widget"] = name
            st.session_state["_sync_species_widget"] = True
            st.session_state["_force_recommendations"] = True
            st.session_state["init_view"] = "构建宝可梦"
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
    """Render the searchable, filterable Pokédex."""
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
                image_bytes = get_sprite_bytes(name)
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

def _clear_editing_state() -> None:
    """Drop the active edit target so the editor starts as a fresh build.

    Clears both the current ``_editing_source`` tuple and the legacy
    ``_editing_pool_id`` key used by earlier builds.
    """
    st.session_state.pop("_editing_source", None)
    st.session_state.pop("_editing_pool_id", None)


def _current_editing_label() -> Optional[str]:
    """Return the display name of the Pokémon being edited, or None for a new build.

    If the target entry no longer exists (e.g. it was removed), the editing
    state is cleared and None is returned.
    """
    source = st.session_state.get("_editing_source")
    if not source:
        return None
    container, entry_id = source
    entries = (
        st.session_state.build_pool
        if container == "pool"
        else st.session_state.player_team
    )
    entry = next((e for e in entries if e["id"] == entry_id), None)
    if entry is None:
        _clear_editing_state()
        return None
    return title_name(entry["pokemon"])


def _persist_built_pokemon(built: PokemonBattleData) -> str:
    """Persist a built Pokémon, overwriting the active edit target if any.

    Returns the toast message describing what happened. When an edit target is
    set, the matching pool/team entry is replaced in place (keeping its id and,
    for team entries, its ``source_id``) instead of appending a duplicate; if
    that entry no longer exists, the build falls back to appending to the pool.
    """
    editing_source = st.session_state.get("_editing_source")
    if not editing_source:
        st.session_state.build_pool.append(
            {"id": uuid.uuid4().hex, "pokemon": deepcopy(built)}
        )
        return f"已保存 {title_name(built)} 到构建池"

    container, entry_id = editing_source
    entries = (
        st.session_state.build_pool
        if container == "pool"
        else st.session_state.player_team
    )
    for index, entry in enumerate(entries):
        if entry["id"] == entry_id:
            entries[index] = {**entry, "pokemon": deepcopy(built)}
            break
    else:
        # The entry vanished (e.g. removed); fall back to appending to the pool.
        st.session_state.build_pool.append(
            {"id": uuid.uuid4().hex, "pokemon": deepcopy(built)}
        )
    _clear_editing_state()
    return f"已更新 {title_name(built)}"


def _render_pokemon_editor(catalog: Dict) -> None:
    """Render the Pokémon builder as a dedicated editor window.

    Reached from the "构建宝可梦" button in the build pool or the "编辑" action
    on a pool/team card. The top-left back button abandons the in-progress
    build; the bottom-right save button persists (or overwrites) it.
    """
    choices = catalog["names"]
    if len(choices) < 2:
        st.error("没有读取到足够的宝可梦资料，请确认本地 PokéAPI 可访问后重试。")
        return

    editing_label = _current_editing_label()

    back_col, title_col, random_col = st.columns([1.4, 3.4, 1.6])
    with back_col:
        if st.button("← 返回", key="editor_back", use_container_width=True):
            _clear_editing_state()
            st.session_state["init_view"] = "开始对战"
            st.rerun()
    with title_col:
        if editing_label:
            st.markdown(f"#### ✏️ 正在编辑：{editing_label}")
        else:
            st.markdown("#### ✨ 构建新宝可梦")
    with random_col:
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
            st.rerun()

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
            image_bytes = get_sprite_bytes(player_species)
            if image_bytes:
                st.image(image_bytes, width=92)
        with name_col:
            st.markdown(f"**{_display_name(player_species)}**")
            st.caption(" / ".join(t.title() for t in profile["types"]))

        nickname = st.text_input(
            "昵称（自定义名字）",
            key="player_nickname",
            placeholder="留空则使用物种名",
        )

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
        save_disabled = not selected_moves or len(selected_moves) > 4 or not stats_valid
        editing_source = st.session_state.get("_editing_source")
        save_label = "💾 更新配置" if editing_source else "➕ 保存到构建池"
        if st.button(
            save_label,
            type="primary",
            key="save_to_pool",
            disabled=save_disabled,
            use_container_width=True,
        ):
            built = get_pokemon_details(
                player_species,
                randomize_ivs=randomize_ivs,
                nature_style=nature_style,
                pokemon_profile=catalog["pokemon"][player_species],
                move_catalog=catalog["moves"],
                ability_choice=ability,
                selected_moves=selected_moves,
                stats_override=player_stats,
                nickname=(nickname or "").strip(),
            )
            if built is None:
                st.error("无法从缓存建立宝可梦资料，请重新加载图鉴缓存后再试。")
            else:
                st.toast(_persist_built_pokemon(built), icon="✅")
                st.session_state["init_view"] = "开始对战"
                st.rerun()


@st.cache_data(show_spinner=False, max_entries=1024)
def _sprite_data_uri(name: str) -> Optional[str]:
    """Return a base64 PNG data URI for a Pokémon's thumbnail sprite.

    The build pool and party render every entry through a custom component, so
    each sprite must be small enough to keep the component payload compact.
    ``get_thumbnail_bytes`` honors the sidebar image-source switch: it reads the
    pre-downloaded 96x96 front sprites in assets/pokemon_thumbnails for the
    local source, or fetches the online PokéAPI front sprite for the online
    source. Each is only a few hundred bytes, so the payload stays small.

    If a thumbnail is unavailable, fall back to downscaling the local full
    artwork so the UI still renders instead of leaving a blank slot.
    """
    data = get_thumbnail_bytes(name)
    if data is None:
        path = get_local_sprite_path(name)
        if path is None:
            return None
        try:
            with Image.open(path) as image:
                image = image.convert("RGBA")
                image.thumbnail((48, 48), Image.LANCZOS)
                buffer = io.BytesIO()
                image.save(buffer, format="PNG")
                data = buffer.getvalue()
        except (OSError, ValueError):
            return None
    if not data:
        return None
    return "data:image/png;base64," + base64.b64encode(data).decode("ascii")


def _pokemon_sortable_item(
    pokemon: PokemonBattleData,
    entry_id: str,
    actions: Optional[List[Dict[str, str]]] = None,
) -> Dict:
    """Build one sortable row for a pool/team Pokémon entry."""
    return {
        "id": entry_id,
        "title": title_name(pokemon),
        "subtitle": f"{pokemon.name.replace('-', ' ').title()} · Lv.{pokemon.level}",
        "badges": [
            {"label": type_name.title(), "color": MOVE_TYPE_COLORS.get(type_name, "#77839a")}
            for type_name in pokemon.types
        ],
        "sprite": _sprite_data_uri(pokemon.name),
        "actions": actions or [],
        "details": _pokemon_details_for_tooltip(pokemon),
    }


# Ordered six-stat display used by the hover tooltip (PokéAPI key -> Chinese label).
_TOOLTIP_STAT_ORDER = [
    ("hp", "HP"),
    ("attack", "攻击"),
    ("defense", "防御"),
    ("special-attack", "特攻"),
    ("special-defense", "特防"),
    ("speed", "速度"),
]


def _pokemon_details_for_tooltip(pokemon: PokemonBattleData) -> Dict:
    """Build the hover-details payload shown on a pool/team Pokémon card.

    Exposes the configured ability, nature, base stats, battle stats, and the
    equipped moves so the sortable component can render them as a tooltip.
    """
    base = pokemon.base_stats or {}
    battle = {
        "hp": pokemon.stats.hp,
        "attack": pokemon.stats.attack,
        "defense": pokemon.stats.defense,
        "special-attack": pokemon.stats.sp_attack,
        "special-defense": pokemon.stats.sp_defense,
        "speed": pokemon.stats.speed,
    }
    base_values = [
        {"label": label, "value": int(base.get(key, 0))}
        for key, label in _TOOLTIP_STAT_ORDER
    ]
    battle_values = [
        {"label": label, "value": battle[key]}
        for key, label in _TOOLTIP_STAT_ORDER
    ]
    nature_label = NATURE_LABELS.get(pokemon.nature, pokemon.nature or "均衡")
    moves = [
        {
            "name": _display_name(mv.name),
            "type": mv.move_type.title(),
            "cls": MOVE_CLASS_LABELS.get(mv.damage_class, mv.damage_class),
            "power": str(mv.power) if mv.power else "—",
            "accuracy": f"{mv.accuracy}%" if mv.accuracy is not None else "—",
            "color": MOVE_TYPE_COLORS.get(mv.move_type, "#77839a"),
        }
        for mv in pokemon.moves
    ]
    return {
        "ability": _display_name(pokemon.ability),
        "nature": nature_label,
        "base": base_values,
        "battle": battle_values,
        "moves": moves,
    }


def _invert_nature_stats(stats: Dict[str, int], nature_style: str) -> Dict[str, int]:
    """Recover the pre-nature base stats from final battle stats.

    ``calculate_battle_stats`` applies a nature by moving ``amount = max(1,
    int(boosted * 0.1))`` points from the reduced stat to the boosted stat. This
    inverts that exactly so a saved build can be loaded back into the builder
    without its stat total drifting.
    """
    result = dict(stats)
    pairs = {
        "offense (+Atk, -Def)": ("attack", "defense"),
        "defense (+Def, -SpA)": ("defense", "special-attack"),
        "speed (+Spe, -SpD)": ("speed", "special-defense"),
        "special (+SpA, -Atk)": ("special-attack", "attack"),
    }
    pair = pairs.get(nature_style)
    if not pair:
        return result
    boosted, reduced = pair
    final_boosted = int(result.get(boosted, 0))
    final_reduced = int(result.get(reduced, 0))
    for amount in range(1, 64):
        base_boosted = final_boosted - amount
        if base_boosted <= 0:
            break
        if max(1, int(base_boosted * 0.1)) == amount:
            result[boosted] = base_boosted
            result[reduced] = final_reduced + amount
            break
    return result


def _load_pokemon_for_editing(pokemon: PokemonBattleData) -> None:
    """Pre-populate the builder session state from a saved Pokémon.

    Restores species, moves, ability, nature, nickname, and the exact stat
    spread so the player can tweak the build and re-save it. For preset natures
    the final battle stats are inverted back to their base distribution; for a
    custom nature the final stats are written straight into the custom sliders.
    """
    species = pokemon.name
    st.session_state["selected_species"] = species
    st.session_state["player_species_widget"] = species
    # Keep the builder from treating this as a species change and wiping the
    # restored move list.
    st.session_state["_builder_species"] = species
    st.session_state["_builder_mode"] = st.session_state.get("build_mode", BUILD_MODE_GUIDED)
    st.session_state["_builder_style"] = st.session_state.get("build_style", BUILD_STYLES[0])

    st.session_state["player_moves"] = [mv.name for mv in pokemon.moves]
    st.session_state["player_ability"] = pokemon.ability
    st.session_state["nature_style"] = pokemon.nature
    st.session_state["player_nickname"] = pokemon.nickname or ""
    st.session_state["randomize_ivs"] = False

    final_stats = _stats_to_mapping(pokemon.stats)
    if pokemon.nature == "custom":
        st.session_state.setdefault("_custom_stats_by_species", {})[species] = dict(final_stats)
        for stat_key, _ in STAT_FIELDS:
            st.session_state[f"custom_stat_{species}_{stat_key}"] = int(final_stats.get(stat_key, 0))
    else:
        base = _invert_nature_stats(final_stats, pokemon.nature)
        st.session_state.setdefault("_randomized_base_stats_by_species", {})[species] = base

    # Force the stat preview to recompute from the restored base rather than a
    # stale cached value.
    st.session_state.pop("_player_stats_base_signature", None)
    st.session_state.pop("_player_stats_preview_signature", None)
    st.session_state["init_view"] = "构建宝可梦"


def _reorder_entries(entries: List[Dict], id_order: List[str]) -> List[Dict]:
    """Reorder entries to match ``id_order``, dropping unknown ids."""
    by_id = {entry["id"]: entry for entry in entries}
    return [by_id[item_id] for item_id in id_order if item_id in by_id]


def _render_team_composer(catalog: Dict) -> None:
    """Render the build pool and active party as two cards, start action on top."""
    team_size = MAX_TEAM_SIZE
    pool = st.session_state.build_pool
    team = st.session_state.player_team

    st.divider()
    st.subheader("队伍构筑")
    st.caption(
        f"从左侧「构建保存池」把宝可梦加入队伍，队伍最多 {MAX_TEAM_SIZE} 只。"
        "对战开始时，敌方队伍将随机生成与你队伍数量相同的宝可梦。"
        "拖动卡片可调整顺序（出战顺序）。"
    )

    # --- Start battle (top, left-aligned, below the title area) ------------
    can_start = len(team) >= 1
    start_col, hint_col = st.columns([1, 2.2])
    with start_col:
        if st.button(
            "⚔ 开始对战 →",
            type="primary",
            key="start_team_battle",
            disabled=not can_start,
            use_container_width=True,
        ):
            _start_team_battle(catalog, team)
    with hint_col:
        if not can_start:
            st.caption("请先从构建池加入至少 1 只宝可梦。")
        else:
            st.caption(
                f"我的队伍 · {len(team)}/{team_size} 只 · "
                f"将派出 {len(team)} 只，敌方随机生成 {len(team)} 只。"
            )

    pool_col, team_col = st.columns(2)

    # --- Build pool card ----------------------------------------------------
    with pool_col:
        with st.container(border=True):
            st.markdown(f"### 📦 构建保存池 · {len(pool)} 只")
            st.caption("选择宝可梦加入队伍")
            if st.button(
                "➕ 构建宝可梦",
                key="new_build",
                type="primary",
                use_container_width=True,
            ):
                _clear_editing_state()
                st.session_state["init_view"] = "构建宝可梦"
                st.rerun()
            pool_items = [
                _pokemon_sortable_item(
                    entry["pokemon"],
                    entry["id"],
                    actions=[
                        {"key": "add_to_team", "label": "加入队伍", "cls": "primary"},
                        {"key": "edit", "label": "编辑", "cls": ""},
                        {"key": "remove_pool", "label": "移除", "cls": "danger"},
                    ],
                )
                for entry in pool
            ]
            pool_event = render_sortable(pool_items, key="build_pool_sort")
            if pool_event:
                action = pool_event.get("action")
                entry_id = str(pool_event.get("id") or "")
                if action == "reorder":
                    st.session_state.build_pool = _reorder_entries(
                        pool, [str(i) for i in pool_event.get("order", [])]
                    )
                elif action == "add_to_team":
                    if len(team) >= team_size:
                        st.toast(f"队伍已满（{team_size} 只）", icon="⚠️")
                    else:
                        source = next((e for e in pool if e["id"] == entry_id), None)
                        if source is None:
                            st.toast("该宝可梦已不在构建池中", icon="⚠️")
                        elif any(t.get("source_id") == entry_id for t in team):
                            st.toast("这只宝可梦已在队伍中", icon="⚠️")
                        else:
                            team.append(
                                {
                                    "id": uuid.uuid4().hex,
                                    "source_id": entry_id,
                                    "pokemon": deepcopy(source["pokemon"]),
                                }
                            )
                            st.toast(f"已将 {title_name(source['pokemon'])} 加入队伍", icon="✅")
                elif action == "edit":
                    source = next((e for e in pool if e["id"] == entry_id), None)
                    if source is None:
                        st.toast("该宝可梦已不在构建池中", icon="⚠️")
                    else:
                        _load_pokemon_for_editing(source["pokemon"])
                        st.session_state["_editing_source"] = ("pool", entry_id)
                        st.toast(f"已载入 {title_name(source['pokemon'])} 进行编辑", icon="✏️")
                elif action == "remove_pool":
                    st.session_state.build_pool = [e for e in pool if e["id"] != entry_id]
                st.session_state[f"_sortable_rev_build_pool_sort"] = (
                    int(st.session_state.get("_sortable_rev_build_pool_sort", 0)) + 1
                )
                st.rerun()

            if not pool:
                st.caption("还没有保存的宝可梦。点击上方「构建宝可梦」开始配置。")

    # --- Active team card ----------------------------------------------------
    with team_col:
        with st.container(border=True):
            st.markdown(f"### ⚔️ 我的队伍 · {len(team)}/{team_size}")
            st.caption("当前出战队伍")
            team_items = [
                _pokemon_sortable_item(
                    entry["pokemon"],
                    entry["id"],
                    actions=[
                        {"key": "edit", "label": "编辑", "cls": ""},
                        {"key": "remove_team", "label": "移出队伍", "cls": "danger"},
                    ],
                )
                for entry in team
            ]
            team_event = render_sortable(team_items, key="player_team_sort")
            if team_event:
                action = team_event.get("action")
                entry_id = str(team_event.get("id") or "")
                if action == "reorder":
                    st.session_state.player_team = _reorder_entries(
                        team, [str(i) for i in team_event.get("order", [])]
                    )
                elif action == "edit":
                    source = next((e for e in team if e["id"] == entry_id), None)
                    if source is None:
                        st.toast("该宝可梦已不在队伍中", icon="⚠️")
                    else:
                        _load_pokemon_for_editing(source["pokemon"])
                        st.session_state["_editing_source"] = ("team", entry_id)
                        st.toast(f"已载入 {title_name(source['pokemon'])} 进行编辑", icon="✏️")
                elif action == "remove_team":
                    st.session_state.player_team = [e for e in team if e["id"] != entry_id]
                st.session_state[f"_sortable_rev_player_team_sort"] = (
                    int(st.session_state.get("_sortable_rev_player_team_sort", 0)) + 1
                )
                st.rerun()

            if not team:
                st.caption("队伍还是空的。从构建池中加入宝可梦开始组建。")
            elif len(team) < team_size:
                st.caption(
                    f"当前 {len(team)} 只，最多可再加 {team_size - len(team)} 只。"
                    "敌方队伍数量将与你相同。"
                )


def _start_team_battle(catalog: Dict, team: List[Dict]) -> None:
    """Build the opponent party (same size as the player's) and enter battle."""
    if not team:
        return

    # Avoid duplicating the player's active species in the opponent party.
    player_species = {entry["pokemon"].name for entry in team}
    opponent_pool = [name for name in catalog["names"] if name not in player_species]
    if not opponent_pool:
        opponent_pool = list(catalog["names"])

    opponent_team: List[Dict] = []
    used_species: List[str] = []
    for _ in team:
        species = random.choice([n for n in opponent_pool if n not in used_species] or opponent_pool)
        used_species.append(species)
        opponent = get_pokemon_details(
            species,
            randomize_ivs=True,
            nature_style="neutral",
            pokemon_profile=catalog["pokemon"][species],
            move_catalog=catalog["moves"],
        )
        if opponent is None:
            continue
        opponent_team.append({"id": uuid.uuid4().hex, "pokemon": opponent})

    if not opponent_team:
        st.error("无法生成敌对队伍，请重新加载图鉴缓存后再试。")
        return

    # Reset any in-battle mutation left over from a previous battle so the same
    # party can be reused with full PP and a clean status.
    player_team = [
        {"id": entry["id"], "source_id": entry.get("source_id"),
         "pokemon": reset_for_battle(entry["pokemon"])}
        for entry in st.session_state.player_team
    ]

    player_active = player_team[0]["pokemon"]
    opponent_active = opponent_team[0]["pokemon"]

    # Hand the full battle lifecycle over to BattleSession. The UI keeps only a
    # reference and a mirrored view for rendering; all rules live in the session
    # (and, beneath it, the existing engine).
    session = BattleSession(
        player_team,
        opponent_team,
        mode=st.session_state.get("battle_mode", "normal"),
        metronome_catalog=catalog.get("moves"),
    )
    session.initialize()
    st.session_state.battle_session = session

    st.session_state.player_team = session.player_team
    st.session_state.opponent_team = session.opponent_team
    st.session_state.player_team_hps = session.player_team_hps
    st.session_state.opponent_team_hps = session.opponent_team_hps
    st.session_state.player = player_active
    st.session_state.opponent = opponent_active
    st.session_state["battle_selected_move"] = player_active.moves[0].name
    st.session_state.battle_state = session.state
    st.session_state.battle_log = session.battle_log
    st.session_state.battle_log_turns = session.battle_log_turns
    st.session_state.last_turn_summary = session.last_turn_summary
    st.session_state.presentation = None
    st.session_state.pending_player_switch = False
    st.session_state.battle_interaction_mode = "main"
    st.session_state.screen = "battle"
    st.session_state["_sprite_gallery_names"] = (
        player_active.name.lower(),
        opponent_active.name.lower(),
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
            if current_view == "构建宝可梦":
                _clear_editing_state()
            st.session_state["init_view"] = (
                "开始对战" if current_view == "宝可梦图鉴" else "宝可梦图鉴"
            )
            st.rerun()

    view = st.session_state.get("init_view", "开始对战")
    if view == "宝可梦图鉴":
        _render_pokedex(catalog)
    elif view == "构建宝可梦":
        _render_pokemon_editor(catalog)
    else:
        _render_team_composer(catalog)
