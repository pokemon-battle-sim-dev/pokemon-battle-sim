"""Reusable Streamlit UI components.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

import html
import streamlit as st

from src.effects import ailment_application_chance
from src.models import Move, PokemonBattleData, title_name


STATUS_META = {
    "burn": ("灼伤", "🔥", "#e8853b"),
    "poison": ("中毒", "☠️", "#9a62b3"),
    "badly-poison": ("剧毒", "☠️", "#9a62b3"),
    "paralysis": ("麻痹", "⚡", "#d6a91d"),
    "sleep": ("睡眠", "💤", "#8a8f98"),
    "freeze": ("冰冻", "❄️", "#56aeb2"),
}

# Shared Pokémon type color palette (used for move type chips and tooltips).
MOVE_TYPE_COLORS = {
    "normal": "#8a8f98", "fire": "#e8754d", "water": "#4f8edb",
    "electric": "#d6a91d", "grass": "#55a66b", "ice": "#56aeb2",
    "fighting": "#c45151", "poison": "#9a62b3", "ground": "#b98b45",
    "flying": "#7387cf", "psychic": "#cf5e89", "bug": "#7b9d38",
    "rock": "#988044", "ghost": "#7564a8", "dragon": "#6256bd",
    "dark": "#5f5e68", "steel": "#7d8a9c", "fairy": "#c875a2",
}


def status_badge(status) -> str:
    """Return an HTML status badge, or an empty string when healthy."""
    if not status:
        return ""
    label, icon, color = STATUS_META.get(status, (status.title(), "", "#8a8f98"))
    return (
        f'<span style="display:inline-block;padding:1px 9px;border-radius:999px;'
        f'background:{color}26;border:1px solid {color}59;color:{color};'
        f'font-size:.72rem;font-weight:700;">{icon} {label}</span>'
    )


# The seven in-battle stat stages, ordered for display (PokéAPI key -> Chinese).
_STAT_STAGE_LABELS = [
    ("attack", "攻击"),
    ("defense", "防御"),
    ("sp_attack", "特攻"),
    ("sp_defense", "特防"),
    ("speed", "速度"),
    ("accuracy", "命中"),
    ("evasion", "闪避"),
]


def stat_stages_html(stages) -> str:
    """Render the seven stat-stage chips as an inline HTML flex row.

    Reads the battle engine's ``stat_stages`` dict directly (range -6..+6).
    Positive stages are green, negative red, and neutral grey. The returned
    string is safe to pass to ``st.markdown(..., unsafe_allow_html=True)``.
    """
    stages = stages or {}
    chips = []
    for key, label in _STAT_STAGE_LABELS:
        stage = int(stages.get(key, 0))
        if stage > 0:
            color = "#22c55e"
            text = f"+{stage}"
        elif stage < 0:
            color = "#ef4444"
            text = str(stage)
        else:
            color = "#64748b"
            text = "±0"
        chips.append(
            f'<span style="display:inline-flex;align-items:center;padding:1px 7px;'
            f'border-radius:6px;background:{color}1f;border:1px solid {color}55;'
            f'color:{color};font-size:.7rem;font-weight:700;line-height:1.45;">'
            f'{label} {text}</span>'
        )
    return (
        '<div style="display:flex;flex-wrap:wrap;gap:3px;margin:.25rem 0 .1rem;">'
        + "".join(chips)
        + "</div>"
    )


def hp_color(current: int, max_hp: int) -> str:
    """Return the HP bar color for the three-tier scale (grey when fainted)."""
    if current <= 0:
        return "#64748b"
    ratio = current / max_hp if max_hp else 0
    if ratio > 0.5:
        return "#22c55e"
    if ratio > 0.2:
        return "#eab308"
    return "#ef4444"


def format_move_label(move: Move) -> str:
    """Create the label displayed in the move-selection widget."""
    return f"{move.name.replace('-', ' ').title()} [PP {move.current_pp}/{move.pp}]"


def render_move_details(move: Move) -> None:
    """Render the selected move's battle properties and effects."""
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
        target = getattr(move, "stat_change_target", None)
        target_label = {"user": "user", "target": "target"}.get(
            target, "by change direction"
        )
        change_text = ", ".join(
            f"{key} {value:+d}" for key, value in move.stat_changes.items()
        )
        st.write(f"- **Stat Changes** ({target_label}): {change_text}")

    if move.ailment and move.ailment not in {"none", "unknown"}:
        ailment_chance = ailment_application_chance(move)
        st.write(f"- **Ailment**: {move.ailment} ({ailment_chance}%)")

    if move.effect_entries:
        st.write("- **Effect text (from PokéAPI)**:")
        for effect in move.effect_entries[:2]:
            st.caption(f"• {effect}")


def hp_bar(current: int, max_hp: int, label: str = "") -> None:
    """Render a Pokémon's colored HP bar (green/yellow/red tiers).

    Falls back to a grey "FAINTED" bar when HP reaches zero. Uses inline HTML
    so the bar color can reflect the remaining HP ratio, which ``st.progress``
    does not support.
    """
    current = max(0, int(current))
    max_hp = max(1, int(max_hp))
    ratio = max(0.0, min(1.0, current / max_hp))
    color = hp_color(current, max_hp)
    fainted = current <= 0
    tier = "FAINTED" if fainted else ""
    label_text = html.escape(label) if label else "HP"
    hp_text = f"{current} / {max_hp}"
    st.markdown(
        f"""
        <div style="margin:.15rem 0 .35rem;font-size:.84rem;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;">
            <span style="font-weight:700;color:#e7edf6;">{label_text}</span>
            <span style="color:#d5dfeb;font-variant-numeric:tabular-nums;font-weight:650;">
              {hp_text}{(' · ' + tier) if tier else ''}
            </span>
          </div>
          <div style="margin-top:4px;height:13px;border-radius:999px;overflow:hidden;
                      background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.08);">
            <div style="height:100%;width:{ratio * 100:.1f}%;background:{color};
                        border-radius:999px;transition:width .35s ease;"></div>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_pokemon_card(
    pokemon: PokemonBattleData,
    current_hp: int,
    role: str,
) -> None:
    """Render the non-image battle information for one Pokémon."""
    identity = title_name(pokemon)
    if pokemon.transformed_into:
        identity += f" → {pokemon.transformed_into.title()}"
    st.markdown(f"#### {role}: {identity} (Lv. {pokemon.level})")
    if pokemon.nickname:
        st.caption(f"物种：{pokemon.name.replace('-', ' ').title()}")
    st.caption(
        f"属性：{' / '.join(type_name.title() for type_name in pokemon.types)} · "
        f"特性：{pokemon.ability.title()}"
    )
    hp_bar(current_hp, pokemon.max_hp, label=title_name(pokemon))

    status_text = pokemon.status if pokemon.status else "healthy"
    stages = pokemon.stat_stages
    stage_text = (
        f"Atk {stages['attack']:+d} | Def {stages['defense']:+d} | "
        f"SpA {stages['sp_attack']:+d} | SpD {stages['sp_defense']:+d} | "
        f"Spe {stages['speed']:+d}"
    )
    st.caption(f"状态：{status_text.title()} · 能力等级：{stage_text}")
