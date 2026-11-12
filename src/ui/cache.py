"""Cached data access used by the Streamlit UI."""

import streamlit as st

from src.api import get_pokemon_details


@st.cache_data(show_spinner=False, ttl=3600)
def cached_pokemon_preview(name: str):
    """Cache a stable level-50 preview for the selected Pokémon."""
    return get_pokemon_details(
        name,
        randomize_ivs=False,
        nature_style="neutral",
        level=50,
    )
