"""HTTP contract tests for the Battle Tower API (S4).

Each test builds a fresh app against tmp SQLite files and a small hermetic
Pokédex catalog (the golden-vector fixture).  Tower battles are ordinary AI
sessions, so the tests drive them through the existing ``/battles`` routes.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from src.models import Move, PokemonBattleData, Stats
from src.server import tower_db
from src.server.app import create_app
from src.server.auth import decode_token
from src.server.session_manager import BattleSessionManager

VECTOR_PATH = Path(__file__).resolve().parent / "vectors" / "tower_floor1.json"


# ---------------------------------------------------------------------------
# Fixtures / helpers
# ---------------------------------------------------------------------------
def _load_catalog() -> dict:
    raw = json.loads(VECTOR_PATH.read_text(encoding="utf-8"))["catalog"]
    return {
        "names": list(raw["names"]),
        "pokemon": copy.deepcopy(raw["pokemon"]),
        "moves": {name: Move.from_dict(move) for name, move in raw["moves"].items()},
    }


def _setup_client(monkeypatch, tmp_path, *, catalog=True):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    monkeypatch.setenv("PVP_DB_PATH", str(tmp_path / "pvp.db"))
    monkeypatch.setenv("TOWER_DB_PATH", str(tmp_path / "tower.db"))
    client = TestClient(create_app())
    if catalog:
        client.app.state._pokedex_cache = _load_catalog()
    return client


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _register(client, username="ash", password="pikachu123"):
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": username, "password": password, "displayName": username.title()},
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["token"]
    return token, decode_token(token)


def _move(name="tackle", *, power=40, damage_class="physical", move_type="normal", pp=20):
    return Move(
        name=name,
        power=power,
        accuracy=100,
        pp=pp,
        current_pp=pp,
        move_type=move_type,
        damage_class=damage_class,
        effect_chance=None,
    )


def _pokemon(name, *, hp=5000, ability="pressure", types=None, moves=None, speed=300):
    return PokemonBattleData(
        name=name,
        level=50,
        types=types or ["normal"],
        ability=ability,
        stats=Stats(hp=hp, attack=300, defense=200, sp_attack=200, sp_defense=200, speed=speed),
        max_hp=hp,
        current_hp=hp,
        moves=moves if moves is not None else [_move("oblivion-wing", power=400, pp=30)],
    )


def _strong_team():
    return [{"id": "p1", "pokemon": _pokemon("tower-champion").to_dict()}]


def _weak_team():
    return [{
        "id": "p1",
        "pokemon": _pokemon(
            "splash-mon",
            hp=1,
            speed=1,
            moves=[_move("splash", power=0, damage_class="status")],
        ).to_dict(),
    }]


def _start(client, token, team=None):
    resp = client.post(
        "/api/v1/tower/runs",
        json={"team": team if team is not None else _strong_team()},
        headers=_auth(token),
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def _next(client, token, run_id, result, **extra):
    return client.post(
        f"/api/v1/tower/runs/{run_id}/next",
        json={"floorResult": result, **extra},
        headers=_auth(token),
    )


def _active(client, token):
    resp = client.get("/api/v1/tower/runs/active", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    return resp.json()


def _record(client, token):
    resp = client.get("/api/v1/tower/record", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    return resp.json()


def _play(client, battle_id, max_turns=30):
    """Submit move index 0 every turn until the AI battle finishes."""
    last = None
    for _ in range(max_turns):
        state = client.get(f"/api/v1/battles/{battle_id}")
        assert state.status_code == 200, state.text
        last = state.json()
        if last["status"] == "finished":
            return last
        resp = client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})
        assert resp.status_code == 200, resp.text
    raise AssertionError(f"battle {battle_id} did not finish: {last}")


def _force_win(client, battle_id):
    """Mark a live tower session as an authoritative player win (fast tests)."""
    session = client.app.state.manager.get_session(battle_id)
    session.state.winner = "player"
    session.state.turn_count = 1


def _forced_next_win(client, token, run_id, battle_id, floor):
    _force_win(client, battle_id)
    resp = _next(client, token, run_id, "won", floor=floor)
    assert resp.status_code == 200, resp.text
    return resp.json()


# ---------------------------------------------------------------------------
# Config, auth, request validation
# ---------------------------------------------------------------------------
def test_config_is_public_and_lists_floor_bands(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path, catalog=False)
    resp = client.get("/api/v1/tower/config")
    assert resp.status_code == 200
    body = resp.json()
    assert body["maxFloors"] == 10
    assert body["rewardCpPerFloor"] == 20
    assert body["seedVersion"] == 1
    assert body["bonuses"] == {
        "bandFirstClearCp": 50,
        "championFloor": 10,
        "championFirstClearCp": 100,
        "championRepeatClearCp": 25,
    }
    assert body["bands"] == [
        {"floorMin": 1, "floorMax": 2, "teamSize": 3, "aiLevel": "easy", "ivMin": 0.82, "ivMax": 0.90, "rewardCp": 10},
        {"floorMin": 3, "floorMax": 4, "teamSize": 3, "aiLevel": "normal", "ivMin": 0.84, "ivMax": 0.92, "rewardCp": 15},
        {"floorMin": 5, "floorMax": 6, "teamSize": 4, "aiLevel": "hard", "ivMin": 0.88, "ivMax": 0.96, "rewardCp": 20},
        {"floorMin": 7, "floorMax": 8, "teamSize": 4, "aiLevel": "hard", "ivMin": 0.96, "ivMax": 1.02, "rewardCp": 30},
        {"floorMin": 9, "floorMax": 10, "teamSize": 5, "aiLevel": "hard", "ivMin": 0.90, "ivMax": 0.98, "rewardCp": 40},
    ]


def test_tower_run_endpoints_require_authentication(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    assert client.post("/api/v1/tower/runs", json={"team": _strong_team()}).status_code == 401
    assert client.get("/api/v1/tower/runs/active").status_code == 401
    assert client.post("/api/v1/tower/runs/nope/next", json={"floorResult": "won"}).status_code == 401
    assert client.post("/api/v1/tower/runs/nope/retire").status_code == 401
    assert client.get("/api/v1/tower/record").status_code == 401


def test_start_run_validates_team_shape(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    headers = _auth(token)

    # Pydantic-level constraints (empty / too many / missing body field).
    assert client.post("/api/v1/tower/runs", json={"team": []}, headers=headers).status_code == 422
    too_many = [{"id": f"p{i}", "pokemon": _pokemon(f"p{i}").to_dict()} for i in range(7)]
    assert client.post("/api/v1/tower/runs", json={"team": too_many}, headers=headers).status_code == 422
    assert client.post("/api/v1/tower/runs", json={}, headers=headers).status_code == 422
    assert client.post(
        "/api/v1/tower/runs",
        json={"team": [{"id": "x", "pokemon": "not-a-dict"}]},
        headers=headers,
    ).status_code == 422

    # Unbuildable Pokémon data gets the typed envelope and leaves no run behind.
    bad = {"team": [{"id": "x", "pokemon": {"name": "broken", "moves": "oops"}}]}
    resp = client.post("/api/v1/tower/runs", json=bad, headers=headers)
    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "INVALID_TEAM"
    assert _active(client, token) == {"active": False}
    assert _record(client, token)["totalRuns"] == 0


def test_start_run_returns_locked_run_and_floor_one_battle(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, user_id = _register(client)
    team = _strong_team()
    body = _start(client, token, team)

    assert set(body) == {"run", "battle_id", "floor", "opponent_preview"}
    run = body["run"]
    assert run["run_id"] and run["run_seed"]
    assert len(run["run_seed"]) == 32
    assert run["current_floor"] == 1
    assert run["best_floor"] == 0
    assert run["status"] == "active"
    assert run["earned_cp"] == 0
    assert isinstance(run["started_at"], int) and run["started_at"] > 0
    assert body["floor"] == 1
    assert body["opponent_preview"]
    assert len(body["opponent_preview"]) == 3
    for item in body["opponent_preview"]:
        assert set(item) == {"name", "nickname", "level", "types"}
        assert item["level"] == 50
        assert item["types"]

    # The server persisted the run and registered an ordinary AI battle.
    stored = tower_db.get_active_run(user_id)
    assert stored["runId"] == run["run_id"]
    assert stored["team"] == team
    manager = client.app.state.manager
    assert manager.has_session(body["battle_id"])
    session = manager.get_session(body["battle_id"])
    assert session.ai_difficulty == "easy"
    assert session.mode == "normal"

    state = client.get(f"/api/v1/battles/{body['battle_id']}").json()
    assert state["status"] != "finished"
    assert state["player_active"]["name"] == "tower-champion"
    if "opponent_team" in state:
        assert [p["name"] for p in state["opponent_team"]] == [
            item["name"] for item in body["opponent_preview"]
        ]


def test_start_run_retires_previous_active_run(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    first = _start(client, token)
    second = _start(client, token)

    assert first["run"]["run_id"] != second["run"]["run_id"]
    assert tower_db.get_run(first["run"]["run_id"])["status"] == "retired"
    active = _active(client, token)
    assert active["active"] is True
    assert active["run"]["run_id"] == second["run"]["run_id"]
    assert _record(client, token)["totalRuns"] == 2

    stale = _next(client, token, first["run"]["run_id"], "won")
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "RUN_NOT_ACTIVE"
    assert client.post(f"/api/v1/tower/runs/{first['run']['run_id']}/retire", headers=_auth(token)).status_code == 200


def test_start_run_returns_503_when_pokedex_is_not_ready(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path, catalog=False)
    from src.server.routes import pokedex as pokedex_routes

    monkeypatch.setattr(pokedex_routes, "_read_disk_cache", lambda: None)
    token, user_id = _register(client)
    resp = client.post("/api/v1/tower/runs", json={"team": _strong_team()}, headers=_auth(token))
    assert resp.status_code == 503
    assert resp.json()["detail"]["code"] == "POKEDEX_NOT_READY"
    assert tower_db.get_active_run(user_id) is None
    assert _active(client, token) == {"active": False}
    assert _record(client, token)["totalRuns"] == 0


def test_active_resume_uses_live_session_when_catalog_is_unavailable(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    from src.server.routes import pokedex as pokedex_routes

    token, _ = _register(client)
    started = _start(client, token)
    monkeypatch.setattr(pokedex_routes, "_read_disk_cache", lambda: None)
    client.app.state._pokedex_cache = None

    # The floor-1 session is still registered in the manager: resume works.
    active = _active(client, token)
    assert active["active"] is True
    assert active["battle_id"] == started["battle_id"]
    assert active["run"]["run_id"] == started["run"]["run_id"]
    assert client.app.state.manager.has_session(started["battle_id"])


# ---------------------------------------------------------------------------
# Full flow: win climb, top floor, account history
# ---------------------------------------------------------------------------
def test_full_climb_to_top_floor_pays_cp_and_records_history(monkeypatch, tmp_path):
    monkeypatch.setenv("TOWER_MAX_FLOORS", "2")
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    run_id = started["run"]["run_id"]
    first_battle = started["battle_id"]

    state = _play(client, first_battle)
    assert state["status"] == "finished"

    one = _next(client, token, run_id, "won", floor=1)
    assert one.status_code == 200, one.text
    body = one.json()
    assert body["finished"] is False
    assert body["rewardCp"] == 10
    assert body["bonusCp"] == 50
    assert body["totalRewardCp"] == 60
    assert body["milestonesUnlocked"] == ["B1"]
    assert body["run"]["current_floor"] == 2
    assert body["run"]["best_floor"] == 1
    assert body["run"]["earned_cp"] == 60
    assert body["run"]["status"] == "active"
    assert body["next"]["floor"] == 2
    second_battle = body["next"]["battle_id"]
    assert second_battle != first_battle

    active = _active(client, token)
    assert active["active"] is True
    assert active["floor"] == 2
    assert active["battle_id"] == second_battle
    assert active["run"]["current_floor"] == 2
    assert len(active["opponent_preview"]) == 3

    # The second floor's battle is a fresh full-health AI session.
    resumed = client.get(f"/api/v1/battles/{second_battle}").json()
    assert resumed["player_active"]["current_hp"] == 5000
    assert resumed["player_active"]["moves"][0]["current_pp"] == 30
    assert client.app.state.manager.get_session(second_battle).ai_difficulty == "easy"
    assert _play(client, second_battle)["status"] == "finished"

    two = _next(client, token, run_id, "won", floor=2)
    assert two.status_code == 200, two.text
    final = two.json()
    assert final["finished"] is True
    assert final["rewardCp"] == 10
    assert final["bonusCp"] == 0
    assert final["totalRewardCp"] == 10
    assert final["milestonesUnlocked"] == []
    assert final["next"] is None
    assert final["run"]["status"] == "finished"
    assert final["run"]["current_floor"] == 2
    assert final["run"]["best_floor"] == 2
    assert final["run"]["earned_cp"] == 70

    assert _active(client, token) == {"active": False}
    assert _record(client, token) == {
        "bestFloor": 2, "totalWins": 2, "totalRuns": 1, "totalCp": 70,
    }

    history = client.get("/api/v1/account", headers=_auth(token)).json()["battleHistory"]
    assert len(history) == 2
    assert all(item["mode"] == "tower" for item in history)
    assert all(item["winner"] == "player" for item in history)
    assert all(item["aiDifficulty"] == "easy" for item in history)
    assert all(item["playerTeamNames"] == ["tower-champion"] for item in history)
    assert all(len(item["opponentTeamNames"]) == 3 for item in history)
    assert all(item["turnCount"] >= 1 for item in history)

    # A finished run cannot be advanced or retired again beyond idempotence.
    after = _next(client, token, run_id, "won")
    assert after.status_code == 409
    assert after.json()["detail"]["code"] == "RUN_NOT_ACTIVE"
    retired = client.post(f"/api/v1/tower/runs/{run_id}/retire", headers=_auth(token))
    assert retired.status_code == 200
    assert retired.json()["bankedCp"] == 70
    assert retired.json()["run"]["status"] == "finished"


def test_loss_finishes_run_without_cp_or_history(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token, _weak_team())
    run_id = started["run"]["run_id"]

    state = _play(client, started["battle_id"])
    assert state["status"] == "finished"

    resp = _next(client, token, run_id, "lost")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["finished"] is True
    assert body["rewardCp"] == 0
    assert body["bonusCp"] == 0
    assert body["totalRewardCp"] == 0
    assert body["milestonesUnlocked"] == []
    assert body["next"] is None
    assert body["run"]["status"] == "finished"
    assert body["run"]["best_floor"] == 0
    assert body["run"]["earned_cp"] == 0
    assert _active(client, token) == {"active": False}
    assert _record(client, token) == {
        "bestFloor": 0, "totalWins": 0, "totalRuns": 1, "totalCp": 0,
    }
    history = client.get("/api/v1/account", headers=_auth(token)).json()["battleHistory"]
    assert history == []


def test_mid_climb_loss_keeps_earned_cp_and_best_floor(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    run_id = started["run"]["run_id"]
    assert _play(client, started["battle_id"])["status"] == "finished"
    first = _next(client, token, run_id, "won")
    assert first.status_code == 200

    # Replace the live session with a hopeless one (same team name/count would
    # not match the lock; use the legitimate way: finish and lose fairly is
    # simulated by making the player's active Pokémon faint inside the session).
    second_battle = first.json()["next"]["battle_id"]
    session = client.app.state.manager.get_session(second_battle)
    for mon in session.player_team:
        mon["pokemon"].current_hp = 0
    session.state.winner = "opponent"
    session.state.turn_count = 3

    lost = _next(client, token, run_id, "lost")
    assert lost.status_code == 200, lost.text
    body = lost.json()
    assert body["finished"] is True
    assert body["rewardCp"] == 0
    assert body["run"]["status"] == "finished"
    assert body["run"]["best_floor"] == 1
    assert body["run"]["earned_cp"] == 60
    assert _record(client, token) == {
        "bestFloor": 1, "totalWins": 1, "totalRuns": 1, "totalCp": 60,
    }
    history = client.get("/api/v1/account", headers=_auth(token)).json()["battleHistory"]
    assert len(history) == 1


# ---------------------------------------------------------------------------
# Anti-cheat / validation
# ---------------------------------------------------------------------------
def test_next_rejects_unfinished_battle_and_forged_result(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    run_id = started["run"]["run_id"]

    early = _next(client, token, run_id, "won")
    assert early.status_code == 409
    assert early.json()["detail"]["code"] == "RESULT_MISMATCH"

    assert _play(client, started["battle_id"])["status"] == "finished"
    forged = _next(client, token, run_id, "lost")
    assert forged.status_code == 409
    assert forged.json()["detail"]["code"] == "RESULT_MISMATCH"
    assert tower_db.get_run(run_id)["earnedCp"] == 0
    assert tower_db.get_run(run_id)["currentFloor"] == 1
    assert _record(client, token)["totalWins"] == 0

    # The authoritative win still advances afterwards.
    legit = _next(client, token, run_id, "won")
    assert legit.status_code == 200
    assert legit.json()["run"]["current_floor"] == 2


def test_next_validates_floor_sequence_and_ownership(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client, "ash")
    other_token, _ = _register(client, "misty")
    started = _start(client, token)
    run_id = started["run"]["run_id"]

    assert _play(client, started["battle_id"])["status"] == "finished"

    wrong_floor = _next(client, token, run_id, "won", floor=2)
    assert wrong_floor.status_code == 409
    assert wrong_floor.json()["detail"]["code"] == "INVALID_FLOOR"
    assert tower_db.get_run(run_id)["currentFloor"] == 1
    assert tower_db.get_run(run_id)["earnedCp"] == 0

    foreign = _next(client, other_token, run_id, "won")
    assert foreign.status_code == 404
    assert foreign.json()["detail"]["code"] == "RUN_NOT_FOUND"
    assert client.post(f"/api/v1/tower/runs/{run_id}/retire", headers=_auth(other_token)).status_code == 404
    assert tower_db.get_run(run_id)["status"] == "active"

    missing = _next(client, token, "no-such-run", "won")
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "RUN_NOT_FOUND"
    assert client.post("/api/v1/tower/runs/no-such-run/retire", headers=_auth(token)).status_code == 404


def test_next_rejects_a_team_swap_during_the_run(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    run_id = started["run"]["run_id"]
    battle_id = started["battle_id"]
    session = client.app.state.manager.get_session(battle_id)

    # Tamper with the battle roster and force a winning state directly.
    session.player_team[0]["pokemon"].name = "hacked-mon"
    session.state.winner = "player"
    session.state.turn_count = 1

    blocked = _next(client, token, run_id, "won")
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "TEAM_LOCK_VIOLATION"
    assert tower_db.get_run(run_id)["currentFloor"] == 1
    assert tower_db.get_run(run_id)["earnedCp"] == 0
    assert _record(client, token)["totalCp"] == 0

    # Restoring the locked build lets the legitimate result through.
    session.player_team[0]["pokemon"].name = "tower-champion"
    ok = _next(client, token, run_id, "won")
    assert ok.status_code == 200
    assert ok.json()["rewardCp"] == 10
    assert ok.json()["bonusCp"] == 50
    assert ok.json()["totalRewardCp"] == 60
    assert _record(client, token)["totalCp"] == 60


def test_next_requires_a_winner_not_a_draw(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    session = client.app.state.manager.get_session(started["battle_id"])
    session.state.winner = "draw"
    resp = _next(client, token, started["run"]["run_id"], "won")
    assert resp.status_code == 409
    assert resp.json()["detail"]["code"] == "RESULT_MISMATCH"
    assert _record(client, token)["totalWins"] == 0


# ---------------------------------------------------------------------------
# Resume and retire
# ---------------------------------------------------------------------------
def test_active_run_regenerates_the_same_battle_after_manager_restart(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    run_id = started["run"]["run_id"]
    battle_id = started["battle_id"]

    before = client.get(f"/api/v1/battles/{battle_id}").json()
    old_session = client.app.state.manager.get_session(battle_id)
    old_opponent = [(e["pokemon"].name, e["pokemon"].level) for e in old_session.opponent_team]
    old_player = old_session.player_team[0]["pokemon"].to_dict()

    # Simulate a server restart: a brand-new manager with no sessions.
    client.app.state.manager = BattleSessionManager()
    assert client.app.state.manager.has_session(battle_id) is False

    active = _active(client, token)
    assert active["active"] is True
    assert active["battle_id"] == battle_id
    assert active["floor"] == 1
    assert active["run"]["run_id"] == run_id
    manager = client.app.state.manager
    assert manager.has_session(battle_id)
    new_session = manager.get_session(battle_id)
    assert new_session.ai_difficulty == "easy"
    assert [(e["pokemon"].name, e["pokemon"].level) for e in new_session.opponent_team] == old_opponent
    assert new_session.player_team[0]["pokemon"].to_dict() == old_player
    assert [p["name"] for p in active["opponent_preview"]] == [name for name, _ in old_opponent]
    after = client.get(f"/api/v1/battles/{battle_id}").json()
    assert after["player_active"]["name"] == before["player_active"]["name"]
    assert after["opponent_active"]["name"] == before["opponent_active"]["name"]

    # The regenerated session is fully playable and advances the same run.
    assert _play(client, battle_id)["status"] == "finished"
    advanced = _next(client, token, run_id, "won")
    assert advanced.status_code == 200
    assert advanced.json()["run"]["current_floor"] == 2


def test_retire_banks_earned_cp_and_is_idempotent(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    run_id = started["run"]["run_id"]
    assert _play(client, started["battle_id"])["status"] == "finished"
    won = _next(client, token, run_id, "won")
    assert won.status_code == 200

    resp = client.post(f"/api/v1/tower/runs/{run_id}/retire", headers=_auth(token))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["bankedCp"] == 60
    assert body["run"]["status"] == "retired"
    assert body["run"]["earned_cp"] == 60
    assert body["run"]["best_floor"] == 1
    assert _active(client, token) == {"active": False}
    assert _record(client, token) == {
        "bestFloor": 1, "totalWins": 1, "totalRuns": 1, "totalCp": 60,
    }

    again = client.post(f"/api/v1/tower/runs/{run_id}/retire", headers=_auth(token))
    assert again.status_code == 200
    assert again.json()["bankedCp"] == 60
    assert again.json()["run"]["status"] == "retired"
    assert _record(client, token)["totalCp"] == 60

    blocked = _next(client, token, run_id, "won")
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "RUN_NOT_ACTIVE"


def test_record_is_scoped_per_user(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    ash_token, _ = _register(client, "ash")
    misty_token, _ = _register(client, "misty")
    started = _start(client, ash_token)
    assert _play(client, started["battle_id"])["status"] == "finished"
    assert _next(client, ash_token, started["run"]["run_id"], "won").status_code == 200

    assert _record(client, ash_token)["totalWins"] == 1
    assert _record(client, misty_token) == {
        "bestFloor": 0, "totalWins": 0, "totalRuns": 0, "totalCp": 0,
    }
    assert _active(client, misty_token) == {"active": False}


# ---------------------------------------------------------------------------
# T1.2 band-scaled rewards and one-time bonuses
# ---------------------------------------------------------------------------
def test_full_ten_floor_climb_pays_band_rewards_and_one_time_bonuses(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, user_id = _register(client)

    base_by_floor = [10, 10, 15, 15, 20, 20, 30, 30, 40, 40]
    expected_ai = {
        1: "easy", 2: "easy", 3: "normal", 4: "normal", 5: "hard",
        6: "hard", 7: "hard", 8: "hard", 9: "hard", 10: "hard",
    }
    milestones_by_floor = [
        ["B1"], [], ["B2"], [], ["B3"], [], ["B4"], [], ["B5"], ["CHAMPION"],
    ]
    bonuses_by_floor = [50, 0, 50, 0, 50, 0, 50, 0, 50, 100]

    started = _start(client, token)
    assert started["run"]["earned_cp"] == 0
    run_id = started["run"]["run_id"]
    battle_id = started["battle_id"]
    earned = 0

    for index, floor in enumerate(range(1, 11)):
        assert client.app.state.manager.get_session(battle_id).ai_difficulty == expected_ai[floor]
        body = _forced_next_win(client, token, run_id, battle_id, floor)
        earned += base_by_floor[index] + bonuses_by_floor[index]

        assert body["rewardCp"] == base_by_floor[index]
        assert body["bonusCp"] == bonuses_by_floor[index]
        assert body["totalRewardCp"] == base_by_floor[index] + bonuses_by_floor[index]
        assert body["milestonesUnlocked"] == milestones_by_floor[index]
        assert body["run"]["earned_cp"] == earned
        assert body["run"]["best_floor"] == floor
        assert body["finished"] is (floor == 10)
        if floor < 10:
            assert body["run"]["current_floor"] == floor + 1
            assert body["next"]["floor"] == floor + 1
            assert "rewardCp" not in body["next"]
            battle_id = body["next"]["battle_id"]
        else:
            assert body["next"] is None

    assert earned == 580
    assert _active(client, token) == {"active": False}
    assert _record(client, token) == {
        "bestFloor": 10, "totalWins": 10, "totalRuns": 1, "totalCp": 580,
    }
    stored = tower_db.get_run(run_id)
    assert stored["earnedCp"] == 580
    assert tower_db.get_record(user_id)["milestones"] == [
        "B1", "B2", "B3", "B4", "B5", "CHAMPION",
    ]

    # A second full clear pays the base curve again plus only the repeat
    # Champion bonus; every first-clear bonus stays one-time.
    second = _start(client, token)
    second_run_id = second["run"]["run_id"]
    battle_id = second["battle_id"]
    earned = 0
    for index, floor in enumerate(range(1, 11)):
        body = _forced_next_win(client, token, second_run_id, battle_id, floor)
        bonus = 25 if floor == 10 else 0
        earned += base_by_floor[index] + bonus
        assert body["rewardCp"] == base_by_floor[index]
        assert body["bonusCp"] == bonus
        assert body["totalRewardCp"] == base_by_floor[index] + bonus
        assert body["milestonesUnlocked"] == []
        assert body["run"]["earned_cp"] == earned
        if body["next"] is not None:
            battle_id = body["next"]["battle_id"]

    assert earned == 255
    assert _record(client, token) == {
        "bestFloor": 10, "totalWins": 20, "totalRuns": 2, "totalCp": 835,
    }
    assert _record(client, token)["totalCp"] - stored["earnedCp"] == 255


def test_retired_run_does_not_let_first_clear_bonuses_be_farmed_again(monkeypatch, tmp_path):
    client = _setup_client(monkeypatch, tmp_path)
    token, _ = _register(client)
    started = _start(client, token)
    run_id = started["run"]["run_id"]
    first = _forced_next_win(client, token, run_id, started["battle_id"], 1)
    assert first["totalRewardCp"] == 60
    assert first["run"]["earned_cp"] == 60

    retired = client.post(f"/api/v1/tower/runs/{run_id}/retire", headers=_auth(token))
    assert retired.status_code == 200
    assert retired.json()["bankedCp"] == 60

    second = _start(client, token)
    second_battle = second["battle_id"]
    won = _forced_next_win(client, token, second["run"]["run_id"], second_battle, 1)
    assert won["rewardCp"] == 10
    assert won["bonusCp"] == 0
    assert won["totalRewardCp"] == 10
    assert won["milestonesUnlocked"] == []
    assert won["run"]["earned_cp"] == 10
    record = _record(client, token)
    assert record["bestFloor"] == 1
    assert record["totalCp"] == 70
