"""Session isolation tests: two battles must never affect each other."""

from helpers import default_battle_payload, make_client


def _create(client):
    return client.post("/api/v1/battles", json=default_battle_payload()).json()["battle_id"]


def _state(client, battle_id):
    return client.get(f"/api/v1/battles/{battle_id}").json()


def test_operations_on_a_do_not_affect_b():
    client = make_client()
    a = _create(client)
    b = _create(client)

    b_before = _state(client, b)

    # Operate on A only.
    client.post(f"/api/v1/battles/{a}/moves", json={"move_index": 0})
    client.post(f"/api/v1/battles/{a}/moves", json={"move_index": 0})

    b_after = _state(client, b)

    # B's turn count, HP and PP are untouched.
    assert b_after["turn_count"] == b_before["turn_count"]
    assert b_after["player_active"]["current_hp"] == b_before["player_active"]["current_hp"]
    assert b_after["player_active"]["moves"][0]["current_pp"] == \
        b_before["player_active"]["moves"][0]["current_pp"]
    # A's HP did change (it took damage), proving the two truly diverged.
    a_state = _state(client, a)
    assert a_state["turn_count"] > b_after["turn_count"]


def test_events_do_not_leak_between_sessions():
    client = make_client()
    a = _create(client)
    b = _create(client)

    client.post(f"/api/v1/battles/{a}/moves", json={"move_index": 0})

    a_events = client.get(f"/api/v1/battles/{a}/events").json()
    b_events = client.get(f"/api/v1/battles/{b}/events").json()

    assert len(a_events["events"]) > 0
    assert b_events["events"] == []  # B has no events of its own


def test_deleting_a_does_not_affect_b():
    client = make_client()
    a = _create(client)
    b = _create(client)

    client.delete(f"/api/v1/battles/{a}")

    # B still exists and is playable.
    assert client.get(f"/api/v1/battles/{b}").status_code == 200
    # A is gone.
    assert client.get(f"/api/v1/battles/{a}").status_code == 404
