"""Reusable Streamlit UI components."""

import streamlit as st

from src.effects import ailment_application_chance
from src.models import Move, PokemonBattleData, title_name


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


def hp_bar(current: int, max_hp: int, label: str) -> None:
    """Render a Pokémon's current HP and progress bar."""
    percentage = max(0.0, min(1.0, current / max_hp if max_hp else 0))
    st.progress(percentage, text=f"{label} HP · {current}/{max_hp}")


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
