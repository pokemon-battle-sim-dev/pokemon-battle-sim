"""PvP Phase 1 API tests: invite-code lobbies, seat ownership, turn gating, persistence."""

from __future__ import annotations

import pytest

from helpers import make_client, make_move, make_pokemon, team_to_json
from src.server.auth import decode_token


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _setup_env(monkeypatch, tmp_path):
    monkeypatch.setenv("ACCOUNT_DB_PATH", str(tmp_path / "accounts.db"))
    monkeypatch.setenv("PVP_DB_PATH", str(tmp_path / "pvp.db"))


def _register(client, username="ash", password="pikachu123"):
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": username, "password": password, "displayName": username.title()},
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["token"]
    return token, decode_token(token)


def _team(prefix="p", hp=300, speed=100, power=40):
    return team_to_json([
        {"id": f"{prefix}1", "pokemon": make_pokemon(
            f"{prefix}mon", hp=hp, speed=speed, moves=[make_move("tackle", power=power)])},
        {"id": f"{prefix}2", "pokemon": make_pokemon(
            f"{prefix}reserve", hp=hp, speed=speed, moves=[make_move("tackle", power=power)])},
    ])


def _create_lobby(client, token, team):
    resp = client.post("/api/v1/pvp/lobbies", json={"team": team}, headers=_auth(token))
    assert resp.status_code == 201, resp.text
    return resp.json()


def _start_battle(client, host_token, guest_token, host_team=None, guest_team=None):
    host_team = host_team if host_team is not None else _team("a")
    guest_team = guest_team if guest_team is not None else _team("b")
    lobby = _create_lobby(client, host_token, host_team)
    resp = client.post(
        f"/api/v1/pvp/lobbies/{lobby['code']}/join",
        json={"team": guest_team},
        headers=_auth(guest_token),
    )
    assert resp.status_code == 200, resp.text
    return lobby, resp.json()


