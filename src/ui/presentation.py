"""
Presentation controller for the normal-speed battle mode.

This module only manages *playback state* stored in ``st.session_state``. The
actual rendering (arena, event timeline, controls) lives in
``src/ui/screens/battle_screen.py``. Keeping the controller free of rendering
logic makes it straightforward to unit-test.

Playback state (``st.session_state.presentation``) is a dict:

    {
        "events": [BattleEvent, ...],   # the turn's ordered event sequence
        "index": int,                   # currently visible event index
        "status": "playing" | "paused" | "finished",
        "speed": 1.0 | 2.0,
        "start_time": float,            # time.monotonic() at (re)start
        "turn": int,                    # the turn number being played
    }

The index is advanced by comparing wall-clock elapsed time against each event's
cumulative display duration (see ``src/battle_events.advance_index``), so
playback never blocks the UI thread and respects per-event durations and speed.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import time

import streamlit as st

from src.battle_events import advance_index, is_finished


def start_presentation(events, turn: int) -> None:
    """Begin playing a resolved turn's event sequence."""
    st.session_state.presentation = {
        "events": events,
        "index": 0,
        "status": "playing",
        "speed": 1.0,
        "start_time": time.monotonic(),
        "turn": turn,
    }


def _pres():
    """Return the presentation dict from session state."""
    return st.session_state.get("presentation")


def sync_playback(pres) -> None:
    """Advance ``pres["index"]`` to match elapsed wall-clock time (playing only)."""
    if pres is None or pres["status"] != "playing":
        return
    elapsed = time.monotonic() - pres["start_time"]
    pres["index"] = advance_index(pres["events"], elapsed, pres["speed"])
    if is_finished(pres["index"], pres["events"]):
        pres["status"] = "finished"


def pause_playback() -> None:
    """Sync then pause normal-speed playback."""
    pres = _pres()
    if pres and pres["status"] == "playing":
        sync_playback(pres)
        pres["status"] = "paused"


def resume_playback() -> None:
    """Resume paused playback from the current time."""
    pres = _pres()
    if pres and pres["status"] == "paused":
        pres["status"] = "playing"
        pres["start_time"] = time.monotonic()


def set_speed(multiplier: float) -> None:
    """Change playback speed (syncing before applying)."""
    pres = _pres()
    if pres is None:
        return
    sync_playback(pres)
    pres["speed"] = multiplier
    pres["start_time"] = time.monotonic()


def next_event() -> None:
    """Step forward a single event and pause (does not resolve the next turn)."""
    pres = _pres()
    if pres is None:
        return
    pres["status"] = "paused"
    pres["index"] = min(len(pres["events"]) - 1, pres["index"] + 1)
    if is_finished(pres["index"], pres["events"]):
        pres["status"] = "finished"


def skip_turn() -> None:
    """Jump straight to the turn's final state."""
    pres = _pres()
    if pres is None:
        return
    pres["status"] = "finished"
    pres["index"] = len(pres["events"]) - 1


def finish_presentation() -> None:
    """End playback and advance to the result screen or the next turn.

    The authoritative battle state has already been committed when the turn was
    resolved, so this only performs the transition that fast mode does inline.
    """
    state = st.session_state.battle_state
    st.session_state.presentation = None
    st.session_state.battle_interaction_mode = "main"
    if state.winner is not None:
        st.session_state.screen = "result"
    else:
        state.turn_count += 1
        st.session_state.battle_state = state
