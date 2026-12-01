"""
Battle event recording and presentation timing (independent of Streamlit).

This module is the *observation* layer for the normal-speed battle presentation
mode. The battle engine (``src/battle.py``) and effect helpers
(``src/effects.py``) call ``_record`` / ``record_stat_change`` / ... as a
side-channel while they run. When no recorder is active those calls are no-ops,
so the fast battle path is completely unaffected.

Design goals:

* The recorder is purely observational — it must never mutate battle state, so
  a battle resolved with recording enabled produces exactly the same final state
  as one resolved without it.
* Every event carries a full *presentation snapshot* (both sides' current HP,
  stat stages, status condition, active species name and sprite) captured at the
  moment the event is recorded. The final event therefore already equals the
  authoritative end-of-turn state, which guarantees the animated view converges
  on the true state without any post-hoc reconstruction.


AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from __future__ import annotations

import contextvars
from copy import deepcopy
from dataclasses import dataclass, field, fields as dataclass_fields
from typing import Dict, List, Optional

# ---------------------------------------------------------------------------
# Event type constants
# ---------------------------------------------------------------------------
MOVE_START = "move_start"
MOVE_HIT = "move_hit"
MOVE_MISS = "move_miss"
MOVE_FAILED = "move_failed"
DAMAGE = "damage"
HEAL = "heal"
STAT_CHANGE = "stat_change"
STATUS_APPLY = "status_apply"
STATUS_DAMAGE = "status_damage"
SWITCH_OUT = "switch_out"
SWITCH_IN = "switch_in"
FAINT = "faint"
WEATHER_CHANGE = "weather_change"
FIELD_CHANGE = "field_change"
ITEM_EFFECT = "item_effect"
TURN_END = "turn_end"
BATTLE_END = "battle_end"


@dataclass
class BattleEvent:
    """A single ordered step of a resolved turn, plus its display snapshot."""

    type: str
    # "player" / "opponent" / None
    actor: Optional[str] = None
    target: Optional[str] = None
    move: Optional[str] = None
    amount: Optional[int] = None  # HP delta: positive damage, positive heal
    stat: Optional[str] = None
    delta: Optional[int] = None
    status: Optional[str] = None
    text: str = ""

    # --- Presentation snapshot (captured at record time) --------------------
    hp_player: Optional[int] = None
    hp_opponent: Optional[int] = None
    max_hp_player: Optional[int] = None
    max_hp_opponent: Optional[int] = None
    name_player: Optional[str] = None
    name_opponent: Optional[str] = None
    species_player: Optional[str] = None  # sprite key (transformed form aware)
    species_opponent: Optional[str] = None
    stat_player: Optional[Dict[str, int]] = None
    stat_opponent: Optional[Dict[str, int]] = None
    status_player: Optional[str] = None
    status_opponent: Optional[str] = None
    volatile_status_player: Optional[Dict[str, int]] = None
    volatile_status_opponent: Optional[Dict[str, int]] = None
    substitute_hp_player: Optional[int] = None
    substitute_hp_opponent: Optional[int] = None

    # --- Global ordering (stamped by BattleSession, not the recorder) ------
    # ``sequence`` is a monotonically increasing, battle-wide event index so a
    # whole battle's events can be replayed in order and fetched incrementally.
    # ``turn`` is the turn number the event belongs to (0 = opening events).
    sequence: int = 0
    turn: int = 0

    def to_dict(self) -> dict:
        """Return a JSON-serializable representation of this event.

        Every field is a plain str/int/dict, so the result can be passed
        directly to ``json.dumps`` and consumed by an HTTP client.
        """
        return {f.name: getattr(self, f.name) for f in dataclass_fields(self)}

    @classmethod
    def from_dict(cls, data: dict) -> "BattleEvent":
        """Rebuild an event from ``to_dict`` output (unknown keys ignored)."""
        known = {f.name for f in dataclass_fields(cls)}
        return cls(**{k: v for k, v in data.items() if k in known})


class BattleEventRecorder:
    """Collects ordered battle events with live presentation snapshots.

    ``player`` / ``opponent`` are the *live* ``PokemonBattleData`` objects that
    the engine mutates in place. The recorder identifies a Pokémon's side by
    object identity, which stays valid across in-place switches (``_switch_active``
    overwrites fields on the same object rather than replacing it).
    """

    def __init__(self, player, opponent, hp_player: int, hp_opponent: int):
        """Record the two live Pokémon and their starting HP."""
        self._player = player
        self._opponent = opponent
        self._side = {id(player): "player", id(opponent): "opponent"}
        self._hp = {"player": int(hp_player), "opponent": int(hp_opponent)}
        self.events: List[BattleEvent] = []

    # -- helpers -------------------------------------------------------------
    def side_of(self, obj) -> Optional[str]:
        """Return ``"player"`` / ``"opponent"`` for a live object, or None."""
        if obj is None:
            return None
        return self._side.get(id(obj))

    def remap(self, player=None, opponent=None) -> None:
        """Update the active Pokémon references after a knockout switch-in.

        A knocked-out active Pokémon is replaced by a *different* object from
        the party (unlike in-place switches such as U-turn / Roar), so the
        recorder's identity mapping must be re-pointed at the new active object.
        """
        if player is not None:
            self._side.pop(id(self._player), None)
            self._player = player
            self._side[id(player)] = "player"
        if opponent is not None:
            self._side.pop(id(self._opponent), None)
            self._opponent = opponent
            self._side[id(opponent)] = "opponent"

    def hp_of(self, side: str) -> int:
        """Return the recorded HP for a side."""
        return self._hp.get(side, 0)

    # -- recording -----------------------------------------------------------
    def record(
        self,
        type: str,
        *,
        actor: Optional[str] = None,
        target: Optional[str] = None,
        move: Optional[str] = None,
        amount: Optional[int] = None,
        stat: Optional[str] = None,
        delta: Optional[int] = None,
        status: Optional[str] = None,
        text: str = "",
        hp_updates: Optional[Dict[str, int]] = None,
    ) -> BattleEvent:
        """Append an event snapshot capturing both Pokémon's live state."""
        if hp_updates:
            for side, hp in hp_updates.items():
                self._hp[side] = int(hp)
        event = BattleEvent(
            type=type,
            actor=actor,
            target=target,
            move=move,
            amount=amount,
            stat=stat,
            delta=delta,
            status=status,
            text=text,
            hp_player=self._hp["player"],
            hp_opponent=self._hp["opponent"],
            max_hp_player=self._player.max_hp,
            max_hp_opponent=self._opponent.max_hp,
            name_player=self._player.name,
            name_opponent=self._opponent.name,
            species_player=self._species_key(self._player),
            species_opponent=self._species_key(self._opponent),
            stat_player=deepcopy(self._player.stat_stages),
            stat_opponent=deepcopy(self._opponent.stat_stages),
            status_player=self._player.status,
            status_opponent=self._opponent.status,
            volatile_status_player=deepcopy(self._player.volatile_statuses),
            volatile_status_opponent=deepcopy(self._opponent.volatile_statuses),
            substitute_hp_player=self._player.substitute_hp,
            substitute_hp_opponent=self._opponent.substitute_hp,
        )
        self.events.append(event)
        return event

    def finalize(
        self,
        type: str,
        *,
        text: str = "",
        hp_player: Optional[int] = None,
        hp_opponent: Optional[int] = None,
    ) -> BattleEvent:
        """Record a closing event, optionally snapping HP to the authoritative value."""
        updates = {}
        if hp_player is not None:
            updates["player"] = hp_player
        if hp_opponent is not None:
            updates["opponent"] = hp_opponent
        return self.record(type, text=text, hp_updates=updates)

    @staticmethod
    def _species_key(pokemon) -> str:
        """Return the species key (post-Transform name) for an event snapshot."""
        return (pokemon.transformed_into or pokemon.name).lower()


