"""API error-handling tests: typed HTTP errors and state atomicity."""

from helpers import (
    default_battle_payload,
    make_client,
    make_move,
    make_pokemon,
    team_to_json,
)


def _create(client, mode="fast"):
    return client.post("/api/v1/battles", json=default_battle_payload(mode=mode)).json()["battle_id"]


def test_unknown_battle_id_returns_404_everywhere():
    client = make_client()
    assert client.get("/api/v1/battles/nope").status_code == 404
    assert client.post("/api/v1/battles/nope/moves", json={"move_index": 0}).status_code == 404
    assert client.post("/api/v1/battles/nope/switch", json={"target_index": 0}).status_code == 404
    assert client.get("/api/v1/battles/nope/events").status_code == 404
    assert client.get("/api/v1/battles/nope/result").status_code == 404
    assert client.delete("/api/v1/battles/nope").status_code == 404


def test_missing_required_fields_returns_422():
    client = make_client()
    battle_id = _create(client)
    assert client.post(f"/api/v1/battles/{battle_id}/moves", json={}).status_code == 422
    assert client.post(f"/api/v1/battles/{battle_id}/switch", json={}).status_code == 422


def test_submit_move_after_battle_finished_returns_409():
    # Player wins in one turn, then tries to keep acting.
    player_team = [{"id": "p1", "pokemon": make_pokemon(
        "bulbasaur", hp=300, moves=[make_move("tackle", power=40)])}]
    opponent_team = [{"id": "o1", "pokemon": make_pokemon(
        "charmander", hp=1, moves=[make_move("splash", power=0, damage_class="status")])}]
    payload = {"player_team": team_to_json(player_team),
               "opponent_team": team_to_json(opponent_team), "mode": "fast"}

    client = make_client()
    battle_id = client.post("/api/v1/battles", json=payload).json()["battle_id"]
    client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})

    response = client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "BATTLE_FINISHED"


def test_invalid_operations_do_not_change_state():
    client = make_client()
    battle_id = _create(client)

    def snapshot():
        s = client.get(f"/api/v1/battles/{battle_id}").json()
        events = client.get(f"/api/v1/battles/{battle_id}/events").json()
        return (s["turn_count"], s["player_active"]["current_hp"],
                s["player_active"]["moves"][0]["current_pp"], events["latest_sequence"])

    before = snapshot()

    # A batch of rejected operations must leave the session untouched.
    client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 99})
    client.post(f"/api/v1/battles/{battle_id}/switch", json={"target_index": 0})
    client.post(f"/api/v1/battles/{battle_id}/switch", json={"target_index": 9})

    assert snapshot() == before


def test_error_response_envelope_shape():
    client = make_client()
    response = client.get("/api/v1/battles/does-not-exist")
    body = response.json()
    assert set(body.keys()) == {"detail"}
    assert set(body["detail"].keys()) == {"code", "message"}