# ---------------------------------------------------------------------------
# Lobby lifecycle and validation
# ---------------------------------------------------------------------------
def test_lobby_create_join_and_auth(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, host_id = _register(client, "ash")
    guest_token, guest_id = _register(client, "misty")
    third_token, _ = _register(client, "brock")
    team = _team("a")

    # Auth required to create, invalid token rejected with the typed envelope.
    assert client.post("/api/v1/pvp/lobbies", json={"team": team}).status_code == 401
    bad = client.post("/api/v1/pvp/lobbies", json={"team": team}, headers=_auth("garbage"))
    assert bad.status_code == 401
    assert bad.json()["detail"]["code"] == "INVALID_TOKEN"

    # Invalid Pokémon data is rejected and no lobby is created.
    invalid_team = [{"id": "x", "pokemon": {"not": "a pokemon"}}]
    resp = client.post("/api/v1/pvp/lobbies", json={"team": invalid_team}, headers=_auth(host_token))
    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "INVALID_TEAM"

    lobby = _create_lobby(client, host_token, team)
    code = lobby["code"]
    assert len(code) == 6 and code == code.upper()
    assert lobby["status"] == "waiting"
    assert lobby["host_user_id"] == host_id
    assert lobby["guest_user_id"] is None and lobby["battle_id"] is None

    # Only the host can read a waiting lobby.
    assert client.get(f"/api/v1/pvp/lobbies/{code}", headers=_auth(host_token)).status_code == 200
    for token in (guest_token, third_token):
        denied = client.get(f"/api/v1/pvp/lobbies/{code}", headers=_auth(token))
        assert denied.status_code == 403
        assert denied.json()["detail"]["code"] == "NOT_A_PARTICIPANT"

    # Unknown code (including for join) -> 404; host cannot join own lobby.
    unknown = client.post("/api/v1/pvp/lobbies/ZZZZZZ/join", json={"team": team}, headers=_auth(guest_token))
    assert unknown.status_code == 404
    assert unknown.json()["detail"]["code"] == "LOBBY_NOT_FOUND"
    own = client.post(f"/api/v1/pvp/lobbies/{code}/join", json={"team": team}, headers=_auth(host_token))
    assert own.status_code == 409
    assert own.json()["detail"]["code"] == "LOBBY_OWN_INVITE"

    # Invalid team on join does not consume the lobby.
    bad_join = client.post(f"/api/v1/pvp/lobbies/{code}/join", json={"team": invalid_team}, headers=_auth(guest_token))
    assert bad_join.status_code == 422
    assert bad_join.json()["detail"]["code"] == "INVALID_TEAM"
    assert client.get(f"/api/v1/pvp/lobbies/{code}", headers=_auth(host_token)).json()["status"] == "waiting"

    # Case-insensitive code; guest joins with their team.
    joined = client.post(
        f"/api/v1/pvp/lobbies/{code.lower()}/join",
        json={"team": _team("b")},
        headers=_auth(guest_token),
    )
    assert joined.status_code == 200, joined.text
    body = joined.json()
    assert body["status"] == "active"
    assert body["host_user_id"] == host_id and body["guest_user_id"] == guest_id
    battle_id = body["battle_id"]
    assert battle_id

    # Duplicate join and any further join -> 409 LOBBY_FULL.
    for token in (third_token, guest_token, host_token):
        dup = client.post(f"/api/v1/pvp/lobbies/{code}/join", json={"team": _team("c")}, headers=_auth(token))
        assert dup.status_code == 409
        assert dup.json()["detail"]["code"] == "LOBBY_FULL"

    # Both participants can poll the active lobby; outsiders still denied.
    for token in (host_token, guest_token):
        polled = client.get(f"/api/v1/pvp/lobbies/{code}", headers=_auth(token))
        assert polled.status_code == 200
        assert polled.json()["battle_id"] == battle_id
    assert client.get(f"/api/v1/pvp/lobbies/{code}", headers=_auth(third_token)).status_code == 403


# ---------------------------------------------------------------------------
# Seat ownership, turn gating and full two-human turn resolution
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "path",
    ["/api/v1/battles/{id}", "/api/v1/battles/{id}/events", "/api/v1/battles/{id}/result"],
)
def test_pvp_read_endpoints_require_participant(monkeypatch, tmp_path, path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")
    third_token, _ = _register(client, "brock")
    _, lobby = _start_battle(client, host_token, guest_token)
    url = path.format(id=lobby["battle_id"])

    assert client.get(url).status_code == 401
    bad = client.get(url, headers=_auth("garbage"))
    assert bad.status_code == 401
    assert bad.json()["detail"]["code"] == "INVALID_TOKEN"
    outsider = client.get(url, headers=_auth(third_token))
    assert outsider.status_code == 403
    assert outsider.json()["detail"]["code"] == "NOT_A_PARTICIPANT"
    for token in (host_token, guest_token):
        assert client.get(url, headers=_auth(token)).status_code == 200


def test_pvp_two_human_turn_requires_both_actions(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")
    third_token, _ = _register(client, "brock")
    team = _team("a")
    _, lobby = _start_battle(client, host_token, guest_token)
    bid = lobby["battle_id"]

    host_state = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert host_state["battle_type"] == "pvp"
    assert host_state["status"] == "waiting_for_action"
    assert host_state["owed_sides"] == ["player", "opponent"]
    assert host_state["pending_sides"] == []
    assert host_state["available_actions"]["move"] is True
    assert host_state["needs_switch"] is False

    # Guest cannot act without the host token's seat, and no token is rejected.
    no_auth = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0})
    assert no_auth.status_code == 401
    outsider = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(third_token))
    assert outsider.status_code == 403

    # Host's action is parked: no events, no turn advance, no AI reply.
    first = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token))
    assert first.status_code == 200, first.text
    first_body = first.json()
    assert first_body["events"] == [] and first_body["logs"] == []
    assert first_body["turn"] == 1
    assert first_body["status"] == "waiting_for_action"
    assert first_body["winner"] is None

    mid = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert mid["turn_count"] == 1
    assert mid["player_active"]["current_hp"] == 300 and mid["opponent_active"]["current_hp"] == 300
    assert mid["pending_sides"] == ["player"] and mid["owed_sides"] == ["opponent"]
    assert mid["available_actions"]["move"] is False
    assert mid["available_actions"]["switch"] is False
    guest_view = client.get(f"/api/v1/battles/{bid}", headers=_auth(guest_token)).json()
    assert guest_view["available_actions"]["move"] is True
    assert guest_view["owed_sides"] == ["opponent"]

    # The same seat cannot submit twice while the other side is owed.
    again = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token))
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "NOT_YOUR_TURN"

    # Guest's action completes the round: both moves execute, turn advances.
    second = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(guest_token))
    assert second.status_code == 200, second.text
    second_body = second.json()
    assert len(second_body["events"]) > 0 and len(second_body["logs"]) > 0
    assert second_body["turn"] == 1
    assert second_body["status"] == "waiting_for_action"
    after = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert after["turn_count"] == 2
    assert after["pending_sides"] == [] and after["owed_sides"] == ["player", "opponent"]
    assert after["available_actions"]["move"] is True

    # Events are visible to both participants and sequence numbers keep growing.
    host_events = client.get(f"/api/v1/battles/{bid}/events", headers=_auth(host_token)).json()
    guest_events = client.get(f"/api/v1/battles/{bid}/events", headers=_auth(guest_token)).json()
    assert host_events == guest_events
    assert host_events["latest_sequence"] == len(host_events["events"]) - 1


