"""Pokémon selection and preview screen."""

import random
from typing import List

import streamlit as st

from src.api import get_pokemon_choices, get_pokemon_details
from src.models import BattleState
from src.ui.cache import cached_pokemon_preview
from src.ui.sprites import render_sprite_gallery


def _choose_random_opponent(exclude_name: str, all_choices: List[str]) -> str:
    """Choose a random opponent different from the player's Pokémon."""
    candidates = [name for name in all_choices if name != exclude_name]
    if not candidates:
        raise ValueError("At least two Pokémon are required to start a battle.")
    return random.choice(candidates)


def render_init_screen() -> None:
    """Render Pokémon selection, preview, and battle initialization."""
    st.title("🎮 Pokémon Battle Simulator (v4)")
    st.write("Build your Pokémon and battle a random opponent fetched live from PokéAPI.")

    with st.spinner("Fetching Pokémon list from PokéAPI..."):
        choices = get_pokemon_choices(limit=151)

    if not choices:
        st.error("Failed to load Pokémon data from the local PokéAPI. Please try again.")
        return

    col1, col2 = st.columns([1, 1])

    with col1:
        default_index = min(24, len(choices) - 1)
        player_species = st.selectbox(
            "Choose your Pokémon species",
            choices,
            index=default_index,
        )
        randomize_ivs = st.checkbox(
            "Randomize IV-style stat variation (+/-10%)",
            value=True,
        )
        nature_style = st.selectbox(
            "Nature-like preference",
            options=[
                "neutral",
                "offense (+Atk, -Def)",
                "defense (+Def, -SpA)",
                "speed (+Spe, -SpD)",
                "special (+SpA, -Atk)",
            ],
            index=0,
        )

    with col2:
        st.subheader("Preview")
        with st.spinner("Loading selected Pokémon preview..."):
            preview = cached_pokemon_preview(player_species)

        if preview is None:
            st.warning("Could not load preview.")
        else:
            # Update the fragment's live input before rendering it.
            st.session_state["_sprite_gallery_names"] = (player_species.lower(),)
            render_sprite_gallery()

            st.caption(
                f"Types: {', '.join(type_name.title() for type_name in preview.types)} | "
                f"Ability: {preview.ability.title()} | Lv.{preview.level}"
            )

            st.markdown("#### Moves Preview")
            for move in preview.moves:
                st.markdown(
                    f"**{move.name.replace('-', ' ').title()}** "
                    f"(Type: {move.move_type.title()}, Class: {move.damage_class.title()}, "
                    f"Power: {move.power}, Acc: {move.accuracy}, "
                    f"PP: {move.current_pp}/{move.pp})"
                )

                if move.effect_entries:
                    st.caption(f"Effect: {move.effect_entries[0]}")
                else:
                    st.caption("Effect: No effect text available.")

                if move.stat_changes:
                    change_text = ", ".join(
                        f"{key} {value:+d}"
                        for key, value in move.stat_changes.items()
                    )
                    st.caption(f"Stat changes: {change_text}")

                if move.ailment and move.ailment not in {"none", "unknown"}:
                    chance = move.ailment_chance or 0
                    st.caption(f"Ailment: {move.ailment} ({chance}%)")

                st.markdown("---")

    if st.button("Start Battle", type="primary"):
        with st.spinner("Loading battle data from local PokéAPI..."):
            player = get_pokemon_details(
                player_species,
                randomize_ivs=randomize_ivs,
                nature_style=nature_style,
            )
            if player is None:
                st.error("Could not load your Pokémon. Try another species.")
                return

            opponent_species = _choose_random_opponent(player_species, choices)
            opponent = get_pokemon_details(
                opponent_species,
                randomize_ivs=True,
                nature_style="neutral",
            )
            if opponent is None:
                st.error("Could not load opponent Pokémon. Please try again.")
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
