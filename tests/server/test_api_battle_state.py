"""Battle state endpoint tests."""

from helpers import default_battle_payload, make_client


def _create(client):
    return client.post("/api/v1/battles", json=default_battle_payload()).json()["battle_id"]


def test_get_battle_state_shape():
    client = make_client()
    battle_id = _create(client)
    body = client.get(f"/api/v1/battles/{battle_id}").json()

    assert body["battle_id"] == battle_id
    assert body["status"] == "waiting_for_action"
    assert body["turn_count"] == 1
    assert body["winner"] is None
    assert body["player_idx"] == 0
    assert body["opponent_idx"] == 0
    assert body["needs_switch"] is False
    assert body["available_actions"]["move"] is True
    assert body["available_actions"]["switch"] is True
    # Both teams plus active members are present and JSON-safe.
    assert len(body["player_team"]) == 2
    assert len(body["opponent_team"]) == 1
    assert body["player_active"]["name"] == "bulbasaur"
    assert body["opponent_active"]["name"] == "charmander"


def test_get_battle_state_includes_moves_and_pp():
    client = make_client()
    battle_id = _create(client)
    body = client.get(f"/api/v1/battles/{battle_id}").json()

    active = body["player_active"]
    assert active["moves"][0]["name"] == "tackle"
    assert active["moves"][0]["current_pp"] == active["moves"][0]["pp"] == 20


def test_get_battle_state_move_includes_detail_fields():
    client = make_client()
    battle_id = _create(client)
    body = client.get(f"/api/v1/battles/{battle_id}").json()

    move = body["player_active"]["moves"][0]
    # Enriched detail fields (drives the move hover tooltip) are always present.
    for key in ("effect_entries", "priority", "ailment", "ailment_chance", "stat_changes", "effect_chance"):
        assert key in move, f"missing move detail field: {key}"
    assert isinstance(move["effect_entries"], list)
    assert isinstance(move["stat_changes"], dict)
    assert move["priority"] == 0
    assert move["ailment"] is None


def test_get_battle_state_unknown_id_is_404():
    client = make_client()
    response = client.get("/api/v1/battles/does-not-exist")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "BATTLE_NOT_FOUND"