def test_pvp_switch_and_forced_substitute_turns(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")

    # Host is slower and fragile: the guest's attack knocks it out in turn 1.
    host_team = _team("a", hp=10, speed=10, power=40)
    guest_team = _team("b", hp=500, speed=200, power=250)
    _, lobby = _start_battle(client, host_token, guest_token, host_team, guest_team)
    bid = lobby["battle_id"]

    assert client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token)).status_code == 200
    ko = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(guest_token))
    assert ko.status_code == 200, ko.text
    ko_body = ko.json()
    assert ko_body["status"] == "waiting_for_switch"
    assert ko_body["needs_switch"] is True

    host_state = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert host_state["status"] == "waiting_for_switch"
    assert host_state["owed_sides"] == ["player"] and host_state["pending_sides"] == []
    assert host_state["available_actions"]["move"] is False
    assert host_state["available_actions"]["switch"] is True
    assert host_state["available_actions"]["needs_switch"] is True
    guest_state = client.get(f"/api/v1/battles/{bid}", headers=_auth(guest_token)).json()
    assert guest_state["owed_sides"] == ["player"]
    assert guest_state["available_actions"]["switch"] is False
    assert guest_state["needs_switch"] is False

    # A move is refused until the host picks a substitute.
    refused = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token))
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "SWITCH_REQUIRED"
    # The guest owes nothing in this phase.
    guest_switch = client.post(f"/api/v1/battles/{bid}/switch", json={"target_index": 1}, headers=_auth(guest_token))
    assert guest_switch.status_code == 409
    assert guest_switch.json()["detail"]["code"] == "NOT_YOUR_TURN"

    # Forced substitute: only the fainted side's own seat may resolve it.
    forced = client.post(f"/api/v1/battles/{bid}/switch", json={"target_index": 1}, headers=_auth(host_token))
    assert forced.status_code == 200, forced.text
    forced_body = forced.json()
    assert forced_body["status"] == "waiting_for_action"
    assert forced_body["needs_switch"] is False
    assert any(e["type"] == "switch_in" and e["actor"] == "player" for e in forced_body["events"])
    after = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert after["turn_count"] == 2
    assert after["player_idx"] == 1
    assert after["owed_sides"] == ["player", "opponent"] and after["pending_sides"] == []

    # The fainted first Pokémon cannot be switched back in.
    back_to_fainted = client.post(f"/api/v1/battles/{bid}/switch", json={"target_index": 0}, headers=_auth(host_token))
    assert back_to_fainted.status_code == 400
    assert back_to_fainted.json()["detail"]["code"] == "INVALID_SWITCH"

    # Regular switch + move round in a fresh battle where both are healthy.
    _, lobby2 = _start_battle(
        client, host_token, guest_token,
        _team("c", hp=500, speed=100, power=40), _team("d", hp=500, speed=200, power=40),
    )
    bid2 = lobby2["battle_id"]
    parked = client.post(f"/api/v1/battles/{bid2}/switch", json={"target_index": 1}, headers=_auth(host_token))
    assert parked.status_code == 200, parked.text
    assert parked.json()["events"] == []
    mid = client.get(f"/api/v1/battles/{bid2}", headers=_auth(guest_token)).json()
    assert mid["pending_sides"] == ["player"] and mid["owed_sides"] == ["opponent"]
    resolved = client.post(f"/api/v1/battles/{bid2}/moves", json={"move_index": 0}, headers=_auth(guest_token))
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["status"] == "waiting_for_action"
    assert resolved.json()["turn"] == 1 and len(resolved.json()["events"]) > 0
    after2 = client.get(f"/api/v1/battles/{bid2}", headers=_auth(host_token)).json()
    assert after2["turn_count"] == 2 and after2["player_idx"] == 1
    assert after2["pending_sides"] == [] and after2["owed_sides"] == ["player", "opponent"]
    assert after2["player_active"]["current_hp"] < 500  # guest's move hit the replacement