# ---------------------------------------------------------------------------
# Active recorder (context-scoped so concurrent battles stay isolated)
# ---------------------------------------------------------------------------
# The active recorder is stored in a context variable rather than a module
# global. ``begin_recording`` / ``stop_recording`` keep their original
# signatures for backward compatibility, but a recorder only lives for the
# current execution scope, so one BattleSession's events can never leak into
# another (even in a threaded FastAPI server).
_active_recorder: contextvars.ContextVar[Optional[BattleEventRecorder]] = (
    contextvars.ContextVar("battle_event_recorder", default=None)
)


def begin_recording(player, opponent, hp_player: int, hp_opponent: int) -> BattleEventRecorder:
    """Enable event recording for the upcoming engine execution."""
    recorder = BattleEventRecorder(player, opponent, hp_player, hp_opponent)
    _active_recorder.set(recorder)
    return recorder


def stop_recording() -> List[BattleEvent]:
    """Stop recording and return the collected events."""
    recorder = _active_recorder.get()
    _active_recorder.set(None)
    return list(recorder.events) if recorder else []


def active_recorder() -> Optional[BattleEventRecorder]:
    """Return the recorder active in the current context, or None."""
    return _active_recorder.get()


def _record(type: str, **fields) -> None:
    """Record an event if a recorder is active (no-op otherwise)."""
    recorder = _active_recorder.get()
    if recorder is not None:
        recorder.record(type, **fields)


