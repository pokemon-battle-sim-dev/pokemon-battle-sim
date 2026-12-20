"""DTO converters: turn live ``BattleSession`` objects into JSON-safe dicts.

Everything here is a pure mapping layer. It reads authoritative state from
``BattleSession`` and never mutates it, and it never computes battle values on
its own.

"""

from __future__ import annotations

from typing import Dict, List, Optional

from src.session import BattleSession, TurnResult


def _move_dict(move) -> dict:
    """Map a ``Move`` to its frontend-friendly dict."""
    return {
        "name": move.name,
        "current_pp": move.current_pp,
        "pp": move.pp,
        "move_type": move.move_type,
        "power": move.power,
        "accuracy": move.accuracy,
        "damage_class": move.damage_class,
        "effect_chance": move.effect_chance,
        "effect_entries": list(move.effect_entries or []),
        "priority": move.priority,
        "ailment": move.ailment,
        "ailment_chance": move.ailment_chance,
        "stat_changes": dict(move.stat_changes or {}),
    }


def pokemon_dict(entry: Dict) -> dict:
    """Map one team entry ``{"id", "pokemon"}`` to a frontend-friendly dict."""
    pokemon = entry["pokemon"]
    return {
        "id": entry.get("id"),
        "name": pokemon.name,
        # The sprite/display key must reflect a post-Transform form (Ditto ->
        # target species) while ``name`` keeps the original identity.
        "species": pokemon.transformed_into or pokemon.name,
        "transformed_into": pokemon.transformed_into,
        "level": pokemon.level,
        "ability": pokemon.ability,
        "current_hp": pokemon.current_hp,
        "max_hp": pokemon.max_hp,
        "fainted": pokemon.current_hp <= 0,
        "status": pokemon.status,
        "types": list(pokemon.types),
        "stat_stages": dict(pokemon.stat_stages),
        "substitute_hp": pokemon.substitute_hp,
        "volatile_statuses": dict(pokemon.volatile_statuses),
        "moves": [_move_dict(m) for m in pokemon.moves],
    }


def team_dict(team: List[Dict]) -> List[dict]:
    """Map a whole team to a list of frontend-friendly dicts."""
    return [pokemon_dict(entry) for entry in team]


def _environment_dict(pokemon) -> dict:
    """Extract the shared battle environment (weather/terrain/field effects).

    ``battle_effects`` is typed ``Dict[str, object]``; only JSON-safe scalar
    values and nested dicts of scalars are passed through so the API response
    always stays JSON-serializable.
    """
    effects = getattr(pokemon, "battle_effects", None) or {}
    out: Dict[str, object] = {}
    for key, value in effects.items():
        if isinstance(value, dict):
            out[key] = {
                k: v
                for k, v in value.items()
                if isinstance(v, (str, int, float, bool)) or v is None
            }
        elif isinstance(value, (str, int, float, bool)) or value is None:
            out[key] = value
    return out


def session_state_dict(
    battle_id: str, session: BattleSession, seat: Optional[str] = None
) -> dict:
    """Build the full battle-state DTO from a live session.

    ``seat`` is the requesting PvP seat (``"player"`` = host, ``"opponent"`` =
    guest); when omitted or ``None`` the legacy canonical-player view is used.
    """
    state = session.state
    is_pvp = getattr(session, "is_pvp", False)
    if is_pvp and seat in ("player", "opponent"):
        actions = session.get_pvp_available_actions(seat)
    else:
        actions = session.get_available_actions()
    player_idx = state.player_idx if state is not None else 0
    opponent_idx = state.opponent_idx if state is not None else 0
    return {
        "battle_id": battle_id,
        "status": session.status.value,
        "mode": session.mode,
        "turn_count": state.turn_count if state is not None else 0,
        "winner": state.winner if state is not None else None,
        "player_idx": player_idx,
        "opponent_idx": opponent_idx,
        "needs_switch": actions["needs_switch"],
        "available_actions": actions,
        "environment": _environment_dict(session.player_team[player_idx]["pokemon"]),
        "player_team": team_dict(session.player_team),
        "opponent_team": team_dict(session.opponent_team),
        "player_active": pokemon_dict(session.player_team[player_idx]),
        "opponent_active": pokemon_dict(session.opponent_team[opponent_idx]),
        "battle_type": "pvp" if is_pvp else "ai",
        "pending_sides": session.pvp_pending_sides() if is_pvp else [],
        "owed_sides": session.pvp_owed_sides() if is_pvp else [],
    }


def turn_result_dict(result: TurnResult) -> dict:
    """Map a ``TurnResult`` to its JSON form (events via ``event.to_dict()``)."""
    return {
        "turn": result.turn,
        "logs": list(result.logs),
        "events": [e.to_dict() for e in result.events],
        "winner": result.winner,
        "needs_switch": result.needs_switch,
        "status": result.status.value,
    }
