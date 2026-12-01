"""Drag-to-reorder list with optional per-item action buttons.

Streamlit has no native drag-and-drop list widget, so this module ships a tiny
self-contained custom component (``sortable_component/index.html``) that renders
an HTML5 drag-and-drop list and reports events back to Python through the
Streamlit component protocol as a JSON object:

    {"action": "<key>", "id": "<item-id>", "order": ["<id>", ...]}

``action`` is ``"reorder"`` after a drag, or the key of a clicked action button.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Optional, Sequence

import streamlit as st
import streamlit.components.v1 as components

_FRONTEND_DIR = str(Path(__file__).resolve().parent / "sortable_component")


@st.cache_resource
def _sortable_component():
    """Create (and register) the custom component once per session."""
    return components.declare_component("pokemon_sortable", path=_FRONTEND_DIR)


def render_sortable(
    items: Sequence[dict],
    key: str,
    height: Optional[int] = None,
) -> Optional[dict]:
    """Render a drag-to-reorder list and return the emitted event.

    ``items`` is a sequence of dicts supporting the keys ``id`` (required),
    ``title``, ``subtitle``, ``sprite`` (image data URI/URL), ``badges`` (a list
    of dicts ``{"label", "color"}``), ``actions`` (a list of dicts
    ``{"key", "label", "cls"}``),     and ``details`` (an optional object rendered
    as a floating hover tooltip: ``{"ability", "nature", "base", "battle",
    "moves"}`` where ``base``/``battle`` are lists of ``{"label", "value"}``
    and ``moves`` is a list of ``{"name", "type", "cls", "power", "accuracy",
    "color"}``).

    Returns a dict ``{"action", "id", "order"}`` after the user drags or clicks
    an action button, otherwise ``None``.
    """
    items = list(items or [])
    if not items:
        return None

    # Each handled event bumps the component key so the previous value is
    # discarded and a fresh interaction can be detected without stale re-firing.
    revision = int(st.session_state.get(f"_sortable_rev_{key}", 0))
    component_key = f"{key}_{revision}"

    component = _sortable_component()
    result = component(items=items, key=component_key, default=None)

    if not result:
        return None
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except json.JSONDecodeError:
            return None
    if not isinstance(result, dict):
        return None

    order = result.get("order")
    if isinstance(order, list):
        result["order"] = [str(item_id) for item_id in order]
    return result