def _side_of(obj) -> Optional[str]:
    """Resolve an object's side via the active recorder."""
    recorder = _active_recorder.get()
    if recorder is None or obj is None:
        return None
    return recorder.side_of(obj)


def record_stat_change(target_obj, stat: str, delta: int) -> None:
    """Record a stat-stage change on ``target_obj`` (identity-resolved side)."""
    side = _side_of(target_obj)
    if side is None:
        return
    _record(STAT_CHANGE, actor=side, target=side, stat=stat, delta=delta)


def record_status_apply(target_obj, status: str) -> None:
    """Record that ``target_obj`` gained a status condition / volatile ailment."""
    side = _side_of(target_obj)
    if side is None:
        return
    _record(STATUS_APPLY, actor=side, target=side, status=status)


def record_status_damage(target_obj, amount: int, new_hp: int, status: str = "") -> None:
    """Record residual/status damage with the target's post-damage HP."""
    side = _side_of(target_obj)
    if side is None:
        return
    _record(
        STATUS_DAMAGE,
        actor=side,
        target=side,
        amount=amount,
        status=status or (getattr(target_obj, "status", None) or ""),
        hp_updates={side: new_hp},
    )


# ---------------------------------------------------------------------------
# Presentation timing (pure functions, unit-testable)
# ---------------------------------------------------------------------------
EVENT_DURATIONS: Dict[str, float] = {
    MOVE_START: 0.6,
    MOVE_HIT: 0.4,
    MOVE_MISS: 0.5,
    MOVE_FAILED: 0.5,
    DAMAGE: 0.7,
    HEAL: 0.6,
    STAT_CHANGE: 0.6,
    STATUS_APPLY: 0.7,
    STATUS_DAMAGE: 0.6,
    SWITCH_OUT: 0.5,
    SWITCH_IN: 0.8,
    FAINT: 1.1,
    TURN_END: 0.5,
    BATTLE_END: 1.2,
    WEATHER_CHANGE: 0.6,
    FIELD_CHANGE: 0.6,
    ITEM_EFFECT: 0.6,
}


def event_duration(event: BattleEvent, speed: float = 1.0) -> float:
    """Return the display duration of one event at the given playback speed."""
    return EVENT_DURATIONS.get(event.type, 0.5) / max(0.25, float(speed))


def cumulative_times(events: List[BattleEvent], speed: float = 1.0) -> List[float]:
    """Return the cumulative end-time of each event in seconds."""
    times: List[float] = []
    acc = 0.0
    for event in events:
        acc += event_duration(event, speed)
        times.append(acc)
    return times


def advance_index(events: List[BattleEvent], elapsed: float, speed: float = 1.0) -> int:
    """Return the index of the event visible after ``elapsed`` seconds."""
    if not events:
        return 0
    times = cumulative_times(events, speed)
    index = 0
    for i, t in enumerate(times):
        if elapsed >= t:
            index = i
        else:
            break
    return index


def is_finished(index: int, events: List[BattleEvent]) -> bool:
    """Return True when ``index`` has reached the final event."""
    return not events or index >= len(events) - 1
