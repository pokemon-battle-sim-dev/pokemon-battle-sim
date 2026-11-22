"""Switch submission endpoint tests."""

from helpers import (
    default_battle_payload,
    make_client,
    make_move,
    make_pokemon,
    team_to_json,
)


def _create(client, mode="fast"):
    return client.post("/api/v1/battles", json=default_battle_payload(mode=mode)).json()["battle_id"]


def test_submit_valid_switch_changes_active():
    client = make_client()
    battle_id = _create(client)

    response = client.post(f"/api/v1/battles/{battle_id}/switch", json={"target_index": 1})
    assert response.status_code == 200
    assert response.json()["needs_switch"] is False

    state = client.get(f"/api/v1/battles/{battle_id}").json()
    assert state["player_idx"] == 1
    assert state["player_active"]["name"] == "pikachu"


def test_switch_to_active_is_rejected():
    client = make_client()
    battle_id = _create(client)
    response = client.post(f"/api/v1/battles/{battle_id}/switch", json={"target_index": 0})
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "INVALID_SWITCH"


def test_switch_to_out_of_range_is_rejected():
    client = make_client()
    battle_id = _create(client)
    response = client.post(f"/api/v1/battles/{battle_id}/switch", json={"target_index": 5})
    assert response.status_code == 400


def test_switch_to_fainted_is_rejected():
    client = make_client()
    battle_id = _create(client)
    # Faint the reserve via the manager, then attempt to switch into it.
    session = client.app.state.manager.get_session(battle_id)
    session.player_team[1]["pokemon"].current_hp = 0

    response = client.post(f"/api/v1/battles/{battle_id}/switch", json={"target_index": 1})
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "INVALID_SWITCH"


def test_forced_switch_flow():
    # Build a battle where the active player (1 HP) will faint on the opponent's
    # turn, forcing a switch (normal mode defers the substitute).
    player_team = [
        {"id": "p1", "pokemon": make_pokemon(
            "bulbasaur", hp=1, speed=10,
            moves=[make_move("splash", power=0, damage_class="status")])},
        {"id": "p2", "pokemon": make_pokemon("pikachu", hp=250)},
    ]
    opponent_team = [
        {"id": "o1", "pokemon": make_pokemon(
            "charmander", hp=300, speed=200,
            moves=[make_move("tackle", power=40)])},
    ]
    payload = {"player_team": team_to_json(player_team),
               "opponent_team": team_to_json(opponent_team),
               "mode": "normal"}

    client = make_client()
    battle_id = client.post("/api/v1/battles", json=payload).json()["battle_id"]

    # The knockout puts the session into WAITING_FOR_SWITCH.
    result = client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})
    assert result.status_code == 200
    assert result.json()["needs_switch"] is True

    # Submitting a move while a substitute is required is rejected (409).
    blocked = client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "SWITCH_REQUIRED"

    # The forced substitute is accepted.
    switched = client.post(f"/api/v1/battles/{battle_id}/switch", json={"target_index": 1})
    assert switched.status_code == 200
    assert switched.json()["needs_switch"] is False

    state = client.get(f"/api/v1/battles/{battle_id}").json()
    assert state["player_idx"] == 1
    assert state["player_active"]["name"] == "pikachu"