# ---------------------------------------------------------------------------
# Persistence / restart restore
# ---------------------------------------------------------------------------
def test_pvp_battle_survives_restart_mid_turn(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client1 = make_client()
    host_token, host_id = _register(client1, "ash")
    guest_token, guest_id = _register(client1, "misty")
    third_token, _ = _register(client1, "brock")
    _, lobby = _start_battle(client1, host_token, guest_token, _team("a", hp=500), _team("b", hp=500))
    bid = lobby["battle_id"]

    # Park the host's action, then "restart" (fresh app over the same DB files).
    assert client1.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token)).status_code == 200

    client2 = make_client()
    assert client2.app.state.manager.list_battle_ids() == []  # lazy hydration

    # Lobby is still readable after restart.
    lobby_after = client2.get(f"/api/v1/pvp/lobbies/{lobby['code']}", headers=_auth(host_token))
    assert lobby_after.status_code == 200 and lobby_after.json()["battle_id"] == bid

    # Seat ownership is restored from SQLite: no token -> 401, outsider -> 403.
    assert client2.get(f"/api/v1/battles/{bid}").status_code == 401
    assert client2.get(f"/api/v1/battles/{bid}", headers=_auth(third_token)).status_code == 403

    restored = client2.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert restored["battle_type"] == "pvp"
    assert restored["pending_sides"] == ["player"] and restored["owed_sides"] == ["opponent"]
    assert restored["turn_count"] == 1
    assert restored["available_actions"]["move"] is False
    restored_guest = client2.get(f"/api/v1/battles/{bid}", headers=_auth(guest_token)).json()
    assert restored_guest["available_actions"]["move"] is True

    # The guest's action after restart completes the parked round; not AI.
    resolved = client2.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(guest_token))
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["status"] == "waiting_for_action" and resolved.json()["events"]
    after = client2.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert after["turn_count"] == 2 and after["pending_sides"] == []

    # Deleting requires a participant and removes the persisted row.
    assert client2.delete(f"/api/v1/battles/{bid}", headers=_auth(third_token)).status_code == 403
    assert client2.delete(f"/api/v1/battles/{bid}", headers=_auth(host_token)).status_code == 204
    client3 = make_client()
    assert client3.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).status_code == 404


def test_pvp_forced_switch_survives_restart(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client1 = make_client()
    host_token, _ = _register(client1, "ash")
    guest_token, _ = _register(client1, "misty")
    _, lobby = _start_battle(
        client1, host_token, guest_token,
        _team("a", hp=10, speed=10, power=40), _team("b", hp=500, speed=200, power=250),
    )
    bid = lobby["battle_id"]
    assert client1.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token)).status_code == 200
    ko = client1.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(guest_token))
    assert ko.json()["status"] == "waiting_for_switch"

    client2 = make_client()
    restored = client2.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert restored["status"] == "waiting_for_switch"
    assert restored["owed_sides"] == ["player"] and restored["available_actions"]["needs_switch"] is True
    forced = client2.post(f"/api/v1/battles/{bid}/switch", json={"target_index": 1}, headers=_auth(host_token))
    assert forced.status_code == 200, forced.text
    assert forced.json()["status"] == "waiting_for_action"
    after = client2.get(f"/api/v1/battles/{bid}", headers=_auth(guest_token)).json()
    assert after["turn_count"] == 2 and after["status"] == "waiting_for_action"
    assert after["player_idx"] == 1 and after["owed_sides"] == ["player", "opponent"]


