"""Battle creation endpoint tests."""

import uuid

from helpers import default_battle_payload, make_client


def test_create_battle_returns_unique_id_and_status():
    client = make_client()
    response = client.post("/api/v1/battles", json=default_battle_payload())
    assert response.status_code == 201
    body = response.json()
    # battle_id is a valid UUID and the status comes from the real session.
    uuid.UUID(body["battle_id"])
    assert body["status"] == "waiting_for_action"


def test_create_two_battles_give_distinct_ids():
    client = make_client()
    a = client.post("/api/v1/battles", json=default_battle_payload()).json()
    b = client.post("/api/v1/battles", json=default_battle_payload()).json()
    assert a["battle_id"] != b["battle_id"]


def test_create_battle_missing_team_is_rejected():
    client = make_client()
    response = client.post("/api/v1/battles", json={"mode": "fast"})
    assert response.status_code == 422
