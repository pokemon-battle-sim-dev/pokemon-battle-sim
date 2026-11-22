"""Battle events endpoint tests."""

from helpers import default_battle_payload, make_client


def _create(client):
    return client.post("/api/v1/battles", json=default_battle_payload()).json()["battle_id"]


def test_events_are_returned_with_latest_sequence():
    client = make_client()
    battle_id = _create(client)
    client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})

    body = client.get(f"/api/v1/battles/{battle_id}/events").json()
    assert len(body["events"]) > 0
    # Sequences are monotonically increasing and unique.
    seqs = [e["sequence"] for e in body["events"]]
    assert seqs == sorted(seqs)
    assert len(seqs) == len(set(seqs))
    # latest_sequence is the highest assigned sequence.
    assert body["latest_sequence"] == seqs[-1]


def test_incremental_events_via_after_sequence():
    client = make_client()
    battle_id = _create(client)
    client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})

    all_events = client.get(f"/api/v1/battles/{battle_id}/events").json()
    midpoint = all_events["latest_sequence"] // 2

    body = client.get(
        f"/api/v1/battles/{battle_id}/events", params={"after_sequence": midpoint}
    ).json()
    assert all(e["sequence"] > midpoint for e in body["events"])
    # latest_sequence still reflects the global cursor, not the filtered subset.
    assert body["latest_sequence"] == all_events["latest_sequence"]


def test_events_after_last_sequence_are_empty():
    client = make_client()
    battle_id = _create(client)
    client.post(f"/api/v1/battles/{battle_id}/moves", json={"move_index": 0})

    latest = client.get(f"/api/v1/battles/{battle_id}/events").json()["latest_sequence"]
    body = client.get(
        f"/api/v1/battles/{battle_id}/events", params={"after_sequence": latest}
    ).json()
    assert body["events"] == []


def test_negative_after_sequence_is_rejected():
    client = make_client()
    battle_id = _create(client)
    response = client.get(
        f"/api/v1/battles/{battle_id}/events", params={"after_sequence": -1}
    )
    assert response.status_code == 422


def test_non_integer_after_sequence_is_rejected():
    client = make_client()
    battle_id = _create(client)
    response = client.get(
        f"/api/v1/battles/{battle_id}/events", params={"after_sequence": "abc"}
    )
    assert response.status_code == 422