def test_waiting_lobby_survives_restart(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client1 = make_client()
    host_token, _ = _register(client1, "ash")
    guest_token, _ = _register(client1, "misty")
    lobby = _create_lobby(client1, host_token, _team("a"))

    client2 = make_client()
    assert client2.get(f"/api/v1/pvp/lobbies/{lobby['code']}", headers=_auth(host_token)).json()["status"] == "waiting"
    joined = client2.post(
        f"/api/v1/pvp/lobbies/{lobby['code']}/join",
        json={"team": _team("b")},
        headers=_auth(guest_token),
    )
    assert joined.status_code == 200, joined.text
    assert joined.json()["status"] == "active" and joined.json()["battle_id"]


def test_ai_battles_remain_unauthenticated_and_marked_ai(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    payload = {
        "player_team": _team("a"),
        "opponent_team": _team("b"),
        "mode": "fast",
    }
    created = client.post("/api/v1/battles", json=payload)
    assert created.status_code == 201, created.text
    bid = created.json()["battle_id"]
    state = client.get(f"/api/v1/battles/{bid}")
    assert state.status_code == 200
    body = state.json()
    assert body["battle_type"] == "ai"
    assert body["owed_sides"] == [] and body["pending_sides"] == []
    assert body["available_actions"]["move"] is True
    # A stale/invalid Authorization header must not break legacy AI play.
    acted = client.post(
        f"/api/v1/battles/{bid}/moves", json={"move_index": 0},
        headers={"Authorization": "Bearer garbage"},
    )
    assert acted.status_code == 200
    assert client.delete(f"/api/v1/battles/{bid}").status_code == 204


def test_pvp_moves_never_auto_resolve_opponent(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")
    _, lobby = _start_battle(client, host_token, guest_token, _team("a", hp=500), _team("b", hp=500))
    bid = lobby["battle_id"]
    for _turn in range(3):
        before = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
        turn = before["turn_count"]
        assert before["owed_sides"] == ["player", "opponent"]
        parked = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token))
        assert parked.status_code == 200 and parked.json()["events"] == []
        mid = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
        assert mid["turn_count"] == turn and mid["owed_sides"] == ["opponent"]
        # No turn progress and no HP change while the guest has not acted.
        assert mid["player_active"]["current_hp"] == before["player_active"]["current_hp"]
        assert mid["opponent_active"]["current_hp"] == before["opponent_active"]["current_hp"]
        done = client.post(f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(guest_token))
        assert done.status_code == 200 and done.json()["turn"] == turn
        after = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
        if after["status"] != "finished":
            assert after["turn_count"] == turn + 1


# ---------------------------------------------------------------------------
# Forfeit: a leaving player awards the win to the opponent
# ---------------------------------------------------------------------------
def test_pvp_forfeit_by_host_awards_guest_and_persists(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")
    _, lobby = _start_battle(client, host_token, guest_token)
    bid = lobby["battle_id"]

    # Host parks a move; the guest still owes theirs.
    parked = client.post(
        f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token)
    )
    assert parked.status_code == 200, parked.text
    before = client.get(f"/api/v1/battles/{bid}/events", headers=_auth(guest_token)).json()

    forfeited = client.post(f"/api/v1/pvp/battles/{bid}/forfeit", headers=_auth(host_token))
    assert forfeited.status_code == 200, forfeited.text
    assert forfeited.json() == {
        "battle_id": bid,
        "status": "finished",
        "winner": "opponent",
        "forfeited_by": "player",
    }

    for token in (host_token, guest_token):
        state = client.get(f"/api/v1/battles/{bid}", headers=_auth(token)).json()
        assert state["status"] == "finished"
        assert state["winner"] == "opponent"
        assert state["battle_type"] == "pvp"
        assert state["pending_sides"] == [] and state["owed_sides"] == []
        assert state["needs_switch"] is False
        assert state["available_actions"] == {
            "move": False,
            "switch": False,
            "needs_switch": False,
            "finished": True,
        }

    result = client.get(f"/api/v1/battles/{bid}/result", headers=_auth(guest_token)).json()
    assert result["finished"] is True
    assert result["winner"] == "opponent"
    assert result["turn_count"] == 1

    # No events exist yet (the parked move was never resolved), so the closed
    # event cursor is 0/-1 and the full tail is fetched without a query cursor.
    assert before["events"] == []
    tail = client.get(
        f"/api/v1/battles/{bid}/events",
        headers=_auth(guest_token),
    ).json()
    assert len(tail["events"]) == 1
    closing = tail["events"][0]
    assert closing["type"] == "battle_end"
    assert closing["sequence"] == before["latest_sequence"] + 1
    assert "forfeited" in closing["text"].lower()

    # No further moves or second forfeit are accepted after the concession.
    late_move = client.post(
        f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(guest_token)
    )
    assert late_move.status_code == 409
    assert late_move.json()["detail"]["code"] == "BATTLE_FINISHED"
    again = client.post(f"/api/v1/pvp/battles/{bid}/forfeit", headers=_auth(guest_token))
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "BATTLE_FINISHED"

    # A fresh app instance hydrates the finished battle from storage.
    restarted = make_client()
    restored = restarted.get(f"/api/v1/battles/{bid}", headers=_auth(guest_token)).json()
    assert restored["status"] == "finished" and restored["winner"] == "opponent"


def test_pvp_forfeit_by_guest_awards_host(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")
    _, lobby = _start_battle(client, host_token, guest_token)
    bid = lobby["battle_id"]

    parked = client.post(
        f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token)
    )
    assert parked.status_code == 200, parked.text

    forfeited = client.post(f"/api/v1/pvp/battles/{bid}/forfeit", headers=_auth(guest_token))
    assert forfeited.status_code == 200, forfeited.text
    assert forfeited.json() == {
        "battle_id": bid,
        "status": "finished",
        "winner": "player",
        "forfeited_by": "opponent",
    }

    host_state = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    guest_state = client.get(f"/api/v1/battles/{bid}", headers=_auth(guest_token)).json()
    assert host_state["status"] == "finished" and host_state["winner"] == "player"
    assert guest_state["status"] == "finished" and guest_state["winner"] == "player"
    assert guest_state["pending_sides"] == [] and guest_state["owed_sides"] == []
    assert guest_state["available_actions"]["finished"] is True
    assert host_state["turn_count"] == 1


def test_pvp_forfeit_requires_participant_and_existing_pvp_battle(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")
    third_token, _ = _register(client, "brock")
    _, lobby = _start_battle(client, host_token, guest_token)
    bid = lobby["battle_id"]
    url = f"/api/v1/pvp/battles/{bid}/forfeit"

    missing = client.post(url)
    assert missing.status_code == 401
    assert missing.json()["detail"]["code"] == "AUTH_REQUIRED"
    bad = client.post(url, headers=_auth("garbage"))
    assert bad.status_code == 401
    assert bad.json()["detail"]["code"] == "INVALID_TOKEN"
    outsider = client.post(url, headers=_auth(third_token))
    assert outsider.status_code == 403
    assert outsider.json()["detail"]["code"] == "NOT_A_PARTICIPANT"
    unknown = client.post(
        "/api/v1/pvp/battles/00000000-0000-0000-0000-000000000000/forfeit",
        headers=_auth(host_token),
    )
    assert unknown.status_code == 404
    assert unknown.json()["detail"]["code"] == "BATTLE_NOT_FOUND"

    # Rejected attempts never touch the battle: both seats still owe an action.
    still_active = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert still_active["status"] == "waiting_for_action"
    assert still_active["winner"] is None
    assert still_active["owed_sides"] == ["player", "opponent"]

    # The PvP endpoint never ends a legacy AI battle.
    ai_created = client.post(
        "/api/v1/battles",
        json={"player_team": _team("a"), "opponent_team": _team("b"), "mode": "fast"},
    )
    ai_id = ai_created.json()["battle_id"]
    ai_forfeit = client.post(
        f"/api/v1/pvp/battles/{ai_id}/forfeit", headers=_auth(host_token)
    )
    assert ai_forfeit.status_code == 404
    assert ai_forfeit.json()["detail"]["code"] == "BATTLE_NOT_FOUND"
    ai_state = client.get(f"/api/v1/battles/{ai_id}").json()
    assert ai_state["status"] == "waiting_for_action" and ai_state["winner"] is None


def test_pvp_forfeit_after_natural_finish_is_conflict(monkeypatch, tmp_path):
    _setup_env(monkeypatch, tmp_path)
    client = make_client()
    host_token, _ = _register(client, "ash")
    guest_token, _ = _register(client, "misty")
    # Single-Pokémon teams so the faster guest's first hit ends the battle
    # outright (a two-Pokémon team would stop at WAITING_FOR_SWITCH instead).
    _, lobby = _start_battle(
        client,
        host_token,
        guest_token,
        team_to_json([{"id": "a1", "pokemon": make_pokemon(
            "amon", hp=10, speed=10, moves=[make_move("tackle", power=40)])}]),
        team_to_json([{"id": "b1", "pokemon": make_pokemon(
            "bmon", hp=500, speed=200, moves=[make_move("tackle", power=250)])}]),
    )
    bid = lobby["battle_id"]
    assert client.post(
        f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(host_token)
    ).status_code == 200
    decided = client.post(
        f"/api/v1/battles/{bid}/moves", json={"move_index": 0}, headers=_auth(guest_token)
    )
    assert decided.json()["status"] == "finished"
    assert decided.json()["winner"] == "opponent"

    for token in (host_token, guest_token):
        late = client.post(f"/api/v1/pvp/battles/{bid}/forfeit", headers=_auth(token))
        assert late.status_code == 409
        assert late.json()["detail"]["code"] == "BATTLE_FINISHED"
    final = client.get(f"/api/v1/battles/{bid}", headers=_auth(host_token)).json()
    assert final["status"] == "finished" and final["winner"] == "opponent"
