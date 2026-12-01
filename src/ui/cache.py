"""Persistent Pokédex and image data caches used by the Streamlit UI.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

import streamlit as st

from src.api import POKEAPI_BASE_URL, load_pokedex_catalog


@st.cache_data(show_spinner=False, persist="disk")
def cached_pokedex_catalog(
    limit: int = 151,
    base_url: str = POKEAPI_BASE_URL,
    cache_version: int = 8,
) -> dict:
    """Load Pokédex profiles and indexed move details once, then persist them.

    The explicit cache version makes it possible to invalidate this snapshot
    when the normalized data shape changes.
    """
    del cache_version  # Included in Streamlit's cache key, not the loader.
    catalog = load_pokedex_catalog(limit=limit, base_url=base_url)
    if not catalog["names"]:
        raise ConnectionError(f"No Pokémon data returned by {base_url}.")
    return catalog


@st.cache_resource(show_spinner=False)
def get_pokedex_catalog(
    limit: int = 151,
    base_url: str = POKEAPI_BASE_URL,
    cache_version: int = 8,
) -> dict:
    """Keep one shared in-memory copy after the persistent cache is read."""
    catalog = cached_pokedex_catalog(
        limit=limit,
        base_url=base_url,
        cache_version=cache_version,
    )
    if not catalog["names"]:
        raise ConnectionError(f"No Pokémon data returned by {base_url}.")
    return catalog
