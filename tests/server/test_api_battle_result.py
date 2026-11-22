"""Battle result endpoint tests."""

from helpers import make_client, make_move, make_pokemon, team_to_json


def test_result_when_battle_in_progress():
    client = make_client()
    from helpers import default_battle_payload
    battle_id = client.post("/api/v1/battles", json=default_battle_payload()).json()["battle_id"]

    body = client.get(f"/api/v1/battles/{battle_id}/result").json()
    assert body["finished"] is False
    assert body["winner"] is None
    assert body["status"] == "waiting_for_action"


def test_result_when_battle_finished():
    # Player with a damaging move vs a 1-HP opponent => player wins in one turn.
    player_team = [
        {"id": "p1", "pokemon": make_pokemon(
            "bulbasaur", hp=300, moves=[make_move("tackle", power=40)])},
    ]
    opponent_team = [
        {"id": "o1", "pokemon": make_pokemon(
            "charmander", hp=1,
            moves=[make_move("splash", power=0, damage_class="status")])},
    ]
    payload = {"player_team": team_to_json(player_team),
               "opponent_team": team_to_json(opponent_team),
               "mode": "fast"}

    client = make_client()
    battle_id = client.post("/api/v1/battles", json=payload).json()["battle_id"]
    client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})

    body = client.get(f"/api/v1/battles/{battle_id}/result").json()
    assert body["finished"] is True
    assert body["winner"] == "player"
    assert body["status"] == "finished"
    assert body["turn_count"] is not None


def test_result_unknown_battle_is_404():
    client = make_client()
    response = client.get("/api/v1/battles/missing/result")
    assert response.status_code == 404
