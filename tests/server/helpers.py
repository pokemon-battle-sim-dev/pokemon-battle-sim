"""Shared helpers for the ``tests/server`` API test suite."""

from __future__ import annotations

from fastapi.testclient import TestClient

from src.models import Move, PokemonBattleData, Stats
from src.server.app import create_app


def make_move(name="tackle", *, power=40, damage_class="physical",
              move_type="normal", pp=20):
    return Move(name=name, power=power, accuracy=100, pp=pp, current_pp=pp,
                move_type=move_type, damage_class=damage_class, effect_chance=None)


def make_pokemon(name, *, hp=300, ability="none", types=None, moves=None, speed=100):
    return PokemonBattleData(
        name=name, level=50, types=types or ["normal"], ability=ability,
        stats=Stats(hp=hp, attack=100, defense=100, sp_attack=100,
                    sp_defense=100, speed=speed),
        max_hp=hp, current_hp=hp,
        moves=moves if moves is not None else [make_move()],
    )


def team_to_json(team):
    """Convert ``[{"id", "pokemon": PokemonBattleData}]`` to a JSON request body."""
    return [{"id": entry.get("id"), "pokemon": entry["pokemon"].to_dict()}
            for entry in team]


def default_player_team(hp=300, reserve_hp=250):
    return [
        {"id": "p1", "pokemon": make_pokemon(
            "bulbasaur", hp=hp,
            moves=[make_move("tackle", power=40), make_move("splash", power=0, damage_class="status")])},
        {"id": "p2", "pokemon": make_pokemon("pikachu", hp=reserve_hp)},
    ]


def default_opponent_team(hp=300, speed=100):
    return [
        {"id": "o1", "pokemon": make_pokemon(
            "charmander", hp=hp, speed=speed,
            moves=[make_move("splash", power=0, damage_class="status")])},
    ]


def default_battle_payload(mode="fast"):
    return {
        "player_team": team_to_json(default_player_team()),
        "opponent_team": team_to_json(default_opponent_team()),
        "mode": mode,
    }


def make_client():
    """Return a TestClient around a fresh, isolated app."""
    return TestClient(create_app())
